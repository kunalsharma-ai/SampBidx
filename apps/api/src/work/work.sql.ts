import { Prisma } from "@prisma/client";
import { BID_STATUSES, OPEN_STAGES, PRE_SUBMISSION_STAGES, stageFromBids, TERMINAL_STAGES } from "@sampbidx/core";
import { stamp } from "./record";

const { sql, join, raw } = Prisma;
type Sql = Prisma.Sql;
export interface Range { from: Date; to: Date }
const list = (v: readonly string[]) => join(v.map((x) => sql`${x}`));
const at = (d: Date) => sql`CAST(${stamp(d)} AS timestamp)`;
const during = (col: string, r: Range) => sql`${raw(col)} >= ${at(r.from)} AND ${raw(col)} < ${at(r.to)}`;
/** Lists read from a file or another system are not the work of the person who pressed Import. */
const FROM_LIST = ["UPLOAD", "SAMPFORCE"];
const CLOSED = list(TERMINAL_STAGES);
const SENT = list(["SENT", "DELIVERED"]);

/** Bids without a request (from the first versions) follow the same steps, read from the status of the bid. */
const STAGES = join(BID_STATUSES.map((s) => sql`(${s}, ${stageFromBids("REGISTERED", [s]) ?? "REGISTERED"})`));
/** The deadline of a bid: its turnaround time, otherwise the client's date, otherwise the internal date. */
const DEADLINE = raw(`COALESCE("tatDeadline", "dueAt", "internalDeadline")`);

/** One row for each bid, however many quotations or revisions it has. */
const items = (tenantId: string) => sql`
  items AS (
    SELECT r.id AS item, r."assigneeId" AS uid, r.stage, r."createdAt", r."submittedAt", r."closedAt", r."dueAt", r."internalDeadline", r."tatDeadline", r."tatResult"
    FROM "Rfq" r WHERE r."tenantId" = ${tenantId} AND r."archivedAt" IS NULL
    UNION ALL
    SELECT b.id, b."ownerId", m.stage, b."createdAt", b."submittedAt", b."decidedAt", b."dueAt", NULL, NULL, NULL
    FROM "Bid" b JOIN (VALUES ${STAGES}) AS m(status, stage) ON m.status = b.status WHERE b."tenantId" = ${tenantId} AND b."rfqId" IS NULL AND b."archivedAt" IS NULL
  )`;
/** The bid as one record: its request when it has one. */
const bids = (tenantId: string) => sql`bids AS (SELECT b.id, COALESCE(b."rfqId", b.id) AS item, b."rfqId", b."ownerId" FROM "Bid" b LEFT JOIN "Rfq" r ON r.id = b."rfqId" WHERE b."tenantId" = ${tenantId} AND b."archivedAt" IS NULL AND r."archivedAt" IS NULL)`;

/**
 * Everything people finished in a period: who, what kind, which record, when. This is the only place where work is counted;
 * totals, trends, comparisons, targets, alerts and reports all read it, so they cannot disagree.
 */
export function workEvents(tenantId: string, r: Range): Sql {
  const rfq = (kind: string, when: string, cond: Sql) => sql`SELECT uid, ${kind} AS kind, item, ${raw(when)} AS at FROM items WHERE uid IS NOT NULL AND ${during(when, r)} AND ${cond}`;
  return sql`WITH ${items(tenantId)}, ${bids(tenantId)}, ev AS (
    SELECT a."userId" AS uid, 'rfq_assigned' AS kind, a."rfqId" AS item, a."assignedAt" AS at FROM "RfqAssignment" a JOIN "Rfq" r ON r.id = a."rfqId" AND r."archivedAt" IS NULL WHERE a."tenantId" = ${tenantId} AND a.role = 'OWNER' AND ${during(`a."assignedAt"`, r)}
    UNION ALL ${rfq("rfq_processed", `COALESCE("submittedAt", "closedAt")`, sql`("submittedAt" IS NOT NULL OR stage IN (${CLOSED}))`)}
    UNION ALL ${rfq("closed_unquoted", `"closedAt"`, sql`"submittedAt" IS NULL AND stage IN (${CLOSED})`)}
    UNION ALL ${rfq("bid_completed", `"closedAt"`, sql`stage IN (${CLOSED})`)}
    UNION ALL ${rfq("bid_won", `"closedAt"`, sql`stage = 'WON'`)}
    UNION ALL ${rfq("bid_lost", `"closedAt"`, sql`stage = 'LOST'`)}
    UNION ALL ${rfq("bid_rejected", `"closedAt"`, sql`stage = 'NO_BID'`)}
    UNION ALL
    SELECT r."createdById", 'bid_created', r.id, r."createdAt" FROM "Rfq" r WHERE r."tenantId" = ${tenantId} AND r."archivedAt" IS NULL AND r."createdById" IS NOT NULL AND r.source NOT IN (${list(FROM_LIST)}) AND ${during(`r."createdAt"`, r)}
    UNION ALL
    SELECT h."byId", 'bid_created', b.item, h.at FROM "BidStatusHistory" h JOIN bids b ON b.id = h."bidId" LEFT JOIN "Rfq" q ON q.id = b."rfqId"
      WHERE h."from" IS NULL AND ${during(`h.at`, r)} AND (q.id IS NULL OR q."createdById" IS DISTINCT FROM h."byId" OR q.source IN (${list(FROM_LIST)}))
    UNION ALL
    SELECT COALESCE(s."submittedById", i.uid), k.kind, i.item, i."submittedAt" FROM items i
      LEFT JOIN LATERAL (SELECT x."submittedById" FROM "Bid" b JOIN "BidSubmission" x ON x."bidId" = b.id WHERE (b."rfqId" = i.item OR b.id = i.item) ORDER BY x."submittedAt", x."createdAt" LIMIT 1) s ON true
      CROSS JOIN (VALUES ('bid_submitted'), ('late')) AS k(kind)
      WHERE ${during(`i."submittedAt"`, r)} AND (k.kind = 'bid_submitted' OR i."submittedAt" > COALESCE(i."tatDeadline", i."dueAt", i."internalDeadline"))
    UNION ALL
    SELECT c."userId", CASE WHEN c.round = 0 THEN 'cost_prepared' ELSE 'cost_revised' END, b.item, c.at FROM "CostingWork" c JOIN bids b ON b.id = c."bidId" WHERE c."tenantId" = ${tenantId} AND ${during(`c.at`, r)}
    UNION ALL
    SELECT a."requestedById", 'cost_completed', b.item, a."createdAt" FROM "Approval" a JOIN bids b ON b.id = a."bidId" WHERE a."tenantId" = ${tenantId} AND ${during(`a."createdAt"`, r)} AND NOT EXISTS (SELECT 1 FROM "Approval" e WHERE e."bidId" = a."bidId" AND e."createdAt" < a."createdAt")
    UNION ALL
    SELECT a."requestedById", CASE WHEN a.status = 'APPROVED' THEN 'cost_approved' ELSE 'cost_rejected' END, b.item, a."decidedAt" FROM "Approval" a JOIN bids b ON b.id = a."bidId" WHERE a."tenantId" = ${tenantId} AND a.status IN ('APPROVED', 'REJECTED', 'RETURNED') AND ${during(`a."decidedAt"`, r)}
    UNION ALL
    SELECT a."decidedById", 'reviews', a.id, a."decidedAt" FROM "Approval" a JOIN bids b ON b.id = a."bidId" WHERE a."tenantId" = ${tenantId} AND a."decidedById" IS NOT NULL AND a.status IN ('APPROVED', 'REJECTED', 'RETURNED') AND ${during(`a."decidedAt"`, r)}
    UNION ALL
    SELECT m."sentById", CASE WHEN m.status NOT IN (${SENT}) THEN 'fu_failed' WHEN m.automatic THEN 'fu_auto' WHEN m.kind = 'VENDOR_REMINDER' OR t.target IN ('VENDOR_INVITE', 'PURCHASE_ORDER') THEN 'fu_vendor' ELSE 'fu_client' END, m.id, COALESCE(m."sentAt", m."createdAt")
      FROM "EmailLog" m LEFT JOIN LATERAL (SELECT q.target FROM "FollowUpEvent" e JOIN "FollowUpSequence" q ON q.id = e."sequenceId" WHERE e."emailLogId" = m.id LIMIT 1) t ON true
      WHERE m."tenantId" = ${tenantId} AND m."sentById" IS NOT NULL AND m.kind IN ('FOLLOW_UP', 'VENDOR_REMINDER') AND ((m.status IN (${SENT}) AND ${during(`m."sentAt"`, r)}) OR (m.status IN ('FAILED', 'BOUNCED') AND ${during(`m."createdAt"`, r)}))
    UNION ALL
    SELECT v."byId", 'fu_vendor', v.id, v.at FROM "VendorActivity" v WHERE v."tenantId" = ${tenantId} AND v.kind = 'FOLLOW_UP' AND v."byId" IS NOT NULL AND ${during(`v.at`, r)}
    UNION ALL
    SELECT f."assigneeId", 'fu_manual', f.id, f."completedAt" FROM "FollowUpTask" f WHERE f."tenantId" = ${tenantId} AND f.status = 'COMPLETED' AND ${during(`f."completedAt"`, r)}
      AND NOT EXISTS (SELECT 1 FROM "EmailLog" m LEFT JOIN "Bid" b ON b.id = m."bidId" WHERE m."tenantId" = ${tenantId} AND m."sentById" = f."assigneeId" AND m.kind = 'FOLLOW_UP' AND NOT m.automatic AND m.status IN (${SENT}) AND (m."bidId" = f."bidId" OR b."rfqId" = f."rfqId") AND m."sentAt" BETWEEN f."completedAt" - interval '12 hours' AND f."completedAt" + interval '1 hour')
    UNION ALL
    SELECT b."ownerId", 'fu_replies', x.id, x."createdAt" FROM "BidRemark" x JOIN bids b ON b.id = x."bidId" WHERE x."tenantId" = ${tenantId} AND x.kind = 'CLIENT_FEEDBACK' AND ${during(`x."createdAt"`, r)}
    UNION ALL
    SELECT COALESCE(v."assignedToId", q."createdById"), 'fu_replies', v.id, v."respondedAt" FROM "VendorInvite" v JOIN "VendorRfq" q ON q.id = v."vendorRfqId" JOIN bids b ON b.id = q."bidId" WHERE v."tenantId" = ${tenantId} AND ${during(`v."respondedAt"`, r)}
  )`;
}

const LATER = sql`stage IN ('AWAITING_APPROVAL', 'APPROVED')`;
/** What each figure about the present means. The figure and the list behind it use the same condition. */
const nowBids = (now: Date): Record<string, Sql> => ({
  bid_progress: sql`stage IN ('REQUIREMENT_ANALYSIS', 'VENDOR_COORDINATION', 'AWAITING_VENDOR', 'COSTING', 'QUOTATION_PREP')`, bid_pending: sql`todo`, bid_hold: sql`stage = 'ON_HOLD'`, bid_client: sql`stage IN ('SUBMITTED', 'AWAITING_CLIENT', 'NEGOTIATION')`,
  bid_overdue: sql`todo AND ("dueAt" < ${at(now)} OR "internalDeadline" < ${at(now)} OR ("tatResult" IS NULL AND "tatDeadline" < ${at(now)}))`,
  cost_pending: sql`todo AND NOT ${LATER} AND NOT priced`, cost_progress: sql`todo AND NOT ${LATER} AND priced`, cost_waiting: sql`stage = 'AWAITING_APPROVAL'`,
});
const nowTasks = (now: Date, tomorrow: Range): Record<string, Sql> => ({ fu_pending: sql`true`, fu_overdue: sql`"dueAt" < ${at(now)}`, fu_tomorrow: during(`"dueAt"`, tomorrow) });
const open = (tenantId: string) => sql`${items(tenantId)}, ${bids(tenantId)},
  costed AS (SELECT b.item FROM "CostingWork" c JOIN bids b ON b.id = c."bidId" WHERE c."tenantId" = ${tenantId}),
  open AS (SELECT i.*, stage IN (${list(PRE_SUBMISSION_STAGES)}) AND stage <> 'ON_HOLD' AS todo, i.item IN (SELECT item FROM costed) AS priced FROM items i WHERE uid IS NOT NULL AND stage IN (${list(OPEN_STAGES)})),
  tasks AS (SELECT id, "assigneeId" AS uid, COALESCE("rfqId", "bidId") AS item, "dueAt" FROM "FollowUpTask" WHERE "tenantId" = ${tenantId} AND status IN ('PENDING', 'RESCHEDULED')),
  planned AS (SELECT id, "createdById" AS uid, "bidId" AS item, "nextAt" AS "dueAt" FROM "FollowUpSequence" WHERE "tenantId" = ${tenantId} AND status = 'ACTIVE')`;

/** The state at this moment, for each person responsible. */
export function workNow(tenantId: string, now: Date, tomorrow: Range): Sql {
  const b = nowBids(now), t = nowTasks(now, tomorrow); const count = (m: Record<string, Sql>) => join(Object.entries(m).map(([k, c]) => sql`count(*) FILTER (WHERE ${c}) AS ${raw(k)}`)); const show = (m: Record<string, Sql>) => join(Object.keys(m).filter((k) => k !== "fu_tomorrow").map((k) => raw(`COALESCE(${k}, 0)::int AS ${k}`)));
  return sql`WITH ${open(tenantId)}, a AS (SELECT uid, ${count(b)} FROM open GROUP BY uid), f AS (SELECT uid, ${count(t)} FROM tasks GROUP BY uid), p AS (SELECT uid, count(*) AS n FROM planned WHERE ${during(`"dueAt"`, tomorrow)} GROUP BY uid)
  SELECT uid, ${show(b)}, ${show(t)}, (COALESCE(fu_tomorrow, 0) + COALESCE(n, 0))::int AS fu_tomorrow FROM a FULL JOIN f USING (uid) FULL JOIN p USING (uid)`;
}
/** The records behind a figure about the present, the most urgent first. */
export function workNowList(tenantId: string, now: Date, tomorrow: Range, key: string, ids: string[], limit: number): Sql {
  const b = nowBids(now)[key], t = nowTasks(now, tomorrow)[key]; const mine = sql`uid = ANY (${ids}::text[])`;
  if (b) return sql`WITH ${open(tenantId)} SELECT uid, ${key} AS kind, item, item AS bid, ${DEADLINE} AS at FROM open WHERE ${mine} AND ${b} ORDER BY at NULLS LAST LIMIT ${limit}`;
  return sql`WITH ${open(tenantId)} SELECT uid, ${key} AS kind, id AS item, item AS bid, "dueAt" AS at FROM (SELECT * FROM tasks WHERE ${t} ${key === "fu_tomorrow" ? sql`UNION ALL SELECT * FROM planned WHERE ${t}` : Prisma.empty}) q WHERE ${mine} ORDER BY at LIMIT ${limit}`;
}
/** The records behind a figure about a period, the newest first. Follow-ups and approvals name the bid they belong to. */
export const workEventList = (tenantId: string, r: Range, kinds: string[], ids: string[], limit: number): Sql => sql`${workEvents(tenantId, r)}
  SELECT e.uid, e.kind, e.item, COALESCE((SELECT COALESCE(b."rfqId", b.id) FROM "EmailLog" m JOIN "Bid" b ON b.id = m."bidId" WHERE m.id = e.item), (SELECT COALESCE(f."rfqId", f."bidId") FROM "FollowUpTask" f WHERE f.id = e.item), (SELECT COALESCE(b."rfqId", b.id) FROM "Approval" a JOIN "Bid" b ON b.id = a."bidId" WHERE a.id = e.item),
    (SELECT COALESCE(b."rfqId", b.id) FROM "BidRemark" x JOIN "Bid" b ON b.id = x."bidId" WHERE x.id = e.item), (SELECT COALESCE(b."rfqId", b.id) FROM "VendorInvite" v JOIN "VendorRfq" q ON q.id = v."vendorRfqId" JOIN "Bid" b ON b.id = q."bidId" WHERE v.id = e.item), (SELECT v."bidId" FROM "VendorActivity" v WHERE v.id = e.item), e.item) AS bid, e.at
  FROM (SELECT uid, kind, item, max(at) AS at FROM ev WHERE uid = ANY (${ids}::text[]) AND kind = ANY (${kinds}::text[]) GROUP BY uid, kind, item ORDER BY max(at) DESC LIMIT ${limit}) e ORDER BY e.at DESC`;

/** Bids and planned follow-ups whose deadline lies in the period, and whether they are done and done in time. */
export const workDue = (tenantId: string, r: Range): Sql => sql`
  WITH ${items(tenantId)}, d AS (
    SELECT uid, ${DEADLINE} AS due, COALESCE("submittedAt", "closedAt") AS done FROM items WHERE uid IS NOT NULL AND stage <> 'CANCELLED' AND ${during(`COALESCE("tatDeadline", "dueAt", "internalDeadline")`, r)}
    UNION ALL
    SELECT "assigneeId", "dueAt", CASE WHEN status = 'COMPLETED' THEN "completedAt" END FROM "FollowUpTask" WHERE "tenantId" = ${tenantId} AND status <> 'CANCELLED' AND ${during(`"dueAt"`, r)}
  )
  SELECT uid, count(*)::int AS due, count(done)::int AS done, count(*) FILTER (WHERE done <= due)::int AS "onTime" FROM d GROUP BY uid`;

/** Working time from assignment to the first quotation, and how many countries the bids covered: context for a fair comparison. */
export const workContext = (tenantId: string, r: Range): Sql => sql`
  SELECT r."assigneeId" AS uid, count(*)::int AS n, avg(extract(epoch FROM r."submittedAt" - COALESCE(r."assignedAt", r."createdAt")) / 60)::float AS minutes, avg(GREATEST(cardinality(r.countries), 1))::float AS countries
  FROM "Rfq" r WHERE r."tenantId" = ${tenantId} AND r."archivedAt" IS NULL AND r."assigneeId" IS NOT NULL AND ${during(`r."submittedAt"`, r)} AND r."submittedAt" >= COALESCE(r."assignedAt", r."createdAt") GROUP BY r."assigneeId"`;
