import { WorkflowService } from "../workflows/workflows";
import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Query } from "@nestjs/common";
import { extractRfq } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { NotifyService } from "../notifications/notify.service";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { nextRef } from "../common/counters";
import { rfqWhere, workspaceScope } from "../common/scope";

export const RFQ_STATUSES = ["NEW", "IN_REVIEW", "ASSIGNED", "IN_PROGRESS", "QUOTED", "CLOSED", "NO_BID"] as const;

const rfqSchema = z.object({
  title: z.string().trim().min(3, "Give the RFQ a short title").max(200),
  clientId: z.string().uuid().nullable().optional(),
  source: z.enum(["MANUAL", "PASTE", "EMAIL", "UPLOAD", "API", "SAMPFORCE"]).default("MANUAL"),
  sourceText: z.string().max(200_000).optional().nullable(),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).default("NORMAL"),
  dueAt: z.coerce.date().nullable().optional(),
  extracted: z.record(z.string(), z.unknown()).optional(),
});

@Controller("rfqs")
export class RfqsController {
  constructor(private prisma: PrismaService, private audit: AuditService, private notify: NotifyService, private workflows: WorkflowService) {}

  @RequireFeature("rfqs", "view")
  @Post("extract")
  extract(@Body() body: unknown) {
    const b = parse(z.object({ text: z.string().max(200_000) }), body);
    return extractRfq(b.text);
  }

  @RequireFeature("rfqs", "view")
  @Get()
  async list(@CurrentUser() u: AuthUser, @Query("status") status?: string, @Query("q") q?: string, @Query("mine") mine?: string, @Query("take") take = "200") {
    const where = await rfqWhere(this.prisma, u, {
      archivedAt: null,
      ...(status ? { status } : {}),
      ...(mine === "true" ? { assigneeId: u.id } : {}),
      ...(q ? { AND: [{ OR: [{ title: { contains: q, mode: "insensitive" } }, { ref: { contains: q, mode: "insensitive" } }] }] } : {}),
    });
    const rows = await this.prisma.rfq.findMany({ where, include: { client: { select: { id: true, name: true, logoUrl: true } }, _count: { select: { bids: true } } }, orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }], take: Math.min(Number(take) || 200, 500) });
    const people = await this.peopleMap(u, rows.map((r) => r.assigneeId));
    const ws = await this.workspaceMap(u, rows.map((r) => r.workspaceId));
    return rows.map((r) => ({ id: r.id, ref: r.ref, title: r.title, status: r.status, priority: r.priority, dueAt: r.dueAt, createdAt: r.createdAt, client: r.client, bidCount: r._count.bids, assignee: r.assigneeId ? people.get(r.assigneeId) ?? null : null, workspace: r.workspaceId ? ws.get(r.workspaceId) ?? null : null, duplicateOf: r.duplicateOf }));
  }

  private async peopleMap(u: AuthUser, ids: (string | null)[]) {
    const list = await this.prisma.user.findMany({ where: { tenantId: u.tenantId as string, id: { in: ids.filter(Boolean) as string[] } }, select: { id: true, name: true } });
    return new Map(list.map((p) => [p.id, p]));
  }
  private async workspaceMap(u: AuthUser, ids: (string | null)[]) {
    const list = await this.prisma.workspace.findMany({ where: { tenantId: u.tenantId as string, id: { in: ids.filter(Boolean) as string[] } }, select: { id: true, name: true, type: true } });
    return new Map(list.map((p) => [p.id, p]));
  }

  private async load(u: AuthUser, id: string) {
    const r = await this.prisma.rfq.findFirst({ where: await rfqWhere(this.prisma, u, { id }), include: { client: { select: { id: true, name: true, logoUrl: true, currency: true } }, bids: { select: { id: true, ref: true, title: true, status: true, category: true } } } });
    if (!r) throw new NotFoundException("RFQ not found");
    return r;
  }

  @RequireFeature("rfqs", "view")
  @Get(":id")
  async get(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const r = await this.load(u, id);
    const history = await this.prisma.auditLog.findMany({ where: { tenantId: u.tenantId, entityType: "rfq", entityId: id }, orderBy: { at: "desc" }, take: 50 });
    const people = await this.peopleMap(u, [r.assigneeId]);
    const ws = await this.workspaceMap(u, [r.workspaceId]);
    return { ...r, assignee: r.assigneeId ? people.get(r.assigneeId) ?? null : null, workspace: r.workspaceId ? ws.get(r.workspaceId) ?? null : null, history: history.map((h) => ({ action: h.action, actorEmail: h.actorEmail, at: h.at, details: h.details })) };
  }

  @RequireFeature("rfqs", "edit")
  @Post()
  async create(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(rfqSchema.extend({ confirmDuplicate: z.boolean().default(false) }), body);
    const tenantId = u.tenantId as string;
    if (b.clientId && !(await this.prisma.company.findFirst({ where: { id: b.clientId, tenantId } }))) throw new BadRequestException("Client not found");
    const extracted = b.sourceText ? { ...extractRfq(b.sourceText), ...(b.extracted ?? {}) } : b.extracted ?? {};
    // Duplicate detection: same client and similar title in the last 30 days, or identical text.
    const since = new Date(Date.now() - 30 * 86400_000);
    const dup = await this.prisma.rfq.findFirst({
      where: { tenantId, archivedAt: null, OR: [...(b.sourceText ? [{ sourceText: b.sourceText }] : []), ...(b.clientId ? [{ clientId: b.clientId, title: { equals: b.title, mode: "insensitive" as const }, createdAt: { gt: since } }] : [])] },
      select: { id: true, ref: true, title: true },
    });
    if (dup && !b.confirmDuplicate) throw new BadRequestException({ message: `This looks like ${dup.ref} "${dup.title}"`, duplicate: dup });
    const r = await this.prisma.$transaction(async (tx) => {
      const ref = await nextRef(tx, tenantId, "rfq", "RFQ");
      return tx.rfq.create({
        data: {
          tenantId, ref, title: b.title, clientId: b.clientId ?? null, source: b.source, sourceText: b.sourceText, priority: b.priority, dueAt: b.dueAt ?? null,
          extracted: extracted as object, ownerId: u.id, createdById: u.id, workspaceId: u.workspaceId,
          assigneeId: u.level === "executive" ? u.id : null, status: u.level === "executive" ? "IN_PROGRESS" : "NEW", duplicateOf: dup?.id ?? null,
        },
      });
    });
    await this.audit.log(u, "rfq.created", { entityType: "rfq", entityId: r.id, details: { ref: r.ref, title: r.title, duplicateOf: dup?.ref } });
    void this.workflows.emit(r.tenantId, "rfq.created", { rfqId: r.id });
    await this.notify.send((await this.notify.workspaceAudience(tenantId, u.workspaceId)).filter((x) => x !== u.id), { category: "rfq_received", type: "rfq.received", params: { ref: r.ref, title: r.title }, link: `/rfqs/${r.id}`, tenantId });
    return r;
  }

  @RequireFeature("rfqs", "edit")
  @Patch(":id")
  async update(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(rfqSchema.partial().extend({ status: z.enum(RFQ_STATUSES).optional() }), body);
    const r = await this.load(u, id);
    if (b.clientId && !(await this.prisma.company.findFirst({ where: { id: b.clientId, tenantId: u.tenantId as string } }))) throw new BadRequestException("Client not found");
    const updated = await this.prisma.rfq.update({ where: { id }, data: { ...b, extracted: b.extracted as object | undefined, version: { increment: 1 } } });
    await this.audit.log(u, b.status && b.status !== r.status ? "rfq.status_changed" : "rfq.updated", { entityType: "rfq", entityId: id, details: { from: r.status, changes: { ...b, sourceText: b.sourceText ? "(updated)" : undefined }, version: updated.version } });
    return updated;
  }

  /** Bid Managers allocate RFQs to executive workspaces and people. */
  @RequireFeature("rfq_assignment", "edit")
  @Post(":id/assign")
  async assign(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ workspaceId: z.string().uuid(), assigneeId: z.string().uuid().nullable().optional(), note: z.string().max(500).optional() }), body);
    const r = await this.load(u, id);
    const scope = await workspaceScope(this.prisma, u);
    if (scope && !scope.includes(b.workspaceId)) throw new ForbiddenException("You can only assign to your own team's workspaces");
    const ws = await this.prisma.workspace.findFirst({ where: { id: b.workspaceId, tenantId: u.tenantId as string, archivedAt: null } });
    if (!ws) throw new BadRequestException("Workspace not found");
    if (b.assigneeId && !(await this.prisma.user.findFirst({ where: { id: b.assigneeId, workspaceId: ws.id, status: "ACTIVE" } }))) throw new BadRequestException("That person is not in the chosen workspace");
    const updated = await this.prisma.rfq.update({ where: { id }, data: { workspaceId: ws.id, assigneeId: b.assigneeId ?? null, assignedAt: new Date(), status: r.status === "NEW" || r.status === "IN_REVIEW" ? "ASSIGNED" : r.status } });
    await this.audit.log(u, "rfq.assigned", { entityType: "rfq", entityId: id, details: { workspace: ws.name, assigneeId: b.assigneeId, note: b.note } });
    const to = b.assigneeId ? [b.assigneeId] : (await this.prisma.user.findMany({ where: { workspaceId: ws.id, status: "ACTIVE" }, select: { id: true } })).map((x) => x.id);
    await this.notify.send(to.filter((x) => x !== u.id), { category: "rfq_assigned", type: "rfq.assigned", params: { ref: r.ref, title: r.title, workspace: ws.name }, link: `/rfqs/${id}`, tenantId: u.tenantId });
    return updated;
  }

  @RequireFeature("rfqs", "full")
  @Post(":id/archive")
  async archive(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ archived: z.boolean() }), body);
    await this.load(u, id);
    await this.prisma.rfq.update({ where: { id }, data: { archivedAt: b.archived ? new Date() : null } });
    await this.audit.log(u, b.archived ? "rfq.archived" : "rfq.restored", { entityType: "rfq", entityId: id });
    return { ok: true };
  }

  /** People an RFQ can be assigned to, for the current user's scope. */
  @RequireFeature("rfq_assignment", "view")
  @Get("assignable/targets")
  async targets(@CurrentUser() u: AuthUser) {
    const scope = await workspaceScope(this.prisma, u);
    const ws = await this.prisma.workspace.findMany({ where: { tenantId: u.tenantId as string, archivedAt: null, ...(scope ? { id: { in: scope } } : {}) }, include: { users: { where: { status: "ACTIVE" }, select: { id: true, name: true, title: true } } }, orderBy: [{ type: "asc" }, { name: "asc" }] });
    return ws.map((w) => ({ id: w.id, name: w.name, type: w.type, users: w.users }));
  }
}
export const _can = can;
