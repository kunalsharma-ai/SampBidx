import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { daySpan, localToday, type Span, PERIODS, PRE_SUBMISSION_STAGES, resolvePeriod, TERMINAL_STAGES, OPEN_STAGES, type Period } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { can, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { bidWhere, rfqWhere, workspaceScope } from "../common/scope";
import { withTeamsBelow } from "../common/organisation";
import { tatConfig } from "../dashboards/clock";

const csv = z.string().max(2000).transform((v) => v.split(",").map((x) => x.trim()).filter(Boolean)).optional();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}/, "Use YYYY-MM-DD").optional();
const num = z.coerce.number().min(0).optional();
/** Bids can name several industries, written as "FMCG, Healthcare". Finds those that contain one of `list` as a whole entry. */
export const hasIndustry = (list: string[]) => list.flatMap((v) => [{ industry: v }, { industry: { startsWith: `${v}, ` } }, { industry: { endsWith: `, ${v}` } }, { industry: { contains: `, ${v}, ` } }]);

export const FILTERS = z.object({
  period: z.enum(PERIODS as unknown as [Period, ...Period[]]).default("all"), from: day, to: day,
  executiveId: csv, department: csv, projectCategory: csv, industry: csv, country: csv, clientId: csv, stage: csv, priority: csv, source: csv,
  receivedFrom: day, receivedTo: day, dueFrom: day, dueTo: day, assigned: z.enum(["yes", "no"]).optional(), mine: z.enum(["true", "false"]).optional(), archived: z.enum(["true", "false"]).optional(),
  /** State of the TAT clock */ tat: z.enum(["running", "ontrack", "approaching", "overdue", "met", "missed", "none"]).optional(), methodology: z.string().trim().max(200).optional(), category: csv, teamId: csv,
  minValue: num, maxValue: num, currency: z.string().length(3).toUpperCase().optional(), q: z.string().trim().max(200).optional(), metric: z.string().max(40).optional(), status: csv,
  sort: z.string().max(30).optional(), dir: z.enum(["asc", "desc"]).default("desc"), page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(200).default(25),
});
export type Filters = z.infer<typeof FILTERS>;
export const parseFilters = (q: unknown) => parse(FILTERS, Object.fromEntries(Object.entries((q ?? {}) as Record<string, unknown>).filter(([, v]) => v !== "" && v !== undefined)));

const DECIDED_WON = ["won", "partially_won", "converted_to_project"];
export const WON_STATUSES = DECIDED_WON;
export type Range = { gte?: Date; lt?: Date };
type Ctx = { range: Range; now: Date };
const D = 86400_000;
const endOf = (d: string) => new Date(new Date(d.slice(0, 10)).getTime() + D);

interface RfqMetric { on: "rfq"; group: "period" | "now"; where: (c: Ctx) => Prisma.RfqWhereInput }
interface BidMetric { on: "bid"; group: "period" | "now"; where: (c: Ctx) => Prisma.BidWhereInput }
interface TaskMetric { on: "followup"; group: "period" | "now"; where: (c: Ctx) => Prisma.FollowUpTaskWhereInput }

/**
 * The meaning of every dashboard number. The dashboard counts with these conditions and the list behind each number
 * filters with the same ones, so a number always equals the length of the list it opens.
 * "period" numbers count what happened in the chosen dates; "now" numbers describe the present.
 */
export const METRICS: Record<string, RfqMetric | BidMetric | TaskMetric> = {
  received: { on: "rfq", group: "period", where: ({ range }) => ({ receivedAt: range }) },
  cancelled: { on: "rfq", group: "period", where: ({ range }) => ({ stage: { in: ["CANCELLED", "NO_BID"] }, closedAt: range }) },
  completed: { on: "rfq", group: "period", where: ({ range }) => ({ stage: { in: TERMINAL_STAGES }, closedAt: range }) },
  submitted: { on: "bid", group: "period", where: ({ range }) => ({ submittedAt: { not: null, ...range } }) },
  won: { on: "bid", group: "period", where: ({ range }) => ({ status: { in: DECIDED_WON }, decidedAt: range }) },
  lost: { on: "bid", group: "period", where: ({ range }) => ({ status: "lost", decidedAt: range }) },
  new: { on: "rfq", group: "now", where: () => ({ stage: { in: ["RECEIVED", "REGISTERED"] } }) },
  requests: { on: "rfq", group: "now", where: () => ({ stage: { in: OPEN_STAGES }, bids: { none: { archivedAt: null } } }) },
  unassigned: { on: "rfq", group: "now", where: () => ({ assigneeId: null, stage: { in: OPEN_STAGES } }) },
  assigned: { on: "rfq", group: "now", where: () => ({ assigneeId: { not: null }, stage: { in: OPEN_STAGES } }) },
  newly_assigned: { on: "rfq", group: "now", where: () => ({ assigneeId: { not: null }, stage: "ASSIGNED" }) },
  in_progress: { on: "rfq", group: "now", where: () => ({ assigneeId: { not: null }, stage: { in: ["REQUIREMENT_ANALYSIS", "VENDOR_COORDINATION", "AWAITING_VENDOR", "COSTING", "QUOTATION_PREP"] } }) },
  evaluation: { on: "rfq", group: "now", where: () => ({ stage: { in: ["INITIAL_REVIEW", "REQUIREMENT_ANALYSIS"] } }) },
  awaiting_vendor: { on: "rfq", group: "now", where: () => ({ stage: { in: ["VENDOR_COORDINATION", "AWAITING_VENDOR"] } }) },
  quotation_prep: { on: "rfq", group: "now", where: () => ({ stage: { in: ["COSTING", "QUOTATION_PREP"] } }) },
  awaiting_approval: { on: "bid", group: "now", where: () => ({ status: "approval_pending" }) },
  ready: { on: "bid", group: "now", where: () => ({ status: { in: ["approved", "scheduled"] } }) },
  awaiting_client: { on: "bid", group: "now", where: () => ({ status: { in: ["quotation_sent", "awaiting_response", "negotiation", "expired"] } }) },
  overdue: { on: "rfq", group: "now", where: ({ now }) => ({ stage: { in: PRE_SUBMISSION_STAGES }, OR: [{ dueAt: { lt: now } }, { internalDeadline: { lt: now } }] }) },
  rejected: { on: "rfq", group: "period", where: ({ range }) => ({ stage: "NO_BID", closedAt: range }) },
  only_cancelled: { on: "rfq", group: "period", where: ({ range }) => ({ stage: "CANCELLED", closedAt: range }) },
  tat_met: { on: "rfq", group: "period", where: ({ range }) => ({ tatResult: "MET", tatEndedAt: range }) },
  tat_missed: { on: "rfq", group: "period", where: ({ range }) => ({ tatResult: "MISSED", tatEndedAt: range }) },
  tat_approaching: { on: "rfq", group: "now", where: ({ now }) => ({ tatResult: null, tatWarnAt: { lte: now }, tatDeadline: { gte: now } }) },
  tat_overdue: { on: "rfq", group: "now", where: ({ now }) => ({ tatResult: null, tatDeadline: { lt: now } }) },
  desk_overdue: { on: "rfq", group: "now", where: ({ now }) => ({ stage: { in: PRE_SUBMISSION_STAGES }, OR: [{ dueAt: { lt: now } }, { internalDeadline: { lt: now } }, { tatResult: null, tatDeadline: { lt: now } }] }) },
  pending: { on: "rfq", group: "now", where: () => ({ stage: { in: OPEN_STAGES } }) },
  awaiting_costing: { on: "rfq", group: "now", where: () => ({ stage: { in: ["VENDOR_COORDINATION", "AWAITING_VENDOR", "COSTING", "QUOTATION_PREP"] } }) },
  high_priority: { on: "rfq", group: "now", where: () => ({ priority: { in: ["URGENT", "HIGH"] }, stage: { in: OPEN_STAGES } }) },
  /** Nobody works on it, or a deadline has passed or ends within a day */
  attention: { on: "rfq", group: "now", where: ({ now }) => ({ stage: { in: PRE_SUBMISSION_STAGES }, OR: [{ assigneeId: null }, { dueAt: { lt: new Date(+now + D) } }, { internalDeadline: { lt: now } }] }) },
  waiting_update: { on: "rfq", group: "now", where: () => ({ stage: { in: ["AWAITING_VENDOR", "SUBMITTED", "AWAITING_CLIENT", "NEGOTIATION"] } }) },
  upcoming: { on: "rfq", group: "now", where: ({ now }) => ({ stage: { in: PRE_SUBMISSION_STAGES }, dueAt: { gte: now, lt: new Date(+now + 7 * D) } }) },
  followups_pending: { on: "followup", group: "now", where: () => ({ status: { in: ["PENDING", "RESCHEDULED"] } }) },
  followups_today: { on: "followup", group: "now", where: ({ now }) => { const s = new Date(now.toISOString().slice(0, 10)); return { status: { in: ["PENDING", "RESCHEDULED"] }, dueAt: { gte: s, lt: new Date(+s + D) } }; } },
  followups_overdue: { on: "followup", group: "now", where: ({ now }) => ({ status: { in: ["PENDING", "RESCHEDULED"] }, dueAt: { lt: now } }) },
};

@Injectable()
export class OpsQuery {
  constructor(private prisma: PrismaService) {}

  /** The chosen dates as moments, in days of the organisation's time zone, and the equally long time before them. */
  async spans(u: AuthUser, f: Pick<Filters, "period" | "from" | "to">): Promise<{ span: Span; before: Span | null; tz: string }> {
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: u.tenantId as string }, select: { settings: true } });
    const fy = Number((t.settings as { financialYearStart?: number }).financialYearStart ?? 4) || 4; const tz = (await tatConfig(this.prisma, u.tenantId as string)).timezone;
    // A custom end date includes that whole day.
    const p = resolvePeriod(f.period, localToday(new Date(), tz), fy, { from: f.from ?? null, to: f.to ?? null }, (t.settings as { regional?: { weekStart?: number } }).regional?.weekStart ?? 1);
    return { span: daySpan(p.from, p.to, tz), before: p.previous ? daySpan(p.previous.from, p.previous.to, tz) : null, tz };
  }
  async range(u: AuthUser, f: Filters): Promise<Range> {
    const { span } = await this.spans(u, f);
    return { ...(span.from ? { gte: span.from } : {}), ...(span.to ? { lt: span.to } : {}) };
  }

  /** People matching a department or a name, as ids. */
  private async people(u: AuthUser, where: Prisma.UserWhereInput) {
    return (await this.prisma.user.findMany({ where: { tenantId: u.tenantId as string, ...where }, select: { id: true } })).map((x) => x.id);
  }

  private async search(u: AuthUser, q: string): Promise<Prisma.RfqWhereInput[]> {
    const c = { contains: q, mode: "insensitive" as const };
    const people = await this.prisma.user.findMany({ where: { tenantId: u.tenantId as string, OR: [{ name: c }, { employeeCode: c }] }, select: { id: true, workspaceId: true, role: true, managedTeamIds: true }, take: 50 });
    // Searching for an Admin also finds the work of the teams they look after.
    const managerWs = await withTeamsBelow(this.prisma, u.tenantId as string, people.filter((p) => p.role === "ADMIN").flatMap((p) => [...(p.workspaceId ? [p.workspaceId] : []), ...p.managedTeamIds]));
    return [
      { ref: c }, { title: c }, { client: { name: c } }, { clientCompany: c }, { contactName: c }, { contactEmail: c }, { senderEmail: c }, { emailSubject: c }, { industry: c }, { projectCategory: c },
      ...(/^[a-z]{2}$/i.test(q) ? [{ countries: { has: q.toUpperCase() } }] : []),
      { bids: { some: { OR: [{ ref: c }, { title: c }] } } },
      ...(people.length ? [{ assigneeId: { in: people.map((p) => p.id) } }] : []),
      ...(managerWs.length ? [{ workspaceId: { in: managerWs } }] : []),
      ...(can(u, "vendor_coordination") ? [{ vendors: { some: { company: c, archivedAt: null } } }] : []),
    ];
  }

  private async rfqConditions(u: AuthUser, f: Filters): Promise<Prisma.RfqWhereInput[]> {
    const and: Prisma.RfqWhereInput[] = [];
    const inList = (k: "projectCategory" | "clientId" | "stage" | "priority" | "source") => { const v = f[k]; if (v?.length) and.push({ [k]: { in: v } }); };
    (["projectCategory", "clientId", "stage", "priority", "source"] as const).forEach(inList);
    if (f.industry?.length) and.push({ OR: hasIndustry(f.industry) });
    if (f.country?.length) and.push({ countries: { hasSome: f.country.map((c) => c.toUpperCase()) } });
    if (f.executiveId?.length) and.push({ assigneeId: { in: f.executiveId } });
    if (f.department?.length) and.push({ assigneeId: { in: await this.people(u, { department: { in: f.department } }) } });
    if (f.tat) { const now = new Date(); and.push({ running: { tatResult: null, tatDeadline: { not: null } }, ontrack: { tatResult: null, tatWarnAt: { gt: now } }, approaching: METRICS.tat_approaching.where({ range: {}, now }) as Prisma.RfqWhereInput, overdue: { tatResult: null, tatDeadline: { lt: now } }, met: { tatResult: "MET" }, missed: { tatResult: "MISSED" }, none: { tatDeadline: null } }[f.tat]); }
    if (f.methodology) and.push(f.methodology === "-" ? { OR: [{ spec: { path: ["methodology"], equals: "" } }, { spec: { path: ["methodology"], equals: Prisma.AnyNull } }] } : { spec: { path: ["methodology"], string_contains: f.methodology } });
    if (f.category?.length) and.push({ bids: { some: { archivedAt: null, category: { in: f.category } } } });
    if (f.teamId?.length) and.push({ workspaceId: { in: f.teamId } });
    if (f.mine === "true") and.push({ assigneeId: u.id });
    if (f.assigned) and.push({ assigneeId: f.assigned === "yes" ? { not: null } : null });
    if (f.receivedFrom || f.receivedTo) and.push({ receivedAt: { ...(f.receivedFrom ? { gte: new Date(f.receivedFrom) } : {}), ...(f.receivedTo ? { lt: endOf(f.receivedTo) } : {}) } });
    if (f.dueFrom || f.dueTo) and.push({ dueAt: { ...(f.dueFrom ? { gte: new Date(f.dueFrom) } : {}), ...(f.dueTo ? { lt: endOf(f.dueTo) } : {}) } });
    if ((f.minValue !== undefined || f.maxValue !== undefined) && can(u, "view_selling")) {
      const r = { ...(f.minValue !== undefined ? { gte: f.minValue } : {}), ...(f.maxValue !== undefined ? { lte: f.maxValue } : {}) };
      const cur = f.currency ? { currency: f.currency } : {};
      and.push({ OR: [{ bids: { some: { quotedValue: r, ...cur, archivedAt: null } } }, { bids: { none: { quotedValue: { not: null } } }, budget: r, ...cur }] });
    }
    if (f.q) and.push({ OR: await this.search(u, f.q) });
    return and;
  }

  async rfqs(u: AuthUser, f: Filters, metric?: string): Promise<Prisma.RfqWhereInput> {
    const and = await this.rfqConditions(u, f);
    const m = metric ? METRICS[metric] : undefined;
    const range = await this.range(u, f);
    if (m?.on === "rfq") and.push(m.where({ range, now: new Date() }));
    else if (m?.on === "bid") and.push({ bids: { some: { archivedAt: null, ...m.where({ range, now: new Date() }) } } });
    else if (f.period !== "all") and.push({ receivedAt: range });
    return rfqWhere(this.prisma, u, { archivedAt: f.archived === "true" ? { not: null } : null, AND: and });
  }

  /** Bids can exist without an RFQ, so the RFQ filters apply to the bid's own fields where it has them. */
  async bids(u: AuthUser, f: Filters, metric?: string): Promise<Prisma.BidWhereInput> {
    const and: Prisma.BidWhereInput[] = [];
    if (f.executiveId?.length) and.push({ ownerId: { in: f.executiveId } });
    if (f.department?.length) and.push({ ownerId: { in: await this.people(u, { department: { in: f.department } }) } });
    if (f.mine === "true") and.push({ ownerId: u.id });
    if (f.clientId?.length) and.push({ clientId: { in: f.clientId } });
    if (f.industry?.length) and.push({ OR: [...hasIndustry(f.industry), { rfq: { OR: hasIndustry(f.industry) } }] });
    if (f.projectCategory?.length) and.push({ rfq: { projectCategory: { in: f.projectCategory } } });
    if (f.country?.length) and.push({ OR: [{ countries: { some: { country: { in: f.country.map((c) => c.toUpperCase()) } } } }, { rfq: { countries: { hasSome: f.country.map((c) => c.toUpperCase()) } } }] });
    if (f.priority?.length) and.push({ rfq: { priority: { in: f.priority } } });
    if (f.stage?.length) and.push({ rfq: { stage: { in: f.stage } } });
    if (f.status?.length) and.push({ status: { in: f.status } });
    if (f.dueFrom || f.dueTo) and.push({ dueAt: { ...(f.dueFrom ? { gte: new Date(f.dueFrom) } : {}), ...(f.dueTo ? { lt: endOf(f.dueTo) } : {}) } });
    if (f.q) { const c = { contains: f.q, mode: "insensitive" as const }; and.push({ OR: [{ ref: c }, { title: c }, { client: { name: c } }, { rfq: { ref: c } }] }); }
    const m = metric ? METRICS[metric] : undefined;
    const range = await this.range(u, f);
    if (m?.on === "bid") and.push(m.where({ range, now: new Date() }));
    return bidWhere(this.prisma, u, { archivedAt: null, AND: and });
  }

  /** Admins see the follow-ups of the people they look after; Members their own and those on their RFQs. */
  async followUps(u: AuthUser, f: Filters, metric?: string): Promise<Prisma.FollowUpTaskWhereInput> {
    const tenantId = u.tenantId as string;
    const and: Prisma.FollowUpTaskWhereInput[] = [];
    const scope = await workspaceScope(this.prisma, u);
    if (u.level === "admin" && scope) {
      const team = await this.people(u, { workspaceId: { in: scope } });
      and.push({ OR: [{ assigneeId: { in: [...team, u.id] } }, { rfq: await rfqWhere(this.prisma, u) }] });
    } else if (u.level === "member") and.push({ OR: [{ assigneeId: u.id }, { rfq: { assigneeId: u.id } }] });
    if (f.executiveId?.length) and.push({ assigneeId: { in: f.executiveId } });
    if (f.department?.length) and.push({ assigneeId: { in: await this.people(u, { department: { in: f.department } }) } });
    if (f.mine === "true") and.push({ assigneeId: u.id });
    const rel = await this.rfqConditions(u, { ...f, executiveId: undefined, department: undefined, mine: undefined, q: undefined });
    if (rel.length) and.push({ rfq: { AND: rel } });
    if (f.q) { const c = { contains: f.q, mode: "insensitive" as const }; and.push({ OR: [{ nextAction: c }, { contactName: c }, { rfq: { OR: [{ ref: c }, { title: c }] } }] }); }
    if (f.status?.length) and.push(f.status.includes("OVERDUE") ? { status: { in: ["PENDING", "RESCHEDULED"] }, dueAt: { lt: new Date() } } : { status: { in: f.status } });
    const m = metric ? METRICS[metric] : undefined;
    if (m?.on === "followup") and.push(m.where({ range: await this.range(u, f), now: new Date() }));
    return { tenantId, AND: and };
  }

  async count(u: AuthUser, f: Filters, metric: string): Promise<number> {
    const m = METRICS[metric];
    if (m.on === "rfq") return this.prisma.rfq.count({ where: await this.rfqs(u, f, metric) });
    if (m.on === "bid") return this.prisma.bid.count({ where: await this.bids(u, f, metric) });
    return this.prisma.followUpTask.count({ where: await this.followUps(u, f, metric) });
  }
}
