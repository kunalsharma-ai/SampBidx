import { stamp } from "../company/clock";
import { companyFormat } from "../company/limits";
import { followZone } from "../company/limits";
import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Post, Put, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import { addTat, calendarWorks, formatMinutes, milestoneTimes, tatClock, tatMinutes, tatMoment, TAT_BANDS, TERMINAL_STAGES, type RfqStage, type TatMilestone } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { rateLimit } from "../common/ratelimit";
import { sendTable } from "../common/table";
import { rfqWhere } from "../common/scope";
import { NotifyService } from "../notifications/notify.service";
import { OpsQuery, parseFilters, type Filters } from "../ops/query";
import { OwnershipService } from "../ops/ownership.guard";
import { CLOCK, clockOf, customTat, endTat, tatConfig } from "./clock";

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/, "Use a time such as 09:00");
const zone = z.string().max(60).refine((v) => { try { new Intl.DateTimeFormat("en", { timeZone: v }); return true; } catch { return false; } }, "Unknown time zone");
const words = z.array(z.string().trim().min(1).max(80)).max(50).optional();
const percent = z.number().int().min(1).max(100);
const basis = z.enum(["elapsed", "working"]);
export const SETTINGS = z.object({
  enabled: z.boolean(), basis, timezone: zone, workingDays: z.array(z.number().int().min(0).max(6)).max(7).transform((v) => [...new Set(v)].sort()), start: time, end: time,
  holidays: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).max(400).transform((v) => [...new Set(v)].sort()),
  rules: z.array(z.object({
    id: z.string().trim().min(1).max(60), name: z.string().trim().min(1, "Give the rule a name").max(80), minutes: z.number().int().min(5, "At least 5 minutes").max(525_600), enabled: z.boolean(), basis: basis.nullable().optional(),
    match: z.object({ categories: z.array(z.enum(["quantitative", "qualitative", "mixed", "other"])).max(4).optional(), services: words, industries: words, audience: words, minCountries: z.number().int().min(1).max(250).nullable().optional(), clientId: z.string().uuid().nullable().optional() }),
  })).max(200).refine((v) => new Set(v.map((r) => r.id)).size === v.length, "Two rules have the same id"),
  otherMinutes: z.number().int().min(5).max(525_600),
  reminders: z.object({ at: z.array(percent).max(10), overdueEvery: z.number().int().min(0).max(1440), overdueTimes: z.number().int().min(0).max(20), notifyOwner: z.boolean(), notifyTeam: z.boolean(), adminsFrom: percent.nullable(), superAdminsFrom: percent.nullable() }),
  vendorMinutes: z.number().int().min(15).max(525_600),
});
const round = (n: number) => Math.round(n * 10) / 10;
const avg = (v: number[]) => (v.length ? round(v.reduce((a, b) => a + b, 0) / v.length) : null);

/** The client's turnaround time: rules, the clock of a bid, extensions and the compliance report. */
@RequireFeature("tat", "view")
@Controller("tat")
export class TatController {
  constructor(private prisma: PrismaService, private audit: AuditService, private q: OpsQuery, private notify: NotifyService, private own: OwnershipService) {}

  @Get("settings")
  async settings(@CurrentUser() u: AuthUser) { return { ...(await tatConfig(this.prisma, u.tenantId as string)), canEdit: can(u, "tat", "full") }; }

  @RequireFeature("tat", "full")
  @Put("settings")
  async save(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(SETTINGS, body); const tenantId = u.tenantId as string;
    if (!calendarWorks(b)) throw new BadRequestException({ message: "Working hours need at least one day and an end after the start", fields: [{ path: "end", message: "After the start" }] });
    const clients = [...new Set(b.rules.map((r) => r.match.clientId).filter(Boolean) as string[])];
    if (clients.length !== (await this.prisma.company.count({ where: { tenantId, id: { in: clients } } }))) throw new BadRequestException("A client of these rules was not found");
    const before = await tatConfig(this.prisma, tenantId);
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Tenant" WHERE id = ${tenantId} FOR UPDATE`;
      const t = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } });
      await tx.tenant.update({ where: { id: tenantId }, data: { settings: { ...(t.settings as object), tat: b, ...followZone(t.settings, "scheduling", b.timezone) } as object } });
    });
    await this.audit.log(u, "tat.settings_updated", { entityType: "tenant", entityId: tenantId, before, after: b });
    return this.settings(u);
  }

  private async load(u: AuthUser, id: string) {
    const r = await this.prisma.rfq.findFirst({ where: await rfqWhere(this.prisma, u, { id }) });
    if (!r) throw new NotFoundException("Bid not found");
    return r;
  }

  /** The clock of one bid with its history, the time each step took and, apart from it, the vendors' own response times. */
  @Get("bids/:id")
  async one(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const r = await this.load(u, id); const s = await tatConfig(this.prisma, r.tenantId);
    const [events, stages, requests] = await Promise.all([
      this.prisma.tatEvent.findMany({ where: { rfqId: id }, orderBy: { at: "asc" } }), this.prisma.rfqStageHistory.findMany({ where: { rfqId: id }, orderBy: { at: "asc" } }),
      this.prisma.vendorRfq.findMany({ where: { tenantId: r.tenantId, bidId: { in: (await this.prisma.bid.findMany({ where: { rfqId: id }, select: { id: true } })).map((b) => b.id) } }, include: { invites: { select: { id: true, vendorId: true, sentAt: true, respondedAt: true, dueAt: true, status: true } } } }),
    ]);
    const first = (to: string[]) => stages.find((x) => to.includes(x.to))?.at ?? null; const min = (d: (Date | null)[]) => d.filter((x): x is Date => !!x).sort((a, b) => +a - +b)[0] ?? null;
    const sent = requests.filter((x) => x.sentAt); const asked = sent.flatMap((x) => x.invites.map((i) => ({ ...i, deadline: i.dueAt ?? x.deadline, ref: x.ref, requestId: x.id, open: x.status === "SENT" })));
    const at: Partial<Record<TatMilestone, Date | null>> = {
      received: r.tatStartedAt ?? r.receivedAt, reviewed: first(["REQUIREMENT_ANALYSIS", "VENDOR_COORDINATION", "COSTING", "QUOTATION_PREP", "AWAITING_APPROVAL"]), vendor_prepared: min(requests.map((x) => x.createdAt)), vendor_sent: min(sent.map((x) => x.sentAt)),
      vendor_costing: min(asked.filter((i) => ["QUOTED", "SELECTED", "NOT_SELECTED"].includes(i.status)).map((i) => i.respondedAt)), costing_done: first(["AWAITING_APPROVAL", "APPROVED"]), approved: first(["APPROVED", "SUBMITTED"]), submitted: r.submittedAt,
    };
    const showVendors = can(u, "vendors"); const people = new Map((await this.prisma.user.findMany({ where: { id: { in: events.map((e) => e.byId).filter(Boolean) as string[] } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    const names = showVendors ? new Map((await this.prisma.company.findMany({ where: { id: { in: asked.map((i) => i.vendorId) } }, select: { id: true, name: true } })).map((x) => [x.id, x.name])) : new Map<string, string>();
    return {
      id, ref: r.ref, clock: clockOf(r), originalDeadline: r.tatOriginalAt, clientDeadline: r.dueAt, calendar: { timezone: s.timezone, workingDays: s.workingDays, start: s.start, end: s.end, holidays: s.holidays },
      canEdit: can(u, "tat", "edit") && !r.tatEndedAt && !TERMINAL_STAGES.includes(r.stage as RfqStage), milestones: milestoneTimes(at),
      events: events.map((e) => ({ id: e.id, kind: e.kind, from: e.fromDeadline, to: e.toDeadline, minutes: e.minutes, rule: e.ruleName, reason: e.reason, by: e.byId ? people.get(e.byId) ?? null : null, at: e.at })),
      vendors: showVendors ? asked.map((i) => ({ id: i.id, requestId: i.requestId, ref: i.ref, vendor: names.get(i.vendorId) ?? "Vendor", clock: { startedAt: i.sentAt, deadline: i.deadline, endedAt: i.respondedAt ?? (i.open ? null : i.deadline), cancelled: !i.respondedAt && !i.open, basis: "elapsed" }, minutes: i.respondedAt ? Math.round((+i.respondedAt - +i.sentAt) / 60_000) : null })) : [],
    };
  }

  /** Moves the deadline. The start and the first deadline stay, and the reason is kept for good. */
  @RequireFeature("tat", "edit")
  @Post("bids/:id/extend")
  async extend(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ minutes: z.number().int().min(1).max(525_600).optional(), deadline: z.coerce.date().optional(), reason: z.string().trim().min(3, "Give a reason").max(1000) }).refine((v) => !!v.minutes !== !!v.deadline, "Choose the extra time or a new deadline"), body);
    const seen = await this.load(u, id); await this.own.assert(u, { rfqId: id, bidId: null, ownerId: seen.assigneeId }, "team"); const s = await tatConfig(this.prisma, seen.tenantId);
    const to = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Rfq" WHERE id = ${id} FOR UPDATE`;
      const r = await tx.rfq.findUniqueOrThrow({ where: { id } });
      if (!r.tatDeadline || !r.tatStartedAt) throw new BadRequestException("This bid has no TAT yet. Set one first.");
      if (r.tatEndedAt) throw new BadRequestException("This bid is already submitted or closed. Its TAT can no longer change.");
      const how = r.tatBasis === "working" ? "working" as const : "elapsed" as const;
      const next = b.deadline ?? addTat(r.tatDeadline, b.minutes!, how, s);
      if (next <= r.tatDeadline) throw new BadRequestException({ message: "The new deadline must be later than the present one", fields: [{ path: "deadline", message: "Later than now set" }] });
      const total = Math.round(tatMinutes(r.tatStartedAt, next, how, s));
      await tx.rfq.update({ where: { id }, data: { tatDeadline: next, tatMinutes: total, tatWarnAt: tatMoment(r.tatStartedAt, next, TAT_BANDS.approaching, how, s) } });
      await tx.tatEvent.create({ data: { tenantId: r.tenantId, rfqId: id, kind: "EXTENDED", fromDeadline: r.tatDeadline, toDeadline: next, minutes: total, ruleName: r.tatRuleName, reason: b.reason, byId: u.id } });
      await endTat(tx, id);
      return { from: r.tatDeadline, next };
    });
    await this.audit.log(u, "tat.extended", { entityType: "rfq", entityId: id, before: { deadline: to.from }, after: { deadline: to.next }, details: { ref: seen.ref, original: seen.tatOriginalAt, reason: b.reason } });
    const tell = new Set([seen.assigneeId ?? "", ...(await this.notify.superAdmins(seen.tenantId))]); tell.delete(u.id);
    await this.notify.send([...tell], { category: "deadline", type: "tat.extended", params: { name: u.name, ref: seen.ref, until: stamp(to.next, companyFormat((await this.prisma.tenant.findUniqueOrThrow({ where: { id: seen.tenantId }, select: { settings: true } })).settings)), reason: b.reason }, link: `/rfqs/${id}`, tenantId: seen.tenantId });
    return this.one(u, id);
  }

  /** A TAT for this one bid instead of the one its rule gives. Bids from before the clock existed start now. */
  @RequireFeature("tat", "edit")
  @Post("bids/:id/set")
  async set(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ minutes: z.number().int().min(5, "At least 5 minutes").max(525_600), reason: z.string().trim().min(3, "Give a reason").max(1000) }), body);
    const r = await this.load(u, id); await this.own.assert(u, { rfqId: id, bidId: null, ownerId: r.assigneeId }, "team");
    if (r.tatEndedAt || r.submittedAt || TERMINAL_STAGES.includes(r.stage as RfqStage)) throw new BadRequestException("This bid is already submitted or closed. Its TAT can no longer change.");
    if (r.tatDeadline && r.tatOriginalAt && +r.tatDeadline !== +r.tatOriginalAt) throw new BadRequestException("This TAT was extended. Extend it again instead of replacing it.");
    await this.prisma.$transaction((tx) => customTat(tx, id, b.minutes, u.id, b.reason));
    await this.audit.log(u, "tat.set", { entityType: "rfq", entityId: id, before: { minutes: r.tatMinutes, deadline: r.tatDeadline }, after: { minutes: b.minutes }, details: { ref: r.ref, reason: b.reason } });
    return this.one(u, id);
  }

  // ---------------------------------------------------------------- Report
  async build(u: AuthUser, f: Filters) {
    const s = await tatConfig(this.prisma, u.tenantId as string); const range = await this.q.range(u, f); const now = new Date();
    const base = await this.q.rfqs(u, { ...f, period: "all" });
    const [rows, invites] = await Promise.all([
      this.prisma.rfq.findMany({ where: { AND: [base, { tatDeadline: { not: null } }, { OR: [{ tatEndedAt: { not: null, ...range } }, { tatResult: null }] }] }, select: { id: true, ref: true, title: true, assigneeId: true, spec: true, receivedAt: true, client: { select: { name: true } }, clientCompany: true, bids: { where: { archivedAt: null }, select: { category: true }, take: 1 }, ...CLOCK }, orderBy: { tatStartedAt: "desc" }, take: 50_000 }),
      this.prisma.vendorInvite.findMany({ where: { tenantId: u.tenantId as string, vendorRfq: { status: { not: "DRAFT" }, bidId: { in: (await this.prisma.bid.findMany({ where: { rfq: base }, select: { id: true } })).map((b) => b.id) } }, sentAt: range }, select: { sentAt: true, respondedAt: true, dueAt: true, vendorRfq: { select: { deadline: true } } } }),
    ]);
    const people = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.assigneeId).filter(Boolean) as string[])] } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    const items = rows.map((r) => {
      const c = tatClock({ startedAt: r.tatStartedAt!, deadline: r.tatDeadline!, endedAt: r.tatEndedAt, cancelled: r.tatResult === "STOPPED", basis: r.tatBasis }, s, now);
      return { id: r.id, ref: r.ref, title: r.title, client: r.client?.name ?? r.clientCompany, ownerId: r.assigneeId, owner: r.assigneeId ? people.get(r.assigneeId) ?? null : null, methodology: String((r.spec as { methodology?: string }).methodology ?? "").split(", ")[0] || null, category: r.bids[0]?.category ?? null, rule: r.tatRuleName, startedAt: r.tatStartedAt!, deadline: r.tatDeadline!, original: r.tatOriginalAt, endedAt: r.tatEndedAt, result: r.tatResult, state: c.state, minutes: r.tatMinutes, elapsed: Math.round(c.elapsedMinutes), late: c.remainingMinutes < 0 && c.state !== "stopped" ? Math.round(-c.remainingMinutes) : null, extended: +r.tatDeadline! !== +(r.tatOriginalAt ?? r.tatDeadline!) };
    });
    const done = items.filter((x) => x.result === "MET" || x.result === "MISSED");
    const group = (key: (x: (typeof items)[number]) => [string, string]) => { const m = new Map<string, { key: string; label: string; rows: typeof items }>(); for (const x of items.filter((i) => i.result !== "STOPPED")) { const [k, label] = key(x); const g = m.get(k) ?? { key: k, label, rows: [] }; g.rows.push(x); m.set(k, g); } return [...m.values()].map((g) => { const d = g.rows.filter((x) => x.result); const met = d.filter((x) => x.result === "MET").length; return { key: g.key, label: g.label, bids: g.rows.length, finished: d.length, met, missed: d.length - met, overdue: g.rows.filter((x) => x.state === "breached").length, compliance: d.length ? Math.round((met / d.length) * 100) : null, avgMinutes: avg(d.map((x) => x.elapsed)) }; }).sort((a, b) => b.bids - a.bids); };
    const met = done.filter((x) => x.result === "MET").length;
    const month = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: s.timezone, year: "numeric", month: "2-digit" }).format(d).slice(0, 7);
    const months = new Map<string, typeof done>(); for (const x of done) { const k = month(x.endedAt!); months.set(k, [...(months.get(k) ?? []), x]); }
    const answered = invites.filter((i) => i.respondedAt);
    return {
      totals: { finished: done.length, met, missed: done.length - met, compliance: done.length ? Math.round((met / done.length) * 1000) / 10 : null, avgClosureMinutes: avg(done.map((x) => x.elapsed)), running: items.filter((x) => !x.result).length, overdue: items.filter((x) => x.state === "breached").length, approaching: items.filter((x) => x.state === "approaching" || x.state === "critical").length, extended: items.filter((x) => x.extended).length },
      vendors: { asked: invites.length, answered: answered.length, avgResponseMinutes: avg(answered.map((i) => (+i.respondedAt! - +i.sentAt) / 60_000)), late: invites.filter((i) => (i.respondedAt ?? now) > (i.dueAt ?? i.vendorRfq.deadline)).length },
      people: group((x) => [x.ownerId ?? "-", x.owner ?? "Unassigned"]), methodologies: group((x) => [x.methodology ?? "-", x.methodology ?? "Not set"]), rules: group((x) => [x.rule ?? "-", x.rule ?? "Not set"]),
      months: [...months].sort(([a], [b]) => a.localeCompare(b)).map(([m, v]) => { const ok = v.filter((x) => x.result === "MET").length; return { month: m, finished: v.length, met: ok, missed: v.length - ok, compliance: Math.round((ok / v.length) * 100), avgMinutes: avg(v.map((x) => x.elapsed)) }; }), items,
    };
  }

  @Get("report")
  async report(@CurrentUser() u: AuthUser, @Query() query: Record<string, string>) {
    const r = await this.build(u, parseFilters(query));
    // What needs attention first: the most overdue, then the next to run out.
    // What can still be saved comes first; bids that closed late are a list of their own.
    return { ...r, items: r.items.filter((x) => !x.result).sort((a, b) => +a.deadline - +b.deadline).slice(0, 100), missed: r.items.filter((x) => x.result === "MISSED").sort((a, b) => +b.endedAt! - +a.endedAt!).slice(0, 50) };
  }

  @RequireFeature("dashboard_export", "view")
  @Get("report/export")
  async export(@CurrentUser() u: AuthUser, @Query() query: Record<string, string>, @Res() res: Response) {
    if (!can(u, "tat")) throw new NotFoundException("Not found");
    rateLimit(`desk-export:${u.id}`, 30, 10 * 60_000, "Too many exports. Please wait a few minutes.");
    const { format = "xlsx", ...rest } = query; const r = await this.build(u, parseFilters(rest)); const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: u.tenantId as string }, select: { name: true } });
    await this.audit.log(u, "tat.report_exported", { entityType: "tat", details: { format, rows: r.items.length, filters: rest } });
    const m = (v: number | null) => (v === null ? "" : formatMinutes(v)); const pct = (v: number | null) => (v === null ? "" : `${v}%`);
    const group = (name: string, rows: Awaited<ReturnType<TatController["build"]>>["people"]) => ({ name, header: ["Name", "Bids", "Finished", "Within TAT", "Missed", "Overdue now", "Compliance", "Average time"], rows: rows.map((x) => [x.label, x.bids, x.finished, x.met, x.missed, x.overdue, pct(x.compliance), m(x.avgMinutes)]) });
    return sendTable(res, format, `TAT compliance ${new Date().toISOString().slice(0, 10)}`, ["Bid ID", "Title", "Client", "Bid executive", "Methodology", "TAT rule", "Received", "TAT", "Deadline", "First deadline", "Finished", "Time used", "Late by", "Result"],
      r.items.map((x) => [x.ref, x.title, x.client, x.owner ?? "Unassigned", x.methodology, x.rule, x.startedAt, m(x.minutes), x.deadline, x.extended ? x.original : "", x.endedAt ?? "", m(x.elapsed), x.late === null ? "" : m(x.late), x.result === "MET" ? "Within TAT" : x.result === "MISSED" ? "Missed" : x.result === "STOPPED" ? "Closed without a quotation" : x.state === "breached" ? "Overdue" : "Running"]),
      [group("By person", r.people), group("By methodology", r.methodologies), { name: "By month", header: ["Month", "Finished", "Within TAT", "Missed", "Compliance", "Average time"], rows: r.months.map((x) => [x.month, x.finished, x.met, x.missed, pct(x.compliance), m(x.avgMinutes)]) }],
      { company: t.name, by: u.name, facts: [["TAT compliance", r.totals.compliance === null ? "No data yet" : `${r.totals.compliance}%`], ["Within TAT", String(r.totals.met)], ["Missed", String(r.totals.missed)], ["Overdue now", String(r.totals.overdue)], ["Average closure", m(r.totals.avgClosureMinutes) || "-"], ["Average vendor response", m(r.vendors.avgResponseMinutes) || "-"]] });
  }
}
