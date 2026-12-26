import { RecordsService } from "../records/records.service";
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Query } from "@nestjs/common";
import { canMoveStage, extractRfq, BID_DRIVEN_STAGES, type RfqStage } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { markOpened } from "../work/record";
import { AuditService } from "../common/audit.service";
import { NotifyService } from "../notifications/notify.service";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { rfqWhere, workspaceScope } from "../common/scope";
import { RFQ_FIELDS, RfqService } from "../ops/rfq.service";
import { stageForStatus } from "../ops/flow";
import { WriteRule } from "../ops/ownership.guard";

export const RFQ_STATUSES = ["NEW", "IN_REVIEW", "ASSIGNED", "IN_PROGRESS", "QUOTED", "CLOSED", "NO_BID"] as const;

@Controller("rfqs")
export class RfqsController {
  constructor(private prisma: PrismaService, private audit: AuditService, private notify: NotifyService, private rfqs: RfqService, private records: RecordsService) {}

  @RequireFeature("rfqs", "view")
  @Post("extract")
  extract(@Body() body: unknown) {
    const b = parse(z.object({ text: z.string().max(200_000) }), body);
    return extractRfq(b.text);
  }

  /** Short list for pickers and older screens. The RFQ page uses /ops/rfqs with filters and pages. */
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
    return rows.map((r) => ({ id: r.id, ref: r.ref, title: r.title, status: r.status, stage: r.stage, priority: r.priority, dueAt: r.dueAt, createdAt: r.createdAt, client: r.client, bidCount: r._count.bids, assignee: r.assigneeId ? people.get(r.assigneeId) ?? null : null, workspace: r.workspaceId ? ws.get(r.workspaceId) ?? null : null, duplicateOf: r.duplicateOf }));
  }

  private async peopleMap(u: AuthUser, ids: (string | null)[]) {
    const list = await this.prisma.user.findMany({ where: { tenantId: u.tenantId as string, id: { in: ids.filter(Boolean) as string[] } }, select: { id: true, name: true } });
    return new Map(list.map((p) => [p.id, p]));
  }
  private async workspaceMap(u: AuthUser, ids: (string | null)[]) {
    const list = await this.prisma.workspace.findMany({ where: { tenantId: u.tenantId as string, id: { in: ids.filter(Boolean) as string[] } }, select: { id: true, name: true } });
    return new Map(list.map((p) => [p.id, p]));
  }

  private async load(u: AuthUser, id: string) {
    const r = await this.prisma.rfq.findFirst({ where: await rfqWhere(this.prisma, u, { id }), include: { client: { select: { id: true, name: true, logoUrl: true, currency: true } }, bids: { where: { OR: [{ archivedAt: null }, { rfq: { archivedAt: { not: null } } }] }, select: { id: true, ref: true, title: true, status: true, category: true } } } });
    if (!r) throw new NotFoundException("Bid not found");
    return r;
  }

  @RequireFeature("rfqs", "view")
  @Get(":id")
  async get(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const r = await this.load(u, id);
    await markOpened(this.prisma, this.audit, u, id);
    const history = await this.prisma.auditLog.findMany({ where: { tenantId: u.tenantId, entityType: "rfq", entityId: id }, orderBy: { at: "desc" }, take: 50 });
    const people = await this.peopleMap(u, [r.assigneeId]);
    const ws = await this.workspaceMap(u, [r.workspaceId]);
    return {
      ...r, assignee: r.assigneeId ? people.get(r.assigneeId) ?? null : null, workspace: r.workspaceId ? ws.get(r.workspaceId) ?? null : null,
      history: history.filter((h) => u.level !== "member" || !h.action.startsWith("rfq.management")).map((h) => ({ action: h.action, actorEmail: h.actorEmail, actorName: h.actorName, at: h.at, details: h.details, before: h.before, after: h.after })),
    };
  }

  @RequireFeature("rfqs", "edit")
  @Post()
  async create(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(RFQ_FIELDS.extend({ confirmDuplicate: z.boolean().default(false) }), body);
    const { confirmDuplicate, ...fields } = b;
    return this.rfqs.create(u, fields, { confirmDuplicate });
  }

  @RequireFeature("rfqs", "edit")
  @Patch(":id")
  async update(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const raw = (body ?? {}) as Record<string, unknown>;
    const b = parse(RFQ_FIELDS.omit({ source: true, attachmentIds: true, priority: true }).partial().extend({ priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).optional(), status: z.enum(RFQ_STATUSES).optional(), version: z.number().int().optional(), reason: z.string().trim().max(500).optional() }), raw);
    const { status, ...fields } = b;
    const r = await this.load(u, id);
    if (status && status !== r.status) {
      const to = stageForStatus(status) as RfqStage;
      if (BID_DRIVEN_STAGES.includes(to)) throw new ConflictException("This status follows from the bid. Record it on the bid instead.");
      if (!canMoveStage(r.stage as RfqStage, to)) throw new ConflictException(`This bid cannot move from "${r.status}" to "${status}"`);
      await this.rfqs.moveStage(u, id, to, fields.reason);
    }
    const { reason: _r, version: _v, ...changes } = fields;
    if (!Object.keys(changes).length) return this.load(u, id);
    return this.rfqs.update(u, id, fields);
  }

  /** Admins allocate RFQs to teams and people. */
  @RequireFeature("rfq_assignment", "edit")
  @WriteRule("open")
  @Post(":id/assign")
  async assign(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({
      workspaceId: z.string().uuid().optional(), assigneeId: z.string().uuid().nullable().optional(), note: z.string().max(500).optional(),
      deadline: z.coerce.date().nullable().optional(), priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).optional(), instructions: z.string().trim().max(5000).optional(), reason: z.string().trim().max(500).optional(),
    }), body);
    const r = await this.load(u, id);
    if (b.assigneeId) {
      const t = await this.rfqs.target(u, b.assigneeId);
      if (b.workspaceId && t.workspaceId !== b.workspaceId) throw new BadRequestException("That person is not in the chosen team");
      if (r.assigneeId && r.assigneeId !== b.assigneeId && !(b.reason ?? b.note)) throw new BadRequestException({ message: "Give a reason for moving this bid to someone else", fields: [{ path: "reason", message: "Required" }] });
      await this.rfqs.assign(u, id, b.assigneeId, { deadline: b.deadline, priority: b.priority, instructions: b.instructions, reason: b.reason ?? b.note });
      return this.load(u, id);
    }
    // To a team without naming a person: the team can see it and one of them takes it.
    if (!b.workspaceId) throw new BadRequestException("Choose a person or a team");
    const scope = await workspaceScope(this.prisma, u);
    if (scope && !scope.includes(b.workspaceId)) throw new ForbiddenException("You can only assign to your own teams");
    const ws = await this.prisma.workspace.findFirst({ where: { id: b.workspaceId, tenantId: u.tenantId as string, archivedAt: null } });
    if (!ws) throw new BadRequestException("Team not found");
    if (r.bids.some((x) => !["lost", "cancelled", "no_bid", "won", "partially_won", "converted_to_project"].includes(x.status))) throw new ConflictException("This bid has an open bid, so it needs a named person");
    await this.prisma.$transaction(async (tx) => {
      await tx.rfqAssignment.updateMany({ where: { rfqId: id, endedAt: null, role: "OWNER" }, data: { endedAt: new Date(), endReason: b.reason ?? b.note ?? "Returned to the team" } });
      await tx.rfq.update({ where: { id }, data: { workspaceId: ws.id, assigneeId: null, assignedAt: null, internalDeadline: b.deadline ?? undefined, priority: b.priority, instructions: b.instructions } });
      await tx.workLock.deleteMany({ where: { key: `rfq:${id}` } });
    });
    await this.audit.log(u, "rfq.assigned", { entityType: "rfq", entityId: id, before: { assigneeId: r.assigneeId, workspaceId: r.workspaceId }, after: { assigneeId: null, workspaceId: ws.id }, details: { workspace: ws.name, note: b.note } });
    const to = (await this.prisma.user.findMany({ where: { workspaceId: ws.id, status: "ACTIVE" }, select: { id: true } })).map((x) => x.id);
    await this.notify.send(to.filter((x) => x !== u.id), { category: "rfq_assigned", type: "rfq.available", params: { ref: r.ref, title: r.title, workspace: ws.name }, link: `/rfqs/${id}`, tenantId: u.tenantId });
    return this.load(u, id);
  }

  @RequireFeature("rfqs", "full")
  @Post(":id/archive")
  async archive(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ archived: z.boolean() }), body);
    await this.records.one(u, "bid", id, b.archived);
    return { ok: true };
  }

  /** People an RFQ can be assigned to, for the current user's scope. */
  @RequireFeature("rfq_assignment", "view")
  @Get("assignable/targets")
  async targets(@CurrentUser() u: AuthUser) {
    const scope = await workspaceScope(this.prisma, u);
    const people = { status: "ACTIVE" as const, role: { not: "SUPER_ADMIN" as const } };
    const select = { id: true, name: true, title: true } as const;
    const [ws, noTeam] = await Promise.all([
      this.prisma.workspace.findMany({ where: { tenantId: u.tenantId as string, archivedAt: null, ...(scope ? { id: { in: scope } } : {}) }, include: { users: { where: people, select } }, orderBy: { name: "asc" } }),
      scope ? [] : this.prisma.user.findMany({ where: { tenantId: u.tenantId as string, ...people, OR: [{ workspaceId: null }, { workspace: { archivedAt: { not: null } } }] }, select, orderBy: { name: "asc" } }),
    ]);
    return [...ws.map((w) => ({ id: w.id as string | null, name: w.name, users: w.users })), ...(noTeam.length ? [{ id: null, name: "Without a team", users: noTeam }] : [])];
  }
}
export const _can = can;
