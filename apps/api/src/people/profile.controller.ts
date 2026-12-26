import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, NotFoundException, Param, Post, Put, Query, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { ABOUT_PARTS, dobProblem, plainOf, profileCompletion, profileFiles, sanitizeProfile, viewProfile, type Viewer } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { can, clientIp, type AuthUser } from "../common/context";
import { workspaceScope } from "../common/scope";
import { rateLimit } from "../common/ratelimit";
import { parse, z } from "../common/zod";
import { FilesService, MAX_FILE_BYTES } from "../files/files.service";
import { checkFile } from "../onboarding/filecheck";
import { AccountService } from "../auth/account.service";
import { AuthService } from "../auth/auth.service";
import { EventsService } from "../realtime/events.service";
import { account, alive, cleanRich, openProfile, PERSON, presenceFor, sealProfile } from "./faces";
import { readPicture } from "./image";
import { PresenceService } from "./presence.service";

const PICTURES = {
  photo: { scope: "profile_photo", column: "photoId", maxBytes: 2 * 1048576, minWidth: 96, minHeight: 96 },
  banner: { scope: "profile_banner", column: "bannerId", maxBytes: 4 * 1048576, minWidth: 600, minHeight: 150 },
} as const;
const pictureKind = z.enum(["photo", "banner"]);
const CERTIFICATE = "profile_certificate";
const PAPER = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
const problem = (path: string, message: string) => new BadRequestException({ message, fields: [{ path, message }] });
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * My Profile, and the profiles of colleagues as far as they share them. Only the owner can change a profile: there is
 * no address through which anyone else could. What a viewer gets is decided by viewProfile in packages/core.
 */
@Controller("profile")
export class ProfileController {
  constructor(private prisma: PrismaService, private audit: AuditService, private files: FilesService, private presence: PresenceService, private events: EventsService, private accounts: AccountService, private auth: AuthService) {}

  private async person(id: string) { return this.prisma.user.findUniqueOrThrow({ where: { id }, include: PERSON }); }
  /** Every open page of this person, and whoever looks at them, shows the change. */
  private changed(u: AuthUser) { this.events.publish(u.id, "access", {}); this.presence.hint(u.tenantId); }

  @Get()
  async mine(@CurrentUser() u: AuthUser) {
    const x = await this.person(u.id), p = openProfile(x.personal), a = account(x);
    return { account: a, profile: p, version: x.personal?.version ?? 0, completion: profileCompletion(p, a), updatedAt: x.personal?.updatedAt ?? null, emailCodes: true };
  }

  @Put()
  async save(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({
      version: z.number().int().min(0), name: z.string().trim().min(2, "Enter your full name").max(120), title: z.string().trim().max(80).nullable().default(null), department: z.string().trim().max(80).nullable().default(null),
      profile: z.record(z.string(), z.unknown()),
    }), body);
    const dob = typeof b.profile.dob === "string" ? dobProblem(b.profile.dob) : null;
    if (dob) throw problem("dob", dob);
    const p = sanitizeProfile(b.profile, cleanRich);
    for (const part of ABOUT_PARTS) if (plainOf(p.about[part.key]).length > part.max) throw problem(`about.${part.key}`, `${part.label}: use at most ${part.max} characters`);
    const before = await this.person(u.id), old = openProfile(before.personal), used = profileFiles(p);
    await this.files.ownIds(u, CERTIFICATE, used);
    const { percent } = profileCompletion(p, { ...account(before), title: b.title, department: b.department });
    const conflict = () => new ConflictException({ message: "Your profile was changed in another window. Reload the page to continue with the newest version.", code: "changed_elsewhere" });
    const version = await this.prisma.$transaction(async (tx) => {
      const data = { ...sealProfile(p), completion: percent };
      if (!before.personal) { if (b.version !== 0) throw conflict(); await tx.profile.create({ data: { userId: u.id, ...data } }); }
      else if (!(await tx.profile.updateMany({ where: { userId: u.id, version: b.version }, data: { ...data, version: { increment: 1 } } })).count) throw conflict();
      await tx.user.update({ where: { id: u.id }, data: { name: b.name, title: b.title || null, department: b.department || null } });
      // Certificates nobody refers to any more. A day of room for uploads that are not saved yet.
      await tx.attachment.deleteMany({ where: { ownerId: u.id, scope: CERTIFICATE, id: { notIn: used }, OR: [{ id: { in: profileFiles(old) } }, { createdAt: { lt: new Date(Date.now() - 86400_000) } }] } });
      return before.personal ? b.version + 1 : 1;
    }).catch((e: { code?: string }) => { throw e.code === "P2002" ? conflict() : e; });
    // The log names what changed. Private details themselves never enter it.
    const keys = (Object.keys(p) as (keyof typeof p)[]).filter((k) => !same(p[k], old[k])) as string[];
    const org = (["name", "title", "department"] as const).filter((k) => (before[k] ?? "") !== (b[k] ?? ""));
    if (keys.length || org.length) await this.audit.log(u, "profile.updated", { entityType: "user", entityId: u.id, details: { changed: [...org, ...keys] }, ...(org.length ? { before: Object.fromEntries(org.map((k) => [k, before[k]])), after: Object.fromEntries(org.map((k) => [k, b[k]])) } : {}) });
    this.changed(u);
    return { ...(await this.mine(u)), version };
  }

  // ---------------------------------------------------------------- pictures

  @Put("picture/:kind")
  async setPicture(@CurrentUser() u: AuthUser, @Param("kind") kindIn: string, @Body() body: unknown) {
    const kind = parse(pictureKind, kindIn), rule = PICTURES[kind];
    rateLimit(`profile-picture:${u.id}`, 40, 3600_000);
    const pic = readPicture(parse(z.object({ dataBase64: z.string().min(1).max(8_000_000) }), body).dataBase64, rule);
    const f = await this.files.store(u, rule.scope, { name: `${kind}.${pic.mime.split("/")[1]}`, mime: pic.mime, dataBase64: pic.data.toString("base64") });
    await this.usePicture(u, kind, f.id);
    return { id: f.id };
  }
  @Delete("picture/:kind")
  async removePicture(@CurrentUser() u: AuthUser, @Param("kind") kindIn: string) { await this.usePicture(u, parse(pictureKind, kindIn), null); return { ok: true }; }

  private async usePicture(u: AuthUser, kind: keyof typeof PICTURES, id: string | null) {
    const { column, scope } = PICTURES[kind];
    await this.prisma.$transaction([
      this.prisma.profile.upsert({ where: { userId: u.id }, create: { userId: u.id, version: 0, ...sealProfile(sanitizeProfile({})), [column]: id }, update: { [column]: id } }),
      this.prisma.attachment.deleteMany({ where: { ownerId: u.id, scope, ...(id ? { id: { not: id } } : {}) } }),
    ]);
    const x = await this.person(u.id);
    await this.prisma.profile.update({ where: { userId: u.id }, data: { completion: profileCompletion(openProfile(x.personal), account(x)).percent } });
    await this.audit.log(u, id ? `profile.${kind}_changed` : `profile.${kind}_removed`, { entityType: "user", entityId: u.id });
    this.changed(u);
  }

  /** A picture never changes under its address, so browsers may keep it. */
  @Get("picture/:id")
  async picture(@CurrentUser() u: AuthUser, @Param("id") id: string, @Res() res: Response) {
    const f = await this.prisma.attachment.findFirst({ where: { id, tenantId: u.tenantId, scope: { in: [PICTURES.photo.scope, PICTURES.banner.scope] } } });
    if (!f || (u.isPlatform && !(await this.prisma.user.findFirst({ where: { id: f.ownerId, isPlatform: true }, select: { id: true } })))) throw new NotFoundException("Picture not found");
    this.send(res, f, "private, max-age=31536000, immutable");
  }
  private send(res: Response, f: { mime: string; name: string; data: Uint8Array }, cache: string) {
    res.setHeader("Content-Type", f.mime); res.setHeader("X-Content-Type-Options", "nosniff"); res.setHeader("Cache-Control", cache);
    if (f.mime !== "application/pdf") res.setHeader("Content-Security-Policy", "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
    res.setHeader("Content-Disposition", `inline; filename="${encodeURIComponent(f.name)}"`);
    res.send(Buffer.from(f.data));
  }

  // ---------------------------------------------------------------- certificates

  @Post("certificates")
  async certificate(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ name: z.string().trim().min(1).max(200), dataBase64: z.string().min(1) }), body);
    rateLimit(`profile-certificate:${u.id}`, 60, 3600_000);
    const data = Buffer.from(b.dataBase64, "base64");
    if (data.length > MAX_FILE_BYTES) throw problem("file", "Files can be at most 8 MB");
    const c = checkFile(b.name, data);
    if (!c.ok || !PAPER.includes(c.type.mime)) throw problem("file", "Use a PDF, JPG, PNG or WebP file");
    if ((await this.prisma.attachment.count({ where: { ownerId: u.id, scope: CERTIFICATE } })) >= 60) throw problem("file", "You can keep at most 60 certificates");
    const f = await this.files.store(u, CERTIFICATE, { name: b.name, mime: c.type.mime, dataBase64: b.dataBase64 });
    return { id: f.id, name: f.name };
  }

  /** Opens for the owner, and for whoever sees the skill or entry it belongs to. */
  @Get("certificates/:id")
  async openCertificate(@CurrentUser() u: AuthUser, @Param("id") id: string, @Res() res: Response) {
    const f = await this.prisma.attachment.findFirst({ where: { id, scope: CERTIFICATE, tenantId: u.tenantId } });
    if (!f) throw new NotFoundException("File not found");
    if (f.ownerId !== u.id) {
      if (!u.isPlatform && !can(u, "team_profiles")) throw new NotFoundException("File not found");
      const v = await this.view(u, f.ownerId);
      if (![...v.skills.map((s) => s.file), ...Object.values(v.lists).flatMap((l) => l.map((e) => e.file))].some((x) => x?.id === id)) throw new NotFoundException("File not found");
    }
    this.send(res, f, "private, no-store");
  }

  // ---------------------------------------------------------------- e-mail and phone

  @Post("email/start")
  @HttpCode(200)
  startEmail(@CurrentUser() u: AuthUser, @Body() body: unknown, @Req() req: Request) {
    const b = parse(z.object({ email: z.string().trim().toLowerCase().email("Enter a valid email address").max(254), password: z.string().min(1, "Enter your password").max(256) }), body);
    rateLimit(`profile-email:${u.id}`, 10, 3600_000);
    return this.accounts.startEmailChange(u.id, b.email, b.password, clientIp(req));
  }
  @Post("email/confirm")
  @HttpCode(200)
  async confirmEmail(@CurrentUser() u: AuthUser, @Body() body: unknown, @Req() req: Request) {
    const b = parse(z.object({ email: z.string().trim().toLowerCase().email().max(254), code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code") }), body);
    rateLimit(`profile-email-code:${u.id}`, 30, 3600_000);
    const r = await this.accounts.confirmEmailChange(u, b.email, b.code, clientIp(req));
    this.changed(u);
    return r;
  }
  /** Confirmed with the password. A text message would need an SMS service, which SampBidX does not have. */
  @Put("phone")
  async phone(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ phone: z.string().trim().max(40).regex(/^(\+?[\d\s().-]{6,40})?$/, "Enter a valid phone number"), password: z.string().min(1, "Enter your password").max(256) }), body);
    rateLimit(`profile-phone:${u.id}`, 20, 3600_000);
    await this.auth.confirmPassword(await this.prisma.user.findUniqueOrThrow({ where: { id: u.id } }), b.password);
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: u.id }, data: { phone: b.phone || null } }),
      this.prisma.profile.upsert({ where: { userId: u.id }, create: { userId: u.id, version: 0, ...sealProfile(sanitizeProfile({})), ownPhone: true }, update: { ownPhone: true } }),
    ]);
    const x = await this.person(u.id);
    await this.prisma.profile.update({ where: { userId: u.id }, data: { completion: profileCompletion(openProfile(x.personal), account(x)).percent } });
    await this.audit.log(u, "profile.phone_changed", { entityType: "user", entityId: u.id });
    this.changed(u);
    return { phone: b.phone || null };
  }

  // ---------------------------------------------------------------- colleagues

  private async view(u: AuthUser, id: string) {
    const x = await this.prisma.user.findFirst({ where: { AND: [{ id }, id === u.id ? {} : await this.presence.who(u)] }, include: { ...PERSON, ...alive() } });
    if (!x) throw new NotFoundException("This profile is not available to you");
    const p = openProfile(x.personal), a = account(x), viewer = await this.viewer(u, { id: x.id, workspaceId: a.team?.id ?? null });
    const live = id === u.id || u.isPlatform || can(u, "team_status");
    return { ...viewProfile(p, a, viewer), presence: live ? presenceFor(x, p, viewer, u.id, await this.presence.settings(u.tenantId)) : null };
  }
  private async viewer(u: AuthUser, owner: { id: string; workspaceId: string | null }): Promise<Viewer> {
    if (owner.id === u.id) return "SELF";
    if (u.isPlatform) return "ORG";
    const scope = await workspaceScope(this.prisma, u);
    return scope === null || (!!owner.workspaceId && scope.includes(owner.workspaceId)) ? "TEAM" : "ORG";
  }

  /** @param as Owners can look at their own profile the way their team or the organisation sees it. */
  @Get("people/:id")
  async one(@CurrentUser() u: AuthUser, @Param("id") id: string, @Query("as") as?: string) {
    if (id !== u.id && !u.isPlatform && !can(u, "team_profiles")) throw new NotFoundException("This profile is not available to you");
    if (id === u.id && (as === "TEAM" || as === "ORG")) { const x = await this.person(id); return viewProfile(openProfile(x.personal), account(x), as); }
    return this.view(u, id);
  }

  /** Names and pictures for every place that shows a person. The status is included for people who may use Team Status. */
  @Get("faces")
  async faces(@CurrentUser() u: AuthUser) {
    const rows = await this.prisma.user.findMany({ where: { OR: [{ id: u.id }, await this.presence.who(u)] }, select: { id: true, name: true, personal: { select: { photoId: true } }, presence: { select: { shown: true } } }, orderBy: { name: "asc" }, take: 5000 });
    const status = u.isPlatform || can(u, "team_status");
    return { profiles: u.isPlatform || can(u, "team_profiles"), people: rows.map((x) => ({ id: x.id, name: x.name, photo: x.personal?.photoId ?? null, ...(status || x.id === u.id ? { status: x.presence?.shown ?? "OFFLINE" } : {}) })) };
  }
}
