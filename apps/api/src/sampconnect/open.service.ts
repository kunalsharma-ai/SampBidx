import { Injectable, Logger } from "@nestjs/common";
import type { Session, Tenant, User } from "@prisma/client";
import { AuthService } from "../auth/auth.service";
import { AuditService } from "../common/audit.service";
import { newToken, sha256 } from "../common/crypto";
import { isClosed } from "../common/organisation";
import { PrismaService } from "../common/prisma.service";
import { z } from "../common/zod";
import { PresenceService } from "../people/presence.service";
import { SampGuardService } from "../sampguard/sampguard.service";
import { ConnectError } from "./partner.client";
import { OPERATOR, SampConnectService } from "./sampconnect.service";

/** Why somebody is not signed in, as the page /sampconnect explains it. */
export type Problem = "expired" | "inactive" | "unknown" | "unreachable";
export class OpenRefused extends Error { constructor(public problem: Problem) { super(problem); } }

/** How long an exchanged code, and then the question, waits for the browser. */
export const WAIT_MS = 60_000;
export interface Client { ip?: string; userAgent?: string }
type Started = Awaited<ReturnType<AuthService["issueSession"]>>;
type Account = User & { tenant: Tenant | null };
type Signed = Session & { user: User };

const answerShape = z.object({ externalOrgId: z.string().min(1).max(200), externalUserId: z.string().min(1).max(200), sampconnectUserId: z.string().max(200).nullish(), email: z.string().max(320).nullish(), twoStep: z.boolean() });

/** Opens SampBidx for somebody who clicked it in SampConnect. Only accounts that exist here, found by our own two IDs, never by e-mail. */
@Injectable()
export class SampConnectOpenService {
  private log = new Logger("SampConnectOpen");
  constructor(private prisma: PrismaService, private sc: SampConnectService, private auth: AuthService, private audit: AuditService, private presence: PresenceService, private sampguard: SampGuardService) {}

  /** Checks where the browser comes from, exchanges the code and keeps the result. Returns the reference for the cookie. */
  async receive(origin: string | undefined, code: unknown, c: Client): Promise<string> {
    const theirs = await this.sc.openOrigin();
    if (!theirs) return this.refuse("unreachable", "sampconnect_not_available", c);
    if (origin !== theirs) return this.refuse("expired", "wrong_origin", c, { origin: origin?.slice(0, 200) ?? null });
    if (typeof code !== "string" || !/^\S{1,1000}$/.test(code)) return this.refuse("expired", "no_code", c);

    let answer: unknown;
    try { answer = await this.sc.exchange(code); } catch (e) {
      if (!(e instanceof ConnectError)) { this.log.warn("The exchange failed before SampConnect was asked"); return this.refuse("unreachable", "exchange_failed", c); }
      // 401 is our key and 404 without a code an older SampConnect: a new click would not help. Its words are not written down.
      const theirCode = !!e.status && e.status >= 400 && e.status < 500 && ![401, 429].includes(e.status) && !e.missingRoute;
      return this.refuse(theirCode ? "expired" : "unreachable", theirCode ? "code_refused" : "exchange_failed", c, { status: e.status ?? null });
    }
    const p = answerShape.safeParse(answer);
    if (!p.success) return this.refuse("unreachable", "unreadable_answer", c);
    const a = p.data, seen = { company: a.externalOrgId, person: a.externalUserId, sampconnectUserId: a.sampconnectUserId ?? null, email: a.email ?? null };
    const u = await this.account(a.externalOrgId, a.externalUserId, c, seen);
    return this.keep({ tenantId: a.externalOrgId, userId: u.id, twoStep: a.twoStep });
  }

  /** The browser is back, now with its own cookies. */
  async finish(ref: string | undefined, token: string | undefined, c: Client): Promise<{ kept: true } | { started: Started } | { ask: string }> {
    const o = await this.take(ref, false, c);
    const u = await this.account(o.tenantId, o.userId, c);
    const now = await this.signedIn(token);
    if (now?.userId === u.id) { await this.opened(u, c, "already_signed_in"); return { kept: true }; }
    if (now) return { ask: await this.keep({ tenantId: o.tenantId, userId: o.userId, twoStep: o.twoStep, askedUserId: now.userId }) };
    return { started: await this.start(u, o.twoStep, c, token) };
  }

  /** Who is asked, and who would come next. Changes nothing. */
  async question(ref: string | undefined, token: string | undefined) {
    const o = ref ? await this.prisma.sampConnectOpening.findFirst({ where: { refHash: sha256(ref), askedUserId: { not: null }, expiresAt: { gt: new Date() } } }) : null;
    const now = o && await this.signedIn(token), next = now && await this.prisma.user.findFirst({ where: { id: o.userId, tenantId: o.tenantId }, select: { name: true, email: true } });
    if (!next || now.userId !== o.askedUserId) throw new OpenRefused("expired");
    return { current: { name: now.user.name, email: now.user.email }, next };
  }

  /** The answer to the question. Without a yes everything stays as it is. */
  async answer(ref: string | undefined, token: string | undefined, yes: boolean, c: Client): Promise<{ kept: true } | { started: Started }> {
    const o = await this.take(ref, true, c);
    if (!yes) { await this.note(o.tenantId, o.userId, "sampconnect.open_declined", "stayed_signed_in", c); return { kept: true }; }
    const u = await this.account(o.tenantId, o.userId, c);
    const now = await this.signedIn(token);
    if (now?.userId === u.id) { await this.opened(u, c, "already_signed_in"); return { kept: true }; }
    // Somebody else signed in, in another tab, after the question was asked
    if (now && now.userId !== o.askedUserId) return this.refuse("expired", "signed_in_person_changed", c, { company: o.tenantId, person: o.userId }, u);
    return { started: await this.start(u, o.twoStep, c, token) };
  }

  // ------------------------------------------------------------------

  /** The existing account with exactly these two IDs, if it may sign in now. The end of a subscription is handled inside, as after any sign-in. */
  private async account(orgId: string, userId: string, c: Client, seen: Record<string, unknown> = { company: orgId, person: userId }): Promise<Account> {
    if (orgId.startsWith(OPERATOR) || userId.startsWith(OPERATOR)) return this.refuse("unknown", "console_account", c, seen);
    const t = await this.prisma.tenant.findUnique({ where: { id: orgId } });
    if (!t) return this.refuse("unknown", "company_not_found", c, seen);
    const u = await this.prisma.user.findUnique({ where: { id: userId }, include: { tenant: true } });
    if (u?.isPlatform) return this.refuse("unknown", "console_account", c, seen);
    if (!u || u.deletedAt || u.tenantId !== t.id) return this.refuse("unknown", "person_not_found", c, seen, { tenantId: t.id });
    if (isClosed(t.status)) return this.refuse("inactive", "company_inactive", c, seen, u);
    if (u.status !== "ACTIVE") return this.refuse("inactive", "person_inactive", c, seen, u);
    if (!u.activatedAt) return this.refuse("inactive", "not_activated", c, seen, u);
    return u;
  }

  private async keep(o: { tenantId: string; userId: string; twoStep: boolean; askedUserId?: string }) {
    const ref = newToken();
    await this.prisma.sampConnectOpening.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    await this.prisma.sampConnectOpening.create({ data: { ...o, refHash: sha256(ref), expiresAt: new Date(Date.now() + WAIT_MS) } });
    return ref;
  }

  /** Uses a reference up. Of two requests with the same one, only the first gets it. */
  private async take(ref: string | undefined, asked: boolean, c: Client) {
    const o = ref ? await this.prisma.sampConnectOpening.findUnique({ where: { refHash: sha256(ref) } }) : null;
    const mine = !!o && (await this.prisma.sampConnectOpening.deleteMany({ where: { id: o.id } })).count === 1;
    if (!o || !mine || o.expiresAt < new Date() || !!o.askedUserId !== asked) return this.refuse("expired", "reference_expired", c, o ? { company: o.tenantId, person: o.userId } : {});
    return o;
  }

  private bySession(token: string | undefined) { return token ? this.prisma.session.findUnique({ where: { tokenHash: sha256(token) }, include: { user: { include: { tenant: true } } } }) : null; }

  /** The person this browser is signed in as, by the same rules as every other request. Half a sign-in does not count. */
  private async signedIn(token: string | undefined): Promise<Signed | null> {
    const s = await this.bySession(token);
    if (!s || s.revokedAt || s.expiresAt < new Date() || s.stage !== "FULL" || s.user.status !== "ACTIVE" || (!s.user.isPlatform && (!s.user.tenant || isClosed(s.user.tenant.status)))) return null;
    return s;
  }

  /** Ends what this browser still has open, then starts the normal session. */
  private async start(u: Account, twoStep: boolean, c: Client, token: string | undefined): Promise<Started> {
    const old = await this.bySession(token);
    if (old && !old.revokedAt) {
      await this.auth.logout({ id: old.userId, email: old.user.email, tenantId: old.user.tenantId, sessionId: old.id });
      await this.presence.refresh(old.userId);
      if (old.userId !== u.id) { await this.sampguard.revokeAtLogout(old.userId).catch(() => undefined); this.sc.signOut({ id: old.userId, isPlatform: old.user.isPlatform }); }
    }
    const s = await this.auth.issueSession(u, { method: "sampconnect", twoStep, remember: false, ip: c.ip, userAgent: c.userAgent, console: false });
    await this.opened(u, c, s.stage === "MFA" ? "two_step_code_asked" : "signed_in");
    return s;
  }

  private opened(u: Account, c: Client, reason: string) { return this.note(u.tenantId, u.id, "sampconnect.opened", reason, c, {}, u); }

  private note(tenantId: string | null, userId: string | null, action: string, reason: string, c: Client, details: Record<string, unknown> = {}, actor: Pick<User, "id" | "email" | "tenantId" | "name"> | null = null) {
    return this.audit.log(actor, action, { tenantId, entityType: "user", entityId: userId ?? undefined, ip: c.ip, details: { ...details, reason } });
  }

  /** Writes down why, and gives the person one of the four simple messages. Never the code. */
  async refuse(problem: Problem, reason: string, c: Client, details: Record<string, unknown> = {}, about?: User | { tenantId: string }): Promise<never> {
    const u = about && "id" in about ? about : null;
    await this.note(about?.tenantId ?? null, u?.id ?? null, "sampconnect.open_refused", reason, c, details, u);
    if (u) await this.prisma.loginEvent.create({ data: { email: u.email, userId: u.id, success: false, reason: `sampconnect:${reason}`, ip: c.ip, userAgent: c.userAgent } });
    throw new OpenRefused(problem);
  }
}
