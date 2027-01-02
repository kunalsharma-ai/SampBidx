import { BadRequestException, Body, Controller, Delete, Get, Headers, HttpCode, NotFoundException, Param, Patch, Post, Put, Query, Req, Res, UnauthorizedException } from "@nestjs/common";
import type { CookieOptions, Request, Response } from "express";
import { randomBytes } from "crypto";
import { Prisma } from "@prisma/client";
import { CurrentUser, Platform, Public, ServerToServer } from "../common/decorators";
import { clientIp, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { encryptSecret, newToken } from "../common/crypto";
import { rateLimit } from "../common/ratelimit";
import { assertSafeBaseUrl } from "../integrations/integrations.service";
import { setSessionCookie } from "../common/session-token";
import { EVENT_TYPES, HEADERS, ownPage, SampGuardService, envelopeSchema, verifySignature } from "./sampguard.service";
import { IdentityService, isAnswer } from "./identity.service";

const web = () => process.env.WEB_ORIGIN ?? "http://localhost:3000";

const BROWSER = "sbx_sso", LINK = "sbx_link", BROWSER_PATH = "/api/auth/sso", TEN_MINUTES = 10 * 60_000;
const cookie = (path: string): CookieOptions => ({ httpOnly: true, sameSite: "lax", secure: process.env.COOKIE_SECURE === "true", path, maxAge: TEN_MINUTES });
const jar = (req: Request, name: string) => { const v = (req.cookies as Record<string, unknown> | undefined)?.[name]; return typeof v === "string" && /^[\w-]{20,100}$/.test(v) ? v : undefined; };
const client = (req: Request) => ({ ip: clientIp(req), userAgent: req.headers["user-agent"] });

/** Browser side of the one Sampledge account, which uses the SampGuard connection (docs/SAMPLEDGE-ACCOUNT.md). */
@Controller("auth/sso/sampguard")
export class SampGuardSsoController {
  constructor(private sg: SampGuardService, private prisma: PrismaService, private people: IdentityService) {}

  /** The value that ties a sign-in to this browser. Kept while one is under way, so several tabs can sign in at once. */
  private browser(req: Request, res: Response) {
    const v = jar(req, BROWSER) ?? newToken();
    res.cookie(BROWSER, v, cookie(BROWSER_PATH));
    return v;
  }

  @Public()
  @Get("start")
  async start(@Query() q: Record<string, unknown>, @Req() req: Request, @Res() res: Response) {
    rateLimit(`sso:${clientIp(req)}`, 30, 10 * 60_000);
    const one = (k: string) => (typeof q[k] === "string" ? (q[k] as string) : undefined);
    try {
      res.redirect(302, await this.sg.startSso({ remember: q.remember === "1", browser: this.browser(req, res), returnTo: ownPage(q.return), loginHint: one("login_hint"), provider: one("provider") }));
    } catch (e) {
      res.redirect(302, `${web()}/login?sso=unavailable`);
    }
  }

  @Public()
  @Get("callback")
  async callback(@Query() q: Record<string, string>, @Req() req: Request, @Res() res: Response) {
    const c = client(req), go = (path: string) => res.redirect(302, `${web()}${path}`);
    let id: Awaited<ReturnType<SampGuardService["completeSso"]>>;
    try {
      id = await this.sg.completeSso(q, jar(req, BROWSER));
    } catch (e) {
      const msg = (e as Error).message;
      await this.sg.logEntry("AUTH", "sso.callback", "FAILED", msg, undefined, c.ip);
      // Somebody's old link or another browser says nothing about the connection.
      if (!(e instanceof UnauthorizedException)) await this.prisma.sampGuardConfig.update({ where: { id: 1 }, data: { lastError: msg } }).catch(() => undefined);
      return go("/login?sso=failed");
    }
    await this.sg.markSsoSuccess();
    if (id.linkUserId) return go(`/app/account?sampledge=${await this.people.connect(id.linkUserId, id, c)}`);

    const r = await this.people.arrive(id, c).catch((e) => { if (isAnswer(e)) return { is: "blocked" as const }; throw e; });
    if (r.is === "in") {
      setSessionCookie(res, r.session.token, r.session.remember, r.session.maxAgeMs);
      const more = new URLSearchParams({ ...(id.returnTo ? { to: id.returnTo } : {}), ...(r.session.stage !== "FULL" ? { stage: r.session.stage } : {}) }).toString();
      return go(`/welcome${more ? `?${more}` : ""}`);
    }
    if (r.is === "blocked") return go("/login?sso=blocked");
    if (r.is === "ask") { res.cookie(LINK, r.token, cookie("/api/auth/sso")); return go("/login/connect"); }
    if ((await this.sg.config()).newAccounts === "off") {
      await this.sg.logEntry("AUTH", "sso.login", "REJECTED", "No SampBidX account for this Sampledge account", { sub: id.sub }, c.ip);
      return go("/login/no-access");
    }
    // Known to SampGuard but not to SampBidX: record a sign-up request for review instead of creating an account.
    if (id.email && !(await this.prisma.registration.findFirst({ where: { externalSubject: id.sub, status: { in: ["PENDING_APPROVAL", "PENDING_VERIFICATION"] } } }))) {
      await this.prisma.registration.create({ data: { ref: `REG-${Date.now().toString(36).toUpperCase()}${randomBytes(2).toString("hex").toUpperCase()}`, source: "SAMPGUARD", status: "PENDING_APPROVAL", requestedLevel: "super", email: id.email, name: id.name || id.email, externalSubject: id.sub, emailVerifiedAt: id.emailVerified ? new Date() : null, ip: c.ip } });
    }
    await this.sg.logEntry("AUTH", "sso.login", "REJECTED", "No SampBidX account for this SampGuard identity; sign-up request recorded", { sub: id.sub }, c.ip);
    return go("/login?sso=pending");
  }

  /** The page that asks once for the password of an account whose address was never confirmed. */
  @Public()
  @Get("pending")
  pending(@Req() req: Request) { return this.people.asked(jar(req, LINK)); }

  @Public()
  @Post("confirm")
  @HttpCode(200)
  async confirm(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    rateLimit(`sso-confirm:${clientIp(req)}`, 20, 10 * 60_000);
    const r = await this.people.confirm(jar(req, LINK), parse(z.object({ password: z.string().min(1).max(256) }), body).password, client(req));
    res.clearCookie(LINK, { path: "/api/auth/sso" });
    setSessionCookie(res, r.token, r.remember, r.maxAgeMs);
    return { stage: r.stage, returnTo: r.returnTo };
  }

  // My account: see, connect and disconnect the Sampledge account

  @Get("link")
  mine(@CurrentUser() u: AuthUser) { return this.people.mine(u); }

  @Post("link")
  @HttpCode(200)
  async link(@CurrentUser() u: AuthUser, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    if (u.isPlatform) throw new BadRequestException("Console Admins sign in with their own account only");
    return { url: await this.sg.startSso({ remember: false, browser: this.browser(req, res), linkUserId: u.id }) };
  }

  @Delete("link")
  unlink(@CurrentUser() u: AuthUser, @Req() req: Request) { return this.people.unlink(u, client(req)); }

  /** The identity server says that somebody signed out there. */
  @ServerToServer()
  @Post("backchannel-logout")
  @HttpCode(200)
  async backchannel(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    rateLimit(`sso-logout:${clientIp(req)}`, 600, 60_000);
    res.setHeader("cache-control", "no-store");
    await this.people.backchannel((body as { logout_token?: unknown } | null)?.logout_token);
    return {};
  }
}

/** SampGuard -> SampBidX event delivery (Sampledge website enquiries and registrations, account status). */
@Controller("integrations/sampguard")
export class SampGuardEventsController {
  constructor(private sg: SampGuardService) {}

  @ServerToServer()
  @Post("events")
  @HttpCode(202)
  async receive(@Req() req: Request & { rawBody?: Buffer }, @Headers() h: Record<string, string>) {
    const ip = clientIp(req);
    rateLimit(`sampguard-events:${ip}`, 600, 60_000);
    const secret = await this.sg.webhookSecret();
    if (!secret) { await this.sg.logEntry("API", "event.receive", "REJECTED", "Event received but no signing secret is configured", undefined, ip); throw new UnauthorizedException("SampGuard events are not configured in SampBidX"); }
    const raw = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));
    const v = verifySignature(h[HEADERS.timestamp], h[HEADERS.signature], raw, secret);
    if (v !== "ok") { await this.sg.logEntry("API", "event.receive", "REJECTED", `Signature check failed (${v})`, { eventId: h[HEADERS.eventId] }, ip); throw new UnauthorizedException(`Signature check failed: ${v}`); }
    const p = envelopeSchema.safeParse(req.body);
    if (!p.success) { await this.sg.logEntry("ERROR", "event.receive", "FAILED", "Body is not a valid event envelope", undefined, ip); throw new BadRequestException({ message: "Body must be { id, type, occurred_at, data }", code: "invalid_envelope" }); }
    if (h[HEADERS.eventId] && h[HEADERS.eventId] !== p.data.id) throw new BadRequestException({ message: "X-Samp-Event-Id must equal the body id", code: "id_mismatch" });
    try {
      const r = await this.sg.ingest(p.data, ip);
      return { received: true, id: p.data.id, duplicate: r.duplicate };
    } catch (e) {
      if (e instanceof BadRequestException) await this.sg.logEntry("ERROR", `event.${p.data.type}`, "FAILED", (e.getResponse() as { message?: string }).message, { eventId: p.data.id }, ip);
      throw e;
    }
  }
}

const configSchema = z.object({
  issuer: z.string().trim().max(300).optional(), clientId: z.string().trim().max(200).optional(), clientSecret: z.string().max(500).optional(),
  scopes: z.string().trim().max(200).optional(), ssoEnabled: z.boolean().optional(), outboundUrl: z.string().trim().max(300).optional().or(z.literal("")),
  buttons: z.array(z.object({ id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/), name: z.string().trim().min(1).max(40) })).max(12).optional(), newAccounts: z.enum(["off", "approval"]).optional(),
});

/** Console Admin: SampGuard connection and the incoming Sampledge records. */
@Platform()
@Controller("console/sampguard")
export class ConsoleSampGuardController {
  constructor(private sg: SampGuardService, private prisma: PrismaService, private audit: AuditService) {}

  @Get()
  async get() {
    const c = await this.sg.config();
    return {
      issuer: c.issuer, clientId: c.clientId, hasClientSecret: !!c.clientSecretEnc, scopes: c.scopes, ssoEnabled: c.ssoEnabled, buttons: this.sg.buttons(c), newAccounts: c.newAccounts, hasWebhookSecret: !!c.webhookSecretEnc,
      outboundUrl: c.outboundUrl, status: c.status, lastError: c.lastError, lastTestedAt: c.lastTestedAt, lastSsoAt: c.lastSsoAt, lastEventAt: c.lastEventAt, lastOutboundAt: c.lastOutboundAt,
      redirectUri: this.sg.redirectUri(), eventsUrl: this.sg.eventsUrl(), eventTypes: EVENT_TYPES,
      endpoints: c.discovery ? (({ authorization_endpoint, token_endpoint, jwks_uri, userinfo_endpoint, end_session_endpoint, revocation_endpoint }) => ({ authorization_endpoint, token_endpoint, jwks_uri, userinfo_endpoint, end_session_endpoint, revocation_endpoint }))(c.discovery as Record<string, string>) : null,
    };
  }

  @Put()
  async put(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(configSchema, body);
    if (b.issuer) await assertSafeBaseUrl(b.issuer);
    if (b.outboundUrl) await assertSafeBaseUrl(b.outboundUrl);
    if (b.scopes && !b.scopes.split(/\s+/).includes("openid")) throw new BadRequestException({ message: "Scopes must include openid", fields: [{ path: "scopes", message: "Add openid" }] });
    const c = await this.sg.config();
    const changedIdP = (b.issuer !== undefined && b.issuer.replace(/\/+$/, "") !== c.issuer) || (b.clientId !== undefined && b.clientId !== c.clientId) || !!b.clientSecret;
    const issuer = b.issuer !== undefined ? b.issuer.replace(/\/+$/, "") || null : c.issuer;
    const clientId = b.clientId !== undefined ? b.clientId || null : c.clientId;
    const hasSecret = !!b.clientSecret || !!c.clientSecretEnc;
    if (b.ssoEnabled && !(issuer && clientId && hasSecret)) throw new BadRequestException("Enter the issuer, client ID and client secret before switching sign-in on");
    await this.prisma.sampGuardConfig.update({
      where: { id: 1 },
      data: {
        issuer, clientId, ...(b.clientSecret ? { clientSecretEnc: encryptSecret(b.clientSecret) } : {}), scopes: b.scopes ?? c.scopes, ssoEnabled: b.ssoEnabled ?? c.ssoEnabled,
        ...(b.buttons ? { buttons: b.buttons } : {}), newAccounts: b.newAccounts ?? c.newAccounts,
        outboundUrl: b.outboundUrl !== undefined ? b.outboundUrl || null : c.outboundUrl, updatedById: u.id,
        // A new identity provider must be tested again before anything is reported as working.
        ...(changedIdP ? { status: issuer && clientId && hasSecret ? "CONFIGURED" : "NOT_CONFIGURED", discovery: Prisma.DbNull, lastError: null } : {}),
      },
    });
    await this.audit.log(u, "sampguard.configured", { tenantId: null, details: { issuer, clientId, ssoEnabled: b.ssoEnabled, buttons: b.buttons?.map((x) => x.id), newAccounts: b.newAccounts, secretChanged: !!b.clientSecret, outboundUrl: b.outboundUrl } });
    return this.get();
  }

  @Post("test")
  @HttpCode(200)
  test(@CurrentUser() u: AuthUser) { return this.sg.test(u.id); }

  /** Creates or replaces the event signing secret. Shown once. */
  @Post("webhook-secret")
  @HttpCode(200)
  async rotate(@CurrentUser() u: AuthUser) {
    const secret = `sgwh_${randomBytes(32).toString("base64url")}`;
    await this.prisma.sampGuardConfig.update({ where: { id: 1 }, data: { webhookSecretEnc: encryptSecret(secret) } });
    await this.audit.log(u, "sampguard.webhook_secret_rotated", { tenantId: null });
    return { secret, note: "Copy this now. It is stored encrypted and will not be shown again." };
  }

  @Get("summary")
  async summary() {
    const g = (where: Prisma.SampGuardEventWhereInput) => this.prisma.sampGuardEvent.count({ where });
    const [enquiries, registrations, pendingVerification, approved, rejected, failed, pendingSignups, outboxPending, outboxFailed, lastOk] = await Promise.all([
      g({ kind: "ENQUIRY" }), g({ kind: "REGISTRATION" }),
      g({ kind: "REGISTRATION", NOT: { data: { path: ["verification_status"], equals: "verified" } } }),
      g({ kind: "REGISTRATION", reviewStatus: "APPROVED" }), g({ kind: "REGISTRATION", reviewStatus: "REJECTED" }), g({ status: "FAILED" }),
      this.prisma.registration.count({ where: { status: "PENDING_APPROVAL" } }),
      this.prisma.sampGuardOutbox.count({ where: { status: "PENDING" } }), this.prisma.sampGuardOutbox.count({ where: { status: "FAILED" } }),
      this.prisma.sampGuardLog.findFirst({ where: { status: "SUCCESS" }, orderBy: { at: "desc" } }),
    ]);
    const failedLogs = await this.prisma.sampGuardLog.count({ where: { kind: "ERROR", at: { gt: new Date(Date.now() - 7 * 86400_000) } } });
    const c = await this.sg.config();
    return {
      connection: c.status, oidc: c.issuer && c.clientId && c.clientSecretEnc ? (c.status === "CONNECTED" ? "VERIFIED" : c.status === "DISCOVERY_OK" ? "DISCOVERY_OK" : c.status === "ERROR" ? "ERROR" : "SAVED") : "NOT_CONFIGURED",
      website: c.lastEventAt ? "RECEIVING" : c.webhookSecretEnc ? "AWAITING_FIRST_EVENT" : "NOT_CONFIGURED",
      enquiries, registrations, pendingVerification, approved, rejected, failedEvents: failed + failedLogs, pendingSignups, outboxPending, outboxFailed, lastSuccessAt: lastOk?.at ?? null,
    };
  }

  private where(q: Record<string, string | undefined>): Prisma.SampGuardEventWhereInput {
    const w: Prisma.SampGuardEventWhereInput = {};
    if (q.kind) w.kind = q.kind;
    if (q.review) w.reviewStatus = q.review;
    if (q.status) w.status = q.status;
    if (q.from || q.to) w.receivedAt = { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lte: new Date(`${q.to}T23:59:59.999Z`) } : {}) };
    if (q.q) { const s = q.q.slice(0, 100); w.OR = [{ email: { contains: s, mode: "insensitive" } }, { name: { contains: s, mode: "insensitive" } }, { company: { contains: s, mode: "insensitive" } }, { enquiryId: { contains: s } }, { registrationId: { contains: s } }]; }
    return w;
  }

  @Get("records")
  async records(@Query() q: Record<string, string>) {
    const page = Math.max(1, Number(q.page) || 1);
    const where = this.where(q);
    const [items, total] = await Promise.all([this.prisma.sampGuardEvent.findMany({ where, orderBy: { receivedAt: "desc" }, skip: (page - 1) * 25, take: 25 }), this.prisma.sampGuardEvent.count({ where })]);
    return { items, total, page, pageSize: 25 };
  }

  @Get("records.csv")
  async exportCsv(@Query() q: Record<string, string>, @Res() res: Response) {
    const rows = await this.prisma.sampGuardEvent.findMany({ where: this.where(q), orderBy: { receivedAt: "desc" }, take: 10_000 });
    const cell = (v: unknown) => { const s = v == null ? "" : String(v); const safe = /^[=+\-@]/.test(s) ? `'${s}` : s; return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };
    const head = ["Received", "Type", "Enquiry ID", "Registration ID", "Name", "Email", "Mobile", "Company", "Country", "Category / account type", "Product", "Registration status", "Verification status", "Review", "Processing", "Error"];
    const lines = rows.map((r) => { const d = r.data as Record<string, unknown>; return [r.receivedAt.toISOString(), r.type, r.enquiryId, r.registrationId, r.name, r.email, d.mobile, r.company, r.country, r.category, r.product, d.registration_status, d.verification_status, r.reviewStatus, r.status, r.error].map(cell).join(","); });
    res.setHeader("content-type", "text/csv; charset=utf-8");
    res.setHeader("content-disposition", `attachment; filename="sampguard-records-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send([head.join(","), ...lines].join("\n"));
  }

  @Get("records/:id")
  async record(@Param("id") id: string) {
    const r = await this.prisma.sampGuardEvent.findUnique({ where: { id } });
    if (!r) throw new NotFoundException("Record not found");
    const signup = r.signupId ? await this.prisma.registration.findUnique({ where: { id: r.signupId }, select: { id: true, ref: true, status: true } }) : null;
    return { ...r, signup };
  }

  @Patch("records/:id")
  async review(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ reviewStatus: z.enum(["NEW", "IN_REVIEW", "APPROVED", "REJECTED", "CLOSED"]), note: z.string().trim().max(1000).optional() }), body);
    const r = await this.prisma.sampGuardEvent.findUnique({ where: { id } });
    if (!r) throw new NotFoundException("Record not found");
    await this.prisma.sampGuardEvent.update({ where: { id }, data: { reviewStatus: b.reviewStatus, reviewNote: b.note ?? r.reviewNote, reviewedById: u.id, reviewedAt: new Date() } });
    await this.audit.log(u, "sampguard.record_reviewed", { tenantId: null, entityType: "sampguard_event", entityId: id, details: b });
    if (r.kind === "REGISTRATION" && (b.reviewStatus === "APPROVED" || b.reviewStatus === "REJECTED")) await this.sg.enqueue("sampbidx.registration.decided", { registration_id: r.registrationId, decision: b.reviewStatus.toLowerCase(), note: b.note ?? null });
    return { ok: true };
  }

  /** Turns a Sampledge registration into a SampBidX workspace request for the normal approval flow. No account is created here. */
  @Post("records/:id/signup-request")
  @HttpCode(200)
  async toSignup(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const r = await this.prisma.sampGuardEvent.findUnique({ where: { id } });
    if (!r || r.kind !== "REGISTRATION" || !r.email) throw new BadRequestException("Only registrations with an email can become a workspace request");
    if (r.signupId) throw new BadRequestException("A workspace request already exists for this registration");
    if (await this.prisma.user.findUnique({ where: { email: r.email } })) throw new BadRequestException("A SampBidX account already uses this email");
    const d = r.data as Record<string, string | null>;
    const reg = await this.prisma.registration.create({ data: { ref: `REG-${Date.now().toString(36).toUpperCase()}${randomBytes(2).toString("hex").toUpperCase()}`, source: "SAMPLEDGE", status: "PENDING_APPROVAL", requestedLevel: "super", email: r.email, name: r.name ?? r.email, phone: d.mobile ?? null, companyName: r.company, country: r.country, data: d as object, externalId: r.registrationId, externalSubject: d.sub ?? null, emailVerifiedAt: d.verification_status === "verified" ? new Date() : null } });
    await this.prisma.sampGuardEvent.update({ where: { id }, data: { signupId: reg.id, reviewStatus: "IN_REVIEW", reviewedById: u.id, reviewedAt: new Date() } });
    await this.audit.log(u, "sampguard.signup_request_created", { tenantId: null, entityType: "registration", entityId: reg.id, details: { registrationId: r.registrationId } });
    return { id: reg.id, ref: reg.ref };
  }

  @Get("logs")
  async logs(@Query("kind") kind?: string, @Query("q") q?: string, @Query("page") pageRaw?: string) {
    const page = Math.max(1, Number(pageRaw) || 1);
    const where: Prisma.SampGuardLogWhereInput = { ...(kind ? { kind } : {}), ...(q ? { OR: [{ action: { contains: q.slice(0, 80) } }, { message: { contains: q.slice(0, 80), mode: "insensitive" } }] } : {}) };
    const [items, total] = await Promise.all([this.prisma.sampGuardLog.findMany({ where, orderBy: { at: "desc" }, skip: (page - 1) * 50, take: 50 }), this.prisma.sampGuardLog.count({ where })]);
    return { items, total, page, pageSize: 50 };
  }

  @Get("outbox")
  async outbox() {
    return this.prisma.sampGuardOutbox.findMany({ orderBy: { createdAt: "desc" }, take: 50 });
  }

  @Post("outbox/deliver")
  @HttpCode(200)
  deliver() { return this.sg.deliverOutbox(); }
}
