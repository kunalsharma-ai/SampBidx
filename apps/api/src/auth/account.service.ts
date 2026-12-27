import { BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Injectable, Logger, NotFoundException, ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import { randomBytes } from "crypto";
import {
  DEFAULT_FREE_SIGNUP, OTP_LENGTH, OTP_MAX_ATTEMPTS, OTP_MAX_PER_HOUR, OTP_RESEND_SECONDS, OTP_TTL_MINUTES, USERNAME_RE, checkRegistration, freeSignupRules, fullName, isDisposableMail, passwordProblems, resolveFieldRules, type FieldRules, type FreeSignupRules, type SignupLevel,
} from "@sampbidx/core";
import type { Registration } from "@prisma/client";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CatalogService } from "../common/catalog.service";
import { NotifyService } from "../notifications/notify.service";
import { hashPassword } from "../common/users";
import { invitationCode, keyedHash, newToken, numericCode, sha256 } from "../common/crypto";
import { AuthService } from "./auth.service";
import { SystemMailer } from "./mailer";
import { ActivationService } from "./activation.service";
import { FreeSignupService, type OpenedAccount } from "./free-signup.service";
import { captcha } from "./human-check";
import { searchPlaces, type PlaceList } from "../master/places";
import { SampGuardService } from "../sampguard/sampguard.service";
import { SubscriptionAccess } from "../subscription/access";
import { closedProblem, isClosed, takeSeat } from "../common/organisation";
import { PeopleService } from "../organisation/people.service";

type Purpose = "LOGIN" | "RESET" | "SIGNUP" | "EMAIL_CHANGE";
const GENERIC = `If an account exists for this email, we have sent a ${OTP_LENGTH}-digit code. It expires in ${OTP_TTL_MINUTES} minutes.`;

/** Free accounts one network may open within a day. The hourly limit on attempts comes on top. */
const FREE_PER_NETWORK_AND_DAY = 10;

export interface AuthSettings extends FreeSignupRules { usernameLogin: boolean; otpLogin: boolean; publicSignup: boolean; fieldRules: Record<string, string>; invitationDays: number }
export const DEFAULT_AUTH_SETTINGS: AuthSettings = { usernameLogin: true, otpLogin: true, publicSignup: true, fieldRules: {}, invitationDays: 7, ...DEFAULT_FREE_SIGNUP };

/** Email codes (sign-in, password reset), sign-up and invitations. */
@Injectable()
export class AccountService {
  private log = new Logger("Account");
  constructor(
    private prisma: PrismaService, private audit: AuditService, private auth: AuthService, private mailer: SystemMailer,
    private catalog: CatalogService, private notify: NotifyService, private sampguard: SampGuardService, private people: PeopleService, private activation: ActivationService, private subscription: SubscriptionAccess, private free: FreeSignupService) {}

  async settings(): Promise<AuthSettings> {
    const s = await this.prisma.systemState.findUnique({ where: { id: 1 } });
    const a = ((s?.settings as { auth?: Partial<AuthSettings> } | null)?.auth ?? {}) as Partial<AuthSettings>;
    return { ...DEFAULT_AUTH_SETTINGS, ...a, ...freeSignupRules(a), fieldRules: a.fieldRules ?? {} };
  }

  private codeHash(purpose: string, email: string, code: string) {
    return keyedHash(`${purpose}:${email}:${code}`);
  }

  /** Creates and e-mails a code. Silently does nothing when limits are reached (the caller always answers the same way). */
  private async issueCode(purpose: Purpose, email: string, ip: string | undefined, link: { userId?: string; registrationId?: string }, send: (code: string) => Promise<{ ok: boolean; error?: string; queued?: boolean }>) {
    const since = new Date(Date.now() - 3600_000);
    const recent = await this.prisma.authCode.findMany({ where: { email, purpose, createdAt: { gt: since } }, orderBy: { createdAt: "desc" }, take: OTP_MAX_PER_HOUR });
    if (recent[0] && Date.now() - recent[0].createdAt.getTime() < OTP_RESEND_SECONDS * 1000) return { sent: false, reason: "too_soon" as const };
    if (recent.length >= OTP_MAX_PER_HOUR) return { sent: false, reason: "hourly_limit" as const };
    // Only the newest code works.
    await this.prisma.authCode.updateMany({ where: { email, purpose, consumedAt: null }, data: { consumedAt: new Date() } });
    const code = numericCode(OTP_LENGTH);
    await this.prisma.authCode.create({ data: { email, purpose, codeHash: this.codeHash(purpose, email, code), userId: link.userId, registrationId: link.registrationId, ip, expiresAt: new Date(Date.now() + OTP_TTL_MINUTES * 60_000) } });
    const r = await send(code);
    return { sent: r.ok, waiting: !!r.queued, reason: r.ok ? undefined : ("delivery" as const), error: r.error };
  }

  /** Checks a code; counts wrong attempts against the newest code and locks it after OTP_MAX_ATTEMPTS. */
  private async consumeCode(purpose: Purpose, email: string, code: string, registrationId?: string) {
    const row = await this.prisma.authCode.findFirst({ where: { email, purpose, consumedAt: null, ...(registrationId ? { registrationId } : {}) }, orderBy: { createdAt: "desc" } });
    const bad = (m: string) => new UnauthorizedException({ message: m, fields: [{ path: "code", message: m }] });
    if (!row || row.expiresAt < new Date()) throw bad("This code has expired. Ask for a new one.");
    if (row.attempts >= OTP_MAX_ATTEMPTS) throw bad("Too many wrong codes. Ask for a new one.");
    if (row.codeHash !== this.codeHash(purpose, email, code.replace(/\s/g, ""))) {
      const left = OTP_MAX_ATTEMPTS - row.attempts - 1;
      await this.prisma.authCode.update({ where: { id: row.id }, data: { attempts: { increment: 1 }, consumedAt: left <= 0 ? new Date() : undefined } });
      throw bad(left > 0 ? `That code is not correct. ${left} ${left === 1 ? "try" : "tries"} left.` : "Too many wrong codes. Ask for a new one.");
    }
    // Only one of two requests with the same code gets through.
    const used = await this.prisma.authCode.updateMany({ where: { id: row.id, consumedAt: null }, data: { consumedAt: new Date() } });
    if (!used.count) throw bad("This code was already used.");
    return row;
  }

  private async eligibleUser(email: string, allowConsole = false) {
    const user = await this.prisma.user.findUnique({ where: { email }, include: { tenant: true } });
    if (!user || (user.isPlatform && !allowConsole) || user.status !== "ACTIVE") return null;
    if (isClosed(user.tenant?.status) || !user.activatedAt) return null;
    return user;
  }

  // ------------------------------------------------------------------ email code sign-in and password reset

  /** allowConsole: password reset only, from a network the Console accepts. Console sign-in still needs two-step verification afterwards. */
  async requestCode(purpose: "LOGIN" | "RESET", emailIn: string, ip?: string, o: { allowConsole?: boolean } = {}) {
    const email = emailIn.trim().toLowerCase();
    const st = await this.settings();
    if (purpose === "LOGIN" && !st.otpLogin) throw new ForbiddenException("Sign-in with an email code is switched off");
    const user = await this.eligibleUser(email, purpose === "RESET" && !!o.allowConsole);
    // Someone who has not activated their account yet has no password to reset: they get a fresh activation link instead.
    if (!user && purpose === "RESET") await this.activation.askedForPassword(email);
    if (user && (await this.mailer.canDeliver(user.tenantId))) {
      const r = await this.issueCode(purpose, email, ip, { userId: user.id }, async (code) => {
        if (purpose === "LOGIN") return this.mailer.sendTemplate("OTP_LOGIN", email, { user_name: user.name, verification_code: code, expiry_minutes: OTP_TTL_MINUTES }, { tenantId: user.tenantId, userId: user.id });
        // Password reset: the e-mail carries both the code and a single-use link. Using either one retires the other.
        const link = await this.resetLink(user, ip);
        return this.mailer.sendTemplate("FORGOT_PASSWORD", email, { user_name: user.name, verification_code: code, reset_password_url: link, expiry_minutes: OTP_TTL_MINUTES }, { tenantId: user.tenantId, userId: user.id });
      });
      await this.audit.log({ id: user.id, email, tenantId: user.tenantId }, purpose === "LOGIN" ? "auth.otp_requested" : "auth.reset_requested", { ip, details: { sent: r.sent, reason: r.reason } });
    }
    return { message: GENERIC, resendInSeconds: OTP_RESEND_SECONDS, expiresInMinutes: OTP_TTL_MINUTES, deliveryAvailable: await this.mailer.platformConfigured() };
  }

  /** A single-use, time-limited reset link. Only a hash of the token is stored; a newer link retires the older ones. */
  private async resetLink(user: { id: string; email: string; isPlatform: boolean }, ip?: string) {
    await this.prisma.authCode.updateMany({ where: { email: user.email, purpose: "RESET_LINK", consumedAt: null }, data: { consumedAt: new Date() } });
    const token = newToken();
    await this.prisma.authCode.create({ data: { email: user.email, purpose: "RESET_LINK", codeHash: sha256(token), userId: user.id, ip, expiresAt: new Date(Date.now() + OTP_TTL_MINUTES * 60_000) } });
    return `${process.env.WEB_ORIGIN ?? "http://localhost:3000"}/reset-password?${user.isPlatform ? "ws=console&" : ""}token=${encodeURIComponent(token)}`;
  }

  /** Checks a reset link without using it, so the page can say straight away when it has expired. */
  async checkResetLink(token: string) {
    const row = await this.prisma.authCode.findFirst({ where: { purpose: "RESET_LINK", codeHash: sha256(token), consumedAt: null } });
    if (!row || row.expiresAt < new Date()) return { valid: false as const };
    return { valid: true as const, email: row.email.replace(/^(.).*?(.)?@/, (_, a: string, b?: string) => `${a}•••${b ?? ""}@`), expiresAt: row.expiresAt };
  }

  async verifyLoginCode(emailIn: string, code: string, remember: boolean, ip?: string, userAgent?: string) {
    const email = emailIn.trim().toLowerCase();
    const user = await this.eligibleUser(email);
    try {
      await this.consumeCode("LOGIN", email, code);
    } catch (e) {
      await this.prisma.loginEvent.create({ data: { email, userId: user?.id, success: false, reason: "otp_failed", ip, userAgent } });
      throw e;
    }
    if (!user) throw new UnauthorizedException("This account cannot sign in");
    await this.prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: user.emailVerifiedAt ?? new Date() } });
    return this.auth.issueSession(user, { method: "OTP", remember, ip, userAgent, console: false });
  }

  async verifyResetCode(emailIn: string, code: string) {
    const email = emailIn.trim().toLowerCase();
    const row = await this.consumeCode("RESET", email, code);
    const token = newToken();
    await this.prisma.authCode.create({ data: { email, purpose: "RESET_GRANT", codeHash: sha256(token), userId: row.userId, expiresAt: new Date(Date.now() + 15 * 60_000) } });
    return { resetToken: token, expiresInMinutes: 15 };
  }

  async completeReset(token: string, newPassword: string, ip?: string) {
    const grant = await this.prisma.authCode.findFirst({ where: { purpose: { in: ["RESET_GRANT", "RESET_LINK"] }, codeHash: sha256(token), consumedAt: null } });
    if (!grant || grant.expiresAt < new Date() || !grant.userId) throw new UnauthorizedException("This reset link has expired. Start again from Forgot password.");
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: grant.userId } });
    const problems = passwordProblems(newPassword, undefined, [user.email.split("@")[0], ...user.name.split(/\s+/)]);
    if (problems.length) throw new BadRequestException({ message: "Please choose a stronger password", fields: problems.map((m) => ({ path: "newPassword", message: m })) });
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(newPassword), mustChangePassword: false, tempPasswordExpiresAt: null, passwordChangedAt: new Date(), failedLogins: 0, lockedUntil: null, emailVerifiedAt: user.emailVerifiedAt ?? new Date() } }),
      this.prisma.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } }),
      // Every outstanding code, link and grant for this account stops working.
      this.prisma.authCode.updateMany({ where: { userId: user.id, purpose: { in: ["RESET", "RESET_LINK", "RESET_GRANT"] }, consumedAt: null }, data: { consumedAt: new Date() } }),
    ]);
    await this.audit.log({ id: user.id, email: user.email, tenantId: user.tenantId }, "auth.password_reset_by_email", { ip, details: { via: grant.purpose === "RESET_LINK" ? "link" : "code" } });
    await this.mailer.sendTemplate("PASSWORD_CHANGED", user.email, { user_name: user.name, sign_in_time: new Date().toUTCString(), login_url: `${process.env.WEB_ORIGIN ?? "http://localhost:3000"}${user.isPlatform ? "/console/login" : "/login"}` }, { tenantId: user.tenantId, userId: user.id });
    return { ok: true };
  }

  // ------------------------------------------------------------------ change of the own e-mail address

  /** The password proves that it is the person, the code that the new address is theirs. Nothing changes before both are given. */
  async startEmailChange(userId: string, emailIn: string, password: string, ip?: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } }), email = emailIn.trim().toLowerCase();
    await this.auth.confirmPassword(user, password);
    if (email === user.email) throw new BadRequestException({ message: "This is already your address", fields: [{ path: "email", message: "Already your address" }] });
    if (await this.prisma.user.findUnique({ where: { email } })) throw new ConflictException({ message: "This address cannot be used", fields: [{ path: "email", message: "Choose another address" }] });
    if (!(await this.mailer.canDeliver(user.tenantId))) throw new ServiceUnavailableException("The confirmation code cannot be sent, because no mail server is connected yet. Ask your administrator.");
    const r = await this.issueCode("EMAIL_CHANGE", email, ip, { userId }, (code) => this.mailer.sendTemplate("EMAIL_CHANGE", email, { user_name: user.name, verification_code: code, expiry_minutes: OTP_TTL_MINUTES }, { tenantId: user.tenantId, userId }));
    if (r.reason === "too_soon") throw new HttpException({ message: `Please wait ${OTP_RESEND_SECONDS} seconds before asking for another code.` }, HttpStatus.TOO_MANY_REQUESTS);
    if (r.reason === "hourly_limit") throw new HttpException({ message: "Too many codes requested. Try again in an hour." }, HttpStatus.TOO_MANY_REQUESTS);
    if (!r.sent) throw new ServiceUnavailableException(`We could not send the code: ${r.error}`);
    await this.audit.log(user, "profile.email_change_requested", { entityType: "user", entityId: userId, ip });
    return { expiresInMinutes: OTP_TTL_MINUTES, resendInSeconds: OTP_RESEND_SECONDS };
  }

  async confirmEmailChange(u: { id: string; sessionId: string }, emailIn: string, code: string, ip?: string) {
    const email = emailIn.trim().toLowerCase();
    const asked = await this.prisma.authCode.findFirst({ where: { email, purpose: "EMAIL_CHANGE", consumedAt: null }, orderBy: { createdAt: "desc" } });
    if (asked && asked.userId !== u.id) throw new BadRequestException({ message: "This code has expired. Ask for a new one.", fields: [{ path: "code", message: "Ask for a new code" }] });
    try { await this.consumeCode("EMAIL_CHANGE", email, code); }
    // The person stays signed in: a wrong code is a wrong entry here, not a lost session.
    catch (e) { throw e instanceof UnauthorizedException ? new BadRequestException(e.getResponse() as object) : e; }
    const before = await this.prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: u.id }, data: { email, emailVerifiedAt: new Date() } }),
      this.prisma.session.updateMany({ where: { userId: u.id, id: { not: u.sessionId }, revokedAt: null }, data: { revokedAt: new Date() } }),
      // Codes and links that went to the old address stop working.
      this.prisma.authCode.updateMany({ where: { userId: u.id, consumedAt: null }, data: { consumedAt: new Date() } }),
    ]).catch((e: { code?: string }) => { throw e.code === "P2002" ? new ConflictException({ message: "This address cannot be used", fields: [{ path: "email", message: "Choose another address" }] }) : e; });
    await this.audit.log({ ...before, email }, "profile.email_changed", { entityType: "user", entityId: u.id, before: { email: before.email }, after: { email }, ip });
    await this.mailer.sendTemplate("EMAIL_CHANGED", before.email, { user_name: before.name, new_email: email }, { tenantId: before.tenantId, userId: u.id, queue: true }).catch(() => undefined);
    return { email };
  }

  // ------------------------------------------------------------------ invitations

  private normaliseCode = (c: string) => c.trim().toUpperCase().replace(/\s+/g, "");

  async findInvitation(code: string) {
    const inv = await this.prisma.invitation.findUnique({ where: { codeHash: keyedHash(this.normaliseCode(code)) } });
    if (!inv || inv.revokedAt || inv.usedAt || inv.expiresAt < new Date()) return null;
    const [tenant, ws] = await Promise.all([
      this.prisma.tenant.findUnique({ where: { id: inv.tenantId } }),
      inv.workspaceId ? this.prisma.workspace.findUnique({ where: { id: inv.workspaceId } }) : null,
    ]);
    if (!tenant || closedProblem(tenant.status) || (await this.subscription.locked(tenant)) || (ws && ws.archivedAt)) return null;
    // The person who invited may have lost the right to add someone since then.
    if (!(await this.people.invitationSender(inv))) return null;
    return { inv, tenant, ws };
  }

  async createInvitation(actor: { id: string; email: string; tenantId: string }, d: { level: SignupLevel; workspaceId?: string | null; email?: string | null; note?: string | null; days: number }) {
    const code = invitationCode();
    const inv = await this.prisma.invitation.create({
      data: { tenantId: actor.tenantId, level: d.level, workspaceId: d.workspaceId ?? null, email: d.email?.toLowerCase() || null, note: d.note || null, codeHash: keyedHash(code), codeHint: code.slice(-4), createdById: actor.id, expiresAt: new Date(Date.now() + d.days * 86400_000) },
    });
    await this.audit.log(actor, "invitation.created", { entityType: "invitation", entityId: inv.id, details: { level: d.level, workspaceId: d.workspaceId, email: d.email } });
    return { inv, code, link: `${process.env.WEB_ORIGIN ?? "http://localhost:3000"}/signup?code=${encodeURIComponent(code)}` };
  }

  // ------------------------------------------------------------------ sign-up

  private async rulesFor(tenantId?: string | null): Promise<FieldRules> {
    const st = await this.settings();
    if (!tenantId) return resolveFieldRules(st.fieldRules, true);
    const t = await this.prisma.tenant.findUnique({ where: { id: tenantId } });
    const tenantRules = (t?.settings as { registrationFields?: Record<string, string> } | null)?.registrationFields ?? {};
    return resolveFieldRules({ ...st.fieldRules, ...tenantRules });
  }

  async signupOptions(code?: string) {
    const st = await this.settings();
    if (code) {
      const f = await this.findInvitation(code);
      if (!f) throw new NotFoundException("This invitation code is not valid. It may have expired, been used already or been withdrawn.");
      return {
        invitation: { level: f.inv.level, organisation: f.tenant.branding && (f.tenant.branding as { displayName?: string }).displayName || f.tenant.name, team: f.ws?.name ?? null, email: f.inv.email, expiresAt: f.inv.expiresAt },
        rules: await this.rulesFor(f.tenant.id), publicSignup: st.publicSignup, emailDelivery: await this.mailer.canDeliver(f.tenant.id),
      };
    }
    return { invitation: null, rules: await this.rulesFor(null), publicSignup: st.publicSignup, emailDelivery: await this.mailer.platformConfigured(), free: await this.freeOffer(st), captcha: captcha() };
  }

  /** What the sign-up page may promise: null while new organisations wait for approval. */
  private async freeOffer(st: AuthSettings) {
    const plan = st.autoApprove ? await this.free.plan(st) : null;
    return plan ? { plan: plan.name, trialDays: st.trialEnabled ? st.trialDays : null } : null;
  }

  async usernameFree(raw: string) {
    const u = raw.trim().toLowerCase();
    if (!USERNAME_RE.test(u)) return { valid: false, available: false, suggestion: null };
    const taken = async (username: string) => !!(await this.prisma.user.findUnique({ where: { username }, select: { id: true } })) || !!(await this.prisma.registration.findFirst({ where: { username, status: { in: ["PENDING_VERIFICATION", "PENDING_APPROVAL"] }, createdAt: { gt: new Date(Date.now() - 86400_000) } }, select: { id: true } }));
    if (!(await taken(u))) return { valid: true, available: true, suggestion: null };
    for (let n = 2; n < 30; n++) { const s = `${u.slice(0, 29)}${n}`; if (!(await taken(s))) return { valid: true, available: false, suggestion: s }; }
    return { valid: true, available: false, suggestion: null };
  }

  /** States and cities for the sign-up form, from the shared directory only. */
  async places(list: PlaceList, o: { country: string; state: string; q: string }) {
    const r = await searchPlaces(this.prisma, "", list, { ...o, only: !!o.state, shared: true, size: 100 });
    return { items: [...new Set(r.rows.map((x) => x.value))] };
  }

  async legal() {
    const s = ((await this.prisma.systemState.findUnique({ where: { id: 1 } }))?.settings ?? {}) as { termsText?: string; privacyText?: string };
    // Without a text of its own the form shows the page of the public website, so there is only ever one version.
    const pages = await this.prisma.siteEntry.findMany({ where: { kind: "PAGE", status: "PUBLISHED", slug: { in: ["terms", "privacy-policy"] } }, select: { slug: true, live: true } });
    const page = (slug: string) => String((pages.find((p) => p.slug === slug)?.live as { body?: string } | undefined)?.body ?? "").replace(/^#+ /gm, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/\*{1,2}([^*\n]+)\*{1,2}/g, "$1").trim() || null;
    return { terms: s.termsText?.trim() || page("terms"), privacy: s.privacyText?.trim() || page("privacy-policy") };
  }

  async startSignup(body: { level: SignupLevel; invitationCode?: string; values: Record<string, string | boolean>; password: string; confirmPassword: string }, ip?: string) {
    let invitation: Awaited<ReturnType<AccountService["findInvitation"]>> = null;
    let level = body.level;
    if (body.invitationCode) {
      invitation = await this.findInvitation(body.invitationCode);
      if (!invitation) throw new BadRequestException({ message: "This invitation code is not valid", fields: [{ path: "invitationCode", message: "Not valid or expired" }] });
      level = invitation.inv.level as SignupLevel; // the invitation decides the role, never the form
    } else if (level !== "super") {
      throw new BadRequestException({ message: "To join an existing organisation you need an invitation code from its administrator.", fields: [{ path: "invitationCode", message: "Invitation code required" }] });
    } else if (!(await this.settings()).publicSignup) {
      throw new ForbiddenException("New organisation requests are closed. Contact the SampBidX team.");
    }

    const st = await this.settings();
    const rules = await this.rulesFor(invitation?.tenant.id);
    const { values, problems } = checkRegistration(body.values, rules);
    const email = String(values.email ?? "");
    if (invitation?.inv.email && email && invitation.inv.email !== email) problems.push({ path: "email", message: "Use the email address the invitation was sent to" });
    if (!invitation && email && st.blockDisposable && isDisposableMail(email)) problems.push({ path: "email", message: "Use a permanent email address. Temporary mailboxes are not accepted." });
    if (body.password !== body.confirmPassword) problems.push({ path: "confirmPassword", message: "The passwords do not match" });
    for (const m of passwordProblems(body.password, undefined, [email.split("@")[0], String(values.firstName ?? ""), String(values.lastName ?? "")])) problems.push({ path: "password", message: m });
    if (problems.length) throw new BadRequestException({ message: "Please check the highlighted fields", fields: problems });

    if (await this.prisma.user.findUnique({ where: { email } })) throw new ConflictException({ message: "An account already uses this email. Sign in, or use Forgot password.", fields: [{ path: "email", message: "Already registered" }] });
    const username = typeof values.username === "string" ? values.username : undefined;
    if (username && ((await this.prisma.user.findUnique({ where: { username } })) || (await this.prisma.registration.findFirst({ where: { username, status: { in: ["PENDING_VERIFICATION", "PENDING_APPROVAL"] }, email: { not: email } } })))) {
      throw new ConflictException({ message: "This username is taken", fields: [{ path: "username", message: "Taken, try another" }] });
    }
    if (!invitation && ip && process.env.NODE_ENV !== "test" && (await this.prisma.registration.count({ where: { ip, source: "SELF", invitationId: null, status: "APPROVED", createdAt: { gt: new Date(Date.now() - 86400_000) } } })) >= FREE_PER_NETWORK_AND_DAY) {
      throw new HttpException({ message: "Too many new accounts were opened from this network today. Try again tomorrow, or contact the SampBidX team." }, HttpStatus.TOO_MANY_REQUESTS);
    }
    const pending = await this.prisma.registration.findFirst({ where: { email, status: "PENDING_APPROVAL" } });
    if (pending) throw new ConflictException({ message: `A request for this email is already waiting for approval (${pending.ref}).`, fields: [{ path: "email", message: "Request already pending" }] });

    const tenantId = invitation?.tenant.id ?? null;
    const route = invitation ? await this.mailer.canDeliver(tenantId) : await this.mailer.platformConfigured();
    if (!route) throw new ServiceUnavailableException("We cannot send the verification code because e-mail is not set up yet. Ask your administrator to connect a mail server, or try again later.");

    // Replace an earlier unverified attempt for the same email.
    await this.prisma.registration.updateMany({ where: { email, status: "PENDING_VERIFICATION" }, data: { status: "REJECTED", decisionNote: "Replaced by a newer sign-up" } });
    const { terms, privacy, marketing, ...data } = values;
    const reg = await this.prisma.registration.create({
      data: {
        ref: `REG-${Date.now().toString(36).toUpperCase()}${randomBytes(2).toString("hex").toUpperCase()}`, source: "SELF", status: "PENDING_VERIFICATION", requestedLevel: level,
        email, username: username ?? null, name: fullName(values), phone: values.mobile ? `${values.dialCode ?? ""} ${values.mobile}`.trim() : null,
        companyName: (values.companyName as string) ?? invitation?.tenant.name ?? null, country: (values.country as string) ?? null,
        data: data as object, consents: { terms: !!terms, privacy: !!privacy, marketing: !!marketing, at: new Date().toISOString(), ip: ip ?? null },
        passwordHash: await hashPassword(body.password), invitationId: invitation?.inv.id ?? null, tenantId, ip,
      },
    });
    const r = await this.issueCode("SIGNUP", email, ip, { registrationId: reg.id }, (code) =>
      this.mailer.sendTemplate("EMAIL_VERIFICATION", email, { verification_code: code, expiry_minutes: OTP_TTL_MINUTES }, { tenantId }));
    if (!r.sent && r.reason === "delivery") throw new ServiceUnavailableException(`We could not send the verification code: ${r.error}`);
    return { registrationId: reg.id, ref: reg.ref, email, level, expiresInMinutes: OTP_TTL_MINUTES, resendInSeconds: OTP_RESEND_SECONDS, needsApproval: !invitation && !(await this.freeOffer(st)), codeWaiting: !!r.waiting };
  }

  async resendSignupCode(registrationId: string, ip?: string) {
    const reg = await this.prisma.registration.findUnique({ where: { id: registrationId } });
    if (!reg || reg.status !== "PENDING_VERIFICATION") throw new NotFoundException("This sign-up has already finished or expired. Start again.");
    const r = await this.issueCode("SIGNUP", reg.email, ip, { registrationId: reg.id }, (code) =>
      this.mailer.sendTemplate("EMAIL_VERIFICATION", reg.email, { verification_code: code, expiry_minutes: OTP_TTL_MINUTES }, { tenantId: reg.tenantId }));
    if (r.reason === "too_soon") throw new HttpException({ message: `Please wait ${OTP_RESEND_SECONDS} seconds before asking for another code.` }, HttpStatus.TOO_MANY_REQUESTS);
    if (r.reason === "hourly_limit") throw new HttpException({ message: "Too many codes requested. Try again in an hour." }, HttpStatus.TOO_MANY_REQUESTS);
    if (!r.sent) throw new ServiceUnavailableException(`We could not send the code: ${r.error}`);
    return { resendInSeconds: OTP_RESEND_SECONDS, codeWaiting: !!r.waiting };
  }

  /**
   * Confirms the email. Invited people get their account straight away. A new organisation opens on the Free plan by itself,
   * or waits for the Console when automatic opening is off or could not finish.
   */
  async verifySignup(registrationId: string, code: string, remember: boolean, ip?: string, userAgent?: string) {
    const reg = await this.prisma.registration.findUnique({ where: { id: registrationId } });
    if (!reg || reg.status !== "PENDING_VERIFICATION") throw new NotFoundException("This sign-up has already finished or expired. Start again.");
    await this.consumeCode("SIGNUP", reg.email, code, reg.id);

    if (!reg.invitationId) {
      const owners = await this.prisma.user.findMany({ where: { isPlatform: true, status: "ACTIVE" }, select: { id: true } });
      let note: string | undefined;
      if ((await this.settings()).autoApprove) {
        let opened: OpenedAccount | null = null;
        try {
          opened = await this.free.open(reg, ip);
        } catch (e) {
          if (e instanceof HttpException) throw e;
          // The address is confirmed and nothing was half created. The request waits in the Console instead of being lost.
          note = `Automatic opening did not finish: ${(e as Error).message}`.slice(0, 400);
          this.log.error(`${reg.ref}: ${note}`);
        }
        if (opened) return this.enterFree(reg, opened, owners.map((o) => o.id), remember, ip, userAgent);
      }
      const upd = await this.prisma.registration.update({ where: { id: reg.id }, data: { status: "PENDING_APPROVAL", emailVerifiedAt: new Date(), decisionNote: note } });
      await this.notify.send(owners.map((o) => o.id), { tenantId: null, category: "announcement", type: "account.signup", params: { company: upd.companyName ?? upd.name, ref: upd.ref }, link: "/console/registrations" });
      await this.audit.log(null, "registration.verified", { tenantId: null, entityType: "registration", entityId: reg.id, ip, details: { ref: reg.ref, level: reg.requestedLevel } });
      await this.mailer.sendTemplate("REGISTRATION_RECEIVED", upd.email, { user_name: upd.name, company_name: upd.companyName ?? upd.name, reference: upd.ref }, { tenantId: null });
      await this.sampguard.enqueue("sampbidx.registration.created", { registration_ref: upd.ref, email: upd.email, name: upd.name, company_name: upd.companyName, country: upd.country, requested_workspace: upd.requestedLevel, status: "pending_approval" });
      return { status: "PENDING_APPROVAL" as const, ref: upd.ref };
    }

    const inv = await this.prisma.invitation.findUnique({ where: { id: reg.invitationId } });
    if (!inv || inv.usedAt || inv.revokedAt || inv.expiresAt < new Date()) throw new BadRequestException("The invitation expired before sign-up finished. Ask for a new invitation.");
    const tenant = await this.prisma.tenant.findUniqueOrThrow({ where: { id: inv.tenantId }, include: { plan: true } });
    if (closedProblem(tenant.status) || (await this.subscription.locked(tenant))) throw new ForbiddenException("This organisation is not active");
    const sender = await this.people.invitationSender(inv);
    if (!sender) throw new BadRequestException("This invitation is no longer valid. Ask for a new invitation.");
    const role = inv.level === "super" ? "SUPER_ADMIN" : inv.level === "admin" ? "ADMIN" : "MEMBER";
    if (await this.prisma.user.findUnique({ where: { email: reg.email } })) throw new ConflictException("An account already uses this email");

    const data = reg.data as Record<string, string>;
    const user = await this.prisma.$transaction(async (tx) => {
      // An open invitation holds no seat, so the seat is checked and taken here, together with the invitation itself.
      await takeSeat(tx, this.catalog, tenant.id);
      const used = await tx.invitation.updateMany({ where: { id: inv.id, usedAt: null, revokedAt: null }, data: { usedAt: new Date() } });
      if (!used.count) throw new ConflictException("This invitation was already used");
      const u = await tx.user.create({
        data: {
          tenantId: tenant.id, email: reg.email, name: reg.name, username: reg.username, phone: reg.phone, passwordHash: reg.passwordHash as string,
          mustChangePassword: false, passwordChangedAt: new Date(), activatedAt: new Date(), emailVerifiedAt: new Date(), title: data.designation ?? null,
          role, workspaceId: role === "SUPER_ADMIN" ? null : inv.workspaceId, ...this.people.origin(sender), createdById: inv.createdById,
          profile: { ...data, consents: reg.consents } as object, preferences: data.language ? { language: data.language } : {},
        },
      });
      await tx.invitation.update({ where: { id: inv.id }, data: { usedById: u.id } });
      await tx.registration.update({ where: { id: reg.id }, data: { status: "APPROVED", emailVerifiedAt: new Date(), userId: u.id, decidedAt: new Date(), decisionNote: "Invitation", passwordHash: null } });
      return u;
    });
    await this.audit.log({ id: user.id, email: user.email, tenantId: tenant.id }, "user.joined_by_invitation", { entityType: "user", entityId: user.id, ip, details: { invitationId: inv.id, role, workspaceId: inv.workspaceId } });
    const ws = inv.workspaceId ? await this.prisma.workspace.findUnique({ where: { id: inv.workspaceId } }) : null;
    await this.notify.send([inv.createdById], { tenantId: tenant.id, category: "announcement", type: "account.joined", params: { name: user.name, workspace: ws?.name ?? tenant.name }, link: "/people" });
    await this.mailer.sendTemplate("WELCOME", user.email, { user_name: user.name, workspace_name: ws?.name ?? tenant.name }, { tenantId: tenant.id, userId: user.id });
    await this.sampguard.enqueue("sampbidx.account.created", { user_id: user.id, email: user.email, name: user.name, organisation: tenant.name, workspace_level: inv.level, role, created_via: "invitation" });
    const s = await this.auth.issueSession(user, { method: "OTP", remember, ip, userAgent, console: false });
    return { status: "ACTIVE" as const, ...s };
  }

  /** Everything after the account exists. None of it may cost the person their account when it fails. */
  private async enterFree(reg: Registration, { tenant, user, plan }: OpenedAccount, console: string[], remember: boolean, ip?: string, userAgent?: string) {
    const quietly = (what: string, p: Promise<unknown>) => p.catch((e) => this.log.warn(`${reg.ref} ${what}: ${String(e)}`));
    await quietly("console notification", this.notify.send(console, { tenantId: null, category: "announcement", type: "account.free_signup", params: { company: tenant.name, plan: plan.name }, link: `/console/clients/${tenant.id}` }));
    await quietly("SampGuard event", this.sampguard.enqueue("sampbidx.account.created", { user_id: user.id, email: user.email, name: user.name, organisation: tenant.name, workspace_level: "super", role: "SUPER_ADMIN", created_via: "free_signup" }));
    const welcome = await this.free.welcome(user.id).catch((e) => { this.log.error(`${reg.ref} welcome e-mail: ${String(e)}`); return { state: "failed" as const, error: null }; });
    const s = await this.auth.issueSession(user, { method: "OTP", remember, ip, userAgent, console: false });
    return {
      status: "ACTIVE" as const, ...s, welcomeEmail: welcome.state,
      account: { workspace: tenant.name, address: `${process.env.WEB_ORIGIN ?? "http://localhost:3000"}/w/${tenant.slug}`, username: user.username ?? user.email, email: user.email, plan: plan.name, trialStartsAt: tenant.trialEndsAt ? tenant.subscriptionStart : null, trialEndsAt: tenant.trialEndsAt },
    };
  }
}
