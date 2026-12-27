import { PlansService } from "../followups/plans.service";
import { Prisma } from "@prisma/client";
import { createHash } from "crypto";
import { applyTat, endTat } from "../dashboards/clock";
import { openCredit } from "../performance/credit";
import { normText, stageFromBids, statusForStage, STAGE_FOR_STATUS, TERMINAL_STAGES, type RfqStage } from "@sampbidx/core";

/**
 * One place for every status change. Bids and RFQs are changed from many screens, links and automations;
 * all of them record the change here, so history, dates and the RFQ lifecycle can never drift apart.
 */
type Tx = Prisma.TransactionClient;

const SUBMITTED = ["quotation_sent"];
const DECIDED = ["won", "partially_won", "lost", "cancelled", "no_bid"];

/** Call after updating a bid's status, in the same transaction. */
export async function recordBidStatus(tx: Tx, h: { bidId: string; from?: string | null; to: string; byId: string; note?: string | null }) {
  await tx.bidStatusHistory.create({ data: { bidId: h.bidId, from: h.from ?? null, to: h.to, byId: h.byId, note: h.note ?? null } });
  const now = new Date();
  const changed = h.from !== h.to;
  if (changed && SUBMITTED.includes(h.to)) await tx.bid.updateMany({ where: { id: h.bidId, submittedAt: null }, data: { submittedAt: now } });
  if (changed && DECIDED.includes(h.to)) await tx.bid.update({ where: { id: h.bidId }, data: { decidedAt: now } });
  else if (changed && h.to !== "converted_to_project") await tx.bid.updateMany({ where: { id: h.bidId, decidedAt: { not: null } }, data: { decidedAt: null } });
  if (changed) await PlansService.bidStatus(tx, h.bidId, h.to, h.byId);
  const bid = await tx.bid.findUnique({ where: { id: h.bidId }, select: { rfqId: true } });
  if (bid?.rfqId) await syncRfqStage(tx, bid.rfqId, h.byId, h.note ?? undefined);
}

/** Moves the RFQ to the stage its bids are at. The RFQ row is locked so that two changes at once cannot overwrite each other. */
export async function syncRfqStage(tx: Tx, rfqId: string, byId: string | null, note?: string) {
  await tx.$queryRaw`SELECT id FROM "Rfq" WHERE id = ${rfqId} FOR UPDATE`;
  const r = await tx.rfq.findUniqueOrThrow({ where: { id: rfqId }, select: { stage: true, submittedAt: true, bids: { where: { archivedAt: null }, select: { status: true, submittedAt: true } } } });
  const to = stageFromBids(r.stage as RfqStage, r.bids.map((b) => b.status));
  const first = r.bids.map((b) => b.submittedAt).filter(Boolean).sort((a, b) => +a! - +b!)[0] ?? null;
  if (first && !r.submittedAt) await tx.rfq.update({ where: { id: rfqId }, data: { submittedAt: first } });
  if (to && to !== r.stage) await setRfqStage(tx, rfqId, r.stage, to, byId, note);
  else if (first && !r.submittedAt) await endTat(tx, rfqId);
}

export async function setRfqStage(tx: Tx, rfqId: string, from: string | null, to: RfqStage, byId: string | null, note?: string | null) {
  const now = new Date();
  await tx.rfq.update({ where: { id: rfqId }, data: { stage: to, status: statusForStage(to), stageChangedAt: now, closedAt: TERMINAL_STAGES.includes(to) ? now : null } });
  await tx.rfqStageHistory.create({ data: { rfqId, from, to, byId, note: note?.slice(0, 1000) ?? null } });
  await endTat(tx, rfqId);
}

/** First history rows and owner row for a new RFQ, wherever it came from. */
export async function openRfq(tx: Tx, r: { id: string; tenantId: string; stage: string; assigneeId: string | null; priority: string }, byId: string | null, note: string, o: { /** The owner is decided later: do not take the one of the client */ ownerLater?: boolean } = {}) {
  // One millisecond apart, so the history always lists them in this order.
  const t = Date.now();
  await tx.rfqStageHistory.create({ data: { rfqId: r.id, from: null, to: "RECEIVED", byId, note, at: new Date(t) } });
  await tx.rfqStageHistory.create({ data: { rfqId: r.id, from: "RECEIVED", to: "REGISTERED", byId, at: new Date(t + 1) } });
  if (r.stage !== "REGISTERED") await tx.rfqStageHistory.create({ data: { rfqId: r.id, from: "REGISTERED", to: r.stage, byId, at: new Date(t + 2) } });
  if (r.assigneeId) await tx.rfqAssignment.create({ data: { tenantId: r.tenantId, rfqId: r.id, userId: r.assigneeId, role: "OWNER", assignedById: byId, priority: r.priority } });
  if (!o.ownerLater) await openCredit(tx, r.id, byId);
  await applyTat(tx, r.id, byId);
}

export const stageForStatus = (s: string) => STAGE_FOR_STATUS[s];

export interface AssignInput { deadline?: Date | null; priority?: string | null; instructions?: string | null; reason?: string | null }
/**
 * Makes someone the owner of an RFQ. The previous owner's row is closed (kept as history) and the RFQ's open bids move with it,
 * so one person is always answerable for the request and its quotation.
 */
export async function assignOwner(tx: Tx, rfqId: string, target: { id: string; workspaceId: string | null }, byId: string, o: AssignInput = {}) {
  await tx.$queryRaw`SELECT id FROM "Rfq" WHERE id = ${rfqId} FOR UPDATE`;
  const r = await tx.rfq.findUniqueOrThrow({ where: { id: rfqId } });
  const now = new Date();
  await tx.rfqAssignment.updateMany({ where: { rfqId, endedAt: null, OR: [{ role: "OWNER" }, { userId: target.id }] }, data: { endedAt: now, endReason: o.reason ?? (r.assigneeId === target.id ? "Assignment updated" : "Reassigned") } });
  await tx.rfqAssignment.create({ data: { tenantId: r.tenantId, rfqId, userId: target.id, role: "OWNER", assignedById: byId, deadline: o.deadline ?? r.internalDeadline, priority: o.priority ?? r.priority, instructions: o.instructions ?? null } });
  await tx.rfq.update({ where: { id: rfqId }, data: { assigneeId: target.id, assignedAt: now, workspaceId: target.workspaceId ?? r.workspaceId, internalDeadline: o.deadline ?? undefined, priority: o.priority ?? undefined, instructions: o.instructions ?? undefined } });
  await tx.bid.updateMany({ where: { rfqId, archivedAt: null, status: { notIn: ["won", "partially_won", "converted_to_project", "lost", "cancelled", "no_bid"] } }, data: { ownerId: target.id, ...(target.workspaceId ? { workspaceId: target.workspaceId } : {}) } });
  // Whoever was editing before no longer is.
  if (r.assigneeId !== target.id) await tx.workLock.deleteMany({ where: { key: `rfq:${rfqId}` } });
  if (["RECEIVED", "REGISTERED", "INITIAL_REVIEW", "UNASSIGNED"].includes(r.stage)) await setRfqStage(tx, rfqId, r.stage, "ASSIGNED", byId, o.reason ?? null);
  return { previous: r.assigneeId, ref: r.ref, title: r.title };
}

export async function approvalEvent(tx: Tx, e: { tenantId: string; rfqId?: string | null; bidId?: string | null; reviewId?: string | null; kind: string; action: string; byId?: string | null; comment?: string | null; details?: object }) {
  await tx.approvalEvent.create({ data: { ...e, details: e.details ?? {} } });
}

/** Keeps the quotation as it stands now: prices, details and hash. */
export async function saveQuoteVersion(tx: Tx, bidId: string, event: string, byId: string | null, hash: string, terms?: object | null) {
  const b = await tx.bid.findUniqueOrThrow({ where: { id: bidId } });
  if (!b.pricingResult) return;
  const last = await tx.quoteVersion.findFirst({ where: { bidId }, orderBy: { number: "desc" }, select: { number: true } });
  await tx.quoteVersion.create({ data: { tenantId: b.tenantId, bidId, number: (last?.number ?? 0) + 1, revision: b.revision, event, currency: b.currency, grandTotal: b.quotedValue, details: b.quoteDetails as object, result: b.pricingResult as object, terms: terms ?? undefined, hash, createdById: byId } });
}

/**
 * Hands in the approved quotation: status, submission, version and history belong together, whether a person recorded it or a Client
 * Workspace received it. False when somebody else was faster.
 */
export async function handIn(tx: Tx, bid: { id: string; tenantId: string; status: string; revision: number; submittedAt: Date | null }, s: { method: string; label: string; at: Date; byId: string; hash: string; recipient?: string | null; confirmationRef?: string | null; notes?: string | null; attachmentIds?: string[] }) {
  const n = await tx.bid.updateMany({ where: { id: bid.id, status: bid.status, revision: bid.revision }, data: { status: "quotation_sent", ...(bid.submittedAt ? {} : { submittedAt: s.at }) } });
  if (!n.count) return null;
  const made = await tx.bidSubmission.create({ data: { tenantId: bid.tenantId, bidId: bid.id, revision: bid.revision, method: s.method, submittedAt: s.at, submittedById: s.byId, recipient: s.recipient, confirmationRef: s.confirmationRef, notes: s.notes, attachmentIds: s.attachmentIds ?? [], snapshotHash: s.hash } });
  await saveQuoteVersion(tx, bid.id, "SUBMITTED", s.byId, s.hash);
  await tx.scheduledSend.updateMany({ where: { bidId: bid.id, status: { in: ["SCHEDULED", "PAUSED"] } }, data: { status: "CANCELLED", lastError: "Submitted another way" } });
  await recordBidStatus(tx, { bidId: bid.id, from: bid.status, to: "quotation_sent", byId: s.byId, note: `Submitted: ${s.label}${s.confirmationRef ? ` (${s.confirmationRef})` : ""}` });
  return made;
}

export const textHash = (t: string | null | undefined) => (t && normText(t).length > 20 ? createHash("sha256").update(normText(t)).digest("hex") : null);

/** What the approval covers: prices plus the client-facing details. Older approvals (no details) keep their hash. */
export const snapshotHash = (input: unknown, result: unknown, details?: unknown) =>
  createHash("sha256").update(JSON.stringify(details && Object.keys(details as object).length ? { input, result, details } : { input, result })).digest("hex");
