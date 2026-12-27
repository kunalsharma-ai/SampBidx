import { Body, Controller, ForbiddenException, Get, Put, Res } from "@nestjs/common";
import type { Response } from "express";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { sendCsv } from "../common/csv";
import { CurrentUser, SuperOnly } from "../common/decorators";
import type { AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { PeersService } from "./peers.service";

const PAGE = 2000;
const KIND: Record<string, string> = { DIRECT: "Direct", GROUP: "Group", BID: "Bid", PROJECT: "Project" };

/**
 * All chat happens in SampConnect. What is left here: the rules for who reaches whom in the Chat directory, and a
 * download of the messages that were written in the old Team Chat. Nothing can be written there any more.
 */
@Controller("chat")
export class ChatController {
  constructor(private prisma: PrismaService, private audit: AuditService, private rules: PeersService) {}

  @Get("policy")
  async getPolicy(@CurrentUser() u: AuthUser) { return this.rules.policy(ofClient(u)); }

  @SuperOnly()
  @Put("policy")
  async setPolicy(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ memberCanMessageSuper: z.boolean(), crossTeamMembers: z.boolean() }), body);
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: u.tenantId as string } });
    await this.prisma.tenant.update({ where: { id: t.id }, data: { settings: { ...(t.settings as object), chatPolicy: b } } });
    await this.audit.log(u, "chat.policy_updated", { entityType: "Tenant", entityId: t.id, details: { ...b } });
    return b;
  }

  /** How many old messages this person can download. */
  @Get("archive/count")
  async count(@CurrentUser() u: AuthUser) {
    ofClient(u);
    return { messages: await this.prisma.chatMessage.count({ where: this.own(u) }) };
  }

  /** The person's own old conversations as one file. Nobody, not even a Super Admin, gets conversations they were not part of. */
  @Get("archive")
  async archive(@CurrentUser() u: AuthUser, @Res() res: Response) {
    ofClient(u);
    await this.audit.log(u, "chat.archive_downloaded", { entityType: "User", entityId: u.id });
    await sendCsv(res, "team-chat.csv", ["Conversation", "Type", "Date (UTC)", "From", "Message", "Files"], this.pages(u));
  }

  private own(u: AuthUser) { return { tenantId: u.tenantId as string, deletedAt: null, conversation: { members: { some: { userId: u.id } } } }; }

  private async *pages(u: AuthUser) {
    const names = new Map((await this.prisma.user.findMany({ where: { tenantId: u.tenantId }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    for (let after: string | undefined; ;) {
      const rows = await this.prisma.chatMessage.findMany({
        where: this.own(u), orderBy: [{ conversationId: "asc" }, { createdAt: "asc" }, { id: "asc" }], take: PAGE, ...(after ? { cursor: { id: after }, skip: 1 } : {}),
        include: { conversation: { select: { title: true, kind: true, members: { select: { userId: true } } } } },
      });
      const files = new Map((await this.prisma.attachment.findMany({ where: { id: { in: rows.flatMap((r) => r.attachmentIds) } }, select: { id: true, name: true } })).map((f) => [f.id, f.name]));
      yield rows.map((r) => [
        r.conversation.title || r.conversation.members.filter((m) => m.userId !== u.id).map((m) => names.get(m.userId)).filter(Boolean).join(", "), KIND[r.conversation.kind] ?? r.conversation.kind,
        r.createdAt.toISOString().slice(0, 19).replace("T", " "), names.get(r.authorId) ?? "Former user", r.body, fileList(r.attachmentIds, files),
      ]);
      if (rows.length < PAGE) return;
      after = rows[rows.length - 1].id;
    }
  }
}

/** Console Admins have no organisation and never see anything of one here. */
export const ofClient = (u: AuthUser) => { if (u.isPlatform || !u.tenantId) throw new ForbiddenException("This is for people of an organisation"); return u.tenantId; };

/** Names with the address where each file can still be downloaded by a person who had it. */
export const fileList = (ids: string[], names: Map<string, string>) => ids.filter((id) => names.has(id)).map((id) => `${names.get(id)} (${process.env.WEB_ORIGIN ?? ""}/api/files/${id})`).join("; ");
