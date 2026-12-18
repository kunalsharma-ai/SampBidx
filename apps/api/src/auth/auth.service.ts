import { BadRequestException, ForbiddenException, Injectable, Logger, UnauthorizedException } from "@nestjs/common";
import * as argon2 from "argon2";
import { authenticator } from "otplib";
import { passwordProblems } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { decryptSecret, encryptSecret, newToken, sha256, temporaryPassword } from "../common/crypto";
import { REMEMBER_ME_DAYS } from "@sampbidx/core";
import { CONSOLE_REMEMBER_DAYS, CONSOLE_SESSION_HOURS, LOCKOUT_MINUTES, MAX_FAILED_LOGINS, SESSION_TTL_HOURS, SUPER_CONSOLE_LOGINS, TEMP_PASSWORD_TTL_HOURS } from "../common/constants";
import type { AuthUser } from "../common/context";

authenticator.options = { window: 1 };

export { hashPassword } from "../common/users";
import { hashPassword } from "../common/users";

@Injectable()
export class AuthService {
  private log = new Logger("Auth");
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  /** Issues a new temporary password for the owner. Only reachable from the server command line. */
  async resetOwnerPassword(): Promise<string> {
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
    return pw;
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
  async issueSession(user: { id: string; email: string; tenantId: string | null; mustChangePassword: boolean; mfaEnabled: boolean; isPlatform: boolean }, o: { method: "PASSWORD" | "OTP" | "SSO"; remember: boolean; ip?: string; userAgent?: string; console: boolean }) {
    // A one-time code or SampGuard sign-in already proves the person; a temporary password still has to be replaced.
    // Console accounts must have two-step verification: until it is on, the only stage is turning it on.
    const stage = user.mustChangePassword && o.method === "PASSWORD" ? "PASSWORD_CHANGE" : user.mfaEnabled && o.method !== "SSO" ? "MFA" : user.isPlatform && !user.mfaEnabled ? "MFA_SETUP" : "FULL";
    const remember = o.remember;
    const hours = remember ? (user.isPlatform ? CONSOLE_REMEMBER_DAYS : REMEMBER_ME_DAYS) * 24 : user.isPlatform ? CONSOLE_SESSION_HOURS : SESSION_TTL_HOURS;
    const token = newToken();
    await this.prisma.session.create({
      data: { userId: user.id, tokenHash: sha256(token), stage, ip: o.ip, userAgent: o.userAgent, remember, method: o.method, expiresAt: new Date(Date.now() + hours * 3600_000) },
    });
    await this.prisma.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null, lastLoginAt: stage === "FULL" ? new Date() : undefined } });
    await this.prisma.loginEvent.create({ data: { email: user.email, userId: user.id, console: o.console, success: true, reason: `${o.method}:${stage}`, ip: o.ip, userAgent: o.userAgent } });
    await this.audit.log({ id: user.id, email: user.email, tenantId: user.tenantId }, "auth.login", { ip: o.ip, details: { stage, console: o.console, method: o.method, remember } });
    return { token, stage, remember, maxAgeMs: hours * 3600_000 };
  }

  async login(emailIn: string, password: string, consoleLogin: boolean, ip?: string, userAgent?: string, remember = false) {
    const email = emailIn.trim().toLowerCase();
    const fail = async (reason: string, userId?: string) => {
      await this.prisma.loginEvent.create({ data: { email, userId, console: consoleLogin, success: false, reason, ip, userAgent } });
      return new UnauthorizedException("Email or password is incorrect");
    };
    if (consoleLogin && !(SUPER_CONSOLE_LOGINS as readonly string[]).includes(email)) throw await fail("not_console_login");

    const user = consoleLogin ? await this.prisma.user.findUnique({ where: { email }, include: { tenant: true } }) : await this.findByIdentifier(email, await this.usernameLoginEnabled());
    if (!user) {
      await argon2.hash(password); // keep timing similar for unknown accounts
      throw await fail("unknown_user");
    }
    if (consoleLogin !== user.isPlatform) throw await fail(consoleLogin ? "not_platform_user" : "platform_user_on_app_login", user.id);
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      await this.prisma.loginEvent.create({ data: { email, userId: user.id, console: consoleLogin, success: false, reason: "locked", ip, userAgent } });
      throw new UnauthorizedException(`Too many failed attempts. Try again after ${user.lockedUntil.toISOString().slice(11, 16)} UTC or ask an administrator to unlock you.`);
    }
    if (!(await argon2.verify(user.passwordHash, password))) {
      const failed = user.failedLogins + 1;
      const lock = failed >= MAX_FAILED_LOGINS;
      await this.prisma.user.update({ where: { id: user.id }, data: { failedLogins: lock ? 0 : failed, lockedUntil: lock ? new Date(Date.now() + LOCKOUT_MINUTES * 60_000) : undefined } });
      if (lock) await this.audit.log(null, "auth.account_locked", { tenantId: user.tenantId, entityType: "user", entityId: user.id, ip });
      throw await fail("bad_password", user.id);
    }
    if (user.status !== "ACTIVE") throw await fail("suspended", user.id);
    if (!user.isPlatform && (user.tenant?.status === "SUSPENDED" || user.tenant?.status === "INACTIVE")) throw await fail("tenant_suspended", user.id);
    if (user.mustChangePassword && user.tempPasswordExpiresAt && user.tempPasswordExpiresAt < new Date()) {
      await this.prisma.loginEvent.create({ data: { email, userId: user.id, console: consoleLogin, success: false, reason: "temp_expired", ip, userAgent } });
      throw new UnauthorizedException(user.isPlatform ? "This temporary password has expired. Issue a new one from the server with: pnpm owner:reset-password" : "This temporary password has expired. Ask your administrator for a new one.");
    }

    return this.issueSession(user, { method: "PASSWORD", remember, ip, userAgent, console: consoleLogin });
  }

  async verifyMfa(u: AuthUser, code: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    if (!user.mfaEnabled || !user.mfaSecretEnc) throw new BadRequestException("Two-step verification is not set up");
    if (!authenticator.check(code.replace(/\s/g, ""), decryptSecret(user.mfaSecretEnc))) {
      await this.audit.log(u, "auth.mfa_failed");
      throw new UnauthorizedException("That code is not correct. Check your authenticator app and try again.");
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
    const stage = user.mfaEnabled ? "MFA" : user.isPlatform ? "MFA_SETUP" : "FULL";
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: u.id }, data: { passwordHash: await hashPassword(next), mustChangePassword: false, tempPasswordExpiresAt: null, passwordChangedAt: new Date(), lastLoginAt: stage === "FULL" ? new Date() : undefined } }),
      this.prisma.session.updateMany({ where: { userId: u.id, id: { not: u.sessionId }, revokedAt: null }, data: { revokedAt: new Date() } }),
      this.prisma.session.update({ where: { id: u.sessionId }, data: { stage } }),
    ]);
    await this.audit.log(u, "auth.password_changed");
    return { stage };
  }

  async startMfa(u: AuthUser) {
    const secret = authenticator.generateSecret();
    await this.prisma.user.update({ where: { id: u.id }, data: { mfaPendingSecretEnc: encryptSecret(secret) } });
    return { secret, otpauthUrl: authenticator.keyuri(u.email, "SampBidX", secret) };
  }

  async confirmMfa(u: AuthUser, code: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    if (!user.mfaPendingSecretEnc) throw new BadRequestException("Start two-step setup first");
    const secret = decryptSecret(user.mfaPendingSecretEnc);
    if (!authenticator.check(code.replace(/\s/g, ""), secret)) throw new BadRequestException("That code is not correct. Make sure your phone's clock is set automatically.");
    await this.prisma.user.update({ where: { id: u.id }, data: { mfaEnabled: true, mfaSecretEnc: encryptSecret(secret), mfaPendingSecretEnc: null, lastLoginAt: u.stage === "MFA_SETUP" ? new Date() : undefined } });
    await this.audit.log(u, "auth.mfa_enabled");
    let stage = u.stage;
    if (u.stage === "MFA_SETUP") {
      await this.prisma.session.update({ where: { id: u.sessionId }, data: { stage: "FULL" } });
      stage = "FULL";
    }
    // The Console Admin's first two-step confirmation finishes first-run setup; the setup page stays closed from then on.
    if (user.isPlatform && user.platformRole === "OWNER") {
      const state = await this.prisma.systemState.findUnique({ where: { id: 1 } });
      if (!state?.setupCompleted) {
        await this.prisma.systemState.update({ where: { id: 1 }, data: { setupCompleted: true, setupAt: new Date() } });
        await this.audit.log(u, "platform.setup_completed", { tenantId: null });
      }
    }
    return { mfaEnabled: true, stage };
  }

  async disableMfa(u: AuthUser, password: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    if (user.isPlatform) throw new ForbiddenException("Two-step verification is required for the Console Admin and cannot be turned off");
    if (!(await argon2.verify(user.passwordHash, password))) throw new BadRequestException("Your password is not correct");
    await this.prisma.user.update({ where: { id: u.id }, data: { mfaEnabled: false, mfaSecretEnc: null, mfaPendingSecretEnc: null } });
    await this.audit.log(u, "auth.mfa_disabled");
    return { mfaEnabled: false };
  }

  async logout(u: AuthUser) {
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
