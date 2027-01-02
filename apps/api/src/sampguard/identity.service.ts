import { BadRequestException, ConflictException, HttpException, Injectable, UnauthorizedException } from "@nestjs/common";
import { Prisma, type Tenant, type User } from "@prisma/client";
import { AuthService } from "../auth/auth.service";
import { SystemMailer } from "../auth/mailer";
import { AuditService } from "../common/audit.service";
import type { AuthUser } from "../common/context";
import { decryptSecret, encryptSecret, newToken, sha256 } from "../common/crypto";
import { isClosed } from "../common/organisation";
import { PrismaService } from "../common/prisma.service";
import { sameIssuer, SampGuardService, type Discovery, type Person } from "./sampguard.service";

type Actor = Parameters<AuditService["log"]>[0];
type Account = User & { tenant: Tenant | null };
type Started = Awaited<ReturnType<AuthService["issueSession"]>>;
type Came = Person & { remember: boolean; returnTo: string | null };
export type Arrival =
  /** linked: the accounts were connected just now */
  | { is: "in"; session: Started; user: Account }
  /** The account never confirmed this address, so its own password is asked for once */
  | { is: "ask"; token: string }
  | { is: "none" } | { is: "blocked"; why: string; user: Account };
export interface Client { ip?: string; userAgent?: string }
const PROVIDER = "SAMPGUARD", PENDING_MS = 10 * 60_000;

/**
 * Which Sampledge account belongs to which account here (docs/SAMPLEDGE-ACCOUNT.md). The person is the issuer and its subject.
 * An e-mail address only helps to find the account the first time. Console Admins are never linked, listed or opened this way.
 */
@Injectable()
export class IdentityService {
  constructor(private prisma: PrismaService, private audit: AuditService, private auth: AuthService, private mailer: SystemMailer, private sg: SampGuardService) {}

  private linked = (p: Pick<Person, "issuer" | "sub">) => this.prisma.userIdentity.findFirst({ where: { provider: PROVIDER, subject: p.sub, issuer: p.issuer, user: { isPlatform: false } }, include: { user: { include: { tenant: true } } } });

  /** The account with this confirmed address that could be connected: no Console Admin, and none that belongs to another Sampledge account. */
  private async byEmail(issuer: string, email: string): Promise<Account | null> {
    const u = await this.prisma.user.findUnique({ where: { email }, include: { tenant: true, identities: { where: { provider: PROVIDER, issuer } } } });
    return u && !u.isPlatform && !u.identities.length ? u : null;
  }

  private async blocked(issuer: string, sub: string) {
    return (await this.prisma.identityState.findUnique({ where: { issuer_subject: { issuer, subject: sub } } }))?.active === false;
  }
  private closed = (u: Account) => (u.status !== "ACTIVE" ? "inactive" : isClosed(u.tenant?.status) ? "tenant_suspended" : null);

  /** Connects the two accounts. A link to an earlier identity server is replaced; one person here has one Sampledge account. */
  private async link(u: Account, p: Person, via: string, c: Client) {
    await this.prisma.$transaction(async (tx) => {
      await tx.userIdentity.deleteMany({ where: { userId: u.id, provider: PROVIDER, OR: [{ issuer: null }, { issuer: { not: p.issuer } }] } });
      await tx.userIdentity.create({ data: { userId: u.id, provider: PROVIDER, issuer: p.issuer, subject: p.sub, email: p.email } });
      await new AuditService(tx as PrismaService).log({ id: u.id, email: u.email, tenantId: u.tenantId }, "sampguard.identity_linked", { ip: c.ip, entityType: "user", entityId: u.id, details: { sub: p.sub, via } });
    });
    await this.sg.logEntry("AUTH", "identity.linked", "SUCCESS", `Connected a Sampledge account to ${u.email}`, { userId: u.id }, c.ip);
    if (u.activatedAt) await this.mailer.sendTemplate("SAMPLEDGE_LINKED", u.email, { user_name: u.name, sign_in_time: new Date().toUTCString() }, { tenantId: u.tenantId, userId: u.id, queue: true }).catch(() => undefined);
  }

  /** Somebody came back from the identity server. Nobody gets an account here, or more rights, by this. */
  async arrive(p: Came, c: Client): Promise<Arrival> {
    let ident = await this.linked(p);
    if (!ident && p.email && p.emailVerified) {
      const u = await this.byEmail(p.issuer, p.email);
      if (u) {
        const why = (await this.blocked(p.issuer, p.sub)) ? "identity_suspended" : this.closed(u);
        if (why) return this.refuse(u, why, c);
        // An invited person who never came has no password yet, so nobody else can hold a way in.
        if (!u.emailVerifiedAt && u.activatedAt) return { is: "ask", token: await this.ask(u, p) };
        // Two tabs at once: the second one finds the link of the first.
        await this.link(u, p, "email", c).catch((e: { code?: string }) => { if (e.code !== "P2002") throw e; });
        ident = await this.linked(p);
      }
    }
    return ident ? this.enter(ident, p, c) : { is: "none" };
  }

  private async refuse(u: Account, why: string, c: Client): Promise<Arrival> {
    await this.prisma.loginEvent.create({ data: { email: u.email, userId: u.id, success: false, reason: `sso:${why}`, ip: c.ip, userAgent: c.userAgent } });
    await this.sg.logEntry("AUTH", "sso.login", "REJECTED", `Sign-in blocked (${why})`, { userId: u.id }, c.ip);
    return { is: "blocked", why, user: u };
  }

  private async enter(ident: NonNullable<Awaited<ReturnType<IdentityService["linked"]>>>, p: Came, c: Client): Promise<Arrival> {
    const u = ident.user, why = ident.status !== "ACTIVE" ? "identity_disabled" : (await this.blocked(p.issuer, p.sub)) ? "identity_suspended" : this.closed(u);
    if (why) return this.refuse(u, why, c);
    await this.prisma.userIdentity.update({ where: { id: ident.id }, data: { lastLoginAt: new Date(), refreshTokenEnc: p.refreshToken ? encryptSecret(p.refreshToken) : null, email: p.email ?? ident.email } });
    if (!u.emailVerifiedAt && p.emailVerified && p.email === u.email) await this.prisma.user.update({ where: { id: u.id }, data: { emailVerifiedAt: new Date() } });
    // The identity server vouches for the person, so their first sign-in through it activates the account; an open invitation is no longer needed.
    if (!u.activatedAt) {
      await this.prisma.$transaction([
        this.prisma.user.update({ where: { id: u.id }, data: { activatedAt: new Date() } }),
        this.prisma.activationLink.updateMany({ where: { userId: u.id, usedAt: null, revokedAt: null }, data: { revokedAt: new Date() } }),
      ]);
      await this.audit.log({ id: u.id, email: u.email, tenantId: u.tenantId }, "user.account_activated", { entityType: "user", entityId: u.id, ip: c.ip, details: { via: "SampGuard" } });
    }
    const session = await this.auth.issueSession(u, { method: "SSO", remember: p.remember, ip: c.ip, userAgent: c.userAgent, console: false, idp: { sid: p.sid, idToken: p.idToken } });
    await this.sg.logEntry("AUTH", "sso.login", "SUCCESS", `${u.email} signed in with SampGuard`, { userId: u.id }, c.ip);
    await this.sg.enqueue("sampbidx.user.login", { sub: p.sub, user_id: u.id, method: "sso" });
    return { is: "in", session, user: u };
  }

  // ------------------------------------------------------------------ the password, asked for once

  private async ask(u: Account, p: Came) {
    const token = newToken();
    await this.prisma.identityPending.deleteMany({ where: { OR: [{ expiresAt: { lt: new Date() } }, { issuer: p.issuer, subject: p.sub }] } });
    await this.prisma.identityPending.create({ data: { tokenHash: sha256(token), userId: u.id, issuer: p.issuer, subject: p.sub, email: p.email as string, idpSid: p.sid, idTokenEnc: p.idToken ? encryptSecret(p.idToken) : null, remember: p.remember, returnTo: p.returnTo, expiresAt: new Date(Date.now() + PENDING_MS) } });
    return token;
  }
  private async pending(token: string | undefined) {
    const x = token ? await this.prisma.identityPending.findUnique({ where: { tokenHash: sha256(token) } }) : null;
    return x && x.expiresAt > new Date() ? x : null;
  }
  async asked(token: string | undefined) { const x = await this.pending(token); return { email: x?.email ?? null }; }

  async confirm(token: string | undefined, password: string, c: Client) {
    const x = await this.pending(token);
    if (!x) throw new UnauthorizedException("This took too long. Press Continue with Sampledge account again.");
    const u = await this.prisma.user.findUnique({ where: { id: x.userId }, include: { tenant: true } });
    if (!u || u.isPlatform || u.email !== x.email || this.closed(u) || (await this.blocked(x.issuer, x.subject))) throw new UnauthorizedException("This account cannot sign in at the moment. Contact your administrator.");
    await this.auth.confirmPassword(u, password);
    // Of two requests only one goes on.
    if (!(await this.prisma.identityPending.deleteMany({ where: { tokenHash: x.tokenHash } })).count) throw new ConflictException("This was done already. Sign in again.");
    const p: Came = { issuer: x.issuer, sub: x.subject, email: x.email, emailVerified: true, sid: x.idpSid, idToken: x.idTokenEnc ? decryptSecret(x.idTokenEnc) : null, remember: x.remember, returnTo: x.returnTo };
    if (!(await this.linked(p))) await this.link(u, p, "password", c).catch((e: { code?: string }) => { throw e.code === "P2002" ? new ConflictException("One of the two accounts is connected already. Sign in again.") : e; });
    const ident = await this.linked(p), r = ident && (await this.enter(ident, p, c));
    if (r?.is !== "in") throw new UnauthorizedException("This account cannot sign in at the moment. Contact your administrator.");
    return { ...r.session, returnTo: x.returnTo };
  }

  // ------------------------------------------------------------------ My account

  async mine(u: AuthUser) {
    const [me, c, live] = await Promise.all([this.prisma.user.findUniqueOrThrow({ where: { id: u.id }, include: { identities: { where: { provider: PROVIDER } } } }), this.sg.config(), this.sg.ssoAvailable()]);
    const ident = me.identities[0];
    return { available: live && !me.isPlatform, name: this.sg.accountName(c), linked: !!ident && sameIssuer(ident.issuer, c.issuer), email: ident?.email ?? null, hasPassword: !!me.passwordChangedAt };
  }

  /** A signed-in person came back from the identity server to connect the account they are signed in to. */
  async connect(userId: string, p: Person, c: Client): Promise<"linked" | "taken" | "failed"> {
    const u = await this.prisma.user.findUnique({ where: { id: userId }, include: { tenant: true } });
    if (!u || u.isPlatform || this.closed(u) || (await this.blocked(p.issuer, p.sub))) return "failed";
    const ident = await this.linked(p);
    if (ident) return ident.userId === u.id ? "linked" : "taken";
    try { await this.link(u, p, "account", c); return "linked"; } catch (e) { if ((e as { code?: string }).code === "P2002") return "taken"; throw e; }
  }

  async unlink(u: AuthUser, c: Client) {
    const me = await this.prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    if (!me.passwordChangedAt) throw new BadRequestException("This account has no password of its own yet. Sign out, choose one with Forgot password, and disconnect after that.");
    const { count } = await this.prisma.userIdentity.deleteMany({ where: { userId: u.id, provider: PROVIDER } });
    if (count) await this.audit.log(u, "sampguard.identity_unlinked", { ip: c.ip, entityType: "user", entityId: u.id });
    return { ok: true };
  }

  // ------------------------------------------------------------------ the Master Console

  private async checkIssuer(issuer: string) {
    const c = await this.sg.config();
    if (!sameIssuer(issuer, c.issuer)) throw new BadRequestException("This is not the identity server SampBidX uses");
    return c.issuer as string;
  }

  /** Accounts this person has here, or would be connected to. Changes nothing. */
  async find(q: { issuer: string; sub: string; email: string | null }) {
    const issuer = await this.checkIssuer(q.issuer), ident = await this.linked({ issuer, sub: q.sub }), u = ident?.user ?? (q.email ? await this.byEmail(issuer, q.email) : null);
    if (!u) return { accounts: [] };
    const suspended = !!this.closed(u) || (ident && ident.status !== "ACTIVE") || (await this.blocked(issuer, q.sub));
    return { accounts: [{ id: u.id, client: u.tenant ? { id: u.tenant.id, name: u.tenant.name } : null, status: suspended ? "suspended" : "active", linked: !!ident }] };
  }

  /** Suspends a person everywhere, or lifts only that. What SampBidX itself suspended stays so. */
  async state(actor: Actor, q: { issuer: string; sub: string; active: boolean; at: Date }) {
    const issuer = await this.checkIssuer(q.issuer), key = { issuer, subject: q.sub };
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`identity:${issuer}:${q.sub}`}))`;
      const before = await tx.identityState.findUnique({ where: { issuer_subject: key } });
      const users = (await tx.userIdentity.findMany({ where: { provider: PROVIDER, ...key, user: { isPlatform: false } }, include: { user: true } })).map((i) => i.user);
      if (before && before.at > q.at) return { ok: true as const, accounts: users.length };
      await tx.identityState.upsert({ where: { issuer_subject: key }, create: { ...key, active: q.active, at: q.at }, update: { active: q.active, at: q.at } });
      if (!q.active) await tx.session.updateMany({ where: { userId: { in: users.map((u) => u.id) }, revokedAt: null }, data: { revokedAt: new Date() } });
      if ((before?.active ?? true) !== q.active) for (const u of users) await new AuditService(tx as PrismaService).log(actor, q.active ? "sampguard.person_reactivated" : "sampguard.person_suspended", { tenantId: u.tenantId, entityType: "user", entityId: u.id, details: { email: u.email } });
      return { ok: true as const, accounts: users.length };
    });
  }

  /** For a trial of somebody who signed in on the website: connects its first Super Admin in the same transaction. */
  async checkTrial(p: { issuer: string; sub: string }): Promise<{ issuer: string } | { exists: true } | { refused: string }> {
    const c = await this.sg.config();
    if (!sameIssuer(p.issuer, c.issuer) || !(await this.sg.ssoAvailable())) return { refused: "SampBidX is not connected to this identity server yet." };
    if (await this.blocked(c.issuer as string, p.sub)) return { refused: "This person is suspended." };
    return (await this.linked({ issuer: c.issuer as string, sub: p.sub })) ? { exists: true } : { issuer: c.issuer as string };
  }
  linkInTrial = (tx: Prisma.TransactionClient, userId: string, p: { issuer: string; sub: string; email: string }) => Promise.all([
    tx.userIdentity.create({ data: { userId, provider: PROVIDER, issuer: p.issuer, subject: p.sub, email: p.email } }), tx.user.update({ where: { id: userId }, data: { emailVerifiedAt: new Date() } }),
  ]);

  // ------------------------------------------------------------------ signing out

  /** The identity server says that a session ended there. Ends the one it belongs to, or all that came from there. */
  async backchannel(token: unknown) {
    const t = await this.sg.checkLogoutToken(token), c = await this.sg.config();
    const mine = t.sub ? await this.prisma.userIdentity.findFirst({ where: { provider: PROVIDER, issuer: c.issuer, subject: t.sub } }) : null;
    const where: Prisma.SessionWhereInput | null = t.sid ? { idpSid: t.sid, ...(t.sub ? { userId: mine?.userId ?? "" } : {}) } : mine ? { userId: mine.userId } : null;
    if (!where) return;
    const { count } = await this.prisma.session.updateMany({ where: { ...where, method: "SSO", revokedAt: null }, data: { revokedAt: new Date() } });
    if (count) await this.sg.logEntry("AUTH", "sso.logout", "SUCCESS", "Signed out at the identity server", { sessions: count, userId: mine?.userId });
  }

  /** Where to go on after signing out here, so that the next person at this computer is not signed straight in again. */
  async endAddress(sessionId: string): Promise<string | null> {
    const s = await this.prisma.session.findUnique({ where: { id: sessionId } }), c = await this.sg.config(), end = (c.discovery as unknown as Discovery | null)?.end_session_endpoint;
    if (s?.method !== "SSO" || !s.idTokenEnc || !end || !c.clientId) return null;
    const u = new URL(end);
    u.searchParams.set("id_token_hint", decryptSecret(s.idTokenEnc)); u.searchParams.set("client_id", c.clientId); u.searchParams.set("post_logout_redirect_uri", this.sg.loginAddress());
    return u.toString();
  }
}
/** Whether an error is an answer for the person, such as "suspended", and not a fault. */
export const isAnswer = (e: unknown) => e instanceof HttpException && e.getStatus() < 500;
