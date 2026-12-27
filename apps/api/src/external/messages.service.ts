import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import type { ExternalMessage, ExternalWorkspace, Prisma } from "@prisma/client";
import { EXT_MESSAGE_KINDS, type ExtMessageKind } from "@sampbidx/core";
import { AuditService } from "../common/audit.service";
import type { AuthUser } from "../common/context";
import { PrismaService } from "../common/prisma.service";
import { rfqWhere } from "../common/scope";
import { parse, z } from "../common/zod";
import { FilesService } from "../files/files.service";
import type { ExtUser } from "./context";
import { ExternalNews } from "./news.service";

export const MESSAGE = z.object({ text: z.string().trim().min(1, "Write a message").max(8000), kind: z.enum(Object.keys(EXT_MESSAGE_KINDS) as [ExtMessageKind, ...ExtMessageKind[]]).default("GENERAL"), rfqId: z.string().uuid().nullish(), needsAnswer: z.boolean().default(false), attachmentIds: z.array(z.string().uuid()).max(10).default([]) });

/** The conversation between a workspace and the organisation. A message about a request also belongs to that request. */
@Injectable()
export class ExternalMessages {
  constructor(private prisma: PrismaService, private files: FilesService, private news: ExternalNews, private audit: AuditService) {}

  private async present(rows: (ExternalMessage & { rfq?: { ref: string; title: string } | null })[], forUs: boolean) {
    const files = new Map((await this.files.meta(rows.flatMap((r) => r.attachmentIds))).map((f) => [f.id, f]));
    return rows.map((r) => ({ id: r.id, kind: r.kind, mine: r.fromUs === forUs, author: r.authorName, text: r.text, at: r.createdAt, readAt: r.readAt, needsAnswer: r.needsAnswer, answeredAt: r.answeredAt, rfq: r.rfqId && r.rfq ? { id: r.rfqId, ref: r.rfq.ref, title: r.rfq.title } : null, files: r.attachmentIds.map((x) => files.get(x)).filter(Boolean) }));
  }
  /** Reading marks what the other side wrote as read. */
  private async read(where: Prisma.ExternalMessageWhereInput, forUs: boolean) {
    const rows = await this.prisma.externalMessage.findMany({ where, orderBy: { createdAt: "desc" }, take: 300, include: { rfq: { select: { ref: true, title: true } } } });
    const fresh = rows.filter((r) => r.fromUs !== forUs && !r.readAt).map((r) => r.id); if (fresh.length) await this.prisma.externalMessage.updateMany({ where: { id: { in: fresh } }, data: { readAt: new Date() } });
    return this.present(rows.reverse(), forUs);
  }

  forExt(x: ExtUser, rfqId?: string) { return this.read({ workspaceId: x.workspaceId, tenantId: x.tenantId, ...(rfqId ? { rfqId } : {}) }, false); }
  async fromExt(x: ExtUser, body: unknown, o: { quiet?: boolean } = {}) {
    const b = parse(MESSAGE, body), attachmentIds = await this.files.ownIds(x, "external", b.attachmentIds);
    const rfq = b.rfqId ? await this.prisma.rfq.findFirst({ where: { id: b.rfqId, ...ownRfq(x) }, select: { id: true, ref: true, assigneeId: true, workspaceId: true } }) : null; if (b.rfqId && !rfq) throw new NotFoundException("Request not found");
    const m = await this.prisma.externalMessage.create({ data: { tenantId: x.tenantId, workspaceId: x.workspaceId, rfqId: rfq?.id, kind: rfq && b.kind === "GENERAL" ? "RFQ" : b.kind, fromUs: false, extUserId: x.id, authorName: x.name, text: b.text, attachmentIds, needsAnswer: b.needsAnswer || b.kind === "CLARIFICATION" } });
    // An answer closes the open questions of the other side about the same thing.
    await this.answer(x.workspaceId, rfq?.id ?? null, true);
    if (!o.quiet) await this.news.tellInside(rfq ? [...new Set([x.ws.managerId, rfq.assigneeId, ...(await this.news.inside(x.ws, { workspaceId: rfq.workspaceId }))].filter((i): i is string => !!i))] : await this.news.inside(x.ws), { category: "chat_message", type: "external.message", params: { name: x.name, company: x.ws.company.name, ref: rfq?.ref ?? "" }, link: `/external/${x.side === "CLIENT" ? "clients" : "vendors"}/${x.workspaceId}?tab=messages`, tenantId: x.tenantId });
    return { id: m.id };
  }
  private answer(workspaceId: string, rfqId: string | null, askedByUs: boolean) { return this.prisma.externalMessage.updateMany({ where: { workspaceId, rfqId, fromUs: askedByUs, needsAnswer: true, answeredAt: null }, data: { answeredAt: new Date() } }); }

  /** Messages about a request are read only by people who may open that request. */
  async forUs(u: AuthUser, w: ExternalWorkspace) {
    const linked = (await this.prisma.externalMessage.groupBy({ by: ["rfqId"], where: { workspaceId: w.id, rfqId: { not: null } } })).map((r) => r.rfqId as string);
    const seen = linked.length ? (await this.prisma.rfq.findMany({ where: await rfqWhere(this.prisma, u, { id: { in: linked } }), select: { id: true } })).map((r) => r.id) : [];
    return this.read({ workspaceId: w.id, tenantId: u.tenantId as string, OR: [{ rfqId: null }, { rfqId: { in: seen } }] }, true);
  }
  async fromUs(u: AuthUser, w: ExternalWorkspace, body: unknown) {
    const b = parse(MESSAGE, body), attachmentIds = await this.files.ownIds(u, "external", b.attachmentIds); if (w.status !== "ACTIVE") throw new ForbiddenException("This workspace is closed");
    const rfq = b.rfqId ? await this.prisma.rfq.findFirst({ where: await rfqWhere(this.prisma, u, { id: b.rfqId, clientId: w.side === "CLIENT" ? w.companyId : undefined, extWorkspaceId: w.id }), select: { id: true, ref: true } }) : null; if (b.rfqId && !rfq) throw new NotFoundException("Request not found");
    const m = await this.prisma.externalMessage.create({ data: { tenantId: w.tenantId, workspaceId: w.id, rfqId: rfq?.id, kind: rfq && b.kind === "GENERAL" ? "RFQ" : b.kind, fromUs: true, userId: u.id, authorName: u.name, text: b.text, attachmentIds, needsAnswer: b.needsAnswer } });
    await this.answer(w.id, rfq?.id ?? null, false);
    await this.audit.log(u, "external.message_sent", { entityType: "external_workspace", entityId: w.id, rfqId: rfq?.id, details: { needsAnswer: b.needsAnswer } });
    await this.news.tell(w.id, { kind: b.needsAnswer ? "clarification" : "message", needs: "message.send", text: b.needsAnswer ? `${u.name} has a question for you${rfq ? ` about ${rfq.ref}` : ""}.` : `${u.name} wrote you a message${rfq ? ` about ${rfq.ref}` : ""}.`, path: rfq && w.side === "CLIENT" ? `/requests/${rfq.id}` : "/messages" });
    return { id: m.id };
  }
}
/** The requests of one Client Workspace. Both ids are checked, so a request that moved to another client disappears from the old one. */
export const ownRfq = (x: Pick<ExtUser, "tenantId" | "workspaceId" | "companyId">) => ({ tenantId: x.tenantId, extWorkspaceId: x.workspaceId, clientId: x.companyId, archivedAt: null });
