import { BadRequestException, Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, Patch, Post, Query } from "@nestjs/common";
import type { OnboardingIntegration, Prisma } from "@prisma/client";
import { createHmac, randomBytes } from "crypto";
import { autoMapField, categoryFor, developerBrief, frDocCategory, frField, isExtra, applyProfileRules, asText, mapAnswers, FR_SIGNATURE_HEADER, HUB_CATEGORIES, hubFields, KEEP_EXTRA, sampleSubmission, type HubAuthMode, type HubProvider, type OnboardingKind } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser } from "../common/decorators";
import type { AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { decryptSecret, encryptSecret } from "../common/crypto";
import { rateLimit } from "../common/ratelimit";
import { featureFor, HubService, unseal, type PullConfig } from "./hub.service";
import { HooksService } from "./hooks.controller";
import { checkPullUrl } from "./safe-fetch";

const FORBIDDEN_HEADERS = /^(host|content-.*|transfer-encoding|connection|cookie|x-forwarded-.*|expect|upgrade)$/i;
const header = z.string().trim().regex(/^[A-Za-z0-9-]{2,60}$/, "Letters, numbers and hyphens only").refine((h) => !FORBIDDEN_HEADERS.test(h), "This header cannot be used");
const formUrl = z.string().trim().max(500).refine((v) => !v || /^https?:\/\/\S+$/.test(v), "Enter a full web address").nullable().optional();
const authMode = z.enum(["HMAC_TIMESTAMP", "HMAC_BODY", "TOKEN"]);
/** Only the start of an address counts: https://www.example.com. "null" is what browsers send for a form opened as a file. */
const browserOrigin = z.string().trim().transform((v, ctx) => { if (v === "null") return v; try { const x = new URL(v); if (x.protocol === "https:" || x.hostname === "localhost" || x.hostname === "127.0.0.1") return x.origin.toLowerCase(); } catch { /* below */ } ctx.addIssue({ code: "custom", message: "Enter the website as https://www.example.com" }); return z.NEVER; });
/** Rules for single fields: mandatory, default, date order, country of phone numbers, words of lists. */
export const mapRules = z.record(z.string().max(60), z.object({ required: z.boolean().optional(), default: z.string().trim().max(500).optional(), dates: z.enum(["DMY", "MDY"]).optional(), phoneCountry: z.string().regex(/^[A-Z]{2}$/).optional(), values: z.record(z.string().max(200), z.string().max(200)).optional() }));
const newSecret = () => `obs_${randomBytes(32).toString("hex")}`;

/** Form settings and Logs. Everything here needs the permission to manage connections. */
@Controller("onboarding")
export class HubConnectionsController {
  constructor(private prisma: PrismaService, private audit: AuditService, private hub: HubService, private hooks: HooksService) {}

  private open(u: AuthUser, side: string) { const kind = this.hub.side(side); this.hub.needManage(u, kind); return kind; }
  private async find(u: AuthUser, kind: OnboardingKind, id: string) {
    const i = await this.prisma.onboardingIntegration.findFirst({ where: { id, tenantId: u.tenantId as string, kind, deletedAt: null } });
    if (!i) throw new NotFoundException("Connection not found");
    return i;
  }
  private url(id: string) { return `${process.env.PUBLIC_API_URL ?? `${process.env.WEB_ORIGIN ?? "http://localhost:3000"}/api`}/v1/hooks/onboarding/${id}`; }
  private browserUrl(kind: OnboardingKind, token: string) { return this.url(`${kind === "CLIENT" ? "client" : "vendor"}-form/${token}`); }
  /** What the browser may see: never the secret or the pull key. */
  private show(i: OnboardingIntegration) {
    const { secretEnc: _s, browserToken, pull, tenantId: _t, deletedAt: _d, ...rest } = i;
    const { keyEnc: _k, ...p } = pull as PullConfig;
    const kind = i.kind as OnboardingKind, url = this.url(i.id);
    return {
      ...rest, url, browserUrl: browserToken ? this.browserUrl(kind, browserToken) : null, pull: p, brief: developerBrief({ kind, provider: i.provider as HubProvider, authMode: i.authMode as HubAuthMode, header: i.signatureHeader, url }),
      seenPaths: (i.seenPaths as unknown as { path: string; label: string }[]).map((x) => ({ ...x, suggested: i.autoMap ? frField(kind, x.path) ?? autoMapField(x.path, x.label, kind) : null })),
      fileFields: i.seenFileFields.map((f) => ({ field: f, suggested: frDocCategory(f) ?? categoryFor(f, "") })),
    };
  }

  @Get(":side/connections")
  async list(@CurrentUser() u: AuthUser, @Param("side") side: string) {
    const kind = this.open(u, side);
    return (await this.prisma.onboardingIntegration.findMany({ where: { tenantId: u.tenantId as string, kind, deletedAt: null }, orderBy: { createdAt: "asc" } })).map((i) => this.show(i));
  }

  @Post(":side/connections")
  async create(@CurrentUser() u: AuthUser, @Param("side") side: string, @Body() body: unknown) {
    const kind = this.open(u, side);
    const b = parse(z.object({ name: z.string().trim().min(2, "Enter a name").max(120), formUrl, provider: z.enum(["FR_PORTAL", "GENERIC"]), authMode: authMode.default("HMAC_TIMESTAMP"), signatureHeader: header.optional() }), body);
    if ((await this.prisma.onboardingIntegration.count({ where: { tenantId: u.tenantId as string, kind, deletedAt: null } })) >= 20) throw new BadRequestException("At most 20 connections per side");
    const secret = newSecret();
    const portal = b.provider === "FR_PORTAL";
    const i = await this.prisma.onboardingIntegration.create({ data: {
      tenantId: u.tenantId as string, kind, name: b.name, formUrl: b.formUrl || null, provider: b.provider, authMode: portal ? "HMAC_TIMESTAMP" : b.authMode,
      signatureHeader: portal ? FR_SIGNATURE_HEADER : b.signatureHeader ?? (b.authMode === "TOKEN" ? "Authorization" : "X-Onboarding-Signature"), secretEnc: encryptSecret(secret), secretLast4: secret.slice(-4), createdById: u.id,
    } });
    await this.audit.log(u, "onboarding.connection_created", { entityType: "OnboardingIntegration", entityId: i.id, details: { kind, name: i.name, provider: i.provider } });
    return { ...this.show(i), secret };
  }

  @Patch(":side/connections/:id")
  async update(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string, @Body() body: unknown) {
    const kind = this.open(u, side), i = await this.find(u, kind, id);
    const b = parse(z.object({
      name: z.string().trim().min(2).max(120).optional(), formUrl, enabled: z.boolean().optional(), authMode: authMode.optional(), signatureHeader: header.optional(), autoMap: z.boolean().optional(),
      fieldMap: z.record(z.string().max(500), z.string().max(120)).optional(), fieldRules: mapRules.optional(), browserOrigins: z.array(browserOrigin).max(20).optional(), docMap: z.record(z.string().max(120), z.string().max(40)).optional(),
      pull: z.object({ enabled: z.boolean(), url: z.string().trim().max(1000), keyHeader: header.or(z.literal("")).optional(), key: z.string().max(2000).optional(), clearKey: z.boolean().optional(), itemsPath: z.string().trim().max(200).optional(), idPath: z.string().trim().max(200).optional(), intervalMinutes: z.number().int().min(5, "5 minutes or more").max(1440, "1440 minutes (one day) or less") }).optional(),
    }), body);
    if (i.provider === "FR_PORTAL" && (b.authMode || b.signatureHeader)) throw new BadRequestException("The portal's signature method is fixed");
    const keys = new Set([KEEP_EXTRA, ...hubFields(kind).map((f) => f.key)]), cats = new Set<string>(HUB_CATEGORIES.map((c) => c.key));
    const wrong = Object.values(b.fieldMap ?? {}).find((v) => !keys.has(v) && !isExtra(v)) ?? Object.keys(b.fieldRules ?? {}).find((k) => !keys.has(k)) ?? Object.values(b.docMap ?? {}).find((v) => !cats.has(v));
    if (wrong) throw new BadRequestException(`Unknown mapping target "${wrong}"`);
    const data: Prisma.OnboardingIntegrationUpdateInput = { name: b.name, formUrl: b.formUrl === undefined ? undefined : b.formUrl || null, enabled: b.enabled, authMode: b.authMode, signatureHeader: b.signatureHeader, autoMap: b.autoMap, fieldMap: b.fieldMap, fieldRules: b.fieldRules as object | undefined, docMap: b.docMap, browserOrigins: b.browserOrigins ? [...new Set(b.browserOrigins)] : undefined };
    if (b.pull) {
      const { key, clearKey, ...p } = b.pull;
      if (p.enabled || p.url) checkPullUrl(p.url);
      const old = i.pull as PullConfig;
      // A stored key is never sent to another server than the one it was entered for
      const sameHost = !!old.url && !!p.url && new URL(old.url).host === new URL(p.url).host;
      const kept = !clearKey && sameHost ? { keyEnc: old.keyEnc, keyLast4: old.keyLast4 } : {};
      data.pull = { lastRunAt: old.lastRunAt, lastResult: old.lastResult, ...kept, ...p, ...(key ? { keyEnc: encryptSecret(key), keyLast4: key.slice(-4) } : {}) } as object;
    }
    const up = await this.prisma.onboardingIntegration.update({ where: { id }, data });
    await this.audit.log(u, "onboarding.connection_updated", { entityType: "OnboardingIntegration", entityId: id, details: { fields: Object.keys(b), ...(b.enabled !== undefined ? { enabled: b.enabled } : {}) } });
    return this.show(up);
  }

  @Post(":side/connections/:id/rotate-secret")
  async rotate(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string) {
    const kind = this.open(u, side);
    await this.find(u, kind, id);
    const secret = newSecret();
    await this.prisma.onboardingIntegration.update({ where: { id }, data: { secretEnc: encryptSecret(secret), secretLast4: secret.slice(-4) } });
    await this.audit.log(u, "onboarding.secret_rotated", { entityType: "OnboardingIntegration", entityId: id });
    return { secret };
  }

  /** Lets the form send straight from the visitor's browser. Calling it again makes a new address; the old one stops working. */
  @Post(":side/connections/:id/browser")
  @HttpCode(200)
  async browser(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string, @Body() body: unknown) {
    const kind = this.open(u, side), i = await this.find(u, kind, id);
    const b = parse(z.object({ enabled: z.boolean(), origins: z.array(browserOrigin).max(20).optional() }), body), origins = [...new Set(b.origins ?? i.browserOrigins)];
    if (b.enabled && !origins.length) throw new BadRequestException({ message: "Enter the website the form is on", fields: [{ path: "origins", message: "Required" }] });
    const up = await this.prisma.onboardingIntegration.update({ where: { id }, data: { browserToken: b.enabled ? randomBytes(30).toString("base64url") : null, browserOrigins: origins } });
    await this.audit.log(u, b.enabled ? "onboarding.browser_address_created" : "onboarding.browser_address_removed", { entityType: "OnboardingIntegration", entityId: id, details: { origins } });
    return this.show(up);
  }

  /** What the last submission, or a sample, becomes with the mapping on the screen. Nothing is stored. */
  @Post(":side/connections/:id/preview")
  @HttpCode(200)
  async preview(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string, @Body() body: unknown) {
    const kind = this.open(u, side), i = await this.find(u, kind, id);
    const b = parse(z.object({ fieldMap: z.record(z.string().max(500), z.string().max(120)).default({}), fieldRules: mapRules.default({}), autoMap: z.boolean().default(true) }), body);
    const last = await this.prisma.onboardingSubmission.findFirst({ where: { tenantId: i.tenantId, kind, integrationId: id, originalEnc: { not: null } }, orderBy: { receivedAt: "desc" } });
    const sample = last ? (unseal<Record<string, unknown>>(last.originalEnc, {})) : sampleSubmission(kind);
    const p = this.hub.prepare(kind, sample), m = mapAnswers(kind, p.answers, { ...p.map, ...b.fieldMap }, b.autoMap), r = applyProfileRules(m.profile, b.fieldRules);
    const reveal = u.access[featureFor(kind)]?.level === "full";
    return { from: last ? last.ref : null, fields: hubFields(kind).filter((f) => r.profile[f.key] !== undefined).map((f) => ({ key: f.key, label: f.label, value: asText(this.hub.maskField(f.key, r.profile[f.key], reveal)) })), extra: this.hub.showAnswers(kind, m.extra, reveal).map((a) => ({ path: a.path, label: a.label, value: asText(a.value) })), problems: r.problems };
  }

  /** Stops the connection. Everything it received stays. */
  @Delete(":side/connections/:id")
  async remove(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string) {
    const kind = this.open(u, side);
    await this.find(u, kind, id);
    await this.prisma.onboardingIntegration.update({ where: { id }, data: { deletedAt: new Date(), enabled: false, pull: {}, browserToken: null } });
    await this.audit.log(u, "onboarding.connection_deleted", { entityType: "OnboardingIntegration", entityId: id });
    return { ok: true };
  }

  /** Sends a signed sample through the same checks as a real delivery. It is logged as a test and not stored. */
  @Post(":side/connections/:id/test")
  @HttpCode(200)
  async test(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string) {
    const kind = this.open(u, side), i = await this.find(u, kind, id);
    if (!i.enabled) throw new BadRequestException("Resume the connection first");
    const { files: _files, ...sample } = sampleSubmission(kind, kind === "CLIENT" ? "FR-MSA-TEST" : "FR-VEN-TEST");
    const raw = Buffer.from(JSON.stringify({ ...sample, test: true })), secret = decryptSecret(i.secretEnc), t = Math.floor(Date.now() / 1000);
    const proof = i.authMode === "TOKEN" ? secret : i.authMode === "HMAC_BODY" ? `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}` : `t=${t},v1=${createHmac("sha256", secret).update(`${t}.`).update(raw).digest("hex")}`;
    const r = await this.hooks.receive(i, raw, { [i.signatureHeader.toLowerCase()]: proof }, "application/json");
    return { ok: r.status === 200, status: r.status, message: r.body.message ?? null };
  }

  @Post(":side/connections/:id/pull")
  @HttpCode(200)
  async pull(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string) {
    const kind = this.open(u, side), i = await this.find(u, kind, id);
    rateLimit(`onboarding-pull:${id}`, 10, 60_000);
    return this.hub.pull(i);
  }

  /** Past submissions from a JSON file, such as the Frequent Research website's "Download JSON". */
  @Post(":side/import")
  @HttpCode(200)
  async import(@CurrentUser() u: AuthUser, @Param("side") side: string, @Body() body: unknown) {
    const kind = this.open(u, side);
    const b = parse(z.object({ json: z.unknown(), connectionId: z.string().uuid().nullable().optional() }), body);
    const i = b.connectionId ? await this.find(u, kind, b.connectionId) : null;
    const list = this.hub.items(b.json);
    if (!list.length) throw new BadRequestException("The file has no submissions");
    if (list.length > 2000) throw new BadRequestException("Import at most 2,000 submissions at a time");
    const r = await this.hub.storeMany({ tenantId: u.tenantId as string, kind }, i, list, "import");
    await this.audit.log(u, "onboarding.imported", { entityType: "OnboardingSubmission", details: { side, total: r.total, added: r.added, updated: r.updated } });
    return r;
  }

  @Get(":side/logs")
  async logs(@CurrentUser() u: AuthUser, @Param("side") side: string, @Query("state") state?: string, @Query("page") page = "1") {
    const kind = this.open(u, side), n = Math.max(1, Number(page) || 1), PAGE = 25;
    const where = { tenantId: u.tenantId as string, kind, ...(state ? { state } : {}) };
    const [total, rows] = await Promise.all([this.prisma.onboardingDelivery.count({ where }), this.prisma.onboardingDelivery.findMany({ where, orderBy: [{ receivedAt: "desc" }, { id: "asc" }], skip: (n - 1) * PAGE, take: PAGE, omit: { payloadEnc: true } })]);
    const kept = new Set((await this.prisma.onboardingDelivery.findMany({ where: { id: { in: rows.filter((r) => r.state === "FAILED").map((r) => r.id) }, payloadEnc: { not: null } }, select: { id: true } })).map((r) => r.id));
    const names = new Map((await this.prisma.onboardingIntegration.findMany({ where: { tenantId: u.tenantId as string, kind }, select: { id: true, name: true } })).map((i) => [i.id, i.name]));
    return { total, page: n, pages: Math.max(1, Math.ceil(total / PAGE)), items: rows.map(({ tenantId: _t, ...r }) => ({ ...r, connection: r.integrationId ? names.get(r.integrationId) ?? null : null, canRetry: kept.has(r.id) })) };
  }

  @Post(":side/logs/:id/retry")
  @HttpCode(200)
  async retry(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string) {
    const kind = this.open(u, side);
    const d = await this.prisma.onboardingDelivery.findFirst({ where: { id, tenantId: u.tenantId as string, kind }, select: { id: true } });
    if (!d) throw new NotFoundException("Delivery not found");
    const r = (await this.hub.retry(id)).delivery;
    await this.audit.log(u, "onboarding.delivery_retried", { entityType: "OnboardingDelivery", entityId: id, details: { state: r.state } });
    return { state: r.state, error: r.error };
  }
}
