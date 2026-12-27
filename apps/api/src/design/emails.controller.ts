import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, NotFoundException, Param, Post, Put, Query } from "@nestjs/common";
import { Prisma, type MailTemplate } from "@prisma/client";
import {
  AUDIENCE_CATEGORY, EMAIL_BLOCKS, EMAIL_CATEGORIES, EMAIL_DESIGNS, MAIL_PLACEHOLDERS, buildEmailDoc, emailActivity, emailDocProblems, isCompleteMail, mailUrl, renderMailTemplate, switchDesign, templateProblems,
  type EmailBlock, type EmailCategory, type EmailDoc,
} from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { type AuthUser } from "../common/context";
import { bidWhere } from "../common/scope";
import { parse, z } from "../common/zod";
import { sanitizeMailHtml } from "../smtp/sanitize";
import { SmtpService } from "../smtp/smtp.service";
import { DesignService } from "./design.service";
import { MailDataService } from "./mail-data";

const blockKinds = Object.keys(EMAIL_BLOCKS) as [string, ...string[]];
const small = z.union([z.string().max(300), z.number(), z.boolean(), z.null()]);
const docSchema = z.object({
  v: z.literal(1), design: z.enum(EMAIL_DESIGNS.map((d) => d.key) as [string, ...string[]]),
  settings: z.record(z.string().max(40), z.union([z.string().max(3000), z.number(), z.boolean(), z.null(), z.array(z.object({ network: z.string().max(30), url: z.string().max(500) })).max(12)])),
  blocks: z.array(z.object({
    id: z.string().min(1).max(60), kind: z.enum(blockKinds), data: z.record(z.string().max(40), z.unknown()), style: z.record(z.string().max(30), small).optional(),
    when: z.object({ key: z.string().max(60), op: z.enum(["filled", "is", "not"]), value: z.string().max(200).optional() }).nullable().optional(), component: z.string().max(60).nullable().optional(), detached: z.boolean().optional(),
  })).max(80, "A template can have at most 80 sections"),
});
const cleanDoc = (v: unknown): EmailDoc => {
  const d = parse(docSchema, v); if (JSON.stringify(d).length > 400_000) throw new BadRequestException("This template is too large");
  return { ...d, blocks: d.blocks.map((b) => ({ ...b, when: b.when ?? undefined, component: b.component ?? undefined })) } as unknown as EmailDoc;
};
const contentSchema = z.object({ name: z.string().trim().min(2, "Name the template").max(120), subject: z.string().trim().min(1, "Add a subject").max(300), doc: z.unknown().optional(), html: z.string().min(1).max(200_000).optional() });
const metaSchema = z.object({ folder: z.enum(Object.keys(EMAIL_CATEGORIES) as [EmailCategory, ...EmailCategory[]]).optional(), tags: z.array(z.string().trim().min(1).max(30)).max(12).optional(), sharedWith: z.array(z.enum(["admin", "member"])).optional(), editorIds: z.array(z.string().uuid()).max(100).optional() });
const LEGACY: Record<string, string> = { CLIENT: "BIDDING", VENDOR: "RFQ", INTERNAL: "INTERNAL", SYSTEM: "ACCOUNT" };
interface Draft { name: string; subject: string; doc: EmailDoc | null; html: string }

/** Designed e-mail templates: library, lifecycle, checks and test messages. */
@RequireFeature("design_studio", "view")
@Controller("design/emails")
export class DesignEmailsController {
  constructor(private prisma: PrismaService, private audit: AuditService, private design: DesignService, private data: MailDataService, private smtp: SmtpService) {}
  private tid = (u: AuthUser) => u.tenantId as string;

  private canEdit(u: AuthUser, t: MailTemplate, editAssigned: boolean) { return t.scope === "USER" ? t.ownerUserId === u.id : this.design.manages(u) || (editAssigned && t.editorIds.includes(u.id)); }
  private visible(u: AuthUser): Prisma.MailTemplateWhereInput {
    if (this.design.manages(u)) return { OR: [{ scope: "ORG" }, { ownerUserId: u.id }] };
    return { OR: [{ ownerUserId: u.id }, { editorIds: { has: u.id } }, { scope: "ORG", status: "PUBLISHED", active: true, sharedWith: { has: u.level } }] };
  }
  private async one(u: AuthUser, id: string, write = false) {
    await this.design.need(u, "view", "Your organisation has not given you access to templates");
    const t = await this.prisma.mailTemplate.findFirst({ where: { AND: [{ id, tenantId: this.tid(u) }, this.visible(u)] } }); if (!t) throw new NotFoundException("Template not found");
    if (write && !this.canEdit(u, t, await this.design.may(u, "editAssigned"))) throw new ForbiddenException("You cannot change this template");
    return t;
  }
  private async usage(tenantId: string, ids?: string[]) {
    const rows = await this.prisma.emailLog.groupBy({ by: ["templateId"], where: { tenantId, templateId: ids ? { in: ids } : { not: null }, kind: { not: "TEST" }, status: { in: ["SENT", "DELIVERED", "BOUNCED"] } }, _count: true, _max: { createdAt: true } });
    return new Map(rows.map((r) => [r.templateId as string, { sent: r._count, last: r._max.createdAt }]));
  }
  private async uses(tenantId: string) {
    const d = await this.design.settings(tenantId); const auto = await this.prisma.mailAutomation.findMany({ where: { tenantId, active: true }, select: { templateId: true } });
    const def = new Map<string, string[]>(); for (const [a, id] of Object.entries(d.defaults)) def.set(id, [...(def.get(id) ?? []), a]); return { def, auto: new Set(auto.map((a) => a.templateId)) };
  }
  private view(u: AuthUser, t: MailTemplate, x: { usage: Awaited<ReturnType<DesignEmailsController["usage"]>>; uses: Awaited<ReturnType<DesignEmailsController["uses"]>>; editAssigned: boolean; names?: Record<string, string> }) {
    const { favoriteBy, html, draft, ...rest } = t; const defaultFor = x.uses.def.get(t.id) ?? [];
    return { ...rest, designed: !!t.doc || isCompleteMail(html), favorite: favoriteBy.includes(u.id), hasDraft: !!draft, defaultFor, automated: x.uses.auto.has(t.id), /** Published and used by SampBidX itself */ inUse: t.status === "PUBLISHED" && (defaultFor.length > 0 || x.uses.auto.has(t.id)), sent: x.usage.get(t.id)?.sent ?? 0, lastUsed: x.usage.get(t.id)?.last ?? null, canEdit: this.canEdit(u, t, x.editAssigned), canPublish: t.scope === "USER" ? t.ownerUserId === u.id : this.design.manages(u), updatedBy: x.names?.[t.updatedById ?? t.createdById] ?? null };
  }

  @Get()
  async list(@CurrentUser() u: AuthUser, @Query() q: Record<string, string | undefined>) {
    await this.design.need(u, "view", "Your organisation has not given you access to templates");
    const and: Prisma.MailTemplateWhereInput[] = [{ tenantId: this.tid(u) }, this.visible(u), { OR: [{ design: { not: null } }, { html: { contains: "<html", mode: "insensitive" } }] }];
    if (q.status) and.push({ status: q.status }); else and.push({ status: { not: "ARCHIVED" } });
    if (q.folder) and.push({ folder: q.folder }); if (q.activity) and.push({ activity: q.activity }); if (q.design) and.push({ design: q.design }); if (q.tag) and.push({ tags: { has: q.tag } }); if (q.favorite) and.push({ favoriteBy: { has: u.id } }); if (q.mine) and.push({ ownerUserId: u.id });
    if (q.q) { const s = q.q.trim().slice(0, 100); and.push({ OR: [{ name: { contains: s, mode: "insensitive" } }, { subject: { contains: s, mode: "insensitive" } }, { tags: { has: s.toLowerCase() } }] }); }
    const [rows, usage, uses, editAssigned, all] = await Promise.all([this.prisma.mailTemplate.findMany({ where: { AND: and }, orderBy: { updatedAt: "desc" }, take: 500 }), this.usage(this.tid(u)), this.uses(this.tid(u)), this.design.may(u, "editAssigned"), this.prisma.mailTemplate.findMany({ where: { AND: and.slice(0, 3) }, select: { tags: true, status: true, folder: true } })]);
    const names = await this.design.names(rows.map((r) => r.updatedById ?? r.createdById)); let out = rows.map((t) => this.view(u, t, { usage, uses, editAssigned, names }));
    if (q.sort === "used") out = out.sort((a, b) => b.sent - a.sent); else if (q.sort === "recent") out = out.filter((t) => t.lastUsed).sort((a, b) => +(b.lastUsed as Date) - +(a.lastUsed as Date)); else if (q.sort === "name") out = out.sort((a, b) => a.name.localeCompare(b.name));
    const count = (k: "status" | "folder") => all.reduce<Record<string, number>>((s, t) => { const v = t[k]; if (v) s[v] = (s[v] ?? 0) + 1; return s; }, {});
    const d = await this.design.settings(this.tid(u));
    return { rows: out, tags: [...new Set(all.flatMap((t) => t.tags))].sort(), statuses: count("status"), folders: count("folder"), designs: this.design.manages(u) ? null : d.designs, brand: await this.design.brand(this.tid(u)), organisation: await this.data.organisation(this.tid(u)), components: await this.design.components(this.tid(u)), canCreate: this.design.manages(u) || (await this.design.may(u, "createPersonal")), manages: this.design.manages(u) };
  }

  /** Real values for a preview: from a bid, a client or a vendor. */
  @Get("data")
  async values(@CurrentUser() u: AuthUser, @Query("bidId") bidId?: string, @Query("clientId") clientId?: string) {
    if (bidId && !(await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: bidId }), select: { id: true } }))) throw new NotFoundException("Bid not found");
    return (await this.data.all(this.tid(u), u.id, { bidId, clientId })).vars;
  }

  @Get(":id")
  async get(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const t = await this.one(u, id); const [usage, uses, editAssigned, names] = await Promise.all([this.usage(this.tid(u), [id]), this.uses(this.tid(u)), this.design.may(u, "editAssigned"), this.design.names([t.updatedById ?? t.createdById])]); const v = this.view(u, t, { usage, uses, editAssigned, names });
    const recent = v.canEdit ? await this.prisma.emailLog.findMany({ where: { tenantId: this.tid(u), templateId: id }, orderBy: { createdAt: "desc" }, take: 15, select: { id: true, kind: true, status: true, to: true, subject: true, createdAt: true, error: true } }) : [];
    return { ...v, html: t.html, draft: v.canEdit ? t.draft : null, problems: this.problems(this.current(t)), recent, testSend: await this.design.may(u, "testSend"), brand: await this.design.brand(this.tid(u)), organisation: await this.data.organisation(this.tid(u)), components: await this.design.components(this.tid(u)), people: this.design.manages(u) ? await this.prisma.user.findMany({ where: { tenantId: this.tid(u), status: "ACTIVE", role: { not: "SUPER_ADMIN" } }, select: { id: true, name: true, email: true }, orderBy: { name: "asc" }, take: 500 }) : [] };
  }

  /** What is being worked on: the waiting changes, or the template itself. */
  private current(t: MailTemplate): Draft { return (t.draft as unknown as Draft | null) ?? { name: t.name, subject: t.subject, doc: t.doc as unknown as EmailDoc | null, html: t.html }; }
  private problems(d: Draft, activity?: string | null): { errors: string[]; notes: string[] } {
    const errors = [...templateProblems(d.subject, d.html), ...(d.doc ? emailDocProblems(d.doc) : [])]; const notes: string[] = [];
    if (!d.doc) for (const m of d.html.matchAll(/href="([^"]*)"/gi)) if (!mailUrl(m[1])) errors.push(`The link ${m[1] || "(empty)"} is not valid`);
    const a = emailActivity(activity); if (a?.must?.length && !a.must.some((k) => d.html.includes(`{{${k}`))) errors.push(`This e-mail needs one of these: ${a.must.map((k) => `{{${k}}}`).join(", ")}`);
    if (d.html.length > 100_000) notes.push("The message is longer than 100 KB. Gmail cuts such messages off.");
    if (/<img(?![^>]*\balt="[^"]+")/i.test(d.html)) notes.push("A picture has no description for people who cannot see it.");
    if (d.doc?.blocks.some((b: EmailBlock) => b.kind === "attachments")) notes.push("The text announces attached files. Attach them when you send the message.");
    if (d.subject.length > 90) notes.push("Long subjects are cut off on phones.");
    return { errors: [...new Set(errors)], notes };
  }
  private async content(u: AuthUser, b: z.infer<typeof contentSchema>): Promise<Draft> {
    if (b.doc) { const doc = cleanDoc(b.doc); return { name: b.name, subject: b.subject, doc, html: await this.design.render(this.tid(u), doc) }; }
    if (!b.html) throw new BadRequestException("Write the template");
    if (!isCompleteMail(b.html)) throw new BadRequestException("The HTML must be a whole e-mail with <html> and <body>");
    return { name: b.name, subject: b.subject, doc: null, html: sanitizeMailHtml(b.html) };
  }

  @Post()
  async create(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ activity: z.string().max(60).nullable().optional(), design: z.string().max(40).optional(), name: z.string().trim().min(2).max(120).optional(), subject: z.string().trim().min(1).max(300).optional(), doc: z.unknown().optional(), personal: z.boolean().default(false) }).merge(metaSchema), body);
    const a = b.activity ? emailActivity(b.activity) : undefined; if (b.activity && !a) throw new BadRequestException("Unknown activity");
    const personal = b.personal || !this.design.manages(u); if (personal) await this.design.need(u, "createPersonal", "Your organisation has not allowed you to create templates");
    const d = await this.design.settings(this.tid(u)); const design = b.design ?? d.defaultDesign; if (!EMAIL_DESIGNS.some((x) => x.key === design)) throw new BadRequestException("Unknown design");
    if (!this.design.manages(u) && d.designs && !d.designs.includes(design)) throw new ForbiddenException("Your organisation has not released this design");
    if (personal && a?.systemKey) throw new ForbiddenException("Account and security e-mails belong to the organisation");
    const doc = b.doc ? cleanDoc(b.doc) : a ? buildEmailDoc(a, design) : ({ v: 1, design, settings: { useBrand: true }, blocks: [{ id: "b1", kind: "hero", data: { eyebrow: "", title: "Write a clear title", subtitle: "" } }, { id: "b2", kind: "text", data: { html: "Hello {{recipient_name|there}},<br><br>Write your message here." } }, { id: "b3", kind: "signature", data: { closing: "Kind regards," } }] } as EmailDoc);
    const folder = b.folder ?? (a ? AUDIENCE_CATEGORY[a.audience] : "CUSTOM"); const label = EMAIL_DESIGNS.find((x) => x.key === design)!.name;
    const t = await this.prisma.mailTemplate.create({ data: {
      tenantId: this.tid(u), name: b.name ?? `${a?.name ?? "New template"} (${label})`, subject: b.subject ?? a?.subject ?? "A message from {{organization_name}}", html: await this.design.render(this.tid(u), doc), doc: doc as object, design, activity: a?.key ?? null, folder, category: LEGACY[folder] ?? "GENERAL", tags: b.tags ?? [],
      scope: personal ? "USER" : "ORG", ownerUserId: personal ? u.id : null, sharedWith: personal ? [] : b.sharedWith ?? (a?.audience === "system" ? [] : ["admin", "member"]), status: "DRAFT", active: false, createdById: u.id, updatedById: u.id,
    } });
    await this.design.version(u, "EMAIL", t.id, 1, t.name, "CREATED", { name: t.name, subject: t.subject, doc, html: t.html }); await this.audit.log(u, "design.template_created", { entityType: "MailTemplate", entityId: t.id, details: { name: t.name, design, activity: t.activity } });
    return { id: t.id };
  }

  /** Saves the work. A published template stays as it is until the changes are published. */
  @Put(":id")
  async save(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const t = await this.one(u, id, true); const b = parse(contentSchema.merge(metaSchema).extend({ updatedAt: z.string().optional(), note: z.string().max(200).optional() }), body);
    if (t.status === "ARCHIVED") throw new BadRequestException("Restore this template first");
    if (b.updatedAt && +new Date(b.updatedAt) !== +t.updatedAt) throw new ConflictException("Someone else changed this template in the meantime. Open it again before you save.");
    const c = await this.content(u, b); const live = t.status === "PUBLISHED" || t.status === "SCHEDULED"; const m = this.design.manages(u);
    const meta = { ...(b.tags ? { tags: [...new Set(b.tags.map((x) => x.toLowerCase()))] } : {}), ...(b.folder ? { folder: b.folder, category: LEGACY[b.folder] ?? "GENERAL" } : {}), ...(m && t.scope === "ORG" && b.sharedWith ? { sharedWith: b.sharedWith } : {}), ...(m && t.scope === "ORG" && b.editorIds ? { editorIds: b.editorIds } : {}) };
    const saved = await this.prisma.mailTemplate.update({ where: { id }, data: { ...meta, updatedById: u.id, ...(live ? { draft: c as object, testedAt: null } : { name: c.name, subject: c.subject, doc: c.doc ? (c.doc as object) : Prisma.DbNull, html: c.html, design: c.doc?.design ?? t.design, draft: Prisma.DbNull, version: { increment: 1 }, status: "DRAFT", testedAt: null }) } });
    await this.design.version(u, "EMAIL", id, live ? t.version + 1 : saved.version, c.name, live ? "DRAFT_SAVED" : "SAVED", c, b.note);
    return { ok: true, updatedAt: saved.updatedAt, status: saved.status, hasDraft: live, problems: this.problems(c, t.activity) };
  }

  /** Leaves the published version as it is and forgets the waiting changes. */
  @Post(":id/discard")
  @HttpCode(200)
  async discard(@CurrentUser() u: AuthUser, @Param("id") id: string) { await this.one(u, id, true); await this.prisma.mailTemplate.update({ where: { id }, data: { draft: Prisma.DbNull } }); return { ok: true }; }

  @Post(":id/status")
  @HttpCode(200)
  async status(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const t = await this.one(u, id, true); const b = parse(z.object({ action: z.enum(["review", "publish", "schedule", "unpublish", "archive", "restore"]), publishAt: z.coerce.date().optional(), untested: z.boolean().default(false), note: z.string().max(200).optional() }), body);
    const publishes = !["review", "restore"].includes(b.action); if (publishes && t.scope === "ORG" && !this.design.manages(u)) throw new ForbiddenException("Hand the template in for review. A Super Admin publishes it.");
    if (b.action === "publish" || b.action === "schedule") {
      const p = this.problems(this.current(t), t.activity); if (p.errors.length) throw new BadRequestException({ message: `Correct this first: ${p.errors.slice(0, 4).join("; ")}`, problems: p.errors });
      if (!t.testedAt && !b.untested) throw new BadRequestException({ message: "Send a test e-mail first, or confirm that you publish without a test", untested: true });
    }
    if (b.action === "publish") { await publishTemplate(this.prisma, this.design, t, u, b.note); }
    else if (b.action === "schedule") {
      if (!b.publishAt || +b.publishAt < Date.now() + 30_000) throw new BadRequestException("Choose a time in the future"); 
      // A template that is already published stays in use until the changes go live.
      await this.prisma.mailTemplate.update({ where: { id }, data: { publishAt: b.publishAt, ...(t.status === "PUBLISHED" ? {} : { status: "SCHEDULED", active: false }) } }); await this.design.version(u, "EMAIL", id, t.version, t.name, "SCHEDULED", this.current(t), b.note);
    } else {
      const status = { review: "PREVIEW", unpublish: "DRAFT", archive: "ARCHIVED", restore: "DRAFT" }[b.action];
      if (b.action === "review" && t.status === "PUBLISHED") throw new BadRequestException("Published templates are not handed in again; save your changes and ask a Super Admin to publish them");
      if (["unpublish", "archive"].includes(b.action)) { const a = await this.prisma.mailAutomation.findFirst({ where: { tenantId: this.tid(u), templateId: id, active: true } }); if (a) throw new BadRequestException(`The automatic e-mail "${a.name}" uses this template. Switch it off or choose another template first.`); await this.clearDefault(u, id); }
      await this.prisma.mailTemplate.update({ where: { id }, data: { status, active: false, publishAt: null, archivedAt: b.action === "archive" ? new Date() : null } }); await this.design.version(u, "EMAIL", id, t.version, t.name, { review: "SUBMITTED", unpublish: "UNPUBLISHED", archive: "ARCHIVED", restore: "RESTORED" }[b.action], this.current(t), b.note);
    }
    await this.audit.log(u, `design.template_${b.action}`, { entityType: "MailTemplate", entityId: id, details: { name: t.name, publishAt: b.publishAt } });
    const n = await this.prisma.mailTemplate.findUniqueOrThrow({ where: { id } }); return { status: n.status, publishAt: n.publishAt, updatedAt: n.updatedAt, hasDraft: !!n.draft };
  }
  private async clearDefault(u: AuthUser, id: string) {
    const d = await this.design.settings(this.tid(u)); if (!Object.values(d.defaults).includes(id)) return;
    await this.design.save(u, (x) => { x.defaults = Object.fromEntries(Object.entries(x.defaults).filter(([, v]) => v !== id)); }, "The default template was taken out of use");
  }

  /** The template SampBidX and its people use for an activity. */
  @Post(":id/default")
  @HttpCode(200)
  async makeDefault(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    this.design.needSuper(u, "Only Super Admins choose the default template"); const t = await this.one(u, id, true); const b = parse(z.object({ activity: z.string().max(60), on: z.boolean().default(true) }), body); const a = emailActivity(b.activity); if (!a) throw new BadRequestException("Unknown activity");
    if (b.on && (t.status !== "PUBLISHED" || t.scope !== "ORG")) throw new BadRequestException("Publish the template first");
    if (b.on && a.must?.length && !a.must.some((k) => t.html.includes(`{{${k}`))) throw new BadRequestException(`An e-mail for "${a.name}" needs one of these: ${a.must.map((k) => `{{${k}}}`).join(", ")}`);
    await this.design.save(u, (d) => { if (b.on) d.defaults[a.key] = id; else delete d.defaults[a.key]; }, `${b.on ? t.name : "No template"} is the default for "${a.name}"`); await this.audit.log(u, "design.default_template", { entityType: "MailTemplate", entityId: id, details: { activity: a.key, on: b.on } }); return { ok: true };
  }

  @Post(":id/favorite")
  @HttpCode(200)
  async favorite(@CurrentUser() u: AuthUser, @Param("id") id: string) { const t = await this.one(u, id); const on = !t.favoriteBy.includes(u.id); await this.prisma.$executeRaw`UPDATE "MailTemplate" SET "favoriteBy" = ${on ? [...t.favoriteBy, u.id] : t.favoriteBy.filter((x) => x !== u.id)} WHERE id = ${id}`; return { favorite: on }; }

  @Post(":id/duplicate")
  async duplicate(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const t = await this.one(u, id); const b = parse(z.object({ design: z.string().max(40).optional(), personal: z.boolean().default(false), name: z.string().trim().min(2).max(120).optional() }), body ?? {}); const c = this.canEdit(u, t, true) ? this.current(t) : { name: t.name, subject: t.subject, doc: t.doc as unknown as EmailDoc | null, html: t.html };
    if (!c.doc) { const personal = b.personal || !this.design.manages(u); if (personal) await this.design.need(u, "createPersonal", "Your organisation has not allowed you to create templates"); const n = await this.prisma.mailTemplate.create({ data: { tenantId: this.tid(u), name: b.name ?? `${c.name} (copy)`.slice(0, 120), subject: c.subject, html: c.html, activity: t.activity, folder: t.folder, category: t.category, tags: t.tags, scope: personal ? "USER" : "ORG", ownerUserId: personal ? u.id : null, status: "DRAFT", active: false, createdById: u.id } }); return { id: n.id }; }
    return this.create(u, { activity: t.activity, doc: b.design ? switchDesign(c.doc, b.design) : c.doc, design: b.design ?? c.doc.design, name: b.name ?? `${c.name} (copy)`.slice(0, 120), subject: c.subject, personal: b.personal, folder: t.folder ?? undefined, tags: t.tags });
  }

  @Delete(":id")
  async remove(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const t = await this.one(u, id, true); if (!["DRAFT", "ARCHIVED", "PREVIEW", "TESTING"].includes(t.status)) throw new BadRequestException("Archive the template first");
    if (await this.prisma.emailLog.count({ where: { tenantId: this.tid(u), templateId: id, kind: { not: "TEST" } } })) throw new BadRequestException("E-mails were sent with this template. It stays in the archive for the records.");
    await this.design.version(u, "EMAIL", id, t.version, t.name, "DELETED", { ...this.current(t), activity: t.activity, folder: t.folder, scope: t.scope }); await this.prisma.mailTemplate.delete({ where: { id } }); await this.audit.log(u, "design.template_deleted", { entityType: "MailTemplate", entityId: id, details: { name: t.name } }); return { ok: true };
  }

  /** A real message through the organisation's own mail connection. Missing values are filled with samples and the subject says that it is a test. */
  @Post(":id/test")
  @HttpCode(200)
  async test(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const t = await this.one(u, id); await this.design.need(u, "testSend", "Your organisation has not allowed you to send test e-mails"); const b = parse(z.object({ to: z.string().trim().toLowerCase().email("Enter a valid address").optional(), bidId: z.string().uuid().nullable().optional() }), body ?? {});
    const c = this.canEdit(u, t, true) ? this.current(t) : { ...this.current({ ...t, draft: null }) }; const p = this.problems(c, t.activity); if (p.errors.length) throw new BadRequestException({ message: `Correct this first: ${p.errors.slice(0, 4).join("; ")}`, problems: p.errors });
    if (b.to && b.to !== u.email && !this.design.manages(u)) { const known = await this.prisma.user.findFirst({ where: { tenantId: this.tid(u), email: b.to }, select: { id: true } }); if (!known) throw new ForbiddenException("Test e-mails go to people of your organisation"); }
    const real = Object.fromEntries(Object.entries(await this.values(u, b.bidId ?? undefined)).filter(([, v]) => v)); const r = renderMailTemplate(c.subject, c.html, { ...Object.fromEntries(MAIL_PLACEHOLDERS.map((x) => [x.key, x.sample])), organization_logo: null, ...real });
    if (r.unknown.length || r.missing.length) throw new BadRequestException(`These placeholders have no value: ${[...r.unknown, ...r.missing].join(", ")}`);
    if ((await this.prisma.emailLog.count({ where: { sentById: u.id, kind: "TEST", createdAt: { gte: new Date(Date.now() - 3600_000) } } })) >= 40) throw new BadRequestException("You sent 40 test e-mails in the last hour. Try again later.");
    const to = b.to ?? u.email; const s = await this.smtp.send(this.tid(u), u.id, { to: [to], subject: `[Test] ${r.subject}`, html: r.html, text: r.text }, { kind: "TEST", templateId: id });
    if (!s.ok) throw new BadRequestException({ message: `The test e-mail was not sent: ${s.error}`, id: s.log.id });
    if (this.canEdit(u, t, true)) await this.prisma.$executeRaw`UPDATE "MailTemplate" SET "testedAt" = now(), "status" = CASE WHEN "status" IN ('DRAFT','PREVIEW') THEN 'TESTING' ELSE "status" END WHERE id = ${id}`;
    await this.audit.log(u, "design.template_tested", { entityType: "MailTemplate", entityId: id, details: { to } }); return { ok: true, to, id: s.log.id };
  }
}

/** Puts the waiting version of a template to use. */
export async function publishTemplate(prisma: PrismaService, design: DesignService, t: MailTemplate, u: AuthUser | null, note?: string | null) {
  const c = (t.draft as unknown as Draft | null) ?? { name: t.name, subject: t.subject, doc: t.doc as unknown as EmailDoc | null, html: t.html }; const html = c.doc ? await design.render(t.tenantId, c.doc) : c.html;
  const saved = await prisma.mailTemplate.update({ where: { id: t.id }, data: { name: c.name, subject: c.subject, doc: c.doc ? (c.doc as object) : Prisma.DbNull, design: c.doc?.design ?? t.design, html, draft: Prisma.DbNull, status: "PUBLISHED", active: true, publishAt: null, publishedAt: new Date(), archivedAt: null, version: t.publishedAt || t.draft ? { increment: 1 } : t.version } });
  await design.version(u, "EMAIL", t.id, saved.version, saved.name, "PUBLISHED", { ...c, html }, note, t.tenantId); return saved;
}
