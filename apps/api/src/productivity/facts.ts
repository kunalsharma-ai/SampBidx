import { Prisma } from "@prisma/client";
import {
  addTat, calendarWorks, complexityOf, OPEN_STAGES, tatMinutes, TERMINAL_STAGES, WORK_ACTION_KEYS, WORK_ACTIONS, workTime,
  type BidSize, type DecisionFact, type DelayCause, type Duty, type PartFact, type PerfTask, type PersonFacts, type ProductivityPolicy, type QuoteFact, type ResultFact, type TatBasis, type TatCalendar, type Wait, type WorkCategory,
} from "@sampbidx/core";
import type { PrismaService } from "../common/prisma.service";
import { stamp } from "../work/record";

const { sql } = Prisma;
/** Receiving a bid is not the start of the work on it. */
const NOT_A_START = ["rfq.created", "rfq.opened", "rfq.assigned", "rfq.reassigned", "bid.duty_given", "bid.duty_ended", "rfq.claimed", "rfq.team_changed", "bid.assigned", "rfq.reminder_sent"];
/** Steps that count as working on a bid. */
export const STEP_ACTIONS = WORK_ACTION_KEYS.filter((k) => WORK_ACTIONS[k].c !== "session" && !NOT_A_START.includes(k));
/** Deciding about a quotation is the manager's part. It never makes a bid a team effort. */
const DECIDING: WorkCategory[] = ["approval"];

export interface Assignment { id: string; userId: string; byId: string | null; at: Date; endedAt: Date | null; endReason: string | null; deadline: Date | null; priority: string | null; instructions: string | null; openedAt: Date | null; role: string }
export interface DutyRow { id: string; duty: Duty; userId: string; assignedById: string; assignedAt: Date; dueAt: Date | null; note: string | null; completedAt: Date | null; completedById: string | null; endedAt: Date | null; endReason: string | null }
export interface ReasonRow { id: string; userId: string; taskId: string | null; dealId: string | null; cause: DelayCause; comment: string; fromAt: Date; toAt: Date | null; status: string; createdAt: Date; createdById: string; decidedById: string | null; decidedAt: Date | null; decisionNote: string | null }
export interface Steps { uid: string; category: WorkCategory; n: number; first: Date; last: Date }
export interface Moments { quoteStart: Date | null; quoteStartBy: string | null; quoteReady: Date | null; quoteReadyBy: string | null; approved: Date | null; approvedBy: string | null; sent: Date | null; sentBy: string | null; sentHow: string | null; closed: Date | null; closedBy: string | null }
/** One bid with everything recorded about who did what on it. */
export interface Deal {
  id: string; bidIds: string[]; ref: string; title: string; clientId: string | null; client: string | null; stage: string; teamId: string | null; relationshipOwnerId: string | null; ownerId: string | null; createdById: string | null; createdAt: Date; receivedAt: Date;
  dueAt: Date | null; internalDeadline: Date | null; tatDeadline: Date | null; tatMinutes: number | null; tatBasis: TatBasis; priority: string; size: BidSize; points: number;
  assignments: Assignment[]; duties: DutyRow[]; reasons: ReasonRow[]; steps: Steps[]; waits: Wait[]; moments: Moments; approvals: { byId: string; at: Date; status: string; decidedById: string | null; decidedAt: Date | null }[]; reviewers: { userId: string; at: Date }[]; /** Closed, but no sending is recorded */ unproven: boolean;
}
export interface FollowUp { id: string; uid: string; dealId: string | null; what: string; status: string; dueAt: Date; createdAt: Date; startedAt: Date | null; completedAt: Date | null; updatedAt: Date }
export interface Leave { userId: string; from: Date; to: Date }
export interface Facts extends PersonFacts { deals: Map<string, Deal>; followUps: Map<string, FollowUp>; byUser: Map<string, PerfTask[]>; leave: Leave[] }

interface Load { tenantId: string; /** Bids that were open or changed since this moment */ since: Date; policy: ProductivityPolicy; cal: TatCalendar; now: Date; /** Only this bid, whatever its dates */ only?: { id: string; bidIds: string[] } }
const group = <T, K>(l: T[], k: (x: T) => K) => { const m = new Map<K, T[]>(); for (const x of l) { const g = m.get(k(x)); if (g) g.push(x); else m.set(k(x), [x]); } return m; };
const least = (l: (Date | null | undefined)[]) => l.reduce<Date | null>((a, d) => (d && (!a || d < a) ? d : a), null);
const methodsOf = (r: { spec: unknown; projectCategory: string | null }) => { const m = (r.spec as { methodology?: unknown } | null)?.methodology; const l = typeof m === "string" ? m.split(/\s*,\s*/) : Array.isArray(m) ? m.map(String) : []; return new Set([...l, ...(r.projectCategory ? [r.projectCategory] : [])].filter(Boolean).map((x) => x.toLowerCase())).size || 1; };

/** The bids of an organisation with all their steps, read once and used for every figure, list and report. */
export async function loadDeals(prisma: PrismaService, o: Load): Promise<{ deals: Map<string, Deal>; bidDeal: Map<string, string> }> {
  const { tenantId } = o;
  const rows = await prisma.rfq.findMany({
    where: { tenantId, ...(o.only ? { id: o.only.id } : { archivedAt: null, OR: [{ stage: { in: OPEN_STAGES } }, { closedAt: { gte: o.since } }, { submittedAt: { gte: o.since } }, { assignedAt: { gte: o.since } }, { createdAt: { gte: o.since } }] }) },
    select: { id: true, ref: true, title: true, clientId: true, clientCompany: true, client: { select: { name: true } }, stage: true, workspaceId: true, relationshipOwnerId: true, assigneeId: true, createdById: true, createdAt: true, receivedAt: true, dueAt: true, internalDeadline: true, tatDeadline: true, tatMinutes: true, tatBasis: true, priority: true, countries: true, spec: true, projectCategory: true, closedAt: true },
  });
  // Bids of the first versions have no request. They are their own record.
  const old = await prisma.bid.findMany({ where: { tenantId, rfqId: null, ...(o.only ? { id: o.only.id } : { archivedAt: null, OR: [{ decidedAt: null }, { decidedAt: { gte: o.since } }, { createdAt: { gte: o.since } }] }) }, include: { client: { select: { name: true } }, countries: { select: { id: true } }, history: { orderBy: { at: "asc" } } } });
  const ids = rows.map((r) => r.id), bids = await prisma.$queryRaw<{ id: string; rfqId: string | null; ref: string; revision: number }[]>`SELECT id, "rfqId", ref, revision FROM "Bid" WHERE "tenantId" = ${tenantId} AND ("rfqId" = ANY (${ids}::text[]) OR id = ANY (${old.map((b) => b.id)}::text[])) AND (${!!o.only} OR "archivedAt" IS NULL)`;
  const bidDeal = new Map(bids.map((b) => [b.id, b.rfqId ?? b.id])), bidIds = bids.map((b) => b.id), dealIds = [...ids, ...old.map((b) => b.id)], all = [...dealIds, ...bidIds]; if (!dealIds.length) return { deals: new Map(), bidDeal };
  const [assignments, stages, approvals, costings, submissions, mails, notes, reviews, duties, reasons, steps, vendors] = await Promise.all([
    prisma.$queryRaw<(Omit<Assignment, "byId" | "at"> & { rfqId: string; assignedById: string | null; assignedAt: Date })[]>`SELECT id, "rfqId", "userId", "assignedById", "assignedAt", "endedAt", "endReason", deadline, priority, instructions, "openedAt", role FROM "RfqAssignment" WHERE "rfqId" = ANY (${ids}::text[]) ORDER BY "assignedAt", id`,
    prisma.$queryRaw<{ rfqId: string; to: string; byId: string | null; at: Date }[]>`SELECT "rfqId", "to", "byId", at FROM "RfqStageHistory" WHERE "rfqId" = ANY (${ids}::text[]) ORDER BY at, id`,
    prisma.$queryRaw<{ bidId: string; status: string; requestedById: string; decidedById: string | null; createdAt: Date; decidedAt: Date | null }[]>`SELECT "bidId", status, "requestedById", "decidedById", "createdAt", "decidedAt" FROM "Approval" WHERE "bidId" = ANY (${bidIds}::text[]) ORDER BY "createdAt"`,
    prisma.$queryRaw<{ bidId: string; userId: string; at: Date }[]>`SELECT "bidId", "userId", at FROM "CostingWork" WHERE "bidId" = ANY (${bidIds}::text[]) AND round = 0 ORDER BY at`,
    // A status set by hand leaves a submission without a recipient, reference or file. That alone does not show that the client got anything.
    prisma.$queryRaw<{ bidId: string; submittedById: string; submittedAt: Date; method: string }[]>`SELECT "bidId", "submittedById", "submittedAt", method FROM "BidSubmission" WHERE "bidId" = ANY (${bidIds}::text[]) AND NOT (method = 'OTHER' AND recipient IS NULL AND "confirmationRef" IS NULL AND cardinality("attachmentIds") = 0) ORDER BY "submittedAt"`,
    prisma.$queryRaw<{ bidId: string; sentById: string | null; sentAt: Date }[]>`SELECT "bidId", "sentById", "sentAt" FROM "EmailLog" WHERE "tenantId" = ${tenantId} AND "bidId" = ANY (${bidIds}::text[]) AND kind = 'QUOTATION' AND status IN ('SENT', 'DELIVERED') AND "sentAt" IS NOT NULL ORDER BY "sentAt"`,
    prisma.$queryRaw<{ rfqId: string; byId: string; createdAt: Date; resolvedAt: Date | null }[]>`SELECT "rfqId", "byId", "createdAt", "resolvedAt" FROM "RfqNote" WHERE "rfqId" = ANY (${ids}::text[]) AND kind = 'CLARIFICATION'`,
    prisma.$queryRaw<{ item: string; decidedById: string; decidedAt: Date }[]>`SELECT COALESCE("rfqId", "bidId") AS item, "decidedById", "decidedAt" FROM "ReviewRequest" WHERE "tenantId" = ${tenantId} AND "decidedById" IS NOT NULL AND "decidedAt" IS NOT NULL AND COALESCE("rfqId", "bidId") = ANY (${all}::text[])`,
    prisma.bidDuty.findMany({ where: { tenantId, ...(o.only ? { dealId: o.only.id } : {}) }, orderBy: { assignedAt: "asc" } }),
    prisma.delayReason.findMany({ where: { tenantId, dealId: o.only?.id ?? { not: null } }, orderBy: { createdAt: "asc" } }),
    prisma.$queryRaw<{ item: string; uid: string; action: string; n: number; first: Date; last: Date }[]>`SELECT item, uid, action, count(*)::int AS n, min(at) AS first, max(at) AS last FROM (SELECT COALESCE(l."rfqId", l."entityId") AS item, l."actorId" AS uid, l.action, l.at FROM "AuditLog" l WHERE l."tenantId" = ${tenantId} AND l."actorId" IS NOT NULL AND l.action = ANY (${STEP_ACTIONS}::text[]) AND l.at >= CAST(${stamp(least([...rows.map((r) => r.createdAt), ...old.map((b) => b.createdAt)])!)} AS timestamp)) x WHERE item = ANY (${all}::text[]) GROUP BY 1, 2, 3`,
    prisma.$queryRaw<{ bidId: string; n: number }[]>`SELECT q."bidId", count(DISTINCT v."vendorId")::int AS n FROM "VendorInvite" v JOIN "VendorRfq" q ON q.id = v."vendorRfqId" WHERE q."bidId" = ANY (${bidIds}::text[]) GROUP BY 1`,
  ]);
  const ofDeal = (id: string) => bidDeal.get(id) ?? id; const bidsOf = group(bids, (b) => b.rfqId ?? b.id), asg = group(assignments, (a) => a.rfqId), st = group(stages, (s) => s.rfqId), ap = group(approvals, (a) => ofDeal(a.bidId)), co = group(costings, (c) => ofDeal(c.bidId)), su = group(submissions, (s) => ofDeal(s.bidId)), ma = group(mails, (m) => ofDeal(m.bidId)), no = group(notes, (n) => n.rfqId), re = group(reviews, (r) => ofDeal(r.item)), du = group(duties, (d) => d.dealId), rs = group(reasons, (r) => r.dealId as string), sp = group(steps, (s) => ofDeal(s.item)), ve = group(vendors, (v) => ofDeal(v.bidId));

  const build = (b: Omit<Deal, "bidIds" | "size" | "points" | "duties" | "reasons" | "steps" | "waits" | "moments" | "approvals" | "reviewers" | "unproven"> & { countries: number; methods: number }, history: { to: string; byId: string | null; at: Date }[]): Deal => {
    const mine = bidsOf.get(b.id) ?? [], app = ap.get(b.id) ?? [], cost = co.get(b.id)?.[0], sub = su.get(b.id)?.[0], mail = ma.get(b.id)?.[0]; const byMail = !!mail && (!sub || mail.sentAt <= sub.submittedAt), good = app.find((a) => a.status === "APPROVED" && a.decidedAt), end = [...history].reverse().find((h) => (TERMINAL_STAGES as string[]).includes(h.to)); const closed = (TERMINAL_STAGES as string[]).includes(b.stage) ? end ?? null : null;
    const waits: Wait[] = [];
    history.forEach((h, i) => { const cause: DelayCause | null = h.to === "ON_HOLD" ? "ON_HOLD" : h.to === "AWAITING_VENDOR" ? "VENDOR" : null; if (cause) waits.push({ from: h.at, to: history[i + 1]?.at ?? null, cause }); });
    for (const a of app) if (a.decidedAt || a.status === "PENDING") waits.push({ from: a.createdAt, to: a.decidedAt, cause: "APPROVAL" });
    for (const n of no.get(b.id) ?? []) waits.push({ from: n.createdAt, to: n.resolvedAt, cause: "CLIENT_INFO" });
    const size: BidSize = { countries: b.countries, methods: b.methods, vendors: ve.get(b.id)?.reduce((n, v) => n + v.n, 0) ?? 0, rounds: Math.max(0, ...mine.map((x) => x.revision - 1)) }; const cats = new Map<string, Steps>();
    for (const s of sp.get(b.id) ?? []) { const category = WORK_ACTIONS[s.action].c, k = `${s.uid}:${category}`, had = cats.get(k); if (!had) cats.set(k, { uid: s.uid, category, n: s.n, first: s.first, last: s.last }); else { had.n += s.n; if (s.first < had.first) had.first = s.first; if (s.last > had.last) had.last = s.last; } }
    const moments: Moments = { quoteStart: cost?.at ?? null, quoteStartBy: cost?.userId ?? null, quoteReady: app[0]?.createdAt ?? null, quoteReadyBy: app[0]?.requestedById ?? null, approved: good?.decidedAt ?? null, approvedBy: good?.decidedById ?? null, sent: byMail ? mail.sentAt : sub?.submittedAt ?? null, sentBy: byMail ? mail.sentById ?? sub?.submittedById ?? null : sub?.submittedById ?? null, sentHow: byMail ? "EMAIL" : sub?.method ?? null, closed: closed?.at ?? null, closedBy: closed?.byId ?? null };
    return {
      ...b, ref: mine[0]?.ref ?? b.ref, bidIds: mine.map((x) => x.id), size, points: complexityOf(size, o.policy.complexity), duties: (du.get(b.id) ?? []) as DutyRow[], reasons: (rs.get(b.id) ?? []) as ReasonRow[], steps: [...cats.values()], waits, moments,
      approvals: app.map((a) => ({ byId: a.requestedById, at: a.createdAt, status: a.status, decidedById: a.decidedById, decidedAt: a.decidedAt })), reviewers: [...(re.get(b.id) ?? []).map((r) => ({ userId: r.decidedById, at: r.decidedAt })), ...app.filter((a) => a.decidedById && a.decidedAt && a.status !== "APPROVED").map((a) => ({ userId: a.decidedById!, at: a.decidedAt! }))], unproven: !!closed && ["WON", "LOST"].includes(b.stage) && !mail && !sub,
    };
  };
  const deals = new Map<string, Deal>();
  for (const r of rows) deals.set(r.id, build({ id: r.id, ref: r.ref, title: r.title, clientId: r.clientId, client: r.client?.name ?? r.clientCompany, stage: r.stage, teamId: r.workspaceId, relationshipOwnerId: r.relationshipOwnerId, ownerId: r.assigneeId, createdById: r.createdById, createdAt: r.createdAt, receivedAt: r.receivedAt, dueAt: r.dueAt, internalDeadline: r.internalDeadline, tatDeadline: r.tatDeadline, tatMinutes: r.tatMinutes, tatBasis: (r.tatBasis ?? "elapsed") as TatBasis, priority: r.priority, countries: r.countries.length || 1, methods: methodsOf(r), assignments: (asg.get(r.id) ?? []).map(({ rfqId: _, assignedById, assignedAt, ...a }) => ({ ...a, byId: assignedById, at: assignedAt })) }, st.get(r.id) ?? []));
  const END: Record<string, string> = { won: "WON", partially_won: "WON", converted_to_project: "WON", lost: "LOST", cancelled: "CANCELLED", no_bid: "NO_BID", on_hold: "ON_HOLD" };
  for (const b of old) deals.set(b.id, build({ id: b.id, ref: b.ref, title: b.title, clientId: b.clientId, client: b.client.name, stage: END[b.status] ?? "QUOTATION_PREP", teamId: b.workspaceId, relationshipOwnerId: b.relationshipOwnerId, ownerId: b.ownerId, createdById: null, createdAt: b.createdAt, receivedAt: b.createdAt, dueAt: b.dueAt, internalDeadline: null, tatDeadline: null, tatMinutes: null, tatBasis: "working", priority: "NORMAL", countries: b.countries.length || 1, methods: 1, assignments: [{ id: b.id, userId: b.ownerId, byId: null, at: b.createdAt, endedAt: null, endReason: null, deadline: b.dueAt, priority: null, instructions: null, openedAt: null, role: "OWNER" }] }, b.history.map((h) => ({ to: END[h.to] ?? h.to, byId: h.byId, at: h.at }))));
  return { deals, bidDeal };
}

/** Who held the bid, one after the other. An assignment that was only updated stays one. */
export function holders(d: Deal): Assignment[] {
  const out: Assignment[] = [];
  for (const a of d.assignments.filter((x) => x.role === "OWNER")) { const last = out.at(-1); if (last && last.userId === a.userId && last.endedAt && +a.at - +last.endedAt < 5000) out[out.length - 1] = { ...last, endedAt: a.endedAt, endReason: a.endReason, deadline: a.deadline ?? last.deadline, priority: a.priority ?? last.priority, instructions: a.instructions ?? last.instructions, openedAt: last.openedAt ?? a.openedAt }; else out.push({ ...a }); }
  return out;
}
/** When a person has to be ready. Whoever receives a bid later gets the same time as the first person, never a deadline that is already over. */
export function dueFor(d: Deal, a: Pick<Assignment, "at" | "deadline">, cal: TatCalendar): Date | null {
  if (a.deadline && a.deadline > a.at) return a.deadline;
  if (d.tatDeadline) { const own = d.tatMinutes ? addTat(a.at, d.tatMinutes, d.tatBasis, cal) : null; return own && own > d.tatDeadline ? own : d.tatDeadline > a.at ? d.tatDeadline : own; }
  return [d.dueAt, d.internalDeadline].find((x): x is Date => !!x && x > a.at) ?? null;
}
/** A bid is finished when the client got the quotation, or when the decision not to quote was written down. */
export const finishedAt = (d: Deal) => d.moments.sent ?? (d.stage === "NO_BID" ? d.moments.closed : null);
/** The recorded step that shows that a responsibility was carried out by this person. */
export function dutyEvidence(d: Deal, duty: Duty, uid: string, since: Date): Date | null {
  const m = d.moments, own = (at: Date | null, by: string | null) => (at && by === uid && at >= since ? at : null);
  switch (duty) {
    case "QUOTE": return own(m.quoteReady, m.quoteReadyBy); case "APPROVE": return own(m.approved, m.approvedBy); case "SEND": return own(m.sent, m.sentBy); case "COMPLETE": return own(m.closed, m.closedBy);
    case "REVIEW": return least(d.reviewers.filter((r) => r.userId === uid && r.at >= since).map((r) => r.at)); default: return null;
  }
}
const firstStep = (d: Deal, uid: string, since: Date, steps: Map<string, Date[]>) => least([...(steps.get(`${d.id}:${uid}`) ?? []).filter((x) => x >= since), ...d.steps.filter((s) => s.uid === uid && s.first >= since).map((s) => s.first), ...(d.moments.quoteStartBy === uid && d.moments.quoteStart! >= since ? [d.moments.quoteStart] : [])]);
/** Deciding about the work of somebody else is not a part of that work. */
const SIGNING: Duty[] = ["REVIEW", "APPROVE"];
/** Everybody with a recorded part in the execution of a bid until it was finished. Those who only decided about the quotation are not in it. */
export const workers = (d: Deal) => new Set([...d.steps.filter((s) => !DECIDING.includes(s.category) && s.first <= (finishedAt(d) ?? s.first)).map((s) => s.uid), ...d.duties.filter((x) => x.completedAt && !SIGNING.includes(x.duty) && x.completedAt <= (finishedAt(d) ?? x.completedAt)).map((x) => x.userId), ...[d.moments.quoteStartBy, d.moments.quoteReadyBy, d.moments.sentBy].filter((x): x is string => !!x)]);

export function tasksOfDeal(d: Deal, policy: ProductivityPolicy, cal: TatCalendar, leave: Leave[], starts: Map<string, Date[]>): PerfTask[] {
  const out: PerfTask[] = []; const done = finishedAt(d), dropped = !done && ["CANCELLED", "WON", "LOST"].includes(d.stage) ? d.moments.closed : null; const chain = holders(d);
  // An approver who also holds the bid did not wait for somebody else.
  const waits = (uid: string, approver = false): Wait[] => [...d.waits.filter((w) => w.cause !== "APPROVAL" || (!approver && !d.approvals.some((a) => +a.at === +w.from && a.decidedById === uid))), ...d.reasons.filter((r) => r.status === "ACCEPTED" && r.userId === uid).map((r) => ({ from: r.fromAt, to: r.toAt, cause: r.cause })), ...leave.filter((l) => l.userId === uid).map((l) => ({ from: l.from, to: l.to, cause: "LEAVE" as const }))];
  const explained = (uid: string) => d.reasons.some((r) => r.userId === uid && r.status !== "DECLINED");
  for (const a of chain) {
    if (done && a.at >= done) continue; // Took over after the quotation was sent: that is follow-up, not processing
    const dueAt = dueFor(d, a, cal); const ended = a.endedAt && !(done && done <= a.endedAt) && !(dropped && dropped <= a.endedAt) ? a.endedAt : null;
    out.push({ id: a.id, kind: "BID", uid: a.userId, dealId: d.id, duty: null, assignedAt: a.at, dueAt, startedAt: firstStep(d, a.userId, a.at, starts), doneAt: ended ? null : done, endedAt: ended, droppedAt: ended ? null : dropped, points: d.points, allowed: d.tatMinutes && d.tatDeadline ? (d.tatBasis === "elapsed" ? Math.min(d.tatMinutes, workTime(a.at, addTat(a.at, d.tatMinutes, "elapsed", cal), cal) || d.tatMinutes) : d.tatMinutes) : null, blocks: waits(a.userId), explained: explained(a.userId) });
  }
  for (const x of d.duties) {
    const doneAt = least([x.completedAt, dutyEvidence(d, x.duty, x.userId, x.assignedAt)]), closed = d.moments.closed; const ended = x.endedAt && !(doneAt && doneAt <= x.endedAt) ? x.endedAt : null;
    // A responsibility without a date is a role on the bid, not a task. It counts as one when it has a date or was completed.
    if (!x.dueAt && !doneAt) continue;
    out.push({ id: x.id, kind: "DUTY", uid: x.userId, dealId: d.id, duty: x.duty, assignedAt: x.assignedAt, dueAt: x.dueAt, startedAt: firstStep(d, x.userId, x.assignedAt, starts), doneAt: ended ? null : doneAt, endedAt: ended, droppedAt: !doneAt && !ended && closed ? closed : null, points: 1, allowed: null, blocks: waits(x.userId, x.duty === "APPROVE"), explained: explained(x.userId) });
  }
  return out;
}

/** All facts of an organisation for the time since a moment. */
export async function loadFacts(prisma: PrismaService, o: Load): Promise<Facts> {
  const [{ deals, bidDeal }, follow, away, reasons] = await Promise.all([
    loadDeals(prisma, o),
    prisma.followUpTask.findMany({ where: o.only ? { tenantId: o.tenantId, OR: [{ rfqId: o.only.id }, { bidId: { in: o.only.bidIds } }] } : { tenantId: o.tenantId, OR: [{ status: { in: ["PENDING", "RESCHEDULED", "PAUSED"] } }, { updatedAt: { gte: o.since } }, { completedAt: { gte: o.since } }] }, select: { id: true, assigneeId: true, rfqId: true, bidId: true, nextAction: true, status: true, dueAt: true, createdAt: true, startedAt: true, completedAt: true, updatedAt: true } }),
    prisma.absence.findMany({ where: { tenantId: o.tenantId, kind: "LEAVE", cancelledAt: null, toAt: { gt: new Date(+o.since - 60 * 86400_000) } }, select: { userId: true, fromAt: true, toAt: true } }),
    prisma.delayReason.findMany({ where: { tenantId: o.tenantId, taskId: { not: null } } }),
  ]);
  const leave: Leave[] = away.map((a) => ({ userId: a.userId, from: a.fromAt, to: a.toAt })); const tasks: PerfTask[] = [], quotes: QuoteFact[] = [], decisions: DecisionFact[] = [], results: ResultFact[] = [], parts: PartFact[] = [], alone = new Set<string>(), sent = new Set<string>(); const starts = await stepsAfterHandover(prisma, o.tenantId, deals);
  for (const d of deals.values()) {
    tasks.push(...tasksOfDeal(d, o.policy, o.cal, leave, starts)); const m = d.moments, chain = holders(d), who = workers(d); if (who.size < 2) alone.add(d.id); if (m.sent) sent.add(d.id);
    if (m.quoteStart && m.quoteStartBy) { const own = chain.find((a) => a.userId === m.quoteStartBy) ?? chain.at(-1); quotes.push({ dealId: d.id, uid: m.quoteStartBy, at: m.quoteStart, readyAt: m.quoteReady, approvedAt: m.approved, sentAt: m.sent, dueAt: own ? dueFor(d, own, o.cal) : d.dueAt, droppedAt: m.sent ? null : m.closed }); }
    for (const a of d.approvals) if (a.decidedAt && ["APPROVED", "REJECTED", "RETURNED"].includes(a.status)) decisions.push({ dealId: d.id, uid: a.byId, at: a.decidedAt, accepted: a.status === "APPROVED" });
    if (m.closed && ["WON", "LOST"].includes(d.stage)) results.push({ dealId: d.id, won: d.stage === "WON", at: m.closed, people: [...who] });
    // Colleagues who were asked to help, and those who helped without being asked
    const asked = new Map<string, Date>(); for (const a of d.assignments) if (["COLLABORATOR", "BACKUP"].includes(a.role) && (a.role === "COLLABORATOR" || who.has(a.userId)) && !asked.has(a.userId)) asked.set(a.userId, a.at); for (const x of d.duties) if (!["MANAGER", "APPROVE", "REVIEW"].includes(x.duty) && !asked.has(x.userId)) asked.set(x.userId, x.assignedAt);
    for (const uid of new Set([...asked.keys(), ...who])) { const worked = least([...d.steps.filter((s) => s.uid === uid && !DECIDING.includes(s.category)).map((s) => s.first), ...d.duties.filter((x) => x.userId === uid && !SIGNING.includes(x.duty)).map((x) => x.completedAt)]) ?? (m.sentBy === uid ? m.sent : null); if (uid !== d.createdById || asked.has(uid) || worked) parts.push({ dealId: d.id, uid, from: asked.get(uid) ?? worked ?? d.createdAt, workedAt: worked }); }
  }
  const followUps = new Map<string, FollowUp>(), why = group(reasons, (r) => r.taskId as string);
  for (const f of follow) {
    const dealId = f.rfqId ?? (f.bidId ? bidDeal.get(f.bidId) ?? f.bidId : null); followUps.set(f.id, { id: f.id, uid: f.assigneeId, dealId, what: f.nextAction, status: f.status, dueAt: f.dueAt, createdAt: f.createdAt, startedAt: f.startedAt, completedAt: f.completedAt, updatedAt: f.updatedAt });
    const own = (why.get(f.id) ?? []).filter((r) => r.userId === f.assigneeId);
    tasks.push({ id: f.id, kind: "FOLLOW_UP", uid: f.assigneeId, dealId, duty: null, assignedAt: f.createdAt < f.dueAt ? f.createdAt : f.dueAt, dueAt: f.dueAt, startedAt: f.startedAt, doneAt: f.status === "COMPLETED" ? f.completedAt : null, endedAt: null, droppedAt: f.status === "CANCELLED" ? f.completedAt ?? f.updatedAt : null, points: 1, allowed: null, explained: own.some((r) => r.status !== "DECLINED"),
      blocks: [...(f.status === "PAUSED" ? [{ from: f.updatedAt, to: null, cause: "ON_HOLD" as const }] : []), ...own.filter((r) => r.status === "ACCEPTED").map((r) => ({ from: r.fromAt, to: r.toAt, cause: r.cause as DelayCause })), ...leave.filter((l) => l.userId === f.assigneeId).map((l) => ({ from: l.from, to: l.to, cause: "LEAVE" as const }))] });
  }
  return { deals, followUps, leave, tasks, quotes, decisions, results, parts, alone, sent, byUser: group(tasks, (t) => t.uid) };
}
/** The first step after a handover, for bids somebody received although they had worked on them before. */
export async function stepsAfterHandover(prisma: PrismaService, tenantId: string, deals: Map<string, Deal>): Promise<Map<string, Date[]>> {
  const need: { deal: string; uid: string; at: Date; items: string[] }[] = [];
  for (const d of deals.values()) for (const a of [...holders(d).map((x) => ({ uid: x.userId, at: x.at })), ...d.duties.map((x) => ({ uid: x.userId, at: x.assignedAt }))]) if (d.steps.some((s) => s.uid === a.uid && s.first < a.at && s.last >= a.at)) need.push({ deal: d.id, uid: a.uid, at: a.at, items: [d.id, ...d.bidIds] });
  const out = new Map<string, Date[]>(); if (!need.length) return out;
  const flat = need.flatMap((n) => n.items.map((i) => ({ ...n, item: i })));
  const rows = await prisma.$queryRaw<{ deal: string; uid: string; at: Date | null }[]>`SELECT n.deal, n.uid, min(l.at) AS at FROM unnest(${flat.map((x) => x.deal)}::text[], ${flat.map((x) => x.uid)}::text[], ${flat.map((x) => x.item)}::text[], ${flat.map((x) => stamp(x.at))}::timestamp[]) AS n(deal, uid, item, since)
    JOIN "AuditLog" l ON l."tenantId" = ${tenantId} AND l."actorId" = n.uid AND l.at >= n.since AND (l."rfqId" = n.item OR l."entityId" = n.item) AND l.action = ANY (${STEP_ACTIONS}::text[]) GROUP BY n.deal, n.uid, n.since`;
  for (const r of rows) if (r.at) { const k = `${r.deal}:${r.uid}`; out.set(k, [...(out.get(k) ?? []), r.at]); } return out;
}
