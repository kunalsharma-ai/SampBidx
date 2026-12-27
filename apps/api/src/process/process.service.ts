import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import {
  BID_STATUS_LABELS, confirmProblem, dutiesOf, GUIDE_STEPS, isOpenState, loadOf, OPEN_STAGES, PRE_SUBMISSION_STAGES, PROCESS_INFO, PROCESS_MODULES, PROCESS_SIGNALS, processRows, reportingLines, stageLabel, STAGE_STATE,
  type BidStatus, type OrgPerson, type OrgRole, type ProcessSignal, type ProcessStage, type RfqStage,
} from "@sampbidx/core";
import { can, type AuthUser } from "../common/context";
import { PrismaService } from "../common/prisma.service";
import { rfqWhere, workspaceScope } from "../common/scope";
import { OwnershipService } from "../ops/ownership.guard";
import { opsSettings } from "../ops/settings";
import { PeopleService } from "../organisation/people.service";
import { PresenceService } from "../people/presence.service";
import { followed, following, loadWorkflows, managersOf, nameOfStage, nextActs, ROLE_OF, STANDARD, type Followed, type Managers, type Version, type View, VIEWS } from "./load";

const RANK: Record<OrgRole, number> = { SUPER_ADMIN: 0, ADMIN: 1, MEMBER: 2 };
const PERSON = { id: true, name: true, title: true, department: true, role: true, status: true, workspaceId: true, managedById: true, managedTeamIds: true, manageScope: true, capacity: true, projectCategories: true, responsibilities: true, activatedAt: true, createdAt: true, workspace: { select: { id: true, name: true, archivedAt: true } }, personal: { select: { photoId: true } } } satisfies Prisma.UserSelect;
type Person = Prisma.UserGetPayload<{ select: typeof PERSON }>;
const openRfq = { archivedAt: null, stage: { in: OPEN_STAGES } } satisfies Prisma.RfqWhereInput;
const count = <T>(l: T[], k: (x: T) => string | null | undefined) => { const m = new Map<string, number>(); for (const x of l) { const v = k(x); if (v) m.set(v, (m.get(v) ?? 0) + 1); } return m; };

/** Reads the organisation, its process and its bids for the guide. A person only gets what the rest of SampBidx shows them too. */
@Injectable()
export class ProcessService {
  constructor(private prisma: PrismaService, private presence: PresenceService, private people: PeopleService, private own: OwnershipService) {}

  // ---------------------------------------------------------------- People
  /** Colleagues this person may see: as under Team Status, otherwise the people they look after and those above them. */
  private async mayMeet(u: AuthUser, m: Managers): Promise<Prisma.UserWhereInput> {
    if (can(u, "team_status")) return this.presence.who(u);
    const base: Prisma.UserWhereInput = { tenantId: u.tenantId as string, deletedAt: null, status: "ACTIVE", activatedAt: { not: null } };
    return { AND: [base, { OR: [{ id: { in: [u.id, ...m.supers, ...m.of(u.workspaceId)] } }, ...(u.level === "member" ? [] : [await this.people.visible(u)])] }] };
  }
  private brief = (p: Person) => ({ id: p.id, name: p.name, title: p.title, role: p.role as OrgRole, department: p.department, team: p.workspace && !p.workspace.archivedAt ? { id: p.workspace.id, name: p.workspace.name } : null, photo: p.personal?.photoId ?? null });
  /** Names for the people of a bid. Deleted colleagues keep the name their work is known under. */
  async names(tenantId: string, ids: (string | null | undefined)[]) {
    const rows = await this.prisma.user.findMany({ where: { tenantId, id: { in: [...new Set(ids.filter((x): x is string => !!x))] } }, select: { id: true, name: true, title: true, role: true, status: true, personal: { select: { photoId: true } } } });
    return new Map(rows.map((p) => [p.id, { id: p.id, name: p.name, title: p.title, role: p.role as OrgRole, active: p.status === "ACTIVE", photo: p.personal?.photoId ?? null }]));
  }

  /** The live map: people with their reporting line and, for those who may see it, their load. */
  async map(u: AuthUser) {
    const tenantId = u.tenantId as string; const m = await managersOf(this.prisma, tenantId); const where = await this.mayMeet(u, m);
    const [all, visible, tenant, teams, waiting] = await Promise.all([
      this.prisma.user.findMany({ where: { tenantId, status: "ACTIVE", deletedAt: null, activatedAt: { not: null } }, select: PERSON, orderBy: [{ name: "asc" }, { id: "asc" }] }), this.prisma.user.findMany({ where, select: { id: true } }), this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { primaryAdminId: true } }),
      this.prisma.workspace.findMany({ where: { tenantId, archivedAt: null }, select: { id: true, name: true, parentId: true, description: true }, orderBy: { name: "asc" } }),
      can(u, "users") && u.level !== "member" ? this.prisma.user.count({ where: { AND: [await this.people.visible(u), { OR: [{ status: "INACTIVE" }, { status: "ACTIVE", activatedAt: null }] }] } }) : null,
    ]);
    const see = new Set(visible.map((x) => x.id)); const lines = reportingLines(all.map((p): OrgPerson => ({ id: p.id, role: p.role as OrgRole, managedById: p.managedById, teamId: p.workspaceId })), m.of, tenant.primaryAdminId);
    /** The nearest person above whom the reader may see */
    const up = (id: string) => { const first = lines.get(id); let to = first?.to ?? null; while (to && !see.has(to)) to = lines.get(to)?.to ?? null; return { to, basis: first?.basis ?? "organisation" }; };
    const load = await this.loads(u, all.filter((p) => see.has(p.id)));
    return { primaryId: tenant.primaryAdminId, notActive: waiting, showsLoad: load.size > 0, teams: teams.map((t) => ({ ...t, people: all.filter((p) => p.workspaceId === t.id).length })), people: all.filter((p) => see.has(p.id)).map((p) => ({ ...this.brief(p), me: p.id === u.id, reportsTo: up(p.id), work: load.get(p.id) ?? null })) };
  }

  /** Open work of the people whose load the reader may see: everybody sees their own. */
  private async loads(u: AuthUser, people: Person[]) {
    const tenantId = u.tenantId as string, scope = u.level !== "member" && can(u, "workload") ? await workspaceScope(this.prisma, u) : []; const mine = people.filter((p) => p.id === u.id || (u.level !== "member" && can(u, "workload") && (scope === null || (!!p.workspaceId && scope.includes(p.workspaceId)))));
    if (!mine.length) return new Map<string, { open: number; overdue: number; approvals: number; percent: number; band: string }>(); const ids = mine.map((p) => p.id), now = new Date();
    const [cfg, open, pending, m] = await Promise.all([opsSettings(this.prisma, tenantId), this.prisma.rfq.findMany({ where: { tenantId, archivedAt: null, assigneeId: { in: ids }, stage: { in: PRE_SUBMISSION_STAGES.filter((x) => x !== "ON_HOLD") } }, select: { assigneeId: true, priority: true, dueAt: true, internalDeadline: true } }),
      this.prisma.approval.findMany({ where: { tenantId, status: "PENDING", bid: { archivedAt: null, status: "approval_pending" } }, select: { level: true, requestedById: true, bid: { select: { workspaceId: true } } } }), managersOf(this.prisma, tenantId)]);
    const to = count(pending.flatMap((a) => (a.level === "SUPER" || !m.of(a.bid.workspaceId).length ? m.supers : m.of(a.bid.workspaceId)).filter((id) => id !== a.requestedById || m.supers.includes(id))), (x) => x); const by = new Map<string, typeof open>(); for (const r of open) by.set(r.assigneeId!, [...(by.get(r.assigneeId!) ?? []), r]);
    return new Map(mine.map((p) => { const items = (by.get(p.id) ?? []).map((r) => ({ priority: r.priority, dueAt: r.internalDeadline && (!r.dueAt || r.internalDeadline < r.dueAt) ? r.internalDeadline : r.dueAt })); const l = loadOf({ id: p.id, name: p.name, capacity: p.capacity ?? cfg.defaultCapacity, items, categories: [], active: true }, now); return [p.id, { open: items.length, overdue: items.filter((x) => x.dueAt && x.dueAt < now).length, approvals: to.get(p.id) ?? 0, percent: l.percent, band: l.band as string }]; }));
  }

  async person(u: AuthUser, id: string) {
    const map = await this.map(u); const p = map.people.find((x) => x.id === id); if (!p) throw new NotFoundException("This person is not in your part of the organisation");
    const [row, bids, flow] = await Promise.all([this.prisma.user.findUniqueOrThrow({ where: { id }, select: { projectCategories: true, responsibilities: true, createdAt: true } }), can(u, "rfqs") ? this.prisma.rfq.count({ where: { AND: [await rfqWhere(this.prisma, u, openRfq), { assigneeId: id }] } }) : null, this.standard(u.tenantId as string)]);
    const boss = map.people.find((x) => x.id === p.reportsTo.to); return { ...p, categories: row.projectCategories, responsibilities: row.responsibilities, manager: boss ? { id: boss.id, name: boss.name, role: boss.role, photo: boss.photo } : null, reports: map.people.filter((x) => x.reportsTo.to === id).map((x) => ({ id: x.id, name: x.name, role: x.role, photo: x.photo })), duties: dutiesOf(flow.stages, p.role), openBids: bids };
  }

  async overview(u: AuthUser) {
    const tenantId = u.tenantId as string; const active = { tenantId, status: "ACTIVE", deletedAt: null, activatedAt: { not: null } } satisfies Prisma.UserWhereInput;
    const [t, profile, people, teams, open, off, workflow] = await Promise.all([
      this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { name: true, country: true, website: true, branding: true, createdAt: true } }), this.prisma.companyProfile.findUnique({ where: { tenantId }, select: { data: true } }),
      this.prisma.user.findMany({ where: active, select: { role: true, department: true, workspaceId: true } }), this.prisma.workspace.findMany({ where: { tenantId, archivedAt: null }, select: { id: true, name: true } }), this.prisma.rfq.count({ where: { tenantId, ...openRfq } }),
      u.level !== "member" && can(u, "users") ? this.prisma.user.groupBy({ by: ["status"], where: { AND: [await this.people.visible(u), { OR: [{ status: { not: "ACTIVE" } }, { activatedAt: null }] }] }, _count: true }) : null, this.standard(tenantId),
    ]);
    const b = (t.branding ?? {}) as { displayName?: string; tagline?: string; logoUrl?: string; website?: string }, d = (profile?.data ?? {}) as { industry?: string; description?: string; established?: string | number; companySize?: string }; const roles = count(people, (p) => p.role), dep = count(people, (p) => p.department?.trim()), team = count(people, (p) => p.workspaceId);
    return {
      organisation: { name: b.displayName || t.name, tagline: b.tagline || null, logo: b.logoUrl || null, country: t.country, website: b.website || t.website || null, industry: d.industry || null, description: d.description || null, established: d.established ? String(d.established) : null },
      people: { active: people.length, roles: { SUPER_ADMIN: roles.get("SUPER_ADMIN") ?? 0, ADMIN: roles.get("ADMIN") ?? 0, MEMBER: roles.get("MEMBER") ?? 0 }, inactive: off ? off.filter((x) => x.status === "INACTIVE").reduce((s, x) => s + x._count, 0) : null, invited: off ? off.filter((x) => x.status === "ACTIVE").reduce((s, x) => s + x._count, 0) : null },
      departments: [...dep].map(([name, n]) => ({ name, n })).sort((x, y) => y.n - x.n || x.name.localeCompare(y.name)), withoutDepartment: people.filter((p) => !p.department?.trim()).length, teams: teams.map((x) => ({ ...x, n: team.get(x.id) ?? 0 })).sort((x, y) => y.n - x.n || x.name.localeCompare(y.name)), openBids: open,
      roles: (Object.keys(RANK) as OrgRole[]).map((r) => ({ role: r, duties: dutiesOf(workflow.stages, r) })),
    };
  }

  // ---------------------------------------------------------------- The process itself
  /** The process of bids that no special workflow fits, as it is today. */
  async standard(tenantId: string): Promise<Version> { return (await loadWorkflows(this.prisma, tenantId)).find((w) => w.isDefault && !w.archivedAt)?.versions.at(-1) ?? STANDARD; }

  /** The stages with what the reader needs to understand them. Pages the reader cannot open have no address. */
  stages(u: AuthUser, v: Version) {
    const rows = processRows(v.stages), row = new Map(rows.flatMap((r, i) => r.map((s) => [s.key, i] as const)));
    return v.stages.filter((s) => s.enabled).map((s) => ({ ...s, row: row.get(s.key) ?? 0, asks: s.info.map((k) => PROCESS_INFO[k]), places: s.modules.map((k) => PROCESS_MODULES[k]).filter(Boolean).map((x) => ({ label: x.label, path: can(u, x.feature) ? x.path : null })), next: following(v, s.key), activities: s.activities.map((x) => ({ ...x, proof: x.signal ? PROCESS_SIGNALS[x.signal].text : null })) }));
  }
  /** Every process in use with the number of the reader's open bids in each stage. */
  async guide(u: AuthUser) {
    const tenantId = u.tenantId as string; const list = await loadWorkflows(this.prisma, tenantId); const [open, cat, roles] = await Promise.all([can(u, "rfqs") ? followed(this.prisma, tenantId, await rfqWhere(this.prisma, u, openRfq), new Date(), list) : [], this.prisma.catalogueEntry.findMany({ where: { OR: [{ ownerTenantId: null }, { ownerTenantId: tenantId }] }, select: { key: true, name: true } }), this.prisma.user.groupBy({ by: ["role"], where: { tenantId, status: "ACTIVE", deletedAt: null, activatedAt: { not: null } }, _count: true })]);
    const name = new Map(cat.map((c) => [c.key, c.name])); const now = [...(list.some((w) => w.isDefault && !w.archivedAt) ? [] : [{ id: null, description: null, v: STANDARD, isDefault: true }]), ...list.filter((w) => !w.archivedAt && w.versions.length).map((w) => ({ id: w.id, description: w.description, v: w.versions.at(-1)!, isDefault: w.isDefault }))];
    return {
      people: Object.fromEntries(roles.map((r) => [r.role, r._count])), mine: ROLE_OF[u.level as "super"],
      workflows: now.map((w) => {
        const here = open.filter((c) => (c.version.workflowId ?? null) === w.id || (w.isDefault && c.version.workflowId === null)); const n = (k: string, ok: (s: string) => boolean) => here.filter((c) => c.progress.stages.some((s) => s.key === k && ok(s.state))).length;
        return { id: w.id, name: w.v.name, description: w.description, isDefault: w.isDefault, version: w.v.number, since: w.v.id ? w.v.at : null, scope: { industries: w.v.scope.industryKeys.map((k) => name.get(k) ?? k), services: w.v.scope.serviceKeys.map((k) => name.get(k) ?? k), categories: w.v.scope.categories }, open: here.length, stages: this.stages(u, w.v).map((s) => ({ ...s, now: n(s.key, (x) => isOpenState(x as "active")), late: n(s.key, (x) => x === "delayed"), waiting: n(s.key, (x) => x === "waiting") })) };
      }),
    };
  }

  // ---------------------------------------------------------------- Bids on their way
  /** The guide explains the process to everybody who has it. Single bids and their numbers also need the right to see bids. */
  private needBids(u: AuthUser) { if (!can(u, "rfqs")) throw new ForbiddenException("You do not have access to bids"); }
  async mine(u: AuthUser, where: Prisma.RfqWhereInput = {}) { this.needBids(u); return followed(this.prisma, u.tenantId as string, await rfqWhere(this.prisma, u, { archivedAt: null, ...where })); }
  private row(c: Followed, m: Managers, names: Awaited<ReturnType<ProcessService["names"]>>) {
    const acts = nextActs(c, m);
    return {
      id: c.row.id, bidId: c.bid?.id ?? null, ref: c.bid?.ref ?? c.row.ref, title: c.row.title, client: c.row.client?.name ?? c.row.clientCompany, priority: c.row.priority, receivedAt: c.facts.createdAt, deadline: c.facts.deadline, closed: c.facts.closed, status: c.bid ? BID_STATUS_LABELS[c.bid.status as BidStatus] ?? c.bid.status : stageLabel(c.row.stage as RfqStage), result: c.facts.result, round: c.facts.round,
      workflow: c.version.name, percent: c.progress.percent, delayed: c.progress.delayed, owner: c.row.assigneeId ? names.get(c.row.assigneeId) ?? null : null,
      stages: c.progress.stages.map((s) => { const d = c.version.stages.find((x) => x.key === s.key)!; return { key: s.key, name: d.name, icon: d.icon, tone: d.tone, state: s.state }; }),
      next: acts.map((a) => ({ ...a, stageName: nameOfStage(c.version, a.stage), people: a.people.map((id) => names.get(id)).filter((x) => !!x) })),
    };
  }
  async rows(u: AuthUser, list: Followed[]) {
    const m = await managersOf(this.prisma, u.tenantId as string); const names = await this.names(u.tenantId as string, list.flatMap((c) => [c.row.assigneeId, ...nextActs(c, m).flatMap((a) => a.people)])); return list.map((c) => this.row(c, m, names));
  }
  async list(u: AuthUser, q: { search?: string; stage?: string; view?: View; person?: string; page: number; pageSize: number }) {
    const s = q.search?.trim(); const like = { contains: s ?? "", mode: "insensitive" as const };
    const all = await this.mine(u, { AND: [s ? { OR: [{ ref: like }, { title: like }, { clientCompany: like }, { client: { name: like } }, { bids: { some: { ref: like } } }] } : {}, q.person ? { assigneeId: q.person } : {}] });
    const list = all.filter((c) => (!q.view || VIEWS[q.view].is(c)) && (!q.stage || c.progress.current.includes(q.stage))); if (!q.view && !s) list.sort((a, b) => Number(a.facts.closed) - Number(b.facts.closed) || +b.row.receivedAt - +a.row.receivedAt);
    return { total: list.length, page: q.page, pageSize: q.pageSize, items: await this.rows(u, list.slice((q.page - 1) * q.pageSize, q.page * q.pageSize)) };
  }

  async load(u: AuthUser, rfqId: string): Promise<Followed> { this.needBids(u); const [c] = await followed(this.prisma, u.tenantId as string, await rfqWhere(this.prisma, u, { id: rfqId })); if (!c) throw new NotFoundException("Bid not found"); return c; }

  /** What this person may do with a stage by hand. The same rule answers the page and checks the request. */
  async powers(u: AuthUser, c: Followed) {
    const archived = !!(await this.prisma.rfq.findUnique({ where: { id: c.row.id }, select: { archivedAt: true } }))?.archivedAt; const writes = !archived && can(u, "process_guide", "edit") && (await this.own.mayWrite(u, { rfqId: c.row.id, ownerId: c.row.assigneeId })); const role = ROLE_OF[u.level as "super"], manages = writes && u.level !== "member";
    const last = (s: ProcessStage) => c.facts.marks.filter((m) => m.stageKey === s.key).at(-1); const carries = (s: ProcessStage) => u.level === "super" || s.roles.includes(role) || s.activities.some((a) => a.roles.includes(role));
    return (s: ProcessStage) => {
      const p = c.progress.stages.find((x) => x.key === s.key), l = last(s); if (!p || !writes) return { can: [] as string[], problem: null as string | null }; const out: string[] = []; let problem: string | null = null;
      const waits = p.byHand && l?.action === "DONE" && !!s.approval && p.state !== "done";
      if (p.byHand && p.state !== "done" && p.state !== "skipped" && carries(s) && !waits) { problem = confirmProblem(c.version.stages, c.progress, s.key); if (!problem) out.push("DONE"); }
      if (waits && RANK[role] <= RANK[s.approval!] && (l!.by !== u.id || u.level === "super")) out.push("APPROVED", "REJECTED");
      if (!c.facts.closed) {
        if (p.state !== "done" && p.state !== "skipped" && (manages || (s.optional && carries(s)))) out.push("SKIPPED");
        if (isOpenState(p.state) && p.state !== "blocked" && carries(s)) out.push("BLOCKED");
        if ((l?.action === "BLOCKED" && carries(s)) || (l && ["DONE", "APPROVED", "SKIPPED", "REJECTED"].includes(l.action) && manages)) out.push("REOPENED");
      }
      return { can: out, problem };
    };
  }

  async bid(u: AuthUser, rfqId: string) {
    const c = await this.load(u, rfqId), tenantId = u.tenantId as string; const [m, may, list, pins, assignments] = await Promise.all([managersOf(this.prisma, tenantId), this.powers(u, c), loadWorkflows(this.prisma, tenantId), this.prisma.processPin.findMany({ where: { rfqId }, orderBy: { at: "asc" } }), this.prisma.rfqAssignment.findMany({ where: { rfqId }, orderBy: { assignedAt: "asc" }, select: { userId: true, role: true, assignedAt: true, assignedById: true, endedAt: true, endReason: true } })]);
    const sig = Object.entries(c.facts.signals).filter(([, x]) => !!x) as [ProcessSignal, NonNullable<Followed["facts"]["signals"][ProcessSignal]>][]; const acts = nextActs(c, m);
    const names = await this.names(tenantId, [c.row.assigneeId, ...acts.flatMap((a) => a.people), ...sig.map(([, x]) => x.by), ...c.facts.marks.map((x) => x.by), ...pins.map((p) => p.byId), ...assignments.flatMap((a) => [a.userId, a.assignedById]), ...c.progress.stages.map((s) => s.doneBy), ...m.of(c.bid?.workspaceId ?? c.row.workspaceId), c.facts.returned?.by]); const who = (id: string | null | undefined, name?: string | null) => (id ? names.get(id) ?? null : name ? { id: null, name } : null);
    const team = c.bid?.workspaceId ?? c.row.workspaceId, managers = m.of(team).length ? m.of(team) : m.supers; const info = this.stages(u, c.version); const verb: Record<string, string> = { DONE: "Stage confirmed", APPROVED: "Stage approved", REJECTED: "Stage returned", SKIPPED: "Stage skipped", BLOCKED: "Stage blocked", REOPENED: "Stage opened again" };
    const timeline = [
      ...sig.map(([k, x]) => ({ at: x.at, label: k === "revised" && (x.n ?? 1) > 1 ? `Quotation revised (first of ${x.n} times)` : PROCESS_SIGNALS[k].label as string, note: x.note ?? null, person: who(x.by, x.byName), stage: c.version.stages.find((s) => s.enabled && s.activities.some((y) => y.signal === k))?.key ?? null })),
      ...assignments.filter((a, i) => a.role === "OWNER" && i > 0 && assignments.slice(0, i).some((b) => b.role === "OWNER")).map((a) => ({ at: a.assignedAt as Date | string, label: "Given to another person", note: names.get(a.userId)?.name ?? null, person: who(a.assignedById), stage: c.version.stages.find((s) => s.enabled && s.activities.some((y) => y.signal === "assigned"))?.key ?? null })),
      ...(c.facts.returned ? [{ at: c.facts.returned.at, label: "Quotation returned", note: c.facts.returned.note ?? null, person: who(c.facts.returned.by), stage: c.version.stages.find((s) => s.enabled && s.activities.some((y) => y.signal === "approved"))?.key ?? null }] : []),
      ...c.facts.marks.map((x) => ({ at: x.at, label: `${verb[x.action]}: ${nameOfStage(c.version, x.stageKey)}`, note: x.note, person: who(x.by), stage: x.stageKey as string | null })), ...pins.map((p) => ({ at: p.at as Date | string, label: "Moved to another version of the process", note: p.reason, person: who(p.byId), stage: null as string | null })),
    ].sort((a, b) => +new Date(a.at) - +new Date(b.at));
    const [row] = await this.rows(u, [c]);
    return {
      ...row, canOpen: can(u, "bids") || !c.bid, managers: managers.map((id) => who(id)).filter(Boolean), version: { id: c.version.id, name: c.version.name, number: c.version.number, pinned: c.pinned },
      stages: info.map((s) => {
        const p = c.progress.stages.find((x) => x.key === s.key)!, a = acts.filter((x) => x.stage === s.key), pw = may(s);
        return { ...s, state: p.state, stateLabel: STAGE_STATE[p.state].label, startedAt: p.startedAt, doneAt: p.doneAt, doneBy: who(p.doneBy), note: p.note, dueAt: p.dueAt, late: p.late, hours: p.hours, round: p.round, byHand: p.byHand, missing: p.missing.map((k) => PROCESS_INFO[k]), activities: s.activities.map((x) => { const y = p.activities.find((z) => z.key === x.key)!; return { ...x, done: y.done, at: y.at, times: y.n, person: who(y.by, y.byName) }; }), responsible: (s.roles.includes("MEMBER") && c.row.assigneeId ? [c.row.assigneeId] : s.roles.includes("SUPER_ADMIN") && !s.roles.includes("ADMIN") ? m.supers : managers).map((id) => who(id)).filter(Boolean), waitsFor: a.map((x) => ({ action: x.action, outside: x.outside, people: x.people.map((id) => who(id)).filter(Boolean) })), can: pw.can, problem: pw.problem };
      }),
      timeline, versions: can(u, "process_config", "full") ? [{ id: null, label: "Standard process of SampBidx" }, ...list.flatMap((w) => [...w.versions].reverse().map((v) => ({ id: v.id, label: `${w.name}, version ${v.number}${w.archivedAt ? " (retired)" : ""}` })))].filter((v) => v.id !== c.version.id) : [],
    };
  }

  /** Work that waits for this person, work of theirs that waits for somebody else, and what they finished lately. */
  async work(u: AuthUser) {
    const m = await managersOf(this.prisma, u.tenantId as string); const all = await this.mine(u); const recent = Date.now() - 30 * 86400_000; const involved = new Set((await this.prisma.rfqAssignment.findMany({ where: { tenantId: u.tenantId as string, userId: u.id, role: { in: ["OWNER", "COLLABORATOR", "BACKUP"] } }, select: { rfqId: true } })).map((a) => a.rfqId));
    const mine = (c: Followed) => c.row.assigneeId === u.id || involved.has(c.row.id) || c.row.createdById === u.id; const onMe = (c: Followed) => nextActs(c, m).some((a) => a.people.includes(u.id));
    const open = all.filter((c) => !c.facts.closed); const me = open.filter(onMe).sort((a, b) => Number(b.progress.delayed) - Number(a.progress.delayed) || +new Date(a.facts.deadline ?? 8.64e15) - +new Date(b.facts.deadline ?? 8.64e15)), others = open.filter((c) => mine(c) && !onMe(c)), done = all.filter((c) => c.facts.closed && mine(c) && +new Date(c.facts.signals.closed?.at ?? 0) >= recent).sort((a, b) => +new Date(b.facts.signals.closed!.at) - +new Date(a.facts.signals.closed!.at));
    const CAP = 100; const [a, b, d, follow] = [await this.rows(u, me.slice(0, CAP)), await this.rows(u, others.slice(0, CAP)), await this.rows(u, done.slice(0, 20)), await this.prisma.followUpTask.findMany({ where: { tenantId: u.tenantId as string, assigneeId: u.id, status: { in: ["PENDING", "RESCHEDULED", "IN_PROGRESS"] }, OR: [{ rfqId: null }, { rfq: { archivedAt: null } }] }, orderBy: { dueAt: "asc" }, take: 20, select: { id: true, nextAction: true, dueAt: true, rfq: { select: { id: true, ref: true, title: true } } } })];
    return { counts: { me: me.length, others: others.length, done: done.length }, me: a.map((x) => ({ ...x, mine: x.next.filter((n) => n.people.some((p) => p!.id === u.id)) })), others: b, done: d, followUps: follow };
  }

  // ---------------------------------------------------------------- The reader's own way
  async journey(u: AuthUser) {
    const tenantId = u.tenantId as string, role = ROLE_OF[u.level as "super"]; const [map, me, t, flow, cfg, work] = await Promise.all([this.map(u), this.prisma.user.findUniqueOrThrow({ where: { id: u.id }, select: PERSON }), this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { name: true, branding: true } }), this.standard(tenantId), opsSettings(this.prisma, tenantId), can(u, "rfqs") ? this.work(u) : null]);
    const self = map.people.find((p) => p.me), boss = map.people.find((p) => p.id === self?.reportsTo.to) ?? null; const duties = dutiesOf(flow.stages, role), stages = this.stages(u, flow); const name = (l: typeof map.people) => l.map((p) => ({ id: p.id, name: p.name, role: p.role, photo: p.photo })); const m = await managersOf(this.prisma, tenantId);
    const admins = map.people.filter((p) => m.of(u.workspaceId).includes(p.id) && !p.me), supers = map.people.filter((p) => p.role === "SUPER_ADMIN" && !p.me); const places = new Map(duties.flatMap((d) => stages.find((s) => s.key === d.key)?.places ?? []).filter((p) => p.path).map((p) => [p.path, p]));
    return {
      me: { ...this.brief(me), responsibilities: me.responsibilities, categories: me.projectCategories, since: me.activatedAt }, organisation: (t.branding as { displayName?: string } | null)?.displayName || t.name, manager: boss ? { id: boss.id, name: boss.name, role: boss.role, title: boss.title, photo: boss.photo } : null, basis: self?.reportsTo.basis ?? "organisation",
      team: name(map.people.filter((p) => !p.me && (u.level === "member" ? !!me.workspaceId && p.team?.id === me.workspaceId : p.reportsTo.to === u.id))), duties, stages: stages.map((s) => ({ key: s.key, name: s.name, icon: s.icon, tone: s.tone, row: s.row, roles: s.roles, mine: duties.some((d) => d.key === s.key), lead: s.roles.includes(role) })), places: [...places.values()],
      gives: u.level === "member" ? name(admins.length ? admins : supers) : u.level === "admin" ? name(supers) : [], reviews: name(u.level === "member" ? (admins.length ? admins : supers) : supers), limit: cfg.approval.adminLimit !== null, automatic: cfg.approval.mode === "OVER_LIMIT" && cfg.approval.autoApproveUpTo !== null,
      work: work && { counts: work.counts, me: work.me.slice(0, 5), followUps: work.followUps.length }, steps: await this.steps(u),
    };
  }

  /** Getting Started. A step is finished by a record of the application, or by the person where there is nothing to record. */
  async steps(u: AuthUser) {
    const id = u.id, tenantId = u.tenantId as string, by = { tenantId, actorId: id }, some = async (p: Promise<{ at: Date } | null>) => (await p)?.at ?? null; const db = this.prisma;
    const list = GUIDE_STEPS.filter((s) => s.levels.includes(u.level as "super") && (!s.feature || can(u, s.feature, s.edit ? "edit" : "view"))); const need = new Set(list.map((s) => s.key)); const first = (k: string, f: () => Promise<Date | null>) => (need.has(k) ? f() : Promise.resolve(null)); const order = { orderBy: { at: "asc" as const }, select: { at: true } };
    const [confirmed, ...proof] = await Promise.all([
      db.guideStep.findMany({ where: { userId: id } }),
      first("profile", async () => { const p = await db.profile.findUnique({ where: { userId: id }, select: { updatedAt: true, completion: true, photoId: true, version: true } }); return p && (p.photoId || p.version > 1) ? p.updatedAt : null; }),
      first("open_bid", async () => (await db.rfqAssignment.findFirst({ where: { tenantId, userId: id, openedAt: { not: null } }, orderBy: { openedAt: "asc" }, select: { openedAt: true } }))?.openedAt ?? null),
      first("team", async () => (await db.user.findFirst({ where: { tenantId, createdById: id, deletedAt: null }, orderBy: { createdAt: "asc" }, select: { createdAt: true } }))?.createdAt ?? null),
      first("first_bid", async () => (await db.rfq.findFirst({ where: { tenantId, createdById: id }, orderBy: { createdAt: "asc" }, select: { createdAt: true } }))?.createdAt ?? null),
      first("assign", async () => (await db.rfqAssignment.findFirst({ where: { tenantId, assignedById: id, userId: { not: id } }, orderBy: { assignedAt: "asc" }, select: { assignedAt: true } }))?.assignedAt ?? null),
      first("review", () => some(db.bidStatusHistory.findFirst({ where: { byId: id, to: "under_analysis" }, ...order }).then(async (h) => h ?? db.auditLog.findFirst({ where: { ...by, action: "rfq.reviewed" }, ...order })))),
      first("quote", () => some(db.costingWork.findFirst({ where: { tenantId, userId: id }, ...order }).then(async (x) => x ?? db.bidStatusHistory.findFirst({ where: { byId: id, to: "quotation_prepared" }, ...order })))),
      first("approve", async () => (await db.approval.findFirst({ where: { tenantId, decidedById: id, decidedAt: { not: null } }, orderBy: { decidedAt: "asc" }, select: { decidedAt: true } }))?.decidedAt ?? null),
      first("hand_in", async () => (await db.approval.findFirst({ where: { tenantId, requestedById: id }, orderBy: { createdAt: "asc" }, select: { createdAt: true } }))?.createdAt ?? null),
      first("follow", async () => (await db.followUpTask.findFirst({ where: { tenantId, assigneeId: id, status: "COMPLETED", completedAt: { not: null } }, orderBy: { completedAt: "asc" }, select: { completedAt: true } }))?.completedAt ?? null),
      first("notifications", async () => (await db.notification.findFirst({ where: { userId: id, readAt: { not: null } }, orderBy: { readAt: "asc" }, select: { readAt: true } }))?.readAt ?? null),
      first("talk", async () => (await db.rfqNote.findFirst({ where: { tenantId, byId: id }, orderBy: { createdAt: "asc" }, select: { createdAt: true } }))?.createdAt ?? null),
    ]);
    const found = new Map(["profile", "open_bid", "team", "first_bid", "assign", "review", "quote", "approve", "hand_in", "follow", "notifications", "talk"].map((k, i) => [k, proof[i]])), said = new Map(confirmed.map((c) => [c.key, c.at]));
    const items = list.map((s) => { const rec = found.get(s.key) ?? null, at = rec ?? said.get(s.key) ?? null; return { key: s.key, title: s.title, text: s.text, where: s.where, path: s.path, icon: s.icon, proof: s.proof, doneAt: at, how: !at ? null : rec ? "RECORD" as const : "CONFIRMED" as const }; });
    const done = items.filter((x) => x.doneAt).length; const since = (await db.user.findUniqueOrThrow({ where: { id }, select: { activatedAt: true, createdAt: true } })); const fresh = Date.now() - +(since.activatedAt ?? since.createdAt) < 45 * 86400_000;
    return { items, done, total: items.length, /** Shown on the dashboard of somebody who is new, until it is finished or put away */ suggest: fresh && done < items.length && !said.has("card_hidden") };
  }

  // ---------------------------------------------------------------- Who works with whom
  async coordination(u: AuthUser, rfqId?: string) {
    const flow = rfqId ? null : await this.standard(u.tenantId as string); if (flow) { const map = await this.map(u); return { bid: null, stages: this.stages(u, flow).map((s) => ({ key: s.key, name: s.name, icon: s.icon, tone: s.tone, row: s.row, next: s.next, optional: s.optional, activities: s.activities.map((a) => ({ key: a.key, label: a.label, roles: a.roles.length ? a.roles : s.roles, people: [], done: null })) })), people: (Object.keys(RANK) as OrgRole[]).map((r) => ({ role: r, people: map.people.filter((p) => p.role === r).map((p) => ({ id: p.id, name: p.name, title: p.title, photo: p.photo, team: p.team?.name ?? null })) })) }; }
    const b = await this.bid(u, rfqId!); return { bid: { id: b.id, ref: b.ref, title: b.title }, people: [], stages: b.stages.map((s) => ({ key: s.key, name: s.name, icon: s.icon, tone: s.tone, row: s.row, next: s.next, optional: s.optional, state: s.state, activities: s.activities.map((a) => ({ key: a.key, label: a.label, roles: a.roles.length ? a.roles : s.roles, done: a.done, people: a.person ? [a.person] : (a.roles.length ? a.roles : s.roles).includes("MEMBER") && b.owner ? [b.owner] : b.managers })) })) };
  }
}
