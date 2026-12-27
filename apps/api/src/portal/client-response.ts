import { BadRequestException, ConflictException, Injectable, Logger } from "@nestjs/common";
import type { Bid } from "@prisma/client";
import Decimal from "decimal.js";
import { canTransition, classifyReply, REPLY_LABEL, type BidStatus, type QuoteResult } from "@sampbidx/core";
import { PlansService } from "../followups/plans.service";
import { IntegrationsService } from "../integrations/integrations.service";
import { NotifyService } from "../notifications/notify.service";
import { PrismaService } from "../common/prisma.service";
import { recordBidStatus, snapshotHash } from "../ops/flow";
import { WorkflowService } from "../workflows/workflows";

export type ResponseKind = "ACCEPT" | "PARTIAL" | "REJECT" | "REVISION" | "FEEDBACK" | "PO_UPLOAD" | "HOLD" | "RESUME";
export interface ClientResponse { kind: ResponseKind; name: string; email: string; note?: string | null; countries?: string[]; agree?: boolean; attachmentIds: string[]; ip: string }
/** Where the answer came from: the secure link without an account, or a signed-in Client Workspace. */
export interface ResponseSource { label: string; place: string; byId: string; /** Start the organisation's workflows as for a change made inside */ workflows?: boolean }

/** What a client answers to a quotation, whichever way. The bid, its history, follow-ups and the handover to projects change in one place. */
@Injectable()
export class ClientResponses {
  private log = new Logger("ClientResponse");
  constructor(private prisma: PrismaService, private plans: PlansService, private integrations: IntegrationsService, private notify: NotifyService, private workflows: WorkflowService) {}

  /** Refuses what is no longer possible and says what the answer means for the bid. Nothing is written yet. */
  check(bid: Bid, b: Pick<ClientResponse, "kind" | "agree" | "countries">): { to: BidStatus | null; awarded: string | null } {
    const snap = bid.approvedSnapshot as { result: QuoteResult; hash: string } | null, from = bid.status as BidStatus;
    if (b.kind === "HOLD" || b.kind === "RESUME") {
      const to: BidStatus = b.kind === "HOLD" ? "on_hold" : "awaiting_response"; if (from === to) return { to: null, awarded: null };
      if (!canTransition(from, to)) throw new ConflictException("This quotation can no longer be changed online. Please contact us."); return { to, awarded: null };
    }
    if (!["ACCEPT", "PARTIAL", "REJECT"].includes(b.kind)) return { to: null, awarded: null };
    if (!snap || snap.hash !== snapshotHash(bid.pricingInput, bid.pricingResult, bid.quoteDetails)) throw new ConflictException("This quotation changed. Ask your contact for the current version.");
    if (bid.validUntil && bid.validUntil < new Date()) throw new ConflictException("This quotation has expired");
    if (b.kind !== "REJECT" && !b.agree) throw new BadRequestException("Confirm that you accept the quotation and its terms");
    const to: BidStatus = b.kind === "ACCEPT" ? "won" : b.kind === "PARTIAL" ? "partially_won" : "lost";
    if (!canTransition(from, to)) throw new ConflictException("This quotation can no longer be decided online. Please contact us.");
    if (b.kind === "ACCEPT") return { to, awarded: snap.result.grandTotal };
    if (b.kind === "REJECT") return { to, awarded: null };
    const set = new Set(b.countries ?? []); if (!set.size) throw new BadRequestException("Choose the countries you approve");
    return { to, awarded: snap.result.lines.filter((l) => l.country && set.has(l.country)).reduce((s, l) => s.plus(l.lineTotal), new Decimal(0)).toFixed(2) };
  }

  async record(bid: Bid, b: ClientResponse, src: ResponseSource, r: { to: BidStatus | null; awarded: string | null }) {
    const decisive = ["ACCEPT", "PARTIAL", "REJECT"].includes(b.kind), tenantId = bid.tenantId;
    if (r.to) await this.prisma.$transaction(async (tx) => {
      // Two answers at once, or a change inside in the meantime: only one of them counts.
      const n = await tx.bid.updateMany({ where: { id: bid.id, status: bid.status, revision: bid.revision }, data: { status: r.to!, awardedValue: r.awarded ?? undefined, outcomeReason: b.kind === "REJECT" ? (b.note || `Rejected by the client in the ${src.place}`).slice(0, 300) : bid.outcomeReason } });
      if (!n.count) throw new ConflictException("This quotation just changed. Please reload the page.");
      await recordBidStatus(tx, { bidId: bid.id, from: bid.status, to: r.to!, byId: src.byId, note: `${src.label}: ${b.name} <${b.email}> (${b.ip})` });
      if (decisive || b.kind === "HOLD") await tx.scheduledSend.updateMany({ where: { bidId: bid.id, status: { in: ["SCHEDULED", "PAUSED"] } }, data: { status: "CANCELLED", lastError: decisive ? "Client decided in the portal" : "Client put the quotation on hold" } });
    });
    const text = `[${src.label}: ${b.kind.toLowerCase().replace(/_/g, " ")} by ${b.name} <${b.email}>]${b.note ? `\n${b.note}` : ""}${b.countries ? `\nApproved countries: ${b.countries.join(", ")}` : ""}`;
    const cls = b.kind === "ACCEPT" || b.kind === "PARTIAL" || b.kind === "PO_UPLOAD" ? "award" : b.kind === "REJECT" ? "rejection" : b.kind === "REVISION" ? "revision_requested" : classifyReply(b.note ?? "").label;
    await this.prisma.bidRemark.create({ data: { tenantId, bidId: bid.id, kind: "CLIENT_FEEDBACK", text, classification: cls, needsReview: b.kind === "FEEDBACK" && classifyReply(b.note ?? "").needsReview, attachmentIds: b.attachmentIds, clientVisible: true, revision: bid.revision, byId: src.byId, tags: [src.label, REPLY_LABEL[cls as keyof typeof REPLY_LABEL] ?? cls] } });
    // A reply from the client pauses automated follow-ups; a decision stops them.
    const seqs = await this.prisma.followUpSequence.findMany({ where: { tenantId, bidId: bid.id, target: "CLIENT", status: { in: ["ACTIVE", "AWAITING_APPROVAL"] } } });
    for (const s of seqs) {
      await this.prisma.followUpSequence.update({ where: { id: s.id }, data: { status: decisive || b.kind === "REVISION" ? "STOPPED" : "PAUSED", stopReason: "Client responded in the portal", nextAt: null } });
      await this.prisma.followUpEvent.create({ data: { tenantId: s.tenantId, sequenceId: s.id, kind: "REPLY", note: `${src.label}: ${b.kind}` } });
      await this.plans.sync(this.prisma, s.id);
    }
    await this.plans.responded(this.prisma, bid.id);
    if (r.to === "won" || r.to === "partially_won") await this.integrations.onBidWon(tenantId, bid.id).catch((e) => this.log.warn(String(e)));
    if (!r.to || !src.workflows) return;
    await this.workflows.emit(tenantId, "bid.status_changed", { bidId: bid.id, from: bid.status, to: r.to });
    if (r.to === "won" || r.to === "partially_won") await this.workflows.emit(tenantId, "bid.won", { bidId: bid.id }); if (r.to === "lost") await this.workflows.emit(tenantId, "bid.lost", { bidId: bid.id });
  }

  /** Everybody who follows the bid inside. */
  async tell(bid: Bid, name: string, kind: string, more: string[] = []) {
    const audience = [...new Set([bid.ownerId, ...more, ...(await this.notify.workspaceAudience(bid.tenantId, bid.workspaceId))])];
    await this.notify.send(audience, { category: "bid_status", type: "portal.action", params: { ref: bid.ref, name, action: kind.toLowerCase().replace(/_/g, " ") }, link: `/bids/${bid.id}`, tenantId: bid.tenantId });
  }
}
