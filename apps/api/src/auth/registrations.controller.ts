import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Param, Post, Put, Query } from "@nestjs/common";
import { SIGNUP_LEVELS, REGISTRATION_FIELDS, resolveFieldRules, sanitizeFieldRules } from "@sampbidx/core";
import { CurrentUser, Platform, RequireFeature, SuperOnly } from "../common/decorators";
import type { AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CatalogService } from "../common/catalog.service";
import { createUserWithTempPassword } from "../common/users";
import { TEMP_PASSWORD_TTL_HOURS } from "../common/constants";
import { workspaceScope } from "../common/scope";
import { AccountService } from "./account.service";
import { sanitizeGreeting } from "./auth.controller";
import { SystemMailer } from "./mailer";
import { SampGuardService } from "../sampguard/sampguard.service";

/** Console Admin: sign-in policy and new Super Workspace requests. */
@Platform()
@Controller("console")
export class ConsoleRegistrationsController {
  constructor(private prisma: PrismaService, private audit: AuditService, private account: AccountService, private mailer: SystemMailer, private sampguard: SampGuardService) {}

  @Get("auth-settings")
  async getSettings() {
    const s = await this.account.settings();
    const st = await this.prisma.systemState.findUnique({ where: { id: 1 } });
    return { ...s, rules: resolveFieldRules(s.fieldRules), fields: REGISTRATION_FIELDS, mailServer: this.mailer.platformConfigured(), greeting: sanitizeGreeting((st?.settings as { greeting?: unknown } | null)?.greeting), consoleRestricted: !!process.env.CONSOLE_ALLOWED_IPS, consoleHost: process.env.CONSOLE_HOST ?? null };
  }

  @Put("auth-settings")
  async putSettings(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ usernameLogin: z.boolean().optional(), otpLogin: z.boolean().optional(), publicSignup: z.boolean().optional(), fieldRules: z.record(z.string(), z.string()).optional(), greeting: z.object({ enabled: z.boolean(), durationSeconds: z.number(), messages: z.record(z.string(), z.string().max(240)) }).partial().optional() }), body);
    const st = await this.prisma.systemState.findUniqueOrThrow({ where: { id: 1 } });
    const settings = (st.settings ?? {}) as Record<string, unknown>;
    const cur = await this.account.settings();
    const { greeting, ...authPart } = b;
    const next = { ...cur, ...authPart, fieldRules: b.fieldRules ? sanitizeFieldRules(b.fieldRules) : cur.fieldRules };
    const g = greeting ? sanitizeGreeting({ ...sanitizeGreeting(settings.greeting), ...greeting, messages: { ...sanitizeGreeting(settings.greeting).messages, ...(greeting.messages ?? {}) } }) : settings.greeting;
    await this.prisma.systemState.update({ where: { id: 1 }, data: { settings: { ...settings, auth: next, ...(g ? { greeting: g } : {}) } as object } });
    await this.audit.log(u, "platform.auth_settings_changed", { tenantId: null, details: next });
    return this.getSettings();
  }

  @Get("registrations")
  async list(@Query("status") status?: string, @Query("q") q?: string) {
    return this.prisma.registration.findMany({
      where: { ...(status ? { status } : { status: { not: "PENDING_VERIFICATION" } }), requestedLevel: "super", ...(q ? { OR: [{ email: { contains: q, mode: "insensitive" } }, { name: { contains: q, mode: "insensitive" } }, { companyName: { contains: q, mode: "insensitive" } }, { ref: { contains: q.toUpperCase() } }] } : {}) },
      orderBy: { createdAt: "desc" }, take: 200,
      select: { id: true, ref: true, source: true, status: true, requestedLevel: true, email: true, username: true, name: true, phone: true, companyName: true, country: true, data: true, consents: true, emailVerifiedAt: true, decidedAt: true, decisionNote: true, tenantId: true, createdAt: true },
    });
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
    const d = reg.data as Record<string, string>;
    const start = new Date();
    const r = await this.prisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.create({ data: {
        name: reg.companyName || reg.name, slug: b.slug, planId: plan.id, status: b.trial ? "TRIAL" : "ACTIVE", trialEndsAt: b.trial ? new Date(start.getTime() + Math.max(plan.trialDays, 1) * 86400_000) : null,
        contactName: reg.name, contactEmail: reg.email, phone: reg.phone, country: reg.country, website: d.website ?? null, address: [d.address, d.city, d.state, d.postalCode].filter(Boolean).join(", ") || null,
      } });
      let temporaryPassword: string | null = null;
      let user;
      if (reg.passwordHash) {
        user = await tx.user.create({ data: { tenantId: tenant.id, email: reg.email, name: reg.name, username: reg.username, phone: reg.phone, passwordHash: reg.passwordHash, mustChangePassword: false, passwordChangedAt: new Date(), emailVerifiedAt: reg.emailVerifiedAt, tenantRole: "SUPER_ADMIN", title: d.designation ?? "Super Workspace Administrator", createdById: u.id, profile: { ...d, consents: reg.consents } as object, preferences: d.language ? { language: d.language } : {} } });
      } else {
        const c = await createUserWithTempPassword(tx, { tenantId: tenant.id, email: reg.email, name: reg.name, tenantRole: "SUPER_ADMIN", title: d.designation ?? "Super Workspace Administrator", createdById: u.id });
        user = c.user; temporaryPassword = c.temporaryPassword;
      }
      if (reg.externalSubject) await tx.userIdentity.create({ data: { userId: user.id, provider: "SAMPGUARD", subject: reg.externalSubject, email: reg.email } }).catch(() => undefined);
      await tx.registration.update({ where: { id }, data: { status: "APPROVED", decidedById: u.id, decidedAt: new Date(), decisionNote: b.note, tenantId: tenant.id, userId: user.id, passwordHash: null } });
      return { tenant, user, temporaryPassword };
    });
    await this.audit.log(u, "registration.approved", { tenantId: r.tenant.id, entityType: "registration", entityId: id, details: { ref: reg.ref, plan: plan.name, slug: b.slug } });
    const loginUrl = `${process.env.WEB_ORIGIN ?? "http://localhost:3000"}/login`;
    const mailed = await this.mailer.send({ to: reg.email, subject: "Your SampBidX workspace is ready", text: `Hello ${reg.name},\n\nYour SampBidX Super Workspace for ${r.tenant.name} has been approved.\nSign in at ${loginUrl} with ${reg.email}${reg.passwordHash ? " and the password you chose." : ". Your administrator will share a temporary password with you separately."}\n\nWelcome to SampBidX.` });
    await this.sampguard.enqueue("sampbidx.registration.decided", { registration_ref: reg.ref, registration_id: reg.externalId, decision: "approved", organisation: r.tenant.name });
    await this.sampguard.enqueue("sampbidx.account.created", { user_id: r.user.id, email: r.user.email, name: r.user.name, organisation: r.tenant.name, workspace_level: "super", created_via: "approval" });
    return { client: { id: r.tenant.id, name: r.tenant.name, slug: r.tenant.slug }, emailed: mailed.ok, credentials: r.temporaryPassword ? { loginUrl, username: r.user.email, temporaryPassword: r.temporaryPassword, expiresInHours: TEMP_PASSWORD_TTL_HOURS } : null };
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

/** Super Workspace and Bid Managers: invitation codes and the sign-up form for their people. */
@Controller("workspace")
export class InvitationsController {
  constructor(private prisma: PrismaService, private audit: AuditService, private account: AccountService, private catalog: CatalogService, private mailer: SystemMailer) {}

  @RequireFeature("users", "view")
  @Get("invitations")
  async list(@CurrentUser() u: AuthUser) {
    const scope = await workspaceScope(this.prisma, u);
    const rows = await this.prisma.invitation.findMany({ where: { tenantId: u.tenantId as string, ...(scope ? { workspaceId: { in: scope } } : {}) }, orderBy: { createdAt: "desc" }, take: 200 });
    const ws = await this.prisma.workspace.findMany({ where: { id: { in: rows.map((r) => r.workspaceId).filter(Boolean) as string[] } }, select: { id: true, name: true } });
    const now = new Date();
    return rows.map((r) => ({ id: r.id, level: r.level, workspace: ws.find((w) => w.id === r.workspaceId) ?? null, email: r.email, note: r.note, codeHint: r.codeHint, expiresAt: r.expiresAt, createdAt: r.createdAt, state: r.revokedAt ? "revoked" : r.usedAt ? "used" : r.expiresAt < now ? "expired" : "open" }));
  }

  @RequireFeature("users", "edit")
  @Post("invitations")
  async create(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ level: z.enum(SIGNUP_LEVELS), workspaceId: z.string().uuid().optional().nullable(), email: z.string().trim().toLowerCase().email().optional().or(z.literal("")), note: z.string().trim().max(200).optional(), days: z.number().int().min(1).max(30).default(7), send: z.boolean().default(false) }), body);
    if (b.level === "super") {
      if (u.level !== "super") throw new ForbiddenException("Only Super Workspace administrators can invite administrators");
      b.workspaceId = null;
    } else {
      if (!b.workspaceId) throw new BadRequestException({ message: "Choose the workspace the person will join", fields: [{ path: "workspaceId", message: "Required" }] });
      const ws = await this.prisma.workspace.findFirst({ where: { id: b.workspaceId, tenantId: u.tenantId as string, archivedAt: null } });
      if (!ws) throw new BadRequestException("Workspace not found");
      if ((b.level === "manager") !== (ws.type === "MANAGER")) throw new BadRequestException(b.level === "manager" ? "Choose a Bid Manager workspace" : "Choose a Bid Executive workspace");
      if (u.level === "manager" && b.level === "manager") throw new ForbiddenException("Bid Managers can invite Bid Executives only");
      const scope = await workspaceScope(this.prisma, u);
      if (scope && !scope.includes(ws.id)) throw new ForbiddenException("You can only invite people into your own workspaces");
    }
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: u.tenantId as string }, include: { plan: true } });
    const active = await this.prisma.user.count({ where: { tenantId: t.id, status: "ACTIVE" } });
    if (active >= this.catalog.limits(t).users) throw new ForbiddenException("Your plan has no free user places left");
    if (b.email && (await this.prisma.user.findUnique({ where: { email: b.email } }))) throw new BadRequestException({ message: "Someone already uses this email", fields: [{ path: "email", message: "Already registered" }] });
    const r = await this.account.createInvitation({ id: u.id, email: u.email, tenantId: t.id }, { level: b.level, workspaceId: b.workspaceId, email: b.email || null, note: b.note, days: b.days });
    let emailed = false;
    if (b.send && b.email) {
      const org = (t.branding as { displayName?: string })?.displayName || t.name;
      const m = await this.mailer.send({ to: b.email, subject: `${u.name} invited you to ${org} on SampBidX`, text: `${u.name} invited you to join ${org} on SampBidX.\n\nCreate your account here: ${r.link}\nInvitation code: ${r.code}\n\nThe invitation expires on ${r.inv.expiresAt.toUTCString()}.` }, { tenantId: t.id, userId: u.id });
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
    if (scope && (!inv.workspaceId || !scope.includes(inv.workspaceId))) throw new ForbiddenException("You can only withdraw invitations for your own workspaces");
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
