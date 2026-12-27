import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from "@nestjs/common";
import type { Bid, EmailLog, MailConversation, Prisma } from "@prisma/client";
import { addressesOf, FOLLOWUP_EXCLUDED_REASON, FOLLOW_UP_MODES, followUpDue, MAIL_PURPOSES, REPLY_LABEL, stripQuotedReply, type MailPurpose, type PolicyStage } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { bidWhere, rfqWhere } from "../common/scope";
import { parse, z } from "../common/zod";
import { WriteRule } from "../ops/ownership.guard";
import { FilesService } from "../files/files.service";
import { RecipientsService, unreachable } from "../bids/recipients";
import { ConversationsService, chainFromEml, chainFromHeaders } from "./conversations";
import { FollowUpMailService } from "./followup-mail.service";
import { OPEN_PLAN, OPEN_TASK, PlansService } from "./plans.service";

const PRICED = ["QUOTATION", "SCHEDULED_QUOTATION"];
const source = z.object({ bidId: z.string().uuid().nullish(), rfqId: z.string().uuid().nullish(), emlBase64: z.string().max(11_500_000).optional(), headers: z.string().max(100_000).optional(), subject: z.string().trim().max(300).optional() });

/** E-mail chains of bids and requests, and everything that was written to a client. */
@Controller()
export class ConversationsController {
  constructor(private prisma: PrismaService, private audit: AuditService, private chains: ConversationsService, private plans: PlansService, private mails: FollowUpMailService, private files: FilesService, private recipients: RecipientsService) {}
  private tid = (u: AuthUser) => u.tenantId as string;

  private async bid(u: AuthUser, id: string) {
    const b = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id }) });
    if (!b) throw new NotFoundException("Bid not found");
    return b;
  }

  /** Messages as far as this person may see them: hidden copies only for the sender and administrators, prices only with the right to see prices. */
  private async show(u: AuthUser, rows: EmailLog[], full = false) {
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.sentById).filter((x): x is string => !!x))] } }, select: { id: true, name: true } })).map((p) => [p.id, p.name]));
    const bids = new Map((await this.prisma.bid.findMany({ where: { tenantId: this.tid(u), id: { in: [...new Set(rows.map((r) => r.bidId).filter((x): x is string => !!x))] } }, select: { id: true, ref: true, title: true, rfq: { select: { id: true, ref: true } }, client: { select: { id: true, name: true } } } })).map((b) => [b.id, b]));
    const files = await this.files.meta(rows.flatMap((r) => r.attachmentIds));
    return rows.map((r) => {
      const mine = r.sentById === u.id, hidden = PRICED.includes(r.kind) && !can(u, "view_selling") && !mine;
      return { id: r.id, direction: "out" as const, subject: r.subject, purpose: r.purpose, purposeLabel: MAIL_PURPOSES[r.purpose as MailPurpose] ?? null, kind: r.kind, status: r.status, error: r.error, to: r.to, cc: r.cc, bcc: mine || u.level !== "member" ? r.bcc : [], hiddenCopies: mine || u.level !== "member" ? 0 : r.bcc.length, from: r.fromEmail, fromName: r.fromName, sender: r.sentById ? names.get(r.sentById) ?? null : null, at: r.sentAt ?? r.scheduledAt ?? r.createdAt, sentAt: r.sentAt, deliveredAt: r.deliveredAt, bouncedAt: r.bouncedAt, scheduledAt: r.scheduledAt, conversationId: r.conversationId, bid: r.bidId ? bids.get(r.bidId) ?? null : null, inChain: !!r.inReplyTo,
        attachments: hidden ? [] : files.filter((f) => r.attachmentIds.includes(f.id)), text: full ? (hidden ? null : (r.text ?? "").slice(0, 20_000)) : undefined, restricted: hidden };
    });
  }
  private card(c: MailConversation, active?: string | null) {
    return { id: c.id, subject: c.subject, source: c.source, fromEmail: c.fromEmail, fromName: c.fromName, to: c.to, cc: c.cc, sentAt: c.sentAt, createdAt: c.createdAt, bidId: c.bidId, rfqId: c.rfqId, clientId: c.clientId, messageId: c.messageId, active: c.id === active };
  }

  /** What the composer needs for a bid: its chain, the people in it, the client's contacts and what the follow-up policy will do. */
  @RequireFeature("bids", "view")
  @Get("bids/:id/compose")
  async compose(@CurrentUser() u: AuthUser, @Param("id") id: string, @Query("purpose") purposeQ?: string) {
    const b = await this.bid(u, id); const purpose = (purposeQ && purposeQ in MAIL_PURPOSES ? purposeQ : "INITIAL_BID") as MailPurpose;
    const active = await this.chains.active(b);
    const [list, contacts, client, rfq, open, eff] = await Promise.all([
      this.prisma.mailConversation.findMany({ where: this.chains.ofBid(b), orderBy: { createdAt: "asc" }, take: 50 }),
      this.prisma.contact.findMany({ where: { tenantId: b.tenantId, companyId: b.clientId }, orderBy: [{ isPrimary: "desc" }, { name: "asc" }], take: 200 }),
      this.prisma.company.findUnique({ where: { id: b.clientId }, select: { id: true, name: true } }), b.rfqId ? this.prisma.rfq.findUnique({ where: { id: b.rfqId }, select: { id: true, ref: true } }) : null,
      this.prisma.followUpSequence.findFirst({ where: { tenantId: b.tenantId, bidId: b.id, target: "CLIENT", status: { in: OPEN_PLAN } } }), this.plans.effective(b.tenantId, b.id, purpose),
    ]);
    const task = open ? await this.prisma.followUpTask.findFirst({ where: { sequenceId: open.id, status: { in: OPEN_TASK } } }) : null;
    const step = eff.plan.stages[0] as PolicyStage | undefined; const owner = await this.prisma.user.findUnique({ where: { id: b.ownerId }, select: { id: true, name: true } });
    const withMail = contacts.filter((c) => c.email); const people = active ? await this.chains.people(active) : null;
    // The people chosen on the bid. Somebody inactive or not to be e-mailed is left out and named in the warnings.
    const chosen = addressesOf(await this.recipients.read(u, b.id, can(u, "bids", "edit")));
    const off = await unreachable(this.prisma, b.tenantId, b.clientId, [...withMail.map((c) => c.email as string), ...Object.values(chosen).flat(), ...(people ? [...people.to, ...people.cc] : [])]);
    const ok = (l: string[]) => l.filter((e) => !off.has(e.toLowerCase())); const fresh = { to: ok(chosen.to), cc: ok(chosen.cc), bcc: ok(chosen.bcc) };
    const chain = people && { to: ok(people.to), cc: ok(people.cc) }; if (chain && !chain.to.length) { chain.to = fresh.to; chain.cc = chain.cc.filter((e) => !fresh.to.includes(e)); }
    return {
      bid: { id: b.id, ref: b.ref, title: b.title, status: b.status, closed: FOLLOWUP_EXCLUDED_REASON[b.status] ?? null }, /** The approved quotation can be attached */ quotation: can(u, "view_selling") && !!b.approvedSnapshot, client, rfq, owner,
      conversation: active ? { ...this.card(active, active.id), replySubject: this.chains.subject(active) } : null, conversations: (active && !list.some((x) => x.id === active.id) ? [...list, active] : list).map((c) => this.card(c, active?.id)),
      recipients: { chain, fresh }, warnings: [...off.values()],
      contacts: withMail.map((c) => ({ id: c.id, name: c.name, email: c.email!.toLowerCase(), title: c.designation, isPrimary: c.isPrimary, defaultTo: c.defaultTo, defaultCc: c.defaultCc })),
      followUp: {
        on: eff.plan.on && !FOLLOWUP_EXCLUDED_REASON[b.status], rule: eff.plan.ruleName, version: eff.policy.version, mode: eff.plan.mode, modeLabel: FOLLOW_UP_MODES[eff.plan.mode], stages: eff.plan.stages, repeat: eff.plan.repeat, max: eff.plan.max, template: step?.template ?? null,
        next: step ? followUpDue(new Date(), step, eff.policy.data, eff.policy.rules) : null, timezone: eff.policy.rules.timezone, mayChangeDate: eff.policy.data.manual.changeDate || can(u, "follow_up_control", "edit"), maxDaysLater: eff.policy.data.manual.maxDaysLater,
        open: open ? { id: open.id, status: open.status, attempts: open.attempts, max: open.maxAttempts, dueAt: task?.dueAt ?? open.nextAt, taskId: task?.id ?? null } : null,
      },
    };
  }

  /** The client's own e-mail: an .eml file, or its headers. From then on mails of this bid answer it. */
  @RequireFeature("bids", "edit")
  @Post("conversations")
  async add(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(source, body); if (!b.bidId && !b.rfqId) throw new BadRequestException("Choose the bid this e-mail belongs to");
    const bid = b.bidId ? await this.bid(u, b.bidId) : null; const rfq = !bid ? await this.prisma.rfq.findFirst({ where: await rfqWhere(this.prisma, u, { id: b.rfqId as string }) }) : null;
    if (!bid && !rfq) throw new NotFoundException("Bid not found");
    const c = b.emlBase64 ? await chainFromEml(b.emlBase64) : chainFromHeaders(b.headers ?? "", b.subject);
    const row = await this.prisma.$transaction(async (tx) => {
      const made = await this.chains.add(tx, { tenantId: this.tid(u), bidId: bid?.id ?? null, rfqId: bid?.rfqId ?? rfq?.id ?? null, clientId: bid?.clientId ?? rfq?.clientId ?? null, createdById: u.id }, c);
      if (bid) await tx.bid.update({ where: { id: bid.id }, data: { conversationId: made.id } });
      return made;
    });
    await this.audit.log(u, "email.chain_added", { entityType: "bid", entityId: bid?.id ?? rfq?.id, details: { source: c.source, subject: c.subject.slice(0, 120) } });
    return { ...this.card(row, row.id), replySubject: this.chains.subject(row) };
  }

  /** Which chain the next mails and follow-ups of a bid continue. */
  @RequireFeature("bids", "edit")
  @WriteRule("team")
  @Put("bids/:id/conversation")
  async choose(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const { conversationId } = parse(z.object({ conversationId: z.string().uuid() }), body); const bid = await this.bid(u, id);
    const c = await this.prisma.mailConversation.findFirst({ where: { AND: [{ id: conversationId }, this.chains.ofBid(bid)] } });
    if (!c) throw new NotFoundException("This e-mail chain does not belong to the bid");
    await this.prisma.$transaction([this.prisma.bid.update({ where: { id }, data: { conversationId } }), this.prisma.followUpSequence.updateMany({ where: { bidId: id, target: "CLIENT", status: { in: OPEN_PLAN } }, data: { conversationId } })]);
    await this.audit.log(u, "email.chain_chosen", { entityType: "bid", entityId: id, details: { subject: c.subject.slice(0, 120) } });
    return { ok: true };
  }

  /** The whole chain, oldest first. Replies of the client are those recorded in SampBidx: the mailbox itself is not read. */
  @RequireFeature("bids", "view")
  @Get("conversations/:id")
  async one(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const c = await this.chains.one(this.tid(u), id);
    const seen = await this.prisma.bid.findMany({ where: await bidWhere(this.prisma, u, { OR: [{ id: c.bidId ?? "" }, ...(c.rfqId ? [{ rfqId: c.rfqId }] : [])] }), select: { id: true, ref: true, title: true, conversationId: true, client: { select: { id: true, name: true } }, rfq: { select: { id: true, ref: true } } } });
    if (!seen.length && !(c.rfqId && (await this.prisma.rfq.findFirst({ where: await rfqWhere(this.prisma, u, { id: c.rfqId }), select: { id: true } })))) throw new NotFoundException("E-mail chain not found");
    const t = await this.chains.timeline(c, { mine: { OR: [{ bidId: { in: seen.map((b) => b.id) } }, { sentById: u.id }] } }); const names = new Map((await this.prisma.user.findMany({ where: { id: { in: t.replies.map((r) => r.byId) } }, select: { id: true, name: true } })).map((p) => [p.id, p.name]));
    const items = [
      ...(c.source === "SENT" ? [] : [{ id: c.id, direction: "in" as const, original: true, subject: c.subject, from: c.fromEmail, fromName: c.fromName, to: c.to, cc: c.cc, at: c.sentAt ?? c.createdAt, text: c.text }]),
      ...(await this.show(u, t.rows, true)),
      ...t.replies.filter((r) => t.rows.some((m) => m.sentAt && m.sentAt <= r.createdAt)).map((r) => ({ id: r.id, direction: "in" as const, original: false, recorded: true, subject: "Client reply", from: null, fromName: null, at: r.createdAt, text: stripQuotedReply(r.text), label: r.classification ? REPLY_LABEL[r.classification as keyof typeof REPLY_LABEL] : null, sender: names.get(r.byId) ?? null })),
    ].sort((a, b) => +new Date(a.at) - +new Date(b.at));
    return { conversation: { ...this.card(c, seen.find((b) => b.conversationId === c.id)?.conversationId), replySubject: this.chains.subject(c) }, bids: seen, items };
  }

  /** Everything written to a client, or about one request or bid. Separate requests stay separate chains. */
  @RequireFeature("bids", "view")
  @Get("communication")
  async history(@CurrentUser() u: AuthUser, @Query() query: Record<string, string>) {
    const q = parse(z.object({ clientId: z.string().uuid().optional(), rfqId: z.string().uuid().optional(), bidId: z.string().uuid().optional(), contact: z.string().trim().toLowerCase().max(200).optional(), q: z.string().trim().max(200).optional(), page: z.coerce.number().int().min(1).default(1) }), query);
    const bids: Pick<Bid, "id" | "rfqId">[] = await this.prisma.bid.findMany({ where: await bidWhere(this.prisma, u, { ...(q.bidId ? { id: q.bidId } : {}), ...(q.rfqId ? { rfqId: q.rfqId } : {}), ...(q.clientId ? { clientId: q.clientId } : {}) }), select: { id: true, rfqId: true }, take: 5000 });
    const where: Prisma.EmailLogWhereInput = { tenantId: this.tid(u), bidId: { in: bids.map((b) => b.id) }, purpose: { not: null }, status: { notIn: ["DRAFT", "CANCELLED"] }, ...(q.contact ? { OR: [{ to: { has: q.contact } }, { cc: { has: q.contact } }] } : {}), ...(q.q ? { subject: { contains: q.q, mode: "insensitive" } } : {}) };
    const [rows, total, chains] = await Promise.all([
      this.prisma.emailLog.findMany({ where, orderBy: [{ createdAt: "desc" }], skip: (q.page - 1) * 50, take: 50 }), this.prisma.emailLog.count({ where }),
      this.prisma.mailConversation.findMany({ where: { tenantId: this.tid(u), OR: [{ bidId: { in: bids.map((b) => b.id) } }, { rfqId: { in: bids.map((b) => b.rfqId).filter((x): x is string => !!x) }, bidId: null }], ...(q.contact ? { AND: [{ OR: [{ fromEmail: q.contact }, { to: { has: q.contact } }, { cc: { has: q.contact } }] }] } : {}) }, orderBy: { createdAt: "desc" }, take: 100 }),
    ]);
    const ids = chains.map((c) => c.id); const last = new Map((await this.prisma.emailLog.groupBy({ by: ["conversationId"], where: { conversationId: { in: ids }, status: { in: ["SENT", "DELIVERED", "BOUNCED"] } }, _count: true, _max: { sentAt: true } })).map((x) => [x.conversationId, x]));
    const named = new Map((await this.prisma.bid.findMany({ where: { tenantId: this.tid(u), OR: [{ id: { in: chains.map((c) => c.bidId).filter((x): x is string => !!x) } }, { rfqId: { in: chains.map((c) => c.rfqId).filter((x): x is string => !!x) } }] }, select: { id: true, rfqId: true, ref: true, title: true } })).flatMap((b) => [[b.id, b] as const, ...(b.rfqId ? [[b.rfqId, b] as const] : [])]));
    return { items: await this.show(u, rows), total, page: q.page, conversations: chains.map((c) => ({ ...this.card(c), bid: named.get(c.bidId ?? "") ?? named.get(c.rfqId ?? "") ?? null, sent: last.get(c.id)?._count ?? 0, lastAt: last.get(c.id)?._max.sentAt ?? c.sentAt ?? c.createdAt })) };
  }
}
