import { companyFormat } from "../company/limits";
import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, Param, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { CustomFieldsService, fieldView } from "../controls/custom";
import { EMPTY_VIEW, sanitizeMenuArrangement, sanitizePreferences, sanitizePolicy, DEFAULT_PREFERENCES, type UserPreferences, type AppearancePolicy, type LanguageCode } from "@sampbidx/core";
import { AuthService } from "./auth.service";
import { DesignService } from "../design/design.service";
import { PresenceService } from "../people/presence.service";
import { PrismaService } from "../common/prisma.service";
import { CatalogService } from "../common/catalog.service";
import { AllowStages, AllowWhenLocked, CurrentUser, Public } from "../common/decorators";
import { clientIp, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { SESSION_COOKIE } from "../common/constants";
import { sessionToken, setSessionCookie } from "../common/session-token";
import { rateLimit } from "../common/ratelimit";
import { consoleIpAllowed } from "../common/console-access";
import { AccountService } from "./account.service";
import { SampGuardService } from "../sampguard/sampguard.service";
import { SampConnectService } from "../sampconnect/sampconnect.service";
import { ConsoleSetupService } from "./console-setup.service";

const setupSchema = z.object({
  code: z.string().trim().min(1, "Enter the setup code from the API log").max(64),
  name: z.string().trim().min(2, "Enter your full name").max(120),
  email: z.string().trim().toLowerCase().email("Enter a valid email address").max(254),
  password: z.string().min(1, "Choose a password").max(256),
  confirmPassword: z.string().max(256),
}).refine((v) => v.password === v.confirmPassword, { path: ["confirmPassword"], message: "The passwords do not match" });

const loginSchema = z.object({ email: z.string().trim().min(1, "Enter your username").max(254), password: z.string().min(1, "Enter your password").max(256), remember: z.boolean().default(false) });

export interface GreetingSettings { enabled: boolean; durationSeconds: number; messages: Record<string, string> }
export const DEFAULT_GREETING: GreetingSettings = {
  enabled: true, durationSeconds: 4,
  messages: {
    console: "Welcome to SampBidX Console Control. The platform is ready.",
    super: "Welcome back. Your organisation, people and bidding operations are ready.",
    admin: "Welcome back. Your teams and bidding operations are ready.",
    member: "Welcome back. Let's make today productive!",
  },
};
export function sanitizeGreeting(raw: unknown): GreetingSettings {
  const g = (raw && typeof raw === "object" ? raw : {}) as Partial<GreetingSettings>;
  const d = Number(g.durationSeconds);
  const messages = { ...DEFAULT_GREETING.messages };
  for (const k of Object.keys(messages)) { const m = g.messages?.[k]; if (typeof m === "string" && m.trim()) messages[k] = m.trim().slice(0, 240); }
  return { enabled: g.enabled !== false, durationSeconds: Number.isFinite(d) ? Math.min(10, Math.max(1.5, d)) : DEFAULT_GREETING.durationSeconds, messages };
}
const greetingFor = (level: string, raw: unknown) => { const g = sanitizeGreeting(raw); return { enabled: g.enabled, durationSeconds: g.durationSeconds, message: g.messages[level] }; };

@AllowWhenLocked()
@Controller("auth")
export class AuthController {
  constructor(private auth: AuthService, private prisma: PrismaService, private catalog: CatalogService, private account: AccountService, private sampguard: SampGuardService, private sampconnect: SampConnectService, private setup: ConsoleSetupService, private design: DesignService, private presence: PresenceService, private custom: CustomFieldsService) {}


  @Public()
  @Get("status")
  async status() {
    const s = await this.prisma.systemState.findUnique({ where: { id: 1 } });
    return { setupCompleted: !!s?.setupCompleted };
  }

  @Public()
  @Post("login")
  @HttpCode(200)
  async login(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const b = parse(loginSchema, body);
    // Only failed attempts count. An office behind one address can sign in as often as it likes.
    const giveBack = rateLimit(`login:${clientIp(req)}`, 30, 10 * 60_000);
    const r = await this.auth.login(b.email, b.password, false, clientIp(req), req.headers["user-agent"], b.remember);
    giveBack();
    setSessionCookie(res, r.token, r.remember, r.maxAgeMs);
    return { stage: r.stage };
  }

  @Public()
  @Post("console/login")
  @HttpCode(200)
  async consoleLogin(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const b = parse(loginSchema, body);
    if (!consoleIpAllowed(clientIp(req))) throw new ForbiddenException("The Console Admin cannot be used from this network");
    const giveBack = rateLimit(`console-login:${clientIp(req)}`, 10, 15 * 60_000);
    const r = await this.auth.login(b.email, b.password, true, clientIp(req), req.headers["user-agent"], b.remember);
    giveBack();
    setSessionCookie(res, r.token, r.remember, r.maxAgeMs, "console");
    return { stage: r.stage };
  }

  /** Whether the first-run Console Admin setup page is open (only while no Console Admin exists). */
  @Public()
  @Get("console/setup")
  async setupStatus(@Req() req: Request) {
    if (!consoleIpAllowed(clientIp(req))) throw new ForbiddenException("The Console Admin cannot be used from this network");
    return this.setup.status();
  }

  /** Creates the first Console Admin with the one-time setup code from the API log, then signs them in to turn on two-step verification. */
  @Public()
  @Post("console/setup")
  @HttpCode(200)
  async completeSetup(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    if (!consoleIpAllowed(clientIp(req))) throw new ForbiddenException("The Console Admin cannot be used from this network");
    rateLimit(`console-setup:${clientIp(req)}`, 10, 15 * 60_000);
    const b = parse(setupSchema, body);
    const r = await this.setup.complete(b, clientIp(req), req.headers["user-agent"]);
    setSessionCookie(res, r.token, false, r.maxAgeMs, "console");
    return { stage: r.stage };
  }

  @Public()
  @Post("forgot-password")
  @HttpCode(200)
  async forgot(@Body() body: unknown, @Req() req: Request) {
    const b = parse(z.object({ email: z.string().trim().toLowerCase().email("Enter a valid email").max(254) }), body);
    rateLimit(`otp:${clientIp(req)}`, 20, 3600_000);
    // The Console Admin can reset by e-mail too, but only from a network the Console accepts.
    return this.account.requestCode("RESET", b.email, clientIp(req), { allowConsole: consoleIpAllowed(clientIp(req)) });
  }

  @AllowStages("PASSWORD_CHANGE", "MFA")
  @Get("me")
  async me(@CurrentUser() u: AuthUser) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: u.id }, include: { tenant: true, workspace: true, personal: { select: { photoId: true, completion: true } } } });
    const features = u.isPlatform ? [] : await this.catalog.features();
    const pol = await this.policyFor(u);
    const sys = await this.prisma.systemState.findUnique({ where: { id: 1 } });
    // Until somebody picks a language, the one of the company applies.
    const companyLanguage = (user.tenant?.settings as { regional?: { language?: LanguageCode } } | undefined)?.regional?.language;
    return {
      greeting: greetingFor(u.level, (sys?.settings as { greeting?: unknown } | null)?.greeting),
      id: user.id, email: user.email, username: user.username, name: user.name, title: user.title, phone: user.phone, photo: user.personal?.photoId ?? null, profileCompletion: user.personal?.completion ?? 0, isPlatform: user.isPlatform, platformRole: user.platformRole,
      level: u.level, role: user.role, primary: u.isPrimary, manageScope: u.manageScope, mayManageAdmins: u.mayManageAdmins, mayManageSuperAdmins: u.mayManageSuperAdmins, stage: u.stage, mustChangePassword: user.mustChangePassword, mfaEnabled: user.mfaEnabled,
      tenant: user.tenant ? { id: user.tenant.id, name: user.tenant.name, slug: user.tenant.slug, branding: user.tenant.branding, regional: companyFormat(user.tenant.settings), startPage: (user.tenant.settings as { startPage?: Record<string, string> }).startPage?.[u.level] ?? null } : null,
      team: user.workspace && !user.workspace.archivedAt ? { id: user.workspace.id, name: user.workspace.name, kind: user.workspace.kind, theme: user.workspace.theme } : null,
      access: u.access,
      // What the Console Admin's rules change on the screens, and the fields the Console added to forms
      controls: { ...EMPTY_VIEW, ...u.controls?.view }, extraFields: u.isPlatform ? [] : this.custom.fields(u.tenantId).map(fieldView),
      features: features.map((f) => ({ key: f.key, module: f.module, name: f.name, description: f.description, icon: f.icon, implemented: f.implemented })),
      preferences: this.applyPolicy(sanitizePreferences({ ...(companyLanguage ? { language: companyLanguage } : {}), ...(user.preferences as object) }), pol),
      appearancePolicy: pol,
      look: user.tenantId ? await this.design.look(user.tenantId, user) : null,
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
  async logout(@CurrentUser() u: AuthUser, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(u);
    await this.presence.refresh(u.id);
    await this.sampguard.revokeAtLogout(u.id).catch(() => undefined);
    this.sampconnect.signOut(u);
    res.clearCookie(sessionToken(req)?.cookie ?? SESSION_COOKIE, { path: "/" });
    return { ok: true };
  }

  @Post("mfa/setup")
  startMfa(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    return this.auth.startMfa(u, (body as { reset?: unknown } | null)?.reset === true);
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
    await this.presence.refresh(u.id);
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
    const { menu: _, ...prefs } = this.applyPolicy(sanitizePreferences((body ?? {}) as object), await this.policyFor(u));
    // The studio keeps the chosen theme and signature here as well, and the menu its order; they are changed there, not by this form.
    const had = (await this.prisma.user.findUniqueOrThrow({ where: { id: u.id }, select: { preferences: true } })).preferences as { appTheme?: unknown; designSignature?: unknown; menu?: unknown } | null; const menu = sanitizeMenuArrangement(had?.menu);
    await this.prisma.user.update({ where: { id: u.id }, data: { preferences: { ...(prefs as object), ...(had?.appTheme ? { appTheme: had.appTheme } : {}), ...(had?.designSignature ? { designSignature: had.designSignature } : {}), ...(menu ? { menu } : {}) } as object } });
    return { ...prefs, ...(menu ? { menu } : {}) };
  }

  /** The own order of the menu. It changes nothing about what the person may open. Null brings the usual order back. */
  @Put("preferences/menu")
  async menuOrder(@CurrentUser() u: AuthUser, @Body() body: { menu?: unknown }) {
    const menu = sanitizeMenuArrangement(body?.menu);
    if (body?.menu && !menu) throw new BadRequestException("This is not an order of the menu");
    const { menu: _, ...rest } = ((await this.prisma.user.findUniqueOrThrow({ where: { id: u.id }, select: { preferences: true } })).preferences ?? {}) as Record<string, unknown>;
    await this.prisma.user.update({ where: { id: u.id }, data: { preferences: { ...rest, ...(menu ? { menu } : {}) } as object } });
    return { menu };
  }
}
