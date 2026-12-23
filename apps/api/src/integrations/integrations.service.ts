import { openRfq, textHash } from "../ops/flow";
import { backgroundJobs } from "../common/jobs";
import { BadRequestException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { lookup } from "dns/promises";
import { isIP } from "net";
import { createHash, randomUUID } from "crypto";
import type { IntegrationConnection, Prisma } from "@prisma/client";
import { joinBaseUrl, describeApiError, LEGACY_ENDPOINT_PATHS, providerByKey, type ProviderKey } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CatalogService } from "../common/catalog.service";
import { decryptSecret } from "../common/crypto";
import { nextRef } from "../common/counters";
import { NotifyService } from "../notifications/notify.service";

export class IntegrationError extends Error {
  constructor(message: string, public retryable = true, public httpStatus?: number) { super(message); }
}

const PRIVATE = [/^10\./, /^127\./, /^169\.254\./, /^172\.(1[6-9]|2\d|3[01])\./, /^192\.168\./, /^0\./, /^::1$/, /^f[cd][0-9a-f]{2}:/i, /^fe80:/i, /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./];

/** Checks a base URL before SampBidX calls it: HTTPS only and no internal addresses (prevents SSRF). */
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

type Creds = { apiKey?: string; token?: string; username?: string; password?: string };

@Injectable()
export class IntegrationsService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("Integrations");
  private timer: NodeJS.Timeout | null = null;
  constructor(private prisma: PrismaService, private audit: AuditService, private catalog: CatalogService, private notify: NotifyService) {}

  onModuleInit() {
    if (!backgroundJobs()) return;
    this.timer = setInterval(() => { this.autoSync().catch((e) => this.log.warn(String(e))); }, 5 * 60_000);
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  async allocated(tenantId: string, provider: ProviderKey) {
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, include: { plan: true } });
    const feats = await this.catalog.features();
    const f = feats.find((x) => x.key === provider);
    return !!f && f.enabled && this.catalog.allocation(t).includes(provider);
  }

  conn(tenantId: string, provider: ProviderKey) {
    return this.prisma.integrationConnection.findUnique({ where: { tenantId_provider: { tenantId, provider } } });
  }

  /** One HTTP call to the provider. Every call is written to the integration log. */
  async call(c: IntegrationConnection, endpointKey: string, opts: { body?: unknown; params?: Record<string, string>; query?: Record<string, string>; idempotencyKey?: string; action?: string; entity?: { type: string; id: string }; log?: boolean; meta?: CallMeta } = {}) {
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
    const headers: Record<string, string> = { Accept: "application/json", "User-Agent": "SampBidX-Integration/1.0", "X-Samp-Source": "sampbidx", "Idempotency-Key": opts.idempotencyKey ?? randomUUID() };
    const creds: Creds = c.credentialsEnc ? JSON.parse(decryptSecret(c.credentialsEnc)) : {};
    if (c.authType === "API_KEY" && creds.apiKey) headers["X-API-Key"] = creds.apiKey;
    if (c.authType === "BEARER" && creds.token) headers.Authorization = `Bearer ${creds.token}`;
    if (c.authType === "BASIC" && creds.username) headers.Authorization = `Basic ${Buffer.from(`${creds.username}:${creds.password ?? ""}`).toString("base64")}`;
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";
    const action = opts.action ?? endpointKey;
    const started = Date.now();
    try {
      let res: Response | null = null, text = "";
      // 429: wait for Retry-After (up to 30 s) and try once more with the same Idempotency-Key; longer waits are reported, not slept through.
      for (let attempt = 0; attempt < 2; attempt++) {
        res = await fetch(url, { method: ep.method, headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined, redirect: "error", signal: AbortSignal.timeout(15_000) });
        text = await res.text();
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
      await this.writeLog(c, { direction: "OUTBOUND", action, status: "FAILED", entityType: opts.entity?.type, entityId: opts.entity?.id, message: err.message, retryable: err.retryable, payload: opts.body !== undefined ? ({ endpointKey, body: opts.body, idempotencyKey: headers["Idempotency-Key"] } as object) : ({ endpointKey, query: opts.query ?? {} } as object) });
      await this.failed(c, action, err.message);
      throw err;
    }
  }

  async writeLog(c: { tenantId: string; provider: string }, d: { direction: string; action: string; status: string; entityType?: string; entityId?: string; externalId?: string; message?: string; retryable?: boolean; payload?: Prisma.InputJsonValue }) {
    return this.prisma.integrationLog.create({ data: { tenantId: c.tenantId, provider: c.provider, ...d } });
  }

  private async failed(c: IntegrationConnection, action: string, message: string) {
    await this.prisma.integrationConnection.update({ where: { id: c.id }, data: { lastError: message } });
    const name = providerByKey(c.provider)?.name ?? c.provider;
    await this.notify.send(await this.notify.superAdmins(c.tenantId), { category: "integration_failure", type: "integration.failure", params: { provider: name, action, error: message.slice(0, 200) }, link: `/super/integrations/${c.provider}`, tenantId: c.tenantId });
  }

  /** Real test: calls the provider's health endpoint with the stored credentials. Connected only on HTTP 2xx. */
  async test(c: IntegrationConnection) {
    try {
      const h = (await this.call(c, "health", { action: "test_connection" })) as Record<string, unknown> | null;
      let health: Record<string, unknown> | undefined;
      if (c.provider === "sampforce") {
        // SampForce's health check names itself and the organisation the key belongs to. Anything else is not SampForce.
        if (!h || h.status !== "ok" || h.service !== "SampForce") throw new IntegrationError("The address answered, but not as the SampForce SampBidX API (expected status ok and service SampForce)", false);
        const org = (h.organisation ?? {}) as { id?: string; name?: string }, key = (h.key ?? {}) as { name?: string; prefix?: string };
        health = { sandbox: h.sandbox === true, apiVersion: h.api_version ?? null, organisation: { id: org.id ?? null, name: org.name ?? null }, key: { name: key.name ?? null, prefix: key.prefix ?? null }, serverTime: h.server_time ?? null, checkedAt: new Date().toISOString() };
      }
      return this.prisma.integrationConnection.update({ where: { id: c.id }, data: { status: "CONNECTED", lastError: null, lastTestedAt: new Date(), ...(health ? { options: { ...(c.options as object), health } as object } : {}) } });
    } catch (e) {
      if (e instanceof IntegrationError && !e.httpStatus) await this.writeLog(c, { direction: "OUTBOUND", action: "test_connection", status: "FAILED", message: e.message });
      return this.prisma.integrationConnection.update({ where: { id: c.id }, data: { status: "ERROR", lastError: (e as Error).message, lastTestedAt: new Date() } });
    }
  }

  private requireConnected(c: IntegrationConnection | null): asserts c is IntegrationConnection {
    if (!c || !c.baseUrl) throw new BadRequestException("This integration is awaiting configuration");
    if (!c.enabled) throw new BadRequestException("This integration is switched off");
    if (c.status !== "CONNECTED") throw new BadRequestException("Test the connection successfully before syncing");
  }

  // ---------------------------------------------------------------- SAMPFORCE
  /** Pulls RFQs, clients and profiles changed since the last sync. */
  async sampforcePull(tenantId: string, actorId: string | null, what: ("rfqs" | "clients" | "profiles")[] = ["clients", "profiles", "rfqs"]) {
    const c = await this.conn(tenantId, "sampforce");
    this.requireConnected(c);
    const since = c.lastSyncAt?.toISOString() ?? "1970-01-01T00:00:00Z";
    const started = new Date();
    const summary = { created: 0, updated: 0, duplicates: 0, conflicts: 0, failed: 0 };
    const listOf = (d: unknown) => (Array.isArray(d) ? d : Array.isArray((d as { data?: unknown[] })?.data) ? (d as { data: unknown[] }).data : []) as Record<string, unknown>[];
    for (const kind of what) {
      // Cursor pagination: keep the same updated_since and follow next_cursor until has_more is false.
      let cursor: string | null = null, pages = 0;
      do {
        const data = (await this.call(c, kind === "rfqs" ? "listRfqs" : kind === "clients" ? "listClients" : "listProfiles", { params: { since }, query: { limit: "500", ...(cursor ? { cursor } : {}) }, action: `pull_${kind}` })) as { next_cursor?: string | null; has_more?: boolean } | unknown[] | null;
        for (const item of listOf(data)) {
          try {
            const r = kind === "rfqs" ? await this.upsertRfq(tenantId, actorId, item, c.lastSyncAt) : await this.upsertCompany(tenantId, actorId, item, kind === "profiles", c.lastSyncAt);
            summary[r]++;
          } catch (e) {
            summary.failed++;
            await this.writeLog(c, { direction: "INBOUND", action: `pull_${kind}`, status: "FAILED", externalId: String(item.id ?? ""), message: (e as Error).message, payload: item as Prisma.InputJsonValue, retryable: false });
          }
        }
        const page = !Array.isArray(data) && data ? data : null;
        cursor = page?.has_more && page.next_cursor ? String(page.next_cursor) : null;
        if (++pages >= 500 && cursor) throw new IntegrationError(`Stopped after ${pages} pages of ${kind}; run the sync again to continue`, true);
      } while (cursor);
    }
    await this.prisma.integrationConnection.update({ where: { id: c.id }, data: { lastSyncAt: started } });
    await this.writeLog(c, { direction: "INBOUND", action: "sync", status: summary.failed ? "FAILED" : "SUCCESS", message: JSON.stringify(summary) });
    return summary;
  }

  /** Create or update a company from SAMPFORCE. Matches by external id, then flags same-name records as duplicates. */
  async upsertCompany(tenantId: string, actorId: string | null, item: Record<string, unknown>, isProfile: boolean, lastSyncAt: Date | null): Promise<"created" | "updated" | "duplicates" | "conflicts"> {
    const externalId = String(item.id ?? "").trim();
    const name = String(item.name ?? "").trim();
    if (!externalId || !name) throw new Error("Record needs id and name");
    const fields = {
      name, website: str(item.website), industry: str(item.industry), country: str(item.country)?.toUpperCase().slice(0, 2) ?? null,
      registeredAddress: str(item.address), taxId: str(item.tax_id), currency: str(item.currency)?.toUpperCase().slice(0, 3) ?? undefined,
      billingAddress: str(item.billing_address), registrationNo: str(item.registration_number),
      ...(isProfile ? { profile: { overview: item.overview ?? null, services: item.services ?? [], certifications: item.certifications ?? [], documents: item.documents ?? [], portfolio: item.portfolio ?? [], experience: item.experience ?? null, sampforce_profile_id: item.id } as object } : {}),
    };
    const contact = str(item.contact_person) ? { name: str(item.contact_person) as string, designation: str(item.designation), email: str(item.email), phone: str(item.phone), isPrimary: true } : null;
    const taxIds = { gstin: str(item.gstin), pan: str(item.pan), ...(str(item.code) ? { sampforceCode: str(item.code) } : {}), ...(str(item.relationship) ? { sampforceRelationship: str(item.relationship) } : {}) };
    const existing = await this.prisma.company.findFirst({ where: { tenantId, externalSource: "SAMPFORCE", externalId } });
    if (existing) {
      if (lastSyncAt && existing.updatedAt > lastSyncAt) {
        await this.writeLog({ tenantId, provider: "sampforce" }, { direction: "INBOUND", action: "conflict", status: "CONFLICT", entityType: "Company", entityId: existing.id, externalId, message: "Changed in both SampBidX and SAMPFORCE since the last sync. SampBidX kept its version.", payload: item as Prisma.InputJsonValue });
        return "conflicts";
      }
      await this.prisma.company.update({ where: { id: existing.id }, data: { ...fields, ...(Object.values(taxIds).some(Boolean) ? { customFields: { ...(existing.customFields as object), ...Object.fromEntries(Object.entries(taxIds).filter(([, v]) => v)) } } : {}) } });
      if (contact && !(await this.prisma.contact.findFirst({ where: { companyId: existing.id, email: contact.email ?? "__none__" } }))) await this.prisma.contact.create({ data: { tenantId, companyId: existing.id, ...contact } });
      return "updated";
    }
    const dup = await this.prisma.company.findFirst({ where: { tenantId, name: { equals: name, mode: "insensitive" }, archivedAt: null } });
    if (dup) {
      if (!dup.externalId) await this.prisma.company.update({ where: { id: dup.id }, data: { externalSource: "SAMPFORCE", externalId } });
      await this.writeLog({ tenantId, provider: "sampforce" }, { direction: "INBOUND", action: "duplicate", status: "DUPLICATE", entityType: "Company", entityId: dup.id, externalId, message: dup.externalId ? `A company named "${name}" already exists and is linked to another record` : `Linked to the existing company "${name}" instead of creating a copy` });
      return "duplicates";
    }
    await this.prisma.$transaction(async (tx) => {
      const code = await nextRef(tx, tenantId, "company", "CL");
      const co = await tx.company.create({ data: { tenantId, code, type: "CLIENT", ...fields, customFields: taxIds, externalSource: "SAMPFORCE", externalId, createdById: actorId } });
      if (contact) await tx.contact.create({ data: { tenantId, companyId: co.id, ...contact } });
    });
    return "created";
  }

  async upsertRfq(tenantId: string, actorId: string | null, item: Record<string, unknown>, lastSyncAt: Date | null): Promise<"created" | "updated" | "duplicates" | "conflicts"> {
    const externalId = String(item.id ?? "").trim();
    const title = String(item.title ?? "").trim();
    if (!externalId || !title) throw new Error("RFQ needs id and title");
    let clientId: string | null = null;
    const client = (item.client ?? (item.client_id ? { id: item.client_id, name: item.client_name } : undefined)) as Record<string, unknown> | undefined;
    if (client?.id) {
      await this.upsertCompany(tenantId, actorId, client, false, null).catch(() => undefined);
      clientId = (await this.prisma.company.findFirst({ where: { tenantId, externalSource: "SAMPFORCE", externalId: String(client.id) } }))?.id ?? null;
    }
    const due = item.due_at ? new Date(String(item.due_at)) : null;
    const fields = {
      title: title.slice(0, 300), clientId, dueAt: due && !isNaN(due.getTime()) ? due : null,
      priority: ["LOW", "NORMAL", "HIGH", "URGENT"].includes(String(item.priority).toUpperCase()) ? String(item.priority).toUpperCase() : "NORMAL",
      sourceText: str(item.description)?.slice(0, 50000) ?? null,
      extracted: { sampforce: {
        referenceNumber: item.reference_number ?? null, scopeOfWork: item.scope_of_work ?? null, industry: item.industry ?? null, serviceCategory: item.service_category ?? null,
        estimatedBudget: item.estimated_budget ?? null, publicationDate: item.publication_date ?? null, projectLocation: item.project_location ?? null,
        requiredDocuments: item.required_documents ?? [], attachments: item.attachments ?? [], status: item.status ?? null,
        countries: item.countries ?? [], sampleSize: item.sample_size ?? null, methodology: item.methodology ?? null,
      } } as object,
    };
    const existing = await this.prisma.rfq.findFirst({ where: { tenantId, externalSource: "SAMPFORCE", externalId } });
    if (existing) {
      if (lastSyncAt && existing.updatedAt > lastSyncAt) {
        await this.writeLog({ tenantId, provider: "sampforce" }, { direction: "INBOUND", action: "conflict", status: "CONFLICT", entityType: "Rfq", entityId: existing.id, externalId, message: "RFQ changed in both systems since the last sync. SampBidX kept its version.", payload: item as Prisma.InputJsonValue });
        return "conflicts";
      }
      await this.prisma.rfq.update({ where: { id: existing.id }, data: fields });
      return "updated";
    }
    const dup = await this.prisma.rfq.findFirst({ where: { tenantId, title: { equals: fields.title, mode: "insensitive" }, clientId, archivedAt: null, createdAt: { gte: new Date(Date.now() - 30 * 86400_000) } } });
    const rfq = await this.prisma.$transaction(async (tx) => {
      const ref = await nextRef(tx, tenantId, "rfq", "RFQ");
      const f = fields.extracted as { sampforce: { industry: unknown; countries: unknown; estimatedBudget: unknown } };
      const made = await tx.rfq.create({ data: { tenantId, ref, source: "SAMPFORCE", status: "NEW", ...fields, description: fields.sourceText, textHash: textHash(fields.sourceText), industry: typeof f.sampforce.industry === "string" ? f.sampforce.industry.slice(0, 80) : null, countries: Array.isArray(f.sampforce.countries) ? f.sampforce.countries.filter((c): c is string => typeof c === "string" && /^[A-Z]{2}$/.test(c)) : [], duplicateOf: dup?.id ?? null, externalSource: "SAMPFORCE", externalId, createdById: actorId } });
      await openRfq(tx, made, actorId, "Received from SAMPFORCE");
      return made;
    });
    await this.notify.send(await this.notify.superAdmins(tenantId), { category: "rfq_received", type: "rfq.received", params: { ref: rfq.ref, title: rfq.title, source: "SAMPFORCE" }, link: `/rfqs/${rfq.id}`, tenantId });
    if (dup) {
      await this.writeLog({ tenantId, provider: "sampforce" }, { direction: "INBOUND", action: "duplicate", status: "DUPLICATE", entityType: "Rfq", entityId: rfq.id, externalId, message: `Possible duplicate of ${dup.ref}. Created and flagged for review.` });
      return "duplicates";
    }
    return "created";
  }

  /** Sends one SampBidX record to SAMPFORCE. Create-or-update; the Idempotency-Key is derived from the content, so a retry of the same send is answered once. */
  async sampforcePush(tenantId: string, kind: "client" | "profile" | "bid" | "document", id: string, visibility: { selling: boolean }) {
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
      if (kept.length) await this.writeLog(c, { direction: "OUTBOUND", action: `push_${kind}`, status: "KEPT", entityType: "Company", entityId: id, externalId: r?.id, message: `SAMPFORCE kept its own value for ${kept.map((k) => k.field).join(", ")}`, payload: { kept } as object });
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
      // Only client-facing values; costs and margins never leave SampBidX
      quoted_value: visibility.selling ? bid.quotedValue?.toString() ?? null : null,
      awarded_value: visibility.selling ? bid.awardedValue?.toString() ?? null : null,
      ...(kind === "document" ? { document: { type: "quotation", reference: doc?.ref ?? null, approved_at: bid.approvedAt, total: snap?.result?.grandTotal ?? null, currency: bid.currency, url: doc ? `${web}/d/${encodeURIComponent(doc.ref)}` : `${web}/bids/${bid.id}` } } : {}),
    };
    const r = (await this.call(c, kind === "bid" ? "pushBid" : "pushDocument", { body, idempotencyKey: idem(body), action: `push_${kind}`, entity: { type: "Bid", id }, meta })) as { id?: string; created?: boolean; client_id?: string | null; rfq_id?: string | null; quotation_id?: string | null } | null;
    const unmatched = [r && r.client_id === null ? "client" : null, r && body.rfq && r.rfq_id === null ? "RFQ" : null].filter(Boolean);
    if (unmatched.length) await this.writeLog(c, { direction: "OUTBOUND", action: `push_${kind}`, status: "WARNING", entityType: "Bid", entityId: id, externalId: r?.id, message: `Kept in SAMPFORCE, but no matching ${unmatched.join(" or ")} was found there. Send the client first, or sync RFQs.` });
    return { ok: true, externalId: r?.id ?? null, created: r?.created ?? null, clientLinked: r?.client_id != null, rfqLinked: r?.rfq_id != null, quotationId: r?.quotation_id ?? null, replayed: !!meta.replayed };
  }

  // ---------------------------------------------------------------- SAMPTREK
  /** Called when a bid is won. Creates the tracking row and sends it if SAMPTREK is connected and auto-send is on. */
  async onBidWon(tenantId: string, bidId: string) {
    if (!(await this.allocated(tenantId, "samptrek"))) return;
    const bid = await this.prisma.bid.findFirst({ where: { id: bidId, tenantId } });
    if (!bid) return;
    await this.prisma.projectTracking.upsert({ where: { tenantId_bidId: { tenantId, bidId } }, create: { tenantId, bidId, name: `${bid.ref} ${bid.title}`.slice(0, 200), currency: bid.currency }, update: {} });
    const c = await this.conn(tenantId, "samptrek");
    const auto = (c?.options as { autoPushWonBids?: boolean } | undefined)?.autoPushWonBids ?? true;
    if (c?.status === "CONNECTED" && c.enabled && auto) await this.samptrekPush(tenantId, bidId).catch(() => undefined);
  }

  async samptrekPush(tenantId: string, bidId: string, extra: SamptrekExtra = {}) {
    const c = await this.conn(tenantId, "samptrek");
    this.requireConnected(c);
    const bid = await this.prisma.bid.findFirst({ where: { id: bidId, tenantId }, include: { client: true, countries: true, rfq: true } });
    if (!bid) throw new BadRequestException("Bid not found");
    if (!["won", "partially_won", "converted_to_project"].includes(bid.status)) throw new BadRequestException("Only won bids can be sent to SAMPTREK");
    const existing = await this.prisma.projectTracking.findUnique({ where: { tenantId_bidId: { tenantId, bidId } } });
    const owner = await this.prisma.user.findUnique({ where: { id: bid.ownerId }, select: { id: true, name: true, email: true } });
    const sent = { ...((existing?.sentData as SamptrekExtra) ?? {}), ...Object.fromEntries(Object.entries(extra).filter(([, v]) => v !== undefined && v !== "")) } as SamptrekExtra;
    const tracking = existing ?? (await this.prisma.projectTracking.create({ data: { tenantId, bidId, name: `${bid.ref} ${bid.title}`.slice(0, 200), currency: bid.currency } }));
    const base = process.env.WEB_ORIGIN ?? "";
    const body = {
      sampbidx_bid_id: bid.id, bid_ref: bid.ref,
      rfq_id: bid.rfqId, rfq_ref: bid.rfq?.ref ?? null, rfq_external_id: bid.rfq?.externalId ?? null,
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
      const r = (await this.call(c, "createProject", { body, action: "push_won_bid", entity: { type: "Bid", id: bidId } })) as { id?: string; project_id?: string } | null;
      return this.prisma.projectTracking.update({ where: { id: tracking.id }, data: { pushStatus: "PUSHED", pushedAt: new Date(), sentData: sent as object, name: (sent.projectName || tracking.name).slice(0, 200), startDate: sent.startDate ? new Date(sent.startDate) : undefined, expectedCompletion: sent.expectedCompletion ? new Date(sent.expectedCompletion) : undefined, externalId: String(r?.project_id ?? r?.id ?? tracking.externalId ?? "") || null } });
    } catch (e) {
      await this.prisma.projectTracking.update({ where: { id: tracking.id }, data: { pushStatus: "PUSH_FAILED", sentData: sent as object } });
      throw new BadRequestException((e as Error).message);
    }
  }

  /** Applies a SAMPTREK webhook. Only status, progress, payment and closure are stored. */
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
    const updated = await this.prisma.projectTracking.update({ where: { id: t.id }, data });
    const bid = await this.prisma.bid.findUnique({ where: { id: t.bidId }, select: { ownerId: true, workspaceId: true } });
    const audience = [...new Set([bid?.ownerId ?? "", ...(await this.notify.workspaceAudience(tenantId, bid?.workspaceId))])];
    const payment = event === "project.payment_updated";
    await this.notify.send(audience, { category: payment ? "payment_update" : "project_update", type: payment ? "payment.update" : "project.update", params: { name: updated.name, status: payment ? updated.paymentStatus : updated.projectStatus ?? `${updated.progress ?? 0}%` }, link: `/projects/${t.id}`, tenantId });
    return updated;
  }

  // ---------------------------------------------------------------- SAMPCONNECT
  async sampconnectLink(tenantId: string, kind: "chat" | "call", from: { id: string; name: string; email: string }, userIds: string[], reference?: { type: string; id: string; label?: string }) {
    const c = await this.conn(tenantId, "sampconnect");
    this.requireConnected(c);
    const users = await this.prisma.user.findMany({ where: { tenantId, id: { in: userIds }, status: "ACTIVE" }, select: { id: true, name: true, email: true } });
    const r = (await this.call(c, kind === "chat" ? "chatLink" : "callLink", { body: { initiator: { sampbidx_user_id: from.id, name: from.name, email: from.email }, participants: users.map((u) => ({ sampbidx_user_id: u.id, name: u.name, email: u.email })), reference: reference ?? null }, action: `${kind}_link` })) as { url?: string } | null;
    if (!r?.url || !/^https:\/\//.test(r.url)) throw new BadRequestException("SAMPCONNECT did not return a valid https link");
    return { url: r.url };
  }

  async sampconnectSyncUsers(tenantId: string) {
    const c = await this.conn(tenantId, "sampconnect");
    this.requireConnected(c);
    const users = await this.prisma.user.findMany({ where: { tenantId, status: "ACTIVE" }, include: { workspace: { select: { name: true, type: true } } } });
    await this.call(c, "syncUsers", { body: { users: users.map((u) => ({ sampbidx_user_id: u.id, name: u.name, email: u.email, role: u.tenantRole === "SUPER_ADMIN" ? "super_admin" : u.workspace?.type === "MANAGER" ? "bid_manager" : "bid_executive", workspace: u.workspace?.name ?? null })) }, action: "sync_users" });
    await this.prisma.integrationConnection.update({ where: { id: c.id }, data: { lastSyncAt: new Date() } });
    return { synced: users.length };
  }

  /** Re-runs a failed outbound call from the log. */
  async retry(tenantId: string, logId: string) {
    const l = await this.prisma.integrationLog.findFirst({ where: { id: logId, tenantId, status: "FAILED", retryable: true, retriedAt: null } });
    if (!l) throw new BadRequestException("This entry cannot be retried");
    const c = await this.conn(tenantId, l.provider as ProviderKey);
    this.requireConnected(c);
    const p = (l.payload ?? {}) as { endpointKey?: string; body?: unknown };
    await this.prisma.integrationLog.update({ where: { id: l.id }, data: { retriedAt: new Date() } });
    if (l.provider === "samptrek" && l.action === "push_won_bid" && l.entityId) return this.samptrekPush(tenantId, l.entityId);
    if (l.provider === "sampforce" && l.action.startsWith("pull_")) return this.sampforcePull(tenantId, null);
    if (!p.endpointKey) throw new BadRequestException("This entry cannot be retried");
    await this.call(c, p.endpointKey, { body: p.body, action: `${l.action}_retry`, entity: l.entityType && l.entityId ? { type: l.entityType, id: l.entityId } : undefined });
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
