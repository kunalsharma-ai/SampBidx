import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from "@nestjs/common";
import { effectiveAccess, type WorkspaceGrants } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CatalogService } from "../common/catalog.service";
import { CurrentUser, RequireFeature, SuperOnly } from "../common/decorators";
import type { AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { bidWhere } from "../common/scope";
import { NotifyService } from "../notifications/notify.service";
import { EventsService } from "../realtime/events.service";
import { FilesService } from "../files/files.service";

export interface ChatPolicy { execCanMessageSuper: boolean; execCanCreateGroups: boolean; managerCanCreateGroups: boolean; crossDeskExecutives: boolean }
export const DEFAULT_CHAT_POLICY: ChatPolicy = { execCanMessageSuper: true, execCanCreateGroups: false, managerCanCreateGroups: true, crossDeskExecutives: false };

type Peer = { id: string; name: string; title: string | null; tenantRole: string; workspaceId: string | null };

/**
 * SAMPBIDX Workspace Chat. Who can talk to whom follows the workspace tree:
 * Super admins reach everyone; managers reach super admins, their own desk and the executive desks under it;
 * executives reach their own desk, their manager desk and (if the Super Workspace allows) super admins.
 */
@RequireFeature("workspace_chat", "view")
@Controller("chat")
export class ChatController {
  constructor(private prisma: PrismaService, private audit: AuditService, private catalog: CatalogService, private notify: NotifyService, private events: EventsService, private files: FilesService) {}

  private async policy(tenantId: string): Promise<ChatPolicy> {
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } });
    return { ...DEFAULT_CHAT_POLICY, ...(((t.settings as { chatPolicy?: Partial<ChatPolicy> }).chatPolicy) ?? {}) };
  }

  /** Users this person may start a conversation with, each checked for their own chat access. */
  private async peers(u: AuthUser): Promise<Peer[]> {
    const tenantId = u.tenantId as string;
    const pol = await this.policy(tenantId);
    const tenant = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, include: { plan: true } });
    const users = await this.prisma.user.findMany({ where: { tenantId, status: "ACTIVE", id: { not: u.id } }, include: { workspace: true }, orderBy: { name: "asc" } });
    const me = u.workspaceId ? await this.prisma.workspace.findUnique({ where: { id: u.workspaceId } }) : null;
    const catalog = await this.catalog.features();
    const alloc = this.catalog.allocation(tenant);
    const out: Peer[] = [];
    for (const p of users) {
      const pLevel = p.tenantRole === "SUPER_ADMIN" ? "super" : p.workspace && !p.workspace.archivedAt ? (p.workspace.type === "MANAGER" ? "manager" : "executive") : null;
      if (!pLevel) continue;
      const acc = effectiveAccess(catalog, alloc, pLevel === "super" ? null : { level: pLevel, grants: (p.workspace?.grants ?? {}) as unknown as WorkspaceGrants });
      if (!acc.workspace_chat || acc.workspace_chat.level === "none") continue;
      let ok = false;
      if (u.level === "super") ok = true;
      else if (pLevel === "super") ok = u.level === "manager" || pol.execCanMessageSuper;
      else if (u.level === "manager") ok = p.workspaceId === u.workspaceId || p.workspace?.parentId === u.workspaceId;
      else {
        ok = p.workspaceId === u.workspaceId || (!!me?.parentId && p.workspaceId === me.parentId) || (pol.crossDeskExecutives && !!me?.parentId && p.workspace?.parentId === me.parentId);
      }
      if (ok) out.push({ id: p.id, name: p.name, title: p.title, tenantRole: p.tenantRole, workspaceId: p.workspaceId });
    }
    return out;
  }

  private async member(u: AuthUser, conversationId: string) {
    const c = await this.prisma.conversation.findFirst({ where: { id: conversationId, tenantId: u.tenantId as string, members: { some: { userId: u.id } } }, include: { members: true } });
    if (!c) throw new NotFoundException("Conversation not found");
    return c;
  }

  @Get("policy")
  async getPolicy(@CurrentUser() u: AuthUser) {
    return this.policy(u.tenantId as string);
  }

  @SuperOnly()
  @Put("policy")
  async setPolicy(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ execCanMessageSuper: z.boolean(), execCanCreateGroups: z.boolean(), managerCanCreateGroups: z.boolean(), crossDeskExecutives: z.boolean() }), body);
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: u.tenantId as string } });
    await this.prisma.tenant.update({ where: { id: t.id }, data: { settings: { ...(t.settings as object), chatPolicy: b } } });
    await this.audit.log(u, "chat.policy_updated", { entityType: "Tenant", entityId: t.id, details: b as unknown as Record<string, unknown> });
    return b;
  }

  @Get("contacts")
  async contacts(@CurrentUser() u: AuthUser) {
    const peers = await this.peers(u);
    const ws = await this.prisma.workspace.findMany({ where: { tenantId: u.tenantId as string }, select: { id: true, name: true, type: true } });
    const wn = new Map(ws.map((w) => [w.id, w]));
    return peers.map((p) => ({ ...p, workspace: p.workspaceId ? wn.get(p.workspaceId)?.name : "Super Workspace", online: this.events.isOnline(p.id) }));
  }

  @Get("conversations")
  async list(@CurrentUser() u: AuthUser) {
    const convs = await this.prisma.conversation.findMany({ where: { tenantId: u.tenantId as string, members: { some: { userId: u.id } } }, include: { members: true }, orderBy: { lastMessageAt: "desc" }, take: 200 });
    const userIds = [...new Set(convs.flatMap((c) => c.members.map((m) => m.userId)))];
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    const out = [];
    for (const c of convs) {
      const mine = c.members.find((m) => m.userId === u.id);
      const [last, unread] = await Promise.all([
        this.prisma.chatMessage.findFirst({ where: { conversationId: c.id, deletedAt: null }, orderBy: { createdAt: "desc" } }),
        this.prisma.chatMessage.count({ where: { conversationId: c.id, authorId: { not: u.id }, deletedAt: null, ...(mine?.lastReadAt ? { createdAt: { gt: mine.lastReadAt } } : {}) } }),
      ]);
      const others = c.members.filter((m) => m.userId !== u.id);
      out.push({
        id: c.id, kind: c.kind, bidId: c.bidId,
        title: c.title || others.map((m) => names.get(m.userId)).join(", ") || "Just you",
        members: c.members.map((m) => ({ id: m.userId, name: names.get(m.userId), online: this.events.isOnline(m.userId) })),
        lastMessage: last ? { body: last.body.slice(0, 140), at: last.createdAt, authorId: last.authorId, author: names.get(last.authorId) } : null,
        unread, lastMessageAt: c.lastMessageAt,
      });
    }
    return out;
  }

  @RequireFeature("workspace_chat", "edit")
  @Post("conversations")
  async create(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("DIRECT"), userId: z.string() }),
      z.object({ kind: z.literal("GROUP"), title: z.string().trim().min(2, "Name the group").max(80), userIds: z.array(z.string()).min(1, "Add at least one person").max(100) }),
    ]), body);
    const allowed = new Set((await this.peers(u)).map((p) => p.id));
    const tenantId = u.tenantId as string;
    if (b.kind === "DIRECT") {
      if (!allowed.has(b.userId)) throw new ForbiddenException("You cannot message this person");
      const existing = await this.prisma.conversation.findFirst({ where: { tenantId, kind: "DIRECT", AND: [{ members: { some: { userId: u.id } } }, { members: { some: { userId: b.userId } } }] } });
      if (existing) return existing;
      return this.prisma.conversation.create({ data: { tenantId, kind: "DIRECT", createdById: u.id, members: { create: [{ userId: u.id }, { userId: b.userId }] } } });
    }
    const pol = await this.policy(tenantId);
    if ((u.level === "executive" && !pol.execCanCreateGroups) || (u.level === "manager" && !pol.managerCanCreateGroups)) throw new ForbiddenException("Your Super Workspace has not allowed you to create groups");
    const bad = b.userIds.find((id) => !allowed.has(id));
    if (bad) throw new ForbiddenException("One or more people cannot be added to your conversations");
    const c = await this.prisma.conversation.create({ data: { tenantId, kind: "GROUP", title: b.title, createdById: u.id, members: { create: [{ userId: u.id, role: "OWNER" }, ...[...new Set(b.userIds)].map((userId) => ({ userId }))] } } });
    await this.audit.log(u, "chat.group_created", { entityType: "Conversation", entityId: c.id, details: { title: b.title, members: b.userIds.length + 1 } });
    return c;
  }

  /** Bid or project conversation: everyone who can work on the bid is a member. */
  @Post("context")
  async context(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ kind: z.enum(["BID", "PROJECT"]), bidId: z.string() }), body);
    const tenantId = u.tenantId as string;
    const bid = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: b.bidId }) });
    if (!bid) throw new NotFoundException("Bid not found");
    const audience = new Set([bid.ownerId, ...(await this.notify.workspaceAudience(tenantId, bid.workspaceId))]);
    audience.add(u.id);
    let c = await this.prisma.conversation.findFirst({ where: { tenantId, kind: b.kind, bidId: bid.id }, include: { members: true } });
    if (!c) {
      c = await this.prisma.conversation.create({ data: { tenantId, kind: b.kind, bidId: bid.id, title: `${b.kind === "BID" ? "Bid" : "Project"} ${bid.ref}: ${bid.title}`.slice(0, 120), createdById: u.id, members: { create: [...audience].map((userId) => ({ userId })) } }, include: { members: true } });
    } else {
      const have = new Set(c.members.map((m) => m.userId));
      const add = [...audience].filter((id) => !have.has(id));
      if (add.length) await this.prisma.conversationMember.createMany({ data: add.map((userId) => ({ conversationId: c!.id, userId })), skipDuplicates: true });
    }
    return { id: c.id };
  }

  @Get("conversations/:id/messages")
  async messages(@CurrentUser() u: AuthUser, @Param("id") id: string, @Query("before") before?: string) {
    const c = await this.member(u, id);
    const rows = await this.prisma.chatMessage.findMany({ where: { conversationId: id, ...(before ? { createdAt: { lt: new Date(before) } } : {}) }, orderBy: { createdAt: "desc" }, take: 60 });
    rows.reverse();
    const replyIds = rows.map((r) => r.replyToId).filter(Boolean) as string[];
    const [replies, names, files] = await Promise.all([
      this.prisma.chatMessage.findMany({ where: { id: { in: replyIds }, conversationId: id } }),
      this.prisma.user.findMany({ where: { id: { in: [...new Set([...rows.map((r) => r.authorId), ...c.members.map((m) => m.userId)])] } }, select: { id: true, name: true } }),
      this.files.meta(rows.flatMap((r) => r.attachmentIds)),
    ]);
    const nm = new Map(names.map((n) => [n.id, n.name]));
    const rp = new Map(replies.map((r) => [r.id, r]));
    const fm = new Map(files.map((f) => [f.id, f]));
    return {
      conversation: { id: c.id, kind: c.kind, title: c.title, bidId: c.bidId, members: c.members.map((m) => ({ id: m.userId, name: nm.get(m.userId), lastReadAt: m.lastReadAt, online: this.events.isOnline(m.userId) })) },
      messages: rows.map((r) => ({
        id: r.id, authorId: r.authorId, author: nm.get(r.authorId), body: r.deletedAt ? "" : r.body, deleted: !!r.deletedAt, createdAt: r.createdAt, editedAt: r.editedAt,
        forwarded: !!r.forwardedFromId,
        replyTo: r.replyToId && rp.get(r.replyToId) ? { id: r.replyToId, author: nm.get(rp.get(r.replyToId)!.authorId), body: rp.get(r.replyToId)!.body.slice(0, 140) } : null,
        attachments: r.deletedAt ? [] : r.attachmentIds.map((a) => fm.get(a)).filter(Boolean),
      })),
    };
  }

  @RequireFeature("workspace_chat", "edit")
  @Post("conversations/:id/messages")
  async send(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ body: z.string().max(8000).default(""), replyToId: z.string().optional(), attachmentIds: z.array(z.string()).max(10).optional() }), body);
    const c = await this.member(u, id);
    const attachmentIds = await this.files.ownIds(u, "chat", b.attachmentIds);
    if (!b.body.trim() && !attachmentIds.length) throw new BadRequestException("Write a message or attach a file");
    if (b.replyToId && !(await this.prisma.chatMessage.findFirst({ where: { id: b.replyToId, conversationId: id } }))) throw new BadRequestException("The message you replied to is not in this conversation");
    return this.post(u, c, b.body.trim(), { replyToId: b.replyToId, attachmentIds });
  }

  private async post(u: AuthUser, c: { id: string; title: string | null; members: { userId: string }[] }, body: string, extra: { replyToId?: string; attachmentIds?: string[]; forwardedFromId?: string }) {
    const now = new Date();
    const m = await this.prisma.chatMessage.create({ data: { conversationId: c.id, tenantId: u.tenantId as string, authorId: u.id, body, replyToId: extra.replyToId, attachmentIds: extra.attachmentIds ?? [], forwardedFromId: extra.forwardedFromId } });
    await this.prisma.conversation.update({ where: { id: c.id }, data: { lastMessageAt: now } });
    await this.prisma.conversationMember.update({ where: { conversationId_userId: { conversationId: c.id, userId: u.id } }, data: { lastReadAt: now } });
    const others = c.members.map((x) => x.userId).filter((x) => x !== u.id);
    this.events.publish(others, "chat", { conversationId: c.id, messageId: m.id, from: u.name });
    // Only notify people who are not looking at the app right now
    const offline = others.filter((x) => !this.events.isOnline(x));
    if (offline.length) await this.notify.send(offline, { category: "chat_message", type: "chat.message", params: { from: u.name, title: c.title }, link: `/chat?c=${c.id}`, tenantId: u.tenantId });
    return m;
  }

  @RequireFeature("workspace_chat", "edit")
  @Post("messages/:id/forward")
  async forward(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ conversationId: z.string() }), body);
    const src = await this.prisma.chatMessage.findFirst({ where: { id, tenantId: u.tenantId as string, deletedAt: null } });
    if (!src) throw new NotFoundException("Message not found");
    await this.member(u, src.conversationId);
    const target = await this.member(u, b.conversationId);
    return this.post(u, target, src.body, { forwardedFromId: src.id, attachmentIds: src.attachmentIds });
  }

  @RequireFeature("workspace_chat", "edit")
  @Post("messages/:id/delete")
  async remove(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const m = await this.prisma.chatMessage.findFirst({ where: { id, tenantId: u.tenantId as string, authorId: u.id } });
    if (!m) throw new NotFoundException("Message not found");
    await this.prisma.chatMessage.update({ where: { id }, data: { deletedAt: new Date() } });
    return { ok: true };
  }

  @Post("conversations/:id/read")
  async read(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const c = await this.member(u, id);
    const now = new Date();
    await this.prisma.conversationMember.update({ where: { conversationId_userId: { conversationId: id, userId: u.id } }, data: { lastReadAt: now } });
    this.events.publish(c.members.map((m) => m.userId).filter((x) => x !== u.id), "chat.read", { conversationId: id, userId: u.id, at: now });
    return { ok: true };
  }

  @Post("conversations/:id/typing")
  async typing(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const c = await this.member(u, id);
    this.events.publish(c.members.map((m) => m.userId).filter((x) => x !== u.id), "chat.typing", { conversationId: id, userId: u.id, name: u.name });
    return { ok: true };
  }

  @RequireFeature("workspace_chat", "edit")
  @Post("conversations/:id/members")
  async addMembers(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ userIds: z.array(z.string()).min(1).max(100) }), body);
    const c = await this.member(u, id);
    if (c.kind !== "GROUP") throw new BadRequestException("People can only be added to group conversations");
    if (c.createdById !== u.id && u.level !== "super") throw new ForbiddenException("Only the group owner can add people");
    const allowed = new Set((await this.peers(u)).map((p) => p.id));
    if (b.userIds.some((x) => !allowed.has(x))) throw new ForbiddenException("One or more people cannot be added");
    await this.prisma.conversationMember.createMany({ data: b.userIds.map((userId) => ({ conversationId: id, userId })), skipDuplicates: true });
    return { ok: true };
  }

  @Get("search")
  async search(@CurrentUser() u: AuthUser, @Query("q") q = "") {
    const term = q.trim();
    if (term.length < 2) return [];
    const rows = await this.prisma.chatMessage.findMany({
      where: { tenantId: u.tenantId as string, deletedAt: null, body: { contains: term, mode: "insensitive" }, conversation: { members: { some: { userId: u.id } } } },
      orderBy: { createdAt: "desc" }, take: 50, include: { conversation: { select: { id: true, title: true, kind: true } } },
    });
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.authorId))] } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    return rows.map((r) => ({ id: r.id, conversationId: r.conversationId, conversation: r.conversation.title, body: r.body.slice(0, 200), author: names.get(r.authorId), at: r.createdAt }));
  }
}
