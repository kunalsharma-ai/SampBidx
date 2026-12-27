import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, UnauthorizedException } from "@nestjs/common";
import type { ExternalUser, ExternalWorkspace } from "@prisma/client";
import * as argon2 from "argon2";
import { authenticator } from "otplib";
import { EXT_FEATURE, extClosedText, extState, passwordProblems, type ExtSide } from "@sampbidx/core";
import { AuditService } from "../common/audit.service";
import { LOCKOUT_MINUTES, MAX_FAILED_LOGINS, TEMP_PASSWORD_TTL_HOURS } from "../common/constants";
import { decryptSecret, encryptSecret, newToken, sha256 } from "../common/crypto";
import { closedTenantIds } from "../common/organisation";
import { PrismaService } from "../common/prisma.service";
import { hashPassword } from "../common/users";
import { SystemMailer } from "../auth/mailer";
import { brandOf } from "../smtp/frame";
import { EXT_SESSION_HOURS, extActor, workspaceUrl, type ExtUser } from "./context";

type Person = ExternalUser & { workspace: ExternalWorkspace & { company: { name: string; logoUrl: string | null; archivedAt: Date | null } } };
const WRONG = "The username or password is not correct.";
const withWorkspace = { workspace: { include: { company: { select: { name: true, logoUrl: true, archivedAt: true } } } } } as const;
const INVITE_DAYS = 7, RESET_HOURS = 24;
const when = (d: Date) => `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}, ${d.toISOString().slice(11, 16)} UTC`;

/** Signing in to a client or vendor workspace. Nothing here reads or writes the accounts of the organisation. */
@Injectable()
export class ExternalAuth {
  private log = new Logger("ExternalAuth");
  constructor(private prisma: PrismaService, private audit: AuditService, private mailer: SystemMailer) {}

  /** The workspace behind an address, or null. Whether it is open is told only after the right password. */
  async bySlug(slug: string, side?: ExtSide) {
    if (!/^[a-z0-9-]{8,80}$/.test(slug)) return null;
    const w = await this.prisma.externalWorkspace.findUnique({ where: { slug }, include: { company: { select: { name: true, logoUrl: true, archivedAt: true } }, tenant: true } });
    if (!w || (side && w.side !== side) || w.company.archivedAt || (await closedTenantIds(this.prisma, EXT_FEATURE[w.side as ExtSide])).includes(w.tenantId)) return null;
    return w;
  }

  private find(workspaceId: string, name: string) {
    const id = name.trim().toLowerCase();
    return this.prisma.externalUser.findFirst({ where: { workspaceId, status: { not: "REMOVED" }, OR: [{ username: id }, { email: id }] }, include: withWorkspace }) as Promise<Person | null>;
  }

  async login(slug: string, name: string, password: string, ip: string, userAgent: string) {
    const w = await this.bySlug(slug), u = w && (await this.find(w.id, name));
    const note = async (success: boolean, reason: string) => { if (w) await this.prisma.externalLogin.create({ data: { tenantId: w.tenantId, workspaceId: w.id, userId: u?.id, username: name.trim().toLowerCase().slice(0, 200), success, reason, ip, userAgent } }); };
    // An unknown name takes as long as a wrong password.
    if (!w || !u) { await argon2.hash(password); await note(false, "unknown_user"); throw new UnauthorizedException(WRONG); }
    if (u.lockedUntil && u.lockedUntil > new Date()) { await note(false, "paused"); throw new UnauthorizedException(`Too many failed attempts. Try again in ${Math.max(1, Math.ceil((+u.lockedUntil - Date.now()) / 60_000))} min, or use Forgot password.`); }
    if (!(await argon2.verify(u.passwordHash, password))) {
      // Counted in the database, so attempts at the same moment cannot slip past the limit.
      const { failedLogins } = await this.prisma.externalUser.update({ where: { id: u.id }, data: { failedLogins: { increment: 1 } }, select: { failedLogins: true } });
      if (failedLogins >= MAX_FAILED_LOGINS) { await this.prisma.externalUser.update({ where: { id: u.id }, data: { failedLogins: 0, lockedUntil: new Date(Date.now() + LOCKOUT_MINUTES * 60_000) } }); await this.log_(u, "external.account_paused", ip); }
      await note(false, "bad_password"); throw new UnauthorizedException(WRONG);
    }
    if (u.status === "LOCKED") { await note(false, "locked"); throw new UnauthorizedException("This account is locked. Please contact your account manager."); }
    const closed = extClosedText(extState(u.workspace)); if (closed) { await note(false, "workspace_closed"); throw new UnauthorizedException(closed); }
    if (u.mustChangePassword && u.tempPasswordExpiresAt && u.tempPasswordExpiresAt < new Date()) { await note(false, "temp_expired"); throw new UnauthorizedException("This temporary password has expired. Use Forgot password, or ask your account manager for a new one."); }
    const r = await this.issue(u, ip, userAgent); await note(true, r.stage); return r;
  }

  private log_(u: Person, action: string, ip?: string, details: Record<string, unknown> = {}) {
    return this.audit.log(extActor({ ...u, ws: u.workspace }), action, { entityType: "external_workspace", entityId: u.workspaceId, ip, details: { person: u.id, username: u.username, workspace: u.workspace.code, ...details } });
  }

  private stageOf(u: Person, afterPassword = false) {
    if (u.mustChangePassword && !afterPassword) return "PASSWORD_CHANGE";
    if (u.workspace.mfa === "OFF") return "FULL";
    return u.mfaEnabled ? "MFA" : u.workspace.mfa === "REQUIRED" ? "MFA_SETUP" : "FULL";
  }

  private async issue(u: Person, ip: string, userAgent: string, method = "PASSWORD") {
    const token = newToken(), stage = this.stageOf(u);
    await this.prisma.externalSession.create({ data: { userId: u.id, tokenHash: sha256(token), stage, ip, userAgent, expiresAt: new Date(Date.now() + EXT_SESSION_HOURS * 3600_000) } });
    await this.prisma.externalUser.update({ where: { id: u.id }, data: { failedLogins: 0, lockedUntil: null } });
    if (stage === "FULL") await this.entered(u.id);
    await this.log_(u, "external.login", ip, { stage, method });
    return { token, stage };
  }

  /** The person is really in: the invitation counts as accepted and the account as activated. */
  private async entered(userId: string) {
    const now = new Date(), u = await this.prisma.externalUser.update({ where: { id: userId }, data: { lastLoginAt: now }, include: { workspace: true } });
    if (!u.activatedAt) await this.prisma.externalUser.update({ where: { id: userId }, data: { activatedAt: now } });
    await this.prisma.externalWorkspace.update({ where: { id: u.workspaceId }, data: { lastActiveAt: now, ...(u.workspace.activatedAt ? {} : { activatedAt: now }) } });
  }
  private person(x: Pick<ExtUser, "id">) { return this.prisma.externalUser.findUniqueOrThrow({ where: { id: x.id }, include: withWorkspace }) as Promise<Person>; }
  private async move(x: ExtUser, stage: string) { await this.prisma.externalSession.update({ where: { id: x.sessionId }, data: { stage } }); if (stage === "FULL") await this.entered(x.id); return { stage }; }

  private check(u: Person, next: string) {
    const problems = passwordProblems(next, undefined, [u.username, u.email.split("@")[0], ...u.name.split(/\s+/)]);
    if (problems.length) throw new BadRequestException({ message: "Please choose a stronger password", fields: problems.map((message) => ({ path: "newPassword", message })) });
  }

  async changePassword(x: ExtUser, current: string, next: string) {
    const u = await this.person(x);
    if (!(await argon2.verify(u.passwordHash, current))) throw new BadRequestException({ message: "Your current password is not correct", fields: [{ path: "currentPassword", message: "Not correct" }] });
    if (current === next) throw new BadRequestException({ message: "Choose a password different from the current one", fields: [{ path: "newPassword", message: "Same as current" }] });
    this.check(u, next); await this.store(u.id, next, x.sessionId); await this.log_(u, "external.password_changed", x.ip);
    return x.stage === "PASSWORD_CHANGE" ? this.move(x, this.stageOf(u, true)) : { stage: x.stage };
  }
  /** A new password chosen by the person: every other sign-in ends and links that are still open stop working. */
  private async store(userId: string, next: string, keep?: string) {
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.externalUser.update({ where: { id: userId }, data: { passwordHash: await hashPassword(next), mustChangePassword: false, tempPasswordExpiresAt: null, passwordChangedAt: now, failedLogins: 0, lockedUntil: null } }),
      this.prisma.externalSession.updateMany({ where: { userId, revokedAt: null, ...(keep ? { id: { not: keep } } : {}) }, data: { revokedAt: now } }),
      this.prisma.externalToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: now } }),
    ]);
  }

  // ------------------------------------------------------------------ second step
  async verifyMfa(x: ExtUser, code: string) {
    const u = await this.person(x); if (!u.mfaSecretEnc || x.stage !== "MFA") throw new BadRequestException("Two-step verification is not waiting");
    if (!authenticator.check(code.replace(/\s/g, ""), decryptSecret(u.mfaSecretEnc))) {
      const { failedLogins } = await this.prisma.externalUser.update({ where: { id: u.id }, data: { failedLogins: { increment: 1 } }, select: { failedLogins: true } });
      await this.log_(u, "external.mfa_failed", x.ip);
      if (failedLogins >= MAX_FAILED_LOGINS) { await this.prisma.externalUser.update({ where: { id: u.id }, data: { failedLogins: 0, lockedUntil: new Date(Date.now() + LOCKOUT_MINUTES * 60_000) } }); await this.prisma.externalSession.update({ where: { id: x.sessionId }, data: { revokedAt: new Date() } }); throw new UnauthorizedException("Too many wrong codes. Please sign in again later."); }
      throw new BadRequestException({ message: "That code is not correct. Use the newest code in your authenticator app.", fields: [{ path: "code", message: "Not correct" }] });
    }
    await this.prisma.externalUser.update({ where: { id: u.id }, data: { failedLogins: 0 } }); return this.move(x, "FULL");
  }
  async startMfa(x: ExtUser) {
    const u = await this.person(x); if (u.workspace.mfa === "OFF") throw new ForbiddenException("Two-step verification is not offered in this workspace");
    if (u.mfaEnabled) throw new BadRequestException("Two-step verification is already on");
    const secret = u.mfaPendingEnc ? decryptSecret(u.mfaPendingEnc) : authenticator.generateSecret();
    if (!u.mfaPendingEnc) await this.prisma.externalUser.update({ where: { id: u.id }, data: { mfaPendingEnc: encryptSecret(secret) } });
    return { secret, otpauthUrl: authenticator.keyuri(u.username, `SampBidx ${u.workspace.name}`, secret) };
  }
  async confirmMfa(x: ExtUser, code: string) {
    const u = await this.person(x); if (!u.mfaPendingEnc) throw new BadRequestException("Start the setup first");
    if (!authenticator.check(code.replace(/\s/g, ""), decryptSecret(u.mfaPendingEnc))) throw new BadRequestException({ message: "That code is not correct. Use the newest code in your authenticator app.", fields: [{ path: "code", message: "Not correct" }] });
    await this.prisma.externalUser.update({ where: { id: u.id }, data: { mfaEnabled: true, mfaSecretEnc: u.mfaPendingEnc, mfaPendingEnc: null } }); await this.log_(u, "external.mfa_enabled", x.ip);
    return x.stage === "MFA_SETUP" ? this.move(x, "FULL") : { stage: x.stage };
  }
  async disableMfa(x: ExtUser, password: string) {
    const u = await this.person(x); if (u.workspace.mfa === "REQUIRED") throw new ForbiddenException("Two-step verification is required in this workspace");
    if (!(await argon2.verify(u.passwordHash, password))) throw new BadRequestException({ message: "Your password is not correct", fields: [{ path: "password", message: "Not correct" }] });
    await this.prisma.externalUser.update({ where: { id: u.id }, data: { mfaEnabled: false, mfaSecretEnc: null, mfaPendingEnc: null } }); await this.log_(u, "external.mfa_disabled", x.ip); return { ok: true };
  }

  async logout(x: ExtUser) { await this.prisma.externalSession.update({ where: { id: x.sessionId }, data: { revokedAt: new Date() } }); await this.audit.log(extActor(x), "external.logout", { entityType: "external_workspace", entityId: x.workspaceId, ip: x.ip, details: { person: x.id, username: x.username } }); return { ok: true }; }

  // ------------------------------------------------------------------ links to choose a password
  /** Earlier links of the person stop working. The token stands behind # in the address, so it reaches no server log. */
  async link(userId: string, kind: "INVITE" | "RESET") {
    const u = await this.person({ id: userId }), token = newToken(), expiresAt = new Date(Date.now() + (kind === "INVITE" ? INVITE_DAYS * 24 : RESET_HOURS) * 3600_000);
    await this.prisma.externalToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: new Date() } });
    await this.prisma.externalToken.create({ data: { userId, kind, tokenHash: sha256(token), expiresAt } });
    return { person: u, url: workspaceUrl(u.workspace, `/password#${token}`), expiresAt };
  }
  async mail(userId: string, kind: "INVITE" | "RESET") {
    const l = await this.link(userId, kind), u = l.person, w = u.workspace, t = await this.prisma.tenant.findUnique({ where: { id: u.tenantId } });
    const r = await this.mailer.sendTemplate(kind === "INVITE" ? "EXT_INVITE" : "EXT_RESET", u.email, { user_name: u.name, company_name: brandOf(t).brand, workspace_name: w.name, username: u.username, activation_url: l.url, login_url: workspaceUrl(w), expires_on: when(l.expiresAt) }, { tenantId: u.tenantId, queue: kind === "RESET" }).catch((e) => { this.log.warn(String(e)); return { ok: false, error: "The e-mail could not be sent" }; });
    return { ...r, expiresAt: l.expiresAt };
  }
  /** Always the same answer, whether the account exists or not. */
  async forgot(slug: string, name: string, ip: string) {
    const w = await this.bySlug(slug), u = w && (await this.find(w.id, name));
    if (u && u.status === "ACTIVE" && !extClosedText(extState(u.workspace))) { await this.log_(u, "external.password_asked", ip); void this.mail(u.id, "RESET").catch((e) => this.log.warn(String(e))); }
    return { ok: true, message: "If this account exists, we sent an e-mail with a link to choose a new password." };
  }
  private async token(slug: string, token: string) {
    const t = await this.prisma.externalToken.findUnique({ where: { tokenHash: sha256(token) }, include: { user: { include: withWorkspace } } });
    if (!t || t.usedAt || t.expiresAt < new Date() || t.user.workspace.slug !== slug || t.user.status !== "ACTIVE" || extClosedText(extState(t.user.workspace)) || !(await this.bySlug(slug))) throw new NotFoundException("This link is no longer valid. Ask for a new one with Forgot password.");
    return t;
  }
  async openLink(slug: string, token: string) {
    const t = await this.token(slug, token);
    if (t.kind === "INVITE" && !t.user.inviteOpenedAt) await this.prisma.externalUser.update({ where: { id: t.userId }, data: { inviteOpenedAt: new Date() } });
    return { name: t.user.name, username: t.user.username, kind: t.kind };
  }
  async useLink(slug: string, token: string, password: string, ip: string, userAgent: string) {
    const t = await this.token(slug, token), u = t.user as Person; this.check(u, password);
    // The first use wins, also when the button is pressed twice.
    if (!(await this.prisma.externalToken.updateMany({ where: { id: t.id, usedAt: null }, data: { usedAt: new Date() } })).count) throw new NotFoundException("This link was already used");
    await this.store(u.id, password); await this.log_(u, t.kind === "INVITE" ? "external.invitation_accepted" : "external.password_reset", ip);
    const r = await this.issue(await this.person(u), ip, userAgent, "LINK"); await this.prisma.externalLogin.create({ data: { tenantId: u.tenantId, workspaceId: u.workspaceId, userId: u.id, username: u.username, success: true, reason: `LINK:${r.stage}`, ip, userAgent } });
    return r;
  }

  /** A password given by somebody who looks after the account. It is stored as a hash only and has to be replaced at the first sign-in. */
  async setTemporary(userId: string, password: string, mustChange = true) {
    const u = await this.person({ id: userId }); this.check(u, password);
    await this.store(userId, password);
    await this.prisma.externalUser.update({ where: { id: userId }, data: { mustChangePassword: mustChange, tempPasswordExpiresAt: mustChange ? new Date(Date.now() + TEMP_PASSWORD_TTL_HOURS * 3600_000) : null } });
  }
}
