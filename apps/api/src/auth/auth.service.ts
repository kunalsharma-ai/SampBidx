import { BadRequestException, ForbiddenException, Injectable, Logger, UnauthorizedException } from "@nestjs/common";
import * as argon2 from "argon2";
import { authenticator } from "otplib";
import { passwordProblems } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { decryptSecret, encryptSecret, newToken, sha256, temporaryPassword } from "../common/crypto";
import { LOCKOUT_MINUTES, MAX_FAILED_LOGINS, OWNER_LOGIN, SESSION_TTL_HOURS, SUPER_CONSOLE_LOGINS, TEMP_PASSWORD_TTL_HOURS } from "../common/constants";
import type { AuthUser } from "../common/context";

authenticator.options = { window: 1 };

export { hashPassword } from "../common/users";
import { hashPassword } from "../common/users";

@Injectable()
export class AuthService {
  private log = new Logger("Auth");
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  /** Creates the Super Console owner with a temporary password the first time the API starts. */
  async bootstrapOwner(): Promise<string | null> {
    await this.prisma.systemState.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} });
    const existing = await this.prisma.user.findUnique({ where: { email: OWNER_LOGIN } });
    if (existing) return null;
    const pw = temporaryPassword();
    await this.prisma.user.create({
      data: {
        email: OWNER_LOGIN, name: "Platform Owner", isPlatform: true, platformRole: "OWNER",
        passwordHash: await hashPassword(pw), mustChangePassword: true,
        tempPasswordExpiresAt: new Date(Date.now() + TEMP_PASSWORD_TTL_HOURS * 3600_000),
      },
    });
    await this.audit.log(null, "platform.owner_bootstrapped", { tenantId: null, details: { login: OWNER_LOGIN } });
    return pw;
  }

  /** Issues a new temporary password for the owner. Only reachable from the server command line. */
  async resetOwnerPassword(): Promise<string> {
    const pw = temporaryPassword();
    const owner = await this.prisma.user.findUnique({ where: { email: OWNER_LOGIN } });
    if (!owner) return (await this.bootstrapOwner()) as string;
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

  async login(emailIn: string, password: string, consoleLogin: boolean, ip?: string, userAgent?: string) {
    const email = emailIn.trim().toLowerCase();
    const fail = async (reason: string, userId?: string) => {
      await this.prisma.loginEvent.create({ data: { email, userId, console: consoleLogin, success: false, reason, ip, userAgent } });
      return new UnauthorizedException("Email or password is incorrect");
    };
    if (consoleLogin && !(SUPER_CONSOLE_LOGINS as readonly string[]).includes(email)) throw await fail("not_console_login");

    const user = await this.prisma.user.findUnique({ where: { email }, include: { tenant: true } });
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

    const stage = user.mustChangePassword ? "PASSWORD_CHANGE" : user.mfaEnabled ? "MFA" : "FULL";
    const token = newToken();
    await this.prisma.session.create({
      data: { userId: user.id, tokenHash: sha256(token), stage, ip, userAgent, expiresAt: new Date(Date.now() + SESSION_TTL_HOURS * 3600_000) },
    });
    await this.prisma.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null, lastLoginAt: stage === "FULL" ? new Date() : undefined } });
    await this.prisma.loginEvent.create({ data: { email, userId: user.id, console: consoleLogin, success: true, reason: stage, ip, userAgent } });
    await this.audit.log({ id: user.id, email: user.email, tenantId: user.tenantId }, "auth.login", { ip, details: { stage, console: consoleLogin } });
    return { token, stage };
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
    const stage = user.mfaEnabled ? "MFA" : "FULL";
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: u.id }, data: { passwordHash: await hashPassword(next), mustChangePassword: false, tempPasswordExpiresAt: null, passwordChangedAt: new Date(), lastLoginAt: stage === "FULL" ? new Date() : undefined } }),
      this.prisma.session.updateMany({ where: { userId: u.id, id: { not: u.sessionId }, revokedAt: null }, data: { revokedAt: new Date() } }),
      this.prisma.session.update({ where: { id: u.sessionId }, data: { stage } }),
    ]);
    if (user.isPlatform && user.platformRole === "OWNER") {
      const state = await this.prisma.systemState.findUnique({ where: { id: 1 } });
      if (!state?.setupCompleted) {
        await this.prisma.systemState.update({ where: { id: 1 }, data: { setupCompleted: true, setupAt: new Date() } });
        await this.audit.log(u, "platform.setup_completed", { tenantId: null });
      }
    }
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
    await this.prisma.user.update({ where: { id: u.id }, data: { mfaEnabled: true, mfaSecretEnc: encryptSecret(secret), mfaPendingSecretEnc: null } });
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
