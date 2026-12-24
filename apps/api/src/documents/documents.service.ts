import { recordBidStatus, saveQuoteVersion, snapshotHash } from "../ops/flow";
import { backgroundJobs } from "../common/jobs";
import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { createHash, randomBytes } from "crypto";
import { join } from "path";
import PDFDocument from "pdfkit";
import QRCode from "qrcode";
import {
  BID_CATEGORIES, DOCUMENT_TYPES, PDF_THEMES, canTransition, clientFacingQuote, countryByCode, effectiveAccess, nextOccurrence, quoteTables, renderBlocksHtml, renderBlocksText, renderSignatureHtml,
  resolveSignature, termsCategoriesFor, themeByKey, type Block, type BidStatus, type QuoteResult, type QuoteSnapshot, type Recurrence, type SignatureCandidate, type SignatureData, type SignatureLayout, type WorkspaceGrants,
} from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { SubscriptionAccess } from "../subscription/access";
import { CatalogService } from "../common/catalog.service";
import { can, type AuthUser } from "../common/context";
import { nextRef } from "../common/counters";
import { bidWhere } from "../common/scope";
import { SmtpService } from "../smtp/smtp.service";
import { AuditService } from "../common/audit.service";
import { NotifyService } from "../notifications/notify.service";

export { snapshotHash } from "../ops/flow";
const FONTS = join(__dirname, "..", "..", "assets", "fonts");
const webOrigin = () => (process.env.WEB_ORIGIN ?? "http://localhost:3000").replace(/\/$/, "");
export const SECTION_KEYS = ["cover", "client", "summary", "requirements", "quotation", "country_breakdown", "commercial", "timeline", "deliverables", "assumptions", "terms", "validity", "acceptance", "contact", "qr"] as const;

export interface PdfOptions { type: string; theme: string; layout: "compact" | "detailed" | "country_wise"; sections?: string[]; summary?: string; timeline?: string; deliverables?: string; assumptions?: string }
export interface SendJob { bidId: string; to: string[]; cc: string[]; bcc: string[]; subject: string; blocks: Block[]; visual: string; signatureId?: string | null; attachPdf: boolean; documentType?: string; pdfTheme?: string; expectedHash?: string | null; kind?: string }

@Injectable()
export class DocumentsService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("Scheduler");
  private timer: NodeJS.Timeout | null = null;
  constructor(private prisma: PrismaService, private catalog: CatalogService, private smtp: SmtpService, private audit: AuditService, private notify: NotifyService, private subscription: SubscriptionAccess) {}

  onModuleInit() {
    if (!backgroundJobs()) return;
    this.timer = setInterval(() => this.runDue().catch((e) => this.log.warn(String(e))), 60_000);
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  /** Rebuilds a user's current permissions for background jobs (a scheduled send acts with its creator's rights at send time). */
  async actingUser(userId: string): Promise<AuthUser | null> {
    const u = await this.prisma.user.findUnique({ where: { id: userId }, include: { tenant: { include: { plan: true } }, workspace: true } });
    if (!u || u.status !== "ACTIVE" || !u.tenant || u.isPlatform) return null;
    const t = u.tenant;
    const now = new Date();
    if (t.status === "SUSPENDED" || t.status === "INACTIVE" || (t.validUntil && t.validUntil < now && (await this.subscription.locked(t, now)))) return null;
    const level = u.tenantRole === "SUPER_ADMIN" ? "super" : u.workspace && !u.workspace.archivedAt ? (u.workspace.type === "MANAGER" ? "manager" : "executive") : null;
    if (!level) return null;
    const access = effectiveAccess(await this.catalog.features(), this.catalog.allocation(t), level === "super" ? null : { level, grants: (u.workspace?.grants ?? {}) as unknown as WorkspaceGrants });
    return { id: u.id, email: u.email, name: u.name, tenantId: u.tenantId, isPlatform: false, platformRole: null, level, workspaceId: u.workspaceId, access, sessionId: "background", stage: "FULL" };
  }

  /** The approved, unchanged, client-facing snapshot. Both e-mail and PDF are rendered from this. */
  async snapshot(u: AuthUser, bidId: string) {
    const bid = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: bidId }), include: { countries: { orderBy: { country: "asc" } }, client: { include: { contacts: true } } } });
    if (!bid) throw new NotFoundException("Bid not found");
    const snap = bid.approvedSnapshot as { result: QuoteResult; hash: string; approvedAt: string } | null;
    if (!snap) throw new ConflictException("The quotation must be approved first");
    if (snap.hash !== snapshotHash(bid.pricingInput, bid.pricingResult, bid.quoteDetails)) throw new ConflictException("The pricing changed after approval. It must be approved again.");
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: bid.tenantId } });
    const br = t.branding as { displayName?: string; logoUrl?: string; accent?: string };
    const contact = bid.client.contacts.find((c) => c.isPrimary) ?? bid.client.contacts[0];
    const terms = await this.applicableTerms(bid.tenantId, bid.category, bid.clientId);
    const s: QuoteSnapshot = {
      ref: bid.ref, title: bid.title, category: bid.category, categoryLabel: BID_CATEGORIES[bid.category as keyof typeof BID_CATEGORIES] ?? bid.category, currency: bid.currency,
      clientName: bid.client.name, contactName: contact?.name, companyName: br.displayName || t.name, clientLogoUrl: bid.client.logoUrl, companyLogoUrl: br.logoUrl ?? null,
      validUntil: bid.validUntil?.toISOString() ?? null, hash: snap.hash, senderName: u.name,
      countries: bid.countries.map((c) => ({ country: c.country, countryName: countryByCode(c.country)?.name ?? c.country, values: c.values as Record<string, unknown> })),
      quote: clientFacingQuote(snap.result), terms: terms.map((x) => ({ title: x.title, body: x.body })),
    };
    return { bid, snapshot: s, brandAccent: br.accent ?? null, contacts: bid.client.contacts };
  }

  async applicableTerms(tenantId: string, category: string, clientId: string | null) {
    const now = new Date();
    const rows = await this.prisma.termsDoc.findMany({ where: { tenantId, status: "APPROVED", archivedAt: null, category: { in: [...termsCategoriesFor(category), ...(clientId ? ["client"] : [])] }, OR: [{ effectiveFrom: null }, { effectiveFrom: { lte: now } }], AND: [{ OR: [{ effectiveTo: null }, { effectiveTo: { gte: now } }] }] }, orderBy: [{ category: "asc" }, { sortOrder: "asc" }] });
    // Client-specific clauses replace a general clause with the same title
    const client = rows.filter((r) => r.clientId === clientId && clientId);
    const general = rows.filter((r) => !r.clientId && !client.some((c) => c.title.toLowerCase() === r.title.toLowerCase()));
    return [...general, ...client];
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

  async render(u: AuthUser, bidId: string, o: { blocks: Block[]; visual: string; signatureId?: string | null }) {
    const { bid, snapshot, brandAccent, contacts } = await this.snapshot(u, bidId);
    const sig = await this.signatureHtml(bid.tenantId, u.id, bid.clientId, o.signatureId);
    const latest = await this.prisma.quoteDocument.findFirst({ where: { bidId, snapshotHash: snapshot.hash ?? "" }, orderBy: { version: "desc" } });
    const qr = latest ? await QRCode.toDataURL(`${webOrigin()}/d/${latest.ref}`, { margin: 0, width: 160 }) : null;
    const ctx = { snapshot, theme: themeByKey(o.visual, brandAccent), signatureHtml: sig.html, qrDataUrl: qr, absoluteBase: webOrigin() };
    return { bid, snapshot, contacts, html: renderBlocksHtml(o.blocks, ctx), text: renderBlocksText(o.blocks, ctx) + (sig.html ? `\n\n--\n${u.name}` : ""), signatureId: sig.id, latestDocument: latest };
  }

  // ---------------------------------------------------------------- PDF
  async generate(u: AuthUser, bidId: string, o: PdfOptions) {
    if (!DOCUMENT_TYPES[o.type]) throw new BadRequestException("Unknown document type");
    const { bid, snapshot, brandAccent } = await this.snapshot(u, bidId);
    const version = (await this.prisma.quoteDocument.count({ where: { bidId } })) + 1;
    const ref = `${await this.prisma.$transaction((tx) => nextRef(tx, bid.tenantId, "quote_document", "DOC"))}-${randomBytes(3).toString("hex").toUpperCase()}`;
    const sections = (o.sections?.length ? o.sections : [...SECTION_KEYS]).filter((s) => (SECTION_KEYS as readonly string[]).includes(s));
    // Scope, timeline and conditions written on the bid fill the matching PDF sections unless the person typed something else here.
    const d = ((bid.approvedSnapshot as { details?: Record<string, string> } | null)?.details ?? {}) as Record<string, string | undefined>;
    const join2 = (rows: [string, string | undefined][]) => rows.filter(([, v]) => v?.trim()).map(([k, v]) => `${k}: ${v}`).join("\n") || undefined;
    const filled: PdfOptions = { ...o, sections, summary: o.summary || d.scope, timeline: o.timeline || d.timeline, deliverables: o.deliverables || join2([["Methodology", d.methodology], ["Country coverage", d.coverage]]), assumptions: o.assumptions || join2([["Payment terms", d.paymentTerms], ["Commercial conditions", d.conditions], ["Notes", d.notes]]) };
    const pdf = await this.pdf(snapshot, filled, ref, version, brandAccent);
    const name = `${bid.ref} ${DOCUMENT_TYPES[o.type]} v${version}.pdf`;
    const att = await this.prisma.attachment.create({ data: { tenantId: bid.tenantId, ownerId: u.id, scope: "documents", name, mime: "application/pdf", size: pdf.length, data: new Uint8Array(pdf) } });
    const doc = await this.prisma.quoteDocument.create({ data: { tenantId: bid.tenantId, bidId, ref, type: o.type, theme: o.theme, layout: o.layout, version, snapshotHash: snapshot.hash ?? "", attachmentId: att.id, sections, createdById: u.id } });
    await this.audit.log(u, "document.generated", { entityType: "Bid", entityId: bidId, details: { ref, type: o.type, version, hash: snapshot.hash } });
    return { ...doc, name, size: pdf.length };
  }

  async pdf(s: QuoteSnapshot, o: PdfOptions, ref: string, version: number, brandAccent: string | null): Promise<Buffer> {
    const pdfTheme = PDF_THEMES.find((p) => p.key === o.theme) ?? PDF_THEMES[2];
    const t = themeByKey(pdfTheme.style, brandAccent);
    const has = (k: string) => ((o.sections ?? SECTION_KEYS) as readonly string[]).includes(k);
    const doc = new PDFDocument({ size: "A4", margin: 50, bufferPages: true, info: { Title: `${DOCUMENT_TYPES[o.type]} ${s.ref}`, Author: s.companyName, Subject: s.title } });
    doc.registerFont("body", join(FONTS, "DejaVuSans.ttf"));
    doc.registerFont("bold", join(FONTS, "DejaVuSans-Bold.ttf"));
    doc.registerFont("title", join(FONTS, pdfTheme.key === "executive" || pdfTheme.key === "royal" ? "DejaVuSerif-Bold.ttf" : "DejaVuSans-Bold.ttf"));
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    const done = new Promise<Buffer>((r) => doc.on("end", () => r(Buffer.concat(chunks))));
    const W = doc.page.width - 100;
    const bottom = () => doc.page.height - 70;
    const ensure = (h: number) => { if (doc.y + h > bottom()) doc.addPage(); };
    const h2 = (txt: string) => { ensure(40); doc.moveDown(0.6).font("title").fontSize(14).fillColor(t.primary).text(txt).moveDown(0.3); doc.font("body").fontSize(10).fillColor(t.text); };
    const para = (txt?: string) => { if (txt?.trim()) { doc.font("body").fontSize(10).fillColor(t.text).text(txt, { width: W, lineGap: 2 }); doc.moveDown(0.4); } };
    const tableDraw = (head: string[], rows: string[][], numeric: number[]) => {
      const n = head.length;
      const widths = head.map((_, i) => (i === 0 ? W * (n > 5 ? 0.2 : 0.4) : (W * (n > 5 ? 0.8 : 0.6)) / (n - 1)));
      const drawRow = (cells: string[], header: boolean) => {
        const hgt = Math.max(...cells.map((c, i) => doc.font(header ? "bold" : "body").fontSize(header ? 8 : 9).heightOfString(c, { width: widths[i] - 8 }))) + 8;
        if (doc.y + hgt > bottom()) { doc.addPage(); if (!header) drawRow(head, true); }
        const y = doc.y;
        if (header) doc.rect(50, y, W, hgt).fill(t.tableHeaderBg);
        let x = 50;
        cells.forEach((c, i) => { doc.fillColor(header ? t.tableHeaderText : t.text).font(header ? "bold" : "body").fontSize(header ? 8 : 9).text(c, x + 4, y + 4, { width: widths[i] - 8, align: numeric.includes(i) ? "right" : "left" }); x += widths[i]; });
        doc.moveTo(50, y + hgt).lineTo(50 + W, y + hgt).strokeColor("#E5E7EB").lineWidth(0.5).stroke();
        doc.x = 50; doc.y = y + hgt;
      };
      drawRow(head, true);
      for (const r of rows) drawRow(r, false);
      doc.moveDown(0.5);
    };
    const qt = quoteTables(s);

    // Cover
    if (has("cover")) {
      const dark = ["executive", "royal"].includes(pdfTheme.key);
      if (dark) doc.rect(0, 0, doc.page.width, doc.page.height).fill(t.primary);
      else doc.rect(0, 0, doc.page.width, 12).fill(t.primary);
      const fg = dark ? "#FFFFFF" : t.primary;
      doc.fillColor(fg).font("bold").fontSize(12).text(s.companyName.toUpperCase(), 50, 80, { characterSpacing: 2, align: pdfTheme.key === "royal" ? "center" : "left" });
      doc.font("title").fontSize(30).fillColor(fg).text(DOCUMENT_TYPES[o.type], 50, 260, { align: pdfTheme.key === "royal" ? "center" : "left" });
      doc.font("body").fontSize(16).fillColor(dark ? "#E2E8F0" : t.text).text(s.title, { align: pdfTheme.key === "royal" ? "center" : "left" });
      doc.moveDown(2).fontSize(11).text(`Prepared for ${s.clientName}`, { align: pdfTheme.key === "royal" ? "center" : "left" });
      doc.text(`Reference ${s.ref} · ${ref} · version ${version}`, { align: pdfTheme.key === "royal" ? "center" : "left" });
      if (s.validUntil) doc.text(`Valid until ${s.validUntil.slice(0, 10)}`, { align: pdfTheme.key === "royal" ? "center" : "left" });
      doc.addPage();
    } else {
      doc.font("title").fontSize(20).fillColor(t.primary).text(`${DOCUMENT_TYPES[o.type]} ${s.ref}`);
      doc.font("body").fontSize(11).fillColor(t.text).text(s.title).moveDown();
    }
    if (has("client")) { h2("Client"); para(`${s.clientName}${s.contactName ? `\nAttention: ${s.contactName}` : ""}\nBid reference: ${s.ref}\nCategory: ${s.categoryLabel}`); }
    if (has("summary") && o.summary) { h2("Executive summary"); para(o.summary); }
    if (has("requirements") && s.countries.length && o.layout !== "compact") {
      h2("Project specifications");
      const keys = [...new Set(s.countries.flatMap((c) => Object.keys(c.values)))].filter((k) => !["cpi", "notes"].includes(k)).slice(0, 6);
      tableDraw(["Country", ...keys.map((k) => k.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase()))], s.countries.map((c) => [c.countryName ?? c.country, ...keys.map((k) => (c.values[k] == null ? "—" : String(c.values[k])))]), []);
    }
    if (has("quotation")) {
      if (qt.quantitative) { h2("Quantitative quotation"); tableDraw(qt.quantitative.head, qt.quantitative.rows, [2, 3, 4, 6, 7]); }
      if (qt.qualitative) { h2("Qualitative quotation"); tableDraw(qt.qualitative.head, qt.qualitative.rows, [2, 3, 4, 7]); }
      if (qt.other) { h2(s.category === "other" ? "Products and services" : "Other items"); tableDraw(qt.other.head, qt.other.rows, [1, 2, 3]); }
    }
    if (has("country_breakdown") && o.layout === "country_wise") {
      h2("Country-wise breakdown");
      const by = new Map<string, number>();
      for (const l of s.quote.lines) by.set(l.country ?? "Other", (by.get(l.country ?? "Other") ?? 0) + Number(l.lineTotal));
      tableDraw(["Country", `Total (${s.currency})`], [...by.entries()].map(([c, v]) => [countryByCode(c)?.name ?? c, v.toFixed(2)]), [1]);
    }
    if (has("commercial")) { h2("Commercial summary"); tableDraw(["", ""], qt.summary.map(([k, v]) => [k, v]), [1]); }
    if (has("timeline") && o.timeline) { h2("Timeline"); para(o.timeline); }
    if (has("deliverables") && o.deliverables) { h2("Deliverables"); para(o.deliverables); }
    if (has("assumptions") && o.assumptions) { h2("Assumptions"); para(o.assumptions); }
    if (has("terms") && s.terms?.length && o.layout !== "compact") { h2("Terms and conditions"); for (const x of s.terms) { ensure(30); doc.font("bold").fontSize(9.5).fillColor(t.text).text(x.title); doc.font("body").fontSize(9).text(x.body, { width: W }); doc.moveDown(0.3); } }
    if (has("validity") && s.validUntil) { h2("Validity"); para(`This ${DOCUMENT_TYPES[o.type].toLowerCase()} is valid until ${s.validUntil.slice(0, 10)}.`); }
    if (has("acceptance")) {
      h2("Acceptance"); ensure(90);
      para(`Accepted on behalf of ${s.clientName}:`);
      const y = doc.y + 30;
      doc.moveTo(50, y).lineTo(250, y).strokeColor(t.muted).stroke(); doc.moveTo(310, y).lineTo(510, y).stroke();
      doc.font("body").fontSize(8).fillColor(t.muted).text("Name, title and signature", 50, y + 4).text("Date", 310, y + 4);
      doc.x = 50; doc.y = y + 24;
      para(`Authorised by ${s.companyName}${s.senderName ? `: ${s.senderName}` : ""}`);
    }
    if (has("contact") && s.senderName) { h2("Contact"); para(`${s.senderName}, ${s.companyName}`); }
    if (has("qr")) {
      ensure(110);
      const png = await QRCode.toBuffer(`${webOrigin()}/d/${ref}`, { margin: 0, width: 200 });
      const y = doc.y + 6;
      doc.image(png, 50, y, { width: 80 });
      doc.font("body").fontSize(8).fillColor(t.muted).text(`Scan or visit ${webOrigin()}/d/${ref} to verify this document. Fingerprint ${String(s.hash).slice(0, 16)}.`, 140, y + 20, { width: W - 90 });
      doc.x = 50; doc.y = y + 90;
    }
    // Footer with page numbers on every page except the cover
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      if (has("cover") && i === 0) continue;
      doc.switchToPage(i);
      doc.font("body").fontSize(7.5).fillColor(t.muted).text(`${s.companyName} · ${s.ref} · ${ref} v${version}`, 50, doc.page.height - 40, { width: W / 2, lineBreak: false });
      doc.text(`Page ${i + 1 - (has("cover") ? 1 : 0)} of ${range.count - (has("cover") ? 1 : 0)}`, 50 + W / 2, doc.page.height - 40, { width: W / 2, align: "right", lineBreak: false });
    }
    doc.end();
    return done;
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
    const known = new Set(contacts.map((c) => c.email?.toLowerCase()).filter(Boolean));
    const unknown = job.to.filter((e) => !known.has(e.toLowerCase()));
    if (unknown.length && !can(u, "mailer", "full")) throw new BadRequestException(`Only the client's contacts can receive this quotation: ${unknown.join(", ")}`);
    const r = await this.render(u, job.bidId, { blocks: job.blocks, visual: job.visual, signatureId: job.signatureId });
    const attachments: { filename: string; content: Buffer; contentType: string }[] = [];
    const attIds: string[] = [];
    if (job.attachPdf) {
      let docRow = await this.prisma.quoteDocument.findFirst({ where: { bidId: job.bidId, snapshotHash: snapshot.hash ?? "", type: job.documentType ?? "QUOTATION" }, orderBy: { version: "desc" } });
      if (!docRow) { const g = await this.generate(u, job.bidId, { type: job.documentType ?? "QUOTATION", theme: job.pdfTheme ?? "corporate", layout: "detailed" }); docRow = await this.prisma.quoteDocument.findUniqueOrThrow({ where: { id: g.id } }); }
      const f = await this.prisma.attachment.findUniqueOrThrow({ where: { id: docRow.attachmentId } });
      attachments.push({ filename: f.name, content: Buffer.from(f.data), contentType: f.mime });
      attIds.push(f.id);
    }
    const res = await this.smtp.send(bid.tenantId, u.id, { to: job.to, cc: job.cc, bcc: job.bcc, subject: job.subject, html: r.html, text: r.text, attachments }, { kind: job.kind ?? "QUOTATION", bidId: job.bidId, attachmentIds: attIds });
    await this.audit.log(u, res.ok ? "bid.quotation_emailed" : "bid.quotation_email_failed", { entityType: "bid", entityId: job.bidId, details: { to: job.to.length, hash: snapshot.hash, pdf: attIds.length > 0, error: res.ok ? undefined : res.error } });
    if (!res.ok) {
      await this.notify.send([u.id, ...(await this.notify.superAdmins(bid.tenantId))], { category: "smtp_failure", type: "smtp.failure", params: { error: res.error }, link: `/bids/${job.bidId}`, tenantId: bid.tenantId });
      throw new BadRequestException(res.error);
    }
    if (canTransition(bid.status as BidStatus, "quotation_sent")) {
      await this.prisma.$transaction(async (tx) => {
        await tx.bid.update({ where: { id: bid.id }, data: { status: "quotation_sent" } });
        await recordBidStatus(tx, { bidId: bid.id, from: bid.status, to: "quotation_sent", byId: u.id, note: `E-mailed to ${job.to.join(", ")}` });
        await tx.bidSubmission.create({ data: { tenantId: bid.tenantId, bidId: bid.id, revision: bid.revision, method: "EMAIL", submittedAt: new Date(), submittedById: u.id, recipient: job.to.join(", ").slice(0, 300), confirmationRef: res.log.messageId?.slice(0, 200), snapshotHash: snapshot.hash ?? "" } });
        await saveQuoteVersion(tx, bid.id, "SUBMITTED", u.id, snapshot.hash ?? "");
      });
    }
    return { ok: true, messageId: res.log.messageId, hash: snapshot.hash };
  }

  /** Every minute: sends due scheduled e-mails after revalidation. Changed or unapproved quotations are blocked, never sent. */
  async runDue(now = new Date()) {
    const due = await this.prisma.scheduledSend.findMany({ where: { status: "SCHEDULED", sendAt: { lte: now } }, take: 50, orderBy: { sendAt: "asc" } });
    for (const j of due) {
      const claimed = await this.prisma.scheduledSend.updateMany({ where: { id: j.id, status: "SCHEDULED" }, data: { status: "SENDING", attempts: { increment: 1 } } });
      if (!claimed.count) continue;
      const history = (j.history as object[]) ?? [];
      const u = await this.actingUser(j.createdById);
      try {
        if (!u) throw new ConflictException("The person who scheduled this can no longer send it");
        await this.sendQuotation(u, { bidId: j.bidId, to: j.to, cc: j.cc, bcc: j.bcc, subject: j.subject, blocks: j.blocks as unknown as Block[], visual: j.visual, signatureId: j.signatureId, attachPdf: j.attachPdf, documentType: j.documentType, pdfTheme: j.pdfTheme, expectedHash: j.snapshotHash, kind: "SCHEDULED_QUOTATION" });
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
