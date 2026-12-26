import { closedTenantIds } from "../common/organisation";
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { PRE_SUBMISSION_STAGES, stageLabel } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { NotifyService, type NotifyInput } from "../notifications/notify.service";
import { backgroundJobs } from "../common/jobs";
import { RfqService } from "./rfq.service";
import { opsSettings } from "./settings";

const H = 3600_000;

/** Deadline, overdue, follow-up and approval reminders. Each person gets one of a kind per record and day. */
@Injectable()
export class OpsJobs implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("BidOps");
  private timer: NodeJS.Timeout | null = null;
  constructor(private prisma: PrismaService, private notify: NotifyService, private rfqs: RfqService) {}
  onModuleInit() {
    if (!backgroundJobs()) return;
    this.timer = setInterval(() => this.tick().catch((e) => this.log.warn(String(e))), 15 * 60_000);
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  private async once(users: string[], n: NotifyInput, now: Date) {
    const since = new Date(`${now.toISOString().slice(0, 10)}T00:00:00Z`);
    const had = new Set((await this.prisma.notification.findMany({ where: { userId: { in: users }, type: n.type, link: n.link, createdAt: { gte: since }, ...(n.params?.id ? { params: { path: ["id"], equals: n.params.id as string } } : {}) }, select: { userId: true } })).map((x) => x.userId));
    await this.notify.send(users.filter((x) => x && !had.has(x)), n);
  }

  async tick(now = new Date()) {
    const settings = new Map<string, Awaited<ReturnType<typeof opsSettings>>>();
    const conf = async (t: string) => { if (!settings.has(t)) settings.set(t, await opsSettings(this.prisma, t)); return settings.get(t)!; };
    const open = await this.prisma.rfq.findMany({ where: { archivedAt: null, tenant: { status: { in: ["ACTIVE", "TRIAL"] } }, stage: { in: PRE_SUBMISSION_STAGES.filter((s) => s !== "ON_HOLD") } }, select: { id: true, tenantId: true, ref: true, title: true, stage: true, stageChangedAt: true, dueAt: true, internalDeadline: true, assigneeId: true, workspaceId: true, priority: true }, take: 20_000 });
    for (const r of open) {
      const dates = [r.dueAt, r.internalDeadline].filter(Boolean) as Date[];
      const next = dates.sort((a, b) => +a - +b)[0];
      const link = `/rfqs/${r.id}`;
      if (next && next < now) await this.once([r.assigneeId ?? "", ...(await this.rfqs.managers(r.tenantId, r.workspaceId))].filter(Boolean), { category: "deadline", type: "deadline.rfq_overdue", params: { ref: r.ref, title: r.title }, link, tenantId: r.tenantId, priority: r.priority === "URGENT" ? "urgent" : "high" }, now);
      else if (next && +next - +now <= 48 * H) await this.once(r.assigneeId ? [r.assigneeId] : await this.rfqs.managers(r.tenantId, r.workspaceId), { category: "deadline", type: "deadline.rfq", params: { ref: r.ref, title: r.title, dueAt: next }, link, tenantId: r.tenantId }, now);
      const s = await conf(r.tenantId); const sla = s.stages[r.stage as keyof typeof s.stages]?.slaHours;
      if (sla && +now - +r.stageChangedAt > sla * H) await this.once(await this.rfqs.managers(r.tenantId, r.workspaceId), { category: "deadline", type: "deadline.stage", params: { ref: r.ref, stage: stageLabel(r.stage, s.stages), hours: sla }, link, tenantId: r.tenantId }, now);
    }
    const day = new Date(`${now.toISOString().slice(0, 10)}T00:00:00Z`);
    const fu = await this.prisma.followUpTask.findMany({ where: { tenantId: { notIn: await closedTenantIds(this.prisma, "follow_up_tasks") }, status: { in: ["PENDING", "RESCHEDULED"] }, dueAt: { lt: new Date(+day + 24 * H) }, OR: [{ rfqId: null }, { rfq: { archivedAt: null } }] }, include: { rfq: { select: { ref: true, workspaceId: true } } }, take: 20_000 });
    for (const x of fu) {
      const late = x.dueAt < now;
      if (late || !x.sequenceId) await this.once([x.assigneeId], { category: "deadline", type: late ? "followup.overdue" : "followup.due", params: { id: x.id, action: x.nextAction, ref: x.rfq?.ref ?? "" }, link: "/follow-up-tasks", tenantId: x.tenantId }, now);
      // Admins hear about it only when a follow-up is more than a day late. Follow-ups of a plan have their own escalation.
      if (!x.sequenceId && +now - +x.dueAt > 24 * H) await this.once((await this.rfqs.managers(x.tenantId, x.rfq?.workspaceId)).filter((m) => m !== x.assigneeId), { category: "deadline", type: "followup.overdue", params: { id: x.id, action: x.nextAction, ref: x.rfq?.ref ?? "" }, link: "/follow-up-tasks", tenantId: x.tenantId }, now);
    }
    const waiting = await this.prisma.approval.findMany({ where: { tenantId: { notIn: await closedTenantIds(this.prisma, "approvals") }, status: "PENDING", bid: { status: "approval_pending", archivedAt: null } }, include: { bid: { select: { id: true, ref: true, workspaceId: true } } }, take: 5000 });
    for (const a of waiting) {
      const hours = Math.floor((+now - +a.createdAt) / H);
      if (hours < (await conf(a.tenantId)).approvalReminderHours) continue;
      const to = a.level === "SUPER" ? await this.notify.superAdmins(a.tenantId) : await this.rfqs.managers(a.tenantId, a.bid.workspaceId);
      await this.once(to.filter((x) => x !== a.requestedById), { category: "approval", type: "deadline.approval", params: { ref: a.bid.ref, hours }, link: `/bids/${a.bid.id}`, tenantId: a.tenantId }, now);
    }
    await this.prisma.workLock.deleteMany({ where: { expiresAt: { lt: new Date(+now - 24 * H) } } });
  }
}
