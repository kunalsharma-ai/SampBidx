import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { TatReminder, TatSettings, dueReminder, formatMinutes, tatClock } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { backgroundJobs } from "../common/jobs";
import { closedTenantIds } from "../common/organisation";
import { NotifyService, type NotifyInput } from "../notifications/notify.service";
import { RfqService } from "../ops/rfq.service";
import { tatConfig } from "./clock";

/** Watches both kinds of clocks once a minute: the client's TAT of each bid, and apart from it each vendor's own deadline. */
@Injectable()
export class TatService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("TAT");
  private timer: NodeJS.Timeout | null = null;
  private busy = false;
  constructor(private prisma: PrismaService, private notify: NotifyService, private rfqs: RfqService) {}
  onModuleInit() {
    if (!backgroundJobs()) return;
    this.timer = setInterval(() => { if (this.busy) return; this.busy = true; this.tick().catch((e) => this.log.warn(String(e))).finally(() => { this.busy = false; }); }, 60_000);
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  /** Writes the notice first. Only who wrote it sends it, so two servers never tell somebody twice. */
  private async claim(n: { tenantId: string; scope: string; targetId: string; deadline: Date }, send: string, covered: string[]) {
    const { count } = await this.prisma.tatNotice.createMany({ data: [{ ...n, key: send }], skipDuplicates: true });
    if (covered.length > 1) await this.prisma.tatNotice.createMany({ data: covered.map((key) => ({ ...n, key })), skipDuplicates: true });
    return count > 0;
  }

  async tick(now = new Date()) {
    const closed = await closedTenantIds(this.prisma, "tat");
    const conf = new Map<string, TatSettings>();
    const settings = async (t: string) => { if (!conf.has(t)) conf.set(t, await tatConfig(this.prisma, t)); return conf.get(t)!; };
    await this.bids(now, closed, settings);
    await this.vendors(now, closed, settings);
  }

  private async bids(now: Date, closed: string[], settings: (t: string) => Promise<TatSettings>) {
    for (let after: string | undefined; ;) {
      const rows = await this.prisma.rfq.findMany({ where: { tenantId: { notIn: closed }, archivedAt: null, tatResult: null, tatDeadline: { gt: new Date(+now - 14 * 86400_000) } }, select: { id: true, tenantId: true, ref: true, title: true, assigneeId: true, workspaceId: true, tatStartedAt: true, tatDeadline: true, tatBasis: true }, orderBy: { id: "asc" }, take: 2000, ...(after ? { cursor: { id: after }, skip: 1 } : {}) });
      const sent = await this.sent("BID", rows.map((r) => r.id));
      for (const r of rows) {
        const s = await settings(r.tenantId); if (!s.enabled) continue;
        const times = { startedAt: r.tatStartedAt!, deadline: r.tatDeadline!, basis: r.tatBasis };
        const due = dueReminder(times, s, sent.get(`${r.id}|${+r.tatDeadline!}`) ?? [], now);
        if (!due || !(await this.claim({ tenantId: r.tenantId, scope: "BID", targetId: r.id, deadline: r.tatDeadline! }, due.send.key, due.covered))) continue;
        const left = tatClock(times, s, now).remainingMinutes; const p = due.send.percent;
        const note: NotifyInput = { category: "deadline", type: p > 100 ? "tat.overdue" : p === 100 ? "tat.reached" : "tat.reminder", params: { ref: r.ref, title: r.title, percent: p, left: formatMinutes(Math.max(left, 0)), late: formatMinutes(Math.max(-left, 1)) }, link: `/rfqs/${r.id}`, tenantId: r.tenantId, priority: p >= 100 ? "urgent" : p >= 75 ? "high" : "normal" };
        await this.notify.send(await this.people(r, due.send, s), note);
      }
      if (rows.length < 2000) return;
      after = rows[rows.length - 1].id;
    }
  }
  private async sent(scope: string, ids: string[]) {
    const m = new Map<string, string[]>();
    for (const n of await this.prisma.tatNotice.findMany({ where: { scope, targetId: { in: ids } }, select: { targetId: true, deadline: true, key: true } })) { const k = `${n.targetId}|${+n.deadline}`; m.set(k, [...(m.get(k) ?? []), n.key]); }
    return m;
  }
  /** Owner first; Admins and Super Admins from the share of the time set in the rules. Without an owner the Admins are told straight away. */
  private async people(r: { id: string; tenantId: string; assigneeId: string | null; workspaceId: string | null }, n: TatReminder, s: TatSettings) {
    const to = new Set<string>(); const c = s.reminders;
    if (c.notifyOwner && r.assigneeId) to.add(r.assigneeId);
    if (c.notifyTeam) for (const a of await this.prisma.rfqAssignment.findMany({ where: { rfqId: r.id, endedAt: null }, select: { userId: true } })) to.add(a.userId);
    const supers = await this.notify.superAdmins(r.tenantId);
    if (!r.assigneeId || (c.adminsFrom !== null && n.percent >= c.adminsFrom)) for (const id of await this.rfqs.managers(r.tenantId, r.workspaceId)) if (!supers.includes(id)) to.add(id);
    if ((c.superAdminsFrom !== null && n.percent >= c.superAdminsFrom) || (!r.assigneeId && !to.size)) for (const id of supers) to.add(id);
    return [...to];
  }

  private async vendors(now: Date, closed: string[], settings: (t: string) => Promise<TatSettings>) {
    const open = await this.prisma.vendorInvite.findMany({ where: { tenantId: { notIn: closed }, status: { in: ["INVITED", "VIEWED"] }, vendorRfq: { status: "SENT", archivedAt: null, deadline: { gt: new Date(+now - 14 * 86400_000) } } }, include: { vendorRfq: { select: { id: true, ref: true, deadline: true, createdById: true } } }, take: 10_000 });
    if (!open.length) return;
    const sent = await this.sent("VENDOR", open.map((i) => i.id));
    const names = new Map((await this.prisma.company.findMany({ where: { id: { in: [...new Set(open.map((i) => i.vendorId))] } }, select: { id: true, name: true } })).map((v) => [v.id, v.name]));
    for (const i of open) {
      const deadline = i.dueAt ?? i.vendorRfq.deadline; const base = await settings(i.tenantId);
      // Vendors work in their own hours and time zones, so their clock always counts real time.
      const s = { ...base, reminders: { ...base.reminders, at: [75, 100], overdueEvery: 0 } }; const times = { startedAt: i.sentAt, deadline, basis: "elapsed" };
      const due = dueReminder(times, s, sent.get(`${i.id}|${+deadline}`) ?? [], now);
      if (!due || !(await this.claim({ tenantId: i.tenantId, scope: "VENDOR", targetId: i.id, deadline }, due.send.key, due.covered))) continue;
      await this.notify.send([i.assignedToId ?? i.vendorRfq.createdById], { category: "deadline", type: due.send.percent >= 100 ? "vendor.late" : "vendor.soon", params: { ref: i.vendorRfq.ref, vendor: names.get(i.vendorId) ?? "Vendor", left: formatMinutes((+deadline - +now) / 60_000) }, link: `/procurement/${i.vendorRfq.id}`, tenantId: i.tenantId, priority: due.send.percent >= 100 ? "high" : "normal" });
    }
  }
}
