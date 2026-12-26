import { Controller, ForbiddenException, Get, NotFoundException, Param, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import { ACTIVITY_GROUPS, amountInWords, formatMinutes, MAIL_STATE, mailState, PRIORITY_LABELS, STEP_STATE_LABEL, tatClock, type ActivityGroup } from "@sampbidx/core";
import { AuditService } from "../common/audit.service";
import { can, type AuthUser } from "../common/context";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { PrismaService } from "../common/prisma.service";
import { rateLimit } from "../common/ratelimit";
import { sendTable, type TableSheet } from "../common/table";
import { parse, z } from "../common/zod";
import { FilesService } from "../files/files.service";
import { activities, documentList, fileIds, LOGGED_ACTIONS, type FileRow } from "./bid-360.activity";
import { Bid360Service, type Loaded } from "./bid-360.service";

const GROUPS = Object.keys(ACTIVITY_GROUPS) as [ActivityGroup, ...ActivityGroup[]];
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** The 360° dashboard of one bid. Read only: every change goes through the address that already does it and checks it. */
@RequireFeature("bid_360", "view")
@Controller("bids/:id/360")
export class Bid360Controller {
  constructor(private prisma: PrismaService, private svc: Bid360Service, private files: FilesService, private audit: AuditService) {}

  @Get()
  overview(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.svc.overview(u, id); }

  private async fileRows(d: Loaded) { return new Map<string, FileRow>((await this.prisma.attachment.findMany({ where: { id: { in: fileIds(d) }, tenantId: d.bid.tenantId }, select: { id: true, name: true, mime: true, size: true, ownerId: true, createdAt: true, scope: true, tenantId: true } })).map((f) => [f.id, f])); }
  private logged(d: Loaded) { return this.prisma.auditLog.findMany({ where: { tenantId: d.bid.tenantId, action: { in: LOGGED_ACTIONS }, OR: [{ entityType: { in: ["bid", "Bid"] }, entityId: d.bid.id }, ...(d.bid.rfqId ? [{ rfqId: d.bid.rfqId }] : [])] }, orderBy: { at: "desc" }, take: 3000 }); }

  @RequireFeature("bid_360_activity", "view")
  @Get("activity")
  async activity(@CurrentUser() u: AuthUser, @Param("id") id: string, @Query() query: Record<string, string>) {
    const q = parse(z.object({ group: z.enum(GROUPS).optional(), by: z.string().uuid().optional(), from: day.optional(), to: day.optional(), zone: z.string().max(60).optional(), page: z.coerce.number().int().min(1).max(10_000).default(1), pageSize: z.coerce.number().int().min(5).max(100).default(20) }), query);
    const d = await this.svc.load(u, id); const all = activities(u, d, await this.logged(d), await this.fileRows(d));
    // Days are those of the reader's calendar, as the page shows them.
    const dayOf = dayIn(q.zone); const rows = all.filter((a) => (!q.group || a.group === q.group) && (!q.by || a.by === q.by) && (!q.from || dayOf(a.at) >= q.from) && (!q.to || dayOf(a.at) <= q.to));
    const names = await this.svc.people(u, all.flatMap((a) => [a.by, /^@([\w-]{36})/.exec(a.detail ?? "")?.[1]])); const name = (x: string | null) => (x ? names.get(x)?.name ?? null : null);
    const oldest = await this.prisma.logArchive.findFirst({ where: { tenantId: d.bid.tenantId, status: "ACTIVE", toAt: { gte: d.bid.createdAt } }, orderBy: { toAt: "desc" }, select: { toAt: true } });
    return {
      total: rows.length, page: q.page, pageSize: q.pageSize, counts: Object.fromEntries(GROUPS.map((g) => [g, all.filter((a) => a.group === g).length])), people: [...new Set(all.map((a) => a.by).filter((x): x is string => !!x))].map((x) => ({ id: x, name: name(x) })).filter((x) => x.name).sort((a, b) => a.name!.localeCompare(b.name!)),
      /** Small edits up to this moment are in the log archive; all steps of the bid are still in the list */
      archivedUntil: oldest?.toAt ?? null,
      items: rows.slice((q.page - 1) * q.pageSize, q.page * q.pageSize).map((a) => ({ ...a, detail: a.detail?.replace(/^@([\w-]{36})/, (_, x: string) => name(x) ?? "Former colleague") ?? null, person: name(a.by) ? { id: a.by, name: name(a.by) } : { id: null, name: a.byName ?? "Former colleague" } })),
    };
  }

  @RequireFeature("bid_360_documents", "view")
  @Get("documents")
  async documents(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const d = await this.svc.load(u, id), rows = await this.fileRows(d); const list = documentList(u, d, rows); const names = await this.svc.people(u, list.map((x) => x.by));
    return Promise.all(list.map(async (x) => ({ ...x, allowed: x.fileId ? await this.files.allowed(u, rows.get(x.fileId)!) : x.allowed, by: x.by ? names.get(x.by)?.name ?? null : x.byName })));
  }

  /** What the reader sees on the dashboard, as a file. Parts that are switched off are not in it. */
  @RequireFeature("bid_360_summary", "view")
  @Get("summary")
  async summary(@CurrentUser() u: AuthUser, @Param("id") id: string, @Query() query: Record<string, string>, @Res() res: Response) {
    const q = parse(z.object({ format: z.enum(["pdf", "xlsx", "csv"]).default("pdf") }), query);
    if (!can(u, "bid_360")) throw new ForbiddenException("The dashboard of a bid is not available to you");
    rateLimit(`bid-summary:${u.id}`, 30, 10 * 60_000, "Too many downloads. Please wait a few minutes.");
    const o = await this.svc.overview(u, id), h = o.head; const t = await this.prisma.tenant.findUnique({ where: { id: u.tenantId as string }, select: { name: true } }); if (!t) throw new NotFoundException("Not found");
    const money = (v: string | null | undefined, c = o.basic.currency) => (v ? `${c} ${Number(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "Not Available"); const na = (v: unknown, none = "Not Available") => (v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length) ? none : Array.isArray(v) ? v.join(", ") : v);
    const clock = h.clock ? tatClock({ startedAt: h.clock.startedAt, deadline: h.clock.deadline, endedAt: h.clock.endedAt, cancelled: h.clock.cancelled, basis: h.clock.basis }, h.calendar) : null;
    const left = !clock ? "Not Available" : clock.running ? (clock.remainingMinutes < 0 ? `${formatMinutes(-clock.remainingMinutes)} overdue` : `${formatMinutes(clock.remainingMinutes)} left`) : clock.state === "met" ? "Within TAT" : clock.state === "missed" ? "TAT missed" : "Stopped";
    const main: unknown[][] = [["Subject", h.title], ["Client", h.client.name], ["Bid ID", h.ref], ["Status", h.statusLabel], ["Priority", PRIORITY_LABELS[h.priority] ?? h.priority], ["Sender", na([h.sender.name, h.sender.email].filter(Boolean).join(", "))], ["Received", na(o.basic.receivedAt)], ["Created", o.basic.createdAt], ["Last updated", o.basic.updatedAt], ["Source", na(o.basic.source)], ["Category", o.basic.category], ["Industry", na(o.basic.industry)], ["Countries", na(o.basic.countries)], ["Bid Manager", na(h.managers.map((m) => m!.name), "Not Assigned")], ["Bid Executive", na(h.executive?.name, "Not Assigned")], ["Submission deadline", na(h.dueAt)], ["Turnaround time", left]];
    const more: TableSheet[] = []; const sheet = (name: string, header: string[], rows: unknown[][]) => more.push({ name, header, rows });
    if (o.spec) sheet("Specifications", ["Field", "Value"], [["Description", na(o.spec.description)], ["Methodology", na(o.spec.methodologies)], ["Target audience", na(o.spec.audience)], ["Segments", na(o.spec.segments)], ["Sample size", na(o.spec.sampleSize ?? o.spec.targetCompletes)], ["LOI (minutes)", na(o.spec.loi)], ["Languages", na(o.spec.languages)], ["Timeline", na(o.spec.timeline ?? o.spec.duration)], ["Deliverables", na(o.spec.deliverables)], ["Requirements", na(o.spec.requirements)]]);
    if (o.commercial) { const c = o.commercial; sheet("Commercials", ["Field", "Value"], [["Quotation total", money(c.total)], ...(c.total ? [["In words", amountInWords(c.total, c.currency)]] : []), ["First quotation", money(c.first?.value, c.first?.currency)], ["Revised quotation", money(c.revised?.value, c.revised?.currency)], ["Final submitted", money(c.submitted?.value, c.submitted?.currency)], ["Client's counter-offer", money(c.counter?.value, c.counter?.currency)], ["Taxes", money(c.taxTotal)], ["Valid until", na(c.validUntil)], ["Payment terms", na(c.paymentTerms)], ...(c.cost !== undefined ? [["Estimated cost", money(c.cost)]] : []), ...(c.profit !== undefined ? [["Profit", money(c.profit)], ["Margin", c.margin ? `${Number(c.margin).toFixed(1)}%` : "Not Available"]] : [])]); }
    if (o.email) { const m = o.email.quotation; sheet("Quotation e-mail", ["Field", "Value"], [["Status", MAIL_STATE[mailState(m)].label], ["Sent", na(m?.sentAt)], ["From", na(m?.from)], ["To", na(m?.to)], ["CC", na(m?.cc)], ["Subject", na(m?.subject)], ["Client replies recorded", o.email.replies]]); }
    if (o.ownership) sheet("Quotation ownership", ["Step", "Person", "Date", "Note"], o.ownership.steps.map((s) => [s.label, s.person?.name ?? "Not Available", s.at ?? "", s.note ?? ""]));
    if (o.progress) sheet("Progress", ["Step", "Status", "Person", "Date", "Time since the step before"], o.progress.steps.map((s) => [s.label, STEP_STATE_LABEL[s.state], s.person?.name ?? "", s.at ? new Date(s.at) : "", s.minutes === null ? "" : formatMinutes(s.minutes)]));
    if (o.followups) sheet("Follow-ups", ["Type", "Next action", "Due", "Status", "Assigned to", "Outcome"], o.followups.list.map((f) => [f.type, f.action, f.dueAt, f.status.toLowerCase(), f.assignee ?? "Not Assigned", f.outcome ?? ""]));
    if (o.outcome) sheet("Outcome", ["Field", "Value"], [["Status", o.outcome.label], ...(o.money ? [["Final quoted", money(o.outcome.quoted)], ["Negotiated", money(o.outcome.negotiated)], ["Confirmed", money(o.outcome.confirmed)]] : []), ["Reason", na(o.outcome.reason)], ["Client feedback", na(o.outcome.feedback)], ["Competitor", na(o.outcome.competitor)], ["Closed", na(o.outcome.closedAt, "Pending")], ["Processing time", formatMinutes(o.outcome.minutes)]]);
    await this.audit.log(u, "bid.summary_downloaded", { entityType: "bid", entityId: id, rfqId: h.rfqId, details: { format: q.format } });
    return sendTable(res, q.format, `${h.ref} summary`.replace(/[^\w .-]/g, "_"), ["Field", "Value"], main, more, { company: t.name, by: u.name, facts: [["Client", h.client.name], ["Quotation", h.amount ? money(h.amount.value) : "Hidden"], ["Status", h.statusLabel], ["Turnaround time", left], ["Bid Executive", h.executive?.name ?? "Not Assigned"]] });
  }
}
/** The calendar day of a moment in a time zone; an unknown zone counts as UTC. */
function dayIn(zone?: string) { let f: Intl.DateTimeFormat; try { f = new Intl.DateTimeFormat("en-CA", { timeZone: zone || "UTC", year: "numeric", month: "2-digit", day: "2-digit" }); } catch { f = new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", year: "numeric", month: "2-digit", day: "2-digit" }); } return (d: Date) => f.format(d); }
