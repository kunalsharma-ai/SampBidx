import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import type { MailConversation, Prisma } from "@prisma/client";
import { parseChainHeaders, replySubject } from "@sampbidx/core";
import { simpleParser, type AddressObject } from "mailparser";
import { PrismaService } from "../common/prisma.service";

/** The part of an incoming e-mail that lets an answer join its chain. */
export interface ChainSource { source: "EML" | "HEADERS" | "INTAKE"; messageId: string; references: string[]; providerId?: string | null; subject: string; fromEmail?: string | null; fromName?: string | null; to?: string[]; cc?: string[]; sentAt?: Date | null; text?: string | null }
type BidLike = { id: string; tenantId: string; rfqId: string | null; clientId: string; conversationId: string | null };

const addresses = (a: AddressObject | AddressObject[] | undefined) => [a ?? []].flat().flatMap((x) => x.value).map((x) => x.address?.toLowerCase()).filter((x): x is string => !!x).slice(0, 50);
const when = (s: string | null | undefined) => { const d = s ? new Date(s) : null; return d && !isNaN(+d) ? d : null; };

export async function chainFromEml(base64: string): Promise<ChainSource> {
  const p = await simpleParser(Buffer.from(base64, "base64"));
  if (!p.messageId) throw new BadRequestException("This file has no Message-ID, so an answer cannot join its chain. Save the original e-mail as .eml and try again.");
  const refs = [p.references ?? []].flat(); const from = p.from?.value[0];
  return { source: "EML", messageId: p.messageId, references: (refs.length ? refs : p.inReplyTo ? [p.inReplyTo] : []).slice(-30), subject: (p.subject ?? "").slice(0, 300) || "(no subject)", fromEmail: from?.address?.toLowerCase() ?? null, fromName: from?.name || null, to: addresses(p.to), cc: addresses(p.cc), sentAt: p.date ?? null, text: (p.text ?? "").slice(0, 50_000) };
}
export function chainFromHeaders(text: string, subject?: string | null): ChainSource {
  const h = parseChainHeaders(text);
  if (!h) throw new BadRequestException({ message: "No Message-ID found. In Gmail open the e-mail, choose \"Show original\" and copy the Message ID. In Outlook open File > Properties and copy the internet headers.", fields: [{ path: "headers", message: "No Message-ID" }] });
  const s = (h.subject || subject || "").trim();
  if (!s) throw new BadRequestException({ message: "Enter the subject of the client's e-mail exactly as they wrote it. Gmail needs the same subject to keep the chain together.", fields: [{ path: "subject", message: "Required" }] });
  return { source: "HEADERS", messageId: h.messageId, references: h.references, subject: s.slice(0, 300), fromEmail: h.from, sentAt: when(h.date) };
}

/** E-mail chains with clients: the client's own mail, what SampBidx sent in answer, and which chain a bid continues. */
@Injectable()
export class ConversationsService {
  constructor(private prisma: PrismaService) {}

  ofBid(bid: Pick<BidLike, "id" | "tenantId" | "rfqId">): Prisma.MailConversationWhereInput {
    return { tenantId: bid.tenantId, OR: [{ bidId: bid.id }, ...(bid.rfqId ? [{ rfqId: bid.rfqId, bidId: null }] : [])] };
  }

  /** Stores the client's mail once. The same Message-ID on the same request never makes a second chain. */
  async add(tx: Prisma.TransactionClient, at: { tenantId: string; rfqId?: string | null; bidId?: string | null; clientId?: string | null; createdById?: string | null }, c: ChainSource): Promise<MailConversation> {
    const same = await tx.mailConversation.findFirst({ where: { tenantId: at.tenantId, messageId: c.messageId, OR: [...(at.rfqId ? [{ rfqId: at.rfqId }] : []), ...(at.bidId ? [{ bidId: at.bidId }] : [])] } });
    if (same) return same;
    return tx.mailConversation.create({ data: { ...at, source: c.source, messageId: c.messageId, references: c.references, providerId: c.providerId ?? null, subject: c.subject, fromEmail: c.fromEmail ?? null, fromName: c.fromName ?? null, to: c.to ?? [], cc: c.cc ?? [], sentAt: c.sentAt ?? null, text: c.text ?? null } });
  }

  /** The chain the next mail of this bid continues: the one used last, otherwise the client's own request. */
  async active(bid: BidLike): Promise<MailConversation | null> {
    if (bid.conversationId) { const c = await this.prisma.mailConversation.findFirst({ where: { id: bid.conversationId, tenantId: bid.tenantId } }); if (c) return c; }
    const own = await this.prisma.mailConversation.findFirst({ where: this.ofBid(bid), orderBy: [{ createdAt: "asc" }] });
    return own ?? this.adopt(bid);
  }

  /** Quotations sent before chains were recorded: the last one becomes the chain, so follow-ups can answer it. */
  private async adopt(bid: BidLike): Promise<MailConversation | null> {
    const last = await this.prisma.emailLog.findFirst({ where: { tenantId: bid.tenantId, bidId: bid.id, conversationId: null, kind: { in: ["QUOTATION", "SCHEDULED_QUOTATION"] }, status: { in: ["SENT", "DELIVERED"] }, messageId: { not: null } }, orderBy: { sentAt: "desc" } });
    if (!last) return null;
    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.bid.updateMany({ where: { id: bid.id, conversationId: null }, data: { conversationId: null, updatedAt: new Date() } });
      if (!claimed.count) return tx.mailConversation.findFirst({ where: this.ofBid(bid) });
      const c = await tx.mailConversation.create({ data: { tenantId: bid.tenantId, bidId: bid.id, rfqId: bid.rfqId, clientId: bid.clientId, source: "SENT", subject: last.subject, createdById: last.sentById } });
      await tx.emailLog.update({ where: { id: last.id }, data: { conversationId: c.id } });
      await tx.bid.update({ where: { id: bid.id }, data: { conversationId: c.id } });
      return c;
    });
  }

  /** People in the chain: To is whoever wrote last to us or whom we wrote last, CC the others. Our own addresses never appear. */
  async people(c: MailConversation): Promise<{ to: string[]; cc: string[] }> {
    const last = await this.prisma.emailLog.findFirst({ where: { conversationId: c.id, status: { in: ["SENT", "DELIVERED"] } }, orderBy: { sentAt: "desc" }, select: { to: true, cc: true } });
    if (last) return { to: last.to, cc: last.cc };
    const [staff, accounts] = await Promise.all([this.prisma.user.findMany({ where: { tenantId: c.tenantId }, select: { email: true } }), this.prisma.smtpConfig.findMany({ where: { tenantId: c.tenantId }, select: { fromEmail: true, replyTo: true, username: true } })]);
    const ours = new Set([...staff.map((s) => s.email), ...accounts.flatMap((a) => [a.fromEmail, a.replyTo, a.username])].filter(Boolean).map((e) => (e as string).toLowerCase()));
    const domains = new Set(accounts.map((a) => a.fromEmail.split("@")[1]?.toLowerCase()).filter((d) => d && !/^(gmail|googlemail|outlook|hotmail|yahoo|zoho|icloud|live)\./.test(d)));
    const theirs = (l: string[]) => l.filter((e) => !ours.has(e) && !domains.has(e.split("@")[1]));
    const to = c.fromEmail ? [c.fromEmail] : [];
    return { to, cc: [...new Set(theirs([...c.to, ...c.cc]))].filter((e) => !to.includes(e)) };
  }

  /** A vendor must never be drawn into the chain with a client. */
  async refuseVendors(tenantId: string, list: string[]) {
    const all = list.map((e) => e.toLowerCase()); if (!all.length) return;
    const v = await this.prisma.contact.findMany({ where: { tenantId, email: { in: all, mode: "insensitive" }, company: { type: "VENDOR" } }, select: { email: true } });
    const c = v.length ? await this.prisma.contact.findMany({ where: { tenantId, email: { in: all, mode: "insensitive" }, company: { type: { not: "VENDOR" } } }, select: { email: true } }) : [];
    const only = v.filter((x) => !c.some((y) => y.email?.toLowerCase() === x.email?.toLowerCase()));
    if (only.length) throw new ForbiddenException(`${only.map((x) => x.email).join(", ")} belongs to a vendor. Start a new conversation instead, so that the vendor does not see the client's e-mail chain.`);
  }

  /** The whole chain in order: the client's mail first, then everything SampBidx sent or still holds. */
  async timeline(c: MailConversation, o: { mine?: Prisma.EmailLogWhereInput } = {}) {
    const rows = await this.prisma.emailLog.findMany({ where: { AND: [{ conversationId: c.id, status: { notIn: ["DRAFT", "CANCELLED"] } }, o.mine ?? {}] }, orderBy: [{ sentAt: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }], take: 300 });
    const bids = [...new Set(rows.map((r) => r.bidId).concat(c.bidId).filter((x): x is string => !!x))];
    const replies = bids.length ? await this.prisma.bidRemark.findMany({ where: { tenantId: c.tenantId, bidId: { in: bids }, kind: "CLIENT_FEEDBACK" }, orderBy: { createdAt: "asc" }, take: 200 }) : [];
    return { rows, replies };
  }

  subject = (c: Pick<MailConversation, "subject">) => replySubject(c.subject);
  async one(tenantId: string, id: string) { const c = await this.prisma.mailConversation.findFirst({ where: { id, tenantId } }); if (!c) throw new NotFoundException("E-mail chain not found"); return c; }
}
