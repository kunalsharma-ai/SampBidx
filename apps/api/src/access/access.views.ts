import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, type OrgRole, type User } from "@prisma/client";
import type { Response } from "express";
import {
  ACCESS_ACTIONS, ACCESS_TEMPLATES, ACTION_INFO, allowsAction, currentGrants, effectiveAccess, featureActions, grantedActions, LEVEL_LABEL, needsOf, templateGrants,
  type AccessAction, type Grants, type RoleLevel,
} from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CatalogService } from "../common/catalog.service";
import type { AuthUser } from "../common/context";
import { takeSeat, withTeamsBelow, seats } from "../common/organisation";
import { sendTable } from "../common/table";
import { createPendingUser } from "../common/users";
import { parse, z } from "../common/zod";
import { ActivationService, type InvitationState } from "../auth/activation.service";
import { NotifyService } from "../notifications/notify.service";
import { OWN_PHONE, phoneFor, tellChanged } from "../people/phone";
import { adminRights, isOwner, PeopleService, profile } from "../organisation/people.service";
import { AccessService, statusOf } from "./access.service";
import { grantInput, isLess, levelName, ORDER, roleEnum, stateOf, type EffectiveMap } from "./access.plan";

const TEAM = { workspace: { select: { id: true, name: true, kind: true, archivedAt: true } }, ...OWN_PHONE } as const;
type Row = Prisma.UserGetPayload<{ include: typeof TEAM }>;

/** Tabs of the user directory. "All" and the role tabs leave out archived accounts, which have their own tab. */
const VIEWS: Record<string, Prisma.UserWhereInput> = {
  all: { status: { not: "ARCHIVED" } },
  super_admins: { status: { not: "ARCHIVED" }, role: "SUPER_ADMIN" },
  admins: { status: { not: "ARCHIVED" }, role: "ADMIN" },
  members: { status: { not: "ARCHIVED" }, role: "MEMBER" },
  active: { status: "ACTIVE", activatedAt: { not: null } },
  invited: { status: "ACTIVE", activatedAt: null },
  inactive: { status: "INACTIVE" },
  archived: { status: "ARCHIVED" },
};
/** Not a tab of its own in the counts: everybody who cannot sign in. */
const CLOSED: Prisma.UserWhereInput = { status: { not: "ACTIVE" } };
type Dir = "asc" | "desc";
const SORTS: Record<string, (d: Dir) => Prisma.UserOrderByWithRelationInput[]> = {
  name: (d) => [{ name: d }], email: (d) => [{ email: d }], role: (d) => [{ role: d }, { name: "asc" }], status: (d) => [{ status: d }, { name: "asc" }],
  team: (d) => [{ workspace: { name: d } }, { name: "asc" }], number: (d) => [{ userNo: d }], created: (d) => [{ createdAt: d }], lastLogin: (d) => [{ lastLoginAt: { sort: d, nulls: "last" } }],
};
const page = { page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(200).default(40) };
const HISTORY_KINDS = ["ACCESS", "CASCADE", "ROLE", "REACH", "MANAGER", "STATUS", "SESSIONS", "PASSWORD", "TEMPLATE", "ROLE_ACCESS", "LIMITS", "REQUEST", "EXPIRED", "OWNER", "CREATED", "RESTORED"] as const;

/** Everything the screens of User & Access Management read. A person sees the people they look after and nobody else. */
@Injectable()
export class AccessViews {
  constructor(private prisma: PrismaService, private audit: AuditService, private catalog: CatalogService, private people: PeopleService, private access: AccessService, private activation: ActivationService, private notify: NotifyService) {}

  private tid = (u: AuthUser) => u.tenantId as string;

  // ---------------------------------------------------------------- what can be given
  async capabilities(u: AuthUser) {
    const t = await this.access.org(u); const allocated = new Set(this.catalog.allocation(t));
    const [catalog, modules] = await Promise.all([this.catalog.featuresOf(t), this.prisma.featureModule.findMany({ orderBy: { sortOrder: "asc" } })]);
    return {
      modules, actions: ACCESS_ACTIONS.map((key) => ({ key, ...ACTION_INFO[key] })),
      features: catalog.filter((f) => f.enabled && allocated.has(f.key) && f.maxLevel !== "none").map((f) => ({
        ...f, state: f.locked ? "locked" : f.implemented ? "active" : "not_live", mine: u.access[f.key]?.level ?? "none", mineActions: grantedActions(f.key, u.access[f.key]),
        actions: featureActions(f.key, f.maxLevel).filter((a) => !f.only || f.only.includes(a)), needs: needsOf(f.key, f.maxLevel),
      })),
    };
  }

  // ---------------------------------------------------------------- directory
  private present(x: Row, primaryAdminId: string | null) {
    return {
      id: x.id, number: x.userNo, name: x.name, email: x.email, username: x.username, title: x.title, department: x.department, employeeCode: x.employeeCode, ...phoneFor(x), role: x.role, primary: x.id === primaryAdminId,
      team: x.workspace ? { id: x.workspace.id, name: x.workspace.name, kind: x.workspace.kind, archived: !!x.workspace.archivedAt } : null, status: x.status, archivedAt: x.archivedAt, suspended: statusOf(x) === "SUSPENDED", statusReason: x.statusReason, statusChangedAt: x.statusChangedAt,
      manageScope: x.manageScope, managedTeamIds: x.managedTeamIds, mayManageAdmins: x.mayManageAdmins, mayManageSuperAdmins: x.mayManageSuperAdmins, ownAccess: Object.keys(currentGrants(x.access as unknown as Grants)).length,
      activatedAt: x.activatedAt, mfaEnabled: x.mfaEnabled, locked: !!(x.lockedUntil && x.lockedUntil > new Date()), lastLoginAt: x.lastLoginAt, createdAt: x.createdAt,
    };
  }
  /** Adds how the invitation of people who have not activated their account yet is doing. */
  private async withInvitations<T extends { id: string; activatedAt: Date | null }>(rows: T[]): Promise<(T & { invitation: InvitationState | null })[]> {
    const states = await this.activation.states(rows.filter((x) => !x.activatedAt).map((x) => x.id));
    return rows.map((x) => ({ ...x, invitation: states.get(x.id) ?? null }));
  }

  /** Access of every person of the organisation, and what each role normally gets. */
  private async picture(u: AuthUser) {
    const t = await this.access.org(u); const all = await this.prisma.user.findMany({ where: { tenantId: t.id, deletedAt: null } });
    const [map, features, allocation, modules] = [await this.catalog.accessMap(t, all), await this.catalog.featuresOf(t), this.catalog.allocation(t), await this.prisma.featureModule.findMany({ orderBy: { sortOrder: "asc" } })];
    const usual = {} as Record<RoleLevel, EffectiveMap>;
    for (const l of ["super", "admin", "member"] as const) usual[l] = effectiveAccess(features, allocation, { level: l, grants: l === "super" ? {} : await this.catalog.roleGrantsOf(t, l) });
    const open = features.filter((f) => f.enabled && allocation.includes(f.key) && f.maxLevel !== "none");
    return { t, all, byId: new Map(all.map((x) => [x.id, x])), map, usual, features: open, modules: modules.filter((m) => open.some((f) => f.module === m.key)), templates: await this.templateNames(t.id) };
  }
  private async templateNames(tenantId: string) {
    return new Map<string, { name: string; tone: string }>([...ACCESS_TEMPLATES.map((x) => [`builtin:${x.key}`, { name: x.name, tone: x.tone }] as const), ...(await this.prisma.accessTemplate.findMany({ where: { tenantId }, select: { id: true, name: true, tone: true } })).map((x) => [x.id, { name: x.name, tone: x.tone }] as const)]);
  }
  /** One line about a person's access for lists and cards. */
  private summary(p: Awaited<ReturnType<AccessViews["picture"]>>, x: Pick<User, "id" | "role" | "managedById" | "accessTemplate" | "access">) {
    const e = p.map.get(x.id) ?? {}; const level = levelName(x.role); const on = (k: string) => !!e[k] && e[k].level !== "none";
    const mine = p.features.filter((f) => f.levels.includes(level)); const boss = x.managedById ? p.byId.get(x.managedById) : null;
    const temporary = mine.filter((f) => e[f.key]?.until).map((f) => ({ feature: f.key, name: f.name, until: e[f.key].until! })).sort((a, b) => a.until.localeCompare(b.until));
    return {
      modules: p.modules.map((m) => { const own = mine.filter((f) => f.module === m.key); return { key: m.key, name: m.name, icon: m.icon, on: own.filter((f) => on(f.key)).length, of: own.length }; }).filter((m) => m.of),
      features: { on: mine.filter((f) => on(f.key)).length, of: mine.length }, less: mine.filter((f) => isLess(f.key, e[f.key], p.usual[level][f.key])).length, temporary,
      manager: boss ? { id: boss.id, name: boss.name } : null, template: x.accessTemplate ? { id: x.accessTemplate, ...(p.templates.get(x.accessTemplate) ?? { name: "Removed template", tone: "#64748b" }) } : null,
    };
  }

  async directory(u: AuthUser, q: Record<string, string | undefined>) {
    const f = parse(z.object({
      view: z.enum(["all", "super_admins", "admins", "members", "active", "invited", "inactive", "archived", "closed"]).default("all"), q: z.string().trim().max(120).optional(), team: z.string().optional(), manager: z.string().optional(),
      sort: z.enum(["name", "email", "role", "status", "team", "number", "created", "lastLogin"]).default("name"), dir: z.enum(["asc", "desc"]).default("asc"),
      page: page.page, pageSize: z.coerce.number().int().min(1).max(500).default(50),
    }), q);
    const seen = await this.people.visible(u);
    const c = f.q ? { contains: f.q, mode: "insensitive" as const } : null;
    const teams = f.team && f.team !== "none" ? await withTeamsBelow(this.prisma, this.tid(u), [f.team]) : null;
    const where: Prisma.UserWhereInput = { AND: [seen, f.view === "closed" ? CLOSED : VIEWS[f.view], ...(f.manager ? [{ managedById: f.manager === "none" ? null : f.manager }] : []), ...(f.team === "none" ? [{ workspaceId: null }] : teams ? [{ workspaceId: { in: teams } }] : []), ...(c ? [{ OR: [{ name: c }, { email: c }, { username: c }, { title: c }, { department: c }, { employeeCode: c }, { workspace: { name: c } }, ...(/^\d{1,9}$/.test(f.q as string) ? [{ userNo: Number(f.q) }] : [])] }] : [])] };
    const [total, rows, ...counts] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({ where, include: TEAM, orderBy: [...SORTS[f.sort](f.dir), { id: "asc" }], skip: (f.page - 1) * f.pageSize, take: f.pageSize }),
      ...Object.values(VIEWS).map((v) => this.prisma.user.count({ where: { AND: [seen, v] } })),
    ]);
    const p = await this.picture(u);
    return { total, page: f.page, pageSize: f.pageSize, counts: Object.fromEntries(Object.keys(VIEWS).map((k, i) => [k, counts[i]])), items: (await this.withInvitations(rows.map((x) => this.present(x, p.t.primaryAdminId)))).map((x) => ({ ...x, summary: this.summary(p, p.byId.get(x.id)!) })) };
  }

  private async find(u: AuthUser, id: string) {
    const x = await this.prisma.user.findFirst({ where: { AND: [{ id }, await this.people.visible(u)] }, include: TEAM });
    if (!x) throw new NotFoundException("User not found");
    return x;
  }

  /** One person with everything that decides what they can do, and who decided it. */
  async person(u: AuthUser, id: string) {
    const x = await this.find(u, id); const p = await this.picture(u); const t = p.t; const level = levelName(x.role);
    // The same rules the actions use, so the screen offers only what will work.
    const allowed = async (sensitive: boolean) => this.people.manageable(u, id, sensitive).then(() => true, () => false);
    const may = (a: AccessAction) => allowsAction(u.access.users, a) && u.access.users.level !== "view";
    const [edit, manage] = [may("edit") && (await allowed(false)), await allowed(true)];
    const changes = await this.prisma.accessChange.findMany({ where: { tenantId: t.id, userId: id, result: "APPLIED", features: { isEmpty: false } }, orderBy: { id: "desc" }, take: 500, select: { id: true, features: true, byName: true, byRole: true, at: true, reason: true, kind: true } });
    const last: Record<string, { id: string; by: string; at: Date; reason: string | null; kind: string }> = {};
    for (const c of changes) for (const k of c.features) last[k] ??= { id: c.id.toString(), by: c.byName, at: c.at, reason: c.reason, kind: c.kind };
    const boss = x.managedById ? p.byId.get(x.managedById) : null; const name = (v: string | null) => (v ? p.byId.get(v)?.name ?? null : null);
    const below = p.all.filter((y) => y.managedById === id && y.status !== "ARCHIVED");
    const chain: { id: string; name: string; role: OrgRole | null }[] = [];
    for (let b = boss, i = 0; b && i < 12; b = b.managedById ? p.byId.get(b.managedById) : null, i++) chain.unshift({ id: b.id, name: b.name, role: b.role });
    const owner = t.primaryAdminId && t.primaryAdminId !== id && !chain.some((c) => c.id === t.primaryAdminId) ? p.byId.get(t.primaryAdminId) : null;
    return {
      ...(await this.withInvitations([this.present(x, t.primaryAdminId)]))[0], createdBy: name(x.createdById), archivedBy: name(x.archivedById), statusChangedBy: name(x.statusChangedById),
      access: Object.fromEntries(Object.entries(currentGrants(x.access as unknown as Grants)).map(([k, g]) => { const { then: _t, ...rest } = g; return [k, rest]; })),
      roleAccess: level === "super" ? Object.fromEntries(p.features.filter((f) => f.levels.includes("super")).map((f) => [f.key, { level: f.maxLevel, visibility: "visible" }])) : await this.catalog.roleGrantsOf(t, level),
      effective: p.map.get(id), above: boss ? Object.fromEntries(p.features.map((f) => [f.key, stateOf(f.key, p.map.get(boss.id)?.[f.key])])) : null, last, summary: this.summary(p, x),
      chain: [...(owner ? [{ id: owner.id, name: owner.name, role: owner.role }] : []), ...chain], below: below.map((y) => ({ id: y.id, name: y.name, role: y.role })),
      managers: p.all.filter((y) => y.id !== id && y.id !== t.primaryAdminId && y.status === "ACTIVE" && y.role !== "MEMBER" && ORDER[y.role ?? "MEMBER"] >= ORDER[x.role ?? "MEMBER"]).map((y) => ({ id: y.id, name: y.name, role: y.role })),
      rights: { edit, manage: manage && (may("manage") || may("delete") || may("edit")), access: manage && may("manage") && x.id !== t.primaryAdminId, status: manage && may("delete"), security: manage && may("edit"), role: manage && may("manage") && x.id !== t.primaryAdminId },
      sessions: await this.prisma.session.count({ where: { userId: id, revokedAt: null, expiresAt: { gt: new Date() } } }),
    };
  }

  async personActivity(u: AuthUser, id: string) {
    await this.find(u, id);
    const [rows, logins] = await Promise.all([
      this.prisma.auditLog.findMany({ where: { tenantId: this.tid(u), OR: [{ actorId: id }, { entityType: "user", entityId: id }], ...(u.asConsole ? { entityType: "user" } : {}) }, orderBy: { at: "desc" }, take: 100 }),
      this.prisma.loginEvent.findMany({ where: { userId: id }, orderBy: { at: "desc" }, take: 25, select: { at: true, success: true, reason: true, ip: true, userAgent: true } }),
    ]);
    // What was done to the account is shown in full. What the person did in the business is shown by name only, and not at all to the Console.
    return { events: rows.map((r) => { const account = r.entityType === "user" && r.entityId === id; return { id: r.id.toString(), at: r.at, action: r.action, by: r.actorName ?? r.actorEmail, own: r.actorId === id, ...(account ? { before: r.before, after: r.after, details: r.details } : {}) }; }), logins };
  }

  async create(u: AuthUser, body: unknown) {
    const b = parse(z.object({
      name: z.string().trim().min(2, "Enter the person's name").max(120), email: z.string().trim().toLowerCase().email("Enter a valid email"),
      role: roleEnum.default("MEMBER"), workspaceId: z.string().uuid().nullable().optional(), template: z.string().max(60).optional(), ...profile,
    }).extend(adminRights.shape), body);
    this.access.need(u, "create");
    this.people.assertMayGiveRole(u, b.role);
    const workspaceId = await this.people.checkTeam(u, b.role, b.workspaceId);
    const rights = await this.people.checkAdminRights(u, b.role, b);
    const t = await this.access.org(u);
    let extra: { access?: object; accessTemplate?: string } = {};
    if (b.template) {
      const tpl = await this.access.template(u, t, b.template);
      extra = { access: templateGrants(await this.catalog.featuresOf(t), this.catalog.allocation(t), levelName(b.role), tpl.access, tpl.everything, isOwner(u) ? null : u.access).access, accessTemplate: tpl.id };
    }
    const taken = () => new BadRequestException({ message: "Someone already uses this email", fields: [{ path: "email", message: "Already in use" }] });
    if (await this.prisma.user.findUnique({ where: { email: b.email } })) throw taken();
    const created = await this.prisma.$transaction(async (tx) => {
      await takeSeat(tx, this.catalog, t.id);
      return createPendingUser(tx, { tenantId: t.id, email: b.email, name: b.name, role: b.role, workspaceId, ...extra, ...this.people.origin(u), ...rights, title: b.title || null, department: b.department || null, employeeCode: b.employeeCode || null, phone: b.phone || null, createdById: u.id });
    }).catch(async (e: unknown) => { throw (await this.prisma.user.findUnique({ where: { email: b.email } })) ? taken() : e; });
    await this.audit.log(u, "user.created", { entityType: "user", entityId: created.id, details: { email: created.email, role: b.role, workspaceId, template: b.template, ...rights } });
    await this.access.note(u, created, "CREATED", {}, { role: b.role, template: b.template ? (await this.templateNames(t.id)).get(b.template)?.name : undefined });
    return { id: created.id, username: created.email, loginUrl: `${process.env.WEB_ORIGIN ?? "http://localhost:3000"}/w/${t.slug}`, invitation: await this.activation.invite(created.id, u) };
  }

  /** Name, contact details and team. Role, status and access have their own actions. */
  async update(u: AuthUser, id: string, body: unknown) {
    const b = parse(z.object({ name: z.string().trim().min(2).max(120).optional(), workspaceId: z.string().uuid().nullable().optional(), ...profile }).strict(), body);
    this.access.need(u, "edit");
    const target = await this.people.manageable(u, id, b.workspaceId !== undefined);
    if (b.workspaceId && target.role === "SUPER_ADMIN") throw new BadRequestException("Super Admins cover the whole organisation, so they have no team");
    if (b.workspaceId !== undefined) b.workspaceId = await this.people.checkTeam(u, target.role ?? "MEMBER", b.workspaceId);
    // A phone number the person entered themselves is theirs: administrators cannot replace it.
    const own = b.phone !== undefined ? await this.prisma.profile.findUnique({ where: { userId: id }, select: { ownPhone: true } }) : null;
    if (own?.ownPhone) delete b.phone;
    await this.prisma.user.update({ where: { id }, data: b });
    const keys = Object.keys(b) as (keyof typeof b)[];
    await this.audit.log(u, "user.updated", { entityType: "user", entityId: id, before: Object.fromEntries(keys.map((k) => [k, target[k]])), after: b });
    await tellChanged(this.notify, u, id, target, b);
    this.people.refresh([id]);
    return { ok: true };
  }
  /** The old password stops working and the person gets a link by e-mail to choose a new one. */
  async resetPassword(u: AuthUser, id: string) {
    this.access.need(u, "edit");
    const target = await this.people.manageable(u, id);
    const link = await this.activation.resetPassword(id, u);
    await this.audit.log(u, "user.password_reset", { entityType: "user", entityId: id });
    await this.access.note(u, target, "PASSWORD", {}, { passwordReset: true });
    return { username: target.email, link };
  }
  async unlock(u: AuthUser, id: string) {
    this.access.need(u, "edit");
    await this.people.manageable(u, id);
    await this.prisma.user.update({ where: { id }, data: { failedLogins: 0, lockedUntil: null } });
    await this.audit.log(u, "user.unlocked", { entityType: "user", entityId: id });
    return { ok: true };
  }
  async resend(u: AuthUser, id: string) {
    this.access.need(u, "create");
    await this.people.manageable(u, id);
    return this.activation.resend(id, u);
  }

  // ---------------------------------------------------------------- overview
  async overview(u: AuthUser) {
    const p = await this.picture(u); const seen = new Set((await this.prisma.user.findMany({ where: await this.people.visible(u), select: { id: true } })).map((x) => x.id));
    const mine = p.all.filter((x) => seen.has(x.id)); const live = mine.filter((x) => x.status !== "ARCHIVED"); const on = live.filter((x) => x.status === "ACTIVE"); const ids = mine.map((x) => x.id); const day = 86400_000; const now = Date.now();
    const [requests, changes, failed, signedIn, s] = await Promise.all([
      this.prisma.accessRequest.count({ where: { tenantId: p.t.id, status: "PENDING", userId: { in: ids } } }),
      this.history(u, { pageSize: "6" }),
      this.prisma.loginEvent.count({ where: { userId: { in: ids }, success: false, at: { gt: new Date(now - 7 * day) } } }),
      this.prisma.session.findMany({ where: { userId: { in: ids }, revokedAt: null, expiresAt: { gt: new Date() }, lastSeenAt: { gt: new Date(now - 15 * 60_000) } }, select: { userId: true }, distinct: ["userId"] }),
      seats(this.prisma, this.catalog, p.t),
    ]);
    const temporary = live.flatMap((x) => this.summary(p, x).temporary.map((f) => ({ id: x.id, person: x.name, ...f }))).sort((a, b) => a.until.localeCompare(b.until)).slice(0, 8);
    const top = p.t.primaryAdminId;
    return {
      counts: { all: live.length, superAdmins: live.filter((x) => x.role === "SUPER_ADMIN").length, admins: live.filter((x) => x.role === "ADMIN").length, members: live.filter((x) => x.role === "MEMBER").length, active: on.filter((x) => x.activatedAt).length, invited: on.filter((x) => !x.activatedAt).length, suspended: live.filter((x) => statusOf(x) === "SUSPENDED").length, inactive: live.filter((x) => statusOf(x) === "INACTIVE").length, archived: mine.length - live.length, online: signedIn.length },
      seats: { capacity: s.capacity, active: s.active, available: s.available }, requests, temporary, changes: changes.items, failedSignIns: failed,
      attention: {
        noTwoStep: on.filter((x) => x.role !== "MEMBER" && x.activatedAt && !x.mfaEnabled).map((x) => ({ id: x.id, name: x.name })),
        idle: on.filter((x) => x.activatedAt && (!x.lastLoginAt || now - +x.lastLoginAt > 60 * day) && now - +x.createdAt > 60 * day).map((x) => ({ id: x.id, name: x.name })),
        lockedOut: on.filter((x) => x.lockedUntil && +x.lockedUntil > now).map((x) => ({ id: x.id, name: x.name })),
      },
      tree: live.map((x) => ({ id: x.id, name: x.name, title: x.title, role: x.role, primary: x.id === top, status: statusOf(x), pending: !x.activatedAt, managerId: x.id === top ? null : x.managedById && seen.has(x.managedById) ? x.managedById : top && seen.has(top) ? top : null, features: this.summary(p, x).features, less: this.summary(p, x).less })),
      modules: p.modules.map((m) => { const fs = p.features.filter((f) => f.module === m.key); const has = (x: User) => fs.some((f) => (p.map.get(x.id)?.[f.key]?.level ?? "none") !== "none"); return { key: m.key, name: m.name, icon: m.icon, features: fs.length, people: on.filter(has).length, of: on.length }; }),
    };
  }

  /** Who has a feature, for allocation and for taking a module back. */
  async holders(u: AuthUser) {
    const p = await this.picture(u); const rows = await this.prisma.user.findMany({ where: { AND: [await this.people.visible(u), { status: { not: "ARCHIVED" } }] }, select: { id: true }, orderBy: { name: "asc" } });
    const rights = new Map<string, boolean>(); const can = allowsAction(u.access.users, "manage") && u.access.users.level !== "view";
    for (const r of rows) rights.set(r.id, can && r.id !== p.t.primaryAdminId && (await this.people.manageable(u, r.id).then(() => true, () => false)));
    return rows.map((r) => { const x = p.byId.get(r.id)!; const e = p.map.get(x.id)!; const level = levelName(x.role); return { id: x.id, name: x.name, email: x.email, title: x.title, role: x.role, primary: x.id === p.t.primaryAdminId, status: statusOf(x), manage: rights.get(x.id), access: Object.fromEntries(p.features.filter((f) => f.levels.includes(level)).map((f) => [f.key, stateOf(f.key, e[f.key])])) }; });
  }

  /** Where people have less than their role normally gets, why, and who decided it. */
  async restrictions(u: AuthUser) {
    const p = await this.picture(u); const seen = await this.prisma.user.findMany({ where: { AND: [await this.people.visible(u), { status: { not: "ARCHIVED" } }] }, select: { id: true }, orderBy: { name: "asc" } }); const names = new Map(p.modules.map((m) => [m.key, m.name]));
    const changes = await this.prisma.accessChange.findMany({ where: { tenantId: p.t.id, userId: { in: seen.map((x) => x.id) }, result: "APPLIED", features: { isEmpty: false } }, orderBy: { id: "desc" }, take: 5000, select: { id: true, userId: true, features: true, byName: true, at: true, reason: true, kind: true } });
    const last = new Map<string, (typeof changes)[number]>(); for (const c of changes) for (const k of c.features) if (!last.has(`${c.userId}|${k}`)) last.set(`${c.userId}|${k}`, c);
    return seen.flatMap(({ id }) => {
      const x = p.byId.get(id)!; const level = levelName(x.role); const e = p.map.get(id)!; if (id === p.t.primaryAdminId) return [];
      const items = p.features.filter((f) => f.levels.includes(level) && isLess(f.key, e[f.key], p.usual[level][f.key])).map((f) => {
        const c = last.get(`${id}|${f.key}`); const now = e[f.key];
        return { feature: f.key, name: f.name, module: names.get(f.module) ?? f.module, usual: stateOf(f.key, p.usual[level][f.key]), now: stateOf(f.key, now), why: now?.capped ? "above" : now?.state === "locked" ? "locked" : "own", by: c?.byName ?? null, at: c?.at ?? null, reason: c?.reason ?? null, changeId: c && ["ACCESS", "TEMPLATE", "REQUEST", "RESTORED"].includes(c.kind) ? c.id.toString() : null };
      });
      return items.length ? [{ id, name: x.name, email: x.email, role: x.role, status: statusOf(x), manager: x.managedById ? p.byId.get(x.managedById)?.name ?? null : null, items }] : [];
    });
  }

  // ---------------------------------------------------------------- templates and custom roles
  async templates(u: AuthUser) {
    const t = await this.access.org(u); const [features, alloc] = [await this.catalog.featuresOf(t), this.catalog.allocation(t)]; const giver = isOwner(u) ? null : u.access;
    const used = new Map((await this.prisma.user.groupBy({ by: ["accessTemplate"], where: { tenantId: t.id, status: { not: "ARCHIVED" }, accessTemplate: { not: null } }, _count: true })).map((x) => [x.accessTemplate, x._count]));
    const own = await this.prisma.accessTemplate.findMany({ where: { tenantId: t.id }, orderBy: { name: "asc" } });
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: own.map((x) => x.createdById) } }, select: { id: true, name: true, isPlatform: true } })).map((x) => [x.id, x.isPlatform ? "SampBidX Console" : x.name]));
    const show = (role: RoleLevel, access: Grants, everything: boolean) => templateGrants(features, alloc, role, access, everything, giver);
    return [
      ...ACCESS_TEMPLATES.map((x) => { const r = show(x.role, x.access, x.key === "full_admin"); return { id: `builtin:${x.key}`, name: x.name, description: x.description, icon: x.icon, tone: x.tone, role: x.role, builtIn: true, access: r.access, cut: r.cut, used: used.get(`builtin:${x.key}`) ?? 0, by: null, updatedAt: null }; }),
      ...own.map((x) => { const role = levelName(x.role); const r = show(role, x.access as unknown as Grants, false); return { id: x.id, name: x.name, description: x.description, icon: x.icon, tone: x.tone, role, builtIn: false, access: r.access, cut: r.cut, used: used.get(x.id) ?? 0, by: names.get(x.createdById) ?? null, updatedAt: x.updatedAt }; }),
    ];
  }
  private templateBody = z.object({ name: z.string().trim().min(2, "Enter a name").max(60), description: z.string().trim().max(240).default(""), icon: z.string().max(40).default("shield"), tone: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#6366f1"), role: z.enum(["super", "admin", "member"]), access: z.record(z.string(), grantInput) });
  async saveTemplate(u: AuthUser, id: string | null, body: unknown) {
    const b = parse(this.templateBody, body); const t = await this.access.org(u); const role = b.role === "super" ? "SUPER_ADMIN" as const : b.role === "admin" ? "ADMIN" as const : "MEMBER" as const;
    this.access.need(u, "configure"); this.people.assertMayGiveRole(u, role);
    const before = id ? await this.prisma.accessTemplate.findFirst({ where: { id, tenantId: t.id } }) : null; if (id && !before) throw new NotFoundException("Template not found");
    if (ACCESS_TEMPLATES.some((x) => x.name.toLowerCase() === b.name.toLowerCase()) || (await this.prisma.accessTemplate.findFirst({ where: { tenantId: t.id, name: { equals: b.name, mode: "insensitive" }, ...(id ? { id: { not: id } } : {}) } }))) throw new BadRequestException({ message: "A template with this name already exists", fields: [{ path: "name", message: "Already in use" }] });
    const plain = Object.fromEntries(Object.entries(b.access).map(([k, g]) => { const { until: _u, ...rest } = g; return [k, rest]; }));
    const r = templateGrants(await this.catalog.featuresOf(t), this.catalog.allocation(t), b.role, plain, false, isOwner(u) ? null : u.access);
    if (r.cut.length) throw new BadRequestException({ message: "A template cannot hold more than you have yourself or than this role can have", problems: r.cut });
    const data = { name: b.name, description: b.description, icon: b.icon, tone: b.tone, role, access: r.access as object };
    const x = id ? await this.prisma.accessTemplate.update({ where: { id }, data: { ...data, updatedById: u.id } }) : await this.prisma.accessTemplate.create({ data: { ...data, tenantId: t.id, createdById: u.id } });
    await this.access.note(u, null, "TEMPLATE", before ? { name: before.name, access: before.access } : {}, { name: x.name, access: x.access });
    await this.audit.log(u, id ? "access.template_changed" : "access.template_created", { entityType: "accessTemplate", entityId: x.id, before: before?.access, after: x.access, details: { name: x.name } });
    return { id: x.id, users: await this.prisma.user.findMany({ where: { tenantId: t.id, accessTemplate: x.id, status: { not: "ARCHIVED" } }, select: { id: true, name: true } }) };
  }
  async removeTemplate(u: AuthUser, id: string) {
    this.access.need(u, "configure");
    const x = await this.prisma.accessTemplate.findFirst({ where: { id, tenantId: this.tid(u) } }); if (!x) throw new NotFoundException("Template not found");
    this.people.assertMayGiveRole(u, x.role);
    // People keep the access they have; only the name of the template goes.
    await this.prisma.$transaction([this.prisma.user.updateMany({ where: { tenantId: x.tenantId, accessTemplate: id }, data: { accessTemplate: null } }), this.prisma.accessTemplate.delete({ where: { id } })]);
    await this.access.note(u, null, "TEMPLATE", { name: x.name, access: x.access }, { removed: true });
    await this.audit.log(u, "access.template_removed", { entityType: "accessTemplate", entityId: id, before: x.access, details: { name: x.name } });
    return { ok: true };
  }

  // ---------------------------------------------------------------- history, sign-ins, sessions, requests
  private async scope(u: AuthUser) { return u.level === "super" ? null : (await this.prisma.user.findMany({ where: await this.people.visible(u), select: { id: true } })).map((x) => x.id); }

  async history(u: AuthUser, q: Record<string, string | undefined>) {
    const f = parse(z.object({ userId: z.string().optional(), kind: z.enum(HISTORY_KINDS).optional(), feature: z.string().max(60).optional(), result: z.enum(["APPLIED", "REFUSED"]).optional(), q: z.string().trim().max(120).optional(), from: z.coerce.date().optional(), to: z.coerce.date().optional(), ...page }), q);
    const ids = await this.scope(u); const c = f.q ? { contains: f.q, mode: "insensitive" as const } : null;
    const where: Prisma.AccessChangeWhereInput = { tenantId: this.tid(u), AND: [ids ? { userId: { in: ids } } : {}, f.userId ? { userId: f.userId } : {}, f.kind ? { kind: f.kind } : {}, f.feature ? { features: { has: f.feature } } : {}, f.result ? { result: f.result } : {}, f.from || f.to ? { at: { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lt: new Date(+f.to + 86400_000) } : {}) } } : {}, c ? { OR: [{ subject: c }, { byName: c }, { reason: c }] } : {}] };
    const [total, rows, names] = await Promise.all([this.prisma.accessChange.count({ where }), this.prisma.accessChange.findMany({ where, orderBy: { id: "desc" }, skip: (f.page - 1) * f.pageSize, take: f.pageSize }), this.catalog.features()]);
    const by = new Map(names.map((n) => [n.key, n.name]));
    return { total, page: f.page, pageSize: f.pageSize, items: rows.map(({ tenantId: _t, ...r }) => ({ ...r, id: r.id.toString(), featureNames: r.features.map((k) => by.get(k) ?? k), restorable: r.result === "APPLIED" && !!r.userId && ["ACCESS", "TEMPLATE", "REQUEST", "RESTORED"].includes(r.kind) })) };
  }

  async signIns(u: AuthUser, q: Record<string, string | undefined>) {
    const f = parse(z.object({ userId: z.string().optional(), result: z.enum(["ok", "failed"]).optional(), q: z.string().trim().max(120).optional(), ...page }), q);
    const people = await this.prisma.user.findMany({ where: { AND: [await this.people.visible(u), f.userId ? { id: f.userId } : {}, f.q ? { OR: [{ name: { contains: f.q, mode: "insensitive" } }, { email: { contains: f.q, mode: "insensitive" } }] } : {}] }, select: { id: true, name: true, role: true } });
    const by = new Map(people.map((x) => [x.id, x])); const where = { userId: { in: people.map((x) => x.id) }, ...(f.result ? { success: f.result === "ok" } : {}) }; const live = { userId: where.userId, revokedAt: null, expiresAt: { gt: new Date() } };
    const [total, rows, sessions] = await Promise.all([
      this.prisma.loginEvent.count({ where }), this.prisma.loginEvent.findMany({ where, orderBy: { at: "desc" }, skip: (f.page - 1) * f.pageSize, take: f.pageSize }),
      this.prisma.session.findMany({ where: live, orderBy: { lastSeenAt: "desc" }, take: 200, select: { id: true, userId: true, ip: true, userAgent: true, method: true, createdAt: true, lastSeenAt: true } }),
    ]);
    return { total, page: f.page, pageSize: f.pageSize, items: rows.map((r) => ({ id: r.id, userId: r.userId, name: by.get(r.userId ?? "")?.name ?? r.email, role: by.get(r.userId ?? "")?.role ?? null, success: r.success, reason: r.reason, ip: r.ip, userAgent: r.userAgent, at: r.at })), sessions: sessions.map((s) => ({ ...s, name: by.get(s.userId)?.name, role: by.get(s.userId)?.role, current: s.id === u.sessionId })) };
  }
  async endSession(u: AuthUser, id: string) {
    this.access.need(u, "edit");
    const s = await this.prisma.session.findFirst({ where: { id, revokedAt: null, user: { tenantId: this.tid(u) } }, include: { user: { select: { id: true, name: true } } } }); if (!s) throw new NotFoundException("This session has ended already");
    await this.people.manageable(u, s.userId);
    await this.prisma.session.update({ where: { id }, data: { revokedAt: new Date() } });
    await this.access.note(u, s.user, "SESSIONS", { device: s.userAgent, ip: s.ip }, { signedOut: true });
    await this.audit.log(u, "user.session_ended", { entityType: "user", entityId: s.userId, details: { ip: s.ip } });
    this.people.refresh([s.userId]);
    return { ok: true };
  }

  async requests(u: AuthUser, status?: string) {
    const st = parse(z.enum(["PENDING", "APPROVED", "DECLINED", "CANCELLED"]).optional(), status || undefined);
    const people = new Map((await this.prisma.user.findMany({ where: await this.people.visible(u), select: { id: true, name: true, role: true, title: true } })).map((x) => [x.id, x]));
    const rows = await this.prisma.accessRequest.findMany({ where: { tenantId: this.tid(u), userId: { in: [...people.keys()].filter((x) => x !== u.id) }, ...(st ? { status: st } : {}) }, orderBy: { createdAt: "desc" }, take: 200 });
    const f = new Map((await this.catalog.features()).map((x) => [x.key, x.name])); const by = new Map((await this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.decidedById).filter(Boolean) as string[] } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    return Promise.all(rows.map(async (r) => ({ ...r, person: people.get(r.userId), featureName: f.get(r.feature) ?? r.feature, decidedBy: by.get(r.decidedById ?? "") ?? null, mine: r.actions.every((a) => isOwner(u) || grantedActions(r.feature, u.access[r.feature]).includes(a as AccessAction)), canDecide: r.status === "PENDING" && (await this.people.manageable(u, r.userId).then(() => true, () => false)) })));
  }

  /** What the signed-in person has, what they could ask for, and what they asked for. */
  async mine(u: AuthUser) {
    const t = await this.access.org(u); const p = await this.picture(u); const me = p.byId.get(u.id)!; const boss = me.managedById ? p.byId.get(me.managedById) : t.primaryAdminId && t.primaryAdminId !== u.id ? p.byId.get(t.primaryAdminId) : null;
    const requests = await this.prisma.accessRequest.findMany({ where: { userId: u.id }, orderBy: { createdAt: "desc" }, take: 50 }); const names = new Map((await this.catalog.features()).map((x) => [x.key, x.name]));
    return {
      role: me.role, primary: u.isPrimary, administrator: boss ? { name: boss.name, email: boss.email } : null, modules: p.modules.map(({ key, name, icon }) => ({ key, name, icon })),
      features: p.features.filter((f) => f.levels.includes(u.level as RoleLevel)).map((f) => ({ key: f.key, name: f.name, description: f.description, icon: f.icon, module: f.module, actions: featureActions(f.key, f.maxLevel).filter((a) => !f.only || f.only.includes(a)), now: stateOf(f.key, u.access[f.key]) })),
      requests: requests.map((r) => ({ ...r, featureName: names.get(r.feature) ?? r.feature })),
    };
  }
  async cancelRequest(u: AuthUser, id: string) {
    const r = await this.prisma.accessRequest.updateMany({ where: { id, userId: u.id, status: "PENDING" }, data: { status: "CANCELLED", decidedAt: new Date() } });
    if (!r.count) throw new NotFoundException("This request is not open any more");
    return { ok: true };
  }

  /** People and every permission they have, as Excel, CSV or PDF. Only people this administrator looks after. */
  async export(u: AuthUser, res: Response, q: Record<string, string | undefined>) {
    this.access.need(u, "export");
    const { format, ids } = parse(z.object({ format: z.enum(["xlsx", "csv", "pdf"]).default("xlsx"), ids: z.string().max(40_000).optional() }), q); const only = ids ? new Set(ids.split(",")) : null;
    const p = await this.picture(u); const rows = (await this.prisma.user.findMany({ where: await this.people.visible(u), include: TEAM, orderBy: { name: "asc" } })).filter((x) => !only || only.has(x.id));
    const role = (x: { id: string; role: OrgRole | null }) => (x.id === p.t.primaryAdminId ? "Primary Super Admin" : LEVEL_LABEL[levelName(x.role)]); const cap = (s: string) => s[0] + s.slice(1).toLowerCase();
    const words = (k: string, x: User) => { const s = stateOf(k, p.map.get(x.id)?.[k]); return s.locked ? "Locked" : !s.actions.length ? "No access" : s.actions.length === featureActions(k).length ? "Full access" : s.actions.map((a) => ACTION_INFO[a].name).join(", ") + (s.until ? ` (until ${s.until.slice(0, 10)})` : ""); };
    await this.audit.log(u, "access.exported", { details: { format, people: rows.length } });
    return sendTable(res, format, "Users and permissions", ["Number", "Name", "E-mail", "Role", "Team", "Status", "Access comes from", "Template", "Features", "Two-step", "Last sign-in", "Added"],
      rows.map((x) => { const s = this.summary(p, x); return [x.userNo, x.name, x.email, role(x), x.workspace?.name ?? "", x.status === "ACTIVE" && !x.activatedAt ? "Invited" : cap(statusOf(x)), x.id === p.t.primaryAdminId ? "SampBidX Console" : s.manager?.name ?? "Organisation", s.template?.name ?? "", `${s.features.on} of ${s.features.of}`, x.mfaEnabled ? "On" : "Off", x.lastLoginAt, x.createdAt]; }),
      [{ name: "Permissions", header: ["Name", "E-mail", "Role", "Module", "Feature", "Access"], rows: rows.flatMap((x) => p.features.filter((f) => f.levels.includes(levelName(x.role))).map((f) => [x.name, x.email, role(x), p.modules.find((m) => m.key === f.module)?.name ?? f.module, f.name, words(f.key, x)])) }],
      { company: p.t.name, by: u.name });
  }
}
