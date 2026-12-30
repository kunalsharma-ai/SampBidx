import { BadRequestException, ForbiddenException, HttpException, Injectable, NotFoundException } from "@nestjs/common";
import type { Response } from "express";
import * as argon2 from "argon2";
import { createHmac, timingSafeEqual } from "crypto";
import { CAPTURE_FOLDERS_MAX, CAPTURE_IMAGE_MB, CAPTURE_LINK_ITEMS, CAPTURE_PART, CAPTURE_TYPES, captureRules, captureSettings, captureType, type CaptureRules, type CaptureSettings, type TimeNote } from "@sampbidx/core";
import type { Capture, CaptureLink, Prisma } from "@prisma/client";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CatalogService } from "../common/catalog.service";
import { NotifyService } from "../notifications/notify.service";
import { can, type AuthUser } from "../common/context";
import { decryptSecret, encryptSecret, newToken, sha256 } from "../common/crypto";
import { assertOrganisationOpen } from "../common/organisation";
import { rateLimit } from "../common/ratelimit";

const MB = 1024 * 1024;
const fold = (...s: string[]) => s.join(" ").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().slice(0, 60_000);
const GONE = "This link is not valid any more. Ask the person who sent it for a new one.";
const HEAD = { id: true, kind: true, name: true, description: true, tags: true, favourite: true, folderId: true, mime: true, size: true, width: true, height: true, durationMs: true, notes: true, createdAt: true, updatedAt: true } as const;
export interface NewCapture { id: string; name: string; mime: string; size: number; width: number; height: number; durationMs: number; description: string; words: string; tags: string[]; folderId?: string | null; notes: TimeNote[]; thumbBase64?: string | null }
export type CapturePatch = Partial<Pick<NewCapture, "name" | "description" | "tags" | "folderId" | "notes"> & { favourite: boolean }>;
export interface NewLink { ids: string[]; title: string; message: string; audience: "ANYONE" | "COMPANY"; password?: string | null; days: number; allowDownload: boolean }
type Items = Prisma.CaptureLinkGetPayload<{ include: { items: { include: { capture: { select: typeof HEAD } } } } }>;

/** Everything about who may see a capture is decided here: its owner, and whoever holds a link that the owner made. No role opens the captures of other people. */
@Injectable()
export class CapturesService {
  constructor(private prisma: PrismaService, private audit: AuditService, private catalog: CatalogService, private notify: NotifyService) {}

  async rules(): Promise<CaptureRules> { return captureRules((await this.prisma.captureRules.findUnique({ where: { id: "one" } }))?.data); }
  async saveRules(u: AuthUser, next: CaptureRules) {
    const before = await this.rules(), data = captureRules(next); await this.prisma.captureRules.upsert({ where: { id: "one" }, create: { data: { ...data }, updatedBy: u.name }, update: { data: { ...data }, updatedBy: u.name } });
    await this.audit.log(u, "capture.rules_changed", { tenantId: null, entityType: "capture_rules", entityId: "one", before, after: data }); return data;
  }
  async settings(u: AuthUser): Promise<CaptureSettings> { return captureSettings((await this.prisma.captureSetting.findUnique({ where: { userId: u.id } }))?.data); }
  async saveSettings(u: AuthUser, d: unknown) { const data = captureSettings(d), json = data as unknown as Prisma.InputJsonValue; await this.prisma.captureSetting.upsert({ where: { userId: u.id }, create: { userId: u.id, data: json }, update: { data: json } }); return data; }

  may(u: AuthUser) { return { record: u.isPlatform || can(u, "capture_record"), share: u.isPlatform || can(u, "capture_share") }; }
  private async used(u: AuthUser) { return (await this.prisma.capture.aggregate({ where: { userId: u.id }, _sum: { size: true } }))._sum.size ?? 0; }
  async overview(u: AuthUser) {
    const mine = { userId: u.id, ready: true }; const [rules, settings, used, folders, kinds, favourites, tags, links] = await Promise.all([this.rules(), this.settings(u), this.used(u),
      this.prisma.captureFolder.findMany({ where: { userId: u.id }, orderBy: [{ position: "asc" }, { name: "asc" }], select: { id: true, name: true, color: true, _count: { select: { captures: { where: { ready: true } } } } } }),
      this.prisma.capture.groupBy({ by: ["kind"], where: mine, _count: true }), this.prisma.capture.count({ where: { ...mine, favourite: true } }),
      this.prisma.$queryRaw<{ tag: string; n: number }[]>`SELECT t AS tag, count(*)::int AS n FROM "Capture", unnest(tags) t WHERE "userId" = ${u.id} AND ready GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 60`, this.prisma.captureLink.count({ where: { userId: u.id } })]);
    const n = (k: string) => kinds.find((x) => x.kind === k)?._count ?? 0;
    return { rules, settings, used, may: this.may(u), folders: folders.map(({ _count, ...f }) => ({ ...f, n: _count.captures })), counts: { images: n("IMAGE"), videos: n("VIDEO"), favourites, links }, tags };
  }

  // ------------------------------------------------------------------ own captures
  async list(u: AuthUser, f: { q?: string; kind?: string; folder?: string; tag?: string; favourite?: boolean; sort: string; page: number; pageSize: number }) {
    const words = fold(f.q ?? "").split(/\s+/).filter(Boolean).slice(0, 8);
    const where: Prisma.CaptureWhereInput = { userId: u.id, ready: true, ...(f.kind ? { kind: f.kind } : {}), ...(f.folder ? { folderId: f.folder === "none" ? null : f.folder } : {}), ...(f.tag ? { tags: { has: f.tag } } : {}), ...(f.favourite ? { favourite: true } : {}), AND: words.map((w) => ({ search: { contains: w } })) };
    const order = { newest: { createdAt: "desc" }, oldest: { createdAt: "asc" }, name: { name: "asc" }, largest: { size: "desc" } }[f.sort] as Prisma.CaptureOrderByWithRelationInput;
    const [total, rows] = await Promise.all([this.prisma.capture.count({ where }), this.prisma.capture.findMany({ where, orderBy: [order, { id: "asc" }], skip: (f.page - 1) * f.pageSize, take: f.pageSize, select: { ...HEAD, _count: { select: { links: { where: { link: { expiresAt: { gt: new Date() } } } } } } } })]);
    return { total, captures: rows.map(({ _count, ...c }) => ({ ...c, links: _count.links })) };
  }
  private async own(u: AuthUser, id: string, ready = true) { const c = await this.prisma.capture.findFirst({ where: { id, userId: u.id, ready }, omit: { thumb: true } }); if (!c) throw new NotFoundException("This capture does not exist"); return c; }
  async one(u: AuthUser, id: string) { const { search: _s, userId: _u, tenantId: _t, ready: _r, ...c } = await this.own(u, id); return c; }

  /** The place for a file. Its parts follow, and it counts only once all of them arrived. */
  async begin(u: AuthUser, b: NewCapture) {
    const type = CAPTURE_TYPES[b.mime]; if (!type) throw new BadRequestException("This kind of file cannot be stored"); const rules = await this.rules();
    if (type.kind === "VIDEO" && !this.may(u).record) throw new ForbiddenException("Screen recording is not switched on for you");
    const most = type.kind === "VIDEO" ? rules.maxVideoMb : CAPTURE_IMAGE_MB; if (b.size > most * MB) throw new BadRequestException(`${type.kind === "VIDEO" ? "Recordings" : "Pictures"} can be stored up to ${most} MB. You can still download it.`);
    if (type.kind === "VIDEO" && b.durationMs > rules.maxMinutes * 60_000 + 15_000) throw new BadRequestException(`Recordings can be stored up to ${rules.maxMinutes} minutes`);
    const thumb = b.thumbBase64 ? Buffer.from(b.thumbBase64, "base64") : null; if (thumb && (thumb.length > 200_000 || !["image/jpeg", "image/webp", "image/png"].includes(captureType(thumb) ?? ""))) throw new BadRequestException("The preview is not a valid picture");
    await this.folder(u, b.folderId); const had = await this.prisma.capture.findUnique({ where: { id: b.id }, select: { userId: true, ready: true, size: true } });
    if (had) { if (had.userId !== u.id || had.size !== b.size) throw new BadRequestException("This capture already exists"); return this.progress(b.id, had.ready); }
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`capture:${u.id}`}))`; const used = (await tx.capture.aggregate({ where: { userId: u.id }, _sum: { size: true } }))._sum.size ?? 0;
      if (used + b.size > rules.personGb * 1024 * MB) throw new BadRequestException(`Your ${rules.personGb} GB for screenshots and recordings are full. Delete some in Capture History; you can still download this one.`);
      await tx.capture.create({ data: { id: b.id, userId: u.id, tenantId: u.tenantId, kind: type.kind, name: b.name, mime: b.mime, size: b.size, width: b.width, height: b.height, durationMs: b.durationMs, description: b.description, words: b.words, tags: b.tags, folderId: b.folderId ?? null, notes: b.notes as unknown as Prisma.InputJsonValue, thumb, search: fold(b.name, b.description, b.tags.join(" "), b.words) } });
    });
    return this.progress(b.id, false);
  }
  private async progress(id: string, ready: boolean) { return { id, ready, part: CAPTURE_PART, have: ready ? [] : (await this.prisma.capturePart.findMany({ where: { captureId: id }, select: { n: true }, orderBy: { n: "asc" } })).map((p) => p.n) }; }
  async part(u: AuthUser, id: string, n: number, base64: string) {
    const c = await this.own(u, id, false), count = Math.ceil(c.size / CAPTURE_PART), data = Buffer.from(base64, "base64"), want = n === count - 1 ? c.size - n * CAPTURE_PART : CAPTURE_PART;
    if (n < 0 || n >= count || data.length !== want) throw new BadRequestException("This part does not fit the file");
    if (n === 0 && captureType(data) !== c.mime) throw new BadRequestException("The file is not what it says it is");
    await this.prisma.capturePart.upsert({ where: { captureId_n: { captureId: id, n } }, create: { captureId: id, n, data }, update: { data } }); return { ok: true };
  }
  async complete(u: AuthUser, id: string) {
    const c = await this.prisma.capture.findFirst({ where: { id, userId: u.id }, select: { ready: true, size: true } }); if (!c) throw new NotFoundException("This capture does not exist");
    if (!c.ready) { const n = await this.prisma.capturePart.count({ where: { captureId: id } }); if (n !== Math.ceil(c.size / CAPTURE_PART)) throw new BadRequestException("Some parts of the file are missing"); await this.prisma.capture.update({ where: { id }, data: { ready: true } }); }
    return this.one(u, id);
  }
  private async folder(u: AuthUser, id: string | null | undefined) { if (id && !(await this.prisma.captureFolder.findFirst({ where: { id, userId: u.id } }))) throw new NotFoundException("This collection does not exist"); }
  async change(u: AuthUser, id: string, b: CapturePatch) {
    const c = await this.own(u, id); await this.folder(u, b.folderId); const { notes, ...x } = b;
    await this.prisma.capture.update({ where: { id }, data: { ...x, ...(notes ? { notes: notes as unknown as Prisma.InputJsonValue } : {}), search: fold(b.name ?? c.name, b.description ?? c.description, (b.tags ?? c.tags).join(" "), c.words) } }); return this.one(u, id);
  }
  /** For good: file, preview and its place in every link. A link that shows nothing any more goes as well. */
  async remove(u: AuthUser, ids: string[]) {
    const n = await this.prisma.$transaction(async (tx) => { const r = await tx.capture.deleteMany({ where: { id: { in: ids }, userId: u.id } }); await tx.captureLink.deleteMany({ where: { userId: u.id, items: { none: {} } } }); return r.count; });
    if (!n) throw new NotFoundException("This capture does not exist"); return { deleted: n };
  }

  async addFolder(u: AuthUser, d: { name: string; color: string }) { const n = await this.prisma.captureFolder.count({ where: { userId: u.id } }); if (n >= CAPTURE_FOLDERS_MAX) throw new BadRequestException(`You can have ${CAPTURE_FOLDERS_MAX} collections`); return this.prisma.captureFolder.create({ data: { ...d, userId: u.id, position: n }, select: { id: true, name: true, color: true } }); }
  async setFolder(u: AuthUser, id: string, d: { name: string; color: string }) { if (!(await this.prisma.captureFolder.updateMany({ where: { id, userId: u.id }, data: d })).count) throw new NotFoundException("This collection does not exist"); return { ok: true }; }
  /** The captures in it stay. */
  async removeFolder(u: AuthUser, id: string) { return { deleted: (await this.prisma.captureFolder.deleteMany({ where: { id, userId: u.id } })).count }; }

  // ------------------------------------------------------------------ files
  async thumb(u: AuthUser, id: string, res: Response) { const c = await this.prisma.capture.findFirst({ where: { id, userId: u.id, ready: true }, select: { thumb: true } }); this.sendThumb(res, c?.thumb); }
  private sendThumb(res: Response, t: Uint8Array | null | undefined) { if (!t) throw new NotFoundException("There is no preview"); res.setHeader("Content-Type", captureType(t) ?? "application/octet-stream"); res.setHeader("X-Content-Type-Options", "nosniff"); res.setHeader("Cache-Control", "private, max-age=86400"); res.send(Buffer.from(t)); }
  async content(u: AuthUser, id: string, range: string | undefined, download: boolean, res: Response) { const c = await this.own(u, id); if (c.kind === "VIDEO" && !this.may(u).record) throw new ForbiddenException("Screen recording is not switched on for you"); return this.stream(c, range, download, res); }
  /** Sends the file piece by piece; players ask for ranges when somebody jumps to another moment. */
  private async stream(c: Pick<Capture, "id" | "size" | "mime" | "name">, range: string | undefined, download: boolean, res: Response) {
    let from = 0, to = c.size - 1; const m = /^bytes=(\d*)-(\d*)$/.exec(range ?? "");
    res.setHeader("Accept-Ranges", "bytes"); res.setHeader("Content-Type", c.mime); res.setHeader("X-Content-Type-Options", "nosniff"); res.setHeader("Cache-Control", "private, no-store"); res.setHeader("X-Robots-Tag", "noindex");
    res.setHeader("Content-Security-Policy", "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox");
    const ext = `.${CAPTURE_TYPES[c.mime].ext}`, name = c.name.toLowerCase().endsWith(ext) ? c.name : c.name + ext; res.setHeader("Content-Disposition", `${download ? "attachment" : "inline"}; filename="capture${ext}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (x) => `%${x.charCodeAt(0).toString(16).toUpperCase()}`)}`);
    if (m && (m[1] || m[2])) {
      if (m[1]) { from = Number(m[1]); if (m[2]) to = Math.min(to, Number(m[2])); } else from = Math.max(0, c.size - Number(m[2]));
      if (from > to) { res.status(416).setHeader("Content-Range", `bytes */${c.size}`); res.end(); return; }
      res.status(206).setHeader("Content-Range", `bytes ${from}-${to}/${c.size}`);
    }
    res.setHeader("Content-Length", String(to - from + 1));
    for (let n = Math.floor(from / CAPTURE_PART); n <= Math.floor(to / CAPTURE_PART) && !res.destroyed; n++) {
      const p = await this.prisma.capturePart.findUnique({ where: { captureId_n: { captureId: c.id, n } }, select: { data: true } }); if (!p) { res.destroy(); return; }
      const at = n * CAPTURE_PART, piece = Buffer.from(p.data.buffer, p.data.byteOffset, p.data.byteLength).subarray(Math.max(0, from - at), Math.min(CAPTURE_PART, to - at + 1));
      if (!res.write(piece)) await new Promise<void>((go) => { const f = () => { res.off("drain", f); res.off("close", f); go(); }; res.on("drain", f); res.on("close", f); });
    }
    res.end();
  }

  // ------------------------------------------------------------------ links
  private url(l: Pick<CaptureLink, "tokenEnc" | "audience">) { const t = decryptSecret(l.tokenEnc); return `${process.env.WEB_ORIGIN ?? "http://localhost:3000"}${l.audience === "COMPANY" ? "/app/captures/shared/" : "/s/"}${t}`; }
  private present(l: Items) { return { id: l.id, url: this.url(l), title: l.title, message: l.message, audience: l.audience, password: !!l.passwordHash, allowDownload: l.allowDownload, expiresAt: l.expiresAt, expired: l.expiresAt < new Date(), views: l.views, lastViewAt: l.lastViewAt, createdAt: l.createdAt, items: [...l.items].sort((a, b) => a.position - b.position).map((i) => ({ id: i.capture.id, name: i.capture.name, kind: i.capture.kind })) }; }
  private with = { items: { include: { capture: { select: HEAD } } } } as const;
  async links(u: AuthUser, captureId?: string) { return (await this.prisma.captureLink.findMany({ where: { userId: u.id, ...(captureId ? { items: { some: { captureId } } } : {}) }, include: this.with, orderBy: { createdAt: "desc" }, take: 200 })).map((l) => this.present(l)); }
  private check(u: AuthUser, r: CaptureRules, b: { audience?: string; days?: number }, hasPassword: boolean) {
    if (b.audience === "COMPANY" && !u.tenantId) throw new BadRequestException("Console accounts can only make links for anyone with the link");
    if (b.audience === "ANYONE" && !r.publicLinks) throw new ForbiddenException("Links for people outside your company are switched off");
    if (b.audience === "ANYONE" && r.needPassword && !hasPassword) throw new BadRequestException({ message: "Links for people outside your company need a password", fields: [{ path: "password", message: "Choose a password" }] });
    if ((b.days ?? 1) > r.linkMaxDays) throw new BadRequestException({ message: `Links can last at most ${r.linkMaxDays} days`, fields: [{ path: "days", message: `At most ${r.linkMaxDays} days` }] });
  }
  async addLink(u: AuthUser, b: NewLink) {
    const ids = [...new Set(b.ids)].slice(0, CAPTURE_LINK_ITEMS), r = await this.rules(); this.check(u, r, b, !!b.password);
    const mine = await this.prisma.capture.findMany({ where: { id: { in: ids }, userId: u.id, ready: true }, select: { id: true, kind: true } }); if (mine.length !== ids.length || !ids.length) throw new NotFoundException("One of the captures does not exist any more");
    const token = `cp_${newToken()}`, l = await this.prisma.captureLink.create({ data: { userId: u.id, tenantId: u.tenantId, tokenHash: sha256(token), tokenEnc: encryptSecret(token), title: b.title, message: b.message, audience: b.audience, passwordHash: b.password ? await argon2.hash(b.password) : null, allowDownload: b.allowDownload, expiresAt: new Date(Date.now() + b.days * 86400_000), items: { create: ids.map((captureId, position) => ({ captureId, position })) } }, include: this.with });
    // That something left the company is noted; what it shows is not.
    await this.audit.log(u, "capture.link_created", { entityType: "capture_link", entityId: l.id, details: { audience: b.audience, items: ids.length, days: b.days, password: !!b.password } }); return this.present(l);
  }
  async setLink(u: AuthUser, id: string, b: Partial<Omit<NewLink, "ids" | "audience">>) {
    const l = await this.prisma.captureLink.findFirst({ where: { id, userId: u.id } }); if (!l) throw new NotFoundException("This link does not exist"); this.check(u, await this.rules(), { audience: l.audience, days: b.days }, b.password === undefined ? !!l.passwordHash : !!b.password);
    const r = await this.prisma.captureLink.update({ where: { id }, include: this.with, data: { title: b.title, message: b.message, allowDownload: b.allowDownload, ...(b.password !== undefined ? { passwordHash: b.password ? await argon2.hash(b.password) : null } : {}), ...(b.days ? { expiresAt: new Date(Date.now() + b.days * 86400_000) } : {}) } });
    await this.audit.log(u, "capture.link_changed", { entityType: "capture_link", entityId: id, details: { parts: Object.keys(b) } }); return this.present(r);
  }
  async endLink(u: AuthUser, id: string) { if (!(await this.prisma.captureLink.deleteMany({ where: { id, userId: u.id } })).count) throw new NotFoundException("This link does not exist"); await this.audit.log(u, "capture.link_ended", { entityType: "capture_link", entityId: id }); return { deleted: 1 }; }

  /** Checked again on every request: the link, its owner, the owner's right to share, the organisation and the Console's rules. */
  private async open(token: string, reader: AuthUser | null) {
    const l = await this.prisma.captureLink.findUnique({ where: { tokenHash: sha256(String(token)) }, include: { ...this.with, user: { include: { tenant: { include: { plan: true } } } } } });
    if (!l || l.expiresAt < new Date() || l.user.status !== "ACTIVE" || (l.audience === "COMPANY" ? !reader || reader.tenantId !== l.tenantId : !!reader)) throw new NotFoundException(GONE);
    if (l.audience === "ANYONE" && !(await this.rules()).publicLinks) throw new NotFoundException(GONE);
    if (l.user.tenant) { await assertOrganisationOpen(this.prisma, l.user.tenant.id, "capture_share"); const a = await this.catalog.accessOf(l.user.tenant, l.user); if (a.capture_share?.state !== "active" || a.capture?.state !== "active") throw new NotFoundException(GONE); }
    return l;
  }
  /** Proof that the password was given, valid for some hours and only for this password. */
  private key(l: { id: string; tokenEnc: string; passwordHash: string | null }, until: number) { return `${until}.${createHmac("sha256", sha256(`${l.tokenEnc}|${l.passwordHash}`)).update(`${l.id}.${until}`).digest("base64url")}`; }
  private unlocked(l: { id: string; tokenEnc: string; passwordHash: string | null }, k: string | undefined) { if (!l.passwordHash) return true; const until = Number(String(k).split(".")[0]); if (!(until > Date.now())) return false; const a = Buffer.from(this.key(l, until)), b = Buffer.from(String(k)); return a.length === b.length && timingSafeEqual(a, b); }

  async visit(token: string, password: string | undefined, reader: AuthUser | null, viewerId: string | null) {
    const l = await this.open(token, reader), t = l.user.tenant; const by = { organisation: t ? (t.branding as { displayName?: string } | null)?.displayName || t.name : "SampBidX", name: l.user.name };
    if (l.passwordHash) {
      if (!password) return { locked: true as const, by };
      const back = rateLimit(`capture-link:${l.id}`, 10, 15 * 60_000, "Too many wrong passwords. Please wait a few minutes and try again.");
      if (!(await argon2.verify(l.passwordHash, password))) throw new HttpException({ message: "This password is not right", fields: [{ path: "password", message: "This password is not right" }] }, 400); back();
    }
    if (viewerId !== l.userId) {
      const first = await this.prisma.captureLink.updateMany({ where: { id: l.id, views: 0 }, data: { views: 1, lastViewAt: new Date() } });
      if (first.count) await this.notify.send([l.userId], { category: "captures", type: "capture.opened", params: { title: l.title }, link: "/captures?links=1", tenantId: l.tenantId }).catch(() => undefined); else await this.prisma.captureLink.update({ where: { id: l.id }, data: { views: { increment: 1 }, lastViewAt: new Date() } });
    }
    return { locked: false as const, by, title: l.title, message: l.message, allowDownload: l.allowDownload, expiresAt: l.expiresAt, key: l.passwordHash ? this.key(l, Date.now() + 6 * 3600_000) : null, items: [...l.items].sort((a, b) => a.position - b.position).map(({ capture: c }) => ({ id: c.id, kind: c.kind, name: c.name, description: c.description, mime: c.mime, size: c.size, width: c.width, height: c.height, durationMs: c.durationMs, notes: c.notes })) };
  }
  async linked(token: string, id: string, k: string | undefined, reader: AuthUser | null, range: string | undefined, download: boolean, res: Response) {
    const l = await this.open(token, reader), c = l.items.find((i) => i.captureId === id)?.capture; if (!c || !this.unlocked(l, k)) throw new NotFoundException(GONE);
    if (download && !l.allowDownload) throw new ForbiddenException("The sender does not offer this file for download"); return this.stream(c, range, download, res);
  }
  /** Files whose upload was never finished */
  async tidy() { return (await this.prisma.capture.deleteMany({ where: { ready: false, updatedAt: { lt: new Date(Date.now() - 86400_000) } } })).count; }
}
