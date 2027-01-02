import { BadRequestException, Injectable, Logger, OnModuleDestroy, OnModuleInit, ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "crypto";
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";
import { Prisma, type SampGuardConfig } from "@prisma/client";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { decryptSecret, encryptSecret, newToken, sha256 } from "../common/crypto";
import { assertSafeBaseUrl } from "../integrations/integrations.service";
import { backgroundJobs } from "../common/jobs";
import { z } from "../common/zod";

export interface Discovery {
  issuer: string; authorization_endpoint: string; token_endpoint: string; jwks_uri: string;
  userinfo_endpoint?: string; end_session_endpoint?: string; revocation_endpoint?: string;
  code_challenge_methods_supported?: string[]; id_token_signing_alg_values_supported?: string[];
}

/** Same signing convention as the other Sampledge applications (see the hooks controller). */
export const HEADERS = { timestamp: "x-samp-timestamp", eventId: "x-samp-event-id", signature: "x-samp-signature" } as const;
export const SIGNATURE_TOLERANCE_SECONDS = 300;
export const EVENT_TYPES = ["sampledge.enquiry.created", "sampledge.registration.created", "sampledge.registration.updated", "identity.account.status_changed"] as const;
const RETRY_MINUTES = [1, 5, 15, 60, 180, 720, 1440];

const consentSchema = z.object({ terms: z.boolean().optional(), privacy: z.boolean().optional(), marketing: z.boolean().optional(), captured_at: z.string().max(40).optional() }).partial().optional();
const personSchema = {
  full_name: z.string().trim().min(1).max(160), email: z.string().trim().toLowerCase().email(), mobile: z.string().trim().max(30).optional().nullable(),
  company_name: z.string().trim().max(160).optional().nullable(), country: z.string().trim().max(60).optional().nullable(),
  source_website: z.string().trim().max(200).optional().nullable(), requested_product: z.string().trim().max(120).optional().nullable(), consents: consentSchema,
};
const enquirySchema = z.object({ enquiry_id: z.string().trim().min(1).max(80), enquiry_date: z.string().max(40).optional(), enquiry_category: z.string().trim().max(80).optional().nullable(), message: z.string().max(5000).optional().nullable(), ...personSchema });
const registrationSchema = z.object({
  registration_id: z.string().trim().min(1).max(80), registration_date: z.string().max(40).optional(), account_type: z.string().trim().max(60).optional().nullable(),
  registration_status: z.string().trim().max(40).optional().nullable(), verification_status: z.string().trim().max(40).optional().nullable(), sub: z.string().max(200).optional().nullable(), ...personSchema,
});
const registrationUpdateSchema = z.object({ registration_id: z.string().trim().min(1).max(80), registration_status: z.string().trim().max(40).optional().nullable(), verification_status: z.string().trim().max(40).optional().nullable() });
const statusSchema = z.object({ sub: z.string().trim().min(1).max(200), status: z.enum(["active", "disabled", "deleted"]), email: z.string().email().optional().nullable() });
export const envelopeSchema = z.object({ id: z.string().trim().min(8).max(120), type: z.string().max(80), occurred_at: z.string().max(40).optional(), data: z.record(z.string(), z.unknown()) });

/** Verifies X-Samp-Signature: sha256=<hex HMAC-SHA256(secret, timestamp + "." + raw body)> with a 5-minute window. */
export function verifySignature(timestamp: string | undefined, signature: string | undefined, raw: Buffer, secret: string, now = Date.now()) {
  if (!timestamp || !signature) return "missing";
  const t = Number(timestamp);
  const hex = signature.startsWith("sha256=") ? signature.slice(7) : "";
  if (!Number.isFinite(t) || !/^[0-9a-f]{64}$/i.test(hex)) return "malformed";
  if (Math.abs(now / 1000 - t) > SIGNATURE_TOLERANCE_SECONDS) return "expired";
  const expected = createHmac("sha256", secret).update(`${t}.`).update(raw).digest();
  const given = Buffer.from(hex, "hex");
  return given.length === expected.length && timingSafeEqual(given, expected) ? "ok" : "mismatch";
}

export function signHeaders(raw: string, secret: string, eventId: string, t = Math.floor(Date.now() / 1000)) {
  return { [HEADERS.timestamp]: String(t), [HEADERS.eventId]: eventId, [HEADERS.signature]: `sha256=${createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex")}` };
}

/** Who came back from the identity server. sid is their session there. */
export interface Person { issuer: string; sub: string; email?: string; emailVerified: boolean; name?: string; refreshToken?: string; sid: string | null; idToken: string | null }
export const sameIssuer = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && a.replace(/\/+$/, "") === b.replace(/\/+$/, "");
/** Only pages of the application itself, so nobody is ever sent to another address. */
export const ownPage = (v: unknown) => (typeof v === "string" && v.length <= 300 && /^\/(app|bids|rfqs|clients)(\/[\w-]+)*$/.test(v) ? v : null);
export interface ProviderButton { id: string; name: string }
const apiOrigin = () => process.env.PUBLIC_API_ORIGIN ?? process.env.WEB_ORIGIN ?? "http://localhost:3000";
/** Starts the sign-in at once. The Sampledge website and invitations lead here. */
export const ssoStartUrl = () => `${apiOrigin()}/api/auth/sso/sampguard/start`;
/** Where the identity server says that somebody signed out there. */
export const backchannelUrl = () => `${apiOrigin()}/api/auth/sso/sampguard/backchannel-logout`;
const LOGOUT_EVENT = "http://schemas.openid.net/event/backchannel-logout", LOGOUT_AGE_SECONDS = 120;

const b64url = (b: Buffer) => b.toString("base64url");

/** SampGuard OIDC identity platform: single sign-on, events from SamplEdge and outbound activity events. */
@Injectable()
export class SampGuardService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("SampGuard");
  private jwks = new Map<string, ReturnType<typeof createRemoteJWKSet>>();
  private timer?: NodeJS.Timeout;

  constructor(private prisma: PrismaService, private audit: AuditService) {}

  onModuleInit() {
    if (!backgroundJobs()) return;
    this.timer = setInterval(() => { this.deliverOutbox().catch((e) => this.log.warn(String(e))); }, 30_000);
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  async config(): Promise<SampGuardConfig> {
    const find = () => this.prisma.sampGuardConfig.findUnique({ where: { id: 1 } });
    // Two first questions at the same moment: the second one reads what the first one made.
    return (await find()) ?? this.prisma.sampGuardConfig.create({ data: { id: 1 } }).catch(async (e) => { const c = await find(); if (c) return c; throw e; });
  }

  loginAddress() { return `${process.env.WEB_ORIGIN ?? "http://localhost:3000"}/login`; }
  buttons(c: Pick<SampGuardConfig, "buttons">) { return (Array.isArray(c.buttons) ? c.buttons : []) as unknown as ProviderButton[]; }
  /** What people see. Connections from before the one Sampledge account keep their name. */
  accountName(c: Pick<SampGuardConfig, "newAccounts">) { return c.newAccounts === "off" ? "Sampledge account" : "SampGuard"; }
  /** For the sign-in page. Nothing of the connection itself. */
  async signInOptions() {
    const c = await this.config(), live = await this.ssoAvailable();
    return { sampguard: live, name: this.accountName(c), buttons: live ? this.buttons(c) : [], registerUrl: live && c.newAccounts === "off" ? process.env.SAMPLEDGE_REGISTER_URL || null : null };
  }
  redirectUri() { return `${process.env.PUBLIC_API_ORIGIN ?? process.env.WEB_ORIGIN ?? "http://localhost:3000"}/api/auth/sso/sampguard/callback`; }
  eventsUrl() { return `${process.env.PUBLIC_API_ORIGIN ?? process.env.WEB_ORIGIN ?? "http://localhost:3000"}/api/integrations/sampguard/events`; }

  async logEntry(kind: "API" | "AUTH" | "ERROR", action: string, status: string, message?: string, details?: Record<string, unknown>, ip?: string) {
    await this.prisma.sampGuardLog.create({ data: { kind, action, status, message: message?.slice(0, 1000), details: (details ?? undefined) as Prisma.InputJsonValue | undefined, ip } });
  }

  /** Reads the issuer's discovery document and its signing keys. Never reports success unless both really load. */
  async discover(issuerRaw: string): Promise<Discovery> {
    const issuer = issuerRaw.replace(/\/+$/, "");
    await assertSafeBaseUrl(issuer);
    const url = `${issuer}/.well-known/openid-configuration`;
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000), headers: { accept: "application/json" } }).catch((e) => { throw new ServiceUnavailableException(`Could not reach ${url}: ${(e as Error).message}`); });
    if (!res.ok) throw new ServiceUnavailableException(`${url} answered HTTP ${res.status}`);
    const d = (await res.json().catch(() => null)) as Discovery | null;
    if (!d || typeof d !== "object") throw new ServiceUnavailableException("The discovery document is not valid JSON");
    if ((d.issuer ?? "").replace(/\/+$/, "") !== issuer) throw new ServiceUnavailableException(`The discovery document names issuer "${d.issuer}", expected "${issuer}"`);
    for (const k of ["authorization_endpoint", "token_endpoint", "jwks_uri"] as const) if (!d[k]) throw new ServiceUnavailableException(`The discovery document has no ${k}`);
    if (d.code_challenge_methods_supported && !d.code_challenge_methods_supported.includes("S256")) throw new ServiceUnavailableException("SampGuard must support PKCE with S256");
    for (const k of ["authorization_endpoint", "token_endpoint", "jwks_uri"] as const) await assertSafeBaseUrl(d[k]);
    const keys = await fetch(d.jwks_uri, { signal: AbortSignal.timeout(10_000) }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)))).catch((e) => { throw new ServiceUnavailableException(`Could not load signing keys from ${d.jwks_uri}: ${(e as Error).message}`); });
    if (!Array.isArray((keys as { keys?: unknown[] }).keys) || !(keys as { keys: unknown[] }).keys.length) throw new ServiceUnavailableException("SampGuard published no signing keys");
    return d;
  }

  async test(actorId: string | null) {
    const c = await this.config();
    if (!c.issuer || !c.clientId || !c.clientSecretEnc) throw new BadRequestException("Enter the issuer URL, client ID and client secret first");
    try {
      const d = await this.discover(c.issuer);
      const status = c.status === "CONNECTED" ? "CONNECTED" : "DISCOVERY_OK";
      await this.prisma.sampGuardConfig.update({ where: { id: 1 }, data: { discovery: d as unknown as Prisma.InputJsonValue, status, lastError: null, lastTestedAt: new Date() } });
      await this.logEntry("API", "discovery.test", "SUCCESS", `Discovery and signing keys loaded from ${c.issuer}`, undefined);
      if (actorId) await this.audit.log({ id: actorId, email: "", tenantId: null }, "sampguard.tested", { tenantId: null, details: { ok: true } });
      return { ok: true, status, issuer: d.issuer, endpoints: { authorization: d.authorization_endpoint, token: d.token_endpoint, jwks: d.jwks_uri, userinfo: d.userinfo_endpoint ?? null, endSession: d.end_session_endpoint ?? null, revocation: d.revocation_endpoint ?? null } };
    } catch (e) {
      const msg = (e as { message?: string }).message ?? "Test failed";
      await this.prisma.sampGuardConfig.update({ where: { id: 1 }, data: { status: "ERROR", lastError: msg, lastTestedAt: new Date() } });
      await this.logEntry("ERROR", "discovery.test", "FAILED", msg);
      return { ok: false, status: "ERROR", error: msg };
    }
  }

  // ------------------------------------------------------------------ single sign-on (authorisation code + PKCE)

  async ssoAvailable() {
    const c = await this.config();
    return !!(c.ssoEnabled && c.issuer && c.clientId && c.clientSecretEnc && c.discovery && (c.status === "DISCOVERY_OK" || c.status === "CONNECTED"));
  }

  /** browser: a secret only this browser has. The answer counts only when it comes back with it. */
  async startSso({ remember, browser, returnTo = null, loginHint, provider, linkUserId = null }: { remember: boolean; browser: string; returnTo?: string | null; loginHint?: string; provider?: string; linkUserId?: string | null }) {
    const c = await this.config();
    if (!(await this.ssoAvailable())) throw new BadRequestException("SampGuard sign-in is not set up");
    const d = c.discovery as unknown as Discovery;
    const state = newToken();
    const nonce = newToken();
    const verifier = b64url(randomBytes(32));
    const challenge = b64url(createHash("sha256").update(verifier).digest());
    await this.prisma.oidcState.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    await this.prisma.oidcState.create({ data: { stateHash: sha256(state), nonce, codeVerifierEnc: encryptSecret(verifier), remember, browserHash: sha256(browser), returnTo, linkUserId, expiresAt: new Date(Date.now() + 10 * 60_000) } });
    const u = new URL(d.authorization_endpoint);
    u.search = new URLSearchParams({ response_type: "code", client_id: c.clientId as string, redirect_uri: this.redirectUri(), scope: c.scopes, state, nonce, code_challenge: challenge, code_challenge_method: "S256" }).toString();
    if (typeof loginHint === "string" && /^[^\s@]{1,64}@[^\s@]{1,189}$/.test(loginHint)) u.searchParams.set("login_hint", loginHint);
    if (this.buttons(c).some((b) => b.id === provider)) u.searchParams.set("kc_idp_hint", provider as string);
    return u.toString();
  }

  private keySet(jwksUri: string) {
    let s = this.jwks.get(jwksUri);
    if (!s) { s = createRemoteJWKSet(new URL(jwksUri), { timeoutDuration: 10_000, cooldownDuration: 30_000 }); this.jwks.set(jwksUri, s); }
    return s;
  }

  /** Exchanges the code, validates the ID token and returns the verified identity. Throws with a reason on any failure. */
  async completeSso(q: { code?: string; state?: string; error?: string; error_description?: string }, browser: string | undefined): Promise<Person & { remember: boolean; returnTo: string | null; linkUserId: string | null }> {
    if (q.error) throw new UnauthorizedException(`SampGuard returned ${q.error}${q.error_description ? `: ${q.error_description}` : ""}`);
    if (!q.code || !q.state) throw new UnauthorizedException("The sign-in response is incomplete");
    const st = await this.prisma.oidcState.findUnique({ where: { stateHash: sha256(q.state) } });
    if (!st) throw new UnauthorizedException("This sign-in link was already used or is not from SampBidX");
    // Of two answers with the same state only the first one counts.
    if (!(await this.prisma.oidcState.deleteMany({ where: { id: st.id } })).count) throw new UnauthorizedException("This sign-in link was already used or is not from SampBidX");
    if (!browser || st.browserHash !== sha256(browser)) throw new UnauthorizedException("This sign-in was started in another browser");
    if (!(await this.ssoAvailable())) throw new UnauthorizedException("SampGuard sign-in was switched off");
    if (st.expiresAt < new Date()) throw new UnauthorizedException("The sign-in took too long. Please try again.");
    const c = await this.config();
    const d = c.discovery as unknown as Discovery;
    const res = await fetch(d.token_endpoint, {
      method: "POST", signal: AbortSignal.timeout(15_000),
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json", authorization: `Basic ${Buffer.from(`${encodeURIComponent(c.clientId as string)}:${encodeURIComponent(decryptSecret(c.clientSecretEnc as string))}`).toString("base64")}` },
      body: new URLSearchParams({ grant_type: "authorization_code", code: q.code, redirect_uri: this.redirectUri(), code_verifier: decryptSecret(st.codeVerifierEnc) }).toString(),
    }).catch((e) => { throw new UnauthorizedException(`Could not reach the SampGuard token endpoint: ${(e as Error).message}`); });
    const tok = (await res.json().catch(() => ({}))) as { id_token?: string; access_token?: string; refresh_token?: string; error?: string; error_description?: string };
    if (!res.ok || !tok.id_token) throw new UnauthorizedException(`Token exchange failed (HTTP ${res.status}${tok.error ? `, ${tok.error}` : ""})`);
    let claims: JWTPayload & { sid?: unknown; email?: string; email_verified?: boolean; name?: string; nonce?: string };
    try {
      ({ payload: claims } = await jwtVerify(tok.id_token, this.keySet(d.jwks_uri), { issuer: d.issuer, audience: c.clientId as string, clockTolerance: 60 }));
    } catch (e) {
      throw new UnauthorizedException(`The ID token is not valid: ${(e as Error).message}`);
    }
    if (claims.nonce !== st.nonce) throw new UnauthorizedException("The ID token nonce does not match");
    if (!claims.sub) throw new UnauthorizedException("The ID token has no subject");
    return { issuer: c.issuer as string, sub: claims.sub, email: claims.email?.toLowerCase(), emailVerified: claims.email_verified === true, name: claims.name, refreshToken: tok.refresh_token, sid: typeof claims.sid === "string" ? claims.sid : null, idToken: tok.id_token, remember: st.remember, returnTo: st.returnTo, linkUserId: st.linkUserId };
  }

  /** Whether the identity server knows this client and its secret: a made-up code is then refused only because of the code. Null: no clear answer. */
  async probeClient(): Promise<boolean | null> {
    const c = await this.config(), d = c.discovery as unknown as Discovery | null;
    if (!d || !c.clientId || !c.clientSecretEnc) return null;
    const r = await fetch(d.token_endpoint, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(6_000),
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json", authorization: `Basic ${Buffer.from(`${encodeURIComponent(c.clientId)}:${encodeURIComponent(decryptSecret(c.clientSecretEnc))}`).toString("base64")}` },
      body: new URLSearchParams({ grant_type: "authorization_code", code: newToken(), redirect_uri: this.redirectUri(), code_verifier: newToken() }).toString(),
    }).catch(() => null);
    const e = ((await r?.json().catch(() => null)) as { error?: string } | null)?.error;
    return e === "invalid_grant" ? true : r?.status === 401 || e === "invalid_client" || e === "unauthorized_client" ? false : null;
  }

  markWrongClient(message: string) { return this.prisma.sampGuardConfig.update({ where: { id: 1 }, data: { status: "ERROR", lastError: message } }); }

  /** Checks a logout message of the identity server like an ID token. Each counts once. */
  async checkLogoutToken(token: unknown): Promise<{ sid: string | null; sub: string | null }> {
    const c = await this.config(), d = c.discovery as unknown as Discovery | null, bad = () => new BadRequestException("This logout message is not valid");
    if (typeof token !== "string" || token.length > 10_000 || !d || !c.clientId || !c.ssoEnabled) throw bad();
    const { payload: p } = await jwtVerify(token, this.keySet(d.jwks_uri), { issuer: d.issuer, audience: c.clientId, maxTokenAge: LOGOUT_AGE_SECONDS, clockTolerance: 5, requiredClaims: ["iat", "jti"] }).catch(() => { throw bad(); });
    const event = (p.events as Record<string, unknown> | undefined)?.[LOGOUT_EVENT], sid = typeof p.sid === "string" ? p.sid : null, sub = p.sub ?? null;
    if (!event || typeof event !== "object" || "nonce" in p || (!sid && !sub)) throw bad();
    const now = Date.now();
    await this.prisma.masterRequest.deleteMany({ where: { jti: { startsWith: "logout:" }, expiresAt: { lt: new Date(now) } } });
    const { count } = await this.prisma.masterRequest.createMany({ data: [{ jti: `logout:${sha256(p.jti as string)}`, expiresAt: new Date(now + 10 * 60_000) }], skipDuplicates: true });
    if (!count) throw bad();
    return { sid, sub };
  }

  async markSsoSuccess() {
    await this.prisma.sampGuardConfig.update({ where: { id: 1 }, data: { status: "CONNECTED", lastSsoAt: new Date(), lastError: null } });
  }

  /** Revokes the SampGuard refresh token at sign-out when SampGuard offers a revocation endpoint. */
  async revokeAtLogout(userId: string) {
    const [c, ident] = await Promise.all([this.config(), this.prisma.userIdentity.findUnique({ where: { userId_provider: { userId, provider: "SAMPGUARD" } } })]);
    if (!ident) return;
    await this.enqueue("sampbidx.user.logout", { sub: ident.subject, user_id: userId });
    const d = c.discovery as unknown as Discovery | null;
    if (!ident.refreshTokenEnc || !d?.revocation_endpoint || !c.clientId || !c.clientSecretEnc) return;
    try {
      const r = await fetch(d.revocation_endpoint, {
        method: "POST", signal: AbortSignal.timeout(8_000),
        headers: { "content-type": "application/x-www-form-urlencoded", authorization: `Basic ${Buffer.from(`${encodeURIComponent(c.clientId)}:${encodeURIComponent(decryptSecret(c.clientSecretEnc))}`).toString("base64")}` },
        body: new URLSearchParams({ token: decryptSecret(ident.refreshTokenEnc), token_type_hint: "refresh_token" }).toString(),
      });
      await this.logEntry("AUTH", "token.revoke", r.ok ? "SUCCESS" : "FAILED", `Revocation answered HTTP ${r.status}`, { userId });
    } catch (e) {
      await this.logEntry("ERROR", "token.revoke", "FAILED", (e as Error).message, { userId });
    }
    await this.prisma.userIdentity.update({ where: { id: ident.id }, data: { refreshTokenEnc: null } });
  }

  // ------------------------------------------------------------------ inbound events

  async webhookSecret() {
    const c = await this.config();
    return c.webhookSecretEnc ? decryptSecret(c.webhookSecretEnc) : null;
  }

  /** Validates and stores one event. Returns "processed", "duplicate" or throws a 422-style error. */
  async ingest(env: z.infer<typeof envelopeSchema>, ip?: string) {
    if (await this.prisma.sampGuardEvent.findUnique({ where: { eventId: env.id } })) {
      await this.logEntry("API", `event.${env.type}`, "DUPLICATE", `Event ${env.id} was already received`, { eventId: env.id }, ip);
      return { duplicate: true };
    }
    const occurredAt = env.occurred_at && !Number.isNaN(Date.parse(env.occurred_at)) ? new Date(env.occurred_at) : null;
    const fail = (msg: string) => new BadRequestException({ message: msg, code: "invalid_event" });
    let row: Prisma.SampGuardEventCreateInput;
    switch (env.type) {
      case "sampledge.enquiry.created": {
        const p = enquirySchema.safeParse(env.data);
        if (!p.success) throw fail(`Invalid enquiry: ${p.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`);
        const x = p.data;
        row = { eventId: env.id, type: env.type, kind: "ENQUIRY", enquiryId: x.enquiry_id, email: x.email, name: x.full_name, company: x.company_name, country: x.country, category: x.enquiry_category, product: x.requested_product, data: x as object, occurredAt };
        break;
      }
      case "sampledge.registration.created": {
        const p = registrationSchema.safeParse(env.data);
        if (!p.success) throw fail(`Invalid registration: ${p.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`);
        const x = p.data;
        row = { eventId: env.id, type: env.type, kind: "REGISTRATION", registrationId: x.registration_id, email: x.email, name: x.full_name, company: x.company_name, country: x.country, category: x.account_type, product: x.requested_product, data: x as object, occurredAt };
        break;
      }
      case "sampledge.registration.updated": {
        const p = registrationUpdateSchema.safeParse(env.data);
        if (!p.success) throw fail(`Invalid registration update: ${p.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`);
        const prev = await this.prisma.sampGuardEvent.findFirst({ where: { kind: "REGISTRATION", registrationId: p.data.registration_id }, orderBy: { receivedAt: "desc" } });
        if (prev) await this.prisma.sampGuardEvent.update({ where: { id: prev.id }, data: { data: { ...(prev.data as object), ...(p.data.registration_status ? { registration_status: p.data.registration_status } : {}), ...(p.data.verification_status ? { verification_status: p.data.verification_status } : {}) } } });
        row = { eventId: env.id, type: env.type, kind: "REGISTRATION_UPDATE", registrationId: p.data.registration_id, data: p.data as object, occurredAt, status: prev ? "PROCESSED" : "FAILED", error: prev ? null : "No earlier registration with this registration_id", reviewStatus: "CLOSED" };
        break;
      }
      case "identity.account.status_changed": {
        const p = statusSchema.safeParse(env.data);
        if (!p.success) throw fail(`Invalid status change: ${p.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`);
        const ident = await this.prisma.userIdentity.findUnique({ where: { provider_subject: { provider: "SAMPGUARD", subject: p.data.sub } } });
        if (ident) {
          const status = p.data.status === "active" ? "ACTIVE" : "DISABLED";
          await this.prisma.userIdentity.update({ where: { id: ident.id }, data: { status } });
          if (status === "DISABLED") await this.prisma.session.updateMany({ where: { userId: ident.userId, method: "SSO", revokedAt: null }, data: { revokedAt: new Date() } });
          await this.audit.log(null, "sampguard.identity_status", { tenantId: null, entityType: "user", entityId: ident.userId, details: { status } });
        }
        row = { eventId: env.id, type: env.type, kind: "ACCOUNT_STATUS", email: p.data.email ?? null, data: p.data as object, occurredAt, reviewStatus: "CLOSED", status: "PROCESSED", error: ident ? null : "No SampBidX user is linked to this SampGuard subject (nothing to change)" };
        break;
      }
      default:
        throw fail(`Unsupported event type "${env.type}". Supported: ${EVENT_TYPES.join(", ")}`);
    }
    try {
      await this.prisma.sampGuardEvent.create({ data: row });
    } catch (e) {
      if ((e as { code?: string }).code === "P2002") return { duplicate: true };
      throw e;
    }
    await this.prisma.sampGuardConfig.update({ where: { id: 1 }, data: { lastEventAt: new Date() } });
    await this.logEntry("API", `event.${env.type}`, "SUCCESS", `Event ${env.id} stored`, { eventId: env.id }, ip);
    return { duplicate: false };
  }

  // ------------------------------------------------------------------ outbound events (SampBidX -> SampGuard)

  async enqueue(type: string, data: Record<string, unknown>) {
    const c = await this.config();
    if (!c.outboundUrl || !c.webhookSecretEnc) return;
    const id = `evt_${newToken().slice(0, 24)}`;
    await this.prisma.sampGuardOutbox.create({ data: { eventId: id, type, payload: { id, type, occurred_at: new Date().toISOString(), source: "sampbidx", data } as Prisma.InputJsonValue } });
  }

  async deliverOutbox(limit = 25) {
    const c = await this.config();
    if (!c.outboundUrl || !c.webhookSecretEnc) return { sent: 0, failed: 0 };
    const due = await this.prisma.sampGuardOutbox.findMany({ where: { status: "PENDING", nextAt: { lte: new Date() } }, orderBy: { createdAt: "asc" }, take: limit });
    let sent = 0, failed = 0;
    const secret = decryptSecret(c.webhookSecretEnc);
    for (const o of due) {
      const raw = JSON.stringify(o.payload);
      let err: string | null = null;
      try {
        await assertSafeBaseUrl(c.outboundUrl);
        const r = await fetch(c.outboundUrl, { method: "POST", signal: AbortSignal.timeout(10_000), headers: { "content-type": "application/json", ...signHeaders(raw, secret, o.eventId) }, body: raw });
        if (!r.ok) err = `HTTP ${r.status}`;
      } catch (e) { err = (e as Error).message; }
      if (!err) {
        sent++;
        await this.prisma.sampGuardOutbox.update({ where: { id: o.id }, data: { status: "SENT", sentAt: new Date(), attempts: { increment: 1 }, lastError: null } });
        await this.prisma.sampGuardConfig.update({ where: { id: 1 }, data: { lastOutboundAt: new Date() } });
        await this.logEntry("API", `outbound.${o.type}`, "SUCCESS", `Delivered ${o.eventId}`);
      } else {
        failed++;
        const attempts = o.attempts + 1;
        const giveUp = attempts > RETRY_MINUTES.length;
        await this.prisma.sampGuardOutbox.update({ where: { id: o.id }, data: { attempts, lastError: err, status: giveUp ? "FAILED" : "PENDING", nextAt: new Date(Date.now() + (RETRY_MINUTES[attempts - 1] ?? 1440) * 60_000) } });
        await this.logEntry("ERROR", `outbound.${o.type}`, "FAILED", `${o.eventId}: ${err}${giveUp ? " (gave up after all retries)" : ""}`);
      }
    }
    return { sent, failed };
  }
}
