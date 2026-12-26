import { followZone } from "../company/limits";
import { recordBidStatus } from "../ops/flow";
import { OwnershipService } from "../ops/ownership.guard";
import { RecipientsService, savedRecipients } from "../bids/recipients";
import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Put, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import QRCode from "qrcode";
import {
  BLOCK_TYPES, DEFAULT_RULES, DOCUMENT_TYPES, EMAIL_STYLES, PDF_LAYOUTS, PDF_THEMES, PLACEHOLDERS, SIGNATURE_LAYOUTS, SIGNATURE_SCOPES, TERMS_CATEGORIES, TERMS_LIBRARY, VISUAL_STYLES,
  combineTerms, nextWorkingSlot, renderBlocksHtml, renderSignatureHtml, termsCategoriesFor, themeByKey, withIds, type Block, type SignatureData, type SignatureLayout, type WorkingRules,
  addressesOf, contactCategory,
  openPlaceholders,
} from "@sampbidx/core";
import { RecordsService } from "../records/records.service";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, Public, RequireFeature } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { archivedBids, bidWhere } from "../common/scope";
import { DocumentsService } from "./documents.service";
import { DEFAULT_SECTIONS, SECTION_KEYS } from "./pdf";

const blockSchema = z.object({
  id: z.string().max(40), type: z.enum(BLOCK_TYPES), text: z.string().max(20000).optional(), level: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(), align: z.enum(["left", "center", "right"]).optional(),
  url: z.string().max(3_000_000).optional(), href: z.string().max(2000).optional(), alt: z.string().max(300).optional(), width: z.number().int().min(0).max(2000).optional(),
  rows: z.array(z.array(z.string().max(500)).max(12)).max(100).optional(), label: z.string().max(200).optional(), color: z.string().regex(/^#[0-9a-fA-F]{3,8}$/).optional(),
  links: z.array(z.object({ network: z.string().max(40), url: z.string().max(500) })).max(12).optional(), showFor: z.array(z.string().max(20)).max(4).optional(),
});
const sigSchema = z.object({
  name: z.string().trim().min(1).max(120), designation: z.string().max(120).optional(), company: z.string().max(120).optional(), email: z.string().max(200).optional(), phone: z.string().max(60).optional(),
  website: z.string().max(300).optional(), logoUrl: z.string().max(500).optional(), photoUrl: z.string().max(500).optional(), handwrittenUrl: z.string().max(500).optional(), bannerUrl: z.string().max(500).optional(),
  bannerHref: z.string().max(500).optional(), videoThumbUrl: z.string().max(500).optional(), videoUrl: z.string().max(500).optional(), social: z.array(z.object({ network: z.string().max(40), url: z.string().max(500) })).max(8).optional(),
  disclaimer: z.string().max(1000).optional(),
});
const tplSchema = z.object({
  kind: z.enum(["EMAIL", "SIGNATURE", "FOLLOW_UP", "NEGOTIATION"]), name: z.string().trim().min(2).max(120), style: z.string().max(40), visual: z.string().max(40).default("modern_corporate"),
  subject: z.string().max(300).nullable().optional(), blocks: z.array(blockSchema).max(80).default([]), signature: sigSchema.nullable().optional(),
  scope: z.enum(SIGNATURE_SCOPES).nullable().optional(), userId: z.string().nullable().optional(), clientId: z.string().nullable().optional(), department: z.string().max(80).nullable().optional(), brand: z.string().max(80).nullable().optional(),
  validFrom: z.coerce.date().nullable().optional(), validTo: z.coerce.date().nullable().optional(),
});
const IMAGE_MIME = /^image\/(png|jpeg|gif|webp)$/;

@RequireFeature("templates", "view")
@Controller("templates")
export class TemplatesController {
  constructor(private prisma: PrismaService, private audit: AuditService, private docs: DocumentsService, private records: RecordsService) {}
  private tid(u: AuthUser) { return u.tenantId as string; }
  private edit(u: AuthUser, t?: { kind: string; scope: string | null; userId: string | null }) {
    // Everyone with template access may keep their own personal signature
    if (t && t.kind === "SIGNATURE" && (t.scope ?? "USER") === "USER" && (!t.userId || t.userId === u.id)) return;
    if (!can(u, "templates", "edit")) throw new ForbiddenException("You can view templates but not change them");
  }
  private async one(u: AuthUser, id: string) {
    const t = await this.prisma.template.findFirst({ where: { id, tenantId: this.tid(u) } });
    if (!t) throw new NotFoundException("Template not found");
    // Personal signatures of other people are private unless you manage templates fully
    if (t.kind === "SIGNATURE" && t.scope === "USER" && t.userId !== u.id && !can(u, "templates", "full")) throw new NotFoundException("Template not found");
    return t;
  }

  @Get("library")
  async library(@CurrentUser() u: AuthUser) {
    return { defaultPdfTheme: await this.docs.defaultTheme(this.tid(u)), defaultSections: DEFAULT_SECTIONS, emailStyles: EMAIL_STYLES.map((e) => ({ key: e.key, name: e.name, subject: e.subject, blocks: withIds(e.blocks) })), visualStyles: VISUAL_STYLES, signatureLayouts: SIGNATURE_LAYOUTS, placeholders: PLACEHOLDERS, pdfThemes: PDF_THEMES, pdfLayouts: PDF_LAYOUTS, documentTypes: DOCUMENT_TYPES, sections: SECTION_KEYS, scopes: SIGNATURE_SCOPES };
  }

  @Get()
  async list(@CurrentUser() u: AuthUser, @Query("kind") kind = "EMAIL", @Query("archived") archived?: string) {
    const rows = await this.prisma.template.findMany({ where: { tenantId: this.tid(u), kind, archivedAt: archived === "1" ? { not: null } : null, ...(kind === "SIGNATURE" && !can(u, "templates", "full") ? { OR: [{ scope: { not: "USER" } }, { userId: u.id }] } : {}) }, orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }] });
    return rows.map((r) => ({ ...r, favorite: r.favoriteBy.includes(u.id), favoriteBy: undefined, preview: r.kind === "SIGNATURE" && r.signature ? renderSignatureHtml(r.signature as unknown as SignatureData, r.style as SignatureLayout) : undefined }));
  }

  @Get(":id")
  async get(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const t = await this.one(u, id);
    return { ...t, favorite: t.favoriteBy.includes(u.id), canEdit: can(u, "templates", "edit"), canApprove: can(u, "templates", "full") };
  }

  @Post()
  async create(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(tplSchema, body);
    this.edit(u, { kind: b.kind, scope: b.scope ?? null, userId: b.kind === "SIGNATURE" ? (b.userId ?? null) : null });
    if (b.kind === "SIGNATURE" && b.userId && b.userId !== u.id && !can(u, "templates", "full")) throw new ForbiddenException("You can only create your own personal signature");
    if (b.kind === "SIGNATURE") {
      if (!b.signature) throw new BadRequestException("Enter the signature details");
      if (!SIGNATURE_LAYOUTS.some((l) => l.key === b.style)) throw new BadRequestException("Unknown signature design");
      if (b.scope && b.scope !== "USER" && !can(u, "templates", "full")) throw new ForbiddenException("Company, brand, department, client and campaign signatures need full template access");
    }
    const t = await this.prisma.template.create({ data: { tenantId: this.tid(u), ...b, signature: (b.signature ?? undefined) as object | undefined, blocks: b.blocks as object, scope: b.kind === "SIGNATURE" ? (b.scope ?? "USER") : null, userId: b.kind === "SIGNATURE" && (b.scope ?? "USER") === "USER" ? (b.userId ?? u.id) : null, createdById: u.id } });
    await this.audit.log(u, "template.created", { entityType: "Template", entityId: t.id, details: { kind: t.kind, name: t.name } });
    return t;
  }

  /** Starts from a pre-built e-mail style or from an existing template. */
  @Post("duplicate")
  async duplicate(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    this.edit(u);
    const b = parse(z.object({ fromStyle: z.string().optional(), fromId: z.string().optional(), name: z.string().max(120).optional(), visual: z.string().max(40).optional() }), body);
    if (b.fromStyle) {
      const s = EMAIL_STYLES.find((e) => e.key === b.fromStyle);
      if (!s) throw new NotFoundException("Style not found");
      return this.create(u, { kind: "EMAIL", name: b.name ?? s.name, style: s.key, visual: b.visual ?? "modern_corporate", subject: s.subject, blocks: withIds(s.blocks) });
    }
    const src = await this.one(u, b.fromId ?? "");
    const t = await this.prisma.template.create({ data: { tenantId: src.tenantId, kind: src.kind, name: b.name ?? `${src.name} (copy)`.slice(0, 120), style: src.style, visual: src.visual, subject: src.subject, blocks: src.blocks as object, signature: (src.signature ?? undefined) as object | undefined, scope: src.scope === "USER" || !can(u, "templates", "full") ? (src.kind === "SIGNATURE" ? "USER" : null) : src.scope, userId: src.kind === "SIGNATURE" ? u.id : null, clientId: src.clientId, createdById: u.id } });
    await this.audit.log(u, "template.duplicated", { entityType: "Template", entityId: t.id, details: { from: src.id } });
    return t;
  }

  @Put(":id")
  async update(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const t = await this.one(u, id);
    this.edit(u, t);
    const b = parse(tplSchema.omit({ kind: true }).partial(), body);
    if (b.scope && b.scope !== "USER" && !can(u, "templates", "full")) throw new ForbiddenException("Only full template access can change the signature level");
    const newVersion = t.status === "APPROVED";
    const { signature: sigIn, ...rest } = b;
    await this.prisma.template.update({ where: { id }, data: { ...rest, ...(b.blocks ? { blocks: b.blocks as object } : {}), ...(sigIn ? { signature: sigIn as object } : {}), ...(newVersion ? { status: "DRAFT", version: t.version + 1 } : t.status === "PENDING" ? { status: "DRAFT" } : {}) } });
    await this.audit.log(u, "template.updated", { entityType: "Template", entityId: id, details: { fields: Object.keys(b), newVersion } });
    return this.get(u, id);
  }

  @Post(":id/submit")
  async submit(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const t = await this.one(u, id);
    this.edit(u, t);
    if (t.status !== "DRAFT") throw new BadRequestException("Only drafts can be submitted");
    await this.prisma.template.update({ where: { id }, data: { status: "PENDING" } });
    await this.audit.log(u, "template.submitted", { entityType: "Template", entityId: id });
    return this.get(u, id);
  }

  @Post(":id/approve")
  async approve(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const t = await this.one(u, id);
    // People may approve their own personal signature; everything else needs full access
    const own = t.kind === "SIGNATURE" && t.scope === "USER" && t.userId === u.id;
    if (!own && !can(u, "templates", "full")) throw new ForbiddenException("Approving templates needs full access");
    const { reject } = parse(z.object({ reject: z.boolean().default(false) }), body ?? {});
    if (!["DRAFT", "PENDING"].includes(t.status)) throw new BadRequestException("Nothing to approve");
    if (reject) { await this.prisma.template.update({ where: { id }, data: { status: "DRAFT" } }); return this.get(u, id); }
    const versions = [...(t.versions as object[]), { version: t.version, subject: t.subject, blocks: t.blocks, signature: t.signature, visual: t.visual, approvedAt: new Date(), approvedById: u.id }];
    await this.prisma.template.update({ where: { id }, data: { status: "APPROVED", approvedById: u.id, versions: versions as object } });
    await this.audit.log(u, "template.approved", { entityType: "Template", entityId: id, details: { version: t.version } });
    return this.get(u, id);
  }

  @Post(":id/rollback")
  async rollback(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const t = await this.one(u, id);
    this.edit(u, t);
    const { version } = parse(z.object({ version: z.number().int() }), body);
    const v = (t.versions as { version: number; subject: string | null; blocks: object; signature: object | null; visual: string }[]).find((x) => x.version === version);
    if (!v) throw new NotFoundException("Version not found");
    await this.prisma.template.update({ where: { id }, data: { subject: v.subject, blocks: v.blocks, signature: v.signature ?? undefined, visual: v.visual, status: "DRAFT", version: t.version + 1 } });
    await this.audit.log(u, "template.rolled_back", { entityType: "Template", entityId: id, details: { to: version } });
    return this.get(u, id);
  }

  @Post(":id/favorite")
  async favorite(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const t = await this.one(u, id);
    const fav = t.favoriteBy.includes(u.id);
    await this.prisma.template.update({ where: { id }, data: { favoriteBy: fav ? t.favoriteBy.filter((x) => x !== u.id) : [...t.favoriteBy, u.id] } });
    return { favorite: !fav };
  }

  @Post(":id/default")
  async setDefault(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const t = await this.one(u, id);
    if (!can(u, "templates", "full") && !(t.kind === "SIGNATURE" && t.userId === u.id)) throw new ForbiddenException("Setting defaults needs full template access");
    if (t.status !== "APPROVED") throw new BadRequestException("Approve the template first");
    await this.prisma.$transaction([
      this.prisma.template.updateMany({ where: { tenantId: t.tenantId, kind: t.kind, scope: t.scope, ...(t.kind === "SIGNATURE" && t.scope === "USER" ? { userId: t.userId } : {}) }, data: { isDefault: false } }),
      this.prisma.template.update({ where: { id }, data: { isDefault: true } }),
    ]);
    await this.audit.log(u, "template.default_set", { entityType: "Template", entityId: id });
    return this.get(u, id);
  }

  @Post(":id/archive")
  async archive(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    this.edit(u, await this.one(u, id));
    const { restore } = parse(z.object({ restore: z.boolean().default(false) }), body ?? {});
    await this.records.one(u, "template", id, !restore);
    return { ok: true };
  }

  @Get(":id/export")
  async export(@CurrentUser() u: AuthUser, @Param("id") id: string, @Res() res: Response) {
    const t = await this.one(u, id);
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(t.name)}.sampbidx-template.json"`);
    res.send(JSON.stringify({ format: "sampbidx-template", version: 1, template: { kind: t.kind, name: t.name, style: t.style, visual: t.visual, subject: t.subject, blocks: t.blocks, signature: t.signature } }, null, 2));
  }

  @Post("import")
  async import(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ format: z.literal("sampbidx-template"), template: tplSchema.pick({ kind: true, name: true, style: true, visual: true, subject: true, blocks: true, signature: true }) }), body);
    return this.create(u, { ...b.template, name: `${b.template.name} (imported)`.slice(0, 120) });
  }

  /** Desktop and mobile preview with real approved bid data when a bid is chosen. */
  @Post("preview")
  async preview(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ blocks: z.array(blockSchema).max(80).default([]), visual: z.string().max(40).default("modern_corporate"), bidId: z.string().optional(), signature: sigSchema.optional(), style: z.string().optional(), signatureId: z.string().nullable().optional() }), body);
    if (b.signature) return { html: renderSignatureHtml(b.signature, (b.style ?? "classic") as SignatureLayout, "#0F172A") };
    if (b.bidId) {
      try { const r = await this.docs.render(u, b.bidId, { blocks: b.blocks, visual: b.visual, signatureId: b.signatureId }); return { html: r.html, text: r.text, usingBid: r.bid.ref }; }
      catch (e) { if (!(e instanceof ConflictException)) throw e; }
    }
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: this.tid(u) } });
    const br = t.branding as { displayName?: string; accent?: string };
    const sig = await this.docs.signatureHtml(t.id, u.id, null, b.signatureId);
    return { html: renderBlocksHtml(b.blocks, { snapshot: null, theme: themeByKey(b.visual, br.accent), signatureHtml: sig.html, values: { company_name: br.displayName || t.name, sender_name: u.name, contact_name: "[contact name]", client_name: "[client]", project_name: "[project]", bid_ref: "[bid reference]", grand_total: "[grand total]", validity: "[validity]" } }), usingBid: null };
  }

  /** Images for e-mails and signatures. They are served publicly so recipients' mail apps can load them. */
  @Post("assets")
  async asset(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    this.edit(u);
    const b = parse(z.object({ name: z.string().min(1).max(200), mime: z.string().regex(IMAGE_MIME, "Use PNG, JPEG, GIF or WebP images. SVG is not supported by most e-mail apps; export it as PNG."), dataBase64: z.string().min(1).max(4_000_000) }), body);
    const data = Buffer.from(b.dataBase64, "base64");
    const sniff = data.subarray(0, 12).toString("hex");
    const ok = sniff.startsWith("89504e47") || sniff.startsWith("ffd8ff") || sniff.startsWith("47494638") || (sniff.startsWith("52494646") && data.subarray(8, 12).toString() === "WEBP");
    if (!ok) throw new BadRequestException("The file is not a valid image");
    const row = await this.prisma.attachment.create({ data: { tenantId: this.tid(u), ownerId: u.id, scope: "asset", name: b.name.replace(/[\\/\0]/g, "_"), mime: b.mime, size: data.length, data } });
    return { id: row.id, url: `/api/public/assets/${row.id}` };
  }
}

@Controller("public")
export class PublicDocsController {
  constructor(private prisma: PrismaService) {}

  @Public()
  @Get("assets/:id")
  async asset(@Param("id") id: string, @Res() res: Response) {
    const f = await this.prisma.attachment.findFirst({ where: { id, scope: "asset" } });
    if (!f || !IMAGE_MIME.test(f.mime)) throw new NotFoundException("Not found");
    res.setHeader("Content-Type", f.mime);
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.setHeader("X-Content-Type-Options", "nosniff");
    // Webmail and the sandboxed preview load these pictures from another origin.
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    res.setHeader("Content-Security-Policy", "default-src 'none'");
    res.send(Buffer.from(f.data));
  }

  /** Counts a signature banner click, then redirects to the stored campaign link only (no open redirect). */
  @Public()
  @Get("sig/:id/click")
  async click(@Param("id") id: string, @Res() res: Response) {
    const t = await this.prisma.template.findFirst({ where: { id, kind: "SIGNATURE" } });
    const href = (t?.signature as { bannerHref?: string } | null)?.bannerHref;
    if (!t || !href || !/^https?:\/\//i.test(href)) throw new NotFoundException("Not found");
    await this.prisma.template.update({ where: { id }, data: { clicks: { increment: 1 } } });
    res.redirect(302, href);
  }

  /** Verifies a generated document from its QR code. Shows no prices. */
  @Public()
  @Get("documents/:ref")
  async verify(@Param("ref") ref: string) {
    const d = await this.prisma.quoteDocument.findFirst({ where: { ref: String(ref).slice(0, 40) } });
    if (!d) throw new NotFoundException("No document with this reference");
    const [bid, t] = await Promise.all([this.prisma.bid.findUnique({ where: { id: d.bidId }, select: { ref: true, approvedSnapshot: true, validUntil: true } }), this.prisma.tenant.findUnique({ where: { id: d.tenantId } })]);
    const current = (bid?.approvedSnapshot as { hash?: string } | null)?.hash === d.snapshotHash;
    return { ref: d.ref, type: DOCUMENT_TYPES[d.type] ?? d.type, version: d.version, issuedAt: d.createdAt, bidRef: bid?.ref, issuer: (t?.branding as { displayName?: string })?.displayName || t?.name, fingerprint: d.snapshotHash.slice(0, 16), current, validUntil: bid?.validUntil };
  }
}

// ---------------------------------------------------------------------------------- terms
const termsSchema = z.object({ category: z.enum(TERMS_CATEGORIES), title: z.string().trim().min(2).max(200), body: z.string().trim().min(2).max(20000), mandatory: z.boolean().default(false), topics: z.record(z.string(), z.string().max(60)).default({}), clientId: z.string().nullable().optional(), industry: z.string().max(80).nullable().optional(), effectiveFrom: z.coerce.date().nullable().optional(), effectiveTo: z.coerce.date().nullable().optional(), legalReviewed: z.boolean().optional(), sortOrder: z.number().int().optional() });

@RequireFeature("terms", "view")
@Controller("terms")
export class TermsController {
  constructor(private prisma: PrismaService, private audit: AuditService, private docs: DocumentsService, private records: RecordsService) {}
  private tid(u: AuthUser) { return u.tenantId as string; }
  private async one(u: AuthUser, id: string) { const t = await this.prisma.termsDoc.findFirst({ where: { id, tenantId: this.tid(u) } }); if (!t) throw new NotFoundException("Clause not found"); return t; }

  @Get()
  async list(@CurrentUser() u: AuthUser, @Query("category") category?: string, @Query("archived") archived?: string) {
    const rows = await this.prisma.termsDoc.findMany({ where: { tenantId: this.tid(u), ...(category ? { category } : {}), archivedAt: archived === "1" ? { not: null } : null }, orderBy: [{ category: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }] });
    const clients = new Map((await this.prisma.company.findMany({ where: { id: { in: rows.map((r) => r.clientId).filter(Boolean) as string[] } }, select: { id: true, name: true } })).map((c) => [c.id, c.name]));
    return { items: rows.map((r) => ({ ...r, client: r.clientId ? clients.get(r.clientId) : null })), library: TERMS_LIBRARY.length, canEdit: can(u, "terms", "edit"), canApprove: can(u, "terms", "full") };
  }

  @Post()
  async create(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    if (!can(u, "terms", "edit")) throw new ForbiddenException("You cannot edit terms");
    const b = parse(termsSchema, body);
    if (b.mandatory && !can(u, "terms", "full")) throw new ForbiddenException("Only full access can create mandatory clauses");
    if (b.clientId && !(await this.prisma.company.findFirst({ where: { id: b.clientId, tenantId: this.tid(u) } }))) throw new BadRequestException("Client not found");
    const t = await this.prisma.termsDoc.create({ data: { tenantId: this.tid(u), ...b, topics: b.topics as object, createdById: u.id } });
    await this.audit.log(u, "terms.created", { entityType: "TermsDoc", entityId: t.id, details: { title: t.title, category: t.category } });
    return t;
  }

  /** Adds the pre-built clauses as drafts (skips titles that already exist in the category). */
  @Post("load-library")
  async loadLibrary(@CurrentUser() u: AuthUser) {
    if (!can(u, "terms", "full")) throw new ForbiddenException("Loading the library needs full access");
    const existing = await this.prisma.termsDoc.findMany({ where: { tenantId: this.tid(u) }, select: { category: true, title: true } });
    const have = new Set(existing.map((e) => `${e.category}:${e.title.toLowerCase()}`));
    const add = TERMS_LIBRARY.filter((t) => !have.has(`${t.category}:${t.title.toLowerCase()}`));
    await this.prisma.termsDoc.createMany({ data: add.map((t, i) => ({ tenantId: this.tid(u), category: t.category, title: t.title, body: t.body, mandatory: !!t.mandatory, topics: (t.topics ?? {}) as object, createdById: u.id, sortOrder: i })) });
    await this.audit.log(u, "terms.library_loaded", { details: { added: add.length } });
    return { added: add.length };
  }

  @Put(":id")
  async update(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const t = await this.one(u, id);
    if (!can(u, "terms", "edit")) throw new ForbiddenException("You cannot edit terms");
    if (t.mandatory && !can(u, "terms", "full")) throw new ForbiddenException("This clause is mandatory and locked");
    const b = parse(termsSchema.partial(), body);
    if (b.mandatory !== undefined && b.mandatory !== t.mandatory && !can(u, "terms", "full")) throw new ForbiddenException("Only full access can change whether a clause is mandatory");
    const newVersion = t.status === "APPROVED" && (b.body !== undefined || b.title !== undefined || b.topics !== undefined);
    await this.prisma.termsDoc.update({ where: { id }, data: { ...b, ...(b.topics ? { topics: b.topics as object } : {}), ...(newVersion ? { status: "DRAFT", version: t.version + 1, versions: [...(t.versions as object[]), { version: t.version, title: t.title, body: t.body, at: new Date() }] as object, legalReviewed: false } : {}) } });
    await this.audit.log(u, "terms.updated", { entityType: "TermsDoc", entityId: id, details: { fields: Object.keys(b), newVersion } });
    return this.one(u, id);
  }

  @Post(":id/approve")
  async approve(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    if (!can(u, "terms", "full")) throw new ForbiddenException("Approving terms needs full access");
    const t = await this.one(u, id);
    await this.prisma.termsDoc.update({ where: { id }, data: { status: "APPROVED" } });
    await this.audit.log(u, "terms.approved", { entityType: "TermsDoc", entityId: id, details: { version: t.version } });
    return this.one(u, id);
  }

  @Post(":id/archive")
  async archive(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    await this.one(u, id);
    const { restore } = parse(z.object({ restore: z.boolean().default(false) }), body ?? {});
    await this.records.one(u, "terms", id, !restore);
    return { ok: true };
  }

  @Get("for-bid/:bidId")
  async forBid(@CurrentUser() u: AuthUser, @Param("bidId") bidId: string) {
    const bid = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: bidId }), select: { id: true, tenantId: true, category: true, clientId: true, quoteDetails: true, pricingResult: true } });
    if (!bid) throw new NotFoundException("Bid not found");
    const items = await this.docs.applicableTerms(bid.tenantId, bid);
    return { categories: termsCategoriesFor(bid.category), items, ...combineTerms(items.map((i) => ({ ...i, topics: i.topics as Record<string, string> }))) };
  }
}

// ---------------------------------------------------------------------------------- PDFs, mailer, scheduling
@Controller()
export class MailerController {
  constructor(private prisma: PrismaService, private audit: AuditService, private docs: DocumentsService, private own: OwnershipService, private recipients: RecipientsService) {}
  private tid(u: AuthUser) { return u.tenantId as string; }

  @RequireFeature("pdf_documents", "view")
  @Get("bids/:id/documents")
  async documents(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    if (!can(u, "view_selling")) throw new ForbiddenException("Quotation documents need access to selling prices");
    const bid = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id }), select: { id: true, approvedSnapshot: true } });
    if (!bid) throw new NotFoundException("Bid not found");
    const rows = await this.prisma.quoteDocument.findMany({ where: { bidId: id, tenantId: this.tid(u) }, orderBy: { version: "desc" } });
    const hash = (bid.approvedSnapshot as { hash?: string } | null)?.hash;
    return rows.map((r) => ({ ...r, typeLabel: DOCUMENT_TYPES[r.type] ?? r.type, current: r.snapshotHash === hash }));
  }

  @RequireFeature("pdf_documents", "edit")
  @Post("bids/:id/documents")
  async generate(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    if (!can(u, "view_selling")) throw new ForbiddenException("Quotation documents need access to selling prices");
    const b = parse(z.object({ type: z.string().default("QUOTATION"), theme: z.string().max(40).optional(), layout: z.enum(PDF_LAYOUTS).default("detailed"), sections: z.array(z.string()).max(20).optional(), summary: z.string().max(5000).optional(), timeline: z.string().max(3000).optional(), deliverables: z.string().max(3000).optional(), assumptions: z.string().max(5000).optional(), remarks: z.string().max(5000).optional() }), body);
    return this.docs.generate(u, id, { ...b, theme: b.theme ?? (await this.docs.defaultTheme(this.tid(u))) });
  }

  /** The PDF as the client will see it, before it is approved or sent. */
  @RequireFeature("pdf_documents", "view")
  @Get("bids/:id/documents/preview")
  async previewPdf(@CurrentUser() u: AuthUser, @Param("id") id: string, @Query("theme") theme: string | undefined, @Res() res: Response) {
    if (!can(u, "view_selling")) throw new ForbiddenException("Quotation documents need access to selling prices");
    const pdf = await this.docs.previewPdf(u, id, theme?.slice(0, 40) || undefined);
    res.setHeader("Content-Type", "application/pdf"); res.setHeader("Content-Disposition", "inline; filename=preview.pdf"); res.setHeader("Cache-Control", "no-store");
    res.end(pdf);
  }

  /** The quotation as a PDF or Word file, straight from the preview. */
  @RequireFeature("pdf_documents", "view")
  @Get("bids/:id/documents/download")
  async download(@CurrentUser() u: AuthUser, @Param("id") id: string, @Query() query: Record<string, string>, @Res() res: Response) {
    if (!can(u, "view_selling")) throw new ForbiddenException("Quotation documents need access to selling prices");
    const q = parse(z.object({ format: z.enum(["pdf", "docx"]).default("pdf"), theme: z.string().max(40).optional() }), query);
    const f = await this.docs.download(u, id, q.format, q.theme || undefined);
    res.setHeader("Content-Type", q.format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document"); res.setHeader("Content-Disposition", `attachment; filename="${f.name.replace(/[^\w .-]/g, "_")}"`); res.setHeader("Cache-Control", "no-store");
    res.end(f.data);
  }

  @RequireFeature("mailer", "view")
  @Post("mailer/quotation/:bidId/preview")
  async preview(@CurrentUser() u: AuthUser, @Param("bidId") bidId: string, @Body() body: unknown) {
    if (!can(u, "view_selling")) throw new ForbiddenException("Quotations need access to selling prices");
    const b = parse(z.object({ blocks: z.array(blockSchema).max(80), visual: z.string().max(40).default("modern_corporate"), signatureId: z.string().nullable().optional() }), body);
    const r = await this.docs.render(u, bidId, b);
    // `recipients` is what was chosen for this bid, or the suggestion from the directory. The composer starts from it.
    const recipients = await this.recipients.read(u, bidId, can(u, "bids", "edit"));
    return { html: r.html, text: r.text, signatureId: r.signatureId, recipients, contacts: r.contacts.filter((c) => c.email).map((c) => ({ name: c.name, email: c.email, designation: c.designation, status: c.status, category: contactCategory(c), defaultTo: c.defaultTo || c.isPrimary, defaultCc: c.defaultCc })), withoutEmail: r.contacts.filter((c) => !c.email).map((c) => c.name), latestDocument: r.latestDocument, values: r.values, missing: openPlaceholders(b.blocks.flatMap((x) => [x.text, x.label, x.href]), r.values), hash: r.snapshot.hash };
  }

  /** The message somebody began to write for this bid. */
  @RequireFeature("mailer", "view")
  @Get("mailer/quotation/:bidId/draft")
  async draft(@CurrentUser() u: AuthUser, @Param("bidId") bidId: string) {
    if (!can(u, "view_selling")) throw new ForbiddenException("Quotations need access to selling prices");
    if (!(await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: bidId }), select: { id: true } }))) throw new NotFoundException("Bid not found");
    const d = await this.prisma.quotationDraft.findUnique({ where: { bidId } }); const by = d && (await this.prisma.user.findUnique({ where: { id: d.updatedById }, select: { name: true } }));
    return { draft: d ? { data: d.data, at: d.updatedAt, by: by?.name ?? null } : null };
  }

  @RequireFeature("mailer", "edit")
  @Put("mailer/quotation/:bidId/draft")
  async saveDraft(@CurrentUser() u: AuthUser, @Param("bidId") bidId: string, @Body() body: unknown) {
    if (!can(u, "view_selling")) throw new ForbiddenException("Quotations need access to selling prices");
    await this.own.assertBid(u, bidId); const emails = z.array(z.string().max(320)).max(60);
    const b = parse(z.object({ source: z.string().max(100), subject: z.string().max(300), blocks: z.array(blockSchema).max(80), visual: z.string().max(40), signatureId: z.string().max(60).nullable(), to: emails, cc: emails, bcc: emails, attachPdf: z.boolean(), pdfTheme: z.string().max(40).nullable() }), body);
    const d = await this.prisma.quotationDraft.upsert({ where: { bidId }, create: { bidId, tenantId: this.tid(u), data: b as object, updatedById: u.id }, update: { data: b as object, updatedById: u.id } });
    await this.audit.log(u, "bid.quotation_mail_draft", { entityType: "bid", entityId: bidId });
    return { at: d.updatedAt };
  }

  /** Send now, at a chosen time, or automatically at the next working slot. */
  @RequireFeature("mailer", "edit")
  @Post("mailer/quotation/:bidId/send")
  async send(@CurrentUser() u: AuthUser, @Param("bidId") bidId: string, @Body() body: unknown) {
    const emails = z.array(z.string().trim().toLowerCase().email("Enter valid e-mail addresses")).max(20);
    const b = parse(z.object({
      to: emails.min(1, "Add at least one recipient"), cc: emails.default([]), bcc: emails.default([]), subject: z.string().trim().min(1).max(300), blocks: z.array(blockSchema).min(1).max(80),
      visual: z.string().max(40).default("modern_corporate"), signatureId: z.string().nullable().optional(), attachPdf: z.boolean().default(true), documentType: z.string().default("QUOTATION"), pdfTheme: z.string().max(40).optional(),
      when: z.enum(["now", "at", "auto"]).default("now"), sendAt: z.coerce.date().optional(), timezone: z.string().max(60).optional(),
      chain: z.enum(["continue", "new"]).nullable().optional(), followUp: z.object({ on: z.boolean().nullable().optional(), at: z.string().datetime({ offset: true }).nullable().optional(), template: z.string().max(80).nullable().optional(), assigneeId: z.string().uuid().nullable().optional() }).nullable().optional(),
      recurrence: z.object({ every: z.enum(["day", "week", "month"]), interval: z.number().int().min(1).max(12), until: z.string().nullable().optional(), count: z.number().int().min(1).max(52).nullable().optional() }).nullable().optional(),
    }), body);
    await this.own.assertBid(u, bidId);
    if (b.when === "now") return this.docs.sendQuotation(u, { ...b, bidId, kind: "QUOTATION" });
    if (!can(u, "scheduling", "edit")) throw new ForbiddenException("Your workspace cannot schedule e-mails");
    const { snapshot } = await this.docs.snapshot(u, bidId);
    const rules = await this.rules(u);
    const tz = b.timezone ?? rules.timezone;
    let sendAt = b.when === "auto" ? nextWorkingSlot(new Date(Date.now() + 5 * 60_000), { ...rules, timezone: tz }) : b.sendAt;
    if (!sendAt) throw new BadRequestException("Choose when to send");
    if (sendAt < new Date(Date.now() - 60_000)) throw new BadRequestException("The send time is in the past");
    if (b.when === "at") sendAt = nextWorkingSlot(sendAt, { ...rules, timezone: tz, startHour: 0, endHour: 24, workingDays: rules.weekendRule === "allow" ? [0, 1, 2, 3, 4, 5, 6] : rules.workingDays });
    const j = await this.prisma.scheduledSend.create({ data: { tenantId: this.tid(u), bidId, sendAt, timezone: tz, mode: b.when === "auto" ? "AUTO" : "MANUAL", recurrence: (b.recurrence ?? undefined) as object | undefined, to: b.to, cc: b.cc, bcc: b.bcc, subject: b.subject, blocks: b.blocks as object, visual: b.visual, chain: b.chain ?? null, followUp: (b.followUp ?? undefined) as object | undefined, signatureId: b.signatureId ?? null, attachPdf: b.attachPdf, documentType: b.documentType, pdfTheme: b.pdfTheme ?? (await this.docs.defaultTheme(this.tid(u))), snapshotHash: snapshot.hash ?? "", createdById: u.id, history: [{ at: new Date(), event: "scheduled", by: u.id, sendAt }] as object } });
    const bid = await this.prisma.bid.findUniqueOrThrow({ where: { id: bidId } });
    if (bid.status === "approved") await this.prisma.$transaction(async (tx) => {
      await tx.bid.update({ where: { id: bidId }, data: { status: "scheduled" } });
      await recordBidStatus(tx, { bidId, from: bid.status, to: "scheduled", byId: u.id, note: `Scheduled for ${sendAt!.toISOString()}` });
    });
    await this.audit.log(u, "schedule.created", { entityType: "ScheduledSend", entityId: j.id, details: { bidId, sendAt, mode: j.mode } });
    return { scheduled: true, id: j.id, sendAt };
  }

  private async rules(u: AuthUser): Promise<WorkingRules & { weekendRule: string }> {
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: this.tid(u) } });
    return { ...DEFAULT_RULES, weekendRule: "next_working_day", ...((t.settings as { scheduling?: Partial<WorkingRules & { weekendRule: string }> }).scheduling ?? {}) };
  }

  @RequireFeature("scheduling", "view")
  @Get("schedule")
  async list(@CurrentUser() u: AuthUser, @Query("from") from?: string, @Query("to") to?: string, @Query("status") status?: string) {
    const old = (await archivedBids(this.prisma, this.tid(u))).bids;
    const where = { tenantId: this.tid(u), NOT: { bidId: { in: old } }, ...(from || to ? { sendAt: { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(to) } : {}) } } : {}), ...(status ? { status: { in: status.split(",") } } : {}), ...(u.level === "super" || can(u, "scheduling", "full") ? {} : { bidId: { in: (await this.prisma.bid.findMany({ where: await bidWhere(this.prisma, u), select: { id: true } })).map((b) => b.id) } }) };
    const rows = await this.prisma.scheduledSend.findMany({ where, orderBy: { sendAt: "asc" }, take: 500 });
    const bids = new Map((await this.prisma.bid.findMany({ where: { id: { in: rows.map((r) => r.bidId) } }, select: { id: true, ref: true, title: true, client: { select: { name: true } } } })).map((b) => [b.id, b]));
    const users = new Map((await this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.createdById) } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    return { items: rows.map(({ blocks: _b, ...r }) => ({ ...r, bid: bids.get(r.bidId), createdBy: users.get(r.createdById) })), rules: await this.rules(u), canEdit: can(u, "scheduling", "edit") };
  }

  @RequireFeature("scheduling", "edit")
  @Patch("schedule/:id")
  async change(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const j = await this.prisma.scheduledSend.findFirst({ where: { id, tenantId: this.tid(u) } });
    if (!j) throw new NotFoundException("Scheduled e-mail not found");
    if (!(await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: j.bidId }) }))) throw new NotFoundException("Scheduled e-mail not found");
    await this.own.assertBid(u, j.bidId);
    const b = parse(z.object({ action: z.enum(["reschedule", "pause", "resume", "cancel", "edit"]), sendAt: z.coerce.date().optional(), subject: z.string().trim().min(1).max(300).optional(), to: z.array(z.string().email()).min(1).max(20).optional() }), body);
    const history = j.history as object[];
    const data: Record<string, unknown> = {};
    if (["SENT", "CANCELLED"].includes(j.status) && b.action !== "edit") throw new BadRequestException(`This e-mail is already ${j.status.toLowerCase()}`);
    if (b.action === "reschedule") { if (!b.sendAt || b.sendAt < new Date(Date.now() - 60_000)) throw new BadRequestException("Choose a future time"); data.sendAt = b.sendAt; if (["FAILED", "BLOCKED"].includes(j.status)) { data.status = "SCHEDULED"; data.attempts = 0; } }
    if (b.action === "pause") { if (j.status !== "SCHEDULED") throw new BadRequestException("Only scheduled e-mails can be paused"); data.status = "PAUSED"; }
    if (b.action === "resume") { if (j.status !== "PAUSED") throw new BadRequestException("Only paused e-mails can be resumed"); data.status = "SCHEDULED"; if (j.sendAt < new Date()) data.sendAt = new Date(); }
    if (b.action === "cancel") data.status = "CANCELLED";
    if (b.action === "edit") { if (["SENT", "SENDING"].includes(j.status)) throw new BadRequestException("Sent e-mails cannot be edited"); if (b.subject) data.subject = b.subject; if (b.to) data.to = b.to; }
    await this.prisma.scheduledSend.update({ where: { id }, data: { ...data, history: [...history, { at: new Date(), event: b.action, by: u.id, sendAt: b.sendAt }] as object } });
    await this.audit.log(u, `schedule.${b.action}`, { entityType: "ScheduledSend", entityId: id });
    return { ok: true };
  }

  @RequireFeature("scheduling", "edit")
  @Post("schedule/:id/send-now")
  async sendNow(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const j = await this.prisma.scheduledSend.findFirst({ where: { id, tenantId: this.tid(u), status: { in: ["SCHEDULED", "PAUSED", "FAILED", "BLOCKED"] } } });
    if (!j) throw new NotFoundException("Scheduled e-mail not found");
    if (!(await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: j.bidId }), select: { id: true } }))) throw new NotFoundException("Scheduled e-mail not found");
    await this.own.assertBid(u, j.bidId);
    const history = j.history as object[];
    try {
      await this.docs.sendQuotation(u, { bidId: j.bidId, to: j.to, cc: j.cc, bcc: j.bcc, subject: j.subject, blocks: j.blocks as unknown as Block[], visual: j.visual, signatureId: j.signatureId, attachPdf: j.attachPdf, documentType: j.documentType, pdfTheme: j.pdfTheme, expectedHash: j.snapshotHash, kind: "SCHEDULED_QUOTATION", chain: j.chain, followUp: j.followUp as object | null });
    } catch (e) {
      await this.prisma.scheduledSend.update({ where: { id }, data: { lastError: (e as Error).message, history: [...history, { at: new Date(), event: "send_now_failed", by: u.id, error: (e as Error).message }] as object } });
      throw e;
    }
    await this.prisma.scheduledSend.update({ where: { id }, data: { status: "SENT", sentAt: new Date(), occurrences: { increment: 1 }, history: [...history, { at: new Date(), event: "sent_now", by: u.id }] as object } });
    return { ok: true };
  }

  @RequireFeature("scheduling", "view")
  @Get("schedule/rules")
  async getRules(@CurrentUser() u: AuthUser) { return this.rules(u); }

  @RequireFeature("scheduling", "full")
  @Put("schedule/rules")
  async putRules(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ timezone: z.string().max(60).refine((tz) => { try { new Intl.DateTimeFormat("en", { timeZone: tz }); return true; } catch { return false; } }, "Unknown time zone"), workingDays: z.array(z.number().int().min(0).max(6)).min(1), startHour: z.number().int().min(0).max(23), endHour: z.number().int().min(1).max(24), holidays: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).max(400), weekendRule: z.enum(["next_working_day", "allow"]) }), body);
    if (b.endHour <= b.startHour) throw new BadRequestException("Working hours must end after they start");
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: this.tid(u) } });
    await this.prisma.tenant.update({ where: { id: t.id }, data: { settings: { ...(t.settings as object), scheduling: b, ...followZone(t.settings, "tat", b.timezone) } as object } });
    await this.audit.log(u, "schedule.rules_updated", { details: b });
    return b;
  }

  /** Bulk: schedule several approved bids to their primary contacts with one template. */
  @RequireFeature("scheduling", "edit")
  @Post("schedule/bulk")
  async bulk(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ bidIds: z.array(z.string()).min(1).max(100), templateId: z.string().optional(), style: z.string().optional(), visual: z.string().default("modern_corporate"), when: z.enum(["at", "auto"]), sendAt: z.coerce.date().optional() }), body);
    let blocks: Block[]; let subject: string;
    if (b.templateId) { const t = await this.prisma.template.findFirst({ where: { id: b.templateId, tenantId: this.tid(u), kind: "EMAIL", status: "APPROVED" } }); if (!t) throw new BadRequestException("Choose an approved template"); blocks = t.blocks as unknown as Block[]; subject = t.subject ?? "Quotation {{bid_ref}}"; }
    else { const s = EMAIL_STYLES.find((e) => e.key === (b.style ?? "professional")) ?? EMAIL_STYLES[2]; blocks = withIds(s.blocks); subject = s.subject; }
    const out: { bidId: string; ok: boolean; error?: string }[] = [];
    for (const bidId of b.bidIds) {
      try {
        const { snapshot, contacts } = await this.docs.snapshot(u, bidId);
        const chosen = await savedRecipients(this.prisma, bidId), r = chosen ? addressesOf(chosen) : { to: contacts.filter((c) => c.email && c.status !== "INACTIVE" && (c.defaultTo || c.isPrimary)).map((c) => c.email as string), cc: [], bcc: [] }, to = r.to;
        if (!to.length) throw new BadRequestException("The client has no primary contact e-mail");
        const subj = subject.replace(/\{\{\s*bid_ref\s*\}\}/g, snapshot.ref).replace(/\{\{\s*project_name\s*\}\}/g, snapshot.title).replace(/\{\{\s*\w+\s*\}\}/g, "").slice(0, 300);
        await this.send(u, bidId, { ...r, subject: subj, blocks, visual: b.visual, when: b.when, sendAt: b.sendAt });
        out.push({ bidId, ok: true });
      } catch (e) { out.push({ bidId, ok: false, error: (e as Error).message }); }
    }
    return { results: out, scheduled: out.filter((x) => x.ok).length };
  }

  @RequireFeature("mailer", "view")
  @Get("mailer/suppressions")
  async suppressions(@CurrentUser() u: AuthUser) { return this.prisma.suppression.findMany({ where: { tenantId: this.tid(u) }, orderBy: { createdAt: "desc" } }); }

  @RequireFeature("mailer", "full")
  @Post("mailer/suppressions")
  async suppress(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ email: z.string().trim().toLowerCase().email(), reason: z.string().max(200).default("Requested no e-mail") }), body);
    const r = await this.prisma.suppression.upsert({ where: { tenantId_email: { tenantId: this.tid(u), email: b.email } }, create: { tenantId: this.tid(u), ...b }, update: { reason: b.reason } });
    await this.audit.log(u, "mailer.suppressed", { details: { email: b.email } });
    return r;
  }

  @RequireFeature("mailer", "full")
  @Delete("mailer/suppressions/:id")
  async unsuppress(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    await this.prisma.suppression.deleteMany({ where: { id, tenantId: this.tid(u) } });
    await this.audit.log(u, "mailer.unsuppressed", { entityType: "Suppression", entityId: id });
    return { ok: true };
  }

  @Public()
  @Get("public/qr")
  async qr(@Query("ref") ref: string, @Res() res: Response) {
    if (!/^DOC-\d{4}-\d+-[A-F0-9]{6}$/.test(ref ?? "")) throw new NotFoundException();
    res.setHeader("Content-Type", "image/png");
    res.send(await QRCode.toBuffer(`${(process.env.WEB_ORIGIN ?? "http://localhost:3000").replace(/\/$/, "")}/d/${ref}`, { margin: 1, width: 240 }));
  }
}
