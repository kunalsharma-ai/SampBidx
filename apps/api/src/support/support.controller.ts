import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, NotFoundException, Param, Post, Res } from "@nestjs/common";
import type { Response } from "express";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { AllowWhenLocked, CurrentUser, Platform, SuperOnly } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { sendCsv } from "../common/csv";
import { rateLimit } from "../common/ratelimit";
import { parse, z } from "../common/zod";
import { fileList, ofClient } from "../chat/chat.controller";
import { NotifyService } from "../notifications/notify.service";
import { SampConnectService } from "../sampconnect/sampconnect.service";

const PAGE = 500;
const HEAD = ["Ticket", "Subject", "Category", "Priority", "Status", "Date (UTC)", "From", "Message", "Files"];

/** Old support tickets with their messages, page by page. `tenantId` null: of every client, with the client's name. */
async function* tickets(prisma: PrismaService, tenantId: string | null) {
  const clients = tenantId ? null : new Map((await prisma.tenant.findMany({ select: { id: true, name: true } })).map((t) => [t.id, t.name]));
  for (let after = 0; ;) {
    const rows = await prisma.supportTicket.findMany({ where: { number: { gt: after }, ...(tenantId ? { tenantId } : {}) }, orderBy: { number: "asc" }, take: PAGE, include: { messages: { where: { system: false }, orderBy: { createdAt: "asc" } } } });
    const messages = rows.flatMap((t) => t.messages);
    const [people, files] = await Promise.all([
      prisma.user.findMany({ where: { id: { in: [...new Set(messages.map((m) => m.authorId))] } }, select: { id: true, name: true } }),
      prisma.attachment.findMany({ where: { id: { in: messages.flatMap((m) => m.attachmentIds) } }, select: { id: true, name: true } }),
    ]);
    const names = new Map(people.map((p) => [p.id, p.name])), fileNames = new Map(files.map((f) => [f.id, f.name]));
    yield rows.flatMap((t) => t.messages.map((m) => [
      ...(clients ? [clients.get(t.tenantId) ?? "Removed client"] : []), t.number, t.subject, t.category, t.priority, t.status, m.createdAt.toISOString().slice(0, 19).replace("T", " "),
      m.fromConsole && !clients ? "SampBidx team" : names.get(m.authorId) ?? "Former user", m.body, fileList(m.attachmentIds, fileNames),
    ]));
    if (rows.length < PAGE) return;
    after = rows[rows.length - 1].number;
  }
}

/**
 * Help & Support of an organisation: one SampConnect chat with the SampBidx team. Super Admins are in it and can add
 * Admins or anybody else. It stays open when the plan has ended. The chat itself opens with sampconnect/chat/launch.
 */
@AllowWhenLocked()
@Controller("support")
export class SupportController {
  constructor(private prisma: PrismaService, private audit: AuditService, private notify: NotifyService, private sc: SampConnectService) {}

  @Get("chat")
  chat(@CurrentUser() u: AuthUser) { ofClient(u); return this.sc.support(u); }

  @SuperOnly()
  @Get("chat/candidates")
  candidates(@CurrentUser() u: AuthUser) { return this.sc.supportCandidates(u.tenantId as string); }

  @SuperOnly()
  @HttpCode(200)
  @Post("chat/people")
  async add(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ userIds: z.array(z.string()).min(1, "Choose at least one person").max(50) }), body), tenantId = u.tenantId as string;
    const added = await this.sc.addToSupport(tenantId, b.userIds);
    if (added.length) {
      await this.audit.log(u, "support.people_added", { entityType: "User", entityId: added.length === 1 ? added[0] : undefined, details: { people: added.length } });
      await this.notify.send(added, { category: "support_message", type: "support.added", params: { name: u.name }, link: "/support", tenantId });
    }
    return this.sc.support(u);
  }

  @SuperOnly()
  @Delete("chat/people/:id")
  async remove(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    if (!(await this.sc.removeFromSupport(u.tenantId as string, id))) throw new NotFoundException("This person was not added");
    await this.audit.log(u, "support.person_removed", { entityType: "User", entityId: id });
    return this.sc.support(u);
  }

  /** The tickets from before SampConnect, as a file. */
  @Get("archive")
  async archive(@CurrentUser() u: AuthUser, @Res() res: Response) {
    ofClient(u);
    if (u.level !== "super" && !can(u, "support_chat", "view")) throw new ForbiddenException("Only Super Admins and people with Help and Support can download old tickets");
    await this.audit.log(u, "support.archive_downloaded", { entityType: "Tenant", entityId: u.tenantId as string });
    await sendCsv(res, "support-tickets.csv", HEAD, tickets(this.prisma, u.tenantId as string));
  }
}

/** Help & Support in the Console: the support chat of every client. Messages stay in SampConnect; here are only counts. */
@Platform()
@Controller("console/support")
export class ConsoleSupportController {
  constructor(private prisma: PrismaService, private audit: AuditService, private sc: SampConnectService) {}

  @Get("chats")
  async chats(@CurrentUser() u: AuthUser) {
    return { ...(await this.sc.supportInbox(u.id)), oldTickets: await this.prisma.supportTicket.count() };
  }

  /** A one-use address that opens the support chat of this client in its own tab. */
  @HttpCode(200)
  @Post(":tenantId/open")
  async open(@CurrentUser() u: AuthUser, @Param("tenantId") tenantId: string) {
    rateLimit(`sampconnect:${u.id}`, 30, 60_000, "SampConnect was opened too often. Please wait a minute and try again.");
    if (!(await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true } }))) throw new BadRequestException("Client not found");
    const r = await this.sc.consoleChat(tenantId, u.id, true);
    await this.audit.log(u, "support.chat_opened", { tenantId, entityType: "Tenant", entityId: tenantId });
    return r;
  }

  @Get("archive")
  async archive(@CurrentUser() u: AuthUser, @Res() res: Response) {
    await this.audit.log(u, "support.archive_downloaded", { tenantId: null, entityType: "SupportTicket" });
    await sendCsv(res, "support-tickets-all-clients.csv", ["Client", ...HEAD], tickets(this.prisma, null));
  }
}
