import { Body, Controller, Delete, ForbiddenException, Get, HttpCode, NotFoundException, Param, Post, Put, Query, Req, Res, UseGuards } from "@nestjs/common";
import type { Request, Response } from "express";
import { EXT_PERMISSIONS, EXT_PRESETS, EXT_SIDE_LABEL, extSide, type ExtSide } from "@sampbidx/core";
import { clientIp } from "../common/context";
import { Public } from "../common/decorators";
import { PrismaService } from "../common/prisma.service";
import { rateLimit } from "../common/ratelimit";
import { parse, z } from "../common/zod";
import { describeAgent } from "../auth/auth.service";
import { sendFile } from "../files/files.controller";
import { FilesService } from "../files/files.service";
import { ExternalAccounts } from "./accounts.service";
import { ExternalAuth } from "./auth.service";
import { Ext, EXT_COOKIE, EXT_SESSION_HOURS, ExtNeeds, ExtOpen, ExtStages, type ExtUser } from "./context";
import { ExternalGuard } from "./external.guard";
import { ExternalMessages, ownRfq } from "./messages.service";

const MIN = 60_000, secret = z.string().min(1).max(256);

/** What client and vendor workspaces have in common: signing in, the own account, colleagues, messages, news and files. */
@Public()
@UseGuards(ExternalGuard)
@Controller("ext/:slug")
export class ExternalPortalController {
  constructor(private prisma: PrismaService, private auth: ExternalAuth, private accounts: ExternalAccounts, private messages: ExternalMessages, private files: FilesService) {}

  private who(req: Request) { return { ip: (clientIp(req) ?? "").slice(0, 60), agent: String(req.headers["user-agent"] ?? "").slice(0, 300) }; }
  /** The cookie is sent to this one workspace only, so workspaces in the same browser never see each other. */
  private cookie(res: Response, slug: string, r: { token: string; stage: string }) { res.cookie(EXT_COOKIE, r.token, { httpOnly: true, sameSite: "lax", secure: process.env.COOKIE_SECURE === "true", path: `/api/ext/${slug}`, maxAge: EXT_SESSION_HOURS * 3600_000 }); return { stage: r.stage }; }
  private brandOf(t: { name: string; branding: unknown }) { const b = (t.branding ?? {}) as { displayName?: string; logoUrl?: string }; return { name: b.displayName || t.name, logoUrl: b.logoUrl ?? null }; }

  @ExtOpen()
  @Get("brand")
  async brand(@Param("slug") slug: string, @Query("side") side: string, @Req() req: Request) {
    rateLimit(`ext-brand:${this.who(req).ip}`, 120, 10 * MIN); const w = await this.auth.bySlug(slug, extSide(side)); if (!w) throw new NotFoundException("This workspace does not exist. Check the address in your invitation.");
    return { side: w.side, sideLabel: EXT_SIDE_LABEL[w.side as ExtSide], workspace: w.name, company: { name: w.company.name, logoUrl: w.company.logoUrl }, host: this.brandOf(w.tenant) };
  }
  @ExtOpen()
  @HttpCode(200)
  @Post("login")
  async login(@Param("slug") slug: string, @Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const b = parse(z.object({ username: z.string().trim().min(1, "Enter your username").max(200), password: secret }), body), { ip, agent } = this.who(req);
    const back = rateLimit(`ext-login:${ip}`, 30, 10 * MIN); rateLimit(`ext-login:${slug}:${b.username.toLowerCase()}`, 12, 10 * MIN);
    const r = await this.auth.login(slug, b.username, b.password, ip, agent); back(); return this.cookie(res, slug, r);
  }
  @ExtOpen()
  @HttpCode(200)
  @Post("password/forgot")
  forgot(@Param("slug") slug: string, @Body() body: unknown, @Req() req: Request) {
    const b = parse(z.object({ username: z.string().trim().min(1, "Enter your username or e-mail").max(200) }), body), { ip } = this.who(req);
    rateLimit(`ext-forgot:${ip}`, 10, 15 * MIN); rateLimit(`ext-forgot:${slug}:${b.username.toLowerCase()}`, 3, 15 * MIN); return this.auth.forgot(slug, b.username, ip);
  }
  @ExtOpen()
  @HttpCode(200)
  @Post("password/open")
  open(@Param("slug") slug: string, @Body() body: unknown, @Req() req: Request) { rateLimit(`ext-link:${this.who(req).ip}`, 30, 10 * MIN); return this.auth.openLink(slug, parse(z.object({ token: z.string().max(100) }), body).token); }
  @ExtOpen()
  @HttpCode(200)
  @Post("password/choose")
  async choose(@Param("slug") slug: string, @Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const b = parse(z.object({ token: z.string().max(100), newPassword: secret }), body), { ip, agent } = this.who(req); rateLimit(`ext-link:${ip}`, 30, 10 * MIN);
    return this.cookie(res, slug, await this.auth.useLink(slug, b.token, b.newPassword, ip, agent));
  }

  @ExtStages("PASSWORD_CHANGE", "MFA", "MFA_SETUP")
  @Get("me")
  async me(@Ext() x: ExtUser) {
    const base = { stage: x.stage, side: x.side, name: x.name, username: x.username, workspace: { name: x.ws.name, code: x.ws.code }, company: x.ws.company }; if (x.stage !== "FULL") return base;
    const [t, manager, notices, unread, u] = await Promise.all([
      this.prisma.tenant.findUniqueOrThrow({ where: { id: x.tenantId }, select: { name: true, branding: true } }), x.ws.managerId ? this.prisma.user.findFirst({ where: { id: x.ws.managerId, tenantId: x.tenantId, status: "ACTIVE" }, select: { name: true, email: true, title: true } }) : null,
      this.prisma.externalNotice.count({ where: { userId: x.id, readAt: null } }), x.permissions.includes("message.send") ? this.prisma.externalMessage.count({ where: { workspaceId: x.workspaceId, fromUs: true, readAt: null } }) : 0,
      this.prisma.externalUser.findUniqueOrThrow({ where: { id: x.id }, select: { email: true, phone: true, jobTitle: true, emailNews: true, mfaEnabled: true, lastLoginAt: true } }),
    ]);
    return { ...base, host: this.brandOf(t), manager, permissions: x.permissions, unread: { notices, messages: unread }, account: { ...u, mfa: x.ws.mfa }, expiresAt: x.ws.expiresAt };
  }
  @ExtStages("PASSWORD_CHANGE", "MFA", "MFA_SETUP")
  @HttpCode(200)
  @Post("logout")
  async logout(@Ext() x: ExtUser, @Param("slug") slug: string, @Res({ passthrough: true }) res: Response) { await this.auth.logout(x); res.clearCookie(EXT_COOKIE, { path: `/api/ext/${slug}` }); return { ok: true }; }
  @ExtStages("PASSWORD_CHANGE")
  @HttpCode(200)
  @Post("password")
  password(@Ext() x: ExtUser, @Body() body: unknown) { const b = parse(z.object({ currentPassword: secret, newPassword: secret }), body); rateLimit(`ext-pw:${x.id}`, 10, 10 * MIN); return this.auth.changePassword(x, b.currentPassword, b.newPassword); }
  @ExtStages("MFA")
  @HttpCode(200)
  @Post("mfa/verify")
  verify(@Ext() x: ExtUser, @Body() body: unknown) { rateLimit(`ext-mfa:${x.id}`, 10, 10 * MIN); return this.auth.verifyMfa(x, parse(z.object({ code: z.string().max(20) }), body).code); }
  @ExtStages("MFA_SETUP")
  @HttpCode(200)
  @Post("mfa/setup")
  setup(@Ext() x: ExtUser) { return this.auth.startMfa(x); }
  @ExtStages("MFA_SETUP")
  @HttpCode(200)
  @Post("mfa/confirm")
  confirm(@Ext() x: ExtUser, @Body() body: unknown) { rateLimit(`ext-mfa:${x.id}`, 10, 10 * MIN); return this.auth.confirmMfa(x, parse(z.object({ code: z.string().max(20) }), body).code); }
  @HttpCode(200)
  @Post("mfa/off")
  off(@Ext() x: ExtUser, @Body() body: unknown) { rateLimit(`ext-pw:${x.id}`, 10, 10 * MIN); return this.auth.disableMfa(x, parse(z.object({ password: secret }), body).password); }

  // ------------------------------------------------------------------ own account
  @Put("account")
  async account(@Ext() x: ExtUser, @Body() body: unknown) {
    const t = (n: number) => z.string().trim().max(n).nullish().transform((v) => v || null), b = parse(z.object({ name: z.string().trim().min(2, "Enter your name").max(120), jobTitle: t(120), phone: t(40), emailNews: z.boolean() }), body);
    await this.prisma.externalUser.update({ where: { id: x.id }, data: b }); return { ok: true };
  }
  @Get("sessions")
  async sessions(@Ext() x: ExtUser) {
    const [s, l] = await Promise.all([this.prisma.externalSession.findMany({ where: { userId: x.id, revokedAt: null, expiresAt: { gt: new Date() } }, orderBy: { lastSeenAt: "desc" } }), this.prisma.externalLogin.findMany({ where: { userId: x.id }, orderBy: { at: "desc" }, take: 20 })]);
    return { sessions: s.map((r) => ({ id: r.id, current: r.id === x.sessionId, device: describeAgent(r.userAgent), ip: r.ip, at: r.createdAt, lastSeenAt: r.lastSeenAt })), logins: l.map((r) => ({ id: String(r.id), success: r.success, device: describeAgent(r.userAgent), ip: r.ip, at: r.at })) };
  }
  @Delete("sessions/:id")
  async endSession(@Ext() x: ExtUser, @Param("id") id: string) { const r = await this.prisma.externalSession.updateMany({ where: { id, userId: x.id, revokedAt: null }, data: { revokedAt: new Date() } }); if (!r.count) throw new NotFoundException("Session not found"); return { ok: true }; }

  @Get("notices")
  notices(@Ext() x: ExtUser) { return this.prisma.externalNotice.findMany({ where: { userId: x.id }, orderBy: { createdAt: "desc" }, take: 50, select: { id: true, kind: true, text: true, path: true, readAt: true, createdAt: true } }); }
  @HttpCode(200)
  @Post("notices/read")
  async readNotices(@Ext() x: ExtUser, @Body() body: unknown) { const b = parse(z.object({ id: z.string().uuid().optional() }), body ?? {}); await this.prisma.externalNotice.updateMany({ where: { userId: x.id, readAt: null, ...(b.id ? { id: b.id } : {}) }, data: { readAt: new Date() } }); return { ok: true }; }

  // ------------------------------------------------------------------ messages and files
  @ExtNeeds("message.send")
  @Get("messages")
  list(@Ext() x: ExtUser, @Query("rfqId") rfqId?: string) { return this.messages.forExt(x, rfqId); }
  @ExtNeeds("message.send")
  @Post("messages")
  write(@Ext() x: ExtUser, @Body() body: unknown) { rateLimit(`ext-msg:${x.id}`, 60, 10 * MIN); return this.messages.fromExt(x, body); }

  @ExtNeeds("message.send", "rfq.submit", "quote.submit", "rfq.respond")
  @Post("files")
  async upload(@Ext() x: ExtUser, @Body() body: unknown) {
    const b = parse(z.object({ name: z.string().min(1).max(200), mime: z.string().max(120), dataBase64: z.string().min(1).max(12_000_000) }), body); rateLimit(`ext-file:${x.id}`, 80, 60 * MIN);
    return this.files.store(x, "external", b);
  }
  /** A file opens only through something of this workspace that carries it and that the person may see. */
  @Get("files/:id")
  async file(@Ext() x: ExtUser, @Param("id") id: string, @Res() res: Response, @Query("inline") inline?: string) {
    const f = await this.prisma.attachment.findFirst({ where: { id, tenantId: x.tenantId, scope: "external" } }), has = { has: id }; if (!f) throw new NotFoundException("File not found");
    const ok = f.ownerId === x.id || (x.permissions.includes("message.send") && !!(await this.prisma.externalMessage.count({ where: { workspaceId: x.workspaceId, attachmentIds: has } }))) || (x.side === "CLIENT" && x.permissions.includes("rfq.view") && (!!(await this.prisma.rfq.count({ where: { ...ownRfq(x), attachmentIds: has } })) || !!(await this.prisma.externalDraft.count({ where: { workspaceId: x.workspaceId, attachmentIds: has } }))));
    if (!ok) throw new NotFoundException("File not found"); sendFile(res, f, inline === "1");
  }

  // ------------------------------------------------------------------ colleagues
  private async colleague(x: ExtUser, id: string) { const p = await this.prisma.externalUser.findFirst({ where: { id, workspaceId: x.workspaceId, tenantId: x.tenantId, status: { not: "REMOVED" } }, include: { workspace: true } }); if (!p) throw new NotFoundException("Account not found"); return p; }
  @ExtNeeds("team.manage")
  @Get("team")
  async team(@Ext() x: ExtUser) { return { people: await this.accounts.people(x.workspaceId), max: x.ws.maxUsers, me: x.id, mine: x.permissions, permissions: EXT_PERMISSIONS[x.side].filter((p) => x.ws.modules.includes(p.module)), presets: EXT_PRESETS.map((p) => ({ key: p.key, name: p.name, permissions: p.permissions[x.side] })) }; }
  @ExtNeeds("team.manage")
  @Post("team")
  add(@Ext() x: ExtUser, @Body() body: unknown) { rateLimit(`ext-team:${x.workspaceId}`, 40, 60 * MIN); return this.accounts.addPerson({ ext: x }, x.ws, body); }
  @ExtNeeds("team.manage")
  @Put("team/:id")
  async change(@Ext() x: ExtUser, @Param("id") id: string, @Body() body: unknown) { return this.accounts.changePerson({ ext: x }, await this.colleague(x, id), body); }
  @ExtNeeds("team.manage")
  @HttpCode(200)
  @Post("team/:id/:action")
  async act(@Ext() x: ExtUser, @Param("id") id: string, @Param("action") action: string, @Body() body: unknown) {
    const p = await this.colleague(x, id); rateLimit(`ext-team:${x.workspaceId}`, 40, 60 * MIN);
    if (action === "invite") return this.accounts.invite({ ext: x }, p.id); if (action === "password") return this.accounts.password({ ext: x }, p, body);
    if (action === "lock" || action === "unlock" || action === "remove" || action === "signout") return this.accounts.act({ ext: x }, p, action); throw new ForbiddenException("Not possible");
  }
}
