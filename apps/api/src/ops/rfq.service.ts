import { ConversationsService, chainFromEml, chainFromHeaders, type ChainSource } from "../followups/conversations";
import { teamAdmins } from "../common/organisation";
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { simpleParser } from "mailparser";
import { Prisma, type Rfq } from "@prisma/client";
import { DUPLICATE_AT, duplicateScore, extractRfq, parseChainHeaders, parsePastedEmail, PRIORITIES, requestDetails, TERMINAL_STAGES, type DupInput, type RfqStage } from "@sampbidx/core";
import { followContact } from "../bids/recipients";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { FilesService } from "../files/files.service";
import { NotifyService } from "../notifications/notify.service";
import { WorkflowService } from "../workflows/workflows";
import { can, type AuthUser } from "../common/context";
import { notBackdated, z } from "../common/zod";
import { MasterService } from "../master/master";
import { SegmentRatesService } from "../ratecards/segment-rates.service";
import { BidPricingService } from "../bids/bid-pricing.service";
import { nextRef } from "../common/counters";
import { rfqWhere, workspaceScope } from "../common/scope";
import { applyTat } from "../dashboards/clock";
import { firstCredit, changeCredit, ownerForNew } from "../performance/credit";
import { PerformanceNews } from "../performance/news";
import { assignOwner, openRfq, setRfqStage, textHash, type AssignInput } from "./flow";

const txt = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => (v === "" ? null : v));
const email = z.string().trim().toLowerCase().email("Enter a valid e-mail").nullable().optional().or(z.literal("").transform(() => null));

export const SPEC = z.object({
  sampleSize: z.number().int().min(0).max(10_000_000).nullable().optional(), audience: txt(2000), methodology: txt(500), ir: z.number().min(0).max(100).nullable().optional(), loi: z.number().min(0).max(600).nullable().optional(),
  targetCompletes: txt(1000), languages: txt(300), timeline: txt(500), notes: txt(5000),
});
const amount = z.union([z.string(), z.number()]).transform(String).refine((v) => /^\d{1,14}(\.\d{1,2})?$/.test(v), "Enter a number").nullable().optional();
export const RFQ_FIELDS = z.object({
  title: z.string().trim().min(3, "Give the bid a short title").max(200),
  clientId: z.string().uuid().nullable().optional(),
  source: z.enum(["MANUAL", "PASTE", "EMAIL", "UPLOAD", "API", "SAMPFORCE"]).default("MANUAL"),
  sourceText: z.string().max(200_000).optional().nullable(),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).default("NORMAL"),
  dueAt: z.coerce.date().nullable().optional(),
  extracted: z.record(z.string(), z.unknown()).optional(),
  clientCompany: txt(200), contactName: txt(120), contactEmail: email, contactPhone: txt(40),
  countries: z.array(z.string().length(2).toUpperCase()).max(250).transform((v) => [...new Set(v)]).optional(), industry: txt(400), projectCategory: txt(80),
  receivedAt: z.coerce.date().optional(), projectStartAt: z.coerce.date().nullable().optional(), projectDuration: txt(80), description: txt(50_000),
  budget: amount, currency: z.string().length(3).toUpperCase().nullable().optional(),
  emailSubject: txt(300), senderName: txt(120), senderEmail: email,
  chain: z.object({ source: z.enum(["EML", "HEADERS", "INTAKE"]).default("EML"), messageId: z.string().regex(/^<[^<>\s]+@[^<>\s]+>$/).max(500), references: z.array(z.string().max(500)).max(40).default([]), subject: z.string().max(300), fromEmail: z.string().max(300).nullish(), fromName: z.string().max(200).nullish(), to: z.array(z.string().max(300)).max(60).default([]), cc: z.array(z.string().max(300)).max(60).default([]), sentAt: z.coerce.date().nullish(), text: z.string().max(50_000).nullish() }).nullable().optional(),
  internalDeadline: z.coerce.date().nullable().optional(), spec: SPEC.optional(), attachmentIds: z.array(z.string().uuid()).max(30).optional(),
  /** Who brought this business. Another person than the creator, the Bid Manager or the Bid Executive can be named. */
  relationshipOwnerId: z.string().uuid("Choose the Business Relationship Owner from the directory").nullable().optional(), estimatedValue: amount, expectedRevenue: amount,
});
export const READ_TEXT = z.object({ text: z.string().max(200_000).optional(), emlBase64: z.string().max(11_500_000).optional() });
export type RfqInput = z.infer<typeof RFQ_FIELDS>;
export interface DupHit { id: string | null; ref: string; title: string | null; score: number; reasons: string[]; owner: string | null; stage: string }

@Injectable()
export class RfqService {
  constructor(private prisma: PrismaService, private audit: AuditService, private notify: NotifyService, private workflows: WorkflowService, private files: FilesService, private cardPrices: BidPricingService, private master: MasterService, private seg: SegmentRatesService, private news: PerformanceNews, private chains: ConversationsService) {}

  /** The requests a new one is compared with: those of the last 120 days, and any with the same text. */
  async pool(db: Prisma.TransactionClient, tenantId: string, o: { exceptId?: string; textHash?: string | null } = {}) {
    const since = new Date(Date.now() - 120 * 86400_000);
    const rows = await db.rfq.findMany({
      where: { tenantId, archivedAt: null, id: o.exceptId ? { not: o.exceptId } : undefined, OR: [{ createdAt: { gt: since } }, ...(o.textHash ? [{ textHash: o.textHash }] : [])] },
      select: { id: true, ref: true, title: true, clientId: true, contactEmail: true, senderEmail: true, textHash: true, countries: true, spec: true, dueAt: true, assigneeId: true, stage: true }, orderBy: { createdAt: "desc" }, take: 3000,
    });
    return rows.map((r) => ({ ...r, input: { title: r.title, clientId: r.clientId, clientEmail: r.contactEmail ?? r.senderEmail, textHash: r.textHash, countries: r.countries, sampleSize: (r.spec as { sampleSize?: number }).sampleSize, dueAt: r.dueAt } as DupInput }));
  }

  /** Likely duplicates in the whole organisation. Someone who may not open the other RFQ learns its number and owner, not its content. */
  async duplicates(u: AuthUser, i: DupInput, exceptId?: string, db: Prisma.TransactionClient = this.prisma): Promise<DupHit[]> {
    const tenantId = u.tenantId as string;
    const rows = await this.pool(db, tenantId, { exceptId, textHash: i.textHash });
    const hits = rows.map((r) => ({ r, ...duplicateScore(i, r.input) }))
      .filter((h) => h.score >= DUPLICATE_AT).sort((a, b) => b.score - a.score).slice(0, 5);
    if (!hits.length) return [];
    const visible = new Set((await db.rfq.findMany({ where: await rfqWhere(this.prisma, u, { id: { in: hits.map((h) => h.r.id) } }), select: { id: true } })).map((x) => x.id));
    const names = new Map((await db.user.findMany({ where: { id: { in: hits.map((h) => h.r.assigneeId).filter(Boolean) as string[] } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    return hits.map((h) => ({ id: visible.has(h.r.id) ? h.r.id : null, ref: h.r.ref, title: visible.has(h.r.id) ? h.r.title : null, score: h.score, reasons: h.reasons, owner: h.r.assigneeId ? names.get(h.r.assigneeId) ?? null : null, stage: h.r.stage }));
  }

  /** Reads a pasted request or a saved e-mail by fixed rules. Nothing is stored except the attachments of the e-mail. */
  async read(u: AuthUser, b: z.infer<typeof READ_TEXT>) {
    let head: ReturnType<typeof parsePastedEmail>; let chain: ChainSource | null = null; const attachments: { id: string; name: string; size: number }[] = []; const skipped: string[] = [];
    if (b.emlBase64) {
      const p = await simpleParser(Buffer.from(b.emlBase64, "base64"));
      if (!p.from && !p.subject && !p.text) throw new BadRequestException("This file is not an e-mail message");
      const from = p.from?.value[0];
      head = { subject: p.subject?.slice(0, 300), senderName: from?.name?.slice(0, 120) || undefined, senderEmail: from?.address?.toLowerCase(), receivedAt: p.date?.toISOString(), body: (p.text ?? "").slice(0, 200_000) };
      // The Message-ID of the client's mail lets our quotation answer it in the same chain. A file without one is still read.
      chain = await chainFromEml(b.emlBase64).catch(() => null);
      for (const a of p.attachments.slice(0, 30)) {
        if (a.related) continue;
        try { attachments.push(await this.files.store(u, "rfq", { name: a.filename ?? "attachment", mime: a.contentType, dataBase64: a.content.toString("base64") })); } catch (e) { skipped.push(`${a.filename ?? "attachment"}: ${(e as Error).message}`); }
      }
    } else {
      if (!b.text?.trim()) throw new BadRequestException("Paste the e-mail first");
      head = parsePastedEmail(b.text);
      chain = parseChainHeaders(b.text) && head.subject ? chainFromHeaders(b.text, head.subject) : null;
    }
    const ex = extractRfq(head.body);
    const mail = head.senderEmail;
    const contact = mail ? await this.prisma.contact.findFirst({ where: { tenantId: u.tenantId as string, OR: [{ email: { equals: mail, mode: "insensitive" } }, { altEmail: { equals: mail, mode: "insensitive" } }], company: { type: { not: "VENDOR" }, archivedAt: null } }, orderBy: { status: "asc" }, select: { id: true, name: true, phone: true, company: { select: { id: true, name: true } } } }) : null;
    const [master, segments] = await Promise.all([this.master.rows(u.tenantId as string, { active: true, list: { in: ["industries", "languages", "methodologies", "audiences", "genders"] } }, u), this.seg.choices(u.tenantId as string, contact?.company.id ?? null)]);
    const list = (k: string) => master.filter((m) => m.list === k).map((m) => m.value);
    const more = requestDetails(head.body, ex, { industries: list("industries"), languages: list("languages"), methodologies: list("methodologies"), audiences: list("audiences"), genders: list("genders"), segments });
    return { ...head, chain, attachments, skipped, client: contact?.company ?? null, contactId: contact?.id ?? null, contactPhone: contact?.phone ?? more.phone, countries: ex.countries.map((c) => c.value), sampleSize: ex.sampleSize?.value ?? null, loi: ex.loiMinutes?.value ?? null, ir: ex.incidenceRate?.value ?? null, audience: ex.audience?.value ?? null, age: ex.ageRange?.value ?? null, category: ex.category?.value ?? null, ...more, conflicts: ex.conflicts, missing: ex.missing.filter((m) => !(m === "sample size" && Object.keys(more.countrySamples).length) && !(m === "audience" && more.segment)) };
  }

  dupInput(b: Partial<RfqInput>): DupInput {
    return { title: b.title ?? "", clientId: b.clientId, clientEmail: b.contactEmail ?? b.senderEmail, textHash: textHash(b.sourceText), countries: b.countries ?? [], sampleSize: b.spec?.sampleSize, dueAt: b.dueAt };
  }

  private async checkRefs(u: AuthUser, b: Partial<RfqInput>) {
    if (b.clientId && !(await this.prisma.company.findFirst({ where: { id: b.clientId, tenantId: u.tenantId as string } }))) throw new BadRequestException("Client not found");
  }

  data(b: Partial<RfqInput>) {
    const { source: _s, extracted: _e, spec, attachmentIds: _a, chain: _c, ...rest } = b;
    return { ...rest, ...(spec ? { spec: spec as object } : {}), ...(b.sourceText !== undefined ? { textHash: textHash(b.sourceText) } : {}) };
  }

  /** Every new RFQ made in the app: typed in, pasted, imported or taken from the inbox. */
  async create(u: AuthUser, b: RfqInput, o: { confirmDuplicate: boolean; quiet?: boolean; bid?: (tx: Prisma.TransactionClient, r: Rfq) => Promise<void> }) {
    const tenantId = u.tenantId as string;
    await this.checkRefs(u, b);
    const attachmentIds = await this.files.ownIds(u, "rfq", b.attachmentIds);
    const r = await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, tenantId);
      const dups = await this.duplicates(u, this.dupInput(b), undefined, tx);
      if (dups.length && !o.confirmDuplicate) {
        const d = dups[0];
        throw new BadRequestException({ message: `This looks like ${d.ref}${d.title ? ` "${d.title}"` : ""}${d.owner ? `, handled by ${d.owner}` : ""}`, duplicate: { id: d.id, ref: d.ref, title: d.title }, duplicates: dups });
      }
      const dupId = dups.length ? (await tx.rfq.findUnique({ where: { tenantId_ref: { tenantId, ref: dups[0].ref } }, select: { id: true } }))?.id : null;
      return this.write(tx, u, b, { attachmentIds, duplicateOf: dupId, bid: o.bid });
    }, { timeout: 20_000 });
    await this.announce(u, r, o.quiet);
    return r;
  }

  /** One at a time per organisation, so that two people entering the same request at once are both checked. */
  lock(tx: Prisma.TransactionClient, tenantId: string) { return tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`rfq-create:${tenantId}`}))`; }

  /** Stores one request inside a transaction that holds the lock and has checked for duplicates. Call `announce` after it was committed. */
  async write(tx: Prisma.TransactionClient, u: AuthUser, b: RfqInput, o: { attachmentIds?: string[]; duplicateOf?: string | null; bid?: (tx: Prisma.TransactionClient, r: Rfq) => Promise<void> } = {}) {
    const tenantId = u.tenantId as string;
    const ex = b.sourceText ? extractRfq(b.sourceText) : null;
    const extracted = ex ? { ...ex, ...(b.extracted ?? {}) } : b.extracted ?? {};
    if (!b.countries?.length && ex?.countries?.length) b.countries = ex.countries.map((c) => c.value);
    // Whoever writes the bid straight away is its owner; other requests wait to be assigned.
    const mine = u.level === "member" || !!o.bid;
    const relationshipOwnerId = await ownerForNew(tx, tenantId, b.relationshipOwnerId, b.clientId);
    const ref = await nextRef(tx, tenantId, "bid", "BID");
    const made = await tx.rfq.create({
      data: {
        ...this.data(b), relationshipOwnerId, title: b.title, tenantId, ref, source: b.source, extracted: extracted as object, ownerId: u.id, createdById: u.id, workspaceId: u.workspaceId, attachmentIds: o.attachmentIds ?? [],
        assigneeId: mine ? u.id : null, assignedAt: mine ? new Date() : null, stage: mine ? "REQUIREMENT_ANALYSIS" : "REGISTERED", status: mine ? "IN_PROGRESS" : "NEW", duplicateOf: o.duplicateOf ?? null,
      },
    });
    if (b.chain) await this.chains.add(tx, { tenantId, rfqId: made.id, clientId: made.clientId, createdById: u.id }, b.chain);
    await openRfq(tx, made, u.id, b.source === "PASTE" || b.source === "EMAIL" ? "Transferred from an e-mail" : b.source === "UPLOAD" ? "Imported from a file" : "Entered by hand");
    await o.bid?.(tx, made);
    return made;
  }

  /** What follows after a request was stored: the log, workflows and, unless `quiet`, the notification. */
  async announce(u: AuthUser, r: Rfq, quiet?: boolean) {
    const tenantId = r.tenantId;
    await this.audit.log(u, "rfq.created", { entityType: "rfq", entityId: r.id, details: { ref: r.ref, title: r.title, source: r.source, duplicateOf: r.duplicateOf ?? undefined } });
    void this.workflows.emit(tenantId, "rfq.created", { rfqId: r.id });
    if (r.relationshipOwnerId) await this.news.tell(tenantId, "attributed", [r.relationshipOwnerId], `${r.ref} ${r.title} was attributed to {name}`, { except: u.id, link: `/rfqs/${r.id}`, teamId: r.workspaceId });
    if (!quiet) await this.notify.send((await this.managers(tenantId, u.workspaceId)).filter((x) => x !== u.id), { category: "rfq_received", type: "rfq.received", params: { ref: r.ref, title: r.title }, link: `/rfqs/${r.id}`, tenantId });
  }

  /** The people who run bidding for a team: the Admins who look after it and the Super Admins. */
  async managers(tenantId: string, workspaceId: string | null | undefined) {
    return [...new Set([...(await this.notify.superAdmins(tenantId)), ...(await teamAdmins(this.prisma, tenantId, workspaceId))])];
  }

  async load(u: AuthUser, id: string) {
    const r = await this.prisma.rfq.findFirst({ where: await rfqWhere(this.prisma, u, { id }) });
    if (!r) throw new NotFoundException("Bid not found");
    return r;
  }

  async update(u: AuthUser, id: string, b: Partial<RfqInput> & { version?: number; reason?: string }) {
    const r = await this.load(u, id);
    await this.checkRefs(u, b);
    const { version, reason, relationshipOwnerId: owner, ...fields } = b;
    const newOwner = owner && owner !== r.relationshipOwnerId ? owner : null;
    if (owner === null && r.relationshipOwnerId) throw new BadRequestException({ message: "Every bid needs a Business Relationship Owner", fields: [{ path: "relationshipOwnerId", message: "Required" }] });
    // Naming the first owner is part of editing. Changing the credit of somebody is a right of its own.
    if (newOwner && r.relationshipOwnerId && !can(u, "rp_ownership", "edit")) throw new ForbiddenException("You cannot change the Business Relationship Owner. Ask somebody who manages Business Ownership.");
    const clean = Object.fromEntries(Object.entries(this.data(fields)).filter(([, v]) => v !== undefined));
    // The client's deadline and the priority steer everyone's work, so changing them needs a reason once the RFQ is being worked on.
    if (fields.dueAt && +fields.dueAt !== +(r.dueAt ?? 0)) notBackdated(fields.dueAt, "The submission deadline");
    if (fields.receivedAt && fields.receivedAt < r.receivedAt) notBackdated(fields.receivedAt, "The received date");
    const sensitive = [fields.dueAt !== undefined && +(fields.dueAt ?? 0) !== +(r.dueAt ?? 0), fields.priority !== undefined && fields.priority !== r.priority];
    if (sensitive.some(Boolean) && r.assigneeId && !reason) throw new BadRequestException({ message: "Give a reason for changing the deadline or priority", fields: [{ path: "reason", message: "Required" }] });
    if (fields.priority !== undefined && fields.priority !== r.priority && u.level === "member") throw new ForbiddenException("An Admin sets the priority");
    if (fields.spec) clean.spec = { ...(r.spec as object), ...fields.spec };
    // A request with one bid is one thing for the people working on it, so both keep the same title, client, industry and deadline.
    const bids = await this.prisma.bid.findMany({ where: { rfqId: id, archivedAt: null }, select: { id: true, clientId: true, status: true } });
    const bid = bids.length === 1 ? bids[0] : null;
    const newClient = bid && fields.clientId && fields.clientId !== bid.clientId ? fields.clientId : null;
    if (newClient && !["draft", "under_analysis", "procurement_pending", "quotation_prepared"].includes(bid!.status)) throw new ConflictException("The client can no longer be changed: the quotation is approved, waiting for approval or sent.");
    const before = Object.fromEntries(Object.keys(clean).filter((k) => k !== "textHash").map((k) => [k, k === "sourceText" ? "(earlier text)" : (r as Record<string, unknown>)[k]]));
    const done = await this.prisma.rfq.updateMany({ where: { id, ...(version ? { version } : {}) }, data: { ...clean, ...(fields.extracted ? { extracted: fields.extracted as object } : {}), version: { increment: 1 } } });
    if (!done.count) throw new ConflictException("Someone else saved this bid in the meantime. Reload it, then make your change again.");
    if (newOwner) {
      const by = { id: u.id, name: u.name };
      await this.prisma.$transaction(async (tx): Promise<unknown> => (r.relationshipOwnerId ? changeCredit(tx, { tenantId: r.tenantId, type: "DEAL", id, shares: [{ ownerId: newOwner, share: 100 }], way: "CORRECTION", reason: reason ?? "Corrected while editing the bid", by }) : firstCredit(tx, r.tenantId, id, newOwner, by)));
      await this.audit.log(u, "ownership.changed", { entityType: "rfq", entityId: id, before: { owner: await this.news.nameOf(r.relationshipOwnerId) }, after: { owner: await this.news.nameOf(newOwner) }, details: { ref: r.ref, way: r.relationshipOwnerId ? "CORRECTION" : "FIRST" } });
      await this.news.tell(r.tenantId, "attributed", [newOwner], `${r.ref} ${r.title} was attributed to {name}`, { except: u.id, link: `/rfqs/${id}`, teamId: r.workspaceId });
    }
    // The client's mail was read in later: from now on we answer it, unless a chain exists already.
    if (fields.chain && !(await this.prisma.mailConversation.count({ where: { rfqId: id } }))) await this.prisma.$transaction((tx) => this.chains.add(tx, { tenantId: r.tenantId, rfqId: id, clientId: newClient ?? r.clientId, createdById: u.id }, fields.chain!));
    if (bid) {
      await this.prisma.bid.update({ where: { id: bid.id }, data: { title: fields.title, clientId: newClient ?? undefined, industry: fields.industry, dueAt: fields.dueAt } });
      if (newClient) await this.cardPrices.refresh(r.tenantId, bid.id);
      // People of the former client never stay on the e-mails of the bid.
      if (newClient) await this.prisma.bidRecipient.deleteMany({ where: { bidId: bid.id } });
      else if (fields.contactEmail !== undefined) { const now = await this.prisma.rfq.findUniqueOrThrow({ where: { id }, select: { contactName: true, contactEmail: true, contactPhone: true } }); await followContact(this.prisma, bid.id, r.tenantId, bid.clientId, now); }
    }
    await applyTat(this.prisma, id, u.id);
    const after = Object.fromEntries(Object.keys(before).map((k) => [k, k === "sourceText" ? "(updated)" : clean[k]]));
    await this.audit.log(u, "rfq.updated", { entityType: "rfq", entityId: id, before, after, details: { fields: Object.keys(before), reason } });
    if (sensitive.some(Boolean) && r.assigneeId && r.assigneeId !== u.id) await this.notify.send([r.assigneeId], { category: "deadline", type: sensitive[1] ? "rfq.priority" : "rfq.deadline", params: { ref: r.ref, reason }, link: `/rfqs/${id}`, tenantId: r.tenantId });
    return this.prisma.rfq.findUniqueOrThrow({ where: { id } });
  }

  async moveStage(u: AuthUser, id: string, to: RfqStage, note?: string) {
    const r = await this.load(u, id);
    await this.prisma.$transaction(async (tx) => {
      const same = await tx.rfq.updateMany({ where: { id, stage: r.stage }, data: { version: { increment: 1 } } });
      if (!same.count) throw new ConflictException("Someone just moved this bid. Reload and try again.");
      await setRfqStage(tx, id, r.stage, to, u.id, note);
    });
    await this.audit.log(u, "rfq.stage_changed", { entityType: "rfq", entityId: id, before: { stage: r.stage }, after: { stage: to }, details: { note } });
    if (TERMINAL_STAGES.includes(to)) {
      const to2 = [...(await this.managers(r.tenantId, r.workspaceId)), r.assigneeId ?? ""].filter((x) => x && x !== u.id);
      await this.notify.send(to2, { category: "bid_status", type: "rfq.closed", params: { ref: r.ref, stage: to.toLowerCase().replace("_", " "), reason: note }, link: `/rfqs/${id}`, tenantId: r.tenantId });
    }
    return this.prisma.rfq.findUniqueOrThrow({ where: { id } });
  }

  /** Checks that a person may receive work from this user. */
  async target(u: AuthUser, userId: string) {
    const t = await this.prisma.user.findFirst({ where: { id: userId, tenantId: u.tenantId as string, status: "ACTIVE", role: { not: "SUPER_ADMIN" } }, select: { id: true, name: true, workspaceId: true, workspace: { select: { archivedAt: true } } } });
    if (!t) throw new BadRequestException("That person is not active in your organisation");
    const scope = await workspaceScope(this.prisma, u);
    if (scope && userId !== u.id && !scope.includes(t.workspaceId ?? "")) throw new ForbiddenException("You can only assign to people in your own team");
    return { id: t.id, name: t.name, workspaceId: t.workspace && !t.workspace.archivedAt ? t.workspaceId : null };
  }

  async assign(u: AuthUser, id: string, userId: string, o: AssignInput) {
    const r = await this.load(u, id);
    if (TERMINAL_STAGES.includes(r.stage as RfqStage)) throw new ConflictException(`${r.ref} is closed`);
    const t = await this.target(u, userId);
    if (o.priority && !(PRIORITIES as readonly string[]).includes(o.priority)) throw new BadRequestException("Unknown priority");
    const res = await this.prisma.$transaction((tx) => assignOwner(tx, id, t, u.id, o));
    const moved = res.previous && res.previous !== t.id;
    await this.audit.log(u, moved ? "rfq.reassigned" : "rfq.assigned", { entityType: "rfq", entityId: id, before: { assigneeId: res.previous }, after: { assigneeId: t.id }, details: { to: t.name, deadline: o.deadline, priority: o.priority, reason: o.reason } });
    if (t.id !== u.id) await this.notify.send([t.id], { category: "rfq_assigned", type: "rfq.assigned", params: { ref: r.ref, title: r.title, deadline: o.deadline }, link: `/rfqs/${id}`, tenantId: r.tenantId });
    if (moved && res.previous !== u.id) await this.notify.send([res.previous as string], { category: "rfq_assigned", type: "rfq.moved", params: { ref: r.ref, to: t.name }, tenantId: r.tenantId });
    return t;
  }

  async remind(r: { id: string; ref: string; assigneeId: string | null; dueAt: Date | null; tenantId: string }, by: AuthUser) {
    if (r.assigneeId) await this.notify.send([r.assigneeId], { category: "deadline", type: "rfq.reminder", params: { ref: r.ref, from: by.name, dueAt: r.dueAt }, link: `/rfqs/${r.id}`, tenantId: r.tenantId, priority: "high" });
  }
}
