import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Param, Post, Put, Query } from "@nestjs/common";
import { SIGNUP_LEVELS, REGISTRATION_FIELDS, TRIAL_DAYS_MAX, resolveFieldRules, sanitizeFieldRules } from "@sampbidx/core";
import { CurrentUser, Platform, RequireFeature, SuperOnly } from "../common/decorators";
import type { AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CatalogService } from "../common/catalog.service";
import { openOrganisation } from "./organisation-opener";
import { FreeSignupService } from "./free-signup.service";
import { ActivationService } from "./activation.service";
import { workspaceScope } from "../common/scope";
import { seats } from "../common/organisation";
import { PeopleService } from "../organisation/people.service";
import { AccountService } from "./account.service";
import { sanitizeGreeting } from "./auth.controller";
import { SystemMailer } from "./mailer";
import { SampGuardService } from "../sampguard/sampguard.service";

/** Console Admin: sign-in policy and requests for new organisations. */
@Platform()
@Controller("console")
export class ConsoleRegistrationsController {
  constructor(private prisma: PrismaService, private audit: AuditService, private account: AccountService, private mailer: SystemMailer, private sampguard: SampGuardService, private activation: ActivationService, private free: FreeSignupService) {}

  @Get("auth-settings")
  async getSettings() {
    const s = await this.account.settings();
    const st = await this.prisma.systemState.findUnique({ where: { id: 1 } });
    return { ...s, rules: resolveFieldRules(s.fieldRules, true), fields: REGISTRATION_FIELDS, mailServer: await this.mailer.platformConfigured(), greeting: sanitizeGreeting((st?.settings as { greeting?: unknown } | null)?.greeting), consoleRestricted: !!process.env.CONSOLE_ALLOWED_IPS, consoleHost: process.env.CONSOLE_HOST ?? null };
  }

  @Put("auth-settings")
  async putSettings(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ usernameLogin: z.boolean().optional(), otpLogin: z.boolean().optional(), publicSignup: z.boolean().optional(), invitationDays: z.number().int().min(1).max(30).optional(), autoApprove: z.boolean().optional(), trialEnabled: z.boolean().optional(), trialDays: z.number().int("Use whole days").min(1, "At least 1 day. Switch the trial off for accounts without an end date.").max(TRIAL_DAYS_MAX, `At most ${TRIAL_DAYS_MAX} days`).optional(), freePlanId: z.string().uuid().optional(), blockDisposable: z.boolean().optional(), fieldRules: z.record(z.string(), z.string()).optional(), greeting: z.object({ enabled: z.boolean(), durationSeconds: z.number(), messages: z.record(z.string(), z.string().max(240)) }).partial().optional() }), body);
    if (b.freePlanId) {
      const p = await this.prisma.plan.findUnique({ where: { id: b.freePlanId } });
      if (!p || p.status !== "ACTIVE" || p.forTenantId) throw new BadRequestException({ message: "Choose an active plan that is not made for one client", fields: [{ path: "freePlanId", message: "Choose an active plan" }] });
    }
    const st = await this.prisma.systemState.findUniqueOrThrow({ where: { id: 1 } });
    const settings = (st.settings ?? {}) as Record<string, unknown>;
    const cur = await this.account.settings();
    const { greeting, ...authPart } = b;
    const next = { ...cur, ...authPart, fieldRules: b.fieldRules ? sanitizeFieldRules(b.fieldRules, true) : cur.fieldRules };
    const g = greeting ? sanitizeGreeting({ ...sanitizeGreeting(settings.greeting), ...greeting, messages: { ...sanitizeGreeting(settings.greeting).messages, ...(greeting.messages ?? {}) } }) : settings.greeting;
    await this.prisma.systemState.update({ where: { id: 1 }, data: { settings: { ...settings, auth: next, ...(g ? { greeting: g } : {}) } as object } });
    await this.audit.log(u, "platform.auth_settings_changed", { tenantId: null, details: next, before: cur, after: next });
    return this.getSettings();
  }

  @Get("registrations")
  async list(@Query("status") status?: string, @Query("q") q?: string) {
    const rows = await this.prisma.registration.findMany({
      where: { ...(status ? { status } : { status: { not: "PENDING_VERIFICATION" } }), requestedLevel: "super", ...(q ? { OR: [{ email: { contains: q, mode: "insensitive" } }, { name: { contains: q, mode: "insensitive" } }, { companyName: { contains: q, mode: "insensitive" } }, { ref: { contains: q.toUpperCase() } }] } : {}) },
      orderBy: { createdAt: "desc" }, take: 200,
      select: { id: true, ref: true, source: true, status: true, requestedLevel: true, email: true, username: true, name: true, phone: true, companyName: true, country: true, data: true, consents: true, emailVerifiedAt: true, decidedAt: true, decidedById: true, invitationId: true, decisionNote: true, tenantId: true, userId: true, createdAt: true },
    });
    const own = rows.filter((r) => r.status === "APPROVED" && !r.decidedById && !r.invitationId);
    const [mails, tenants] = await Promise.all([
      this.prisma.emailLog.findMany({ where: { userId: { in: own.map((r) => r.userId).filter((x): x is string => !!x) }, templateKey: "WELCOME_FREE" }, orderBy: { createdAt: "desc" }, distinct: ["userId"], select: { userId: true, status: true, error: true, createdAt: true, attempts: true } }),
      this.prisma.tenant.findMany({ where: { id: { in: own.map((r) => r.tenantId).filter((x): x is string => !!x) } }, select: { id: true, status: true, trialEndsAt: true, plan: { select: { name: true } } } }),
    ]);
    return rows.map(({ decidedById: _by, invitationId: _inv, userId, ...r }) => {
      const automatic = own.some((o) => o.id === r.id), t = automatic ? tenants.find((x) => x.id === r.tenantId) : null;
      return { ...r, automatic, client: t ? { status: t.status, trialEndsAt: t.trialEndsAt, plan: t.plan?.name ?? null } : null, welcomeEmail: automatic ? mails.find((m) => m.userId === userId) ?? null : null };
    });
  }

  /** Sends the welcome e-mail of a free account again, with a new link. The answer says what the mail server made of it. */
  @Post("registrations/:id/welcome")
  @HttpCode(200)
  async welcomeAgain(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const reg = await this.prisma.registration.findUnique({ where: { id } });
    if (!reg || reg.status !== "APPROVED" || !reg.userId || reg.decidedById || reg.invitationId) throw new NotFoundException("This is not a free account that opened by itself");
    return this.free.welcome(reg.userId, u);
  }

  /** Approving creates the client organisation on the chosen plan and its first administrator. */
  @Post("registrations/:id/approve")
  @HttpCode(200)
  async approve(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ planId: z.string().uuid("Choose a plan"), slug: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{2,40}$/, "Use 2-40 lowercase letters, numbers or dashes"), trial: z.boolean().default(true), note: z.string().trim().max(500).optional() }), body);
    const reg = await this.prisma.registration.findUnique({ where: { id } });
    if (!reg || reg.status !== "PENDING_APPROVAL") throw new NotFoundException("This request is not waiting for approval");
    const plan = await this.prisma.plan.findUnique({ where: { id: b.planId } });
    if (!plan || plan.status !== "ACTIVE") throw new BadRequestException("Choose an active plan");
    if (await this.prisma.tenant.findUnique({ where: { slug: b.slug } })) throw new BadRequestException({ message: "This web address is taken", fields: [{ path: "slug", message: "Taken" }] });
    if (await this.prisma.user.findUnique({ where: { email: reg.email } })) throw new BadRequestException("An account already uses this email");
    const start = new Date(), rules = await this.free.rules();
    const r = await this.prisma.$transaction(async (tx) => {
      const { tenant, user } = await openOrganisation(tx, reg, { plan, slug: b.slug, start, trialEndsAt: b.trial ? new Date(start.getTime() + (plan.trialDays || rules.trialDays) * 86400_000) : null, createdById: u.id });
      if (reg.externalSubject) await tx.userIdentity.create({ data: { userId: user.id, provider: "SAMPGUARD", subject: reg.externalSubject, email: reg.email } }).catch(() => undefined);
      await tx.registration.update({ where: { id }, data: { status: "APPROVED", decidedById: u.id, decidedAt: new Date(), decisionNote: b.note, tenantId: tenant.id, userId: user.id, passwordHash: null } });
      return { tenant, user };
    });
    await this.audit.log(u, "registration.approved", { tenantId: r.tenant.id, entityType: "registration", entityId: id, details: { ref: reg.ref, plan: plan.name, slug: b.slug } });
    const loginUrl = `${process.env.WEB_ORIGIN ?? "http://localhost:3000"}/login`;
    // Account activation: the new organisation has no mail server yet, so this goes through the platform connection.
    // Whoever chose a password when asking (and proved the address then) can sign in; everyone else activates the account first.
    const invitation = reg.passwordHash ? null : await this.activation.invite(r.user.id, u);
    const mailed = invitation ? { ok: invitation.delivery !== "failed" } : await this.mailer.sendTemplate("ACCOUNT_ACTIVATED", reg.email, { user_name: reg.name, company_name: r.tenant.name, login_url: loginUrl, message: `Sign in with ${reg.email} and the password you chose.` }, { tenantId: null });
    await this.sampguard.enqueue("sampbidx.registration.decided", { registration_ref: reg.ref, registration_id: reg.externalId, decision: "approved", organisation: r.tenant.name });
    await this.sampguard.enqueue("sampbidx.account.created", { user_id: r.user.id, email: r.user.email, name: r.user.name, organisation: r.tenant.name, workspace_level: "super", role: "SUPER_ADMIN", created_via: "approval" });
    return { client: { id: r.tenant.id, name: r.tenant.name, slug: r.tenant.slug }, emailed: mailed.ok, invitation };
  }

  @Post("registrations/:id/reject")
  @HttpCode(200)
  async reject(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ note: z.string().trim().min(2, "Add a short reason").max(500) }), body);
    const reg = await this.prisma.registration.findUnique({ where: { id } });
    if (!reg || reg.status !== "PENDING_APPROVAL") throw new NotFoundException("This request is not waiting for approval");
    await this.prisma.registration.update({ where: { id }, data: { status: "REJECTED", decidedById: u.id, decidedAt: new Date(), decisionNote: b.note, passwordHash: null } });
    await this.audit.log(u, "registration.rejected", { tenantId: null, entityType: "registration", entityId: id, details: { ref: reg.ref } });
    await this.sampguard.enqueue("sampbidx.registration.decided", { registration_ref: reg.ref, registration_id: reg.externalId, decision: "rejected" });
    return { ok: true };
  }
}

/** Super Admins and Admins: invitation codes and the sign-up form for their people. */
@Controller("org")
export class InvitationsController {
  constructor(private prisma: PrismaService, private audit: AuditService, private account: AccountService, private catalog: CatalogService, private mailer: SystemMailer, private people: PeopleService) {}

  @RequireFeature("users", "view")
  @Get("invitations")
  async list(@CurrentUser() u: AuthUser) {
    const scope = await workspaceScope(this.prisma, u);
    const rows = await this.prisma.invitation.findMany({ where: { tenantId: u.tenantId as string, ...(scope ? { OR: [{ workspaceId: { in: scope } }, { createdById: u.id }] } : {}) }, orderBy: { createdAt: "desc" }, take: 200 });
    const ws = await this.prisma.workspace.findMany({ where: { id: { in: rows.map((r) => r.workspaceId).filter(Boolean) as string[] } }, select: { id: true, name: true } });
    const by = new Map((await this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.createdById) } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    const now = new Date();
    return rows.map((r) => ({ id: r.id, level: r.level, createdBy: by.get(r.createdById) ?? null, team: ws.find((w) => w.id === r.workspaceId) ?? null, email: r.email, note: r.note, codeHint: r.codeHint, expiresAt: r.expiresAt, createdAt: r.createdAt, state: r.revokedAt ? "revoked" : r.usedAt ? "used" : r.expiresAt < now ? "expired" : "open" }));
  }

  @RequireFeature("users", "edit")
  @Post("invitations")
  async create(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ level: z.enum(SIGNUP_LEVELS), workspaceId: z.string().uuid().optional().nullable(), email: z.string().trim().toLowerCase().email().optional().or(z.literal("")), note: z.string().trim().max(200).optional(), days: z.number().int().min(1).max(30).default(7), send: z.boolean().default(true) }), body);
    const role = b.level === "super" ? "SUPER_ADMIN" as const : b.level === "admin" ? "ADMIN" as const : "MEMBER" as const;
    this.people.assertMayGiveRole(u, role);
    b.workspaceId = await this.people.checkTeam(u, role, b.workspaceId);
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: u.tenantId as string }, include: { plan: true } });
    const s = await seats(this.prisma, this.catalog, t);
    if (!s.available) throw new ForbiddenException({ message: `Your subscription allows ${s.capacity} active users and all places are in use. Deactivate or archive someone, or ask for a larger plan.`, code: "capacity_reached", capacity: s.capacity, active: s.active });
    if (b.email && (await this.prisma.user.findUnique({ where: { email: b.email } }))) throw new BadRequestException({ message: "Someone already uses this email", fields: [{ path: "email", message: "Already registered" }] });
    const r = await this.account.createInvitation({ id: u.id, email: u.email, tenantId: t.id }, { level: b.level, workspaceId: b.workspaceId, email: b.email || null, note: b.note, days: b.days });
    let emailed = false;
    if (b.send && b.email) {
      const org = (t.branding as { displayName?: string })?.displayName || t.name;
      const m = await this.mailer.sendTemplate("INVITATION", b.email, { inviter_name: u.name, company_name: org, invitation_url: r.link, invitation_code: r.code, expires_on: r.inv.expiresAt.toUTCString() }, { tenantId: t.id, userId: u.id });
      emailed = m.ok;
    }
    return { id: r.inv.id, code: r.code, link: r.link, expiresAt: r.inv.expiresAt, emailed };
  }

  @RequireFeature("users", "edit")
  @Post("invitations/:id/revoke")
  @HttpCode(200)
  async revoke(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const inv = await this.prisma.invitation.findFirst({ where: { id, tenantId: u.tenantId as string } });
    if (!inv) throw new NotFoundException("Invitation not found");
    const scope = await workspaceScope(this.prisma, u);
    if (scope && inv.createdById !== u.id && (!inv.workspaceId || !scope.includes(inv.workspaceId))) throw new ForbiddenException("You can only withdraw invitations for your own teams");
    this.people.assertMayGiveRole(u, inv.level === "super" ? "SUPER_ADMIN" : inv.level === "admin" ? "ADMIN" : "MEMBER");
    await this.prisma.invitation.update({ where: { id }, data: { revokedAt: new Date() } });
    await this.audit.log(u, "invitation.revoked", { entityType: "invitation", entityId: id });
    return { ok: true };
  }

  @SuperOnly()
  @Get("registration-fields")
  async fields(@CurrentUser() u: AuthUser) {
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: u.tenantId as string } });
    const own = (t.settings as { registrationFields?: Record<string, string> })?.registrationFields ?? {};
    const platform = (await this.account.settings()).fieldRules;
    return { fields: REGISTRATION_FIELDS, rules: resolveFieldRules({ ...platform, ...own }), platformRules: resolveFieldRules(platform) };
  }

  @SuperOnly()
  @RequireFeature("users", "edit")
  @Put("registration-fields")
  async putFields(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const rules = sanitizeFieldRules(parse(z.object({ rules: z.record(z.string(), z.string()) }), body).rules);
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: u.tenantId as string } });
    await this.prisma.tenant.update({ where: { id: t.id }, data: { settings: { ...(t.settings as object), registrationFields: rules } as object } });
    await this.audit.log(u, "tenant.registration_fields_changed", { details: rules });
    return this.fields(u);
  }
}
