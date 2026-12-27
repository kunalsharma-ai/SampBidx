import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { backgroundJobs } from "../common/jobs";
import { closedTenantIds } from "../common/organisation";
import { PrismaService } from "../common/prisma.service";
import { NotifyService } from "../notifications/notify.service";
import { followed, loadWorkflows, managersOf, nameOfStage } from "./load";

const H = 3600_000;

/** Tells the person named in the process when a stage stays over its time limit. Once for every time limit that passed. */
@Injectable()
export class ProcessJobs implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("Process");
  private timer: NodeJS.Timeout | null = null;
  private busy = false;
  constructor(private prisma: PrismaService, private notify: NotifyService) {}
  onModuleInit() {
    if (!backgroundJobs()) return;
    this.timer = setInterval(() => { if (this.busy) return; this.busy = true; this.tick().catch((e) => this.log.warn(String(e))).finally(() => { this.busy = false; }); }, 15 * 60_000);
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  async tick(now = new Date()) {
    // The standard stages have no time limits: only organisations with stages of their own can escalate.
    const tenants = await this.prisma.processWorkflow.findMany({ where: { tenantId: { notIn: await closedTenantIds(this.prisma, "process_guide") } }, distinct: ["tenantId"], select: { tenantId: true } });
    for (const { tenantId } of tenants) {
      const list = await loadWorkflows(this.prisma, tenantId); if (!list.some((w) => w.versions.some((v) => v.stages.some((s) => s.enabled && s.escalateHours !== null)))) continue;
      const m = await managersOf(this.prisma, tenantId);
      for (const c of await followed(this.prisma, tenantId, { archivedAt: null, stage: { notIn: ["WON", "LOST", "CANCELLED", "NO_BID"] } }, now, list)) for (const p of c.progress.stages) {
        const s = c.version.stages.find((x) => x.key === p.key)!; if (p.state !== "delayed" || !p.dueAt || s.escalateHours === null || +now < +new Date(p.dueAt) + s.escalateHours * H) continue;
        const id = `${c.row.id}:${s.key}:${new Date(p.dueAt).toISOString()}`; const admins = m.of(c.bid?.workspaceId ?? c.row.workspaceId), to = s.escalateTo === "ADMIN" && admins.length ? admins : m.supers;
        const had = new Set((await this.prisma.notification.findMany({ where: { userId: { in: to }, type: "process.late", params: { path: ["id"], equals: id } }, select: { userId: true } })).map((x) => x.userId));
        await this.notify.send(to.filter((x) => !had.has(x)), { category: "deadline", type: "process.late", params: { id, stage: nameOfStage(c.version, s.key), ref: c.bid?.ref ?? c.row.ref, hours: s.escalateHours }, link: `/guide/bids/${c.row.id}`, tenantId, priority: "high" });
      }
    }
  }
}
