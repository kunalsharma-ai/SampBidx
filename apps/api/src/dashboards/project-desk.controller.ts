import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Param, Post, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import type { Prisma } from "@prisma/client";
import { integrationStatus, OPEN_PROJECT_STATES, PERIODS, PROJECT_SOON_DAYS, PROJECT_STATES, projectDeadline, resolvePeriod, type Period, type ProjectState } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { rateLimit } from "../common/ratelimit";
import { sendTable } from "../common/table";
import { bidWhere } from "../common/scope";
import { IntegrationsService } from "../integrations/integrations.service";
import { ProjectSyncService } from "./project-sync.service";

const csv = z.string().max(4000).transform((v) => v.split(",").map((x) => x.trim()).filter(Boolean)).optional();
const DAY = /^\d{4}-\d{2}-\d{2}$/; const day = z.string().regex(DAY).optional();
const LIST = z.object({
  q: z.string().trim().max(200).optional(), state: csv, manager: csv, client: csv, group: z.enum(["pending", "completed", "overdue", "soon", "unlinked"]).optional(), startFrom: day, startTo: day, dueFrom: day, dueTo: day, closedMonth: z.string().regex(/^\d{4}-\d{2}$/).optional(),
  period: z.enum(PERIODS as unknown as [Period, ...Period[]]).default("all"), from: z.string().optional(), to: z.string().optional(),
  sort: z.enum(["name", "ref", "client", "manager", "startDate", "expectedCompletion", "state", "progress", "lastSyncAt"]).default("expectedCompletion"), dir: z.enum(["asc", "desc"]).default("asc"), page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(200).default(25),
});
type F = z.infer<typeof LIST>;
const clean = (q: Record<string, string>) => Object.fromEntries(Object.entries(q ?? {}).filter(([, v]) => v !== "" && v !== undefined));
const SORT: Record<F["sort"], (d: "asc" | "desc") => Prisma.ProjectTrackingOrderByWithRelationInput> = { name: (d) => ({ name: d }), ref: (d) => ({ externalId: { sort: d, nulls: "last" } }), client: (d) => ({ clientName: { sort: d, nulls: "last" } }), manager: (d) => ({ projectManager: { sort: d, nulls: "last" } }), startDate: (d) => ({ startDate: { sort: d, nulls: "last" } }), expectedCompletion: (d) => ({ expectedCompletion: { sort: d, nulls: "last" } }), state: (d) => ({ state: d }), progress: (d) => ({ progress: { sort: d, nulls: "last" } }), lastSyncAt: (d) => ({ lastSyncAt: { sort: d, nulls: "last" } }) };

/** The PM Dashboard: the essential state of projects, as SAMPTREK reports it. Read-only by design: no tasks, budgets, time sheets, payments or documents. */
@RequireFeature("pm_dashboard", "view")
@Controller("desk/projects")
export class ProjectDeskController {
  constructor(private prisma: PrismaService, private audit: AuditService, private svc: IntegrationsService, private sync: ProjectSyncService) {}
  private tid(u: AuthUser) { return u.tenantId as string; }
  private everything(u: AuthUser) { return u.level === "super" || can(u, "pm_dashboard", "full"); }

  /** Projects of the bids a person can open. Projects without a bid only for those who may see every project. */
  private async scope(u: AuthUser): Promise<Prisma.ProjectTrackingWhereInput> {
    const real: Prisma.ProjectTrackingWhereInput = { tenantId: this.tid(u), OR: [{ externalId: { not: null } }, { pushStatus: "PUSHED" }] };
    if (this.everything(u)) return real;
    const bids = await this.prisma.bid.findMany({ where: await bidWhere(this.prisma, u), select: { id: true } });
    return { AND: [real, { bidId: { in: bids.map((b) => b.id) } }] };
  }
  /** The first moment a project counts as late: a date means the whole day (see projectDeadline). */
  private late(now = new Date()) { return new Date(+now - 86400_000); }
  private async where(u: AuthUser, f: F, skip: (keyof F)[] = []): Promise<Prisma.ProjectTrackingWhereInput> {
    const and: Prisma.ProjectTrackingWhereInput[] = [await this.scope(u)]; const g = <K extends keyof F>(k: K) => (skip.includes(k) ? undefined : f[k]); const c = f.q ? { contains: f.q, mode: "insensitive" as const } : null;
    if (c) and.push({ OR: [{ name: c }, { externalId: c }, { externalRef: c }, { clientName: c }, { bidRef: c }, { projectManager: c }, { bidId: { in: (await this.prisma.bid.findMany({ where: { tenantId: this.tid(u), OR: [{ ref: c }, { client: { name: c } }] }, select: { id: true }, take: 2000 })).map((b) => b.id) } }] });
    if (g("state")?.length) and.push({ state: { in: f.state } });
    if (g("manager")?.length) and.push(f.manager!.includes("-") ? { OR: [{ projectManager: { in: f.manager } }, { projectManager: null }] } : { projectManager: { in: f.manager } });
    if (g("client")?.length) { const bids = await this.prisma.bid.findMany({ where: { tenantId: this.tid(u), client: { name: { in: f.client } } }, select: { id: true } }); and.push({ OR: [{ clientName: { in: f.client } }, { bidId: { in: bids.map((b) => b.id) } }] }); }
    const group = g("group"); const open = { state: { in: OPEN_PROJECT_STATES as string[] } }; const soon = new Date(+this.late() + PROJECT_SOON_DAYS * 86400_000);
    if (group === "pending") and.push(open); if (group === "completed") and.push({ state: { in: ["COMPLETED", "CLOSED"] } });
    if (group === "overdue") and.push(open, { expectedCompletion: { lt: this.late() } }); if (group === "soon") and.push(open, { expectedCompletion: { gte: this.late(), lt: soon } }); if (group === "unlinked") and.push({ bidId: null });
    const range = (from?: string, to?: string) => ({ ...(from ? { gte: new Date(`${from}T00:00:00Z`) } : {}), ...(to ? { lte: new Date(`${to}T23:59:59.999Z`) } : {}) });
    if (f.startFrom || f.startTo) and.push({ startDate: range(f.startFrom, f.startTo) }); if (f.dueFrom || f.dueTo) and.push({ expectedCompletion: range(f.dueFrom, f.dueTo) });
    if (f.closedMonth) { const a = new Date(`${f.closedMonth}-01T00:00:00Z`); const b = new Date(a); b.setUTCMonth(b.getUTCMonth() + 1); const r = { gte: a, lt: b }; and.push({ OR: [{ closedAt: r }, { closedAt: null, state: { in: ["COMPLETED", "CLOSED"] }, actualCompletion: r }] }); }
    const p = resolvePeriod(f.period, new Date(), 4, { from: f.from ?? null, to: f.to ?? null }); if (p.from || p.to) { const r = { ...(p.from ? { gte: p.from } : {}), ...(p.to ? { lt: p.to } : {}) }; and.push({ OR: [{ externalCreatedAt: r }, { externalCreatedAt: null, createdAt: r }] }); }
    return { AND: and };
  }

  private async present(u: AuthUser, rows: Prisma.ProjectTrackingGetPayload<object>[]) {
    const bids = new Map((await this.prisma.bid.findMany({ where: { tenantId: this.tid(u), id: { in: rows.map((r) => r.bidId).filter(Boolean) as string[] } }, select: { id: true, ref: true, title: true, client: { select: { name: true } } } })).map((b) => [b.id, b]));
    const mine = new Set((await this.prisma.bid.findMany({ where: await bidWhere(this.prisma, u, { id: { in: [...bids.keys()] } }), select: { id: true } })).map((b) => b.id)); const now = new Date(); const trek = can(u, "samptrek");
    return rows.map((r) => { const b = r.bidId ? bids.get(r.bidId) : null; return {
      id: r.id, projectId: r.externalRef ?? r.externalId, externalId: r.externalId, name: r.name, client: b?.client.name ?? r.clientName, bid: b ? { id: mine.has(b.id) ? b.id : null, ref: b.ref } : null, bidRef: b?.ref ?? r.bidRef, manager: r.projectManager, startDate: r.startDate, expectedCompletion: r.expectedCompletion, state: r.state as ProjectState, status: r.projectStatus, progress: r.progress ?? (["COMPLETED", "CLOSED"].includes(r.state) ? 100 : null),
      actualCompletion: r.actualCompletion, closedAt: r.closedAt, deadline: projectDeadline(r, now), lastSyncAt: r.lastSyncAt ?? r.lastUpdateAt, url: trek ? r.externalUrl : null,
    }; });
  }

  private async connection(u: AuthUser) {
    const tenantId = this.tid(u); const allowed = await this.svc.allocated(tenantId, "samptrek"); const c = await this.svc.conn(tenantId, "samptrek"); const [run, waiting] = await Promise.all([this.prisma.syncRun.findFirst({ where: { tenantId, provider: "samptrek" }, orderBy: { startedAt: "desc" } }), this.prisma.projectTracking.count({ where: { tenantId, externalId: null, pushStatus: { not: "PUSHED" } } })]);
    const o = (c?.options ?? {}) as { autoSync?: boolean; syncEveryMinutes?: number };
    return { status: integrationStatus(allowed, c), lastSyncAt: c?.lastSyncAt ?? null, autoSync: !!o.autoSync, everyMinutes: o.syncEveryMinutes ?? 15, running: run?.status === "RUNNING", canSync: can(u, "samptrek", "edit"), canConfigure: u.level === "super" && allowed, canLink: this.everything(u) && can(u, "samptrek", "edit"), ...(u.level === "member" ? {} : { waiting, lastRun: run ? { status: run.status, error: run.error, startedAt: run.startedAt, finishedAt: run.finishedAt } : null, lastError: c?.lastError ?? null }) };
  }

  @Get("summary")
  async summary(@CurrentUser() u: AuthUser, @Query() query: Record<string, string>) {
    const f = parse(LIST, clean(query)); const now = new Date();
    const rows = await this.prisma.projectTracking.findMany({ where: await this.where(u, f, ["state", "group"]), select: { state: true, startDate: true, createdAt: true, lastUpdateAt: true, lastSyncAt: true, expectedCompletion: true, closedAt: true, actualCompletion: true, clientName: true, projectManager: true, progress: true, bidId: true } }); const n = (x: (r: (typeof rows)[number]) => boolean) => rows.filter(x).length;
    const months = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11 + i, 1)).toISOString().slice(0, 7));
    const ended = rows.filter((r) => ["COMPLETED", "CLOSED"].includes(r.state) && (r.closedAt ?? r.actualCompletion)).map((r) => (r.closedAt ?? r.actualCompletion)!.toISOString().slice(0, 7));
    const DAY = 86_400_000, month = (d: Date | null | undefined) => d?.toISOString().slice(0, 7), mean = (l: number[]) => (l.length ? Math.round(l.reduce((x, y) => x + y, 0) / l.length) : null);
    const late = rows.filter((r) => projectDeadline(r, now) === "overdue" && r.expectedCompletion).map((r) => Math.max(1, Math.ceil((+now - +r.expectedCompletion!) / DAY)));
    const done = rows.filter((r) => ["COMPLETED", "CLOSED"].includes(r.state)).map((r) => ({ ...r, doneAt: r.actualCompletion ?? r.closedAt })), dated = done.filter((r) => r.doneAt && r.expectedCompletion);
    const reported = rows.map((r) => r.lastSyncAt ?? r.lastUpdateAt).filter((d): d is Date => !!d).sort((x, y) => +y - +x)[0] ?? null;
    const all = await this.prisma.projectTracking.findMany({ where: await this.scope(u), select: { projectManager: true, clientName: true, bidId: true } }); const names = new Map((await this.prisma.bid.findMany({ where: { id: { in: all.map((r) => r.bidId).filter(Boolean) as string[] } }, select: { id: true, client: { select: { name: true } } } })).map((b) => [b.id, b.client.name]));
    return {
      figures: { total: rows.length, new: n((r) => r.state === "NEW"), inProgress: n((r) => r.state === "IN_PROGRESS"), onHold: n((r) => r.state === "ON_HOLD"), awaiting: n((r) => r.state === "AWAITING_ACTION"), completed: n((r) => r.state === "COMPLETED"), closed: n((r) => r.state === "CLOSED"), cancelled: n((r) => r.state === "CANCELLED"), overdue: n((r) => projectDeadline(r, now) === "overdue"), soon: n((r) => projectDeadline(r, now) === "soon"), unlinked: this.everything(u) ? n((r) => !r.bidId) : 0 },
      states: (Object.keys(PROJECT_STATES) as ProjectState[]).map((k) => ({ key: k, label: PROJECT_STATES[k], count: n((r) => r.state === k) })),
      trend: months.map((m) => ({ month: m, started: n((r) => month(r.startDate ?? r.createdAt) === m), completed: done.filter((r) => month(r.doneAt) === m).length })),
      overdue: { buckets: ([["1 to 7 days", 1, 7], ["8 to 30 days", 8, 30], ["More than 30 days", 31, Infinity]] as [string, number, number][]).map(([label, from, to]) => ({ label, count: late.filter((d) => d >= from && d <= to).length })), averageDays: mean(late), longestDays: late.length ? Math.max(...late) : null },
      /** On time only counts projects that reported both dates. Nothing is estimated. */
      closing: { awaitingClosure: n((r) => r.state === "COMPLETED"), closed: n((r) => r.state === "CLOSED"), onTimePercent: dated.length ? Math.round((dated.filter((r) => r.doneAt!.toISOString().slice(0, 10) <= r.expectedCompletion!.toISOString().slice(0, 10)).length / dated.length) * 100) : null, measured: dated.length, averageDays: mean(done.filter((r) => r.doneAt && r.startDate && r.doneAt >= r.startDate).map((r) => (+r.doneAt! - +r.startDate!) / DAY)) },
      reportedAt: reported,
      closures: months.map((m) => ({ month: m, count: ended.filter((x) => x === m).length })),
      managers: [...new Set(all.map((r) => r.projectManager).filter(Boolean) as string[])].sort(), clients: [...new Set(all.map((r) => (r.bidId ? names.get(r.bidId) : null) ?? r.clientName).filter(Boolean) as string[])].sort(),
      connection: await this.connection(u),
    };
  }

  @Get()
  async list(@CurrentUser() u: AuthUser, @Query() query: Record<string, string>) {
    const f = parse(LIST, clean(query)); const where = await this.where(u, f);
    const [total, rows] = await Promise.all([this.prisma.projectTracking.count({ where }), this.prisma.projectTracking.findMany({ where, orderBy: [SORT[f.sort](f.dir), { id: "asc" }], skip: (f.page - 1) * f.pageSize, take: f.pageSize })]);
    return { total, page: f.page, pageSize: f.pageSize, items: await this.present(u, rows) };
  }

  @RequireFeature("dashboard_export", "view")
  @Get("export")
  async export(@CurrentUser() u: AuthUser, @Query() query: Record<string, string>, @Res() res: Response) {
    if (!can(u, "pm_dashboard")) throw new ForbiddenException("You cannot open the PM Dashboard"); rateLimit(`desk-export:${u.id}`, 30, 10 * 60_000, "Too many exports. Please wait a few minutes.");
    const { format = "xlsx", ...rest } = clean(query); const rows = await this.present(u, await this.prisma.projectTracking.findMany({ where: await this.where(u, parse(LIST, rest)), orderBy: { expectedCompletion: { sort: "asc", nulls: "last" } }, take: format === "pdf" ? 2000 : 10_000 })); const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: this.tid(u) }, select: { name: true } });
    await this.audit.log(u, "projects.exported", { entityType: "ProjectTracking", details: { rows: rows.length, format, filters: rest } }); const d = (x: Date | null) => (x ? x.toISOString().slice(0, 10) : "");
    return sendTable(res, format, `Project status ${new Date().toISOString().slice(0, 10)}`, ["Project ID", "Project", "Client", "Bid ID", "Project Manager", "Start", "Expected completion", "Status", "Completion", "Actual completion", "Closed", "Deadline", "Last sync"], rows.map((r) => [r.projectId, r.name, r.client, r.bidRef, r.manager, d(r.startDate), d(r.expectedCompletion), PROJECT_STATES[r.state] ?? r.state, r.progress === null ? "" : `${r.progress}%`, d(r.actualCompletion), d(r.closedAt), { overdue: "Overdue", soon: "Close", ok: "", none: "" }[r.deadline], r.lastSyncAt ?? ""]), [], { company: t.name, by: u.name });
  }

  private mayRun(u: AuthUser) { if (!can(u, "samptrek", "edit")) throw new ForbiddenException("You cannot sync SAMPTREK"); }
  @HttpCode(200)
  @Post("sync")
  async run(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    this.mayRun(u); rateLimit(`project-sync:${this.tid(u)}`, 20, 10 * 60_000, "Too many syncs. Please wait a few minutes."); const b = parse(z.object({ everything: z.boolean().default(false), retry: z.boolean().default(false) }), body ?? {});
    const { run } = await this.sync.start(this.tid(u), b.retry ? "RETRY" : "MANUAL", u.id, b.everything); await this.audit.log(u, "integration.sync", { entityType: "Integration", entityId: "samptrek", details: { run: run.id, kind: run.kind } }); return run;
  }
  @Get("sync")
  async runs(@CurrentUser() u: AuthUser) {
    if (!can(u, "samptrek")) throw new ForbiddenException("You cannot open the SAMPTREK connection"); const rows = await this.prisma.syncRun.findMany({ where: { tenantId: this.tid(u), provider: "samptrek" }, orderBy: { startedAt: "desc" }, take: 30 });
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.startedById).filter(Boolean) as string[] } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    return { connection: await this.connection(u), runs: rows.map((r) => ({ ...r, startedBy: r.startedById ? names.get(r.startedById) ?? null : null })) };
  }

  @Get(":id")
  async one(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const r = await this.prisma.projectTracking.findFirst({ where: { AND: [await this.scope(u), { id }] } }); if (!r) throw new NotFoundException("Project not found"); return { ...(await this.present(u, [r]))[0], canLink: this.everything(u) && can(u, "samptrek", "edit") };
  }
  /** Which bid a project came from. This changes only the link here, nothing in SAMPTREK. */
  @Post(":id/link")
  async link(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    this.mayRun(u); if (!this.everything(u)) throw new ForbiddenException("Only people who see every project can link one to a bid"); const b = parse(z.object({ bidId: z.string().uuid("Choose a bid") }), body);
    const r = await this.prisma.projectTracking.findFirst({ where: { AND: [await this.scope(u), { id }] } }); if (!r) throw new NotFoundException("Project not found"); if (r.bidId) throw new BadRequestException("This project already belongs to a bid");
    const bid = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: b.bidId }), select: { id: true, ref: true } }); if (!bid) throw new NotFoundException("Bid not found");
    await this.prisma.$transaction(async (tx) => {
      const other = await tx.projectTracking.findUnique({ where: { tenantId_bidId: { tenantId: r.tenantId, bidId: bid.id } } });
      if (other?.externalId || other?.pushStatus === "PUSHED") throw new BadRequestException(`${bid.ref} already belongs to project ${other.externalRef ?? other.externalId ?? other.name}`);
      // Only an empty place kept for a project that was never sent
      if (other) await tx.projectTracking.delete({ where: { id: other.id } });
      await tx.projectTracking.update({ where: { id }, data: { bidId: bid.id, bidRef: bid.ref } });
    });
    await this.audit.log(u, "project.linked", { entityType: "ProjectTracking", entityId: id, details: { bid: bid.ref, project: r.externalId } }); return this.one(u, id);
  }
}
