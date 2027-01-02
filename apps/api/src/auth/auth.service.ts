import { BadRequestException, ForbiddenException, Injectable, Logger, UnauthorizedException } from "@nestjs/common";
import * as argon2 from "argon2";
import { authenticator } from "otplib";
import { passwordProblems } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { decryptSecret, encryptSecret, newToken, sha256, temporaryPassword } from "../common/crypto";
import { REMEMBER_ME_DAYS } from "@sampbidx/core";
import { CONSOLE_REMEMBER_DAYS, CONSOLE_SESSION_HOURS, LOCKOUT_MINUTES, MAX_FAILED_LOGINS, SESSION_TTL_HOURS, TEMP_PASSWORD_TTL_HOURS } from "../common/constants";
import type { AuthUser } from "../common/context";
import { isClosed } from "../common/organisation";

// Accept the code before, the current one and the next one either side (±60 s) so small clock differences do not lock people out.
authenticator.options = { window: 2 };

/**
 * When a code is rejected, looks up to ±15 minutes either side to tell a wrong code apart from a clock difference
 * between this server and the phone. Returns the difference in whole minutes, or null when the code matches nowhere.
 */
export function clockDriftMinutes(code: string, secret: string, now = Date.now()): number | null {
  for (let step = 3; step <= 30; step++) {
    for (const dir of [-1, 1]) {
      if (authenticator.clone({ epoch: now + dir * step * 30_000 }).generate(secret) === code) return Math.round((dir * step * 30) / 60);
    }
  }
  return null;
}

function wrongCode(code: string, secret: string, log: Logger): string {
  const drift = clockDriftMinutes(code, secret);
  if (drift === null) return "That code is not correct. Use the newest code for SampBidX in your authenticator app.";
  log.warn(`Authenticator code matched ${drift} minute(s) away from server time ${new Date().toISOString()}. Check the server clock (NTP) and the phone's clock.`);
  return `That code is about ${Math.abs(drift)} minute${Math.abs(drift) === 1 ? "" : "s"} ${drift > 0 ? "ahead of" : "behind"} this server's clock. Set your phone's date and time to automatic. If it already is, the server's clock is wrong and needs fixing (server time now: ${new Date().toISOString().slice(0, 19).replace("T", " ")} UTC).`;
}

export { hashPassword } from "../common/users";
import { SystemMailer } from "./mailer";

/** "Chrome on Windows" from a user agent string. */
export function describeAgent(ua?: string | null) {
  if (!ua) return "Unknown device";
  const b = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : ua.split(/[\s/]/)[0].slice(0, 40);
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${b} on ${os}` : b;
}
import { hashPassword } from "../common/users";

@Injectable()
export class AuthService {
  private log = new Logger("Auth");
  constructor(private prisma: PrismaService, private audit: AuditService, private mailer: SystemMailer) {}

  /**
   * Login security notification: an account that has signed in before now signs in from a browser and network
   * combination it has never used. The first sign-in of an account never alerts. A Super Admin can switch alerts off.
   */
  private async loginAlert(user: { id: string; email: string; tenantId: string | null }, ip?: string, userAgent?: string) {
    const earlier = await this.prisma.loginEvent.findMany({ where: { userId: user.id, success: true }, orderBy: { at: "desc" }, take: 200, select: { ip: true, userAgent: true } });
    if (earlier.length < 2) return; // the event just written is the first one
    if (earlier.slice(1).some((e) => e.ip === (ip ?? null) && e.userAgent === (userAgent ?? null))) return;
    if (user.tenantId) {
      const p = await this.prisma.emailPolicy.findUnique({ where: { tenantId: user.tenantId } });
      if (p && !p.loginAlerts) return;
    }
    const u = await this.prisma.user.findUnique({ where: { id: user.id } });
    const origin = process.env.WEB_ORIGIN ?? "http://localhost:3000";
    await this.mailer.sendTemplate("LOGIN_ALERT", user.email, {
      user_name: u?.name ?? user.email, sign_in_time: new Date().toUTCString(), ip_address: ip ?? "unknown", device: describeAgent(userAgent),
      reset_password_url: `${origin}/forgot-password${u?.isPlatform ? "?ws=console" : ""}`,
    }, { tenantId: user.tenantId, userId: user.id, queue: true }).catch((e) => this.log.warn(`Login alert not queued: ${String(e)}`));
  }

  /** Issues a new temporary password for the owner. Only reachable from the server command line. */
  async resetOwnerPassword(): Promise<{ email: string; password: string }> {
    const pw = temporaryPassword();
    const owner = await this.prisma.user.findFirst({ where: { isPlatform: true, platformRole: "OWNER" } });
    if (!owner) throw new Error("No Console Admin exists yet. Open /console/setup with the setup code from the API log, or run: pnpm --filter @sampbidx/api console:setup-code");
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: owner.id },
        data: { passwordHash: await hashPassword(pw), mustChangePassword: true, tempPasswordExpiresAt: new Date(Date.now() + TEMP_PASSWORD_TTL_HOURS * 3600_000), failedLogins: 0, lockedUntil: null, status: "ACTIVE" },
      }),
      this.prisma.session.updateMany({ where: { userId: owner.id, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    await this.audit.log(null, "platform.owner_password_reset_cli", { tenantId: null, entityType: "user", entityId: owner.id });
    return { email: owner.email, password: pw };
  }

  /** Finds a workspace user by email or, when username sign-in is on, by username. */
  async findByIdentifier(identifier: string, allowUsername: boolean) {
    const id = identifier.trim().toLowerCase();
    if (id.includes("@")) return this.prisma.user.findUnique({ where: { email: id }, include: { tenant: true } });
    if (!allowUsername) return null;
    return this.prisma.user.findUnique({ where: { username: id }, include: { tenant: true } });
  }

  async usernameLoginEnabled() {
    const s = await this.prisma.systemState.findUnique({ where: { id: 1 } });
    return (s?.settings as { auth?: { usernameLogin?: boolean } } | null)?.auth?.usernameLogin !== false;
  }

  /** Creates a session after a successful first factor. Remember Me sessions last REMEMBER_ME_DAYS. */
  async issueSession(user: { id: string; email: string; tenantId: string | null; mustChangePassword: boolean; mfaEnabled: boolean; isPlatform: boolean }, o: { method: "PASSWORD" | "OTP" | "SSO" | "sampconnect" | /** Opened from the Master Console, which asked for the second step */ "MASTER"; /** sampconnect: a second step was already asked for there */ twoStep?: boolean; /** SSO: the session at the identity server this one belongs to */ idp?: { sid: string | null; idToken: string | null }; remember: boolean; ip?: string; userAgent?: string; console: boolean }) {
    if (!user.isPlatform && (await this.suspendedEverywhere(user.id))) {
      await this.prisma.loginEvent.create({ data: { email: user.email, userId: user.id, console: false, success: false, reason: "identity_suspended", ip: o.ip, userAgent: o.userAgent } });
      throw new UnauthorizedException("This account cannot sign in at the moment. Contact your administrator.");
    }
    // A one-time code or SampGuard sign-in already proves the person; a temporary password still has to be replaced.
    // Two-step is optional for every account (Console included); it is turned on in My Security.
    const stage = user.mustChangePassword && o.method === "PASSWORD" ? "PASSWORD_CHANGE" : user.mfaEnabled && o.method !== "MASTER" && !(o.method === "sampconnect" && o.twoStep) ? "MFA" : "FULL";
    const remember = o.remember;
    const hours = remember ? (user.isPlatform ? CONSOLE_REMEMBER_DAYS : REMEMBER_ME_DAYS) * 24 : user.isPlatform ? CONSOLE_SESSION_HOURS : SESSION_TTL_HOURS;
    const token = newToken();
    await this.prisma.session.create({
      data: { userId: user.id, tokenHash: sha256(token), stage, ip: o.ip, userAgent: o.userAgent, remember, method: o.method, idpSid: o.idp?.sid, idTokenEnc: o.idp?.idToken ? encryptSecret(o.idp.idToken) : null, expiresAt: new Date(Date.now() + hours * 3600_000) },
    });
    await this.prisma.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null, lastLoginAt: stage === "FULL" ? new Date() : undefined } });
    await this.prisma.loginEvent.create({ data: { email: user.email, userId: user.id, console: o.console, success: true, reason: `${o.method}:${stage}`, ip: o.ip, userAgent: o.userAgent } });
    await this.loginAlert(user, o.ip, o.userAgent);
    await this.audit.log({ id: user.id, email: user.email, tenantId: user.tenantId }, "auth.login", { ip: o.ip, details: { stage, console: o.console, method: o.method, remember } });
    return { token, stage, remember, maxAgeMs: hours * 3600_000 };
  }

  /** The Master Console suspended the Sampledge account this account belongs to. Then no way of signing in works, the own password included. */
  private async suspendedEverywhere(userId: string) {
    const links = await this.prisma.userIdentity.findMany({ where: { userId, issuer: { not: null } }, select: { issuer: true, subject: true } });
    return links.length > 0 && (await this.prisma.identityState.count({ where: { active: false, OR: links.map((l) => ({ issuer: l.issuer as string, subject: l.subject })) } })) > 0;
  }

  async login(emailIn: string, password: string, consoleLogin: boolean, ip?: string, userAgent?: string, remember = false) {
    const email = emailIn.trim().toLowerCase();
    const fail = async (reason: string, userId?: string) => {
      await this.prisma.loginEvent.create({ data: { email, userId, console: consoleLogin, success: false, reason, ip, userAgent } });
      return new UnauthorizedException(consoleLogin ? "The username or password is not correct." : "The username, email or password is not correct.");
    };
    // The Console username is the email chosen at setup, or the username chosen in My Security. Either way it accepts only an existing Console Admin account (checked below).
    const user = consoleLogin ? await this.findByIdentifier(email, true) : await this.findByIdentifier(email, await this.usernameLoginEnabled());
    if (!user) {
      await argon2.hash(password); // keep timing similar for unknown accounts
      throw await fail("unknown_user");
    }
    if (consoleLogin !== user.isPlatform) throw await fail(consoleLogin ? "not_platform_user" : "platform_user_on_app_login", user.id);
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      await this.prisma.loginEvent.create({ data: { email, userId: user.id, console: consoleLogin, success: false, reason: "locked", ip, userAgent } });
      throw new UnauthorizedException(`Too many failed attempts. This account is paused for your safety. Try again in ${Math.max(1, Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60_000))} min, or use Forgot password.`);
    }
    if (!(await argon2.verify(user.passwordHash, password))) {
      const failed = user.failedLogins + 1;
      const lock = failed >= MAX_FAILED_LOGINS;
      await this.prisma.user.update({ where: { id: user.id }, data: { failedLogins: lock ? 0 : failed, lockedUntil: lock ? new Date(Date.now() + LOCKOUT_MINUTES * 60_000) : undefined } });
      if (lock) await this.audit.log(null, "auth.account_locked", { tenantId: user.tenantId, entityType: "user", entityId: user.id, ip });
      throw await fail("bad_password", user.id);
    }
    if (user.status !== "ACTIVE" || !user.activatedAt) throw await fail(user.activatedAt ? "inactive" : "not_activated", user.id);
    if (!user.isPlatform && isClosed(user.tenant?.status)) throw await fail("tenant_suspended", user.id);
    if (user.mustChangePassword && user.tempPasswordExpiresAt && user.tempPasswordExpiresAt < new Date()) {
      await this.prisma.loginEvent.create({ data: { email, userId: user.id, console: consoleLogin, success: false, reason: "temp_expired", ip, userAgent } });
      throw new UnauthorizedException(user.isPlatform ? "This temporary password has expired. Issue a new one from the server with: pnpm owner:reset-password" : "This temporary password has expired. Ask your administrator for a new one.");
    }

    return this.issueSession(user, { method: "PASSWORD", remember, ip, userAgent, console: consoleLogin });
  }

  async verifyMfa(u: AuthUser, code: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    if (!user.mfaEnabled || !user.mfaSecretEnc) throw new BadRequestException("Two-step verification is not set up");
    const clean = code.replace(/\s/g, "");
    const secret = decryptSecret(user.mfaSecretEnc);
    if (!authenticator.check(clean, secret)) {
      await this.audit.log(u, "auth.mfa_failed");
      throw new UnauthorizedException(wrongCode(clean, secret, this.log));
    }
    await this.prisma.session.update({ where: { id: u.sessionId }, data: { stage: "FULL" } });
    await this.prisma.user.update({ where: { id: u.id }, data: { lastLoginAt: new Date() } });
    await this.audit.log(u, "auth.mfa_verified");
    return { stage: "FULL" };
  }

  async changePassword(u: AuthUser, current: string, next: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    if (!(await argon2.verify(user.passwordHash, current))) throw new BadRequestException({ message: "Your current password is not correct", fields: [{ path: "currentPassword", message: "Not correct" }] });
    if (current === next) throw new BadRequestException({ message: "Choose a password different from the current one", fields: [{ path: "newPassword", message: "Same as current" }] });
    const problems = passwordProblems(next, undefined, [user.email.split("@")[0], ...user.name.split(/\s+/)]);
    if (problems.length) throw new BadRequestException({ message: "Please choose a stronger password", fields: problems.map((m) => ({ path: "newPassword", message: m })) });
    const stage = user.mfaEnabled ? "MFA" : "FULL";
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: u.id }, data: { passwordHash: await hashPassword(next), mustChangePassword: false, tempPasswordExpiresAt: null, passwordChangedAt: new Date(), lastLoginAt: stage === "FULL" ? new Date() : undefined } }),
      this.prisma.session.updateMany({ where: { userId: u.id, id: { not: u.sessionId }, revokedAt: null }, data: { revokedAt: new Date() } }),
      this.prisma.session.update({ where: { id: u.sessionId }, data: { stage } }),
    ]);
    await this.audit.log(u, "auth.password_changed");
    // Password change confirmation. A first password that replaces a temporary one is not a change the person needs warning about.
    if (!user.mustChangePassword) await this.mailer.sendTemplate("PASSWORD_CHANGED", user.email, { user_name: user.name, sign_in_time: new Date().toUTCString(), login_url: `${process.env.WEB_ORIGIN ?? "http://localhost:3000"}${user.isPlatform ? "/console/login" : "/login"}` }, { tenantId: user.tenantId, userId: user.id, queue: true }).catch(() => undefined);
    return { stage };
  }

  /**
   * Starts two-step setup. Opening the page again (reload, second tab, signing in later) shows the same key, so a code
   * from the app that already scanned it keeps working. Only an explicit reset issues a new key.
   */
  async startMfa(u: AuthUser, reset = false) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    if (user.mfaEnabled) throw new BadRequestException("Two-step verification is already on");
    if (!reset && user.mfaPendingSecretEnc) {
      const secret = decryptSecret(user.mfaPendingSecretEnc);
      return { secret, otpauthUrl: authenticator.keyuri(u.email, "SampBidX", secret) };
    }
    const secret = authenticator.generateSecret();
    await this.prisma.user.update({ where: { id: u.id }, data: { mfaPendingSecretEnc: encryptSecret(secret) } });
    return { secret, otpauthUrl: authenticator.keyuri(u.email, "SampBidX", secret) };
  }

  async confirmMfa(u: AuthUser, code: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    if (!user.mfaPendingSecretEnc) throw new BadRequestException("Start two-step setup first");
    const secret = decryptSecret(user.mfaPendingSecretEnc);
    const clean = code.replace(/\s/g, "");
    if (!authenticator.check(clean, secret)) throw new BadRequestException({ message: wrongCode(clean, secret, this.log), fields: [{ path: "code", message: "Not correct" }] });
    await this.prisma.user.update({ where: { id: u.id }, data: { mfaEnabled: true, mfaSecretEnc: encryptSecret(secret), mfaPendingSecretEnc: null, } });
    await this.audit.log(u, "auth.mfa_enabled");
    return { mfaEnabled: true };
  }

  async disableMfa(u: AuthUser, password: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    if (!(await argon2.verify(user.passwordHash, password))) throw new BadRequestException("Your password is not correct");
    await this.prisma.user.update({ where: { id: u.id }, data: { mfaEnabled: false, mfaSecretEnc: null, mfaPendingSecretEnc: null } });
    await this.audit.log(u, "auth.mfa_disabled");
    return { mfaEnabled: false };
  }

  /** Asks for the password again before something important changes. Wrong entries count towards the same lock as at sign-in. */
  async confirmPassword(user: { id: string; tenantId: string | null; passwordHash: string; failedLogins: number; lockedUntil: Date | null }, password: string) {
    const wrong = (m: string) => new BadRequestException({ message: m, fields: [{ path: "password", message: m }] });
    if (user.lockedUntil && user.lockedUntil > new Date()) throw wrong("Too many wrong passwords. Try again later.");
    if (await argon2.verify(user.passwordHash, password)) { if (user.failedLogins) await this.prisma.user.update({ where: { id: user.id }, data: { failedLogins: 0 } }); return; }
    const lock = user.failedLogins + 1 >= MAX_FAILED_LOGINS;
    await this.prisma.user.update({ where: { id: user.id }, data: { failedLogins: lock ? 0 : { increment: 1 }, lockedUntil: lock ? new Date(Date.now() + LOCKOUT_MINUTES * 60_000) : undefined } });
    if (lock) await this.audit.log(null, "auth.account_locked", { tenantId: user.tenantId, entityType: "user", entityId: user.id });
    throw wrong("Your password is not correct");
  }

  async logout(u: Pick<AuthUser, "id" | "email" | "tenantId" | "sessionId">) {
    await this.prisma.session.update({ where: { id: u.sessionId }, data: { revokedAt: new Date() } });
    await this.audit.log(u, "auth.logout");
  }

  async revokeSession(u: AuthUser, sessionId: string) {
    const s = await this.prisma.session.findFirst({ where: { id: sessionId, userId: u.id } });
    if (!s) throw new ForbiddenException("Session not found");
    await this.prisma.session.update({ where: { id: s.id }, data: { revokedAt: new Date() } });
    await this.audit.log(u, "auth.session_revoked", { entityType: "session", entityId: s.id });
  }
}
