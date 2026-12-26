import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Param, Patch, Post } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser } from "../common/decorators";
import { can, mayDo, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { FilesService } from "../files/files.service";
import { wordText } from "../ratecards/word-tables";
import { CompaniesService } from "./companies.service";

const MAX_TERMS = 20_000;
const FILE = /\.(pdf|docx?|txt|png|jpe?g)$/i;
const file = { name: z.string().trim().min(1).max(200).regex(FILE, "Use a PDF, Word, text or picture file"), mime: z.string().max(120).default("application/octet-stream"), dataBase64: z.string().min(1) };
const terms = z.string().trim().min(2, "Enter the terms").max(MAX_TERMS, "The terms can have at most 20,000 characters");

/** NDA, MSA, agreements and terms of one client. The terms are printed in its quotations and below the signature of their e-mails. */
@Controller("companies/:id/documents")
export class ClientDocumentsController {
  constructor(private prisma: PrismaService, private audit: AuditService, private companies: CompaniesService, private files: FilesService) {}

  private async company(u: AuthUser, id: string, action: "view" | "edit") {
    const c = await this.prisma.company.findFirst({ where: { id, tenantId: u.tenantId ?? "-" }, select: { id: true, type: true, tenantId: true } });
    if (!c) throw new NotFoundException("Not found");
    this.companies.assertAccess(u, c.type, "view");
    const sides = [...(c.type !== "VENDOR" ? ["client_documents"] : []), ...(["VENDOR", "BOTH"].includes(c.type) ? ["vendor_documents"] : [])];
    if (!sides.some((f) => (action === "view" ? can(u, f) : mayDo(u, f, "edit")))) throw new ForbiddenException(action === "view" ? "You do not have permission to open agreements and documents" : "You do not have permission to change agreements and documents");
    return c;
  }

  @Get()
  async list(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const c = await this.company(u, id, "view");
    const rows = await this.prisma.clientDocument.findMany({ where: { tenantId: c.tenantId, companyId: id, archivedAt: null, replacedById: null }, orderBy: { createdAt: "desc" } });
    const [files, people] = await Promise.all([this.files.meta(rows.flatMap((r) => r.attachmentId ?? [])), this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.createdById) } }, select: { id: true, name: true } })]);
    return rows.map((r) => ({ id: r.id, kind: r.kind, title: r.title, text: r.text, createdAt: r.createdAt, by: people.find((p) => p.id === r.createdById)?.name ?? null, file: files.find((f) => f.id === r.attachmentId) ?? null }));
  }

  /** The text of a Word file, to check it before it is saved as terms. Nothing is stored. */
  @Post("read")
  @HttpCode(200)
  async read(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    await this.company(u, id, "edit");
    const b = parse(z.object({ dataBase64: z.string().min(1) }), body);
    return { text: await wordText(Buffer.from(b.dataBase64, "base64")) };
  }

  @Post()
  async add(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const c = await this.company(u, id, "edit");
    const b = parse(z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("TERMS"), text: terms, file: z.object(file).nullish() }),
      z.object({ kind: z.enum(["NDA", "MSA", "AGREEMENT", "OTHER"]), title: z.string().trim().min(1).max(200).optional(), file: z.object(file) }),
    ]), body);
    if (b.kind === "TERMS" && c.type === "VENDOR") throw new BadRequestException("Only clients have terms for quotations");
    const stored = b.file ? await this.files.store(u, "client_document", b.file) : null;
    const d = await this.prisma.$transaction(async (tx) => {
      // One set of terms applies at a time. The one before stays in the archive.
      if (b.kind === "TERMS") await tx.clientDocument.updateMany({ where: { tenantId: c.tenantId, companyId: id, kind: "TERMS", archivedAt: null }, data: { archivedAt: new Date() } });
      return tx.clientDocument.create({ data: { tenantId: c.tenantId, companyId: id, kind: b.kind, title: b.kind === "TERMS" ? "Terms and conditions" : b.title ?? (stored?.name as string).replace(FILE, ""), text: b.kind === "TERMS" ? b.text : null, attachmentId: stored?.id, createdById: u.id } });
    });
    await this.audit.log(u, "company.document_added", { entityType: "company", entityId: id, details: { kind: b.kind, title: d.title, file: stored?.name } });
    return { id: d.id };
  }

  /** New wording of the terms. The wording before is kept as an archived row, with the same file. */
  @Patch(":docId")
  async reword(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("docId") docId: string, @Body() body: unknown) {
    const c = await this.company(u, id, "edit"); const b = parse(z.object({ text: terms }), body);
    const d = await this.prisma.clientDocument.findFirst({ where: { id: docId, tenantId: c.tenantId, companyId: id, kind: "TERMS", archivedAt: null } });
    if (!d) throw new NotFoundException("These terms were changed or removed in the meantime. Open the client again.");
    if (d.text === b.text) return { id: d.id };
    const n = await this.prisma.$transaction(async (tx) => {
      await tx.clientDocument.update({ where: { id: d.id }, data: { archivedAt: new Date() } });
      return tx.clientDocument.create({ data: { tenantId: d.tenantId, companyId: id, kind: "TERMS", title: d.title, text: b.text, attachmentId: d.attachmentId, createdById: u.id } });
    });
    await this.audit.log(u, "company.terms_changed", { entityType: "company", entityId: id });
    return { id: n.id };
  }

  @Post(":docId/archive")
  @HttpCode(200)
  async archive(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("docId") docId: string) {
    const c = await this.company(u, id, "edit");
    const n = await this.prisma.clientDocument.updateMany({ where: { id: docId, tenantId: c.tenantId, companyId: id, archivedAt: null }, data: { archivedAt: new Date() } });
    if (!n.count) throw new NotFoundException("Document not found");
    await this.audit.log(u, "company.document_removed", { entityType: "company", entityId: id, details: { documentId: docId } });
    return { ok: true };
  }
}
