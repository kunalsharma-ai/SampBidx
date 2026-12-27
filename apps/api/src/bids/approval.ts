import { Prisma } from "@prisma/client";
import type { AuthUser } from "../common/context";
import { approvalEvent, recordBidStatus } from "../ops/flow";

/** Material change to an approved or pending quotation cancels the approval (spec section 38). */
export async function invalidateApproval(tx: Prisma.TransactionClient, u: AuthUser, b: { id: string; status: string }, reason: string) {
  if (b.status !== "approved" && b.status !== "approval_pending") return false;
  await tx.approval.updateMany({ where: { bidId: b.id, status: { in: ["PENDING", "APPROVED"] } }, data: { status: "INVALIDATED", decidedAt: new Date(), comment: reason } });
  await approvalEvent(tx, { tenantId: u.tenantId as string, bidId: b.id, kind: "QUOTATION", action: "INVALIDATED", byId: u.id, comment: reason });
  await tx.bid.update({ where: { id: b.id }, data: { status: "quotation_prepared", approvedSnapshot: Prisma.DbNull, approvedAt: null, approvedById: null } });
  await recordBidStatus(tx, { bidId: b.id, from: b.status, to: "quotation_prepared", byId: u.id, note: `Approval cancelled: ${reason}` });
  return true;
}
