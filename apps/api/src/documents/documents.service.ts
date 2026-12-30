import { closedProblem, closedTenantIds } from "../common/organisation";
import { recordBidStatus, saveQuoteVersion, snapshotHash } from "../ops/flow";
import { backgroundJobs } from "../common/jobs";
import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { createHash, randomBytes } from "crypto";
import QRCode from "qrcode";
import {
  BID_CATEGORIES, DOCUMENT_TYPES, DEFAULT_PDF_THEME, canTransition, clientFacingQuote, countryByCode, nextOccurrence, pdfDesign, placeholderValues, renderBlocksHtml, renderBlocksText, renderSignatureHtml,
  resolveSignature, splitClosing, themeByKey, withIds, type Block, type BidStatus, type CompanyDetails, type QuoteResult, type QuoteSnapshot, type Recurrence, type SignatureCandidate, type SignatureData, type SignatureLayout,
  addressesOf, contactWithMail, mailKey,
  openPlaceholders,
} from "@sampbidx/core";
import { savedRecipients } from "../bids/recipients";
import { PrismaService } from "../common/prisma.service";
import { SubscriptionAccess } from "../subscription/access";
import { CatalogService } from "../common/catalog.service";
import { can, mayDo, type AuthUser } from "../common/context";
import { termsSettings } from "../terms/areas";
import { nextRef } from "../common/counters";
import { bidWhere } from "../common/scope";
import { ConversationsService } from "../followups/conversations";
import { SmtpService } from "../smtp/smtp.service";
import { AuditService } from "../common/audit.service";
import { NotifyService } from "../notifications/notify.service";

export { snapshotHash } from "../ops/flow";
import { wordLayout, writeWord } from "./word";
import { projectText, type ProjectText } from "./project";
import { logoBytes } from "./logo";
import { TermsEngine } from "../terms/engine.service";
import { DEFAULT_SECTIONS, SECTION_KEYS, drawPdf, type PdfLogos, type PdfOptions } from "./pdf";
const webOrigin = () => (process.env.WEB_ORIGIN ?? "http://localhost:3000").replace(/\/$/, "");
export interface SendJob { bidId: string; to: string[]; cc: string[]; bcc: string[]; subject: string; blocks: Block[]; visual: string; signatureId?: string | null; attachPdf: boolean; /** The terms PDF goes along unless somebody with the right to do so takes it off */ attachTerms?: boolean; documentType?: string; pdfTheme?: string; expectedHash?: string | null; kind?: string; purpose?: string | null; chain?: string | null; followUp?: object | null }

@Injectable()
export class DocumentsService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("Scheduler");
  private timer: NodeJS.Timeout | null = null;
  constructor(private prisma: PrismaService, private catalog: CatalogService, private smtp: SmtpService, private audit: AuditService, private notify: NotifyService, private subscription: SubscriptionAccess, private chains: ConversationsService, private terms: TermsEngine) {}

  onModuleInit() {
    if (!backgroundJobs()) return;
    this.timer = setInterval(() => this.runDue().catch((e) => this.log.warn(String(e))), 60_000);
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  /** Rebuilds a user's current permissions for background jobs (a scheduled send acts with its creator's rights at send time). */
  async actingUser(userId: string): Promise<AuthUser | null> {
    const u = await this.prisma.user.findUnique({ where: { id: userId }, include: { tenant: { include: { plan: true } }, workspace: true } });
    if (!u || u.status !== "ACTIVE" || !u.tenant || u.isPlatform) return null;
    if (closedProblem(u.tenant.status) || (await this.subscription.locked(u.tenant))) return null;
    return this.catalog.principal(u, { id: "background", stage: "FULL" });
  }

  /** The approved, unchanged, client-facing snapshot. Both e-mail and PDF are rendered from this. */
  async snapshot(u: AuthUser, bidId: string, preview = false) {
    const bid = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: bidId }), include: { countries: { orderBy: { country: "asc" } }, client: { include: { contacts: true } }, rfq: { select: { contactName: true, contactEmail: true, projectCategory: true, description: true, sourceText: true, spec: true } } } });
    if (!bid) throw new NotFoundException("Bid not found");
    const now = snapshotHash(bid.pricingInput, bid.pricingResult, bid.quoteDetails);
    // A preview shows the figures as they are now. Everything that leaves the house uses the approved ones.
    if (preview && !bid.pricingResult) throw new ConflictException("Add the price first");
    const snap = preview ? { result: bid.pricingResult as unknown as QuoteResult, hash: now } : (bid.approvedSnapshot as { result: QuoteResult; hash: string } | null);
    if (!snap) throw new ConflictException("The quotation must be approved first");
    if (snap.hash !== now) throw new ConflictException("The pricing changed after approval. It must be approved again.");
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: bid.tenantId } });
    const br = t.branding as { displayName?: string; logoUrl?: string; accent?: string } & CompanyDetails;
    // The person chosen on the bid is the one addressed; otherwise the main contact of the client.
    const asked = bid.rfq?.contactEmail?.toLowerCase();
    const active = bid.client.contacts.filter((c) => c.status !== "INACTIVE"), saved = asked ? contactWithMail(bid.client.contacts, [asked]) : undefined;
    // Somebody entered for this bid only is addressed by the name on the bid.
    const contact = saved ?? (asked && bid.rfq?.contactName ? { name: bid.rfq.contactName, email: asked } : undefined) ?? active.find((c) => c.isPrimary) ?? active[0];
    // Approved quotations keep the terms of their approval. A preview shows what fits now.
    const state = await this.terms.forBid(await this.terms.bid(bidId)), terms = state.clauses.filter((c) => c.on), full = state.settings.inProposal === "FULL";
    const s: QuoteSnapshot = {
      ref: bid.ref, title: bid.title, category: bid.category, categoryLabel: BID_CATEGORIES[bid.category as keyof typeof BID_CATEGORIES] ?? bid.category, currency: bid.currency,
      clientName: bid.client.name, contactName: contact?.name, companyName: br.displayName || t.name, clientLogoUrl: bid.client.logoUrl, companyLogoUrl: br.logoUrl ?? null,
      validUntil: bid.validUntil?.toISOString() ?? null, hash: snap.hash, senderName: u.name, senderEmail: u.email, contactEmail: contact?.email,
      company: { address: br.address, email: br.email, phone: br.phone, website: br.website, taxId: br.taxId },
      countries: bid.countries.map((c) => ({ country: c.country, countryName: countryByCode(c.country)?.name ?? c.country, values: c.values as Record<string, unknown> })),
      quote: clientFacingQuote(snap.result), terms: full || !terms.length ? terms.map((x) => ({ title: x.title, body: x.body })) : state.settings.inProposal === "NONE" ? [] : [{ title: "Summary", body: `${terms.map((x, i) => `${i + 1}. ${x.title}`).join("\n")}\n\nThe complete terms and conditions are in the separate document that comes with this quotation.` }], clientTerms: terms.find((x) => x.uploaded)?.body ?? null,
    };
    const text = projectText(bid, s.countries); s.facts = text.facts;
    // Two PDFs of the same prices can still say different things, for example after a change of the description or the terms.
    const contentHash = createHash("sha256").update(JSON.stringify([text, s.terms, s.countries, s.title, s.clientName, s.contactName, s.validUntil])).digest("hex");
    return { bid, snapshot: s, text, contentHash, brandAccent: br.accent ?? null, contacts: bid.client.contacts };
  }

  /** The PDF design the organisation chose as its standard. */
  async defaultTheme(tenantId: string) {
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } });
    return pdfDesign((t.settings as { pdfTheme?: string } | null)?.pdfTheme ?? DEFAULT_PDF_THEME).key;
  }

  async signatureHtml(tenantId: string, userId: string, clientId: string | null, overrideId?: string | null) {
    const rows = await this.prisma.template.findMany({ where: { tenantId, kind: "SIGNATURE", archivedAt: null } });
    const pick = resolveSignature(rows.map((r) => ({ ...r, scope: (r.scope ?? "USER") as SignatureCandidate["scope"] })), { userId, clientId, overrideId });
    if (!pick) return { id: null, html: "" };
    const row = rows.find((r) => r.id === pick.id)!;
    return { id: row.id, html: renderSignatureHtml(this.trackSig(row.id, row.signature as unknown as SignatureData), row.style as SignatureLayout, "#0F172A", webOrigin()) };
  }

  /** Banner links in signatures go through a click counter that only redirects to the stored URL. */
  private trackSig(id: string, d: SignatureData): SignatureData {
    return d?.bannerHref ? { ...d, bannerHref: `${webOrigin()}/api/public/sig/${id}/click` } : d;
  }

  async render(u: AuthUser, bidId: string, o: { blocks: Block[]; visual: string; signatureId?: string | null; /** Leaves out the client's terms below the signature */ plain?: boolean }) {
    const { bid, snapshot, brandAccent, contacts } = await this.snapshot(u, bidId);
    const sig = await this.signatureHtml(bid.tenantId, u.id, bid.clientId, o.signatureId);
    const latest = await this.prisma.quoteDocument.findFirst({ where: { bidId, snapshotHash: snapshot.hash ?? "" }, orderBy: { version: "desc" } });
    const qr = latest ? await QRCode.toDataURL(`${webOrigin()}/d/${latest.ref}`, { margin: 0, width: 160 }) : null;
    const note = o.plain ? null : snapshot.clientTerms;
    const ctx = { snapshot, theme: themeByKey(o.visual, brandAccent), signatureHtml: sig.html, qrDataUrl: qr, absoluteBase: webOrigin(), note };
    return { bid, snapshot, contacts, html: renderBlocksHtml(o.blocks, ctx), text: renderBlocksText(o.blocks, ctx) + (sig.html ? `\n\n--\n${u.name}` : "") + (note ? `\n\nNote: Terms and conditions\n${note}` : ""), signatureId: sig.id, latestDocument: latest, values: placeholderValues(snapshot, ctx.theme) };
  }

  // ---------------------------------------------------------------- PDF
  async generate(u: AuthUser, bidId: string, o: PdfOptions) {
    if (!DOCUMENT_TYPES[o.type]) throw new BadRequestException("Unknown document type");
    const { bid, snapshot, text, contentHash } = await this.snapshot(u, bidId);
    const version = (await this.prisma.quoteDocument.count({ where: { bidId } })) + 1;
    const ref = `${await this.prisma.$transaction((tx) => nextRef(tx, bid.tenantId, "quote_document", "DOC"))}-${randomBytes(3).toString("hex").toUpperCase()}`;
    const filled = this.content(o, text, (bid.approvedSnapshot as { details?: Record<string, string> } | null)?.details);
    const sections = filled.sections as string[];
    const pdf = await drawPdf(snapshot, filled, { ref, version, origin: webOrigin(), issued: new Date() }, await this.logos(bid.tenantId, snapshot));
    const name = `${bid.ref} ${DOCUMENT_TYPES[o.type]} v${version}.pdf`;
    const att = await this.prisma.attachment.create({ data: { tenantId: bid.tenantId, ownerId: u.id, scope: "documents", name, mime: "application/pdf", size: pdf.length, data: new Uint8Array(pdf) } });
    const doc = await this.prisma.quoteDocument.create({ data: { tenantId: bid.tenantId, bidId, ref, type: o.type, theme: pdfDesign(o.theme).key, layout: o.layout, version, snapshotHash: snapshot.hash ?? "", contentHash, attachmentId: att.id, sections, createdById: u.id } });
    await this.audit.log(u, "document.generated", { entityType: "Bid", entityId: bidId, details: { ref, type: o.type, version, hash: snapshot.hash } });
    return { ...doc, name, size: pdf.length };
  }

  /** The text of a PDF: what the person typed for it, otherwise what is written on the bid. */
  private content(o: PdfOptions, text: ProjectText, details?: Record<string, string> | null): PdfOptions {
    const sections = (o.sections?.length ? o.sections : [...DEFAULT_SECTIONS]).filter((s) => (SECTION_KEYS as readonly string[]).includes(s));
    // Scope, timeline and conditions written on the bid fill the matching PDF sections unless the person typed something else here.
    const d: Record<string, string | undefined> = details ?? {};
    const join2 = (rows: [string, string | undefined][]) => rows.filter(([, v]) => v?.trim()).map(([k, v]) => `${k}: ${v}`).join("\n") || undefined;
    return { ...o, sections, summary: o.summary, scope: d.scope || text.scope, description: text.description, requirements: text.requirements, timeline: o.timeline || d.timeline, deliverables: o.deliverables || join2([["Methodology", d.methodology], ["Country coverage", d.coverage]]), assumptions: o.assumptions || join2([["Payment terms", d.paymentTerms], ["Commercial conditions", d.conditions]]), remarks: o.remarks || d.notes };
  }

  /** The quotation as the client will get it, drawn from the present figures. Nothing is stored and no document number is used. */
  async previewPdf(u: AuthUser, bidId: string, theme?: string) {
    const { bid, snapshot, text } = await this.snapshot(u, bidId, true);
    const o = this.content({ type: "QUOTATION", layout: "detailed", theme: theme ?? (await this.defaultTheme(bid.tenantId)) }, text, bid.quoteDetails as Record<string, string> | null);
    return drawPdf(snapshot, o, { ref: "", version: 0, preview: true, origin: webOrigin(), issued: new Date() }, await this.logos(bid.tenantId, snapshot));
  }

  /** The same quotation as a file to keep or to work on: a PDF, or a Word document with the layout of the PDF. Until it is approved it is marked as a preview. */
  async download(u: AuthUser, bidId: string, format: "pdf" | "docx", theme?: string) {
    const { bid, snapshot, text } = await this.snapshot(u, bidId, true); const design = pdfDesign(theme ?? (await this.defaultTheme(bid.tenantId))).key;
    const approved = (bid.approvedSnapshot as { hash?: string } | null)?.hash === snapshot.hash; const name = `${bid.ref} Quotation${approved ? "" : " preview"}.${format}`;
    if (format === "pdf" && approved) return { name, data: Buffer.from((await this.quotationPdf(u, bidId, bid.tenantId, snapshot.hash ?? "", design)).data) };
    const o = this.content({ type: "QUOTATION", layout: "detailed", theme: design }, text, bid.quoteDetails as Record<string, string> | null);
    const layout = format === "docx" ? wordLayout(approved) : undefined;
    const pdf = await drawPdf(snapshot, o, { ref: "", version: 0, preview: true, origin: webOrigin(), issued: new Date() }, await this.logos(bid.tenantId, snapshot), layout);
    await this.audit.log(u, "document.downloaded", { entityType: "Bid", entityId: bidId, details: { format, approved, hash: snapshot.hash } });
    return { name, data: layout ? await writeWord(layout, { theme: design, title: `Quotation ${bid.ref}`, author: snapshot.companyName }) : pdf };
  }

  /** The two logos of a PDF. Only pictures uploaded here are used: the server never loads a picture from another address. */
  private async logos(tenantId: string, s: QuoteSnapshot): Promise<PdfLogos> {
    const [company, client] = await Promise.all([s.companyLogoUrl, s.clientLogoUrl].map((u) => logoBytes(this.prisma, tenantId, u)));
    return { company, client };
  }

  /** The newest PDF of the approved figures in this design; a new one is made when there is none. Without a design the newest PDF of any design counts. */
  async quotationPdf(u: AuthUser, bidId: string, tenantId: string, hash: string, theme?: string | null, type = "QUOTATION") {
    const { contentHash } = await this.snapshot(u, bidId);
    let doc = await this.prisma.quoteDocument.findFirst({ where: { bidId, snapshotHash: hash, type, ...(theme ? { theme } : {}), OR: [{ contentHash: null }, { contentHash }] }, orderBy: { version: "desc" } });
    doc ??= await this.generate(u, bidId, { type, theme: theme ?? (await this.defaultTheme(tenantId)), layout: "detailed" });
    return this.prisma.attachment.findUniqueOrThrow({ where: { id: doc.attachmentId } });
  }

  /** The PDF of the approved figures for any other e-mail that names the price. */
  async approvedPdf(u: AuthUser, bidId: string) {
    if (!can(u, "view_selling")) throw new BadRequestException("Attaching the quotation needs access to selling prices");
    const { bid, snapshot } = await this.snapshot(u, bidId); return this.quotationPdf(u, bidId, bid.tenantId, snapshot.hash ?? "");
  }

  /** A follow-up letter with the approved price table between the text and the closing. */
  async renderLetter(u: AuthUser, bidId: string, body: string, visual?: string) {
    const { main, closing } = splitClosing(body);
    const sig = await this.signatureHtml(u.tenantId as string, u.id, null);
    // An organisation signature already names the sender, so only the first line of the closing is kept.
    const end = sig.html ? closing.split("\n")[0] : closing;
    const r = await this.render(u, bidId, { blocks: withIds([{ type: "paragraph", text: main }, { type: "quote_tables" }, ...(end ? [{ type: "paragraph" as const, text: end }] : []), { type: "signature" }]), visual: visual ?? "modern_corporate", plain: true });
    return { html: r.html, text: r.text, hash: r.snapshot.hash ?? "" };
  }

  // ---------------------------------------------------------------- sending
  /** Revalidates everything right before sending and sends with the e-mail table and PDF from the same snapshot. */
  async sendQuotation(u: AuthUser, job: SendJob) {
    if (!can(u, "mailer", "edit") || !can(u, "view_selling")) throw new BadRequestException("You no longer have permission to send quotations");
    const { bid, snapshot, contacts } = await this.snapshot(u, job.bidId);
    if (!["approved", "scheduled", "quotation_sent", "awaiting_response", "negotiation"].includes(bid.status)) throw new ConflictException(`A ${bid.status.replace(/_/g, " ")} quotation cannot be sent`);
    if (job.expectedHash && job.expectedHash !== snapshot.hash) throw new ConflictException("The quotation changed after this e-mail was scheduled. Review and schedule it again.");
    if (bid.validUntil && bid.validUntil < new Date()) throw new ConflictException("The quotation validity has expired");
    const all = [...job.to, ...job.cc, ...job.bcc].map((e) => e.toLowerCase());
    const suppressed = await this.prisma.suppression.findMany({ where: { tenantId: bid.tenantId, email: { in: all } } });
    if (suppressed.length) throw new ConflictException(`These addresses must not be e-mailed: ${suppressed.map((s) => s.email).join(", ")}`);
    // Saved contacts, and the people somebody with the right to do so put on the e-mails of this bid. Whoever may add contacts may also write to a typed address, as on the bid itself.
    const chosen = await savedRecipients(this.prisma, job.bidId);
    const known = new Set([...contacts.flatMap((c) => [c.email, c.altEmail]), ...(chosen ? Object.values(addressesOf(chosen)).flat() : [])].map(mailKey).filter(Boolean));
    const unknown = job.to.filter((e) => !known.has(e.toLowerCase()));
    if (unknown.length && !mayDo(u, "client_contacts", "create") && !can(u, "mailer", "full")) throw new BadRequestException(`Only the client's contacts can receive this quotation: ${unknown.join(", ")}`);
    const r = await this.render(u, job.bidId, { blocks: job.blocks, visual: job.visual, signatureId: job.signatureId });
    const open = openPlaceholders([job.subject, ...job.blocks.flatMap((b) => [b.text, b.label, b.href])], r.values);
    if (open.length) throw new BadRequestException({ message: `These placeholders have no value: ${open.map((k) => `{{${k}}}`).join(", ")}. Fill them in or remove them.`, missing: open });
    const attIds: string[] = [];
    if (job.attachPdf) {
      const f = await this.quotationPdf(u, job.bidId, bid.tenantId, snapshot.hash ?? "", job.pdfTheme, job.documentType);
      attIds.push(f.id);
    }
    const purpose = job.purpose ?? ((await this.prisma.emailLog.count({ where: { tenantId: bid.tenantId, bidId: bid.id, kind: { in: ["QUOTATION", "SCHEDULED_QUOTATION"] }, status: { in: ["SENT", "DELIVERED", "BOUNCED"] } } })) && bid.revision > 1 ? "REVISED_QUOTATION" : "QUOTATION");
    // The terms go with every mail the organisation chose for it. Leaving them out is a right of its own, and it is written down.
    const settings = await termsSettings(this.prisma, bid.tenantId), withTerms = settings.attachFor.includes(purpose);
    if (withTerms && job.attachTerms === false && !(settings.mayRemove && mayDo(u, "terms", "manage"))) throw new BadRequestException("The terms and conditions go with every quotation. You cannot leave them out.");
    const terms = withTerms && job.attachTerms !== false ? await this.terms.document(u, bid.id) : null;
    if (terms) attIds.push(terms.file.id);
    // In the client's own chain the subject stays theirs: mail programs split a chain when the subject changes.
    const chain = job.chain === "new" ? null : await this.chains.active(bid);
    if (chain) await this.chains.refuseVendors(bid.tenantId, all);
    const res = await this.smtp.send(bid.tenantId, u.id, { to: job.to, cc: job.cc, bcc: job.bcc, subject: chain ? this.chains.subject(chain) : job.subject, html: r.html, text: r.text }, { kind: job.kind ?? "QUOTATION", bidId: job.bidId, attachmentIds: attIds, purpose, conversationId: chain?.id ?? null, followUp: job.followUp ?? null });
    await this.audit.log(u, res.ok ? "bid.quotation_emailed" : "bid.quotation_email_failed", { entityType: "bid", entityId: job.bidId, details: { to: job.to.length, hash: snapshot.hash, pdf: job.attachPdf, terms: terms?.document.ref ?? (withTerms ? "left out" : null), error: res.ok ? undefined : res.error } });
    if (!res.ok) {
      // The sender is told that it was not sent and tries again, so it must not go out later by itself as well.
      if (res.queued) await this.smtp.withdraw(res.log.id);
      await this.notify.send([u.id, ...(await this.notify.superAdmins(bid.tenantId))], { category: "smtp_failure", type: "smtp.failure", params: { error: res.error }, link: `/bids/${job.bidId}`, tenantId: bid.tenantId });
      throw new BadRequestException(res.error);
    }
    await this.prisma.quotationDraft.deleteMany({ where: { bidId: bid.id } });
    if (canTransition(bid.status as BidStatus, "quotation_sent")) {
      await this.prisma.$transaction(async (tx) => {
        await tx.bid.update({ where: { id: bid.id }, data: { status: "quotation_sent" } });
        await recordBidStatus(tx, { bidId: bid.id, from: bid.status, to: "quotation_sent", byId: u.id, note: `E-mailed to ${job.to.join(", ")}` });
        await tx.bidSubmission.create({ data: { tenantId: bid.tenantId, bidId: bid.id, revision: bid.revision, method: "EMAIL", submittedAt: new Date(), submittedById: u.id, recipient: job.to.join(", ").slice(0, 300), confirmationRef: res.log.messageId?.slice(0, 200), snapshotHash: snapshot.hash ?? "" } });
        await saveQuoteVersion(tx, bid.id, "SUBMITTED", u.id, snapshot.hash ?? "", (bid.approvedSnapshot as { terms?: object }).terms);
      });
    }
    return { ok: true, messageId: res.log.messageId, hash: snapshot.hash };
  }

  /** Every minute: sends due scheduled e-mails after revalidation. Changed or unapproved quotations are blocked, never sent. */
  async runDue(now = new Date()) {
    const due = await this.prisma.scheduledSend.findMany({ where: { tenantId: { notIn: await closedTenantIds(this.prisma, "scheduling") }, status: "SCHEDULED", sendAt: { lte: now } }, take: 50, orderBy: { sendAt: "asc" } });
    const resting = new Set((await this.prisma.bid.findMany({ where: { id: { in: due.map((j) => j.bidId) }, archivedAt: { not: null } }, select: { id: true } })).map((b) => b.id));
    for (const j of due) {
      // Archived in the meantime: waits until the bid is restored and somebody switches it on again.
      if (resting.has(j.bidId)) { await this.prisma.scheduledSend.updateMany({ where: { id: j.id, status: "SCHEDULED" }, data: { status: "PAUSED", lastError: "The bid was archived" } }); continue; }
      const claimed = await this.prisma.scheduledSend.updateMany({ where: { id: j.id, status: "SCHEDULED" }, data: { status: "SENDING", attempts: { increment: 1 } } });
      if (!claimed.count) continue;
      const history = (j.history as object[]) ?? [];
      const u = await this.actingUser(j.createdById);
      try {
        if (!u) throw new ConflictException("The person who scheduled this can no longer send it");
        await this.sendQuotation(u, { bidId: j.bidId, to: j.to, cc: j.cc, bcc: j.bcc, subject: j.subject, blocks: j.blocks as unknown as Block[], visual: j.visual, signatureId: j.signatureId, attachPdf: j.attachPdf, attachTerms: j.attachTerms, documentType: j.documentType, pdfTheme: j.pdfTheme, expectedHash: j.snapshotHash, kind: "SCHEDULED_QUOTATION", chain: j.chain, followUp: j.followUp as object | null });
        const next = nextOccurrence(j.sendAt, j.recurrence as Recurrence, j.occurrences + 1);
        await this.prisma.scheduledSend.update({ where: { id: j.id }, data: { status: next ? "SCHEDULED" : "SENT", sentAt: new Date(), occurrences: { increment: 1 }, sendAt: next ?? j.sendAt, lastError: null, history: [...history, { at: new Date(), event: "sent" }] as object } });
      } catch (e) {
        const msg = (e as Error).message;
        const blocked = e instanceof ConflictException || e instanceof NotFoundException;
        const retry = !blocked && j.attempts + 1 < 3;
        await this.prisma.scheduledSend.update({ where: { id: j.id }, data: { status: blocked ? "BLOCKED" : retry ? "SCHEDULED" : "FAILED", lastError: msg, sendAt: retry ? new Date(Date.now() + 10 * 60_000) : j.sendAt, history: [...history, { at: new Date(), event: blocked ? "blocked" : retry ? "retry" : "failed", error: msg }] as object } });
        await this.notify.send([j.createdById], { category: "smtp_failure", type: "smtp.failure", params: { error: `${j.subject}: ${msg}` }, link: `/schedule`, tenantId: j.tenantId }).catch(() => undefined);
      }
    }
    return due.length;
  }
}
