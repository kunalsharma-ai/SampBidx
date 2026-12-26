import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, NotFoundException, Param, Post, Put, Query, Res } from "@nestjs/common";
import type { DesignDocument, Prisma } from "@prisma/client";
import type { Response } from "express";
import { DOC_KINDS, DOC_PLACEHOLDERS, MAIL_PLACEHOLDER_KEYS, buildDocSpec, cleanDoc, docKind, docTexts, extractPlaceholders, type DocSpec } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { type AuthUser } from "../common/context";
import { bidWhere } from "../common/scope";
import { parse, z } from "../common/zod";
import { logoBytes } from "../documents/logo";
import { DesignService } from "./design.service";
import { MailDataService } from "./mail-data";
import { docPdf, docWord, fillDoc } from "./document-files";

const fill = z.object({ bidId: z.string().uuid().nullable().optional(), companyId: z.string().uuid().nullable().optional(), vars: z.record(z.string().max(60), z.string().max(8000)).default({}) });
/** Letters, forms and handovers with the organisation's design, filled from bids, clients and vendors. */
@RequireFeature("design_studio", "view")
@Controller("design/documents")
export class DesignDocumentsController {
  constructor(private prisma: PrismaService, private audit: AuditService, private design: DesignService, private data: MailDataService) {}
  private tid = (u: AuthUser) => u.tenantId as string;
  private visible(u: AuthUser): Prisma.DesignDocumentWhereInput { return { tenantId: this.tid(u), OR: this.design.manages(u) ? [{ ownerId: null }, { ownerId: u.id }] : [{ ownerId: u.id }, { ownerId: null, status: "PUBLISHED" }] }; }
  private edits = (u: AuthUser, d: DesignDocument) => (d.ownerId ? d.ownerId === u.id : this.design.manages(u));
  private async one(u: AuthUser, id: string, write = false) { await this.design.need(u, "view", "Your organisation has not given you access to templates"); const d = await this.prisma.designDocument.findFirst({ where: { AND: [{ id }, this.visible(u)] } }); if (!d) throw new NotFoundException("Document template not found"); if (write && !this.edits(u, d)) throw new ForbiddenException("You cannot change this template"); return d; }
  private unknown(spec: DocSpec) { return extractPlaceholders("", docTexts(spec)).filter((k) => !MAIL_PLACEHOLDER_KEYS.has(k) && !DOC_PLACEHOLDERS.includes(k)); }

  @Get()
  async list(@CurrentUser() u: AuthUser, @Query("archived") archived?: string) {
    await this.design.need(u, "view", "Your organisation has not given you access to templates"); const rows = await this.prisma.designDocument.findMany({ where: { AND: [this.visible(u), { status: archived ? "ARCHIVED" : { not: "ARCHIVED" } }] }, orderBy: { updatedAt: "desc" }, take: 500 });
    return { rows: rows.map(({ favoriteBy, ...d }) => ({ ...d, spec: cleanDoc(d.spec), favorite: favoriteBy.includes(u.id), canEdit: this.edits(u, d as DesignDocument), personal: !!d.ownerId })), kinds: DOC_KINDS.map((k) => ({ key: k.key, name: k.name, description: k.description, audience: k.audience })), manages: this.design.manages(u), canCreate: this.design.manages(u) || (await this.design.may(u, "createPersonal")), mayUse: await this.design.may(u, "use") };
  }
  @Get(":id")
  async get(@CurrentUser() u: AuthUser, @Param("id") id: string) { const { favoriteBy, ...d } = await this.one(u, id); return { ...d, spec: cleanDoc(d.spec), favorite: favoriteBy.includes(u.id), canEdit: this.edits(u, d as DesignDocument), manages: this.design.manages(u), placeholders: this.asked(cleanDoc(d.spec)) }; }
  /** Placeholders a person may want to fill in by hand */
  private asked(spec: DocSpec) { return extractPlaceholders("", docTexts(spec)); }

  @Post()
  async create(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ kind: z.string().max(40), design: z.string().max(40).default("corporate"), name: z.string().trim().min(2).max(120).optional(), spec: z.unknown().optional(), personal: z.boolean().default(false) }), body); const k = docKind(b.kind); if (!k) throw new BadRequestException("Unknown document"); const personal = b.personal || !this.design.manages(u); if (personal) await this.design.need(u, "createPersonal", "Your organisation has not allowed you to create templates");
    const spec = cleanDoc(b.spec ?? buildDocSpec(k, b.design)); const d = await this.prisma.designDocument.create({ data: { tenantId: this.tid(u), ownerId: personal ? u.id : null, kind: k.key, name: b.name ?? k.name, spec: spec as object, status: personal ? "PUBLISHED" : "DRAFT", createdById: u.id } }); await this.design.version(u, "DOCUMENT", d.id, 1, d.name, "CREATED", { name: d.name, spec }); await this.audit.log(u, "design.document_created", { entityType: "DesignDocument", entityId: d.id, details: { name: d.name, kind: d.kind } }); return { id: d.id };
  }
  @Put(":id")
  async save(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    await this.one(u, id, true); const b = parse(z.object({ name: z.string().trim().min(2, "Name the template").max(120), spec: z.unknown(), note: z.string().max(200).optional() }), body); const spec = cleanDoc(b.spec); if (!spec.title) throw new BadRequestException("Add a title"); const bad = this.unknown(spec); if (bad.length) throw new BadRequestException(`Unknown placeholders: ${bad.map((k) => `{{${k}}}`).join(", ")}`);
    const d = await this.prisma.designDocument.update({ where: { id }, data: { name: b.name, spec: spec as object, version: { increment: 1 } } }); await this.design.version(u, "DOCUMENT", id, d.version, d.name, "SAVED", { name: d.name, spec }, b.note); return { ok: true, version: d.version };
  }
  @Post(":id/status")
  @HttpCode(200)
  async status(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const d = await this.one(u, id, true); const { status } = parse(z.object({ status: z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]) }), body); const bad = status === "PUBLISHED" ? this.unknown(cleanDoc(d.spec)) : []; if (bad.length) throw new BadRequestException(`Unknown placeholders: ${bad.join(", ")}`); await this.prisma.designDocument.update({ where: { id }, data: { status } }); await this.design.version(u, "DOCUMENT", id, d.version, d.name, status === "DRAFT" ? "UNPUBLISHED" : status, { name: d.name, spec: d.spec }); await this.audit.log(u, `design.document_${status.toLowerCase()}`, { entityType: "DesignDocument", entityId: id, details: { name: d.name } }); return { status };
  }
  @Post(":id/favorite")
  @HttpCode(200)
  async favorite(@CurrentUser() u: AuthUser, @Param("id") id: string) { const d = await this.one(u, id); const on = !d.favoriteBy.includes(u.id); await this.prisma.$executeRaw`UPDATE "DesignDocument" SET "favoriteBy" = ${on ? [...d.favoriteBy, u.id] : d.favoriteBy.filter((x) => x !== u.id)} WHERE id = ${id}`; return { favorite: on }; }
  @Post(":id/duplicate")
  async duplicate(@CurrentUser() u: AuthUser, @Param("id") id: string) { const d = await this.one(u, id); return this.create(u, { kind: d.kind, name: `${d.name} (copy)`.slice(0, 120), spec: d.spec }); }
  @Delete(":id")
  async remove(@CurrentUser() u: AuthUser, @Param("id") id: string) { const d = await this.one(u, id, true); if (d.uses > 0 || (d.status === "PUBLISHED" && !d.ownerId)) throw new BadRequestException("This template was used or is published. Archive it instead."); await this.design.version(u, "DOCUMENT", id, d.version, d.name, "DELETED", { name: d.name, spec: d.spec }); await this.prisma.designDocument.delete({ where: { id } }); return { ok: true }; }

  private async filled(u: AuthUser, spec: DocSpec, audience: string, b: z.infer<typeof fill>) {
    const tenantId = this.tid(u); if (b.bidId && !(await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: b.bidId }), select: { id: true } }))) throw new NotFoundException("Bid not found"); const { vars, countries } = await this.data.all(tenantId, u.id, { bidId: b.bidId, clientId: b.companyId });
    // What a vendor receives never names the client or the client's price.
    if (audience === "vendor") for (const k of ["client_name", "quotation_amount", "previous_amount"]) delete vars[k];
    const own = Object.fromEntries(Object.entries(b.vars).filter(([, v]) => v.trim())); const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { name: true, branding: true } }); const br = t.branding as { displayName?: string; logoUrl?: string };
    const all = { ...vars, ...own }; const keys = extractPlaceholders("", docTexts(spec)); return { spec: fillDoc(spec, all, countries), values: Object.fromEntries(keys.map((k) => [k, all[k] ?? ""])), missing: keys.filter((k) => !all[k]), company: br.displayName || t.name, logo: await logoBytes(this.prisma, tenantId, br.logoUrl) };
  }
  /** The filled document for the screen, also while it is being edited. */
  @Post("preview")
  @HttpCode(200)
  async preview(@CurrentUser() u: AuthUser, @Body() body: unknown) { const b = parse(fill.extend({ spec: z.unknown(), kind: z.string().max(40) }), body); const r = await this.filled(u, cleanDoc(b.spec), docKind(b.kind)?.audience ?? "client", b); return { spec: r.spec, values: r.values, missing: r.missing, company: r.company }; }

  @Post("file")
  @HttpCode(200)
  async file(@CurrentUser() u: AuthUser, @Body() body: unknown, @Res() res: Response) {
    const b = parse(fill.extend({ id: z.string().uuid().optional(), spec: z.unknown().optional(), kind: z.string().max(40).optional(), format: z.enum(["pdf", "docx"]) }), body); await this.design.need(u, "use", "Your organisation has not allowed you to use templates"); const d = b.id ? await this.one(u, b.id) : null; const spec = d ? cleanDoc(d.spec) : b.spec ? cleanDoc(b.spec) : null; if (!spec) throw new BadRequestException("Choose a document"); const r = await this.filled(u, spec, docKind(d?.kind ?? b.kind)?.audience ?? "client", b);
    const file = b.format === "pdf" ? await docPdf(r.spec, r) : await docWord(r.spec, r); if (d) { await this.prisma.$executeRaw`UPDATE "DesignDocument" SET "uses" = "uses" + 1, "usedAt" = now() WHERE id = ${d.id}`; await this.audit.log(u, "design.document_made", { entityType: "DesignDocument", entityId: d.id, details: { format: b.format, bidId: b.bidId } }); }
    const name = (r.spec.title || "document").replace(/[^\w\- ]+/g, "").trim().slice(0, 80) || "document"; res.setHeader("Content-Type", b.format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document"); res.setHeader("Content-Disposition", `attachment; filename="${name}.${b.format}"`); res.end(file);
  }
}
