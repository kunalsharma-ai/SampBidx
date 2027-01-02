import { BadRequestException, HttpException, HttpStatus, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, UnauthorizedException } from "@nestjs/common";
import type { ActivationLink, EmailLog, Tenant, User } from "@prisma/client";
import { passwordProblems } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { newToken, sha256 } from "../common/crypto";
import { hashPassword, unusablePassword } from "../common/users";
import { backgroundJobs } from "../common/jobs";
import { isClosed } from "../common/organisation";
import { SmtpService } from "../smtp/smtp.service";
import { ssoStartUrl } from "../sampguard/sampguard.service";
import { SystemMailer } from "./mailer";

export const ROLE_NAME = { SUPER_ADMIN: "Super Admin", ADMIN: "Admin", MEMBER: "Member" } as const;
const RESEND_AFTER_SECONDS = 60;
const RESET_HOURS = 24;
const webOrigin = () => process.env.WEB_ORIGIN ?? "http://localhost:3000";
const when = (d: Date) => `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}, ${d.toISOString().slice(11, 16)} UTC`;

type Actor = { id: string; email: string; name?: string; tenantId: string | null } | null;
type Account = User & { tenant: Tenant | null };

/** What the mail server said about an e-mail. "accepted" is not "delivered": only the provider can confirm delivery. */
export type Delivery = "pending" | "accepted" | "delivered" | "failed" | "bounced";
export interface InvitationState {
  state: "waiting" | "expired" | "withdrawn" | "none"; sentAt: Date | null; expiresAt: Date | null; resends: number;
  delivery: Delivery | null; error: string | null; attempts: number; nextAttemptAt: Date | null;
}

const delivery = (m: Pick<EmailLog, "status"> | null | undefined): Delivery | null => !m ? null : m.status === "SENT" ? "accepted" : m.status === "DELIVERED" ? "delivered" : m.status === "BOUNCED" ? "bounced" : m.status === "FAILED" || m.status === "CANCELLED" ? "failed" : "pending";

/**
 * How every new account comes to life, whoever created it: the person gets a personal link by e-mail, opens it, chooses
 * a password, and only then can sign in. Links are random, single-use and time-limited; only their hash is stored, and
 * neither a password nor a link is ever shown to the administrator, so using one proves that the mailbox is theirs.
 */
@Injectable()
export class ActivationService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("Invitations");
  private timer: NodeJS.Timeout | null = null;
  constructor(private prisma: PrismaService, private audit: AuditService, private mailer: SystemMailer, private smtp: SmtpService) {}

  onModuleInit() {
    if (!backgroundJobs()) return;
    this.timer = setInterval(() => { void this.tellExpired().catch((e) => this.log.warn(String(e))); }, 10 * 60_000);
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  private async settings() {
    const s = ((await this.prisma.systemState.findUnique({ where: { id: 1 } }))?.settings ?? {}) as { auth?: { invitationDays?: number }; supportEmail?: string };
    return { days: Math.min(30, Math.max(1, Number(s.auth?.invitationDays) || 7)), supportEmail: s.supportEmail || null };
  }

  private async account(userId: string): Promise<Account> {
    const u = await this.prisma.user.findUnique({ where: { id: userId }, include: { tenant: true } });
    if (!u || u.isPlatform) throw new NotFoundException("User not found");
    return u;
  }

  /** The e-mail for this organisation's owner comes from the platform; everyone else's from the organisation. */
  private fromPlatform = (u: Account) => !!u.tenant && u.tenant.primaryAdminId === u.id;

  /** Whom to ask: the person who invited, or the organisation's owner; for the owner, platform support. */
  private async support(u: Account, inviterId?: string | null): Promise<{ inviter: string; contact: string }> {
    const st = await this.settings();
    const platform = st.supportEmail ? `SampBidX support (${st.supportEmail})` : "the SampBidX team that set up your organisation";
    if (this.fromPlatform(u)) return { inviter: "SampBidX", contact: platform };
    const p = (inviterId ? await this.prisma.user.findFirst({ where: { id: inviterId, tenantId: u.tenantId } }) : null)
      ?? (u.tenant?.primaryAdminId ? await this.prisma.user.findUnique({ where: { id: u.tenant.primaryAdminId } }) : null);
    return p ? { inviter: p.name, contact: `${p.name} (${p.email})` } : { inviter: "Your administrator", contact: platform };
  }

  private facts(u: Account) {
    return { user_name: u.name, user_email: u.email, role_name: ROLE_NAME[u.role ?? "MEMBER"], login_url: `${webOrigin()}/login` };
  }

  /** Creates the only valid link of an account. The secret itself is returned once, to be put into the e-mail. */
  async issue(userId: string, purpose: "INVITE" | "RESET", by: string | null, o: { resend?: boolean } = {}): Promise<{ link: ActivationLink; token: string }> {
    const hours = purpose === "RESET" ? RESET_HOURS : (await this.settings()).days * 24;
    const token = newToken();
    const link = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ tenantId: string | null }[]>`SELECT "tenantId" FROM "User" WHERE id = ${userId} FOR UPDATE`;
      const last = await tx.activationLink.findFirst({ where: { userId, purpose }, orderBy: { createdAt: "desc" } });
      // Two clicks on "Send again" must not send two e-mails. After a failed one there is nothing to wait for.
      if (o.resend && last && !last.revokedAt) {
        const wait = RESEND_AFTER_SECONDS - Math.floor((Date.now() - last.createdAt.getTime()) / 1000);
        const mail = last.emailLogId ? await tx.emailLog.findUnique({ where: { id: last.emailLogId }, select: { status: true } }) : null;
        if (wait > 0 && delivery(mail) !== "failed") throw new HttpException({ message: `An e-mail was sent a moment ago. You can send another in ${wait} seconds.`, code: "too_soon", retryInSeconds: wait }, HttpStatus.TOO_MANY_REQUESTS);
      }
      await tx.activationLink.updateMany({ where: { userId, usedAt: null, revokedAt: null }, data: { revokedAt: new Date(), revokedById: by } });
      return tx.activationLink.create({ data: { userId, tenantId: rows[0]?.tenantId ?? null, purpose, tokenHash: sha256(token), createdById: by, expiresAt: new Date(Date.now() + hours * 3600_000), resends: o.resend && last ? last.resends + 1 : 0 } });
    });
    return { link, token };
  }

  /** Somebody whose Sampledge account is connected already signs in with it and chooses no password. Forgot password still gives them one. */
  private async withSampledge(u: Account) {
    return !u.activatedAt && (await this.prisma.userIdentity.count({ where: { userId: u.id, issuer: { not: null } } })) > 0;
  }

  private async mail(key: string, u: Account, link: ActivationLink, token: string) {
    // An older message that still waits in the queue carries a link that no longer works.
    await this.prisma.emailLog.updateMany({ where: { userId: u.id, kind: "ACCOUNT", status: { in: ["QUEUED", "RETRYING"] }, OR: [{ templateKey: { startsWith: "INVITE_" } }, { templateKey: { in: ["INVITATION_RESENT", "ACCOUNT_ACTIVATION", "PASSWORD_SETUP", "WELCOME_FREE"] } }] }, data: { status: "CANCELLED", bodyEnc: null, error: "Replaced by a newer link", nextAttemptAt: null } });
    const s = await this.support(u, link.createdById), ready = await this.withSampledge(u);
    const r = await this.mailer.sendTemplate(ready ? "INVITE_SAMPLEDGE" : key, u.email, {
      ...this.facts(u), inviter_name: s.inviter, support_contact: s.contact, expires_on: when(link.expiresAt), activation_url: ready ? `${ssoStartUrl()}?login_hint=${encodeURIComponent(u.email)}` : `${webOrigin()}/activate?token=${encodeURIComponent(token)}`,
    }, { tenantId: u.tenantId, userId: u.id, platform: this.fromPlatform(u) }).catch((e) => { this.log.error(`Invitation e-mail for ${u.id}: ${String(e)}`); return { ok: false, error: "The e-mail could not be prepared", logId: undefined, queued: false }; });
    if (r.logId) await this.prisma.activationLink.update({ where: { id: link.id }, data: { emailLogId: r.logId } });
    return r;
  }

  /** Sends the first invitation of a new account. Creating the account succeeded either way; the answer says what became of the e-mail. */
  async invite(userId: string, actor: Actor): Promise<InvitationState> {
    const u = await this.account(userId);
    if (u.activatedAt) throw new BadRequestException("This account is already active");
    const { link, token } = await this.issue(userId, "INVITE", actor?.id ?? null);
    const key = this.fromPlatform(u) ? "INVITE_PRIMARY_ADMIN" : u.role === "SUPER_ADMIN" ? "INVITE_SUPER_ADMIN" : u.role === "ADMIN" ? "INVITE_ADMIN" : "INVITE_MEMBER";
    const r = await this.mail(key, u, link, token);
    await this.audit.log(actor, r.ok ? "user.invited" : "user.invitation_failed", { tenantId: u.tenantId, entityType: "user", entityId: u.id, details: { email: u.email, role: u.role, expiresAt: link.expiresAt, error: r.error } });
    return this.stateOf(u.id);
  }

  async resend(userId: string, actor: Actor): Promise<InvitationState> {
    const u = await this.account(userId);
    if (u.activatedAt) throw new BadRequestException("This person has already activated their account");
    if (u.status !== "ACTIVE") throw new BadRequestException("This account is not active. Activate it first; the invitation then goes out by itself.");
    if (isClosed(u.tenant?.status)) throw new BadRequestException("This organisation is not active");
    const { link, token } = await this.issue(userId, "INVITE", actor?.id ?? null, { resend: true });
    const r = await this.mail("INVITATION_RESENT", u, link, token);
    await this.audit.log(actor, r.ok ? "user.invitation_resent" : "user.invitation_failed", { tenantId: u.tenantId, entityType: "user", entityId: u.id, details: { email: u.email, resends: link.resends, expiresAt: link.expiresAt, error: r.error } });
    return this.stateOf(u.id);
  }

  /** Stops every open link of an account. */
  async withdraw(userId: string, actor: Actor) {
    const u = await this.account(userId);
    const r = await this.prisma.activationLink.updateMany({ where: { userId, usedAt: null, revokedAt: null }, data: { revokedAt: new Date(), revokedById: actor?.id ?? null } });
    await this.prisma.emailLog.updateMany({ where: { userId, kind: "ACCOUNT", status: { in: ["QUEUED", "RETRYING"] } }, data: { status: "CANCELLED", bodyEnc: null, nextAttemptAt: null, error: "The invitation was withdrawn" } });
    if (r.count && !u.activatedAt) await this.audit.log(actor, "user.invitation_revoked", { tenantId: u.tenantId, entityType: "user", entityId: userId, details: { email: u.email } });
  }

  /** An administrator resets a password: the old one stops working at once and the person chooses a new one by e-mail. */
  async resetPassword(userId: string, actor: Actor): Promise<InvitationState> {
    const u = await this.account(userId);
    if (!u.activatedAt) return this.resend(userId, actor);
    if (u.status !== "ACTIVE") throw new BadRequestException("This account is not active. Activate it first.");
    // The old password is only taken away when the new link has a way to reach the person.
    if (!(await this.mailer.canDeliver(this.fromPlatform(u) ? null : u.tenantId))) throw new BadRequestException("No mail connection is set up, so the link for a new password cannot be sent. The old password still works.");
    const { link, token } = await this.issue(userId, "RESET", actor?.id ?? null, { resend: true });
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { passwordHash: await unusablePassword(), mustChangePassword: false, tempPasswordExpiresAt: null, failedLogins: 0, lockedUntil: null } }),
      this.prisma.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } }),
      this.prisma.authCode.updateMany({ where: { userId, consumedAt: null }, data: { consumedAt: new Date() } }),
    ]);
    await this.mail("PASSWORD_SETUP", u, link, token);
    return this.stateOf(userId, "RESET");
  }

  /** Forgot password for an account that was never activated. Says nothing to the caller, and respects a withdrawn invitation. */
  async askedForPassword(email: string) {
    const u = await this.prisma.user.findUnique({ where: { email }, include: { tenant: true } });
    if (!u || u.isPlatform || u.activatedAt || u.status !== "ACTIVE" || isClosed(u.tenant?.status)) return;
    const last = await this.prisma.activationLink.findFirst({ where: { userId: u.id, purpose: "INVITE" }, orderBy: { createdAt: "desc" } });
    if (!last || last.revokedAt) return;
    try {
      const { link, token } = await this.issue(u.id, "INVITE", last.createdById, { resend: true });
      await this.mail("ACCOUNT_ACTIVATION", u, link, token);
      await this.audit.log({ id: u.id, email: u.email, tenantId: u.tenantId }, "user.activation_requested", { entityType: "user", entityId: u.id });
    } catch (e) { if (!(e instanceof HttpException)) throw e; /* asked again within a minute */ }
  }

  /**
   * Sends a failed account e-mail again. Codes and links are deleted when a message is given up, so invitations and
   * password links go out with a new one; a sign-in or reset code is only useful to someone who asks for it again.
   */
  async retry(m: EmailLog, actor: Actor): Promise<{ ok: boolean; error?: string; queued?: boolean }> {
    if (m.kind !== "ACCOUNT" || !["FAILED", "RETRYING", "QUEUED"].includes(m.status)) throw new BadRequestException("Only failed or waiting account e-mails can be sent again here");
    const key = m.templateKey ?? "";
    if (m.userId && (key.startsWith("INVITE_") || ["INVITATION_RESENT", "ACCOUNT_ACTIVATION", "PASSWORD_SETUP"].includes(key))) {
      const newest = await this.prisma.activationLink.findFirst({ where: { userId: m.userId }, orderBy: { createdAt: "desc" } });
      if (newest?.emailLogId && newest.emailLogId !== m.id) throw new BadRequestException("A newer e-mail has been sent to this person since");
      if (m.status === "FAILED") {
        const s = key === "PASSWORD_SETUP" ? await this.resetPassword(m.userId, actor) : await this.resend(m.userId, actor);
        return { ok: s.delivery !== "failed", error: s.error ?? undefined, queued: s.delivery === "pending" };
      }
    }
    if (key === "WELCOME_FREE" && m.status === "FAILED") throw new BadRequestException("Send the welcome e-mail again under New organisations. It gets a new link there.");
    if (!m.bodyEnc) throw new BadRequestException("This e-mail held a code that has expired since. The person can ask for a new one on the sign-in page.");
    await this.prisma.emailLog.updateMany({ where: { id: m.id, status: m.status }, data: { status: "QUEUED", nextAttemptAt: new Date(), ...(m.status === "FAILED" ? { attempts: 0 } : {}) } });
    const r = await this.smtp.deliver(m.id);
    await this.audit.log(actor, "email.account_retry", { tenantId: m.tenantId, entityType: "EmailLog", entityId: m.id, details: { ok: r.ok } });
    return r.ok ? { ok: true } : { ok: false, error: r.error, queued: r.queued };
  }

  // ------------------------------------------------------------------ using a link

  private async open(token: string) {
    const link = await this.prisma.activationLink.findUnique({ where: { tokenHash: sha256(token) } });
    if (!link) return { why: "unknown" as const };
    if (link.usedAt) return { why: "used" as const };
    if (link.revokedAt) return { why: "replaced" as const };
    if (link.expiresAt < new Date()) return { why: "expired" as const };
    const u = await this.prisma.user.findUnique({ where: { id: link.userId }, include: { tenant: true } });
    if (!u || u.status !== "ACTIVE" || isClosed(u.tenant?.status)) return { why: "closed" as const };
    return { link, u };
  }

  /** What the activation page shows before the person chooses a password. Does not use the link up. */
  async look(token: string) {
    const r = await this.open(token);
    if (!r.link) return { valid: false as const, reason: r.why };
    const org = (r.u.tenant?.branding as { displayName?: string } | null)?.displayName || r.u.tenant?.name || "SampBidX";
    return { valid: true as const, purpose: r.link.purpose, name: r.u.name, email: r.u.email, organisation: org, role: ROLE_NAME[r.u.role ?? "MEMBER"], expiresAt: r.link.expiresAt };
  }

  /** Sets the first (or new) password. Opening the link proved that the mailbox belongs to this person. */
  async complete(token: string, password: string, ip?: string) {
    const r = await this.open(token);
    if (!r.link) throw new UnauthorizedException({ message: r.why === "expired" ? "This link has expired. Ask your administrator to send a new one." : r.why === "used" ? "This link was already used. Sign in with the password you chose." : "This link is no longer valid. Use the newest e-mail or ask your administrator for a new one.", code: r.why });
    const { link, u } = r;
    const problems = passwordProblems(password, undefined, [u.email.split("@")[0], ...u.name.split(/\s+/)]);
    if (problems.length) throw new BadRequestException({ message: "Please choose a stronger password", fields: problems.map((m) => ({ path: "password", message: m })) });
    const passwordHash = await hashPassword(password);
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      // Only one of two simultaneous requests can use the link.
      const used = await tx.activationLink.updateMany({ where: { id: link.id, usedAt: null, revokedAt: null, expiresAt: { gt: now } }, data: { usedAt: now } });
      if (!used.count) throw new UnauthorizedException({ message: "This link was already used. Sign in with the password you chose.", code: "used" });
      await tx.user.update({ where: { id: u.id }, data: { passwordHash, mustChangePassword: false, tempPasswordExpiresAt: null, passwordChangedAt: now, activatedAt: u.activatedAt ?? now, emailVerifiedAt: u.emailVerifiedAt ?? now, failedLogins: 0, lockedUntil: null } });
      await tx.session.updateMany({ where: { userId: u.id, revokedAt: null }, data: { revokedAt: now } });
    });
    const me = { id: u.id, email: u.email, tenantId: u.tenantId };
    const first = !u.activatedAt;
    await this.audit.log(me, first ? "user.account_activated" : "auth.password_set_by_link", { ip, entityType: "user", entityId: u.id });
    const s = await this.support(u, link.createdById);
    await this.mailer.sendTemplate(first ? "ACCOUNT_READY" : "PASSWORD_CHANGED", u.email, { ...this.facts(u), support_contact: s.contact, sign_in_time: now.toUTCString() }, { tenantId: u.tenantId, userId: u.id, queue: true, platform: this.fromPlatform(u) }).catch((e) => this.log.warn(String(e)));
    return { email: u.email, activated: first };
  }

  // ------------------------------------------------------------------ telling people

  /** What a person hears when their account is switched on or off. Someone who never activated it gets a new invitation, or theirs stops working. */
  async follow(actor: Actor, target: { id: string; activatedAt: Date | null }, active: boolean) {
    if (target.activatedAt) return this.tellStatus(target.id, active, "account");
    if (active) await this.invite(target.id, actor); else await this.withdraw(target.id, actor);
  }

  /** Tells someone that their account, or their whole organisation, was suspended or is active again. */
  async tellStatus(userId: string, active: boolean, what: "account" | "organisation") {
    const u = await this.account(userId);
    if (!u.activatedAt) return;
    const org = (u.tenant?.branding as { displayName?: string } | null)?.displayName || u.tenant?.name;
    const message = what === "organisation"
      ? active ? `The organisation ${org} is active on SampBidX again, and so is your account.` : `The organisation ${org} is not active on SampBidX at the moment.`
      : active ? `Your ${ROLE_NAME[u.role ?? "MEMBER"]} account at ${org} is active again.` : `Your ${ROLE_NAME[u.role ?? "MEMBER"]} account at ${org} has been suspended by an administrator.`;
    const s = await this.support(u);
    await this.mailer.sendTemplate(active ? "ACCOUNT_REACTIVATED" : "ACCOUNT_SUSPENDED", u.email, { ...this.facts(u), message, support_contact: s.contact }, { tenantId: u.tenantId, userId: u.id, queue: true, platform: what === "organisation" || this.fromPlatform(u) }).catch((e) => this.log.warn(String(e)));
  }

  /** One e-mail to everyone whose invitation ran out unused. */
  async tellExpired() {
    const due = await this.prisma.activationLink.findMany({ where: { purpose: "INVITE", usedAt: null, revokedAt: null, expiryNotifiedAt: null, expiresAt: { lt: new Date() } }, take: 100 });
    let told = 0;
    for (const link of due) {
      const mine = await this.prisma.activationLink.updateMany({ where: { id: link.id, expiryNotifiedAt: null }, data: { expiryNotifiedAt: new Date() } });
      const u = mine.count ? await this.prisma.user.findUnique({ where: { id: link.userId }, include: { tenant: true } }) : null;
      if (!u || u.activatedAt || u.status !== "ACTIVE" || isClosed(u.tenant?.status) || (await this.withSampledge(u))) continue;
      const s = await this.support(u, link.createdById);
      await this.mailer.sendTemplate("INVITATION_EXPIRED", u.email, { ...this.facts(u), support_contact: s.contact, expires_on: when(link.expiresAt) }, { tenantId: u.tenantId, userId: u.id, queue: true, platform: this.fromPlatform(u) }).catch((e) => this.log.warn(String(e)));
      await this.audit.log(null, "user.invitation_expired", { tenantId: u.tenantId, entityType: "user", entityId: u.id });
      told++;
    }
    return told;
  }

  // ------------------------------------------------------------------ state

  async states(userIds: string[], purpose: "INVITE" | "RESET" = "INVITE"): Promise<Map<string, InvitationState>> {
    const out = new Map<string, InvitationState>();
    if (!userIds.length) return out;
    const links = await this.prisma.activationLink.findMany({ where: { userId: { in: userIds }, purpose }, orderBy: { createdAt: "desc" }, distinct: ["userId"] });
    const mails = new Map((await this.prisma.emailLog.findMany({ where: { id: { in: links.map((l) => l.emailLogId).filter(Boolean) as string[] } }, select: { id: true, status: true, error: true, attempts: true, nextAttemptAt: true } })).map((m) => [m.id, m]));
    const now = new Date();
    for (const l of links) {
      const m = l.emailLogId ? mails.get(l.emailLogId) : null;
      out.set(l.userId, { state: l.usedAt ? "none" : l.revokedAt ? "withdrawn" : l.expiresAt < now ? "expired" : "waiting", sentAt: l.createdAt, expiresAt: l.expiresAt, resends: l.resends, delivery: delivery(m), error: m?.error ?? null, attempts: m?.attempts ?? 0, nextAttemptAt: m?.nextAttemptAt ?? null });
    }
    return out;
  }

  async stateOf(userId: string, purpose: "INVITE" | "RESET" = "INVITE"): Promise<InvitationState> {
    return (await this.states([userId], purpose)).get(userId) ?? { state: "none", sentAt: null, expiresAt: null, resends: 0, delivery: null, error: null, attempts: 0, nextAttemptAt: null };
  }
}
