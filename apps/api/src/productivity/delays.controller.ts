import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Query } from "@nestjs/common";
import { DELAY_CAUSES, REPORTABLE_CAUSES, type DelayCause } from "@sampbidx/core";
import { AuditService } from "../common/audit.service";
import { mayDo, type AuthUser } from "../common/context";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { teamAdmins } from "../common/organisation";
import { PrismaService } from "../common/prisma.service";
import { parse, z } from "../common/zod";
import { NotifyService } from "../notifications/notify.service";
import { ProductivityService } from "./productivity.service";

const uid = z.string().uuid(), text = (min: number, max: number, m: string) => z.string().trim().min(min, m).max(max);

/** Reasons for delays. The person writes them, a manager accepts them. Only an accepted reason is taken out of the time of the person. */
@RequireFeature("emp_perf", "view")
@Controller("productivity/delays")
export class DelaysController {
  constructor(private prisma: PrismaService, private svc: ProductivityService, private audit: AuditService, private notify: NotifyService) {}

  @Get()
  async list(@CurrentUser() u: AuthUser, @Query() query: Record<string, string>) {
    const q = parse(z.object({ status: z.enum(["PENDING", "ACCEPTED", "DECLINED"]).optional(), userId: uid.optional(), page: z.coerce.number().int().min(1).default(1) }), query ?? {}); const t = u.tenantId as string, r = await this.svc.rules(t), people = await this.svc.people(u, r, { userId: q.userId }, true), size = 25;
    const where = { tenantId: t, userId: { in: people.map((p) => p.id) }, ...(q.status ? { status: q.status } : {}) }; const [total, waiting, rows] = await Promise.all([this.prisma.delayReason.count({ where }), this.prisma.delayReason.count({ where: { ...where, status: "PENDING" } }), this.prisma.delayReason.findMany({ where, orderBy: { createdAt: "desc" }, skip: (q.page - 1) * size, take: size })]);
    const tasks = new Map((await this.prisma.followUpTask.findMany({ where: { tenantId: t, id: { in: rows.flatMap((x) => (x.taskId ? [x.taskId] : [])) } }, select: { id: true, nextAction: true, rfqId: true, bidId: true } })).map((x) => [x.id, x])); const on = (x: (typeof rows)[number]) => x.dealId ?? tasks.get(x.taskId ?? "")?.rfqId ?? tasks.get(x.taskId ?? "")?.bidId ?? null;
    const [face, refs] = await Promise.all([this.svc.faces(t, rows.flatMap((x) => [x.userId, x.decidedById])), this.svc.refs(u, rows.flatMap((x) => on(x) ?? []))]);
    return {
      timezone: r.tz, total, waiting, page: q.page, pageSize: size, causes: REPORTABLE_CAUSES.map((k) => ({ key: k, label: DELAY_CAUSES[k].label })),
      rows: rows.map((x) => ({ id: x.id, person: face(x.userId), bid: refs.get(on(x) ?? "") ?? null, task: tasks.get(x.taskId ?? "")?.nextAction ?? null, cause: DELAY_CAUSES[x.cause as DelayCause].label, external: DELAY_CAUSES[x.cause as DelayCause].external, comment: x.comment, from: x.fromAt, to: x.toAt, status: x.status, note: x.decisionNote, decidedBy: face(x.decidedById)?.name ?? null, at: x.createdAt, canDecide: x.status === "PENDING" && x.userId !== u.id && mayDo(u, "emp_perf", "manage") })),
    };
  }

  @Post()
  async add(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ dealId: uid.optional(), taskId: uid.optional(), cause: z.enum(REPORTABLE_CAUSES as [DelayCause, ...DelayCause[]]), comment: text(5, 1000, "Write what happened"), from: z.coerce.date(), to: z.coerce.date().nullish() }), body); const t = u.tenantId as string, now = new Date();
    if (!b.dealId === !b.taskId) throw new BadRequestException("Choose a bid or a follow-up"); if (b.from > now || (b.to && b.to > new Date(+now + 60_000))) throw new BadRequestException("The times cannot lie in the future"); if (b.to && b.to <= b.from) throw new BadRequestException({ message: "The end is before the beginning", fields: [{ path: "to", message: "Choose a later time" }] });
    let dealId: string | null = null, ref = "", since: Date | null = null, team: string | null = u.workspaceId;
    if (b.dealId) {
      dealId = (await this.svc.deal(u, b.dealId)).id; const [r, old, given, duty] = await Promise.all([this.prisma.rfq.findFirst({ where: { id: dealId, tenantId: t }, select: { ref: true, workspaceId: true, bids: { select: { ref: true }, take: 1, orderBy: { createdAt: "asc" } } } }), this.prisma.bid.findFirst({ where: { id: dealId, tenantId: t }, select: { ref: true, workspaceId: true, ownerId: true, createdAt: true } }), this.prisma.rfqAssignment.findFirst({ where: { rfqId: dealId, userId: u.id }, orderBy: { assignedAt: "asc" }, select: { assignedAt: true } }), this.prisma.bidDuty.findFirst({ where: { dealId, userId: u.id }, orderBy: { assignedAt: "asc" }, select: { assignedAt: true } })]);
      ref = r?.bids[0]?.ref ?? r?.ref ?? old?.ref ?? ""; team = r?.workspaceId ?? old?.workspaceId ?? team; since = [given?.assignedAt, duty?.assignedAt, old?.ownerId === u.id ? old.createdAt : null].filter((x): x is Date => !!x).sort((a, c) => +a - +c)[0] ?? null; if (!since) throw new ForbiddenException("You can only explain delays of bids you are responsible for");
    } else { const f = await this.prisma.followUpTask.findFirst({ where: { id: b.taskId, tenantId: t, assigneeId: u.id }, select: { nextAction: true, createdAt: true } }); if (!f) throw new NotFoundException("Follow-up not found"); ref = f.nextAction; since = f.createdAt; }
    const from = b.from < since ? since : b.from; if (b.to && b.to <= from) throw new BadRequestException("This time was before you received the task");
    // An open reason for the same cause is one reason, not two.
    if (await this.prisma.delayReason.findFirst({ where: { tenantId: t, userId: u.id, dealId, taskId: b.taskId ?? null, cause: b.cause, status: "PENDING" }, select: { id: true } })) throw new ConflictException("You already gave this reason. It waits for your manager");
    const row = await this.prisma.delayReason.create({ data: { tenantId: t, dealId, taskId: b.taskId ?? null, userId: u.id, cause: b.cause, comment: b.comment, fromAt: from, toAt: b.to ?? null, createdById: u.id } });
    await this.audit.log(u, "performance.delay_explained", { entityType: "delay", entityId: row.id, details: { ref, cause: DELAY_CAUSES[b.cause].label } });
    const to = (await teamAdmins(this.prisma, t, team)).filter((x) => x !== u.id); await this.notify.send(to, { category: "deadline", type: "perf.delay_reported", params: { name: u.name, ref, cause: DELAY_CAUSES[b.cause].label }, link: "/productivity/delays", tenantId: t }); this.svc.forget(t); return { id: row.id };
  }

  @RequireFeature("emp_perf", "edit")
  @Post(":id/decide")
  async decide(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ accept: z.boolean(), note: z.string().trim().max(500).nullish(), to: z.coerce.date().nullish() }), body); const t = u.tenantId as string, x = await this.prisma.delayReason.findFirst({ where: { id, tenantId: t } }); if (!x) throw new NotFoundException("Reason not found");
    if (x.userId === u.id) throw new ForbiddenException("Somebody else has to decide about your own reason"); await this.svc.person(u, await this.svc.rules(t), x.userId); if (!b.accept && !b.note) throw new BadRequestException({ message: "Write why you do not accept the reason", fields: [{ path: "note", message: "Required" }] });
    if (b.to && (b.to <= x.fromAt || b.to > new Date(Date.now() + 60_000))) throw new BadRequestException("Choose an end between the beginning and now");
    const n = await this.prisma.delayReason.updateMany({ where: { id, status: "PENDING" }, data: { status: b.accept ? "ACCEPTED" : "DECLINED", decidedById: u.id, decidedAt: new Date(), decisionNote: b.note || null, ...(b.accept && b.to ? { toAt: b.to } : {}) } }); if (!n.count) throw new ConflictException("Somebody already decided about this");
    const deal = x.dealId ? await this.prisma.rfq.findFirst({ where: { id: x.dealId }, select: { ref: true } }) : null; const ref = deal?.ref ?? (x.taskId ? (await this.prisma.followUpTask.findFirst({ where: { id: x.taskId }, select: { nextAction: true } }))?.nextAction : null) ?? "";
    await this.audit.log(u, b.accept ? "performance.delay_accepted" : "performance.delay_declined", { entityType: "delay", entityId: id, details: { ref, userId: x.userId, note: b.note ?? null } }); await this.notify.send([x.userId], { category: "deadline", type: b.accept ? "perf.delay_accepted" : "perf.delay_declined", params: { ref, note: b.note ?? "" }, link: "/productivity/delays", tenantId: t }); this.svc.forget(t); return { ok: true };
  }
}
