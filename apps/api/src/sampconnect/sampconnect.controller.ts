import { BadRequestException, Body, Controller, Get, HttpCode, NotFoundException, Param, Post, Put } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { AllowWhenLocked, CurrentUser, Platform, Public, SuperOnly } from "../common/decorators";
import type { AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { rateLimit } from "../common/ratelimit";
import { withTeamsBelow } from "../common/organisation";
import { assertSafeBaseUrl } from "../integrations/integrations.service";
import { readConnectionCode } from "./partner.client";
import { SampConnectService } from "./sampconnect.service";

/**
 * SampConnect inside SampBidX. Not tied to a feature, plan or team: only the Console's switch per client and the
 * Super Admin's switch per person turn it off.
 */
@Controller()
export class SampConnectController {
  constructor(private prisma: PrismaService, private audit: AuditService, private sc: SampConnectService) {}

  /** Read by the web server for its security headers: the one address our pages may show in a frame. */
  @Public()
  @Get("public/sampconnect-frame")
  async frame() { return { origin: await this.sc.frameOrigin() }; }

  @AllowWhenLocked()
  @Get("sampconnect/chat/status")
  status(@CurrentUser() u: AuthUser) { return this.sc.status(u); }

  /** A one-use address that signs in only the person who asks. Never logged or stored. */
  @AllowWhenLocked()
  @HttpCode(200)
  @Post("sampconnect/chat/launch")
  launch(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    rateLimit(`sampconnect:${u.id}`, 30, 60_000, "SampConnect was opened too often. Please wait a minute and try again.");
    const b = parse(z.object({ view: z.enum(["embed", "tab"]).default("embed"), conversationId: z.string().min(1).max(200).optional(), withUserId: z.string().min(1).max(100).optional(), support: z.boolean().optional() }), body ?? {});
    if ([b.conversationId, b.withUserId, b.support].filter(Boolean).length > 1) throw new BadRequestException("Choose one chat");
    return this.sc.launch(u, b);
  }

  @SuperOnly()
  @Get("sampconnect/access")
  access(@CurrentUser() u: AuthUser) { return this.sc.access(u.tenantId as string); }

  /** Switches SampConnect off or on for people, or for everybody in a team and the teams below it. */
  @SuperOnly()
  @Put("sampconnect/access")
  async setAccess(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ off: z.boolean(), userIds: z.array(z.string()).max(1000).default([]), teamId: z.string().optional() }), body);
    const tenantId = u.tenantId as string;
    if (b.teamId && !(await this.prisma.workspace.findFirst({ where: { id: b.teamId, tenantId } }))) throw new NotFoundException("Team not found");
    const people = await this.prisma.user.findMany({
      where: { tenantId, status: { not: "ARCHIVED" }, OR: [{ id: { in: b.userIds } }, ...(b.teamId ? [{ workspaceId: { in: await withTeamsBelow(this.prisma, tenantId, [b.teamId]) } }] : [])] },
      select: { id: true },
    });
    if (!people.length) throw new BadRequestException(b.teamId ? "Nobody is in this team" : "Choose at least one person");
    await this.sc.setAccess(tenantId, people.map((p) => p.id), b.off);
    await this.audit.log(u, b.off ? "sampconnect.turned_off" : "sampconnect.turned_on", { entityType: b.teamId ? "Workspace" : "User", entityId: b.teamId ?? (people.length === 1 ? people[0].id : undefined), details: { people: people.length } });
    return this.sc.access(tenantId);
  }
}

/** Console Admin > Feature & Integration Permissions > SampConnect */
@Platform()
@Controller("console/sampconnect")
export class ConsoleSampConnectController {
  constructor(private prisma: PrismaService, private audit: AuditService, private sc: SampConnectService) {}

  @Get()
  overview() { return this.sc.overview(); }

  @Put()
  async save(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const { code, ...given } = parse(z.object({
      code: z.string().trim().min(1, "Paste the connection code").max(2000).optional(),
      url: z.string().trim().url("Enter a valid address").max(500).optional(), enabled: z.boolean().optional(),
      key: z.string().trim().max(500).regex(/^pk_sampbidx_\S{8,}$/, "Paste the SampBidx key from the SampConnect Console. It starts with pk_sampbidx_").optional(),
    }), body);
    const b = { ...given, ...(code ? this.codeOf(code) : {}) };
    if (b.url) await assertSafeBaseUrl(b.url);
    if (b.url !== undefined || b.key !== undefined) {
      const now = await this.sc.config();
      if (!b.key && !now?.partnerKeyEnc) throw new BadRequestException({ message: "Paste the key from SampConnect", fields: [{ path: "key", message: "Required" }] });
      if (!b.url && !now?.url) throw new BadRequestException({ message: "Enter the address of SampConnect", fields: [{ path: "url", message: "Required" }] });
    }
    const tested = await this.sc.saveConfig(u.id, b);
    await this.audit.log(u, "sampconnect.settings_updated", { tenantId: null, entityType: "SampConnect", details: { ...(b.url ? { url: b.url } : {}), keyChanged: !!b.key, ...(b.enabled === undefined ? {} : { enabled: b.enabled }) } });
    return { ...(await this.sc.overview()), partnerName: tested?.partnerName ?? null };
  }

  private codeOf(code: string) {
    try { return readConnectionCode(code); }
    catch (e) { throw new BadRequestException({ message: (e as Error).message, fields: [{ path: "code", message: (e as Error).message }] }); }
  }

  @HttpCode(200)
  @Post("test")
  async test(@CurrentUser() u: AuthUser) {
    const now = await this.sc.config();
    if (!now?.url || !now.partnerKeyEnc) throw new BadRequestException("Paste the connection code first");
    const r = await this.sc.test();
    await this.audit.log(u, r.status === "CONNECTED" ? "sampconnect.test_passed" : "sampconnect.test_failed", { tenantId: null, entityType: "SampConnect", details: { error: r.lastError } });
    return { ...(await this.sc.overview()), partnerName: r.partnerName ?? null };
  }

  private async client(id: string) {
    const t = await this.prisma.tenant.findUnique({ where: { id }, select: { id: true } });
    if (!t) throw new NotFoundException("Client not found");
    return t.id;
  }

  /** Gives SampConnect to this client or takes it away. */
  @Put(":tenantId")
  async give(@CurrentUser() u: AuthUser, @Param("tenantId") id: string, @Body() body: unknown) {
    const b = parse(z.object({ given: z.boolean() }), body), tenantId = await this.client(id);
    await this.sc.give(tenantId, b.given);
    await this.audit.log(u, b.given ? "sampconnect.given" : "sampconnect.taken_away", { tenantId, entityType: "Tenant", entityId: tenantId });
    return this.sc.overview();
  }

  @HttpCode(200)
  @Post(":tenantId/retry")
  async retry(@CurrentUser() u: AuthUser, @Param("tenantId") id: string) {
    const tenantId = await this.client(id);
    await this.sc.retry(tenantId);
    await this.audit.log(u, "sampconnect.retried", { tenantId, entityType: "Tenant", entityId: tenantId });
    return this.sc.overview();
  }

  /** Ends a connection the client once made by hand; the platform looks after it from then on. */
  @HttpCode(200)
  @Post(":tenantId/automatic")
  async automatic(@CurrentUser() u: AuthUser, @Param("tenantId") id: string) {
    const tenantId = await this.client(id);
    await this.sc.makeAutomatic(tenantId);
    await this.audit.log(u, "sampconnect.made_automatic", { tenantId, entityType: "Tenant", entityId: tenantId });
    return this.sc.overview();
  }

  /** Opens SampConnect in its own tab as this Console Admin, a guest who sees only their own chats. */
  @HttpCode(200)
  @Post(":tenantId/chat")
  async chat(@CurrentUser() u: AuthUser, @Param("tenantId") id: string) {
    rateLimit(`sampconnect:${u.id}`, 30, 60_000, "SampConnect was opened too often. Please wait a minute and try again.");
    const tenantId = await this.client(id);
    const r = await this.sc.consoleChat(tenantId, u.id);
    await this.audit.log(u, "sampconnect.console_chat_opened", { tenantId, entityType: "Tenant", entityId: tenantId });
    return r;
  }
}
