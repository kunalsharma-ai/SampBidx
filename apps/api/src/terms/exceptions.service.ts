import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { TERMS_VARIABLES, hasPlaceholder, termsVariablesIn } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { NotifyService } from "../notifications/notify.service";
import { can, mayDo, type AuthUser } from "../common/context";
import { bidWhere } from "../common/scope";
import { parse, z } from "../common/zod";
import { OwnershipService } from "../ops/ownership.guard";
import { TERMS_BID, TermsEngine, type TermsBid } from "./engine.service";
import { termsSettings } from "./areas";

const OPEN = ["draft", "under_analysis", "procurement_pending", "quotation_prepared", "revised"];
const ASK = z.object({ kind: z.enum(["CHANGE", "REMOVE", "ADD"]), clauseId: z.string().uuid().nullable().default(null), title: z.string().trim().max(200).nullable().default(null), body: z.string().trim().max(20_000).nullable().default(null), section: z.string().trim().max(100).nullable().default(null), reason: z.string().trim().min(5, "Say why this bid needs other terms").max(2000) });

/** Other terms for one bid. The original text, the new text, the reason and the person who allowed it stay together. */
@Injectable()
export class TermsExceptions {
  constructor(private prisma: PrismaService, private audit: AuditService, private notify: NotifyService, private engine: TermsEngine, private own: OwnershipService) {}

  async bid(u: AuthUser, id: string): Promise<TermsBid> { const b = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id }), include: TERMS_BID }); if (!b) throw new NotFoundException("Bid not found"); return b; }

  async ask(u: AuthUser, bidId: string, body: unknown) {
    if (!can(u, "bids", "edit")) throw new ForbiddenException("You cannot change bids"); const b = parse(ASK, body), bid = await this.bid(u, bidId); await this.own.assertBid(u, bidId);
    if (!OPEN.includes(bid.status)) throw new ConflictException("The terms are fixed while a quotation waits for approval, is approved or was sent. Return it or create a revision first.");
    const s = await this.engine.forBid(bid); const c = b.clauseId ? s.clauses.find((x) => x.id === b.clauseId && !x.uploaded) : null;
    if (b.kind !== "ADD" && !c) throw new BadRequestException("Choose a clause of this bid"); if (b.kind !== "REMOVE" && !b.body) throw new BadRequestException("Write the text you ask for"); if (b.kind === "ADD" && !b.title) throw new BadRequestException("Give the clause a title");
    const words = `${b.title ?? ""}\n${b.body ?? ""}`, known = new Set([...TERMS_VARIABLES, ...s.settings.variables].map((v) => v.key)), strange = termsVariablesIn(words).filter((k) => !known.has(k)); if (strange.length || hasPlaceholder(words.replace(/\{\{\s*[A-Za-z0-9_]+\s*\}\}/g, ""))) throw new BadRequestException(strange.length ? `Unknown variable: {{${strange[0]}}}` : "A variable is not complete. Write it as {{name}}.");
    if (b.clauseId && (await this.prisma.termsException.count({ where: { bidId, clauseId: b.clauseId, status: "PENDING" } }))) throw new ConflictException("Somebody already asked for an exception to this clause");
    const original = c ? await this.prisma.termsDoc.findFirst({ where: { id: c.id, tenantId: bid.tenantId }, select: { ref: true, title: true, body: true, version: true, section: true } }) : null;
    const e = await this.prisma.termsException.create({ data: { tenantId: bid.tenantId, bidId, revision: bid.revision, clauseId: b.kind === "ADD" ? null : b.clauseId, kind: b.kind, original: original ?? undefined, title: b.kind === "REMOVE" ? null : b.title ?? original?.title, body: b.kind === "REMOVE" ? null : b.body, section: b.section ?? original?.section, reason: b.reason, requestedById: u.id } });
    await this.audit.log(u, "terms.exception_requested", { entityType: "bid", entityId: bidId, details: { id: e.id, kind: b.kind, clause: original?.ref, reason: b.reason } });
    await this.notify.send((await this.notify.superAdmins(bid.tenantId)).filter((x) => x !== u.id), { category: "approval", type: "terms.exception", params: { ref: bid.ref, name: e.title ?? original?.title ?? "" }, link: "/terms?tab=approvals", tenantId: bid.tenantId }).catch(() => undefined);
    return e;
  }

  async decide(u: AuthUser, id: string, body: unknown) {
    const b = parse(z.object({ approve: z.boolean(), comment: z.string().trim().max(2000).default("") }), body); const e = await this.prisma.termsException.findFirst({ where: { id, tenantId: u.tenantId as string } }); if (!e) throw new NotFoundException("Request not found");
    const bid = await this.bid(u, e.bidId); if (!mayDo(u, "terms", "approve")) throw new ForbiddenException("Only somebody who may publish terms decides about exceptions");
    if (!b.approve && b.comment.length < 3) throw new BadRequestException("Say why the exception is refused"); if (b.approve && e.requestedById === u.id && (await termsSettings(this.prisma, bid.tenantId)).secondPerson) throw new ForbiddenException("Your organisation asks for a second person here. Somebody else has to approve your request.");
    if (b.approve && !OPEN.includes(bid.status)) throw new ConflictException("The quotation went on in the meantime. Return it or create a revision before you approve other terms.");
    // An earlier exception to the same clause ends with the new one.
    await this.prisma.$transaction(async (tx) => { const n = await tx.termsException.updateMany({ where: { id, status: "PENDING" }, data: { status: b.approve ? "APPROVED" : "REJECTED", decidedById: u.id, decidedAt: new Date(), comment: b.comment || null } }); if (!n.count) throw new ConflictException("This request is already decided"); if (b.approve && e.clauseId) await tx.termsException.updateMany({ where: { bidId: e.bidId, clauseId: e.clauseId, status: "APPROVED", id: { not: id } }, data: { status: "WITHDRAWN", comment: "Replaced by a newer exception" } }); });
    await this.audit.log(u, b.approve ? "terms.exception_approved" : "terms.exception_rejected", { entityType: "bid", entityId: e.bidId, before: e.original, after: { title: e.title, body: e.body, kind: e.kind }, details: { id, reason: e.reason, comment: b.comment } });
    if (e.requestedById !== u.id) await this.notify.send([e.requestedById], { category: "approval", type: "terms.exception_decided", params: { ref: bid.ref, decision: b.approve ? "approved" : "refused" }, link: `/bids/${e.bidId}?tab=terms`, tenantId: bid.tenantId }).catch(() => undefined);
    return { ok: true };
  }

  async withdraw(u: AuthUser, id: string) {
    const e = await this.prisma.termsException.findFirst({ where: { id, tenantId: u.tenantId as string } }); if (!e) throw new NotFoundException("Request not found"); const bid = await this.bid(u, e.bidId); await this.own.assertBid(u, e.bidId);
    if (!OPEN.includes(bid.status)) throw new ConflictException("The terms of this quotation are fixed"); if (!["PENDING", "APPROVED"].includes(e.status)) throw new ConflictException("This request has ended");
    await this.prisma.termsException.update({ where: { id }, data: { status: "WITHDRAWN", ...(e.decidedAt ? {} : { decidedAt: new Date(), decidedById: u.id }) } }); await this.audit.log(u, "terms.exception_withdrawn", { entityType: "bid", entityId: e.bidId, details: { id } }); return { ok: true };
  }

  async list(where: { tenantId: string; bidId?: string; status?: string }) {
    const rows = await this.prisma.termsException.findMany({ where, orderBy: { requestedAt: "desc" }, take: 300 }); const [bids, people] = await Promise.all([this.prisma.bid.findMany({ where: { id: { in: rows.map((r) => r.bidId) } }, select: { id: true, ref: true, title: true, client: { select: { id: true, name: true } } } }), this.prisma.user.findMany({ where: { id: { in: rows.flatMap((r) => [r.requestedById, r.decidedById]).filter(Boolean) as string[] } }, select: { id: true, name: true } })]);
    const b = new Map(bids.map((x) => [x.id, x])), n = new Map(people.map((x) => [x.id, x.name])); return rows.map((r) => ({ ...r, bid: b.get(r.bidId) ?? null, requestedBy: n.get(r.requestedById) ?? null, decidedBy: n.get(r.decidedById ?? "") ?? null }));
  }
}
