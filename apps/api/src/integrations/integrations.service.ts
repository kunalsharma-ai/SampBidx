import { isClosed } from "../common/organisation";
import { syncPayments } from "../performance/credit";
import { backgroundJobs } from "../common/jobs";
import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { lookup } from "dns/promises";
import { isIP } from "net";
import { createHash, randomUUID } from "crypto";
import type { IntegrationConnection, Prisma } from "@prisma/client";
import { readClient, projectState, joinBaseUrl, describeApiError, LEGACY_ENDPOINT_PATHS, providerByKey, type FieldMap, type MapRules, type ProviderKey } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { can, type AuthUser } from "../common/context";
import { bidWhere, rfqWhere } from "../common/scope";
import { CatalogService } from "../common/catalog.service";
import { decryptSecret } from "../common/crypto";
import { NotifyService } from "../notifications/notify.service";
import { SendersService } from "../performance/senders.service";
import { ClientIntakeService, type CompanyIndex } from "../directory/client-intake.service";
import { nextTry, RfqIntakeService, type IntakeResult, type IntakeRules } from "./rfq-intake.service";

export class IntegrationError extends Error {
  constructor(message: string, public retryable = true, public httpStatus?: number) { super(message); }
}

const PRIVATE = [/^10\./, /^127\./, /^169\.254\./, /^172\.(1[6-9]|2\d|3[01])\./, /^192\.168\./, /^0\./, /^::1$/, /^f[cd][0-9a-f]{2}:/i, /^fe80:/i, /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./];

/** Checks a base URL before SampBidx calls it: HTTPS only and no internal addresses (prevents SSRF). */
export async function assertSafeBaseUrl(raw: string) {
  let url: URL;
  try { url = new URL(raw); } catch { throw new BadRequestException({ message: "Enter a valid base URL", fields: [{ path: "baseUrl", message: "Not a valid URL" }] }); }
  const insecureOk = process.env.INTEGRATIONS_ALLOW_HTTP === "true";
  if (url.protocol !== "https:" && !(insecureOk && url.protocol === "http:")) throw new BadRequestException({ message: "The base URL must use https://", fields: [{ path: "baseUrl", message: "Use https://" }] });
  if (url.username || url.password) throw new BadRequestException("Do not put credentials in the URL. Use the authentication fields.");
  if (process.env.INTEGRATIONS_ALLOW_PRIVATE === "true") return url;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addrs = isIP(host) ? [host] : (await lookup(host, { all: true }).catch(() => [])).map((a) => a.address);
  if (!addrs.length) throw new BadRequestException({ message: `The host ${host} could not be found`, fields: [{ path: "baseUrl", message: "Host not found" }] });
  if (host === "localhost" || addrs.some((a) => PRIVATE.some((r) => r.test(a)))) throw new BadRequestException("Internal network addresses are not allowed for integrations");
  return url;
}

export interface SamptrekExtra { projectName?: string; description?: string; startDate?: string; expectedCompletion?: string; location?: string; documentUrls?: string[] }

export interface SampforceUpsert { id?: string; created?: boolean; matched_by?: string; filled?: string[]; kept?: { field: string; sampforce: unknown; sampbidx: unknown }[]; contacts_added?: number }
export interface CallMeta { status?: number; replayed?: boolean; rateLimit?: { limit: number; remaining: number } | null }

export type ChatRecordType = "bid" | "rfq" | "client";
/** The user sync answers within this time, well under the usual 60 second limit of a web server. */
const SYNC_BUDGET_MS = 40_000;
const SYNC_SPACING_MS = 110;

/** Where the next sync of one kind starts, and when the last one finished */
type SyncPoint = { since: string; done: string };
type Creds = { apiKey?: string; token?: string; username?: string; password?: string; clientId?: string; clientSecret?: string; scope?: string };

/** What people read in a notification */
const ACTION_WORDS: Record<string, string> = { health_check: "the automatic connection check", push_won_bid: "sending a won bid", push_status: "sending a bid status", sync: "the synchronization", sync_users: "sending people" };

/** What a synchronization did, in words: "9 new, 2 updated". */
const syncSentence = (summary: object) => Object.entries(summary).filter(([, n]) => typeof n === "number" && n > 0).map(([k, n]) => `${n} ${({ created: "new", duplicates: "possible duplicates" } as Record<string, string>)[k] ?? k}`).join(", ") || "Nothing had changed";

@Injectable()
export class IntegrationsService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("Integrations");
  private timer: NodeJS.Timeout | null = null;
  constructor(private prisma: PrismaService, private audit: AuditService, private catalog: CatalogService, private notify: NotifyService, private intake: ClientIntakeService, private rfqs: RfqIntakeService, private senders: SendersService) {}

  onModuleInit() {
    if (!backgroundJobs()) return;
    this.timer = setInterval(() => { this.autoSync().catch((e) => this.log.warn(String(e))); }, 5 * 60_000);
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  async allocated(tenantId: string, provider: ProviderKey) {
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, include: { plan: true } });
    const feats = await this.catalog.features();
    const f = feats.find((x) => x.key === provider);
    return !isClosed(t.status) && !!f && f.enabled && this.catalog.allocation(t).includes(provider);
  }

  conn(tenantId: string, provider: ProviderKey) {
    return this.prisma.integrationConnection.findUnique({ where: { tenantId_provider: { tenantId, provider } } });
  }

  /** Access tokens stay in memory only and are renewed a minute before they run out. */
  private tokens = new Map<string, { value: string; until: number }>();
  private async accessToken(c: IntegrationConnection, creds: Creds, fresh = false): Promise<string> {
    const key = createHash("sha256").update(`${c.id}|${c.baseUrl}|${c.credentialsEnc}`).digest("hex");
    const known = this.tokens.get(key);
    if (known && !fresh && known.until > Date.now()) return known.value;
    this.tokens.delete(key);
    const def = providerByKey(c.provider)!;
    const path = (c.endpoints as Record<string, string>).token ?? def.endpoints.find((e) => e.key === "token")?.path ?? "/oauth/token";
    const url = new URL(joinBaseUrl(c.baseUrl!, path));
    if (url.origin !== new URL(c.baseUrl!).origin) throw new IntegrationError("Endpoint path must stay on the configured base URL", false);
    await assertSafeBaseUrl(url.origin);
    const res = await fetch(url, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(15_000),
      headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "SampBidx-Integration/1.0", Authorization: `Basic ${Buffer.from(`${encodeURIComponent(creds.clientId ?? "")}:${encodeURIComponent(creds.clientSecret ?? "")}`).toString("base64")}` },
      body: new URLSearchParams({ grant_type: "client_credentials", ...(creds.scope ? { scope: creds.scope } : {}) }).toString(),
    });
    const text = await res.text();
    if (!res.ok) throw new IntegrationError(`${def.name} refused the sign-in for an access token (HTTP ${res.status}): ${describeApiError(res.status, text).message}`, res.status >= 500 || res.status === 429, res.status);
    let data: { access_token?: unknown; expires_in?: unknown } | null = null;
    try { data = JSON.parse(text); } catch { /* handled below */ }
    if (typeof data?.access_token !== "string" || !data.access_token) throw new IntegrationError(`${def.name} answered the sign-in without an access token`, false, res.status);
    const life = Number(data.expires_in) > 0 ? Number(data.expires_in) : 300;
    this.tokens.set(key, { value: data.access_token, until: Date.now() + Math.max(life - 60, life / 2) * 1000 });
    return data.access_token;
  }

  /**
   * One HTTP call to the provider. Every call is written to the integration log.
   * `bearer` replaces the stored credentials for this one call.
   * `expect` lists HTTP errors that are a normal answer (such as "no such person"): they are thrown but not reported as a failure.
   */
  async call(c: IntegrationConnection, endpointKey: string, opts: { body?: unknown; params?: Record<string, string>; query?: Record<string, string>; idempotencyKey?: string; action?: string; entity?: { type: string; id: string }; log?: boolean; meta?: CallMeta; expect?: number[]; retryable?: boolean; bearer?: string; quiet?: boolean } = {}) {
    const def = providerByKey(c.provider);
    const ep = def?.endpoints.find((e) => e.key === endpointKey);
    if (!def || !ep || !c.baseUrl) throw new IntegrationError("Integration is not configured", false);
    const stored = (c.endpoints as Record<string, string>)[endpointKey];
    // Connections saved before the partner published its API keep working: an untouched old default becomes the new default.
    const tpl = stored && stored !== LEGACY_ENDPOINT_PATHS[c.provider]?.[endpointKey] ? stored : ep.path;
    const path = tpl.replace(/\{(\w+)\}/g, (_, k) => encodeURIComponent(opts.params?.[k] ?? ""));
    const url = new URL(joinBaseUrl(c.baseUrl, path));
    if (url.origin !== new URL(c.baseUrl).origin) throw new IntegrationError("Endpoint path must stay on the configured base URL", false);
    for (const [k, v] of Object.entries(opts.query ?? {})) url.searchParams.set(k, v);
    await assertSafeBaseUrl(url.origin);
    const headers: Record<string, string> = { Accept: "application/json", "User-Agent": "SampBidx-Integration/1.0", "X-Samp-Source": "sampbidx", "Idempotency-Key": opts.idempotencyKey ?? randomUUID() };
    const creds: Creds = c.credentialsEnc ? JSON.parse(decryptSecret(c.credentialsEnc)) : {};
    if (c.authType === "API_KEY" && creds.apiKey) headers["X-API-Key"] = creds.apiKey;
    if (c.authType === "BEARER" && creds.token) headers.Authorization = `Bearer ${creds.token}`;
    if (c.authType === "BASIC" && creds.username) headers.Authorization = `Basic ${Buffer.from(`${creds.username}:${creds.password ?? ""}`).toString("base64")}`;
    if (opts.bearer) headers.Authorization = `Bearer ${opts.bearer}`;
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";
    const action = opts.action ?? endpointKey;
    const started = Date.now();
    try {
      if (c.authType === "OAUTH2" && !opts.bearer) headers.Authorization = `Bearer ${await this.accessToken(c, creds)}`;
      let renewed = false;
      let res: Response | null = null, text = "";
      // 429: wait for Retry-After (up to 30 s) and try once more with the same Idempotency-Key; longer waits are reported, not slept through.
      for (let attempt = 0; attempt < 2; attempt++) {
        res = await fetch(url, { method: ep.method, headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined, redirect: "error", signal: AbortSignal.timeout(15_000) });
        text = await res.text();
        // A token can be withdrawn before it runs out: get a new one once.
        if (res.status === 401 && c.authType === "OAUTH2" && !opts.bearer && !renewed) { renewed = true; attempt--; headers.Authorization = `Bearer ${await this.accessToken(c, creds, true)}`; continue; }
        if (res.status !== 429 || attempt === 1) break;
        const wait = Number(res.headers.get("retry-after") ?? "60");
        if (!(wait >= 0 && wait <= 30)) break;
        await new Promise((r) => setTimeout(r, wait * 1000));
      }
      res = res!;
      if (opts.meta) {
        opts.meta.status = res.status;
        opts.meta.replayed = res.headers.get("idempotent-replayed") === "true";
        opts.meta.rateLimit = res.headers.get("x-ratelimit-limit") ? { limit: Number(res.headers.get("x-ratelimit-limit")), remaining: Number(res.headers.get("x-ratelimit-remaining")) } : null;
      }
      if (!res.ok) {
        const e = describeApiError(res.status, text);
        const wait = res.status === 429 ? ` Try again in ${res.headers.get("retry-after") ?? "a minute"} seconds.` : "";
        throw new IntegrationError(`${def.name} answered HTTP ${res.status}${e.code ? ` ${e.code}` : ""}: ${e.message}${wait}${e.requestId ? ` (request ${e.requestId})` : ""}`, res.status >= 500 || res.status === 429, res.status);
      }
      let data: unknown = null;
      try { data = text ? JSON.parse(text) : null; } catch { throw new IntegrationError(`${def.name} did not return JSON`, false, res.status); }
      const rl = opts.meta?.rateLimit;
      if (opts.log !== false) await this.writeLog(c, { direction: "OUTBOUND", action, status: "SUCCESS", entityType: opts.entity?.type, entityId: opts.entity?.id, message: `HTTP ${res.status} in ${Date.now() - started} ms${opts.meta?.replayed ? " (replayed by idempotency key)" : ""}${rl ? ` · rate limit ${rl.remaining}/${rl.limit} left` : ""}`, payload: { idempotencyKey: headers["Idempotency-Key"] } });
      return data;
    } catch (e) {
      const err = e instanceof IntegrationError ? e : new IntegrationError(e instanceof Error ? (e.name === "TimeoutError" ? `${def.name} did not answer within 15 seconds` : e.message) : String(e), true);
      if (err.httpStatus && opts.expect?.includes(err.httpStatus)) throw err;
      if (!opts.quiet) await this.writeLog(c, { direction: "OUTBOUND", action, status: "FAILED", entityType: opts.entity?.type, entityId: opts.entity?.id, message: err.message, retryable: err.retryable && opts.retryable !== false, payload: opts.body !== undefined ? ({ endpointKey, body: opts.body, idempotencyKey: headers["Idempotency-Key"] } as object) : ({ endpointKey, query: opts.query ?? {} } as object) });
      if (!opts.quiet) await this.failed(c, action, err.message, err.httpStatus);
      throw err;
    }
  }

  async writeLog(c: { tenantId: string; provider: string }, d: { direction: string; action: string; status: string; entityType?: string; entityId?: string; externalId?: string; message?: string; retryable?: boolean; payload?: Prisma.InputJsonValue }) {
    return this.prisma.integrationLog.create({ data: { tenantId: c.tenantId, provider: c.provider, ...d } });
  }

  private async failed(c: IntegrationConnection, action: string, message: string, code?: number) {
    // Refused credentials end the connection's good standing at once: it must not go on showing Connected
    await this.prisma.integrationConnection.update({ where: { id: c.id }, data: { lastError: message, lastFailureAt: new Date(), lastFailureCode: code ?? null, ...(code === 401 && c.status === "CONNECTED" ? { status: "ERROR" } : {}) } });
    // Whoever presses Test sees the answer on the screen
    if (action === "test_connection") return;
    const name = providerByKey(c.provider)?.name ?? c.provider;
    await this.notify.send(await this.notify.superAdmins(c.tenantId), { category: "integration_failure", type: "integration.failure", params: { provider: name, action: ACTION_WORDS[action] ?? action.replace(/_/g, " "), error: message.slice(0, 200) }, link: `/integrations/${c.provider}`, tenantId: c.tenantId });
  }

  /** Real test: calls the provider's health endpoint with the stored credentials. Connected only on HTTP 2xx. */
  async test(c: IntegrationConnection, quiet = false) {
    try {
      const h = (await this.call(c, "health", { action: "test_connection", quiet, ...(quiet ? { log: false } : {}) })) as Record<string, unknown> | null;
      let health: Record<string, unknown> | undefined;
      if (c.provider === "sampforce") {
        // SampForce's health check names itself and the organisation the key belongs to. Anything else is not SampForce.
        if (!h || h.status !== "ok" || h.service !== "SampForce") throw new IntegrationError("The address answered, but not as the SampForce SampBidx API (expected status ok and service SampForce)", false);
        const org = (h.organisation ?? {}) as { id?: string; name?: string }, key = (h.key ?? {}) as { name?: string; prefix?: string };
        health = { sandbox: h.sandbox === true, apiVersion: h.api_version ?? null, organisation: { id: org.id ?? null, name: org.name ?? null }, key: { name: key.name ?? null, prefix: key.prefix ?? null }, serverTime: h.server_time ?? null, checkedAt: new Date().toISOString() };
      }
      if (c.provider === "sampconnect") {
        // Its /me names the organisation and the module the key belongs to, so a page that merely answers, or a key of another application, never counts.
        if (!h || typeof h.tenantId !== "string" || !h.tenantId || typeof h.module !== "string") throw new IntegrationError("The address answered, but not as the SampConnect integration API", false);
        if (h.module !== "sampbidx") throw new IntegrationError(`This key belongs to ${str(h.moduleName) ?? h.module}. Create one for SampBidx in SampConnect, under Integrations, Sampledge modules, SampBidx`, false);
        const before = (c.options as { organisationId?: string }).organisationId;
        // Links and the confirmation that channels are private belong to one SampConnect organisation
        if (before && before !== h.tenantId) {
          await this.prisma.integrationUserLink.deleteMany({ where: { tenantId: c.tenantId, provider: c.provider } });
          c = { ...c, options: { ...(c.options as object), privateChats: false } };
        }
        c = { ...c, options: { ...(c.options as object), organisationId: h.tenantId } };
        health = { organisation: { id: h.tenantId, name: str(h.tenantName) }, checkedAt: new Date().toISOString() };
      }
      return this.prisma.integrationConnection.update({ where: { id: c.id }, data: { status: "CONNECTED", lastError: null, lastFailureCode: null, disconnectedAt: null, lastTestedAt: new Date(), ...(health ? { options: { ...(c.options as object), health } as object } : {}) } });
    } catch (e) {
      if (!quiet && e instanceof IntegrationError && !e.httpStatus) await this.writeLog(c, { direction: "OUTBOUND", action: "test_connection", status: "FAILED", message: e.message });
      return this.prisma.integrationConnection.update({ where: { id: c.id }, data: { status: "ERROR", lastError: (e as Error).message, lastFailureAt: new Date(), lastFailureCode: (e as IntegrationError).httpStatus ?? null, lastTestedAt: new Date() } });
    }
  }

  requireConnected(c: IntegrationConnection | null): asserts c is IntegrationConnection {
    if (!c || !c.baseUrl) throw new BadRequestException("This integration is awaiting configuration");
    if (!c.enabled) throw new BadRequestException("This integration is switched off");
    if (c.status !== "CONNECTED") throw new BadRequestException("Test the connection successfully before syncing");
  }

  // ---------------------------------------------------------------- SampForce
  /** Pulls RFQs, clients and profiles changed since the last sync. */
  async sampforcePull(tenantId: string, actorId: string | null, what: ("rfqs" | "clients" | "profiles")[] = ["clients", "profiles", "rfqs"]) {
    const c = await this.conn(tenantId, "sampforce");
    this.requireConnected(c);
    if (!this.rulesOf(c).clients) what = what.filter((k) => k === "rfqs");
    await this.beginSync(c.id);
    try { return await this.pullAll(tenantId, actorId, c, what); } finally { await this.prisma.integrationConnection.update({ where: { id: c.id }, data: { syncingSince: null } }); }
  }

  /** One synchronisation at a time. A run that was interrupted stops counting after half an hour. */
  private async beginSync(id: string) {
    const n = await this.prisma.integrationConnection.updateMany({ where: { id, OR: [{ syncingSince: null }, { syncingSince: { lt: new Date(Date.now() - 30 * 60_000) } }] }, data: { syncingSince: new Date() } });
    if (!n.count) throw new ConflictException("A synchronization is already running");
  }

  private async pullAll(tenantId: string, actorId: string | null, c: IntegrationConnection, what: ("rfqs" | "clients" | "profiles")[]) {
    const started = new Date();
    const summary: Record<IntakeResult, number> = { created: 0, updated: 0, unchanged: 0, duplicates: 0, conflicts: 0, deleted: 0, waiting: 0, failed: 0 };
    // Each kind has its own starting point, so reading only clients never skips requests. Saving the connection clears them: another key may belong to another organisation.
    const sync = { ...((c.options as { sync?: Record<string, SyncPoint> }).sync ?? {}) };
    let index: CompanyIndex | undefined;
    const listOf = (d: unknown) => (Array.isArray(d) ? d : Array.isArray((d as { data?: unknown[] })?.data) ? (d as { data: unknown[] }).data : []) as Record<string, unknown>[];
    for (const kind of what) {
      const since = sync[kind]?.since ?? "1970-01-01T00:00:00Z";
      if (kind !== "rfqs") index ??= await this.intake.index(tenantId);
      // Cursor pagination: keep the same updated_since and follow next_cursor until has_more is false.
      let cursor: string | null = null, pages = 0;
      do {
        const data = (await this.call(c, kind === "rfqs" ? "listRfqs" : kind === "clients" ? "listClients" : "listProfiles", { params: { since }, query: { limit: "500", ...(cursor ? { cursor } : {}) }, action: `pull_${kind}` })) as { next_cursor?: string | null; has_more?: boolean } | unknown[] | null;
        for (const item of listOf(data)) {
          try {
            const r = kind === "rfqs" ? await this.upsertRfq(tenantId, actorId, item, c, index) : await this.upsertCompany(tenantId, actorId, item, kind === "profiles", c, index);
            summary[r]++;
            if (kind === "rfqs" && r === "failed") await this.writeLog(c, { direction: "INBOUND", action: "pull_rfqs", status: "FAILED", externalId: String(item.id ?? ""), message: "The request could not become a bid. It waits under Incoming requests with the reason." });
          } catch (e) {
            summary.failed++;
            await this.writeLog(c, { direction: "INBOUND", action: `pull_${kind}`, status: "FAILED", externalId: String(item.id ?? ""), message: (e as Error).message, payload: item as Prisma.InputJsonValue, retryable: false });
          }
        }
        const page = !Array.isArray(data) && data ? data : null;
        cursor = page?.has_more && page.next_cursor ? String(page.next_cursor) : null;
        if (++pages >= 500 && cursor) throw new IntegrationError(`Stopped after ${pages} pages of ${kind}; run the sync again to continue`, true);
      } while (cursor);
      sync[kind] = { since: started.toISOString(), done: new Date().toISOString() };
    }
    const now = await this.prisma.integrationConnection.findUniqueOrThrow({ where: { id: c.id }, select: { options: true, baseUrl: true, credentialsEnc: true } });
    // Another address or key was saved while this ran: its own first sync has to read everything.
    const same = now.baseUrl === c.baseUrl && now.credentialsEnc === c.credentialsEnc;
    await this.prisma.integrationConnection.update({ where: { id: c.id }, data: { lastSyncAt: new Date(), ...(same ? { options: { ...(now.options as object), sync } as object } : {}) } });
    await this.writeLog(c, { direction: "INBOUND", action: "sync", status: summary.failed ? "FAILED" : "SUCCESS", message: syncSentence(summary) });
    return summary;
  }

  /** Says a failure once, when a working connection stops working. */
  async reportDown(c: IntegrationConnection, message: string) {
    await this.writeLog(c, { direction: "OUTBOUND", action: "health_check", status: "FAILED", message });
    await this.notify.send(await this.notify.superAdmins(c.tenantId), { category: "integration_failure", type: "integration.failure", params: { provider: providerByKey(c.provider)?.name ?? c.provider, action: ACTION_WORDS.health_check, error: message.slice(0, 200) }, link: `/integrations/${c.provider}`, tenantId: c.tenantId });
  }

  /** Create or update a client from SampForce. The rules are in ClientIntakeService: values people wrote here always stay. */
  async upsertCompany(tenantId: string, actorId: string | null, item: Record<string, unknown>, isProfile: boolean, c: IntegrationConnection | null, index?: CompanyIndex) {
    const m = (c?.mapping ?? {}) as { clientMap?: FieldMap; clientRules?: MapRules }, x = readClient(item, m.clientMap, m.clientRules);
    const bad = x.problems.filter((p) => p.blocking);
    if (bad.length) throw new Error(`${bad.map((p) => p.message).join(". ")}. Complete it in SampForce, or set a default in the field mapping.`);
    const r = await this.intake.fromSampforce(tenantId, actorId, x.item, isProfile, index, { extra: x.extra });
    if (r.companyId) await this.senders.client(tenantId, r.companyId, item, r.result === "created");
    return r.result;
  }

  /** How this organisation reads what SampForce sends. Connections from before these settings keep working as they did. */
  rulesOf(c: Pick<IntegrationConnection, "options" | "mapping"> | null): IntakeRules {
    const o = (c?.options ?? {}) as { autoRfqs?: boolean; clientSync?: boolean }, m = (c?.mapping ?? {}) as { rfqMap?: FieldMap; rfqRules?: MapRules };
    return { rfqMap: m.rfqMap ?? {}, rfqRules: m.rfqRules ?? {}, auto: o.autoRfqs ?? true, clients: o.clientSync ?? true };
  }

  async upsertRfq(tenantId: string, actorId: string | null, item: Record<string, unknown>, c: IntegrationConnection | null, index?: CompanyIndex): Promise<IntakeResult> {
    return (await this.rfqs.receive(tenantId, "SAMPFORCE", item, this.rulesOf(c), { actorId, index })).result;
  }

  /** Sends one SampBidx record to SampForce. Create-or-update; the Idempotency-Key is derived from the content, so a retry of the same send is answered once. */
  async sampforcePush(tenantId: string, kind: "client" | "profile" | "bid" | "document", id: string, visibility: { selling: boolean; statusOnly?: boolean }) {
    const c = await this.conn(tenantId, "sampforce");
    this.requireConnected(c);
    // The key follows the content we send, not the SampForce id we learn back, so a resend of the same data replays
    const idem = (body: Record<string, unknown>) => { const { external_id: _x, ...rest } = body; return `sbx-${kind}-${id}-${createHash("sha256").update(JSON.stringify(rest)).digest("hex").slice(0, 24)}`; };
    const meta: CallMeta = {};
    if (kind === "client" || kind === "profile") {
      const co = await this.prisma.company.findFirst({ where: { id, tenantId }, include: { contacts: true } });
      if (!co) throw new BadRequestException("Company not found");
      const cf = (co.customFields ?? {}) as Record<string, unknown>;
      const body = {
        sampbidx_id: co.id, external_id: co.externalSource === "SAMPFORCE" ? co.externalId : null, code: co.code, name: co.name, type: co.type, website: co.website, industry: co.industry, country: co.country,
        address: co.registeredAddress, billing_address: co.billingAddress, currency: co.currency, tax_id: co.taxId, registration_number: co.registrationNo, gstin: cf.gstin ?? null, pan: cf.pan ?? null,
        contacts: co.contacts.map((x) => ({ name: x.name, email: x.email, phone: x.phone, designation: x.designation })), ...(kind === "profile" ? { profile: co.profile } : {}),
      };
      const r = (await this.call(c, kind === "client" ? "pushClient" : "pushProfile", { body, idempotencyKey: idem(body), action: `push_${kind}`, entity: { type: "Company", id }, meta })) as SampforceUpsert | null;
      if (r?.id && co.externalId !== String(r.id)) await this.prisma.company.update({ where: { id }, data: { externalSource: "SAMPFORCE", externalId: String(r.id) } });
      const kept = Array.isArray(r?.kept) ? r!.kept : [];
      // SampForce never overwrites its own values; differences come back under "kept" so people can see them.
      if (kept.length) await this.writeLog(c, { direction: "OUTBOUND", action: `push_${kind}`, status: "KEPT", entityType: "Company", entityId: id, externalId: r?.id, message: `SampForce kept its own value for ${kept.map((k) => k.field).join(", ")}`, payload: { kept } as object });
      return { ok: true, externalId: r?.id ?? co.externalId, created: r?.created ?? null, matchedBy: r?.matched_by ?? null, filled: r?.filled ?? [], kept, contactsAdded: r?.contacts_added ?? 0, replayed: !!meta.replayed };
    }
    const bid = await this.prisma.bid.findFirst({ where: { id, tenantId }, include: { client: true, rfq: true } });
    if (!bid) throw new BadRequestException("Bid not found");
    const snap = bid.approvedSnapshot as { result?: { grandTotal?: string }; hash?: string } | null;
    if (kind === "document" && !snap) throw new BadRequestException("Only an approved quotation can be sent as a document");
    if (kind === "document" && !visibility.selling) throw new BadRequestException("Sending a quotation needs access to selling prices");
    const web = process.env.WEB_ORIGIN ?? "";
    const doc = kind === "document" ? await this.prisma.quoteDocument.findFirst({ where: { bidId: bid.id, ...(snap?.hash ? { snapshotHash: snap.hash } : {}) }, orderBy: { createdAt: "desc" } }) : null;
    const body = {
      sampbidx_bid_id: bid.id, ref: bid.ref, title: bid.title, status: bid.status, category: bid.category, currency: bid.currency,
      client: { sampbidx_id: bid.clientId, external_id: bid.client.externalSource === "SAMPFORCE" ? bid.client.externalId : null, name: bid.client.name },
      rfq: bid.rfq ? { ref: bid.rfq.ref, external_id: bid.rfq.externalSource === "SAMPFORCE" ? bid.rfq.externalId : null } : null,
      // Only client-facing values; costs and margins never leave SampBidx
      ...(visibility.statusOnly ? {} : { quoted_value: visibility.selling ? bid.quotedValue?.toString() ?? null : null, awarded_value: visibility.selling ? bid.awardedValue?.toString() ?? null : null }),
      ...(kind === "document" ? { document: { type: "quotation", reference: doc?.ref ?? null, approved_at: bid.approvedAt, total: snap?.result?.grandTotal ?? null, currency: bid.currency, url: doc ? `${web}/d/${encodeURIComponent(doc.ref)}` : `${web}/bids/${bid.id}` } } : {}),
    };
    const r = (await this.call(c, kind === "bid" ? "pushBid" : "pushDocument", { body, idempotencyKey: idem(body), action: `push_${kind}`, entity: { type: "Bid", id }, meta })) as { id?: string; created?: boolean; client_id?: string | null; rfq_id?: string | null; quotation_id?: string | null } | null;
    const unmatched = [r && r.client_id === null ? "client" : null, r && body.rfq && r.rfq_id === null ? "request" : null].filter(Boolean);
    if (unmatched.length) await this.writeLog(c, { direction: "OUTBOUND", action: `push_${kind}`, status: "WARNING", entityType: "Bid", entityId: id, externalId: r?.id, message: `Kept in SampForce, but no matching ${unmatched.join(" or ")} was found there. Send the client first, or sync requests.` });
    return { ok: true, externalId: r?.id ?? null, created: r?.created ?? null, clientLinked: r?.client_id != null, rfqLinked: r?.rfq_id != null, quotationId: r?.quotation_id ?? null, replayed: !!meta.replayed };
  }

  // ---------------------------------------------------------------- SampTrek
  /**
   * Called when a bid is won. The bid is listed for SampTrek and, unless the organisation asks for a release first, released by its rule:
   * won bids with an approved quotation go over by themselves. Without a connection it waits and goes over once there is one.
   */
  async onBidWon(tenantId: string, bidId: string) {
    if (!(await this.allocated(tenantId, "samptrek"))) return;
    const bid = await this.prisma.bid.findFirst({ where: { id: bidId, tenantId } });
    if (!bid) return;
    const c = await this.conn(tenantId, "samptrek"), o = (c?.options ?? {}) as { autoPushWonBids?: boolean; needsRelease?: boolean };
    const released = (o.autoPushWonBids ?? true) && !o.needsRelease && !!bid.approvedAt && !!c?.baseUrl;
    await this.prisma.projectTracking.upsert({ where: { tenantId_bidId: { tenantId, bidId } }, create: { tenantId, bidId, name: `${bid.ref} ${bid.title}`.slice(0, 200), currency: bid.currency, ...(released ? { releasedAt: new Date() } : {}) }, update: {} });
    if (released) await this.prisma.projectTracking.updateMany({ where: { tenantId, bidId, releasedAt: null }, data: { releasedAt: new Date() } });
    if (released && c?.status === "CONNECTED" && c.enabled) await this.samptrekPush(tenantId, bidId).catch(() => undefined);
  }

  /**
   * Creates the project in SampTrek, once. A project that exists is never created again: the row is claimed first, and the
   * Idempotency-Key belongs to the bid, so SampTrek recognises a repeat even when its first answer was lost.
   */
  async samptrekPush(tenantId: string, bidId: string, extra: SamptrekExtra = {}, o: { idempotencyKey?: string; byId?: string } = {}) {
    const c = await this.conn(tenantId, "samptrek");
    this.requireConnected(c);
    const bid = await this.prisma.bid.findFirst({ where: { id: bidId, tenantId }, include: { client: true, countries: true, rfq: true } });
    if (!bid) throw new BadRequestException("Bid not found");
    if (bid.archivedAt) throw new BadRequestException("Restore the bid from the archive first");
    if (!["won", "partially_won", "converted_to_project"].includes(bid.status)) throw new BadRequestException("Only won bids can be sent to SampTrek");
    const existing = await this.prisma.projectTracking.findUnique({ where: { tenantId_bidId: { tenantId, bidId } } });
    if (existing?.externalId) throw new ConflictException(`${bid.ref} is project ${existing.externalRef ?? existing.externalId} in SampTrek already. No second project was created.`);
    const owner = await this.prisma.user.findUnique({ where: { id: bid.ownerId }, select: { id: true, name: true, email: true } });
    const sent = { ...((existing?.sentData as SamptrekExtra) ?? {}), ...Object.fromEntries(Object.entries(extra).filter(([, v]) => v !== undefined && v !== "")) } as SamptrekExtra;
    const tracking = await this.prisma.projectTracking.upsert({ where: { tenantId_bidId: { tenantId, bidId } }, create: { tenantId, bidId, name: `${bid.ref} ${bid.title}`.slice(0, 200), currency: bid.currency }, update: {} });
    if (o.byId) await this.prisma.projectTracking.update({ where: { id: tracking.id }, data: { releasedById: o.byId, releasedAt: new Date() } });
    else if (!tracking.releasedAt) throw new BadRequestException(`${bid.ref} has not been released for SampTrek yet`);
    const idempotencyKey = o.idempotencyKey ?? `sbx-project-${bid.id}`, stale = new Date(Date.now() - 3 * 60_000);
    const claim = await this.prisma.projectTracking.updateMany({ where: { id: tracking.id, externalId: null, OR: [{ pushStatus: { not: "PUSHING" } }, { pushingSince: { lt: stale } }] }, data: { pushStatus: "PUSHING", pushingSince: new Date(), pushAttempts: { increment: 1 }, sentData: sent as object } });
    if (!claim.count) throw new ConflictException(`${bid.ref} is being sent to SampTrek at this moment`);
    const base = process.env.WEB_ORIGIN ?? "";
    const body = {
      sampbidx_bid_id: bid.id, bid_ref: bid.ref,
      rfq_id: bid.rfqId, rfq_ref: bid.rfq?.ref ?? null, rfq_external_id: bid.rfq?.externalSource === "SAMPFORCE" ? bid.rfq.externalId : null,
      client_id: bid.clientId, client_name: bid.client.name, client_external_id: bid.client.externalId,
      project_name: sent.projectName || bid.title, project_description: sent.description ?? null,
      awarded_contract_value: bid.awardedValue?.toString() ?? null, currency: bid.currency,
      project_start_date: sent.startDate ?? null, expected_completion_date: sent.expectedCompletion ?? null,
      project_owner: owner ? { sampbidx_user_id: owner.id, name: owner.name, email: owner.email } : null,
      project_location: sent.location ?? (bid.countries.map((x) => x.country).join(", ") || null),
      category: bid.category, industry: bid.industry,
      countries: bid.countries.map((x) => ({ country: x.country, spec: x.values })),
      documents: (sent.documentUrls ?? []).map((url) => ({ type: "contract", url })),
      quotation_url: `${base}/bids/${bid.id}`,
    };
    try {
      const r = (await this.call(c, "createProject", { body, idempotencyKey, action: "push_won_bid", entity: { type: "Bid", id: bidId } })) as { id?: string; project_id?: string; project_code?: string; project_url?: string } | null;
      const externalId = str(r?.project_id ?? r?.id), link = str(r?.project_url);
      if (!externalId) throw new IntegrationError("SampTrek accepted the bid without naming a project ID", false);
      return await this.prisma.$transaction(async (tx) => {
        // The sync may have read this project a moment earlier, without knowing its bid. Both are one project: keep one row.
        if (externalId) await tx.projectTracking.deleteMany({ where: { tenantId, externalKey: externalId, bidId: null, id: { not: tracking.id } } });
        const taken = externalId ? await tx.projectTracking.findFirst({ where: { tenantId, externalKey: externalId, id: { not: tracking.id } }, select: { id: true } }) : null;
        return tx.projectTracking.update({ where: { id: tracking.id }, data: { externalKey: taken ? null : externalId, pushStatus: "PUSHED", pushingSince: null, pushNextAt: null, pushError: null, pushedAt: new Date(), sentData: sent as object, name: (sent.projectName || tracking.name).slice(0, 200), startDate: sent.startDate ? new Date(sent.startDate) : undefined, expectedCompletion: sent.expectedCompletion ? new Date(sent.expectedCompletion) : undefined, externalId, externalRef: str(r?.project_code)?.slice(0, 100) ?? undefined, externalUrl: link && /^https:\/\//i.test(link) ? link.slice(0, 1000) : undefined } });
      });
    } catch (e) {
      const again = e instanceof IntegrationError ? e.retryable : true;
      await this.prisma.projectTracking.update({ where: { id: tracking.id }, data: { pushStatus: "PUSH_FAILED", pushingSince: null, pushError: (e as Error).message.slice(0, 500), pushNextAt: again ? nextTry(tracking.pushAttempts + 1) : null, sentData: sent as object } });
      throw new BadRequestException((e as Error).message);
    }
  }

  /** Applies a SampTrek webhook. Only status, progress, payment and closure are stored. */
  async samptrekEvent(tenantId: string, event: string, d: Record<string, unknown>) {
    const bidId = str(d.sampbidx_bid_id);
    const externalId = str(d.project_id);
    const t = await this.prisma.projectTracking.findFirst({ where: { tenantId, OR: [...(bidId ? [{ bidId }] : []), ...(externalId ? [{ externalId }] : [])] } });
    if (!t) throw new Error("No tracked project matches sampbidx_bid_id or project_id");
    const num = (v: unknown) => (v === undefined || v === null || v === "" || isNaN(Number(v)) ? undefined : String(v));
    const date = (v: unknown) => { if (!v) return undefined; const x = new Date(String(v)); return isNaN(x.getTime()) ? undefined : x; };
    const text = (v: unknown, n = 60) => str(v)?.slice(0, n) ?? undefined;
    const data: Prisma.ProjectTrackingUpdateInput = {
      lastUpdateAt: date(d.updated_at) ?? new Date(), externalId: externalId ?? t.externalId,
      name: text(d.project_name, 200), startDate: date(d.start_date), expectedCompletion: date(d.expected_completion_date),
    };
    if (event === "project.status_changed") { data.projectStatus = text(d.status); data.completionStatus = text(d.completion_status); }
    if (event === "project.progress_updated") {
      if (d.completion_percent !== undefined || d.progress !== undefined) data.progress = Math.max(0, Math.min(100, Math.round(Number(d.completion_percent ?? d.progress))));
      data.progressStatus = text(d.progress_status); data.plannedCompletion = date(d.planned_completion_date); data.actualCompletion = date(d.actual_completion_date);
    }
    if (event === "project.payment_updated") {
      data.paymentStatus = text(d.payment_status)?.toLowerCase(); data.totalValue = num(d.total_project_value); data.paidAmount = num(d.amount_received);
      data.outstandingAmount = num(d.outstanding_amount); data.nextPaymentDue = date(d.next_payment_due_date); data.currency = text(d.currency, 3) ?? t.currency;
    }
    if (event === "project.closed") { data.projectStatus = "closed"; data.completionStatus = text(d.completion_status) ?? "completed"; data.closedAt = date(d.closure_date) ?? new Date(); data.closureNote = str(d.closure_remarks)?.slice(0, 2000); data.actualCompletion = date(d.actual_completion_date); }
    for (const k of Object.keys(data) as (keyof typeof data)[]) if (data[k] === undefined) delete data[k];
    if (event !== "project.payment_updated") data.state = projectState((data.projectStatus as string | undefined) ?? t.projectStatus, { closed: !!(data.closedAt ?? t.closedAt), progress: (data.progress as number | undefined) ?? t.progress });
    if (externalId && !t.externalKey && !(await this.prisma.projectTracking.findFirst({ where: { tenantId, externalKey: externalId }, select: { id: true } }))) data.externalKey = externalId;
    data.lastSyncAt = new Date();
    const updated = await this.prisma.projectTracking.update({ where: { id: t.id }, data });
    if (event === "project.payment_updated") await this.prisma.$transaction((tx) => syncPayments(tx, tenantId, t.id));
    const bid = t.bidId ? await this.prisma.bid.findUnique({ where: { id: t.bidId }, select: { ownerId: true, workspaceId: true } }) : null;
    if (!bid) return updated;
    const audience = [...new Set([bid.ownerId, ...(await this.notify.workspaceAudience(tenantId, bid.workspaceId))])];
    const payment = event === "project.payment_updated";
    await this.notify.send(audience, { category: payment ? "payment_update" : "project_update", type: payment ? "payment.update" : "project.update", params: { name: updated.name, status: payment ? updated.paymentStatus : updated.projectStatus ?? `${updated.progress ?? 0}%` }, link: `/projects/${t.id}`, tenantId });
    return updated;
  }

  // ---------------------------------------------------------------- SampConnect
  /** The chat buttons work only after a passed test and once an administrator confirmed that new record channels are private. */
  chatReady(c: IntegrationConnection | null) {
    return !!c && c.enabled && c.status === "CONNECTED" && (c.options as { privateChats?: boolean }).privateChats === true;
  }

  /** A refused key means the connection no longer works, so it must not go on showing Connected. */
  async connectCall(c: IntegrationConnection, endpointKey: string, opts: Parameters<IntegrationsService["call"]>[2]) {
    try {
      return await this.call(c, endpointKey, opts);
    } catch (e) {
      if (e instanceof IntegrationError && (e.httpStatus === 401 || e.httpStatus === 403)) await this.prisma.integrationConnection.update({ where: { id: c.id }, data: { status: "ERROR" } });
      throw e;
    }
  }

  /** Links one SampBidx user to the SampConnect account with the same email and returns that account's id. SampConnect never creates an account for this. */
  async sampconnectLinkUser(c: IntegrationConnection, user: { id: string; email: string }): Promise<string | null> {
    let externalId: string | null = null;
    try {
      const r = (await this.connectCall(c, "linkUser", { body: { externalUserId: user.id, email: user.email }, action: "link_user", entity: { type: "User", id: user.id }, log: false, expect: [404], retryable: false })) as { userId?: string } | null;
      externalId = str(r?.userId);
      if (!externalId) throw new IntegrationError("SampConnect did not confirm the account link", false);
    } catch (e) {
      if (!(e instanceof IntegrationError && e.httpStatus === 404)) throw e;
    }
    const key = { tenantId: c.tenantId, provider: c.provider, userId: user.id };
    const before = await this.prisma.integrationUserLink.findUnique({ where: { tenantId_provider_userId: key } });
    const data = { status: externalId ? "LINKED" : "NO_ACCOUNT", externalId, checkedAt: new Date() };
    await this.prisma.integrationUserLink.upsert({ where: { tenantId_provider_userId: key }, create: { ...key, ...data }, update: data });
    if (externalId && before?.externalId !== externalId) await this.writeLog(c, { direction: "OUTBOUND", action: "user_linked", status: "SUCCESS", entityType: "User", entityId: user.id, externalId, message: "Linked to the SampConnect account with the same email" });
    return externalId;
  }

  /** The record behind a chat, only if this person may open it in SampBidx, with the people who work on it. */
  private async chatRecord(u: AuthUser, type: ChatRecordType, id: string) {
    const tenantId = u.tenantId as string;
    if (type === "client") {
      const co = can(u, "clients") ? await this.prisma.company.findFirst({ where: { id, tenantId, type: { not: "VENDOR" } }, select: { code: true, name: true } }) : null;
      return co && { ref: co.code, title: co.name, path: "clients", team: [] as string[] };
    }
    const assignments = { where: { endedAt: null }, select: { userId: true } };
    if (type === "rfq") {
      const r = can(u, "rfqs") ? await this.prisma.rfq.findFirst({ where: await rfqWhere(this.prisma, u, { id }), select: { ref: true, title: true, assigneeId: true, assignments } }) : null;
      return r && { ref: r.ref, title: r.title, path: "rfqs", team: [r.assigneeId, ...r.assignments.map((a) => a.userId)].filter((x): x is string => !!x) };
    }
    const b = can(u, "bids") ? await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id }), select: { ref: true, title: true, ownerId: true, rfq: { select: { assignments } } } }) : null;
    return b && { ref: b.ref, title: b.title, path: "bids", team: [b.ownerId, ...(b.rfq?.assignments.map((a) => a.userId) ?? [])] };
  }

  /**
   * Opens the SampConnect chat of a bid, RFQ or client for the person who clicked. The returned address holds a code
   * that signs in that one person, works once and lasts a minute, so it is never logged or stored.
   */
  async sampconnectOpen(u: AuthUser, type: ChatRecordType, id: string): Promise<{ url: string }> {
    const tenantId = u.tenantId as string;
    const c = await this.conn(tenantId, "sampconnect");
    this.requireConnected(c);
    if (!this.chatReady(c)) throw new BadRequestException("A Super Admin must first confirm in the SampConnect settings that new record channels are private");
    const rec = await this.chatRecord(u, type, id);
    if (!rec) throw new NotFoundException(type === "bid" ? "Bid not found" : type === "rfq" ? "Request not found" : "Client not found");
    const me = await this.prisma.user.findUniqueOrThrow({ where: { id: u.id }, select: { id: true, name: true, email: true } });
    if (!(await this.sampconnectLinkUser(c, me))) throw new BadRequestException(`SampConnect has no active account for ${me.email}. Ask its administrator to invite you, then try again.`);
    const team = await this.prisma.user.findMany({ where: { tenantId, status: "ACTIVE", id: { in: rec.team.filter((x) => x !== me.id) } }, select: { id: true, name: true, email: true }, take: 99 });
    const entity = { type: { bid: "Bid", rfq: "Rfq", client: "Company" }[type], id };
    const chat = (await this.connectCall(c, "openRecord", {
      body: {
        record: { type, id, title: `${rec.ref} ${rec.title}`.slice(0, 160), ...(process.env.WEB_ORIGIN ? { url: `${process.env.WEB_ORIGIN}/${rec.path}/${id}` } : {}) },
        // People without a SampConnect account are left out by SampConnect
        members: [me, ...team].map((x) => ({ externalUserId: x.id, email: x.email, name: x.name.slice(0, 120) })),
        topic: `SampBidx ${type === "rfq" ? "request" : type} ${rec.ref}`,
      },
      action: "open_chat", entity, retryable: false,
    })) as { conversationId?: string | null } | null;
    const conversationId = str(chat?.conversationId);
    if (!conversationId) throw new BadRequestException("SampConnect did not open a chat for this record");
    return this.sampconnectLaunch(c, me.id, conversationId, entity);
  }

  /** A one-time address that opens one conversation with this person signed in. SampConnect refuses it for anyone who is not in the conversation. */
  async sampconnectLaunch(c: IntegrationConnection, userId: string, conversationId: string, entity: { type: string; id: string }): Promise<{ url: string }> {
    const ticket = (await this.connectCall(c, "launch", { body: { user: { externalUserId: userId }, conversationId, view: "tab", deviceName: "SampBidx" }, action: "launch", entity, log: false, retryable: false })) as { url?: string } | null;
    const url = URL.canParse(ticket?.url ?? "") ? new URL(ticket!.url as string) : null;
    if (!url || !(url.protocol === "https:" || (url.protocol === "http:" && process.env.INTEGRATIONS_ALLOW_HTTP === "true"))) throw new BadRequestException("SampConnect did not return a valid https address. Its administrator must set its public web address.");
    return { url: url.toString() };
  }

  /**
   * Links every active user to the SampConnect account with the same email. SampConnect takes one person per call and
   * 600 calls a minute, so a large organisation is done in parts: those never checked first, then the oldest checks.
   */
  async sampconnectSyncUsers(tenantId: string) {
    const c = await this.conn(tenantId, "sampconnect");
    this.requireConnected(c);
    const [users, links] = await Promise.all([
      this.prisma.user.findMany({ where: { tenantId, status: "ACTIVE" }, select: { id: true, email: true }, orderBy: { name: "asc" } }),
      this.prisma.integrationUserLink.findMany({ where: { tenantId, provider: "sampconnect" } }),
    ]);
    const checked = new Map(links.map((l) => [l.userId, l.checkedAt.getTime()]));
    users.sort((a, b) => (checked.get(a.id) ?? 0) - (checked.get(b.id) ?? 0));
    const started = Date.now();
    const sum = { linked: 0, noAccount: 0, remaining: 0 };
    for (const [n, user] of users.entries()) {
      if (Date.now() - started > SYNC_BUDGET_MS) { sum.remaining = users.length - n; break; }
      const at = Date.now();
      sum[(await this.sampconnectLinkUser(c, user)) ? "linked" : "noAccount"]++;
      const rest = SYNC_SPACING_MS - (Date.now() - at);
      if (rest > 0 && n < users.length - 1) await new Promise((r) => setTimeout(r, rest));
    }
    await this.prisma.integrationConnection.update({ where: { id: c.id }, data: { lastSyncAt: new Date() } });
    await this.writeLog(c, { direction: "OUTBOUND", action: "sync_users", status: "SUCCESS", message: `${sum.linked} linked, ${sum.noAccount} without a SampConnect account${sum.remaining ? `, ${sum.remaining} not checked yet` : ""}` });
    return sum;
  }

  /** Everyone active, with the result of the last check. */
  async sampconnectPeople(tenantId: string) {
    const [users, links] = await Promise.all([
      this.prisma.user.findMany({ where: { tenantId, status: "ACTIVE" }, select: { id: true, name: true, email: true, workspace: { select: { name: true } } }, orderBy: { name: "asc" } }),
      this.prisma.integrationUserLink.findMany({ where: { tenantId, provider: "sampconnect" } }),
    ]);
    const by = new Map(links.map((l) => [l.userId, l]));
    return users.map((u) => ({ id: u.id, name: u.name, email: u.email, workspace: u.workspace?.name ?? null, status: by.get(u.id)?.status ?? "NOT_CHECKED", checkedAt: by.get(u.id)?.checkedAt ?? null }));
  }

  /** A new message in the chat of one of our records. Only the fact is logged: the text, sender and files stay in SampConnect. */
  async sampconnectEvent(c: IntegrationConnection, eventId: string, sender: string | null, d: Record<string, unknown>) {
    const log = (status: string, message: string, more: object = {}) => this.writeLog(c, { direction: "INBOUND", action: "webhook:message.created", status, externalId: eventId, message, ...more });
    const org = (c.options as { organisationId?: string }).organisationId;
    if (org && sender !== org) return log("SKIPPED", "Sent by another SampConnect organisation than the one connected");
    if (d.test === true) return log("SUCCESS", "Test message received and signature verified. Nothing stored.");
    const r = (d.record ?? {}) as { module?: unknown; recordType?: unknown; externalId?: unknown };
    const id = str(r.externalId), where = { id: id ?? "", tenantId: c.tenantId };
    const known = r.module !== "sampbidx" || !id ? null
      : r.recordType === "bid" ? { entityType: "Bid", ref: (await this.prisma.bid.findFirst({ where, select: { ref: true } }))?.ref }
      : r.recordType === "rfq" ? { entityType: "Rfq", ref: (await this.prisma.rfq.findFirst({ where, select: { ref: true } }))?.ref }
      : r.recordType === "client" ? { entityType: "Company", ref: (await this.prisma.company.findFirst({ where, select: { code: true } }))?.code }
      : r.recordType === "team" ? { entityType: "Workspace", ref: (await this.prisma.workspace.findFirst({ where, select: { name: true } }))?.name }
      : (r.recordType === "organisation" || r.recordType === "admins") && id === c.tenantId ? { entityType: "Tenant", ref: r.recordType } : null;
    if (!known?.ref) return log("SKIPPED", "The chat does not belong to a bid, client or group here");
    return log("SUCCESS", "New message in a linked chat. The text is not stored.", { entityType: known.entityType, entityId: id, payload: { ref: known.ref } });
  }

  /** Re-runs a failed outbound call from the log, with its original Idempotency-Key: if the first try did arrive, nothing is created twice. */
  async retry(tenantId: string, logId: string, byId: string | null = null) {
    const l = await this.prisma.integrationLog.findFirst({ where: { id: logId, tenantId, status: "FAILED", retryable: true, retriedAt: null } });
    if (!l) throw new BadRequestException("This entry cannot be retried");
    const c = await this.conn(tenantId, l.provider as ProviderKey);
    this.requireConnected(c);
    const p = (l.payload ?? {}) as { endpointKey?: string; body?: unknown; idempotencyKey?: string };
    await this.prisma.integrationLog.update({ where: { id: l.id }, data: { retriedAt: new Date() } });
    if (l.provider === "samptrek" && l.action === "push_won_bid" && l.entityId) return this.samptrekPush(tenantId, l.entityId, {}, { byId: byId ?? undefined });
    if (l.provider === "sampforce" && l.action.startsWith("pull_")) return this.sampforcePull(tenantId, null);
    if (!p.endpointKey) throw new BadRequestException("This entry cannot be retried");
    await this.call(c, p.endpointKey, { body: p.body, idempotencyKey: p.idempotencyKey, action: l.action.replace(/(_retry)*$/, "_retry"), entity: l.entityType && l.entityId ? { type: l.entityType, id: l.entityId } : undefined });
    return { ok: true };
  }

  private async autoSync() {
    const conns = await this.prisma.integrationConnection.findMany({ where: { provider: "sampforce", status: "CONNECTED", enabled: true } });
    for (const c of conns) {
      const o = c.options as { autoSync?: boolean; syncEveryMinutes?: number };
      if (!o.autoSync) continue;
      const every = Math.max(15, Math.min(1440, o.syncEveryMinutes ?? 30)) * 60_000;
      if (c.lastSyncAt && Date.now() - c.lastSyncAt.getTime() < every) continue;
      if (!(await this.allocated(c.tenantId, "sampforce"))) continue;
      await this.sampforcePull(c.tenantId, null).catch((e) => this.log.warn(`auto sync ${c.tenantId}: ${e}`));
    }
  }
}

function str(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s ? s : null;
}
