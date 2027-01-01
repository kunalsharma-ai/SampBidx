import { BadRequestException, Body, ConflictException, Controller, Delete, Get, NotFoundException, Param, Patch, Post, Put, Query, Res } from "@nestjs/common";
import type { Prisma, SiteEntry } from "@prisma/client";
import type { Response } from "express";
import { randomUUID } from "node:crypto";
import { SITE_KINDS, countryName, entryPath, cleanSite, siteKind, siteSetting, siteWords, type SiteData, type SiteField, type SiteProblem } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CatalogService } from "../common/catalog.service";
import { sendCsv } from "../common/csv";
import { CurrentUser, Platform } from "../common/decorators";
import type { AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { FilesService } from "../files/files.service";
import { SmtpService } from "../smtp/smtp.service";
import { FreeSignupService } from "../auth/free-signup.service";
import { EnquiryService, enquiryRef, wish } from "./enquiries";
import { SiteService, changed } from "./site.service";

const STATES = ["NEW", "OPEN", "DONE", "SPAM"] as const;
const PICTURES: Record<string, (b: Buffer) => boolean> = {
  "image/png": (b) => b.subarray(0, 4).toString("hex") === "89504e47", "image/jpeg": (b) => b.subarray(0, 3).toString("hex") === "ffd8ff", "image/gif": (b) => b.subarray(0, 4).toString() === "GIF8",
  "image/webp": (b) => b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP", "image/svg+xml": (b) => /<svg[\s>]/i.test(b.subarray(0, 2000).toString()),
};
const wrong = (p: SiteProblem[]) => new BadRequestException({ message: p[0]?.message ?? "Please check the fields", fields: p });
const json = (d: unknown) => d as Prisma.InputJsonObject;

/** The Console's side of the public website. Only Console Admins reach it; organisations have no part in it. */
@Platform()
@Controller("console/site")
export class ConsoleSiteController {
  constructor(private prisma: PrismaService, private audit: AuditService, private catalog: CatalogService, private site: SiteService, private enquiries: EnquiryService, private files: FilesService, private smtp: SmtpService, private free: FreeSignupService) {}

  private async one(id: string) { const e = await this.prisma.siteEntry.findUnique({ where: { id } }); if (!e) throw new NotFoundException("This entry was not found"); return e; }
  private title = (e: Pick<SiteEntry, "kind" | "draft">) => String((e.draft as SiteData)[siteKind(e.kind)?.title ?? "title"] ?? "");
  private async log(u: AuthUser, what: string, e: Pick<SiteEntry, "id" | "kind" | "draft">, more: object = {}) {
    this.site.invalidate();
    await this.audit.log(u, `platform.website_${what}`, { tenantId: null, entityType: "site_entry", entityId: e.id, details: { kind: siteKind(e.kind)?.one, title: this.title(e), ...more } });
  }

  // ---------- Overview ----------
  @Get()
  async overview() {
    const [entries, settings, enquiries, features, address, mail, media] = await Promise.all([
      this.prisma.siteEntry.findMany({ select: { kind: true, status: true, draft: true, live: true } }), this.site.settings(), this.prisma.siteEnquiry.groupBy({ by: ["status"], _count: true }), this.site.offFeatures(),
      this.enquiries.address("SUPPORT"), this.smtp.canDeliverAccountMail(null), this.prisma.attachment.count({ where: { scope: "site_media" } }),
    ]);
    const kinds = SITE_KINDS.map((k) => {
      const own = entries.filter((e) => e.kind === k.key), pub = own.filter((e) => e.status === "PUBLISHED");
      return { key: k.key, published: pub.length, drafts: own.filter((e) => e.status === "DRAFT").length, archived: own.filter((e) => e.status === "ARCHIVED").length, changed: pub.filter(changed).length, hidden: pub.filter((e) => features.hides(e.live as SiteData)).length };
    });
    return { on: settings.pages.on === true, kinds, enquiries: Object.fromEntries(STATES.map((s) => [s, enquiries.find((x) => x.status === s)?._count ?? 0])), address, mailReady: mail, media, origin: process.env.WEB_ORIGIN ?? "http://localhost:3000" };
  }

  /** What the forms of the Console can choose from. */
  @Get("options")
  async options() {
    const [entries, features, plans, free] = await Promise.all([
      this.prisma.siteEntry.findMany({ where: { kind: { in: ["FEATURE_GROUP", "SOLUTION", "SCREEN", "FAQ_CATEGORY", "FAQ", "ARTICLE_CATEGORY", "ARTICLE"] }, status: { not: "ARCHIVED" } }, orderBy: [{ kind: "asc" }, { sort: "asc" }], select: { key: true, kind: true, draft: true } }),
      this.catalog.features(), this.prisma.plan.findMany({ where: { status: "ACTIVE", forTenantId: null }, orderBy: { price: "asc" }, select: { id: true, name: true, price: true, currency: true, billingCycle: true } }), this.free.plan(),
    ]);
    return {
      refs: entries.map((e) => ({ kind: e.kind, key: e.key, title: this.title(e) })), features: features.map((f) => ({ key: f.key, name: f.name, on: f.implemented && f.enabled && !f.locked })),
      plans: plans.map((p) => ({ id: p.id, name: p.name, price: Number(p.price), currency: p.currency, cycle: p.billingCycle, signup: p.id === free?.id })),
    };
  }

  /** A link that opens the website with everything that is not published yet. */
  @Get("preview")
  preview() { return { url: `${process.env.WEB_ORIGIN ?? "http://localhost:3000"}/api/public/site/preview?token=${encodeURIComponent(this.site.previewToken())}` }; }

  // ---------- Search engines ----------
  /** The check of every public page, and what visitors did after they found one. */
  @Get("seo")
  async seo() {
    const since = new Date(Date.now() - 90 * 86_400_000);
    const [report, by] = await Promise.all([this.site.seo(), this.prisma.siteEnquiry.groupBy({ by: ["landing", "kind"], where: { createdAt: { gt: since }, status: { not: "SPAM" } }, _count: true })]);
    const from = new Map<string, { landing: string; demo: number; other: number }>();
    for (const r of by) { const k = r.landing || "", x = from.get(k) ?? { landing: k, demo: 0, other: 0 }; if (r.kind === "DEMO") x.demo += r._count; else x.other += r._count; from.set(k, x); }
    return { ...report, enquiries: [...from.values()].sort((a, b) => b.demo + b.other - a.demo - a.other).slice(0, 20) };
  }

  // ---------- Entries ----------
  private view(e: SiteEntry, hides: (d: SiteData | null) => boolean) {
    return { id: e.id, kind: e.kind, key: e.key, title: this.title(e), status: e.status, changed: changed(e), hidden: hides(e.draft as SiteData), builtin: e.builtin, edited: e.edited, sort: e.sort, updatedAt: e.updatedAt, by: e.updatedByName, publishedAt: e.publishedAt };
  }
  @Get("entries")
  async entries(@Query("kind") kind: string, @Query("q") q = "") {
    if (!siteKind(kind)) throw new BadRequestException("Unknown kind of entry");
    const [rows, features, votes] = await Promise.all([
      this.prisma.siteEntry.findMany({ where: { kind }, orderBy: [{ sort: "asc" }, { createdAt: "asc" }] }), this.site.offFeatures(),
      kind === "ARTICLE" ? this.prisma.siteFeedback.groupBy({ by: ["entryId", "helpful"], _count: true }) : Promise.resolve([]),
    ]);
    const count = (id: string, helpful: boolean) => votes.find((v) => v.entryId === id && v.helpful === helpful)?._count ?? 0, find = q.trim().toLowerCase();
    return rows.filter((e) => !find || `${this.title(e)} ${siteWords(e.draft as SiteData)}`.toLowerCase().includes(find)).map((e) => {
      const d = e.draft as SiteData;
      return { ...this.view(e, features.hides), image: String(d.image ?? ""), in: String(d.category ?? d.group ?? d.place ?? d.layout ?? ""), ...(kind === "ARTICLE" ? { yes: count(e.id, true), no: count(e.id, false) } : {}) };
    });
  }
  @Get("entries/:id")
  async entry(@Param("id") id: string) {
    const e = await this.one(id), features = await this.site.offFeatures();
    const comments = e.kind === "ARTICLE" ? await this.prisma.siteFeedback.findMany({ where: { entryId: id, comment: { not: "" } }, orderBy: { createdAt: "desc" }, take: 20, select: { helpful: true, comment: true, createdAt: true } }) : [];
    return { ...this.view(e, features.hides), data: e.draft, live: e.live, comments };
  }

  private clean(kind: string, raw: unknown, publish: boolean): SiteData {
    const k = siteKind(kind); if (!k) throw new BadRequestException("Unknown kind of entry");
    const { data, problems } = cleanSite(k.fields as SiteField[], raw);
    // A draft may be unfinished, but it needs a name, and what is there has to be valid.
    const stop = publish ? problems : problems.filter((p) => p.path === k.title || !p.message.endsWith(" is missing"));
    if (stop.length) throw wrong(stop);
    return data;
  }
  private async publishData(e: Pick<SiteEntry, "id" | "kind">, data: SiteData) {
    const slug = (data.slug as string) || null;
    if (slug && (await this.prisma.siteEntry.findFirst({ where: { kind: e.kind, slug, id: { not: e.id } }, select: { id: true } }))) throw wrong([{ path: "slug", message: "Another entry already uses this address" }]);
    await this.moved(e, slug ?? "");
    return { status: "PUBLISHED", draft: json(data), live: json(data), slug, publishedAt: new Date() };
  }
  /** A page that gets another address leaves a redirect behind, so links and search results keep working. */
  private async moved(e: Pick<SiteEntry, "id" | "kind">, slug: string) {
    const was = (await this.prisma.siteEntry.findUnique({ where: { id: e.id }, select: { slug: true, status: true } })), from = was?.status === "PUBLISHED" ? entryPath(e.kind, was.slug ?? "") : "", to = entryPath(e.kind, slug);
    const old = await this.prisma.siteEntry.findMany({ where: { kind: "REDIRECT", status: "PUBLISHED" } });
    // The address is used again: a redirect away from it would never be reached and only confuse.
    if (to) await this.prisma.siteEntry.deleteMany({ where: { id: { in: old.filter((r) => !r.builtin && (r.live as SiteData)?.from === to).map((r) => r.id) } } });
    if (!from || !to || from === to || old.some((r) => (r.live as SiteData)?.from === from)) return;
    const id = randomUUID(), data = json({ from, to, type: "permanent" });
    await this.prisma.siteEntry.create({ data: { id, kind: "REDIRECT", key: `redirect-${id.slice(0, 8)}`, sort: 0, status: "PUBLISHED", draft: data, live: data, edited: true, publishedAt: new Date(), updatedByName: "SampBidx" } });
  }

  @Post("entries")
  async create(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ kind: z.string(), data: z.record(z.string(), z.unknown()), publish: z.boolean().default(false) }), body), data = this.clean(b.kind, b.data, b.publish);
    const last = await this.prisma.siteEntry.aggregate({ where: { kind: b.kind }, _max: { sort: true } }), id = randomUUID();
    const e = await this.prisma.siteEntry.create({ data: { id, kind: b.kind, key: `${b.kind.toLowerCase().replace(/_/g, "-")}-${id.slice(0, 8)}`, sort: (last._max.sort ?? 0) + 10, draft: json(data), edited: true, updatedByName: u.name, ...(b.publish ? await this.publishData({ id, kind: b.kind }, data) : {}) } });
    await this.log(u, b.publish ? "published" : "added", e);
    return this.entry(e.id);
  }

  @Put("entries/:id")
  async save(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ data: z.record(z.string(), z.unknown()), publish: z.boolean().default(false), updatedAt: z.string().optional() }), body), e = await this.one(id);
    if (e.status === "ARCHIVED") throw new BadRequestException("Restore this entry before you change it");
    const data = this.clean(e.kind, b.data, b.publish), before = e.draft;
    const n = await this.prisma.siteEntry.updateMany({ where: { id, ...(b.updatedAt ? { updatedAt: new Date(b.updatedAt) } : {}) }, data: { draft: json(data), edited: true, updatedByName: u.name, ...(b.publish ? await this.publishData(e, data) : {}) } });
    if (!n.count) throw new ConflictException("Somebody else changed this entry in the meantime. Open it again to see the newest version.");
    this.site.invalidate();
    await this.audit.log(u, `platform.website_${b.publish ? "published" : "changed"}`, { tenantId: null, entityType: "site_entry", entityId: id, details: { kind: siteKind(e.kind)?.one, title: String(data[siteKind(e.kind)!.title]) }, before, after: data });
    return this.entry(id);
  }

  @Post("entries/:id/:action")
  async act(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("action") action: string) {
    const e = await this.one(id), by = { updatedByName: u.name };
    const set = async (data: Prisma.SiteEntryUpdateInput, what: string) => { const n = await this.prisma.siteEntry.update({ where: { id }, data: { ...data, ...by } }); await this.log(u, what, n); return this.entry(id); };
    const gone = e.status === "ARCHIVED";
    switch (action) {
      case "publish": if (gone) break; return set(await this.publishData(e, this.clean(e.kind, e.draft, true)), "published");
      case "unpublish": if (e.status !== "PUBLISHED") break; return set({ status: "DRAFT", slug: null }, "unpublished");
      case "archive": if (gone) break; return set({ status: "ARCHIVED", slug: null }, "archived");
      case "restore": if (!gone) break; return set({ status: "DRAFT" }, "restored");
      case "discard": if (e.status !== "PUBLISHED" || !e.live) break; return set({ draft: json(e.live) }, "changes_discarded");
      case "reset": { const o = this.site.original(e.key); if (!o || gone) break; const r = await set({ ...(e.status === "PUBLISHED" ? await this.publishData(e, o.data) : { draft: json(o.data) }), edited: false }, "reset"); return r; }
      case "duplicate": {
        const d = { ...(e.draft as SiteData) }, k = siteKind(e.kind)!; d[k.title] = `${String(d[k.title])} (copy)`.slice(0, 200); if (d.slug) d.slug = `${String(d.slug)}-copy`;
        return this.create(u, { kind: e.kind, data: d, publish: false });
      }
      default: throw new BadRequestException("Unknown action");
    }
    throw new ConflictException("This is not possible in the present state of the entry");
  }

  /** Entries that came with SampBidx can be archived but not deleted: a later start would bring them back. */
  @Delete("entries/:id")
  async remove(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const e = await this.one(id);
    if (e.builtin) throw new BadRequestException("Content that came with SampBidx can be archived, but not deleted");
    if (e.status !== "ARCHIVED") throw new BadRequestException("Archive this entry first");
    await this.prisma.siteEntry.delete({ where: { id } }); await this.log(u, "deleted", e);
    return { ok: true };
  }

  @Put("order")
  async order(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ kind: z.string(), ids: z.array(z.string()).min(1).max(1000) }), body), rows = await this.prisma.siteEntry.findMany({ where: { kind: b.kind }, orderBy: [{ sort: "asc" }, { createdAt: "asc" }], select: { id: true } });
    const known = new Set(rows.map((r) => r.id)); if (b.ids.some((i) => !known.has(i)) || new Set(b.ids).size !== b.ids.length) throw new BadRequestException("The list has changed. Load the page again.");
    // Entries that were not on the screen keep their place behind the others.
    const all = [...b.ids, ...rows.map((r) => r.id).filter((i) => !b.ids.includes(i))];
    await this.prisma.$transaction(all.map((id, i) => this.prisma.$executeRaw`UPDATE "SiteEntry" SET "sort" = ${i * 10} WHERE "id" = ${id}`));
    this.site.invalidate(); await this.audit.log(u, "platform.website_order", { tenantId: null, details: { kind: siteKind(b.kind)?.many } });
    return { ok: true };
  }

  // ---------- Settings ----------
  @Get("settings")
  settings() { return this.site.settings(); }
  @Put("settings/:key")
  async saveSettings(@CurrentUser() u: AuthUser, @Param("key") key: string, @Body() body: unknown) {
    const g = siteSetting(key); if (!g) throw new NotFoundException("Unknown settings");
    const { data, problems } = cleanSite(g.fields, body); if (problems.length) throw wrong(problems);
    const before = (await this.site.settings())[key];
    await this.prisma.siteSetting.upsert({ where: { key }, create: { key, data: json(data), updatedByName: u.name }, update: { data: json(data), updatedByName: u.name } });
    this.site.invalidate(); await this.audit.log(u, "platform.website_settings", { tenantId: null, entityType: "site_setting", entityId: key, details: { group: g.name }, before, after: data });
    return this.site.settings();
  }

  // ---------- Pictures ----------
  @Get("media")
  async media() { return (await this.prisma.attachment.findMany({ where: { scope: "site_media" }, orderBy: { createdAt: "desc" }, select: { id: true, name: true, size: true, mime: true, createdAt: true } })).map((m) => ({ ...m, url: `/api/public/site/media/${m.id}` })); }
  @Post("media")
  async upload(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ name: z.string().min(1).max(200), mime: z.string().max(120), dataBase64: z.string().min(1).max(5_600_000, "Pictures can be at most 4 MB") }), body);
    if (!PICTURES[b.mime]?.(Buffer.from(b.dataBase64, "base64"))) throw new BadRequestException("Use a PNG, JPEG, WebP, GIF or SVG picture");
    const f = await this.files.store(u, "site_media", b, null); await this.audit.log(u, "platform.website_picture_added", { tenantId: null, details: { name: f.name } });
    return { ...f, url: `/api/public/site/media/${f.id}` };
  }
  @Delete("media/:id")
  async dropMedia(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const f = await this.prisma.attachment.findFirst({ where: { id, scope: "site_media" }, select: { id: true, name: true } }); if (!f) throw new NotFoundException("Picture not found");
    const [entries, settings] = await Promise.all([this.prisma.siteEntry.findMany(), this.site.settings()]);
    const uses = entries.filter((e) => JSON.stringify([e.draft, e.live]).includes(id)).map((e) => this.title(e)); if (JSON.stringify(settings).includes(id)) uses.push("Settings of the website");
    if (uses.length) throw new ConflictException(`This picture is still used in: ${uses.slice(0, 3).join(", ")}${uses.length > 3 ? " and others" : ""}`);
    await this.prisma.attachment.delete({ where: { id } }); await this.audit.log(u, "platform.website_picture_deleted", { tenantId: null, details: { name: f.name } });
    return { ok: true };
  }

  // ---------- Enquiries ----------
  private where(q: { status?: string; kind?: string; q?: string }): Prisma.SiteEnquiryWhereInput {
    const text = q.q?.trim(), has = { contains: text, mode: "insensitive" as const }, n = Number(text?.replace(/^w-?0*/i, ""));
    return { ...(q.status && q.status !== "ALL" ? { status: q.status } : { status: { not: "SPAM" } }), ...(q.kind ? { kind: q.kind } : {}), ...(text ? { OR: [{ name: has }, { email: has }, { company: has }, { subject: has }, { message: has }, ...(Number.isInteger(n) && n > 0 && n < 2e9 ? [{ number: n }] : [])] } : {}) };
  }
  @Get("enquiries")
  async listEnquiries(@Query() q: { status?: string; kind?: string; q?: string; page?: string }) {
    const where = this.where(q), page = Math.max(1, Number(q.page) || 1), size = 25;
    const [total, rows] = await Promise.all([this.prisma.siteEnquiry.count({ where }), this.prisma.siteEnquiry.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * size, take: size })]);
    const [files, mails] = await Promise.all([this.files.meta(rows.flatMap((r) => r.attachmentIds)), this.prisma.emailLog.findMany({ where: { id: { in: rows.map((r) => r.mailLogId).filter((x): x is string => !!x) } }, select: { id: true, status: true, error: true } })]);
    return { total, page, size, items: rows.map(({ visitor: _v, attachmentIds, mailLogId, ...r }) => { const m = mails.find((x) => x.id === mailLogId); return { ...r, ref: enquiryRef(r.number), files: attachmentIds.map((i) => files.find((f) => f.id === i)).filter(Boolean), mail: m ? { status: m.status, error: m.error } : null }; }) };
  }
  @Get("enquiries/export")
  async exportEnquiries(@CurrentUser() u: AuthUser, @Query() q: { status?: string; kind?: string; q?: string }, @Res() res: Response) {
    const where = this.where(q), prisma = this.prisma;
    await this.audit.log(u, "platform.website_enquiries_downloaded", { tenantId: null });
    async function* pages() { for (let skip = 0; ; skip += 500) { const r = await prisma.siteEnquiry.findMany({ where, orderBy: { createdAt: "desc" }, skip, take: 500 }); if (!r.length) return; yield r.map((e) => [enquiryRef(e.number), e.createdAt.toISOString(), e.kind, e.status, e.name, e.email, e.company, e.phone, e.country && countryName(e.country), e.industry, wish(e), e.subject, e.message, e.landing, e.source, e.note]); } }
    await sendCsv(res, "website-enquiries.csv", ["Number", "Received", "Kind", "Status", "Name", "E-mail", "Company", "Phone", "Country", "Industry", "Wished time", "Subject", "Message", "Visit began on", "Came from", "Note"], pages());
  }
  private async enquiry(id: string) { const e = await this.prisma.siteEnquiry.findUnique({ where: { id } }); if (!e) throw new NotFoundException("This enquiry was not found"); return e; }
  @Patch("enquiries/:id")
  async handle(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ status: z.enum(STATES).optional(), note: z.string().trim().max(4000).optional() }), body), e = await this.enquiry(id);
    await this.prisma.siteEnquiry.update({ where: { id }, data: { ...b, ...(b.status && b.status !== e.status ? { handledByName: u.name, handledAt: new Date() } : {}) } });
    await this.audit.log(u, "platform.website_enquiry_changed", { tenantId: null, entityType: "site_enquiry", entityId: id, details: { ref: enquiryRef(e.number), from: e.status, to: b.status ?? e.status } });
    // Taken back from spam: now the support address hears about it.
    if (e.status === "SPAM" && b.status && b.status !== "SPAM" && !e.mailLogId) await this.enquiries.pass(e, true);
    return { ok: true };
  }
  @Post("enquiries/:id/send")
  async sendAgain(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const e = await this.enquiry(id), r = await this.enquiries.pass(e, true); if (r.mailProblem) throw new BadRequestException(r.mailProblem);
    await this.audit.log(u, "platform.website_enquiry_sent", { tenantId: null, entityType: "site_enquiry", entityId: id, details: { ref: enquiryRef(e.number) } });
    return { ok: true, sentTo: r.sentTo };
  }
  @Delete("enquiries/:id")
  async dropEnquiry(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const e = await this.enquiry(id);
    await this.prisma.$transaction([this.prisma.attachment.deleteMany({ where: { id: { in: e.attachmentIds }, scope: "site_enquiry" } }), this.prisma.siteEnquiry.delete({ where: { id } })]);
    await this.audit.log(u, "platform.website_enquiry_deleted", { tenantId: null, entityType: "site_enquiry", entityId: id, details: { ref: enquiryRef(e.number) } });
    return { ok: true };
  }
}
