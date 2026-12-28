import { reasonOf } from "../company/limits";
import { BadRequestException, Body, Controller, ForbiddenException, Get, Headers, HttpCode, HttpException, NotFoundException, Param, Post, Put, Query, Req } from "@nestjs/common";
import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import type { Request } from "express";
import { PROVIDERS, integrationStatus, parseSampledgeSignature, providerByKey, type ProviderKey } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, Public, RequireFeature, SuperOnly, ServerToServer } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { decryptSecret, encryptSecret } from "../common/crypto";
import { bidWhere } from "../common/scope";
import { ChatDirectoryService } from "./chat-directory.service";
import { ProjectSyncService } from "../dashboards/project-sync.service";
import { assertSafeBaseUrl, IntegrationsService } from "./integrations.service";
import { SendersService } from "../performance/senders.service";
import { isPrepared } from "../sampconnect/sampconnect.service";

/** SampConnect is connected once, by the Console Admin. No route of an organisation can enter, test or remove a key. */
const consoleOnly = (key: string) => { if (key === "sampconnect") throw new ForbiddenException({ message: "SampConnect is connected by the SampBidx Console. There is nothing to set up here.", code: "SAMPCONNECT_CONSOLE_ONLY" }); };

const providerKey = z.enum(["sampforce", "samptrek", "sampconnect"]);

/** Keeps an answer such as "not found" as it is; a problem with the other application becomes a readable 400. */
const asHttp = (e: unknown): never => { throw e instanceof HttpException ? e : new BadRequestException(reasonOf(e)); };

function webhookUrl(provider: string, slug: string) {
  return `${process.env.PUBLIC_API_URL ?? `${process.env.WEB_ORIGIN ?? "http://localhost:3000"}/api`}/hooks/${provider}/${slug}`;
}

/** Settings > Integrations. Console authorises (plan allocation), the Super Admin configures, lower levels use what they are granted. */
@Controller("integrations")
export class IntegrationsController {
  constructor(private prisma: PrismaService, private audit: AuditService, private svc: IntegrationsService, private chats: ChatDirectoryService) {}

  private provider(u: AuthUser, key: string, level: "view" | "edit" | "full" = "view") {
    const p = providerByKey(parse(providerKey, key));
    if (!p) throw new NotFoundException("Unknown integration");
    // Hidden completely when the Console has not authorised it for this organisation
    if (u.isPlatform || !u.access[p.feature] || u.access[p.feature].state === "hidden") throw new NotFoundException("Integration not available");
    if (!can(u, p.feature, level)) throw new ForbiddenException("Your workspace does not have this level of access to the integration");
    return p;
  }

  private present(u: AuthUser, c: Awaited<ReturnType<IntegrationsService["conn"]>>, slug: string, key: ProviderKey) {
    const def = providerByKey(key)!;
    const base = {
      provider: key, name: def.name, tagline: def.tagline, sends: def.sends, receives: def.receives,
      status: integrationStatus(true, c), lastTestedAt: c?.lastTestedAt ?? null, lastSyncAt: c?.lastSyncAt ?? null, lastError: c?.lastError ?? null,
      health: ((c?.options as Record<string, unknown> | undefined)?.health ?? null) as Record<string, unknown> | null,
      access: u.access[def.feature]?.level ?? "none", canConfigure: key !== "sampconnect" && u.level === "super" && can(u, def.feature, "full"),
    };
    if (key === "sampconnect") return { ...base, chatReady: this.svc.chatReady(c), prepared: isPrepared(c), canSetPrivate: !!c?.credentialsEnc && u.level === "super" && can(u, def.feature, "full"), privateChats: !!(c?.options as { privateChats?: boolean } | undefined)?.privateChats };
    if (u.level !== "super") return base;
    return {
      ...base,
      config: c ? { baseUrl: c.baseUrl, authType: c.authType, enabled: c.enabled, endpoints: c.endpoints, options: Object.fromEntries(Object.entries(c.options as object).filter(([k]) => def.options.some((o) => o.key === k))), hasCredentials: !!c.credentialsEnc, hasWebhookSecret: !!c.webhookSecretEnc } : null,
      endpointDefs: def.endpoints, optionDefs: def.options, webhookEvents: def.webhookEvents, webhookUrl: webhookUrl(key, slug), providerSecret: !!def.providerSecret,
    };
  }

  @Get()
  async list(@CurrentUser() u: AuthUser) {
    if (u.isPlatform) throw new ForbiddenException("Console accounts manage integrations from Feature & Integration Permissions");
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: u.tenantId as string } });
    const out = [];
    for (const p of PROVIDERS) {
      const a = u.access[p.feature];
      if (!a || a.level === "none") continue;
      out.push(this.present(u, await this.svc.conn(t.id, p.key), t.slug, p.key));
    }
    return out;
  }

  @Get(":provider")
  async get(@CurrentUser() u: AuthUser, @Param("provider") key: string) {
    const p = this.provider(u, key);
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: u.tenantId as string } });
    return this.present(u, await this.svc.conn(t.id, p.key), t.slug, p.key);
  }

  @SuperOnly()
  @Put(":provider")
  async save(@CurrentUser() u: AuthUser, @Param("provider") key: string, @Body() body: unknown) {
    const p = this.provider(u, key, "full");
    consoleOnly(key);
    const b = parse(z.object({
      baseUrl: z.string().trim().url("Enter a valid URL").max(500),
      authType: z.enum(["API_KEY", "BEARER", "BASIC", "OAUTH2"]),
      credentials: z.object({ apiKey: z.string().max(2000).optional(), token: z.string().max(4000).optional(), username: z.string().max(200).optional(), password: z.string().max(500).optional(), clientId: z.string().trim().max(500).optional(), clientSecret: z.string().max(4000).optional(), scope: z.string().trim().max(500).optional() }).optional(),
      endpoints: z.record(z.string(), z.string().trim().max(300).regex(/^\/[^\s]*$/, "Paths start with /")).default({}),
      options: z.record(z.string(), z.union([z.boolean(), z.number()])).default({}),
      enabled: z.boolean().default(true),
    }), body);
    if (b.authType === "OAUTH2" && p.key !== "samptrek") throw new BadRequestException({ message: `${p.name} does not use OAuth 2.0`, fields: [{ path: "authType", message: "Choose another way" }] });
    const c2 = b.credentials;
    if (b.authType === "OAUTH2" && c2 && Object.values(c2).some(Boolean) && !(c2.clientId && c2.clientSecret)) throw new BadRequestException({ message: "Enter both the client ID and the client secret", fields: [{ path: c2.clientId ? "clientSecret" : "clientId", message: "Required" }] });
    await assertSafeBaseUrl(b.baseUrl);
    const tenantId = u.tenantId as string;
    const existing = await this.svc.conn(tenantId, p.key);
    const endpoints = Object.fromEntries(Object.entries(b.endpoints).filter(([k]) => p.endpoints.some((e) => e.key === k)));
    const options = Object.fromEntries(Object.entries(b.options).filter(([k]) => p.options.some((o) => o.key === k)));
    const credsGiven = b.credentials && Object.values(b.credentials).some(Boolean);
    if (!credsGiven && !existing?.credentialsEnc) throw new BadRequestException({ message: "Enter the credentials the other team gave you", fields: [{ path: "credentials", message: "Required" }] });
    const changedConn = !existing || existing.baseUrl !== b.baseUrl.replace(/\/$/, "") || existing.authType !== b.authType || credsGiven || JSON.stringify(existing.endpoints) !== JSON.stringify(endpoints);
    // What the last test found out stays with an unchanged connection
    const was = existing?.options as { health?: object; organisationId?: string } | undefined;
    const kept = { ...(!changedConn && was?.health ? { health: was.health } : {}), ...(was?.organisationId ? { organisationId: was.organisationId } : {}) };
    const data = {
      baseUrl: b.baseUrl.replace(/\/$/, ""), authType: b.authType, enabled: b.enabled, endpoints, options: { ...options, ...kept },
      credentialsEnc: credsGiven ? encryptSecret(JSON.stringify(b.credentials)) : existing?.credentialsEnc,
      // A changed connection must be tested again before it can be called connected
      ...(changedConn ? { status: "CONFIGURED", lastError: null } : {}), updatedById: u.id,
    };
    await this.prisma.integrationConnection.upsert({ where: { tenantId_provider: { tenantId, provider: p.key } }, create: { tenantId, provider: p.key, ...data }, update: data });
    await this.audit.log(u, existing ? "integration.updated" : "integration.configured", { entityType: "Integration", entityId: p.key, details: { baseUrl: data.baseUrl, authType: b.authType, credentialsChanged: !!credsGiven, enabled: b.enabled, options } });
    return this.get(u, key);
  }

  /** Creates a new webhook signing secret. It is shown once; give it to the other team. */
  @SuperOnly()
  @Post(":provider/webhook-secret")
  async secret(@CurrentUser() u: AuthUser, @Param("provider") key: string) {
    const p = this.provider(u, key, "full");
    consoleOnly(key);
    if (p.providerSecret) throw new BadRequestException(`${p.name} creates the secret. Copy it from there and save it here.`);
    const tenantId = u.tenantId as string;
    const c = await this.svc.conn(tenantId, p.key);
    if (!c) throw new BadRequestException("Save the connection settings first");
    const secret = `whsec_${randomBytes(24).toString("base64url")}`;
    await this.prisma.integrationConnection.update({ where: { id: c.id }, data: { webhookSecretEnc: encryptSecret(secret) } });
    await this.audit.log(u, "integration.webhook_secret_rotated", { entityType: "Integration", entityId: p.key });
    return { secret };
  }

  /** Stores the signing secret that the other application created for its webhook. */
  @SuperOnly()
  @Put(":provider/webhook-secret")
  async saveSecret(@CurrentUser() u: AuthUser, @Param("provider") key: string, @Body() body: unknown) {
    const p = this.provider(u, key, "full");
    consoleOnly(key);
    if (!p.providerSecret) throw new BadRequestException(`SampBidx creates the secret for ${p.name}`);
    const b = parse(z.object({ secret: z.string().trim().min(16, "Paste the whole signing secret").max(500) }), body);
    const c = await this.svc.conn(u.tenantId as string, p.key);
    if (!c) throw new BadRequestException("Save the connection settings first");
    await this.prisma.integrationConnection.update({ where: { id: c.id }, data: { webhookSecretEnc: encryptSecret(b.secret) } });
    await this.audit.log(u, "integration.webhook_secret_saved", { entityType: "Integration", entityId: p.key });
    return this.get(u, key);
  }

  @SuperOnly()
  @Post(":provider/test")
  async test(@CurrentUser() u: AuthUser, @Param("provider") key: string) {
    const p = this.provider(u, key, "full");
    consoleOnly(key);
    const c = await this.svc.conn(u.tenantId as string, p.key);
    if (!c?.baseUrl) throw new BadRequestException("Save the connection settings first");
    const r = await this.svc.test(c);
    await this.audit.log(u, r.status === "CONNECTED" ? "integration.test_passed" : "integration.test_failed", { entityType: "Integration", entityId: p.key, details: { error: r.lastError } });
    return this.get(u, key);
  }

  @SuperOnly()
  @Post(":provider/disconnect")
  async disconnect(@CurrentUser() u: AuthUser, @Param("provider") key: string) {
    const p = this.provider(u, key, "full");
    consoleOnly(key);
    const c = await this.svc.conn(u.tenantId as string, p.key);
    if (!c) throw new NotFoundException("Not configured");
    await this.prisma.integrationConnection.update({ where: { id: c.id }, data: { status: "NOT_CONFIGURED", disconnectedAt: new Date(), syncingSince: null, lastFailureCode: null, credentialsEnc: null, webhookSecretEnc: null, lastError: null } });
    await this.prisma.integrationUserLink.deleteMany({ where: { tenantId: c.tenantId, provider: p.key } });
    await this.audit.log(u, "integration.disconnected", { entityType: "Integration", entityId: p.key });
    return this.get(u, key);
  }

  @Get(":provider/logs")
  async logs(@CurrentUser() u: AuthUser, @Param("provider") key: string, @Query("status") status?: string) {
    const p = this.provider(u, key);
    const rows = await this.prisma.integrationLog.findMany({ where: { tenantId: u.tenantId as string, provider: p.key, ...(status ? { status } : {}) }, orderBy: { createdAt: "desc" }, take: 200 });
    // Payloads are only shown to Super Admins
    return rows.map((r) => (u.level === "super" ? r : { ...r, payload: null }));
  }

  @Post("logs/:id/retry")
  async retry(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const l = await this.prisma.integrationLog.findFirst({ where: { id, tenantId: u.tenantId as string } });
    if (!l) throw new NotFoundException("Log entry not found");
    this.provider(u, l.provider, "edit");
    const r = await this.svc.retry(u.tenantId as string, id, u.id);
    await this.audit.log(u, "integration.retried", { entityType: "IntegrationLog", entityId: id, details: { provider: l.provider, action: l.action } });
    return r;
  }

  // ----- SampForce
  @Post("sampforce/sync")
  async sync(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    this.provider(u, "sampforce", "edit");
    const b = parse(z.object({ what: z.array(z.enum(["rfqs", "clients", "profiles"])).min(1).default(["clients", "profiles", "rfqs"]) }), body ?? {});
    const r = await this.svc.sampforcePull(u.tenantId as string, u.id, b.what).catch((e) => { throw e instanceof HttpException ? e : new BadRequestException((e as Error).message); });
    await this.audit.log(u, "integration.sync", { entityType: "Integration", entityId: "sampforce", details: { ...r, what: b.what } });
    return r;
  }

  @Post("sampforce/push")
  async push(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    this.provider(u, "sampforce", "edit");
    const b = parse(z.object({ kind: z.enum(["client", "profile", "bid", "document"]), id: z.string() }), body);
    if ((b.kind === "client" || b.kind === "profile") && !can(u, "clients", "view")) throw new ForbiddenException("You cannot open clients");
    if (b.kind === "bid" || b.kind === "document") {
      const ok = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: b.id }), select: { id: true } });
      if (!ok) throw new NotFoundException("Bid not found");
    }
    const r = await this.svc.sampforcePush(u.tenantId as string, b.kind, b.id, { selling: can(u, "view_selling") }).catch((e) => { throw new BadRequestException((e as Error).message); });
    await this.audit.log(u, "integration.push", { entityType: "Integration", entityId: "sampforce", details: b });
    return r;
  }

  // ----- SampTrek
  @Post("samptrek/push/:bidId")
  async pushProject(@CurrentUser() u: AuthUser, @Param("bidId") bidId: string, @Body() body: unknown) {
    this.provider(u, "samptrek", "edit");
    const o = ((await this.svc.conn(u.tenantId as string, "samptrek"))?.options ?? {}) as { needsRelease?: boolean };
    if (o.needsRelease && u.level === "member") throw new ForbiddenException("A Super Admin or an Admin releases won bids for SampTrek");
    const extra = parse(z.object({ projectName: z.string().trim().max(200).optional(), description: z.string().max(5000).optional(), startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")), expectedCompletion: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")), location: z.string().max(300).optional(), documentUrls: z.array(z.string().url().startsWith("https://")).max(20).optional() }), body ?? {});
    const ok = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: bidId }), select: { id: true } });
    if (!ok) throw new NotFoundException("Bid not found");
    const r = await this.svc.samptrekPush(u.tenantId as string, bidId, { ...extra, startDate: extra.startDate || undefined, expectedCompletion: extra.expectedCompletion || undefined }, { byId: u.id });
    await this.audit.log(u, "integration.push", { entityType: "Integration", entityId: "samptrek", details: { bidId } });
    return r;
  }

  // ----- SampConnect
  /** A Super Admin confirms how channels are made in their SampConnect; bid and client chats stay hidden until then. */
  @SuperOnly()
  @Put("sampconnect/private-chats")
  async privateChats(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    this.provider(u, "sampconnect", "full");
    const { on } = parse(z.object({ on: z.boolean() }), body);
    const c = await this.svc.conn(u.tenantId as string, "sampconnect");
    if (!c?.credentialsEnc) throw new BadRequestException("SampConnect is still being prepared for your organisation. Try again in a minute.");
    await this.prisma.integrationConnection.update({ where: { id: c.id }, data: { options: { ...(c.options as object), privateChats: on } } });
    await this.audit.log(u, "integration.updated", { entityType: "Integration", entityId: "sampconnect", details: { options: { privateChats: on } } });
    return this.get(u, "sampconnect");
  }

  /** Opens the chat of one bid, RFQ or client. The service checks that this person may see the record. */
  @HttpCode(200)
  @Post("sampconnect/open")
  async open(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    this.provider(u, "sampconnect", "edit");
    const b = parse(z.object({ type: z.enum(["bid", "rfq", "client"]), id: z.string().min(1).max(100) }), body);
    const r = await this.svc.sampconnectOpen(u, b.type, b.id).catch(asHttp);
    await this.audit.log(u, "integration.chat_opened", { entityType: { bid: "bid", rfq: "rfq", client: "company" }[b.type], entityId: b.id, details: { provider: "sampconnect" } });
    return r;
  }

  /** The people this person may message, by role, and the group chats they belong to. */
  @Get("sampconnect/directory")
  async directory(@CurrentUser() u: AuthUser) {
    this.provider(u, "sampconnect");
    return this.chats.list(u);
  }

  /** Opens a one-to-one or group chat. The service checks that this person may use it. */
  @HttpCode(200)
  @Post("sampconnect/directory/open")
  async openChat(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    this.provider(u, "sampconnect", "edit");
    const b = parse(z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("person"), id: z.string().min(1).max(100) }),
      z.object({ kind: z.literal("team"), id: z.string().min(1).max(100) }),
      z.object({ kind: z.literal("admins") }),
      z.object({ kind: z.literal("organisation") }),
    ]), body);
    const { entity, url } = await this.chats.open(u, b).catch(asHttp);
    await this.audit.log(u, "integration.chat_opened", { entityType: entity.type, entityId: entity.id, details: { provider: "sampconnect", kind: b.kind } });
    return { url };
  }

  @SuperOnly()
  @Get("sampconnect/people")
  people(@CurrentUser() u: AuthUser) {
    this.provider(u, "sampconnect", "full");
    return this.svc.sampconnectPeople(u.tenantId as string);
  }

  @SuperOnly()
  @Post("sampconnect/sync-users")
  async syncUsers(@CurrentUser() u: AuthUser) {
    this.provider(u, "sampconnect", "full");
    const r = await this.svc.sampconnectSyncUsers(u.tenantId as string).catch(asHttp);
    await this.audit.log(u, "integration.users_synced", { entityType: "Integration", entityId: "sampconnect", details: r });
    return r;
  }
}

/** Projects > SampTrek Tracking. Read-only visibility into execution; SampTrek stays the system of record. */
@RequireFeature("samptrek", "view")
@Controller("projects")
export class ProjectsController {
  constructor(private prisma: PrismaService) {}

  @Get()
  async list(@CurrentUser() u: AuthUser, @Query() q: Record<string, string>) {
    const bids = await this.prisma.bid.findMany({ where: await bidWhere(this.prisma, u, { archivedAt: null, status: { in: ["won", "partially_won", "converted_to_project"] } }), select: { id: true, ref: true, title: true, awardedValue: true, currency: true, clientId: true, client: { select: { name: true } }, ownerId: true } });
    const bm = new Map(bids.map((b) => [b.id, b]));
    const all = await this.prisma.projectTracking.findMany({ where: { tenantId: u.tenantId as string, bidId: { in: [...bm.keys()] } }, orderBy: { updatedAt: "desc" } });
    const from = q.from ? new Date(q.from) : null;
    const to = q.to ? new Date(`${q.to}T23:59:59Z`) : null;
    const term = (q.q ?? "").toLowerCase();
    const rows = all.filter((r) => {
      const b = bm.get(r.bidId!)!;
      if (q.clientId && b.clientId !== q.clientId) return false;
      if (q.status && (r.projectStatus ?? (r.pushStatus === "PUSHED" ? "awaiting_update" : "pending")) !== q.status) return false;
      if (q.payment && (r.paymentStatus ?? "unknown") !== q.payment) return false;
      if (term && !`${r.name} ${b.ref} ${b.client.name} ${r.externalId ?? ""}`.toLowerCase().includes(term)) return false;
      if (from && r.createdAt < from) return false;
      if (to && r.createdAt > to) return false;
      return true;
    });
    const selling = can(u, "view_selling");
    const money = (v: unknown) => (selling ? v : null);
    const items = rows.map((r) => ({ ...r, totalValue: money(r.totalValue), paidAmount: money(r.paidAmount), outstandingAmount: money(r.outstandingAmount), bid: { ...bm.get(r.bidId!), awardedValue: money(bm.get(r.bidId!)?.awardedValue) } }));
    const pushed = all.filter((r) => r.pushStatus === "PUSHED");
    const st = (r: (typeof all)[number]) => (r.projectStatus ?? "").toLowerCase();
    return {
      items,
      clients: [...new Map(bids.map((b) => [b.clientId, { id: b.clientId, name: b.client.name }])).values()],
      kpis: {
        transferred: pushed.length,
        active: pushed.filter((r) => !r.closedAt && !["completed", "closed", "on_hold", "cancelled"].includes(st(r))).length,
        inProgress: pushed.filter((r) => ["in_progress", "fieldwork", "active"].includes(st(r)) || ((r.progress ?? 0) > 0 && (r.progress ?? 0) < 100 && !r.closedAt)).length,
        completed: all.filter((r) => st(r) === "completed" || r.progress === 100).length,
        closed: all.filter((r) => r.closedAt).length,
        pending: all.filter((r) => r.pushStatus !== "PUSHED").length,
        paymentPending: all.filter((r) => r.paymentStatus && r.paymentStatus !== "paid").length,
        fullyPaid: all.filter((r) => r.paymentStatus === "paid").length,
        wonNotTracked: bids.filter((b) => !all.some((r) => r.bidId === b.id)).length,
      },
    };
  }

  @Get(":id")
  async get(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const t = await this.prisma.projectTracking.findFirst({ where: { id, tenantId: u.tenantId as string } });
    if (!t?.bidId) throw new NotFoundException("Project not found");
    const bid = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: t.bidId }), include: { client: { select: { name: true } } } });
    if (!bid) throw new NotFoundException("Project not found");
    const logs = await this.prisma.integrationLog.findMany({ where: { tenantId: t.tenantId, provider: "samptrek", OR: [{ entityId: t.bidId }, { externalId: t.externalId ?? "__none__" }] }, orderBy: { createdAt: "desc" }, take: 50, select: { id: true, direction: true, action: true, status: true, message: true, createdAt: true } });
    const selling = can(u, "view_selling");
    return { ...t, totalValue: selling ? t.totalValue : null, paidAmount: selling ? t.paidAmount : null, outstandingAmount: selling ? t.outstandingAmount : null, bid: { id: bid.id, ref: bid.ref, title: bid.title, client: bid.client.name, status: bid.status, currency: bid.currency, awardedValue: selling ? bid.awardedValue : null }, timeline: logs };
  }
}

/**
 * Inbound webhooks from Sampledge applications.
 * Signed with HMAC-SHA256 over "<timestamp>.<raw body>" using the secret shown once in SampBidx.
 * Headers: X-Samp-Timestamp (unix seconds), X-Samp-Event-Id (unique), X-Samp-Signature: sha256=<hex>.
 * SampConnect signs the same text but sends Sampledge-Signature: t=<unix seconds>,v1=<hex>, with the event id and type inside the signed body.
 */
@Controller("hooks")
export class WebhooksController {
  constructor(private prisma: PrismaService, private svc: IntegrationsService, private audit: AuditService, private projects: ProjectSyncService, private senders: SendersService) {}

  @ServerToServer()
  @HttpCode(200)
  @Post(":provider/:slug")
  async receive(@Param("provider") provider: string, @Param("slug") slug: string, @Req() req: Request & { rawBody?: Buffer }, @Headers() h: Record<string, string>) {
    const p = providerByKey(provider);
    const tenant = p ? await this.prisma.tenant.findUnique({ where: { slug } }) : null;
    if (!p || !tenant) throw new NotFoundException("Unknown endpoint");
    const c = await this.svc.conn(tenant.id, p.key);
    if (!c?.webhookSecretEnc || !c.enabled || !(await this.svc.allocated(tenant.id, p.key))) throw new NotFoundException("Unknown endpoint");
    const body = (req.body ?? {}) as { event?: string; id?: unknown; type?: unknown; tenantId?: unknown; data?: Record<string, unknown> };
    const own = p.providerSecret ? parseSampledgeSignature(h["sampledge-signature"]) : null;
    const ts = p.providerSecret ? own?.timestamp ?? 0 : Number(h["x-samp-timestamp"]);
    const eventId = String((p.providerSecret ? body.id : h["x-samp-event-id"]) ?? "").slice(0, 200);
    const sigs = p.providerSecret ? own?.signatures ?? [] : [String(h["x-samp-signature"] ?? "").replace(/^sha256=/, "")];
    const raw = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));
    if (!ts || Math.abs(Date.now() / 1000 - ts) > 300) throw new ForbiddenException("Timestamp missing or outside the 5 minute window");
    if (!eventId) throw new BadRequestException(p.providerSecret ? "The event has no id" : "X-Samp-Event-Id is required");
    const expected = createHmac("sha256", decryptSecret(c.webhookSecretEnc)).update(`${ts}.`).update(raw).digest("hex");
    if (!sigs.some((sig) => sig.length === expected.length && timingSafeEqual(Buffer.from(sig), Buffer.from(expected)))) {
      await this.svc.writeLog(c, { direction: "INBOUND", action: "webhook", status: "FAILED", message: "Invalid signature" });
      throw new ForbiddenException("Invalid signature");
    }
    try {
      await this.prisma.webhookEvent.create({ data: { tenantId: tenant.id, provider: p.key, eventId } });
    } catch {
      return { ok: true, duplicate: true };
    }
    const event = String((p.providerSecret ? body.type : body.event) ?? "").slice(0, 100);
    if (event === "sampforce.ping") {
      await this.svc.writeLog(c, { direction: "INBOUND", action: "webhook:sampforce.ping", status: "SUCCESS", externalId: eventId, message: "Test message received and signature verified. Nothing stored." });
      return { ignored: true };
    }
    if (!p.webhookEvents.some((e) => e.event === event)) {
      await this.svc.writeLog(c, { direction: "INBOUND", action: `webhook:${event || "unknown"}`, status: "SKIPPED", externalId: eventId, message: "Event type not handled" });
      return { ignored: true };
    }
    if (((c.mapping as { eventsOff?: string[] }).eventsOff ?? []).includes(event) || (p.key === "sampforce" && !/^(rfq|activity)\./.test(event) && !this.svc.rulesOf(c).clients)) {
      await this.svc.writeLog(c, { direction: "INBOUND", action: `webhook:${event}`, status: "SKIPPED", externalId: eventId, message: "This kind of message is switched off in SampBidx" });
      return { ok: true, ignored: true };
    }
    const d = body.data ?? {};
    try {
      if (p.key === "sampconnect") {
        await this.svc.sampconnectEvent(c, eventId, typeof body.tenantId === "string" ? body.tenantId : null, d);
        return { ok: true };
      }
      let result: unknown = null;
      if (p.key === "sampforce") {
        result = event.startsWith("activity.") ? await this.senders.activity(tenant.id, d) : event.startsWith("rfq.") ? await this.svc.upsertRfq(tenant.id, null, d, c) : await this.svc.upsertCompany(tenant.id, null, d, event.startsWith("company_profile"), c);
      } else if (p.key === "samptrek") {
        result = await this.projects.event(tenant.id, event, d);
      }
      await this.svc.writeLog(c, { direction: "INBOUND", action: `webhook:${event}`, status: "SUCCESS", externalId: eventId, message: String(result) });
      return { ok: true };
    } catch (e) {
      await this.svc.writeLog(c, { direction: "INBOUND", action: `webhook:${event}`, status: "FAILED", externalId: eventId, message: reasonOf(e), ...(p.key === "sampconnect" ? {} : { payload: body as object }) }); // a chat message is never stored
      // Allow the sender to retry with the same event id
      await this.prisma.webhookEvent.deleteMany({ where: { tenantId: tenant.id, provider: p.key, eventId } });
      throw new BadRequestException(reasonOf(e));
    }
  }
}
