import { ControlService } from "../controls/control.service";
import { BadRequestException, ForbiddenException, HttpException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { Prisma, type OrgRole, type Plan, type Tenant, type User } from "@prisma/client";
import { randomUUID } from "crypto";
import {
  ACCESS_TEMPLATES, ACTION_INFO, actionsAt, allowsAction, cleanGrant, currentGrants, featureActions, givesMore, grantedActions, LEVEL_LABEL, templateGrants, tidyActions, validateGrants,
  type AccessAction, type ConsoleFeature, type FeatureLimits, type Grant, type Grants, type RoleLevel,
} from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CatalogService } from "../common/catalog.service";
import { backgroundJobs } from "../common/jobs";
import type { AuthUser } from "../common/context";
import { takeSeat } from "../common/organisation";
import { NotifyService } from "../notifications/notify.service";
import { ActivationService } from "../auth/activation.service";
import { isOwner, PeopleService } from "../organisation/people.service";
import { differences, levelName, operation, ORDER, ownEntries, type AccountStatus, type Difference, type EffectiveMap, type Operation } from "./access.plan";
import { parse, z } from "../common/zod";

type Org = Tenant & { plan: Plan | null };
type Person = User;
export interface PlannedPerson { id: string; name: string; email: string; role: OrgRole; status: AccountStatus; ok: boolean; problem?: string; toRole?: OrgRole; toStatus?: AccountStatus; changes: Difference[]; notes: string[] }
export interface Plan_ { people: PlannedPerson[]; below: { id: string; name: string; role: OrgRole; through: string; changes: Difference[] }[]; totals: { people: number; ready: number; blocked: number; gained: number; lost: number; below: number }; seats: number }

export const statusOf = (x: Pick<User, "status" | "suspendedAt">): AccountStatus => (x.status === "INACTIVE" && x.suspendedAt ? "SUSPENDED" : x.status);
const problemOf = (e: unknown) => { if (!(e instanceof HttpException)) throw e; const r = e.getResponse() as string | { message?: string; problems?: string[] }; return typeof r === "string" ? r : [r.message, r.problems?.join(", ")].filter(Boolean).join(": "); };
const inTime = (d?: string) => { if (d && +new Date(d) <= Date.now()) throw new BadRequestException("The end of temporary access must be in the future"); return d ? new Date(d).toISOString() : undefined; };

/**
 * The one place where people's access, roles and accounts change: for one person, for many, by template, by request or by the Console.
 * Every change is worked out first (`plan`), so the screen can show exactly what will happen, and then carried out as a whole.
 */
@Injectable()
export class AccessService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("Access");
  private timer: NodeJS.Timeout | null = null;
  constructor(private prisma: PrismaService, private audit: AuditService, private catalog: CatalogService, private people: PeopleService, private notify: NotifyService, private activation: ActivationService, private control: ControlService) {}

  onModuleInit() { if (backgroundJobs()) this.timer = setInterval(() => { this.endTemporary().catch((e) => this.log.warn(String(e))); }, 60_000); }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  org = (u: AuthUser): Promise<Org> => this.people.tenant(u.tenantId as string);
  private everyone = (tenantId: string): Promise<Person[]> => this.prisma.user.findMany({ where: { tenantId, deletedAt: null }, orderBy: { name: "asc" } });

  /** Features of this organisation with their names, in menu order. */
  private async library(t: Org) {
    const allocated = new Set(this.catalog.allocation(t));
    const modules = new Map((await this.prisma.featureModule.findMany({ orderBy: { sortOrder: "asc" } })).map((m) => [m.key, m]));
    const features = (await this.catalog.featuresOf(t)).filter((f) => f.enabled && allocated.has(f.key));
    return { features, modules, names: new Map(features.map((f) => [f.key, { name: f.name, module: modules.get(f.module)?.name ?? f.module }])) };
  }

  /** The person needs this action on User Management, whatever address the request came through. */
  need(u: AuthUser, a: AccessAction) {
    if (!allowsAction(u.access.users, a)) throw new ForbiddenException(`Your access to User Management does not include "${ACTION_INFO[a].name}"`);
  }
  private needFor = (op: Operation): AccessAction => (op.kind === "status" ? "delete" : op.kind === "signout" ? "edit" : "manage");

  // ---------------------------------------------------------------- templates
  async template(u: AuthUser, t: Org, key: string) {
    if (key.startsWith("builtin:")) {
      const b = ACCESS_TEMPLATES.find((x) => `builtin:${x.key}` === key);
      if (!b) throw new NotFoundException("Template not found");
      return { id: key, name: b.name, role: b.role, access: b.access, everything: b.key === "full_admin" };
    }
    const c = await this.prisma.accessTemplate.findFirst({ where: { id: key, tenantId: t.id } });
    if (!c) throw new NotFoundException("Template not found");
    return { id: c.id, name: c.name, role: levelName(c.role), access: c.access as unknown as Grants, everything: false };
  }

  // ---------------------------------------------------------------- planning
  /** Writes down what applies after a temporary entry ends, and brings every entry into its stored form. */
  private settle(before: Grants, next: Record<string, Grant | null>, features: Map<string, ConsoleFeature>): Grants {
    const now = currentGrants(before); const out: Grants = {};
    for (const [k, g] of Object.entries(next)) {
      if (!g) continue;
      const had = before[k];
      if (had && had.level === g.level && had.visibility === g.visibility && had.until === g.until && (had.actions ?? []).join() === (g.actions ?? []).join()) { out[k] = had; continue; }
      const c = cleanGrant(k, g, features.get(k)?.maxLevel ?? "full");
      if (c.until) { const { until: _u, then, ...plain } = now[k] ?? ({} as Partial<Grant>); c.then = _u ? then ?? null : plain.level ? (plain as Grant) : null; }
      out[k] = c;
    }
    return out;
  }

  /** What the person would look like afterwards. Throws when the actor may not do it. */
  private async next(u: AuthUser, t: Org, x: Person, op: Operation, features: ConsoleFeature[]): Promise<{ data: Prisma.UserUncheckedUpdateInput; after: Person; notes: string[] }> {
    await this.people.manageable(u, x.id);
    const byKey = new Map(features.map((f) => [f.key, f])); const own = (x.access ?? {}) as unknown as Grants; const notes: string[] = [];
    if (op.kind === "access" || op.kind === "template") {
      let access: Grants, accessTemplate = x.accessTemplate;
      if (op.kind === "access") {
        for (const g of Object.values(op.access)) if (g?.until && !Object.values(own).some((o) => o.until === g.until)) inTime(g.until);
        const input = Object.fromEntries(Object.entries(op.access).map(([k, g]) => [k, g && { ...g, ...(g.until ? { until: new Date(g.until).toISOString() } : {}) }]));
        const merged: Record<string, Grant | null> = op.replace ? input : { ...own, ...input };
        access = this.settle(own, merged, byKey);
        if (op.replace && !Object.keys(access).length) accessTemplate = null;
      } else {
        const tpl = await this.template(u, t, op.template); const role = levelName(x.role); const until = inTime(op.until);
        const r = templateGrants(features, this.catalog.allocation(t), role, tpl.access, tpl.everything, isOwner(u) ? null : u.access);
        if (r.cut.length) notes.push(`Not included, because it is outside your own access or this role: ${r.cut.map((k) => byKey.get(k)?.name ?? k).join(", ")}`);
        if (tpl.role !== role) notes.push(`Made for ${LEVEL_LABEL[tpl.role]}s. The role itself does not change.`);
        access = this.settle(own, Object.fromEntries(Object.entries(r.access).map(([k, g]) => [k, until ? { ...g, until } : g])), byKey);
        if (!until) accessTemplate = tpl.id;
      }
      await this.people.checkAccess(u, x, access);
      return { data: { access: access as object, accessTemplate }, after: { ...x, access: access as unknown as Prisma.JsonValue, accessTemplate }, notes };
    }
    if (op.kind === "role") {
      this.people.assertMayGiveRole(u, op.role);
      const changed = x.role !== op.role;
      const workspaceId = op.workspaceId !== undefined || changed ? await this.people.checkTeam(u, op.role, op.workspaceId !== undefined ? op.workspaceId : x.workspaceId) : x.workspaceId;
      const rights = await this.people.checkAdminRights(u, op.role, op, x);
      const boss = x.managedById ? await this.prisma.user.findFirst({ where: { id: x.managedById, tenantId: t.id }, select: { id: true, role: true } }) : null;
      // A new role starts with that role's access. Whoever raises somebody to their own height or above becomes the one the access comes from.
      const managedById = !changed ? x.managedById : boss && ORDER[boss.role ?? "MEMBER"] >= ORDER[op.role] ? boss.id : this.people.origin(u).managedById;
      if (changed && x.managedById !== managedById) notes.push("Their access now comes from the person making this change.");
      if (changed) notes.push("Earlier individual access ends. They start with the access of the new role.");
      const data = { role: op.role, workspaceId, ...rights, managedById, ...(changed ? { access: {}, accessTemplate: null } : {}) };
      return { data, after: { ...x, ...data, access: changed ? {} : x.access } as Person, notes };
    }
    if (op.kind === "status") {
      const from = statusOf(x);
      if (from === "ARCHIVED" && op.status !== "ACTIVE" && op.status !== "ARCHIVED") throw new BadRequestException("This account is archived. Restore it first.");
      if (x.id === t.primaryAdminId && op.status === "ARCHIVED") throw new ForbiddenException("Hand the organisation over to another Super Admin first. The account can be archived after that.");
      const same = from === op.status;
      const data: Prisma.UserUncheckedUpdateInput = same ? {} : { status: op.status === "SUSPENDED" ? "INACTIVE" : op.status, suspendedAt: op.status === "SUSPENDED" ? new Date() : null, archivedAt: op.status === "ARCHIVED" ? new Date() : null, archivedById: op.status === "ARCHIVED" ? u.id : null, statusChangedAt: new Date(), statusChangedById: u.id };
      if (same) notes.push("No change: the account is in this state already.");
      return { data, after: { ...x, ...data } as Person, notes };
    }
    return { data: {}, after: x, notes };
  }

  /** People whose access comes from somebody who no longer stands above them move one step up and keep exactly what they had. */
  private moved(all: Map<string, Person>, after: Map<string, Person>, before: Map<string, EffectiveMap>, features: ConsoleFeature[]): Map<string, Person> {
    const out = new Map<string, Person>();
    for (const x of all.values()) {
      const boss = x.managedById ? after.get(x.managedById) : undefined;
      if (!boss) continue;
      const own = after.get(x.id) ?? x;
      if (own.managedById !== x.managedById) continue;
      if (boss.status !== "ARCHIVED" && ORDER[boss.role ?? "MEMBER"] >= ORDER[own.role ?? "MEMBER"] && boss.role !== "MEMBER") continue;
      if (all.get(boss.id)?.status === boss.status && all.get(boss.id)?.role === boss.role) continue;
      out.set(x.id, { ...own, managedById: boss.role === "MEMBER" || boss.status === "ARCHIVED" ? all.get(boss.id)!.managedById : boss.managedById, access: this.freeze(own, before.get(x.id)!, features) as unknown as Prisma.JsonValue });
    }
    return out;
  }
  /** A person's present access written down as their own entries, so that a new line above them does not give them more. */
  private freeze(x: Person, now: EffectiveMap, features: ConsoleFeature[]): Grants {
    const own = { ...((x.access ?? {}) as unknown as Grants) };
    for (const f of features) { const e = now[f.key]; if (e?.capped) own[f.key] = e.level === "none" ? { level: "none", visibility: "hidden" } : { level: e.level, visibility: "visible", ...(e.actions ? { actions: e.actions } : {}) }; }
    return own;
  }

  /** Before accounts are deleted for good: whoever still has them above moves one step up and keeps exactly what they have now. */
  async stepOver(tx: Prisma.TransactionClient, tenantId: string, ids: string[]) {
    const all = new Map((await tx.user.findMany({ where: { tenantId } })).map((x) => [x.id, x])); const gone = new Set(ids);
    const below = [...all.values()].filter((x) => !gone.has(x.id) && !x.deletedAt && x.managedById && gone.has(x.managedById)); if (!below.length) return;
    const t = await this.people.tenant(tenantId); const { features } = await this.library(t); const now = await this.catalog.accessMap(t, [...all.values()]);
    for (const x of below) {
      let up = x.managedById; for (let i = 0; up && gone.has(up) && i < 50; i++) up = all.get(up)?.managedById ?? null;
      await tx.user.update({ where: { id: x.id }, data: { managedById: up && gone.has(up) ? null : up, access: this.freeze(x, now.get(x.id)!, features) as object } });
    }
  }

  private async work(u: AuthUser, ids: string[], op: Operation, strict: boolean) {
    this.need(u, this.needFor(op));
    const t = await this.org(u); const lib = await this.library(t); const all = new Map((await this.everyone(t.id)).map((x) => [x.id, x]));
    const targets = [...new Set(ids)]; const after = new Map<string, Person>(all); const writes = new Map<string, Prisma.UserUncheckedUpdateInput>();
    const rows: PlannedPerson[] = [];
    const mayView = u.asConsole ? null : new Set((await this.prisma.user.findMany({ where: await this.people.visible(u), select: { id: true } })).map((x) => x.id));
    for (const id of targets) {
      const x = all.get(id);
      if (!x) throw new NotFoundException("User not found");
      // Someone out of sight is refused without telling who it is.
      if (mayView && !mayView.has(id)) await this.people.manageable(u, id);
      const row: PlannedPerson = { id, name: x.name, email: x.email, role: x.role ?? "MEMBER", status: statusOf(x), ok: true, changes: [], notes: [], ...(op.kind === "role" ? { toRole: op.role } : {}), ...(op.kind === "status" ? { toStatus: op.status } : {}) };
      try { const n = await this.next(u, t, x, op, lib.features); after.set(id, n.after); writes.set(id, n.data); row.notes = n.notes; }
      catch (e) { if (strict) throw e; row.ok = false; row.problem = problemOf(e); }
      rows.push(row);
    }
    const before = await this.catalog.accessMap(t, [...all.values()]);
    const shifted = op.kind === "role" || op.kind === "status" ? this.moved(all, after, before, lib.features) : new Map<string, Person>();
    for (const [id, x] of shifted) after.set(id, x);
    const then = await this.catalog.accessMap(t, [...after.values()]);
    for (const r of rows) if (r.ok && op.kind !== "status" && op.kind !== "signout") r.changes = differences(before.get(r.id)!, then.get(r.id)!, lib.names);
    const chosen = new Set(targets);
    const below = [...all.values()].filter((x) => !chosen.has(x.id) && x.status !== "ARCHIVED").map((x) => ({ x, changes: differences(before.get(x.id)!, then.get(x.id)!, lib.names) })).filter((r) => r.changes.length)
      .map(({ x, changes }) => ({ id: x.id, name: x.name, role: x.role ?? "MEMBER" as OrgRole, through: all.get(x.managedById ?? "")?.name ?? "", changes }));
    const plan: Plan_ = {
      people: rows, below, seats: op.kind === "status" && op.status === "ACTIVE" ? rows.filter((r) => r.ok && r.status !== "ACTIVE").length : 0,
      totals: { people: rows.length, ready: rows.filter((r) => r.ok).length, blocked: rows.filter((r) => !r.ok).length, gained: rows.reduce((n, r) => n + r.changes.filter((c) => c.gain).length, 0), lost: rows.reduce((n, r) => n + r.changes.filter((c) => !c.gain).length, 0), below: below.length },
    };
    return { t, lib, all, after, writes, shifted, plan };
  }

  /** Shows what a change would do, without doing it. */
  async plan(u: AuthUser, ids: string[], op: Operation): Promise<Plan_> { return (await this.work(u, ids, op, false)).plan; }

  /** Carries a change out for everyone listed, or for nobody. */
  async apply(u: AuthUser, ids: string[], op: Operation, reason?: string, extra: { kind?: string; quiet?: boolean } = {}): Promise<Plan_> {
    const w = await this.work(u, ids, op, true); const { t, all, after, writes, shifted, plan } = w; const batchId = randomUUID();
    const note = reason?.trim() || null; const by = this.by(u);
    const row = (x: { id: string; name: string } | null, kind: string, before: object, now: object, features: string[] = []): Prisma.AccessChangeCreateManyInput => ({ tenantId: t.id, userId: x?.id ?? null, subject: x?.name ?? t.name, kind, before: before as object, after: now as object, features, reason: note, ...by, batchId });
    const history: Prisma.AccessChangeCreateManyInput[] = [];
    const pack = (d: Difference[], own: Grants, side: "from" | "to") => Object.fromEntries(d.map((c) => [c.feature, { own: own[c.feature] ?? null, ...c[side] }]));
    for (const p of plan.people) {
      const x = all.get(p.id)!, y = after.get(p.id)!;
      if (op.kind === "status") { if (p.status !== op.status) history.push(row(x, "STATUS", { status: p.status }, { status: op.status })); continue; }
      if (op.kind === "signout") { history.push(row(x, "SESSIONS", {}, { signedOut: true })); continue; }
      const own = (g: Person) => (g.access ?? {}) as unknown as Grants;
      if (op.kind === "role") {
        const pick = (g: Person) => ({ role: g.role, workspaceId: g.workspaceId, manageScope: g.manageScope, managedTeamIds: g.managedTeamIds, mayManageAdmins: g.mayManageAdmins, mayManageSuperAdmins: g.mayManageSuperAdmins, managedById: g.managedById });
        const [a, b] = [pick(x), pick(y)];
        if (JSON.stringify(a) !== JSON.stringify(b)) history.push(row(x, x.role !== y.role ? "ROLE" : "REACH", { ...a, access: pack(p.changes, own(x), "from") }, { ...b, access: pack(p.changes, own(y), "to") }, p.changes.map((c) => c.feature)));
        continue;
      }
      // Entries that change nothing today, because the level above is lower, are recorded as well.
      const keys = new Set([...p.changes.map((c) => c.feature), ...Object.keys({ ...own(x), ...own(y) }).filter((k) => JSON.stringify(own(x)[k] ?? null) !== JSON.stringify(own(y)[k] ?? null))]);
      if (keys.size) {
        const at = (g: Person, side: "from" | "to") => Object.fromEntries([...keys].map((k) => { const c = p.changes.find((d) => d.feature === k); return [k, { own: own(g)[k] ?? null, ...(c ? c[side] : {}) }]; }));
        history.push(row(x, extra.kind ?? (op.kind === "template" ? "TEMPLATE" : "ACCESS"), at(x, "from"), at(y, "to"), [...keys]));
      }
    }
    for (const b of plan.below) history.push(row({ id: b.id, name: b.name }, "CASCADE", pack(b.changes, {}, "from"), pack(b.changes, {}, "to"), b.changes.map((c) => c.feature)));

    const ending = op.kind === "signout" || (op.kind === "status" && op.status !== "ACTIVE");
    await this.prisma.$transaction(async (tx) => {
      if (u.asConsole) await tx.$executeRaw`SELECT set_config('sbx.console', 'suspend', true)`;
      for (const p of plan.people) {
        if (op.kind === "status" && op.status === "ACTIVE" && p.status !== "ACTIVE") await takeSeat(tx, this.catalog, t.id);
        const data = writes.get(p.id)!;
        if (Object.keys(data).length) await tx.user.update({ where: { id: p.id }, data: { ...data, ...(op.kind === "status" ? { statusReason: note } : {}) } });
        if (ending) await this.people.endSessions(tx, { id: p.id });
        if (op.kind === "status" && p.status !== op.status) {
          // The archive of People names who archived somebody and why. Console Admins are not named to the organisation.
          const at = { kind_entityId: { kind: "user", entityId: p.id } }, data = { name: p.name, reason: note, archivedById: u.asConsole ? null : u.id, archivedAt: new Date() };
          if (op.status === "ARCHIVED") await tx.recordArchive.upsert({ where: at, create: { tenantId: t.id, kind: "user", entityId: p.id, ...data }, update: data });
          else await tx.recordArchive.deleteMany({ where: { tenantId: t.id, kind: "user", entityId: p.id } });
        }
      }
      for (const [id, x] of shifted) await tx.user.update({ where: { id }, data: { managedById: x.managedById, access: x.access as object } });
      if (history.length) await tx.accessChange.createMany({ data: history });
    }, { timeout: 60_000 });

    for (const p of plan.people) await this.record(u, op, p, all.get(p.id)!, after.get(p.id)!, note, plan.people.length);
    this.people.refresh([...plan.people.map((p) => p.id), ...plan.below.map((b) => b.id), ...shifted.keys()]);
    if (op.kind === "status") for (const p of plan.people) if (p.status !== op.status) await this.tell(u, all.get(p.id)!, op.status === "ACTIVE");
    if (!extra.quiet && (op.kind === "access" || op.kind === "template" || op.kind === "role")) for (const p of plan.people) if (p.changes.length) await this.notify.send([p.id], { tenantId: t.id, category: "announcement", type: "access.changed", params: { from: u.asConsole ? "SampBidX" : u.name, what: this.words(p.changes) }, link: "/access/mine", email: false });
    return plan;
  }

  private words = (d: Difference[]) => d.slice(0, 4).map((c) => `${c.name} ${c.to.locked ? "locked" : c.to.level === "none" ? "off" : c.gain ? "added" : "limited"}`).join(", ") + (d.length > 4 ? ` +${d.length - 4}` : "");
  by = (u: AuthUser) => ({ byId: u.id, byName: u.asConsole ? "SampBidX Console" : u.name, byRole: u.asConsole ? "console" : u.isPrimary ? "primary" : u.level });

  /** The activity log keeps one line per person as before. */
  private async record(u: AuthUser, op: Operation, p: PlannedPerson, x: Person, y: Person, reason: string | null, together: number) {
    const base = { entityType: "user", entityId: x.id }; const details = { name: x.name, email: x.email, ...(reason ? { reason } : {}), ...(together > 1 ? { together } : {}) };
    if (op.kind === "access" || op.kind === "template") return this.audit.log(u, "user.access_changed", { ...base, before: x.access, after: y.access, details });
    if (op.kind === "signout") return this.audit.log(u, "user.sessions_revoked", { ...base, details });
    if (op.kind === "status") {
      if (p.status === op.status) return;
      const action = op.status === "ARCHIVED" ? "user.archived" : op.status === "SUSPENDED" ? "user.suspended" : op.status === "INACTIVE" ? "user.deactivated" : p.status === "ARCHIVED" ? "user.restored" : "user.activated";
      return this.audit.log(u, action, { ...base, before: { status: p.status }, after: { status: op.status }, details });
    }
    const changed = x.role !== y.role;
    const pick = (g: Person) => ({ role: g.role, workspaceId: g.workspaceId, manageScope: g.manageScope, managedTeamIds: g.managedTeamIds, mayManageAdmins: g.mayManageAdmins, mayManageSuperAdmins: g.mayManageSuperAdmins, ...(changed ? { access: g.access } : {}) });
    return this.audit.log(u, changed ? "user.role_changed" : "user.admin_rights_changed", { ...base, before: pick(x), after: pick(y), details });
  }
  /** People who never activated their account get or lose an invitation, everyone else is told. */
  private async tell(u: AuthUser, x: Person, active: boolean) {
    if (x.activatedAt) return this.activation.tellStatus(x.id, active, "account");
    if (active) await this.activation.invite(x.id, u); else await this.activation.withdraw(x.id, u);
  }
  /** One line of history for something that is not a planned change. */
  async note(u: AuthUser, x: { id: string; name: string } | null, kind: string, before: object, after: object, reason?: string | null, features: string[] = []) {
    await this.prisma.accessChange.create({ data: { tenantId: u.tenantId as string, userId: x?.id ?? null, subject: x?.name ?? "Organisation", kind, before, after, features, reason: reason || null, ...this.by(u) } });
  }

  // ---------------------------------------------------------------- changes for everybody
  /** The effect of new role defaults or new limits of the Console on every person of the organisation. */
  private async effect(t: Org, next: Partial<Pick<Org, "roleAccess" | "featureLimits">>) {
    const names = new Map((await this.catalog.features()).map((f) => [f.key, { name: f.name, module: f.module }]));
    const all = (await this.everyone(t.id)).filter((x) => x.status !== "ARCHIVED"); const n = { ...t, ...next } as Org;
    const [a, b] = [await this.catalog.accessMap(t, all), await this.catalog.accessMap(n, all)];
    return all.map((x) => ({ x, changes: differences(a.get(x.id)!, b.get(x.id)!, names) })).filter((r) => r.changes.length);
  }
  private async cascade(u: AuthUser, t: Org, rows: Awaited<ReturnType<AccessService["effect"]>>, reason: string | null, batchId: string) {
    if (rows.length) await this.prisma.accessChange.createMany({ data: rows.map(({ x, changes }) => ({ tenantId: t.id, userId: x.id, subject: x.name, kind: "CASCADE", before: Object.fromEntries(changes.map((c) => [c.feature, c.from])) as object, after: Object.fromEntries(changes.map((c) => [c.feature, c.to])) as object, features: changes.map((c) => c.feature), reason, ...this.by(u), batchId })) });
    await this.people.refreshOrganisation(t.id);
  }

  /** What everyone with a role starts with. A limited Super Admin cannot raise it above their own access. */
  async setRoleAccess(u: AuthUser, level: "admin" | "member", access: Grants, builtIn: Grants, reason?: string, dry = false) {
    const t = await this.org(u); const [features, alloc] = [await this.catalog.featuresOf(t), this.catalog.allocation(t)]; const max = new Map(features.map((f) => [f.key, f.maxLevel]));
    const stored = t.roleAccess as Partial<Record<"admin" | "member", Grants>>;
    const text = (k: string, g?: Grant) => `${g?.visibility === "locked"}|${grantedActions(k, g?.visibility === "hidden" ? undefined : g).join()}`;
    const clean = Object.fromEntries(Object.entries(access).map(([k, g]) => { const { until: _u, then: _t, ...rest } = g; return [k, cleanGrant(k, rest, max.get(k) ?? "full")]; }));
    // Only differences from the built-in defaults are stored, so later capabilities still get a sensible start.
    const next = Object.fromEntries(Object.entries(clean).filter(([k, g]) => text(k, g) !== text(k, builtIn[k])));
    const was = await this.catalog.roleGrantsOf(t, level);
    const changed = Object.fromEntries(Object.entries(next).filter(([k, g]) => text(k, g) !== text(k, was[k])));
    const check = validateGrants(features, alloc, level, changed);
    if (!check.ok) throw new BadRequestException({ message: "Some features cannot be given to this role", problems: check.problems });
    const will = { ...builtIn, ...next };
    if (!isOwner(u)) {
      const over = Object.entries(will).filter(([k, g]) => g.visibility === "visible" && givesMore(k, g, was[k]?.visibility === "visible" ? was[k] : undefined) && givesMore(k, g, u.access[k])).map(([k]) => features.find((f) => f.key === k)?.name ?? k);
      if (over.length) throw new ForbiddenException({ message: "You cannot give more access than you have yourself", problems: over });
    }
    const roleAccess = { ...stored, [level]: next } as unknown as Prisma.JsonObject; const rows = await this.effect(t, { roleAccess }); const batchId = randomUUID();
    const people = rows.map(({ x, changes }) => ({ id: x.id, name: x.name, role: x.role, changes }));
    if (dry) return { people };
    await this.prisma.tenant.update({ where: { id: t.id }, data: { roleAccess } });
    const keys = [...new Set([...Object.keys(was), ...Object.keys(will)])].filter((k) => text(k, was[k]) !== text(k, will[k]));
    if (keys.length) await this.prisma.accessChange.create({ data: { tenantId: t.id, subject: LEVEL_LABEL[level], kind: "ROLE_ACCESS", before: ownEntries(was, keys) as object, after: ownEntries(will, keys) as object, features: keys, reason: reason || null, ...this.by(u), batchId } });
    await this.audit.log(u, "role.access_changed", { entityType: "role", entityId: level, before: stored[level] ?? {}, after: next });
    await this.cascade(u, t, rows, reason || null, batchId);
    return { people };
  }

  /** How far the Console lets each feature go in one organisation. */
  async limits(u: AuthUser, input: Record<string, { level: Grant["level"]; actions?: AccessAction[] } | null>, reason?: string, dry = false) {
    if (!u.asConsole) throw new ForbiddenException("Only the Console Admin sets these limits");
    const t = await this.org(u); const base = await this.catalog.features(); const now = t.featureLimits as unknown as FeatureLimits; const next: FeatureLimits = { ...now };
    for (const [k, l] of Object.entries(input)) {
      const f = base.find((x) => x.key === k); if (!f) throw new BadRequestException(`${k}: no such feature`);
      if (k === "users" && l && (l.level !== "full" || l.actions)) throw new BadRequestException("Managing its own people is part of every organisation. Limit single administrators instead.");
      const c = !l ? null : l.level === "none" ? { level: "none" as const } : l.actions ? tidyActions(k, l.actions, f.maxLevel) : { level: l.level };
      if (!c || (!("actions" in c && c.actions) && actionsAt(k, c.level).length === featureActions(k, f.maxLevel).length)) delete next[k]; else next[k] = c;
    }
    const featureLimits = next as unknown as Prisma.JsonObject; const rows = await this.effect(t, { featureLimits });
    const keys = [...new Set([...Object.keys(now), ...Object.keys(next)])].filter((k) => JSON.stringify(now[k]) !== JSON.stringify(next[k]));
    if (!dry && keys.length) {
      const batchId = randomUUID();
      await this.prisma.tenant.update({ where: { id: t.id }, data: { featureLimits } });
      await this.prisma.accessChange.create({ data: { tenantId: t.id, subject: t.name, kind: "LIMITS", before: Object.fromEntries(keys.map((k) => [k, now[k] ?? null])) as object, after: Object.fromEntries(keys.map((k) => [k, next[k] ?? null])) as object, features: keys, reason: reason || null, ...this.by(u), batchId } });
      await this.audit.log(u, "platform.client_feature_limits", { entityType: "tenant", entityId: t.id, before: now, after: next, details: { reason } });
      await this.control.noted(u, keys.map((k) => ({ feature: k, scope: "TENANT" as const, tenantId: t.id, tenantName: t.name, before: { limit: now[k] ?? null }, after: { limit: next[k] ?? null }, reason: reason || null })));
      await this.cascade(u, t, rows, reason || null, batchId);
    }
    return { changed: keys, people: rows.map(({ x, changes }) => ({ id: x.id, name: x.name, role: x.role, changes })) };
  }

  /** Whose access a person's access comes from. */
  async setManager(u: AuthUser, id: string, managerId: string | null, reason?: string, dry = false) {
    this.need(u, "manage");
    const x = await this.people.manageable(u, id); const t = await this.org(u); const all = await this.everyone(t.id); const byId = new Map(all.map((p) => [p.id, p]));
    if (id === t.primaryAdminId) throw new BadRequestException("The primary Super Admin stands at the top");
    if (managerId === t.primaryAdminId) managerId = null;
    if (managerId === x.managedById) return { changes: [], below: [] };
    const boss = managerId ? byId.get(managerId) : null;
    if (managerId) {
      if (!boss || boss.status !== "ACTIVE") throw new BadRequestException("Choose an active administrator");
      if (boss.role === "MEMBER" || ORDER[boss.role ?? "MEMBER"] < ORDER[x.role ?? "MEMBER"]) throw new BadRequestException("Choose somebody with the same or a higher role");
      for (let up: string | null | undefined = managerId, i = 0; up && i < 50; up = byId.get(up)?.managedById, i++) if (up === id) throw new BadRequestException("This would put a person below themselves");
      if (!isOwner(u) && managerId !== u.id) { const scope = await this.prisma.user.findFirst({ where: { AND: [{ id: managerId }, await this.people.visible(u)] } }); if (!scope) throw new ForbiddenException("You can only choose people you look after"); }
    } else if (!isOwner(u) && u.level !== "super") throw new ForbiddenException("Only Super Admins can place people directly under the organisation");
    const [was, will] = [await this.catalog.accessMap(t, all), await this.catalog.accessMap(t, all.map((p) => (p.id === id ? { ...p, managedById: managerId } : p)))];
    const [before, after] = [was.get(id)!, will.get(id)!];
    if (!isOwner(u) && Object.keys(after).some((k) => givesMore(k, after[k], before[k]) && givesMore(k, after[k], u.access[k]))) throw new ForbiddenException("This would give the person more access than you have yourself");
    const lib = await this.library(t); const d = differences(before, after, lib.names); const name = (v: string | null) => (v ? byId.get(v)?.name ?? null : null);
    const below = all.filter((p) => p.id !== id && p.status !== "ARCHIVED").map((p) => ({ id: p.id, name: p.name, role: p.role, changes: differences(was.get(p.id)!, will.get(p.id)!, lib.names) })).filter((r) => r.changes.length);
    if (dry) return { changes: d, below };
    await this.prisma.user.update({ where: { id }, data: { managedById: managerId } });
    await this.note(u, x, "MANAGER", { manager: name(x.managedById), access: Object.fromEntries(d.map((c) => [c.feature, c.from])) }, { manager: name(managerId), access: Object.fromEntries(d.map((c) => [c.feature, c.to])) }, reason, d.map((c) => c.feature));
    for (const b of below) await this.note(u, b, "CASCADE", Object.fromEntries(b.changes.map((c) => [c.feature, c.from])), Object.fromEntries(b.changes.map((c) => [c.feature, c.to])), reason, b.changes.map((c) => c.feature));
    await this.audit.log(u, "user.manager_changed", { entityType: "user", entityId: id, before: { managedById: x.managedById }, after: { managedById: managerId }, details: { reason } });
    await this.people.refreshOrganisation(t.id);
    return { changes: d, below };
  }

  /** Puts back what a change took away (or takes away what it gave), as far as the person doing it may. */
  async restore(u: AuthUser, changeId: string, only?: string[], reason?: string) {
    if (!/^\d+$/.test(changeId)) throw new NotFoundException("Change not found");
    const c = await this.prisma.accessChange.findFirst({ where: { id: BigInt(changeId), tenantId: u.tenantId as string, result: "APPLIED", kind: { in: ["ACCESS", "TEMPLATE", "REQUEST", "RESTORED"] } } });
    if (!c?.userId) throw new NotFoundException("This entry cannot be restored");
    const was = c.before as Record<string, { own: Grant | null }>; const now = new Date();
    const keys = Object.keys(was).filter((k) => !only?.length || only.includes(k));
    if (!keys.length) throw new BadRequestException("Choose what to restore");
    const access = Object.fromEntries(keys.map((k) => { const g = was[k].own; const live = g && currentGrants({ [k]: g }, now)[k]; if (!live) return [k, null]; const { then: _t, ...rest } = live; return [k, rest]; }));
    return this.apply(u, [c.userId], { kind: "access", access, replace: false }, reason || `Restored to the state before ${c.at.toISOString().slice(0, 16).replace("T", " ")} UTC`, { kind: "RESTORED" });
  }

  // ---------------------------------------------------------------- requests
  async request(u: AuthUser, body: unknown) {
    const b = parse(z.object({ feature: z.string().max(60), level: z.enum(["view", "edit", "full"]).optional(), actions: z.array(z.string()).max(9).optional(), reason: z.string().trim().min(3, "Say briefly what you need it for").max(500), until: z.coerce.date().optional() }), body);
    const t = await this.org(u); const f = (await this.library(t)).features.find((x) => x.key === b.feature);
    if (!f || !f.levels.includes(u.level as RoleLevel) || u.isPrimary) throw new BadRequestException("This cannot be requested for your role");
    const has = featureActions(f.key, f.maxLevel); const want = b.actions?.length ? tidyActions(f.key, has.filter((a) => b.actions!.includes(a)), f.maxLevel) : { level: b.level ?? "view" as const };
    if (!givesMore(f.key, want, u.access[f.key])) throw new BadRequestException("You have this already");
    if (b.until && b.until <= new Date()) throw new BadRequestException("The end date must be in the future");
    if (await this.prisma.accessRequest.findFirst({ where: { userId: u.id, feature: f.key, status: "PENDING" } })) throw new BadRequestException("You already asked for this. Your administrator has not decided yet.");
    const r = await this.prisma.accessRequest.create({ data: { tenantId: t.id, userId: u.id, feature: f.key, level: want.level, actions: grantedActions(f.key, want), reason: b.reason, until: b.until } });
    await this.audit.log(u, "access.requested", { entityType: "user", entityId: u.id, details: { feature: f.key, level: want.level, reason: b.reason } });
    await this.notify.send(await this.deciders(t, u), { tenantId: t.id, category: "approval", type: "access.requested", params: { name: u.name, what: f.name }, link: "/access/requests" });
    return { id: r.id };
  }
  /** The administrator above, when they may decide; otherwise the owner and the Super Admins. */
  private async deciders(t: Org, u: AuthUser): Promise<string[]> {
    const me = await this.prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    const boss = me.managedById ? await this.prisma.user.findFirst({ where: { id: me.managedById, tenantId: t.id, status: "ACTIVE" } }) : null;
    if (boss && allowsAction((await this.catalog.accessOf(t, boss)).users, "manage")) return [boss.id];
    return u.level === "super" ? [t.primaryAdminId].filter(Boolean) as string[] : (await this.notify.superAdmins(t.id)).filter((x) => x !== u.id);
  }
  async decide(u: AuthUser, id: string, body: unknown) {
    const b = parse(z.object({ approve: z.boolean(), note: z.string().trim().max(500).optional(), until: z.coerce.date().nullable().optional() }), body);
    this.need(u, "manage");
    const r = await this.prisma.accessRequest.findFirst({ where: { id, tenantId: u.tenantId as string } });
    if (!r || r.status !== "PENDING") throw new NotFoundException("This request has been decided already");
    const x = await this.people.manageable(u, r.userId); const t = await this.org(u); const f = (await this.library(t)).features.find((k) => k.key === r.feature);
    if (b.approve) {
      if (!f) throw new BadRequestException("Your organisation no longer has this feature");
      const now = (await this.catalog.accessOf(t, x))[r.feature]; const until = b.until === undefined ? r.until : b.until;
      const want = tidyActions(r.feature, [...new Set([...grantedActions(r.feature, now), ...(r.actions as AccessAction[])])], f.maxLevel);
      const plan = await this.apply(u, [x.id], { kind: "access", access: { [r.feature]: { ...want, visibility: "visible", ...(until ? { until: until.toISOString() } : {}) } }, replace: false }, b.note || `Requested: ${r.reason}`, { kind: "REQUEST", quiet: true });
      if (!plan.people[0].changes.length) throw new BadRequestException(`${x.name} would still not get this, because the administrator above them does not have it. Change that first.`);
    } else await this.note(u, x, "REQUEST", { requested: { feature: r.feature, level: r.level } }, { decision: "DECLINED" }, b.note, [r.feature]);
    await this.prisma.accessRequest.update({ where: { id }, data: { status: b.approve ? "APPROVED" : "DECLINED", decidedById: u.id, decidedAt: new Date(), decisionNote: b.note || null } });
    await this.audit.log(u, b.approve ? "access.request_approved" : "access.request_declined", { entityType: "user", entityId: x.id, details: { feature: r.feature, level: r.level, note: b.note } });
    await this.notify.send([x.id], { tenantId: t.id, category: "announcement", type: "access.decided", params: { what: f?.name ?? r.feature, decision: b.approve ? "approved" : "declined" }, link: "/access/mine" });
    return { ok: true };
  }

  // ---------------------------------------------------------------- temporary access
  /** Access that has ended stops by the clock, on the very next request. This tidies up, records it and tells the person. */
  async endTemporary(now = new Date()) {
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`SELECT id FROM "User" WHERE access::text LIKE '%"until"%' LIMIT 1000`;
    let ended = 0;
    for (const { id } of rows) {
      const x = await this.prisma.user.findUnique({ where: { id }, include: { tenant: { include: { plan: true } } } }); if (!x?.tenant) continue;
      const own = x.access as unknown as Grants; const keys = Object.keys(own).filter((k) => own[k].until && new Date(own[k].until!) <= now); if (!keys.length) continue;
      const next = currentGrants(own, now); const names = new Map((await this.catalog.features()).map((f) => [f.key, f.name]));
      // Someone may have changed the same person a moment ago: then the next round looks again.
      const done = await this.prisma.user.updateMany({ where: { id, updatedAt: x.updatedAt }, data: { access: next as object } }); if (!done.count) continue;
      await this.prisma.accessChange.create({ data: { tenantId: x.tenant.id, userId: id, subject: x.name, kind: "EXPIRED", before: ownEntries(own, keys) as object, after: ownEntries(next, keys) as object, features: keys, reason: "The agreed time was over", byName: "SampBidX", byRole: "system" } });
      await this.audit.log(null, "user.access_expired", { tenantId: x.tenant.id, entityType: "user", entityId: id, before: ownEntries(own, keys), after: ownEntries(next, keys) });
      this.people.refresh([id]); ended++;
      await this.notify.send([id], { tenantId: x.tenant.id, category: "announcement", type: "access.ended", params: { what: keys.map((k) => names.get(k) ?? k).join(", ") }, link: "/access/mine", email: false });
    }
    return ended;
  }

  /** The Console makes another Super Admin the owner, for example before the present one is archived. */
  async replaceOwner(u: AuthUser, userId: string, reason: string) {
    if (!u.asConsole) throw new ForbiddenException("Console Admin only");
    const t = await this.org(u); const next = await this.prisma.user.findFirst({ where: { id: userId, tenantId: t.id, role: "SUPER_ADMIN", status: "ACTIVE", activatedAt: { not: null } } });
    if (!next || next.id === t.primaryAdminId) throw new BadRequestException("Choose another active Super Admin of this organisation");
    const was = t.primaryAdminId ? await this.prisma.user.findUnique({ where: { id: t.primaryAdminId }, select: { id: true, name: true } }) : null;
    await this.handOver(t.id, was?.id ?? null, next.id);
    await this.note(u, next, "OWNER", { owner: was?.name ?? null }, { owner: next.name }, reason);
    await this.audit.log(u, "platform.client_owner_replaced", { entityType: "user", entityId: next.id, before: { primaryAdminId: was?.id }, after: { primaryAdminId: next.id }, details: { reason } });
    await this.people.refreshOrganisation(t.id);
  }
  /** The new owner has everything. The former one stays a Super Admin with full access whom the owner can now limit. */
  async handOver(tenantId: string, from: string | null, to: string) {
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: to }, data: { access: {}, accessTemplate: null, managedById: null } }),
      this.prisma.tenant.update({ where: { id: tenantId }, data: { primaryAdminId: to } }),
      ...(from ? [this.prisma.user.update({ where: { id: from }, data: { mayManageSuperAdmins: true, managedById: null } })] : []),
    ]);
  }
  parseOp = (x: unknown) => parse(operation, x);
}
