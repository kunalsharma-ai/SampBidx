import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Patch, Post, Query } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { AllowWhenLocked, CurrentUser, Platform, RequireFeature } from "../common/decorators";
import type { AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { NotifyService } from "../notifications/notify.service";
import { EventsService } from "../realtime/events.service";
import { FilesService } from "../files/files.service";

const STATUSES = ["OPEN", "IN_PROGRESS", "AWAITING_RESPONSE", "RESOLVED", "CLOSED"] as const;
const PRIORITIES = ["LOW", "NORMAL", "HIGH", "URGENT"] as const;
const CATEGORIES = ["GENERAL", "BILLING", "TECHNICAL", "ACCOUNT", "FEATURE_REQUEST", "INTEGRATION"] as const;

const newTicket = z.object({
  subject: z.string().trim().min(3, "Add a short subject").max(160),
  category: z.enum(CATEGORIES).default("GENERAL"),
  priority: z.enum(PRIORITIES).default("NORMAL"),
  body: z.string().trim().min(1, "Write your message").max(10000),
  attachmentIds: z.array(z.string()).max(10).optional(),
});
const reply = z.object({ body: z.string().trim().min(1, "Write your message").max(10000), attachmentIds: z.array(z.string()).max(10).optional() });

async function withFiles<T extends { attachmentIds: string[] }>(files: FilesService, msgs: T[]) {
  const meta = new Map((await files.meta(msgs.flatMap((m) => m.attachmentIds))).map((f) => [f.id, f]));
  return msgs.map((m) => ({ ...m, attachments: m.attachmentIds.map((id) => meta.get(id)).filter(Boolean) }));
}

/**
 * SAMPBIDX Help & Support, Super Workspace side.
 * The feature is only offered at the super level, so Bid Manager and Bid Executive users never reach these routes.
 */
@AllowWhenLocked()
@Controller("support")
export class SupportController {
  constructor(private prisma: PrismaService, private audit: AuditService, private notify: NotifyService, private events: EventsService, private files: FilesService) {}

  private async consoleIds() {
    return (await this.prisma.user.findMany({ where: { isPlatform: true, status: "ACTIVE" }, select: { id: true } })).map((u) => u.id);
  }

  @RequireFeature("support_chat", "view")
  @Get("tickets")
  async list(@CurrentUser() u: AuthUser, @Query("status") status?: string) {
    const rows = await this.prisma.supportTicket.findMany({
      where: { tenantId: u.tenantId as string, ...(status && (STATUSES as readonly string[]).includes(status) ? { status } : {}) },
      orderBy: { lastMessageAt: "desc" }, take: 200,
    });
    return rows.map((t) => ({ ...t, unread: !t.tenantReadAt || t.tenantReadAt < t.lastMessageAt }));
  }

  @RequireFeature("support_chat", "edit")
  @Post("tickets")
  async create(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(newTicket, body);
    const attachmentIds = await this.files.ownIds(u, "support", b.attachmentIds);
    const tenant = await this.prisma.tenant.findUniqueOrThrow({ where: { id: u.tenantId as string } });
    const t = await this.prisma.supportTicket.create({
      data: { tenantId: tenant.id, subject: b.subject, category: b.category, priority: b.priority, createdById: u.id, tenantReadAt: new Date(), messages: { create: { authorId: u.id, fromConsole: false, body: b.body, attachmentIds } } },
    });
    await this.audit.log(u, "support.ticket_created", { entityType: "SupportTicket", entityId: t.id, details: { number: t.number, priority: t.priority } });
    await this.notify.send(await this.consoleIds(), { category: "support_message", type: "support.ticket", params: { number: t.number, tenant: tenant.name, subject: t.subject }, link: `/console/support/${t.id}`, tenantId: null });
    return t;
  }

  @RequireFeature("support_chat", "view")
  @Get("tickets/:id")
  async get(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const t = await this.prisma.supportTicket.findFirst({ where: { id, tenantId: u.tenantId as string }, include: { messages: { orderBy: { createdAt: "asc" } } } });
    if (!t) throw new NotFoundException("Ticket not found");
    await this.prisma.supportTicket.update({ where: { id }, data: { tenantReadAt: new Date() } });
    const authors = await this.prisma.user.findMany({ where: { id: { in: [...new Set(t.messages.map((m) => m.authorId))] } }, select: { id: true, name: true, isPlatform: true } });
    const byId = new Map(authors.map((a) => [a.id, a]));
    return {
      ...t,
      messages: (await withFiles(this.files, t.messages)).map((m) => ({ ...m, author: m.fromConsole ? "SampBidX Support" : byId.get(m.authorId)?.name ?? "User" })),
      seenByConsoleAt: t.consoleReadAt,
    };
  }

  @RequireFeature("support_chat", "edit")
  @Post("tickets/:id/messages")
  async reply(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(reply, body);
    const t = await this.prisma.supportTicket.findFirst({ where: { id, tenantId: u.tenantId as string } });
    if (!t) throw new NotFoundException("Ticket not found");
    if (t.status === "CLOSED") throw new BadRequestException("This ticket is closed. Reopen it to reply.");
    const attachmentIds = await this.files.ownIds(u, "support", b.attachmentIds);
    const now = new Date();
    const m = await this.prisma.supportMessage.create({ data: { ticketId: id, authorId: u.id, fromConsole: false, body: b.body, attachmentIds } });
    await this.prisma.supportTicket.update({ where: { id }, data: { lastMessageAt: now, tenantReadAt: now, ...(t.status === "AWAITING_RESPONSE" || t.status === "RESOLVED" ? { status: "OPEN" } : {}) } });
    const to = t.assigneeId ? [t.assigneeId] : await this.consoleIds();
    await this.notify.send(to, { category: "support_message", type: "support.message", params: { number: t.number }, link: `/console/support/${t.id}`, tenantId: null });
    this.events.publish(to, "support", { ticketId: id });
    return m;
  }

  /** The client can resolve, close or reopen its own ticket. */
  @RequireFeature("support_chat", "edit")
  @Post("tickets/:id/status")
  async status(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ status: z.enum(["RESOLVED", "CLOSED", "OPEN"]) }), body);
    const t = await this.prisma.supportTicket.findFirst({ where: { id, tenantId: u.tenantId as string } });
    if (!t) throw new NotFoundException("Ticket not found");
    return setStatus(this.prisma, this.audit, this.notify, u, t, b.status, false, t.assigneeId ? [t.assigneeId] : await this.consoleIds());
  }
}

async function setStatus(prisma: PrismaService, audit: AuditService, notify: NotifyService, u: AuthUser, t: { id: string; number: number; status: string; tenantId: string }, status: string, fromConsole: boolean, notifyIds: string[]) {
  if (t.status === status) return { ok: true };
  const now = new Date();
  const updated = await prisma.supportTicket.update({
    where: { id: t.id },
    data: { status, lastMessageAt: now, resolvedAt: status === "RESOLVED" ? now : status === "OPEN" ? null : undefined, closedAt: status === "CLOSED" ? now : status === "OPEN" ? null : undefined, messages: { create: { authorId: u.id, fromConsole, body: `status:${t.status}->${status}`, system: true } } },
  });
  await audit.log(u, status === "OPEN" ? "support.ticket_reopened" : "support.ticket_status", { tenantId: t.tenantId, entityType: "SupportTicket", entityId: t.id, details: { from: t.status, to: status } });
  await notify.send(notifyIds, { category: "support_message", type: "support.status", params: { number: t.number, status }, link: fromConsole ? `/super/support/${t.id}` : `/console/support/${t.id}`, tenantId: fromConsole ? t.tenantId : null });
  return updated;
}

/** SAMPBIDX Help & Support, Console side. Console Admins see tickets, not any other client data. */
@Platform()
@Controller("console/support")
export class ConsoleSupportController {
  constructor(private prisma: PrismaService, private audit: AuditService, private notify: NotifyService, private events: EventsService, private files: FilesService) {}

  @Get("tickets")
  async list(@Query("status") status?: string, @Query("tenantId") tenantId?: string) {
    const rows = await this.prisma.supportTicket.findMany({
      where: { ...(status && (STATUSES as readonly string[]).includes(status) ? { status } : {}), ...(tenantId ? { tenantId } : {}) },
      orderBy: { lastMessageAt: "desc" }, take: 300,
    });
    const tenants = await this.prisma.tenant.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.tenantId))] } }, select: { id: true, name: true } });
    const tn = new Map(tenants.map((t) => [t.id, t.name]));
    const counts = await this.prisma.supportTicket.groupBy({ by: ["status"], _count: true });
    return { items: rows.map((t) => ({ ...t, tenantName: tn.get(t.tenantId), unread: !t.consoleReadAt || t.consoleReadAt < t.lastMessageAt })), counts: Object.fromEntries(counts.map((c) => [c.status, c._count])) };
  }

  @Get("agents")
  async agents() {
    return this.prisma.user.findMany({ where: { isPlatform: true, status: "ACTIVE" }, select: { id: true, name: true, email: true } });
  }

  @Get("tickets/:id")
  async get(@Param("id") id: string) {
    const t = await this.prisma.supportTicket.findUnique({ where: { id }, include: { messages: { orderBy: { createdAt: "asc" } } } });
    if (!t) throw new NotFoundException("Ticket not found");
    await this.prisma.supportTicket.update({ where: { id }, data: { consoleReadAt: new Date() } });
    const [tenant, authors] = await Promise.all([
      this.prisma.tenant.findUnique({ where: { id: t.tenantId }, select: { id: true, name: true } }),
      this.prisma.user.findMany({ where: { id: { in: [...new Set(t.messages.map((m) => m.authorId))] } }, select: { id: true, name: true } }),
    ]);
    const byId = new Map(authors.map((a) => [a.id, a.name]));
    return { ...t, tenant, messages: (await withFiles(this.files, t.messages)).map((m) => ({ ...m, author: byId.get(m.authorId) ?? "User" })), seenByClientAt: t.tenantReadAt };
  }

  @Post("tickets/:id/messages")
  async reply(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(reply, body);
    const t = await this.prisma.supportTicket.findUnique({ where: { id } });
    if (!t) throw new NotFoundException("Ticket not found");
    if (t.status === "CLOSED") throw new BadRequestException("This ticket is closed. Reopen it to reply.");
    const attachmentIds = await this.files.ownIds(u, "support", b.attachmentIds, null);
    const now = new Date();
    const m = await this.prisma.supportMessage.create({ data: { ticketId: id, authorId: u.id, fromConsole: true, body: b.body, attachmentIds } });
    await this.prisma.supportTicket.update({ where: { id }, data: { lastMessageAt: now, consoleReadAt: now, status: t.status === "OPEN" ? "IN_PROGRESS" : t.status, assigneeId: t.assigneeId ?? u.id } });
    const to = [t.createdById, ...(await this.notify.superAdmins(t.tenantId))];
    await this.notify.send(to, { category: "support_message", type: "support.message", params: { number: t.number }, link: `/super/support/${t.id}`, tenantId: t.tenantId });
    this.events.publish(to, "support", { ticketId: id });
    return m;
  }

  @Patch("tickets/:id")
  async update(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ status: z.enum(STATUSES).optional(), priority: z.enum(PRIORITIES).optional(), assigneeId: z.string().nullable().optional() }), body);
    const t = await this.prisma.supportTicket.findUnique({ where: { id } });
    if (!t) throw new NotFoundException("Ticket not found");
    if (b.assigneeId) {
      const ok = await this.prisma.user.findFirst({ where: { id: b.assigneeId, isPlatform: true } });
      if (!ok) throw new BadRequestException("Tickets can only be assigned to Console administrators");
    }
    if (b.priority || b.assigneeId !== undefined) {
      await this.prisma.supportTicket.update({ where: { id }, data: { priority: b.priority, assigneeId: b.assigneeId } });
      await this.audit.log(u, "support.ticket_updated", { tenantId: t.tenantId, entityType: "SupportTicket", entityId: id, details: { priority: b.priority, assigneeId: b.assigneeId } });
    }
    if (b.status) await setStatus(this.prisma, this.audit, this.notify, u, t, b.status, true, [t.createdById, ...(await this.notify.superAdmins(t.tenantId))]);
    return this.prisma.supportTicket.findUnique({ where: { id } });
  }
}
