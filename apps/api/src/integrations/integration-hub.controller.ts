import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Headers, HttpCode, HttpException, Injectable, NotFoundException, Param, Patch, Post, Put, Query, Res } from "@nestjs/common";
import { isPrepared } from "../sampconnect/sampconnect.service";
import type { IntegrationApiKey, Prisma } from "@prisma/client";
import type { Response } from "express";
import { randomBytes } from "crypto";
import {
  asText, CLIENT_TARGETS, connectionState, DATA_OWNERSHIP, extraLabel, flattenAnswers, formState, isExtra, isLive, looksSensitive, PROVIDERS, providerByKey, readClient, readRfq, RFQ_DEFAULT_MAP, RFQ_TARGETS, rfqPathLabel, rfqTarget, SAMPLE_CLIENT, SAMPLE_RFQ, SENT_BACK_STATUS, stageLabel,
  type ConnectionState, type FieldMap, type MapRules, type OnboardingKind, type ProviderKey,
} from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, ServerToServer, SuperOnly } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { sha256 } from "../common/crypto";
import { rateLimit } from "../common/ratelimit";
import { bidWhere, rfqWhere } from "../common/scope";
import { closedTenantIds, isClosed } from "../common/organisation";
import { sendTable } from "../common/table";
import { HubService, message } from "../onboarding/hub.service";
import { mapRules } from "../onboarding/connections.controller";
import { IntegrationsService } from "./integrations.service";
import { RfqIntakeService, sourceName, type SavedFile } from "./rfq-intake.service";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const SCOPES = ["clients", "vendors", "rfqs"] as const;
const WON = ["won", "partially_won", "converted_to_project"];
const publicApi = () => process.env.PUBLIC_API_URL ?? `${process.env.WEB_ORIGIN ?? "http://localhost:3000"}/api`;
const LOG_APPS = ["sampforce", "samptrek", "sampconnect", "client_form", "vendor_form", "api"] as const;
type LogApp = (typeof LOG_APPS)[number];

/** Payloads may be read by Super Admins, but never a key, a password, or bank and tax numbers. */
export function redact(v: unknown, key = ""): unknown {
  if (/token|secret|password|authorization|api.?key|signature|credential|cookie/i.test(key) || (typeof v !== "object" && looksSensitive(key, ""))) return v ? "•••" : v;
  if (typeof v === "string") return v.length > 2000 ? `${v.slice(0, 2000)}…` : v.replace(/([?&](?:token|key|sig|signature|x-amz-[a-z-]+)=)[^&\s]+/gi, "$1•••");
  if (Array.isArray(v)) return v.slice(0, 50).map((x) => redact(x, key));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).slice(0, 100).map(([k, x]) => [k, redact(x, k)]));
  return v;
}

/** Everything the "Integrations & Connected Applications" pages show that no single connection knows. */
@Controller("integration-hub")
export class IntegrationHubController {
  constructor(private prisma: PrismaService, private audit: AuditService, private svc: IntegrationsService, private rfqs: RfqIntakeService, private hub: HubService) {}

  private tid(u: AuthUser) { if (u.isPlatform || !u.tenantId) throw new ForbiddenException("Console accounts manage integrations from Feature & Integration Permissions"); return u.tenantId; }
  private sees(u: AuthUser, app: LogApp) {
    if (app === "client_form" || app === "vendor_form") return this.hub.canManage(u, app === "client_form" ? "CLIENT" : "VENDOR");
    return app === "api" ? u.level === "super" : can(u, app);
  }
  private need(u: AuthUser, app: ProviderKey, level: "view" | "edit" | "full" = "view") { const t = this.tid(u); if (!can(u, app, level)) throw new ForbiddenException("You do not have this level of access to the integration"); return t; }

  // ---------------------------------------------------------------- overview

  @Get("overview")
  async overview(@CurrentUser() u: AuthUser) {
    const tenantId = this.tid(u), week = new Date(Date.now() - 7 * 86400_000), cards: Record<string, unknown>[] = [];
    const [conns, rfqStates, failedLogs, tracking] = await Promise.all([
      this.prisma.integrationConnection.findMany({ where: { tenantId } }),
      this.prisma.incomingRfq.groupBy({ by: ["source", "state"], where: { tenantId }, _count: true }),
      this.prisma.integrationLog.groupBy({ by: ["provider"], where: { tenantId, status: "FAILED", retryable: true, retriedAt: null, createdAt: { gte: week } }, _count: true }),
      this.prisma.projectTracking.groupBy({ by: ["pushStatus"], where: { tenantId, bidId: { not: null } }, _count: true }),
    ]);
    const rfq = (source: (s: string) => boolean, ...states: string[]) => rfqStates.filter((r) => source(r.source) && states.includes(r.state)).reduce((n, r) => n + r._count, 0);
    const track = (...s: string[]) => tracking.filter((t) => s.includes(t.pushStatus)).reduce((n, t) => n + t._count, 0);
    const openLogs = (p: string) => failedLogs.find((l) => l.provider === p)?._count ?? 0;
    const sf = (s: string) => s === "SAMPFORCE";
    for (const p of PROVIDERS) {
      if (!can(u, p.feature)) continue;
      const c = conns.find((x) => x.provider === p.key) ?? null;
      let received = 0, synced = 0, pending = 0, failed = 0;
      if (p.key === "sampforce") {
        const clients = await this.prisma.company.count({ where: { tenantId, sources: { has: "SAMPFORCE" } } });
        failed = rfq(sf, "FAILED"); pending = rfq(sf, "WAITING"); synced = rfq(sf, "TRANSFERRED") + clients; received = synced + failed + pending + rfq(sf, "SKIPPED");
      } else if (p.key === "samptrek") {
        received = await this.prisma.projectTracking.count({ where: { tenantId, externalId: { not: null } } });
        synced = track("PUSHED"); pending = track("PENDING_PUSH", "PUSHING"); failed = track("PUSH_FAILED");
      } else { const links = await this.prisma.integrationUserLink.groupBy({ by: ["status"], where: { tenantId, provider: p.key }, _count: true }); synced = links.find((l) => l.status === "LINKED")?._count ?? 0; received = links.reduce((n, l) => n + l._count, 0); pending = received - synced; failed = openLogs(p.key); }
      const health = (c?.options as { health?: { sandbox?: boolean; organisation?: { name?: string | null } } } | undefined)?.health;
      cards.push({
        key: p.key, name: p.name, kind: "app", state: connectionState(c, { failed }), lastSuccessAt: c?.lastSyncAt ?? (c?.status === "CONNECTED" ? c.lastTestedAt : null), lastFailureAt: c?.lastFailureAt ?? null, lastError: u.level === "member" ? null : c?.lastError ?? null, lastTestedAt: c?.lastTestedAt ?? null,
        received, synced, pending, failed, configured: !!c?.baseUrl, prepared: isPrepared(c), canConfigure: p.key !== "sampconnect" && u.level === "super" && can(u, p.feature, "full"), canSync: p.key === "sampconnect" ? u.level === "super" && !!c?.credentialsEnc && !isPrepared(c) : can(u, p.feature, "edit"), organisation: health?.organisation?.name ?? null, sandbox: !!health?.sandbox,
      });
    }
    for (const kind of ["CLIENT", "VENDOR"] as OnboardingKind[]) {
      const app = kind === "CLIENT" ? "client_form" : "vendor_form";
      if (!can(u, kind === "CLIENT" ? "client_onboarding" : "vendor_onboarding")) continue;
      const list = await this.prisma.onboardingIntegration.findMany({ where: { tenantId, kind, deletedAt: null } }), from = { tenantId, kind, integrationId: { in: list.map((i) => i.id) } };
      const [received, waiting, decided, failed] = await Promise.all([
        this.prisma.onboardingSubmission.count({ where: from }), this.prisma.onboardingSubmission.count({ where: { ...from, status: "NEW" } }), this.prisma.onboardingSubmission.count({ where: { ...from, status: { in: ["APPROVED", "ADDED"] } } }),
        this.prisma.onboardingDelivery.count({ where: { ...from, state: "FAILED" } }),
      ]);
      const last = (k: "lastSuccessAt" | "lastFailureAt") => list.map((i) => i[k]).filter((d): d is Date => !!d).sort((a, b) => +b - +a)[0] ?? null, worst = list.filter((i) => i.lastFailureAt).sort((a, b) => +(b.lastFailureAt as Date) - +(a.lastFailureAt as Date))[0];
      const manage = this.hub.canManage(u, kind);
      cards.push({ key: app, name: kind === "CLIENT" ? "Client Onboarding Form" : "Vendor Onboarding Form", kind: "form", state: formState(list, failed), lastSuccessAt: last("lastSuccessAt"), lastFailureAt: last("lastFailureAt"), lastError: manage ? worst?.lastError ?? null : null, received, synced: decided, pending: waiting, failed, configured: list.length > 0, canConfigure: manage, canSync: false });
    }
    if (u.level === "super") {
      const keys = await this.prisma.integrationApiKey.findMany({ where: { tenantId, revokedAt: null } }), api = (s: string) => s.startsWith("API:");
      const people = await this.prisma.onboardingSubmission.count({ where: { tenantId, source: "API", integrationId: null } }), failed = rfq(api, "FAILED"), last = keys.map((k) => k.lastUsedAt).filter((d): d is Date => !!d).sort((a, b) => +b - +a)[0] ?? null;
      const state: ConnectionState = !keys.length ? "NOT_CONNECTED" : keys.every((k) => !k.enabled) ? "DISCONNECTED" : failed ? "ATTENTION" : last ? "CONNECTED" : "READY_TO_TEST";
      cards.push({ key: "api", name: "Other applications", kind: "api", state, lastSuccessAt: last, lastFailureAt: null, lastError: null, received: people + rfq(api, "WAITING", "FAILED", "TRANSFERRED", "SKIPPED"), synced: people + rfq(api, "TRANSFERRED"), pending: rfq(api, "WAITING"), failed, configured: keys.length > 0, canConfigure: true, canSync: false });
    }
    const sum = (k: string) => cards.reduce((n, c) => n + Number(c[k]), 0), live = cards.filter((c) => isLive(c.state as ConnectionState)).length;
    return {
      cards, canConfigure: u.level === "super",
      totals: { connected: live, awaiting: cards.filter((c) => ["NOT_CONNECTED", "READY_TO_TEST", "WAITING", "DISCONNECTED"].includes(c.state as string)).length, errors: cards.filter((c) => ["ERROR", "EXPIRED", "ATTENTION"].includes(c.state as string)).length, received: sum("received"), synced: sum("synced"), pending: sum("pending"), failed: sum("failed"), lastSuccessAt: cards.map((c) => c.lastSuccessAt as Date | null).filter(Boolean).sort((a, b) => +(b as Date) - +(a as Date))[0] ?? null },
    };
  }

  /** The state of one connection for its page, with what only the hub knows. */
  @Get("connection/:provider")
  async connection(@CurrentUser() u: AuthUser, @Param("provider") key: string) {
    const p = providerByKey(key); if (!p) throw new NotFoundException("Unknown integration");
    const tenantId = this.need(u, p.key), c = await this.svc.conn(tenantId, p.key), off = new Set((c?.mapping as { eventsOff?: string[] } | undefined)?.eventsOff ?? []);
    const seen = new Map((await this.prisma.integrationLog.groupBy({ by: ["action"], where: { tenantId, provider: p.key, action: { startsWith: "webhook:" } }, _count: true, _max: { createdAt: true } })).map((l) => [l.action.slice(8), l]));
    const failed = p.key === "sampforce" ? await this.prisma.incomingRfq.count({ where: { tenantId, source: "SAMPFORCE", state: "FAILED" } }) : p.key === "samptrek" ? await this.prisma.projectTracking.count({ where: { tenantId, pushStatus: "PUSH_FAILED" } }) : 0;
    return { state: connectionState(c, { failed }), syncingSince: c?.syncingSince ?? null, lastFailureAt: c?.lastFailureAt ?? null, disconnectedAt: c?.disconnectedAt ?? null, events: p.webhookEvents.map((e) => ({ ...e, on: !off.has(e.event), count: seen.get(e.event)?._count ?? 0, lastAt: seen.get(e.event)?._max.createdAt ?? null })) };
  }

  /** Which messages of an application SampBidx acts on. */
  @SuperOnly()
  @Put("connection/:provider/events")
  async events(@CurrentUser() u: AuthUser, @Param("provider") key: string, @Body() body: unknown) {
    const p = providerByKey(key); if (!p) throw new NotFoundException("Unknown integration");
    const tenantId = this.need(u, p.key, "full"), b = parse(z.object({ off: z.array(z.string()).max(50) }), body), c = await this.svc.conn(tenantId, p.key);
    if (!c) throw new BadRequestException("Save the connection settings first");
    const eventsOff = b.off.filter((e) => p.webhookEvents.some((x) => x.event === e));
    await this.prisma.integrationConnection.update({ where: { id: c.id }, data: { mapping: { ...(c.mapping as object), eventsOff } } });
    await this.audit.log(u, "integration.events_changed", { entityType: "Integration", entityId: p.key, details: { off: eventsOff } });
    return this.connection(u, key);
  }

  // ---------------------------------------------------------------- requests from other applications

  @Get("requests")
  async requests(@CurrentUser() u: AuthUser, @Query() q: Record<string, string>) {
    const tenantId = this.need(u, "sampforce"), f = parse(z.object({ state: z.enum(["WAITING", "TRANSFERRED", "FAILED", "SKIPPED"]).optional(), q: z.string().trim().max(100).optional(), page: z.coerce.number().int().min(1).default(1) }), Object.fromEntries(Object.entries(q).filter(([, v]) => v)));
    const base: Prisma.IncomingRfqWhereInput = { tenantId, ...(f.q ? { OR: ["title", "externalRef", "externalId", "clientName"].map((k) => ({ [k]: { contains: f.q, mode: "insensitive" } })) } : {}) }, where = { ...base, ...(f.state ? { state: f.state } : {}) }, size = 20;
    const [rows, total, counts] = await Promise.all([this.prisma.incomingRfq.findMany({ where, orderBy: [{ receivedAt: "desc" }, { id: "asc" }], skip: (f.page - 1) * size, take: size, omit: { payload: true, taken: true } }), this.prisma.incomingRfq.count({ where }), this.prisma.incomingRfq.groupBy({ by: ["state"], where: base, _count: true })]);
    const mine = new Map((await this.prisma.rfq.findMany({ where: await rfqWhere(this.prisma, u, { id: { in: rows.map((r) => r.rfqId).filter((x): x is string => !!x) } }), select: { id: true, ref: true, stage: true } })).map((r) => [r.id, r]));
    return {
      total, page: f.page, pages: Math.max(1, Math.ceil(total / size)), counts: Object.fromEntries(counts.map((c) => [c.state, c._count])), canTransfer: can(u, "sampforce", "edit") && can(u, "rfqs", "edit"),
      items: rows.map(({ tenantId: _t, files, rfqId, sentStatus, ...r }) => { const l = files as unknown as SavedFile[], rfq = rfqId ? mine.get(rfqId) : null; return { ...r, source: sourceName(r.source), sentStatus, files: { total: l.length, saved: l.filter((x) => x.state === "SAVED").length, failed: l.filter((x) => x.state === "FAILED").length }, bid: rfq ? { id: rfq.id, ref: rfq.ref, stage: stageLabel(rfq.stage) } : null }; }),
    };
  }

  /** One request with every field it brought. */
  @Get("requests/:id")
  async request(@CurrentUser() u: AuthUser, @Param("id") id: string) { const tenantId = this.need(u, "sampforce"); return this.showRequest(tenantId, await this.rfqs.find(tenantId, id)); }

  private async showRequest(tenantId: string, r: Awaited<ReturnType<RfqIntakeService["find"]>>) {
    const rules = this.svc.rulesOf(r.source === "SAMPFORCE" ? await this.svc.conn(tenantId, "sampforce") : null), x = readRfq(r.payload as Record<string, unknown>, rules.rfqMap, rules.rfqRules);
    const legacy = !Object.keys(r.payload as object).length;
    return {
      id: r.id, source: sourceName(r.source), externalId: r.externalId, externalRef: r.externalRef, title: r.title, state: r.state, error: r.error, receivedAt: r.receivedAt, transferredAt: r.transferredAt, sourceStatus: r.sourceStatus, sentStatus: r.sentStatus, sentAt: r.sentAt, sendError: r.sendError, legacy,
      salesRep: x.values.salesRep ?? null, salesRepEmail: x.values.salesRepEmail ?? null, fields: RFQ_TARGETS.filter((t) => x.values[t.key] !== undefined).map((t) => ({ key: t.key, label: t.label, value: asText(x.values[t.key] as string) || String(x.values[t.key]) })), extra: x.extra.map((a) => ({ label: a.label, value: asText(a.value) })), problems: legacy ? [] : x.problems, messages: x.messages,
      files: (r.files as unknown as SavedFile[]).map(({ url: _u, ...f }) => f),
    };
  }

  /** The origin of one bid, for everyone who may open that bid. */
  @Get("bid-source/:rfqId")
  async bidSource(@CurrentUser() u: AuthUser, @Param("rfqId") rfqId: string) {
    const tenantId = this.tid(u), rfq = can(u, "rfqs") ? await this.prisma.rfq.findFirst({ where: await rfqWhere(this.prisma, u, { id: rfqId }), select: { id: true, ref: true } }) : null;
    if (!rfq) throw new NotFoundException("Bid not found");
    const row = await this.prisma.incomingRfq.findFirst({ where: { tenantId, rfqId } }), bids = await this.prisma.bid.findMany({ where: await bidWhere(this.prisma, u, { rfqId }), select: { id: true } });
    const t = bids.length && can(u, "samptrek") ? await this.prisma.projectTracking.findFirst({ where: { tenantId, bidId: { in: bids.map((b) => b.id) } }, select: { externalId: true, externalRef: true, externalUrl: true, pushStatus: true, pushError: true, releasedAt: true, projectStatus: true } }) : null;
    return { bidRef: rfq.ref, request: row ? await this.showRequest(tenantId, row) : null, project: t };
  }

  @Post("requests/transfer")
  @HttpCode(200)
  async transfer(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const tenantId = this.need(u, "sampforce", "edit"); if (!can(u, "rfqs", "edit")) throw new ForbiddenException("You cannot create bids");
    const b = parse(z.object({ ids: z.array(z.string().uuid()).min(1, "Choose at least one request").max(100) }), body), out = { created: 0, already: 0, failed: [] as { title: string; error: string }[], bids: [] as string[] };
    const rules = { ...this.svc.rulesOf(await this.svc.conn(tenantId, "sampforce")) }, plain = { ...rules, rfqMap: {}, rfqRules: {} };
    for (const id of [...new Set(b.ids)]) {
      const r = await this.rfqs.find(tenantId, id), { result, row } = r.state === "TRANSFERRED" ? { result: "unchanged" as const, row: r } : await this.rfqs.transfer(r, r.source === "SAMPFORCE" ? rules : plain, { actorId: u.id });
      if (result === "failed") out.failed.push({ title: r.title, error: row.error ?? "It could not be transferred" }); else if (result === "unchanged") out.already++; else { out.created++; if (row.rfqId) out.bids.push(row.rfqId); }
    }
    await this.audit.log(u, "integration.requests_transferred", { entityType: "Integration", entityId: "sampforce", details: { created: out.created, failed: out.failed.length } });
    return out;
  }
  @Post("requests/:id/:what")
  @HttpCode(200)
  async setAside(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("what") what: string) {
    const tenantId = this.need(u, "sampforce", "edit"); if (what !== "skip" && what !== "restore") throw new NotFoundException("Not found");
    await this.rfqs.skip(tenantId, id, what === "skip");
    await this.audit.log(u, `integration.request_${what === "skip" ? "set_aside" : "restored"}`, { entityType: "IncomingRfq", entityId: id });
    return { ok: true };
  }

  // ---------------------------------------------------------------- field mapping of SampForce

  private async lastPayload(tenantId: string, kind: "rfq" | "client") {
    if (kind === "client") return { item: SAMPLE_CLIENT as Record<string, unknown>, from: null };
    const r = await this.prisma.incomingRfq.findFirst({ where: { tenantId, source: "SAMPFORCE", NOT: { payload: { equals: {} } } }, orderBy: { updatedAt: "desc" } });
    return r ? { item: r.payload as Record<string, unknown>, from: r.externalRef ?? r.title } : { item: SAMPLE_RFQ as Record<string, unknown>, from: null };
  }
  @SuperOnly()
  @Get("mapping/:kind")
  async mapping(@CurrentUser() u: AuthUser, @Param("kind") k: string) {
    const tenantId = this.need(u, "sampforce", "full"), kind = parse(z.enum(["rfq", "client"]), k), c = await this.svc.conn(tenantId, "sampforce"), m = (c?.mapping ?? {}) as Record<string, object>;
    const paths = new Map<string, { path: string; label: string; example: string; suggested: string | null }>(), { item } = await this.lastPayload(tenantId, kind);
    const known = new Set(CLIENT_TARGETS.map((t) => t.key)), standard = (p: string) => (kind === "rfq" ? RFQ_DEFAULT_MAP[p] ?? null : known.has(p) ? p : null);
    const add = (i: Record<string, unknown>) => { for (const a of flattenAnswers(i)) if (!/^(id|attachments|communication_history|contacts|updated_at|created_at|client_id)(\.|$)|^client\.(id|sampbidx_id)$/.test(a.path) && !paths.has(a.path)) paths.set(a.path, { path: a.path, label: rfqPathLabel(a.path), example: looksSensitive(a.path, "") ? "•••" : asText(a.value).slice(0, 120), suggested: standard(a.path) }); };
    if (kind === "rfq") for (const r of await this.prisma.incomingRfq.findMany({ where: { tenantId, source: "SAMPFORCE", NOT: { payload: { equals: {} } } }, orderBy: { updatedAt: "desc" }, take: 20, select: { payload: true } })) add(r.payload as Record<string, unknown>);
    else for (const l of await this.prisma.company.findMany({ where: { tenantId, sources: { has: "SAMPFORCE" } }, orderBy: { updatedAt: "desc" }, take: 20, select: { sourceData: true } })) for (const a of (l.sourceData as { sampforce?: { extra?: { path: string; label: string; value: string }[] } }).sampforce?.extra ?? []) if (!paths.has(a.path)) paths.set(a.path, { path: a.path, label: rfqPathLabel(a.path), example: asText(a.value).slice(0, 120), suggested: null });
    if (!paths.size || kind === "client") add(item);
    const map = (m[`${kind}Map`] ?? {}) as FieldMap;
    for (const p of Object.keys(map)) if (!paths.has(p)) paths.set(p, { path: p, label: rfqPathLabel(p), example: "", suggested: standard(p) });
    return { kind, configured: !!c, map, rules: (m[`${kind}Rules`] ?? {}) as MapRules, paths: [...paths.values()], targets: (kind === "rfq" ? RFQ_TARGETS : CLIENT_TARGETS).map((t) => ({ key: t.key, label: t.label, kind: t.kind, always: "always" in t && !!t.always || t.key === "name" })) };
  }
  private readMapping(kind: "rfq" | "client", body: unknown) {
    const b = parse(z.object({ map: z.record(z.string().max(300), z.string().max(120)), rules: mapRules }), body), keys = new Set((kind === "rfq" ? RFQ_TARGETS : CLIENT_TARGETS).map((t) => t.key));
    const wrong = Object.values(b.map).find((v) => !isExtra(v) && !keys.has(v)) ?? Object.keys(b.rules).find((x) => !keys.has(x));
    if (wrong) throw new BadRequestException(`Unknown field "${wrong}"`);
    const twice = Object.values(b.map).filter((v) => !isExtra(v)).find((v, i, all) => all.indexOf(v) !== i);
    if (twice) throw new BadRequestException(`Two fields go to ${(kind === "rfq" ? rfqTarget(twice)?.label : CLIENT_TARGETS.find((t) => t.key === twice)?.label) ?? twice}. Choose one of them.`);
    return b;
  }
  @SuperOnly()
  @Put("mapping/:kind")
  async saveMapping(@CurrentUser() u: AuthUser, @Param("kind") k: string, @Body() body: unknown) {
    const tenantId = this.need(u, "sampforce", "full"), kind = parse(z.enum(["rfq", "client"]), k), b = this.readMapping(kind, body), c = await this.svc.conn(tenantId, "sampforce");
    if (!c) throw new BadRequestException("Save the connection settings first");
    await this.prisma.integrationConnection.update({ where: { id: c.id }, data: { mapping: { ...(c.mapping as object), [`${kind}Map`]: b.map, [`${kind}Rules`]: b.rules } } });
    await this.audit.log(u, "integration.mapping_changed", { entityType: "Integration", entityId: "sampforce", details: { kind, fields: Object.keys(b.map).length, rules: Object.keys(b.rules) } });
    return this.mapping(u, kind);
  }
  /** What the last request, or a sample, becomes with the mapping on the screen. Nothing is stored. */
  @SuperOnly()
  @Post("mapping/:kind/preview")
  @HttpCode(200)
  async preview(@CurrentUser() u: AuthUser, @Param("kind") k: string, @Body() body: unknown) {
    const tenantId = this.need(u, "sampforce", "full"), kind = parse(z.enum(["rfq", "client"]), k), b = this.readMapping(kind, body), { item, from } = await this.lastPayload(tenantId, kind);
    if (kind === "client") { const x = readClient(item, b.map, b.rules); return { from, fields: CLIENT_TARGETS.filter((t) => x.item[t.key]).map((t) => ({ key: t.key, label: t.label, value: String(x.item[t.key]) })), extra: x.extra.map((a) => ({ path: a.path, label: a.label, value: asText(a.value) })), problems: x.problems }; }
    const x = readRfq(item, b.map, b.rules);
    return { from, fields: RFQ_TARGETS.filter((t) => x.values[t.key] !== undefined).map((t) => ({ key: t.key, label: t.label, value: asText(x.values[t.key] as string) || String(x.values[t.key]) })), extra: x.extra.map((a) => ({ path: a.path, label: extraLabel(b.map[a.path]) ?? a.label, value: asText(a.value) })), problems: x.problems };
  }

  // ---------------------------------------------------------------- won bids for SampTrek

  @Get("handover")
  async handover(@CurrentUser() u: AuthUser, @Query("page") pageText = "1") {
    const tenantId = this.need(u, "samptrek"), size = 20, page = Math.max(1, Number(pageText) || 1), where = await bidWhere(this.prisma, u, { archivedAt: null, status: { in: WON } });
    const [total, bids, c] = await Promise.all([this.prisma.bid.count({ where }), this.prisma.bid.findMany({ where, orderBy: { updatedAt: "desc" }, skip: (page - 1) * size, take: size, select: { id: true, ref: true, title: true, approvedAt: true, client: { select: { name: true } }, rfq: { select: { externalSource: true, externalId: true, extracted: true } } } }), this.svc.conn(tenantId, "samptrek")]);
    const t = new Map((await this.prisma.projectTracking.findMany({ where: { tenantId, bidId: { in: bids.map((b) => b.id) } } })).map((x) => [x.bidId, x])), names = new Map((await this.prisma.user.findMany({ where: { tenantId, id: { in: [...t.values()].map((x) => x.releasedById).filter((x): x is string => !!x) } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    const o = (c?.options ?? {}) as { autoPushWonBids?: boolean; needsRelease?: boolean };
    return { total, page, pages: Math.max(1, Math.ceil(total / size)), automatic: (o.autoPushWonBids ?? true) && !o.needsRelease, needsRelease: !!o.needsRelease, ready: !!c && c.status === "CONNECTED" && c.enabled, canTransfer: can(u, "samptrek", "edit") && !(o.needsRelease && u.level === "member"), items: bids.map((b) => { const x = t.get(b.id); return {
      id: b.id, ref: b.ref, title: b.title, client: b.client.name, approved: !!b.approvedAt, requestId: b.rfq?.externalSource === "SAMPFORCE" ? (b.rfq.extracted as { sampforce?: { referenceNumber?: string } }).sampforce?.referenceNumber ?? b.rfq.externalId : null,
      state: x?.externalId ? "TRANSFERRED" : x?.pushStatus === "PUSHING" ? "SENDING" : x?.pushStatus === "PUSH_FAILED" ? "FAILED" : x?.releasedAt ? "RELEASED" : "WAITING", trackingId: x?.id ?? null, projectId: x?.externalRef ?? x?.externalId ?? null, url: x?.externalUrl ?? null, pushedAt: x?.pushedAt ?? null, error: u.level === "member" ? null : x?.pushError ?? null, nextTryAt: x?.pushNextAt ?? null, attempts: x?.pushAttempts ?? 0,
      releasedAt: x?.releasedAt ?? null, releasedBy: x?.releasedById ? names.get(x.releasedById) ?? null : null,
    }; }) };
  }

  // ---------------------------------------------------------------- who owns which data

  @Get("ownership")
  async ownership(@CurrentUser() u: AuthUser) {
    const tenantId = this.tid(u), conns = await this.prisma.integrationConnection.findMany({ where: { tenantId }, select: { provider: true, lastSyncAt: true, lastTestedAt: true, status: true } });
    const [rfq, sent, pushed, read, client, vendor, company] = await Promise.all([
      this.prisma.incomingRfq.aggregate({ where: { tenantId, source: "SAMPFORCE" }, _max: { updatedAt: true } }), this.prisma.incomingRfq.aggregate({ where: { tenantId }, _max: { sentAt: true } }), this.prisma.projectTracking.aggregate({ where: { tenantId }, _max: { pushedAt: true } }), this.prisma.projectTracking.aggregate({ where: { tenantId }, _max: { lastSyncAt: true } }),
      ...(["CLIENT", "VENDOR"] as const).map((kind) => this.prisma.onboardingIntegration.aggregate({ where: { tenantId, kind }, _max: { lastSuccessAt: true } })), this.prisma.company.aggregate({ where: { tenantId, sources: { has: "SAMPFORCE" } }, _max: { updatedAt: true } }),
    ] as const);
    const sync = (p: string) => conns.find((c) => c.provider === p)?.lastSyncAt ?? null;
    const at: (Date | null)[] = [sync("sampforce") ?? (company as typeof company & { _max: { updatedAt: Date | null } })._max.updatedAt, rfq._max.updatedAt, rfq._max.updatedAt, sent._max.sentAt, null, read._max.lastSyncAt, pushed._max.pushedAt, sync("sampconnect"), (client as { _max: { lastSuccessAt: Date | null } })._max.lastSuccessAt, (vendor as { _max: { lastSuccessAt: Date | null } })._max.lastSuccessAt];
    return DATA_OWNERSHIP.filter((d) => d.provider === "bidx" || d.provider === "forms" || can(u, d.provider)).map((d) => ({ ...d, lastSyncAt: at[DATA_OWNERSHIP.indexOf(d)] }));
  }

  // ---------------------------------------------------------------- logs of all connections

  private async readLogs(u: AuthUser, q: Record<string, string>, max: number, skip = 0) {
    const tenantId = this.tid(u), f = parse(z.object({ app: z.enum(LOG_APPS).optional(), status: z.enum(["success", "failed", "other"]).optional(), from: day.optional(), to: day.optional(), q: z.string().trim().max(100).optional() }), Object.fromEntries(Object.entries(q).filter(([k, v]) => v && ["app", "status", "from", "to", "q"].includes(k))));
    const apps = LOG_APPS.filter((a) => (!f.app || f.app === a) && this.sees(u, a)), at = { ...(f.from ? { gte: new Date(`${f.from}T00:00:00Z`) } : {}), ...(f.to ? { lte: new Date(`${f.to}T23:59:59.999Z`) } : {}) };
    const providers = apps.filter((a) => !a.endsWith("_form")), kinds = [...(apps.includes("client_form") ? ["CLIENT"] : []), ...(apps.includes("vendor_form") ? ["VENDOR"] : [])], has = { contains: f.q, mode: "insensitive" as const };
    const a: Prisma.IntegrationLogWhereInput = { tenantId, provider: { in: providers }, createdAt: at, ...(f.status === "success" ? { status: "SUCCESS" } : f.status === "failed" ? { status: "FAILED" } : f.status ? { status: { notIn: ["SUCCESS", "FAILED"] } } : {}), ...(f.q ? { OR: [{ message: has }, { action: has }, { externalId: has }] } : {}) };
    const good = ["STORED", "UPDATED", "TEST"], bad = ["FAILED", "REJECTED"], b: Prisma.OnboardingDeliveryWhereInput = { tenantId, kind: { in: kinds }, receivedAt: at, ...(f.status === "success" ? { state: { in: good } } : f.status === "failed" ? { state: { in: bad } } : f.status ? { state: { notIn: [...good, ...bad] } } : {}), ...(f.q ? { OR: [{ error: has }, { formRef: has }] } : {}) };
    const take = skip + max;
    const [na, nb, la, lb] = await Promise.all([
      providers.length ? this.prisma.integrationLog.count({ where: a }) : 0, kinds.length ? this.prisma.onboardingDelivery.count({ where: b }) : 0,
      providers.length ? this.prisma.integrationLog.findMany({ where: a, orderBy: [{ createdAt: "desc" }, { id: "asc" }], take, omit: { payload: true } }) : [], kinds.length ? this.prisma.onboardingDelivery.findMany({ where: b, orderBy: [{ receivedAt: "desc" }, { id: "asc" }], take, omit: { payloadEnc: true } }) : [],
    ]);
    const kept = new Set((await this.prisma.onboardingDelivery.findMany({ where: { id: { in: lb.filter((d) => d.state === "FAILED").map((d) => d.id) }, payloadEnc: { not: null } }, select: { id: true } })).map((d) => d.id));
    const rows = [
      ...la.map((l) => ({ id: `i-${l.id}`, at: l.createdAt, app: l.provider as LogApp, direction: l.direction, action: l.action, status: l.status, message: l.message, reference: l.externalId, record: l.entityType && l.entityId ? { type: l.entityType, id: l.entityId } : null, retriedAt: l.retriedAt, canRetry: l.status === "FAILED" && l.retryable && !l.retriedAt && can(u, l.provider, "edit") })),
      ...lb.map((d) => ({ id: `d-${d.id}`, at: d.receivedAt, app: (d.kind === "CLIENT" ? "client_form" : "vendor_form") as LogApp, direction: "INBOUND", action: `submission_${d.via}`, status: d.state === "STORED" || d.state === "UPDATED" || d.state === "TEST" ? "SUCCESS" : d.state === "RECEIVED" ? "RUNNING" : d.state === "REJECTED" ? "FAILED" : d.state, message: d.error ?? { STORED: "Stored as a new submission", UPDATED: "Updated a known submission", TEST: "Test, nothing stored", DUPLICATE: "Already stored", RECEIVED: "Being stored" }[d.state] ?? null, reference: d.formRef, record: d.submissionId ? { type: d.kind === "CLIENT" ? "ClientSubmission" : "VendorSubmission", id: d.submissionId } : null, retriedAt: null as Date | null, canRetry: kept.has(d.id) })),
    ].sort((x, y) => +y.at - +x.at).slice(skip, take);
    return { total: na + nb, rows, apps: LOG_APPS.filter((x) => this.sees(u, x)) };
  }
  @Get("logs")
  async logs(@CurrentUser() u: AuthUser, @Query() q: Record<string, string>) {
    const size = 25, page = Math.min(400, Math.max(1, Number(q.page) || 1)), r = await this.readLogs(u, q, size, (page - 1) * size);
    return { total: r.total, page, pages: Math.min(400, Math.max(1, Math.ceil(r.total / size))), apps: r.apps, items: r.rows };
  }
  @Get("logs/export")
  async download(@CurrentUser() u: AuthUser, @Query() q: Record<string, string>, @Res() res: Response) {
    const { rows } = await this.readLogs(u, q, 10_000), format = ["csv", "xlsx", "pdf"].includes(q.format) ? q.format : "csv";
    await this.audit.log(u, "integration.logs_downloaded", { entityType: "Integration", details: { rows: rows.length, format } });
    return sendTable(res, format, "integration-logs", ["Time (UTC)", "Application", "Direction", "Event", "Result", "Message", "Reference"], rows.map((r) => [r.at, ({ ...Object.fromEntries(PROVIDERS.map((p) => [p.key, p.name])), client_form: "Client Onboarding Form", vendor_form: "Vendor Onboarding Form", api: "API" } as Record<string, string>)[r.app] ?? r.app, r.direction === "INBOUND" ? "Received" : "Sent", r.action.replace(/[_:]/g, " "), r.status.toLowerCase(), r.message, r.reference]));
  }
  @Get("logs/:id")
  async logDetail(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const tenantId = this.tid(u);
    if (id.startsWith("d-")) { const d = await this.prisma.onboardingDelivery.findFirst({ where: { id: id.slice(2), tenantId }, omit: { payloadEnc: true } }); if (!d || !this.sees(u, d.kind === "CLIENT" ? "client_form" : "vendor_form")) throw new NotFoundException("Log entry not found"); return { details: { reference: d.formRef, size_in_bytes: d.bytes, files: d.fileCount, attempts: d.attempts, http_status: d.httpStatus, next_attempt: d.nextAttemptAt, error: d.error } }; }
    const l = await this.prisma.integrationLog.findFirst({ where: { id: id.replace(/^i-/, ""), tenantId } });
    if (!l || !this.sees(u, l.provider as LogApp)) throw new NotFoundException("Log entry not found");
    return { details: u.level === "super" ? redact(l.payload) ?? null : null };
  }
  @Post("logs/:id/retry")
  @HttpCode(200)
  async retry(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const tenantId = this.tid(u);
    if (id.startsWith("d-")) {
      const d = await this.prisma.onboardingDelivery.findFirst({ where: { id: id.slice(2), tenantId }, select: { id: true, kind: true } });
      if (!d || !this.sees(u, d.kind === "CLIENT" ? "client_form" : "vendor_form")) throw new NotFoundException("Log entry not found");
      const r = (await this.hub.retry(d.id)).delivery; if (r.state === "FAILED") throw new BadRequestException(r.error ?? "It failed again");
    } else {
      const l = await this.prisma.integrationLog.findFirst({ where: { id: id.replace(/^i-/, ""), tenantId } });
      if (!l || !this.sees(u, l.provider as LogApp)) throw new NotFoundException("Log entry not found");
      if (!can(u, l.provider, "edit")) throw new ForbiddenException("You cannot retry this");
      await this.svc.retry(tenantId, l.id, u.id).catch((e) => { throw e instanceof HttpException ? e : new BadRequestException((e as Error).message); });
    }
    await this.audit.log(u, "integration.retried", { entityType: "IntegrationLog", entityId: id });
    return { ok: true };
  }

  // ---------------------------------------------------------------- keys for other applications

  private show(k: IntegrationApiKey) { const { keyHash: _h, tenantId: _t, ...r } = k; return r; }
  @SuperOnly()
  @Get("keys")
  async keys(@CurrentUser() u: AuthUser) {
    return { address: `${publicApi()}/v1/in`, items: (await this.prisma.integrationApiKey.findMany({ where: { tenantId: this.tid(u), revokedAt: null }, orderBy: { createdAt: "desc" } })).map((k) => this.show(k)) };
  }
  @SuperOnly()
  @Post("keys")
  async newKey(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const tenantId = this.tid(u), b = parse(z.object({ name: z.string().trim().min(2, "Enter the name of the application").max(80), scopes: z.array(z.enum(SCOPES)).min(1, "Choose at least one kind of record"), expiresAt: day.nullable().optional() }), body);
    if (b.expiresAt && new Date(`${b.expiresAt}T23:59:59Z`) < new Date()) throw new BadRequestException({ message: "The end date has passed", fields: [{ path: "expiresAt", message: "Choose a later day" }] });
    if ((await this.prisma.integrationApiKey.count({ where: { tenantId, revokedAt: null } })) >= 30) throw new BadRequestException("At most 30 keys. Remove one first.");
    const key = `sbx_in_${randomBytes(30).toString("base64url")}`;
    const k = await this.prisma.integrationApiKey.create({ data: { tenantId, name: b.name, scopes: [...new Set(b.scopes)], keyHash: sha256(key), prefix: key.slice(0, 12), expiresAt: b.expiresAt ? new Date(`${b.expiresAt}T23:59:59Z`) : null, createdById: u.id } });
    await this.audit.log(u, "integration.key_created", { entityType: "IntegrationApiKey", entityId: k.id, details: { name: k.name, scopes: k.scopes } });
    return { ...this.show(k), key };
  }
  @SuperOnly()
  @Patch("keys/:id")
  async pauseKey(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ enabled: z.boolean() }), body), n = await this.prisma.integrationApiKey.updateMany({ where: { id, tenantId: this.tid(u), revokedAt: null }, data: { enabled: b.enabled } });
    if (!n.count) throw new NotFoundException("Key not found");
    await this.audit.log(u, b.enabled ? "integration.key_resumed" : "integration.key_paused", { entityType: "IntegrationApiKey", entityId: id });
    return { ok: true };
  }
  /** Ends a key for good. What came through it stays. */
  @SuperOnly()
  @Delete("keys/:id")
  async revoke(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const n = await this.prisma.integrationApiKey.updateMany({ where: { id, tenantId: this.tid(u), revokedAt: null }, data: { revokedAt: new Date(), enabled: false } });
    if (!n.count) throw new NotFoundException("Key not found");
    await this.audit.log(u, "integration.key_removed", { entityType: "IntegrationApiKey", entityId: id });
    return { ok: true };
  }
}

@Injectable()
export class InboundApiService {
  constructor(private prisma: PrismaService) {}
  /** The key behind a call, or 401. Which kind of record it may send is checked here as well. */
  async key(auth: string | undefined, scope?: (typeof SCOPES)[number]) {
    const given = /^Bearer\s+(sbx_in_[\w-]{20,80})$/i.exec(auth ?? "")?.[1];
    const k = given ? await this.prisma.integrationApiKey.findUnique({ where: { keyHash: sha256(given) } }) : null;
    if (!k || k.revokedAt || !k.enabled || (k.expiresAt && k.expiresAt < new Date())) throw new HttpException({ error: { code: "UNAUTHORIZED", message: "The key is missing, wrong, paused or has ended" } }, 401);
    rateLimit(`in:${k.id}`, 120, 60_000, "At most 120 calls a minute");
    const tenant = await this.prisma.tenant.findUniqueOrThrow({ where: { id: k.tenantId }, select: { status: true, name: true } });
    if (isClosed(tenant.status)) throw new HttpException({ error: { code: "ORGANISATION_CLOSED", message: "The organisation is not active" } }, 403);
    if ((await closedTenantIds(this.prisma, "api_access")).includes(k.tenantId)) throw new HttpException({ error: { code: "NOT_AVAILABLE", message: "Access for other applications is switched off for this organisation" } }, 403);
    if (scope && !k.scopes.includes(scope)) throw new HttpException({ error: { code: "FORBIDDEN", message: `This key may not send ${scope}` } }, 403);
    await this.prisma.integrationApiKey.update({ where: { id: k.id }, data: { lastUsedAt: new Date(), callCount: { increment: 1 } } });
    return { ...k, organisation: tenant.name };
  }
}

/** For any other application: send clients, vendors and requests with a key. Everything passes the same checks as the built-in connections. */
@ServerToServer()
@Controller("v1/in")
export class InboundApiController {
  constructor(private prisma: PrismaService, private api: InboundApiService, private hub: HubService, private rfqs: RfqIntakeService, private svc: IntegrationsService) {}
  private log(k: IntegrationApiKey, action: string, status: string, message: string, externalId?: string | null) { return this.svc.writeLog({ tenantId: k.tenantId, provider: "api" }, { direction: "INBOUND", action, status, message: `${k.name}: ${message}`.slice(0, 900), ...(externalId ? { externalId } : {}) }); }

  @Get("health")
  async health(@Headers("authorization") auth: string) { const k = await this.api.key(auth); return { status: "ok", service: "SampBidx", organisation: { name: k.organisation }, key: { name: k.name, prefix: k.prefix, scopes: k.scopes }, server_time: new Date().toISOString() }; }

  @Post("clients")
  clients(@Headers("authorization") auth: string, @Body() body: unknown, @Res({ passthrough: true }) res: Response) { return this.person("CLIENT", auth, body, res); }
  @Post("vendors")
  vendors(@Headers("authorization") auth: string, @Body() body: unknown, @Res({ passthrough: true }) res: Response) { return this.person("VENDOR", auth, body, res); }

  private async person(kind: OnboardingKind, auth: string, body: unknown, res: Response) {
    const k = await this.api.key(auth, kind === "CLIENT" ? "clients" : "vendors"), what = kind === "CLIENT" ? "client" : "vendor";
    if (!(await this.hub.approved({ tenantId: k.tenantId, kind }))) throw new HttpException({ error: { code: "NOT_AVAILABLE", message: "Onboarding is not available for this organisation" } }, 403);
    const id = body && typeof body === "object" && !Array.isArray(body) ? (body as { id?: unknown }).id : null;
    if ((typeof id !== "string" && typeof id !== "number") || !String(id).trim()) throw new HttpException({ error: { code: "VALIDATION_FAILED", message: "id is required: your own number for this record", details: [{ path: "id", message: "Required" }] } }, 422);
    // Two applications may use the same numbers, so the key belongs to the reference
    const own = { ...(body as object), id: `${k.prefix.slice(7)}-${String(id).trim()}`.slice(0, 120) }, d = await this.hub.createDelivery({ tenantId: k.tenantId, kind }, "api", Buffer.from(JSON.stringify(own)));
    const { delivery, submission } = await this.hub.process(d, own, null, "API");
    await this.log(k, `api_${what}`, delivery.state === "REJECTED" || delivery.state === "FAILED" ? "FAILED" : delivery.state === "DUPLICATE" ? "DUPLICATE" : "SUCCESS", delivery.error ?? `${what} ${delivery.state.toLowerCase()} for review`, String(id));
    if (delivery.state === "REJECTED") throw new HttpException({ error: { code: "VALIDATION_FAILED", message: delivery.error } }, 422);
    res.status(delivery.state === "STORED" ? 201 : delivery.state === "FAILED" ? 202 : 200);
    return { id: String(id), result: { STORED: "created", UPDATED: "updated", DUPLICATE: "unchanged", TEST: "test" }[delivery.state] ?? "received", reference: submission?.ref ?? null, status: submission ? this.hub.statusLabel(submission) : null };
  }

  @Post("rfqs")
  async request(@Headers("authorization") auth: string, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const k = await this.api.key(auth, "rfqs");
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new HttpException({ error: { code: "VALIDATION_FAILED", message: "Send one request as a JSON object" } }, 422);
    const item = body as Record<string, unknown>;
    let r;
    // Requests of other applications always wait for a person: only SampForce may create bids by itself
    try { r = await this.rfqs.receive(k.tenantId, `API:${k.id}`, item, { auto: false, clients: false }); } catch (e) { await this.log(k, "api_request", "FAILED", message(e)); throw new HttpException({ error: { code: "VALIDATION_FAILED", message: message(e) } }, 422); }
    if (r.result === "deleted") { await this.log(k, "api_request", "FAILED", "This request was deleted in SampBidx", String(item.id)); throw new HttpException({ error: { code: "DELETED", message: "This request was deleted in SampBidx" } }, 410); }
    await this.log(k, "api_request", r.result === "failed" ? "FAILED" : "SUCCESS", r.result === "failed" ? r.row.error ?? "" : `request ${r.result === "waiting" ? "waits for a decision" : r.result}`, r.row.externalId);
    if (r.result === "failed") throw new HttpException({ error: { code: "VALIDATION_FAILED", message: r.row.error } }, 422);
    res.status(r.result === "waiting" ? 202 : 200);
    return this.answer(k.tenantId, r.row.id);
  }
  /** What became of a request, so the other application can show it. */
  @Get("rfqs/:id")
  async status(@Headers("authorization") auth: string, @Param("id") id: string) {
    const k = await this.api.key(auth, "rfqs"), row = await this.prisma.incomingRfq.findUnique({ where: { tenantId_source_externalId: { tenantId: k.tenantId, source: `API:${k.id}`, externalId: id } }, select: { id: true } });
    if (!row) throw new HttpException({ error: { code: "NOT_FOUND", message: "No request with this id came from this key" } }, 404);
    return this.answer(k.tenantId, row.id);
  }
  private async answer(tenantId: string, id: string) {
    const r = await this.rfqs.find(tenantId, id), rfq = r.rfqId ? await this.prisma.rfq.findUnique({ where: { id: r.rfqId }, select: { ref: true, stage: true } }) : null;
    return { id: r.externalId, state: r.state === "TRANSFERRED" ? "accepted" : r.state === "SKIPPED" ? "set_aside" : r.state === "FAILED" ? "incomplete" : "waiting", bid_ref: rfq?.ref ?? null, status: rfq ? SENT_BACK_STATUS[rfq.stage] ?? null : null };
  }
}
