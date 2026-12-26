import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { alertsFor, ALERT_KINDS, GOOD_ALERTS, targetLabel, type AlertKind, type Grants } from "@sampbidx/core";
import { CatalogService } from "../common/catalog.service";
import { backgroundJobs } from "../common/jobs";
import { closedTenantIds, teamAdmins } from "../common/organisation";
import { can, type AuthUser } from "../common/context";
import { PrismaService } from "../common/prisma.service";
import { NotifyService } from "../notifications/notify.service";
import { WorkService, type Employee } from "./work.service";

const EVERY = 5 * 60_000;

/** Looks every five minutes whether one of the alerts of an organisation applies. Each alert is told once a day for each person. */
@Injectable()
export class WorkJobs implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("WorkStatus"); private timer: NodeJS.Timeout | null = null; private busy = false;
  constructor(private prisma: PrismaService, private svc: WorkService, private notify: NotifyService, private catalog: CatalogService) {}
  onModuleInit() { if (backgroundJobs()) this.timer = setInterval(() => { if (this.busy) return; this.busy = true; this.run().catch((e) => this.log.warn(String(e))).finally(() => { this.busy = false; }); }, EVERY); }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  async run() {
    const tenants = await this.prisma.tenant.findMany({ where: { id: { notIn: await closedTenantIds(this.prisma, "work_status") } }, include: { plan: true } }); let n = 0;
    for (const t of tenants) { if (!this.catalog.allocation(t).includes("work_status")) continue; try { n += await this.check(t.id, t.primaryAdminId); } catch (e) { this.log.warn(`${t.id}: ${String(e)}`); } }
    return n;
  }

  /** Alerts of one organisation. Returns how many new ones were found. */
  async check(tenantId: string, ownerId: string | null) {
    const r = await this.svc.rules(tenantId); if (!Object.values(r.work.alerts).some((a) => a.on)) return 0; const passed = this.svc.dayPassed(r);
    // On days off nobody is disturbed.
    if (passed === null || passed === 0) return 0;
    const admin = { id: ownerId ?? "", tenantId, level: "super", isPlatform: false, access: {} as Grants } as unknown as AuthUser; const people = (await this.svc.employees(admin)); if (!people.length) return 0;
    const today = this.svc.dayRange(r.today, r.today, r.tz), day = new Date(r.today); const [state, counts, targets, had] = await Promise.all([this.svc.live(admin, r, people), this.svc.counts(tenantId, r, today), this.svc.targetStates(tenantId, r, people), this.prisma.workAlert.findMany({ where: { tenantId, day }, select: { userId: true, kind: true, metric: true } })]);
    const known = new Set(had.map((x) => `${x.userId}:${x.kind}:${x.metric}`)); let made = 0; const managers = new Map<string | null, string[]>(); const supers = Object.values(r.work.alerts).some((a) => a.on && a.supers) ? await this.notify.superAdmins(tenantId) : [];
    for (const p of people) {
      const s = state.get(p.id)!;
      for (const a of alertsFor({ counts: counts(p.id), late: counts(p.id).late, quietMinutes: s.quiet, absence: s.absence?.kind ?? null, dayPassed: passed, targets: targets.get(p.id) ?? [] }, r.work)) {
        const metric = a.metric ?? ""; if (known.has(`${p.id}:${a.kind}:${metric}`)) continue;
        // The unique key decides, also when two servers look at the same moment.
        const row = await this.prisma.workAlert.createMany({ data: [{ tenantId, userId: p.id, kind: a.kind, metric, day, value: a.value, threshold: a.at }], skipDuplicates: true }); if (!row.count) continue; made++;
        if (!managers.has(p.team?.id ?? null)) managers.set(p.team?.id ?? null, await teamAdmins(this.prisma, tenantId, p.team?.id)); await this.tell(tenantId, p, a, r.work.alerts[a.kind], managers.get(p.team?.id ?? null)!, supers);
      }
    }
    if (made) this.svc.hint(tenantId); return made;
  }

  private async tell(tenantId: string, p: Employee, a: { kind: AlertKind; value: number; at: number; metric?: string }, rule: { person: boolean; managers: boolean; supers: boolean }, managers: string[], supers: string[]) {
    const what = a.metric ? targetLabel(a.metric as never) : ALERT_KINDS[a.kind].label, base = { category: "deadline" as const, tenantId }; const params = { what, value: a.value, at: a.at, name: p.name };
    if (rule.person) await this.notify.send([p.id], { ...base, type: `work.own_${a.kind}`, params, link: "/work" });
    const above = [...new Set([...(rule.managers ? managers : []), ...(rule.supers ? supers : [])])].filter((x) => x !== p.id); const may = above.length ? await this.allowed(above) : [];
    if (may.length) await this.notify.send(may, { ...base, type: GOOD_ALERTS.includes(a.kind) ? "work.team_good" : "work.team_alert", params, link: `/work/people/${p.id}` });
  }
  /** Only people who may open the page hear about others. */
  private async allowed(ids: string[]) {
    const users = await this.prisma.user.findMany({ where: { id: { in: ids }, status: "ACTIVE", deletedAt: null }, include: { tenant: { include: { plan: true } }, workspace: true } }); const out: string[] = [];
    for (const x of users) if (can(await this.catalog.principal(x, { id: "", stage: "FULL" }), "work_status")) out.push(x.id); return out;
  }
}
