import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { sanitizePreferences, sanitizePolicy, DEFAULT_PREFERENCES, type UserPreferences, type AppearancePolicy } from "@sampbidx/core";
import { AuthService } from "./auth.service";
import { PrismaService } from "../common/prisma.service";
import { CatalogService } from "../common/catalog.service";
import { AllowStages, CurrentUser, Public } from "../common/decorators";
import { clientIp, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { SESSION_COOKIE, SESSION_TTL_HOURS, SUPER_CONSOLE_LOGINS } from "../common/constants";

const loginSchema = z.object({ email: z.string().trim().min(1, "Enter your email").max(254), password: z.string().min(1, "Enter your password").max(256) });

@Controller("auth")
export class AuthController {
  constructor(private auth: AuthService, private prisma: PrismaService, private catalog: CatalogService) {}

  private setCookie(res: Response, token: string) {
    res.cookie(SESSION_COOKIE, token, {
      httpOnly: true, sameSite: "lax", secure: process.env.COOKIE_SECURE === "true", path: "/", maxAge: SESSION_TTL_HOURS * 3600_000,
    });
  }

  @Public()
  @Get("status")
  async status() {
    const s = await this.prisma.systemState.findUnique({ where: { id: 1 } });
    return { setupCompleted: !!s?.setupCompleted, consoleLogin: SUPER_CONSOLE_LOGINS[0] };
  }

  @Public()
  @Post("login")
  @HttpCode(200)
  async login(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const b = parse(loginSchema, body);
    const r = await this.auth.login(b.email, b.password, false, clientIp(req), req.headers["user-agent"]);
    this.setCookie(res, r.token);
    return { stage: r.stage };
  }

  @Public()
  @Post("console/login")
  @HttpCode(200)
  async consoleLogin(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const b = parse(loginSchema, body);
    const r = await this.auth.login(b.email, b.password, true, clientIp(req), req.headers["user-agent"]);
    this.setCookie(res, r.token);
    return { stage: r.stage };
  }

  @Public()
  @Post("forgot-password")
  @HttpCode(200)
  async forgot(@Body() body: unknown) {
    parse(z.object({ email: z.string().max(254) }), body);
    // Email delivery is not connected yet, so SampBidX does not pretend to send a link.
    return { message: "Ask your company administrator to reset your password. They can issue a new temporary password from Administration, Users." };
  }

  @AllowStages("PASSWORD_CHANGE", "MFA")
  @Get("me")
  async me(@CurrentUser() u: AuthUser) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: u.id }, include: { tenant: true, workspace: true } });
    const features = u.isPlatform ? [] : await this.catalog.features();
    const pol = await this.policyFor(u);
    return {
      id: user.id, email: user.email, name: user.name, title: user.title, isPlatform: user.isPlatform, platformRole: user.platformRole,
      level: u.level, stage: u.stage, mustChangePassword: user.mustChangePassword, mfaEnabled: user.mfaEnabled,
      tenant: user.tenant ? { id: user.tenant.id, name: user.tenant.name, branding: user.tenant.branding } : null,
      workspace: user.workspace ? { id: user.workspace.id, name: user.workspace.name, type: user.workspace.type, theme: user.workspace.theme } : null,
      access: u.access,
      features: features.map((f) => ({ key: f.key, module: f.module, name: f.name, description: f.description, icon: f.icon, implemented: f.implemented })),
      preferences: this.applyPolicy(sanitizePreferences(user.preferences as object), pol),
      appearancePolicy: pol,
    };
  }

  @AllowStages("MFA")
  @Post("mfa/verify")
  @HttpCode(200)
  verifyMfa(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    return this.auth.verifyMfa(u, parse(z.object({ code: z.string().min(6).max(8) }), body).code);
  }

  @AllowStages("PASSWORD_CHANGE")
  @Post("change-password")
  @HttpCode(200)
  changePassword(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ currentPassword: z.string().min(1).max(256), newPassword: z.string().min(1).max(256) }), body);
    return this.auth.changePassword(u, b.currentPassword, b.newPassword);
  }

  @AllowStages("PASSWORD_CHANGE", "MFA")
  @Post("logout")
  @HttpCode(200)
  async logout(@CurrentUser() u: AuthUser, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(u);
    res.clearCookie(SESSION_COOKIE, { path: "/" });
    return { ok: true };
  }

  @Post("mfa/setup")
  startMfa(@CurrentUser() u: AuthUser) {
    return this.auth.startMfa(u);
  }

  @Post("mfa/confirm")
  @HttpCode(200)
  confirmMfa(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    return this.auth.confirmMfa(u, parse(z.object({ code: z.string().min(6).max(8) }), body).code);
  }

  @Post("mfa/disable")
  @HttpCode(200)
  disableMfa(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    return this.auth.disableMfa(u, parse(z.object({ password: z.string().min(1) }), body).password);
  }

  @Get("sessions")
  async sessions(@CurrentUser() u: AuthUser) {
    const [sessions, history] = await Promise.all([
      this.prisma.session.findMany({ where: { userId: u.id, revokedAt: null, expiresAt: { gt: new Date() } }, orderBy: { lastSeenAt: "desc" } }),
      this.prisma.loginEvent.findMany({ where: { userId: u.id }, orderBy: { at: "desc" }, take: 25 }),
    ]);
    return {
      sessions: sessions.map((s) => ({ id: s.id, current: s.id === u.sessionId, ip: s.ip, userAgent: s.userAgent, createdAt: s.createdAt, lastSeenAt: s.lastSeenAt })),
      history: history.map((h) => ({ at: h.at, success: h.success, reason: h.reason, ip: h.ip, userAgent: h.userAgent })),
    };
  }

  @Delete("sessions/:id")
  async revoke(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    await this.auth.revokeSession(u, id);
    return { ok: true };
  }

  /** Console policy plus this person's own feature access decide what appearance and language choices are allowed. */
  private async policyFor(u: AuthUser): Promise<AppearancePolicy & { canCustomise: boolean; canChooseLanguage: boolean; notificationsEnabled: boolean }> {
    const s = await this.prisma.systemState.findUnique({ where: { id: 1 } });
    const p = sanitizePolicy((s?.settings as { appearance?: object } | undefined)?.appearance);
    const has = (k: string) => u.isPlatform || (!!u.access[k] && u.access[k].level !== "none");
    return { ...p, canCustomise: p.allowCustomization && has("appearance"), canChooseLanguage: has("languages"), notificationsEnabled: has("notifications") };
  }

  private applyPolicy(prefs: UserPreferences, pol: Awaited<ReturnType<AuthController["policyFor"]>>): UserPreferences {
    const out = { ...prefs };
    if (!pol.canCustomise || !pol.palettes.includes(out.theme) || (out.theme === "custom" && !pol.allowCustomTheme)) { out.theme = pol.canCustomise && pol.palettes.length ? (pol.palettes.includes(DEFAULT_PREFERENCES.theme) ? DEFAULT_PREFERENCES.theme : pol.palettes[0]) : DEFAULT_PREFERENCES.theme; }
    if (!pol.canCustomise || !pol.allowCustomTheme) out.custom = {};
    if (!pol.canChooseLanguage || !pol.languages.includes(out.language)) out.language = pol.canChooseLanguage && pol.languages.includes(out.language) ? out.language : pol.defaultLanguage;
    return out;
  }

  @AllowStages("PASSWORD_CHANGE", "MFA")
  @Get("appearance-policy")
  async appearancePolicy(@CurrentUser() u: AuthUser) {
    return this.policyFor(u);
  }

  @Put("preferences")
  async preferences(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const prefs = this.applyPolicy(sanitizePreferences((body ?? {}) as object), await this.policyFor(u));
    await this.prisma.user.update({ where: { id: u.id }, data: { preferences: prefs as object } });
    return prefs;
  }
}
