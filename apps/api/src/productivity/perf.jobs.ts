import type { Prisma } from "@prisma/client";
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { PERF_ALERTS, PERF_ALERT_KEYS, periodBefore, scorePeriod, SCORE_PERIOD_KEYS, type Grants } from "@sampbidx/core";
import { CatalogService } from "../common/catalog.service";
import { can, type AuthUser } from "../common/context";
import { backgroundJobs } from "../common/jobs";
import { closedTenantIds, teamAdmins } from "../common/organisation";
import { PrismaService } from "../common/prisma.service";
import { NotifyService } from "../notifications/notify.service";
import { WorkService, type Employee } from "../work/work.service";
import { findAlerts, type Found } from "./alerts";
import { ProductivityService, type PerfRules } from "./productivity.service";
import { snapshotOf } from "./snapshot";

const EVERY = 15 * 60_000;
/** More than this many new alerts of one kind for one reader in one round become one message. */
const SINGLE = 3;

/** Finds delays every quarter of an hour and keeps the results of every finished period. */
@Injectable()
export class ProductivityJobs implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("Performance"); private timer: NodeJS.Timeout | null = null; private busy = false; private kept = new Set<string>();
  constructor(private prisma: PrismaService, private svc: ProductivityService, private work: WorkService, private notify: NotifyService, private catalog: CatalogService) {}
  onModuleInit() { if (backgroundJobs()) this.timer = setInterval(() => { if (this.busy) return; this.busy = true; this.run().catch((e) => this.log.warn(String(e))).finally(() => { this.busy = false; }); }, EVERY); }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  async run() {
    const [closed, noAlerts, noHistory] = await Promise.all(["emp_perf", "emp_alerts", "emp_history"].map((k) => closedTenantIds(this.prisma, k)));
    const tenants = await this.prisma.tenant.findMany({ where: { id: { notIn: closed } }, include: { plan: true } });
    for (const t of tenants) {
      const has = this.catalog.allocation(t); if (!has.includes("emp_perf")) continue;
      try { if (has.includes("emp_alerts") && !noAlerts.includes(t.id)) await this.check(t.id); if (has.includes("emp_history") && !noHistory.includes(t.id)) await this.keep(t.id); } catch (e) { this.log.warn(`${t.id}: ${String(e)}`); }
    }
  }

  // ---------------------------------------------------------------- Alerts
  /** Returns how many new alerts were found. An alert ends by itself when its cause is gone. */
  async check(tenantId: string, always = false) {
    const r = await this.svc.rules(tenantId), passed = this.work.dayPassed(r); if (!always && (passed === null || passed === 0)) return 0; if (!PERF_ALERT_KEYS.some((k) => r.policy.alerts[k].on)) return 0;
    const f = await this.svc.facts(tenantId, r.now, r), now = findAlerts(f, r.policy, r.cal, r.now); const [open, before] = await Promise.all([this.prisma.performanceAlert.findMany({ where: { tenantId, endedAt: null }, select: { id: true, kind: true, targetId: true, userId: true } }), this.prisma.performanceAlert.count({ where: { tenantId } })]);
    const key = (a: { kind: string; targetId: string; userId: string }) => `${a.kind}:${a.targetId}:${a.userId}`, live = new Set(now.map(key)), had = new Set(open.map(key)); const gone = open.filter((a) => !live.has(key(a))).map((a) => a.id); if (gone.length) await this.prisma.performanceAlert.updateMany({ where: { id: { in: gone } }, data: { endedAt: r.now } });
    const fresh: Found[] = []; for (const a of now) if (!had.has(key(a))) { const n = await this.prisma.performanceAlert.createMany({ data: [{ tenantId, ...a }], skipDuplicates: true }); if (n.count) fresh.push(a); }
    // The first round only takes stock: nobody gets a message for every old bid at once.
    if (before && fresh.length) await this.tell(tenantId, fresh, r); return fresh.length;
  }
  private async tell(tenantId: string, fresh: Found[], r: PerfRules) {
    const f = await this.svc.facts(tenantId, r.now, r); const face = await this.svc.faces(tenantId, fresh.map((a) => a.userId)); const teams = new Map((await this.prisma.user.findMany({ where: { id: { in: fresh.map((a) => a.userId) } }, select: { id: true, workspaceId: true } })).map((x) => [x.id, x.workspaceId])); const above = new Map<string | null, string[]>(); const supers = PERF_ALERT_KEYS.some((k) => r.policy.alerts[k].on && r.policy.alerts[k].supers) ? await this.notify.superAdmins(tenantId) : [];
    const mail = new Map<string, { to: string; own: boolean; list: Found[] }>(); const put = (to: string, a: Found, own: boolean) => { const k = `${to}:${a.kind}:${own}`, x = mail.get(k); if (x) x.list.push(a); else mail.set(k, { to, own, list: [a] }); };
    for (const a of fresh) { const rule = r.policy.alerts[a.kind], team = teams.get(a.userId) ?? null; if (rule.person) put(a.userId, a, true); if (rule.managers && !above.has(team)) above.set(team, await teamAdmins(this.prisma, tenantId, team)); for (const x of new Set([...(rule.managers ? above.get(team)! : []), ...(rule.supers ? supers : [])])) if (x !== a.userId) put(x, a, false); }
    const may = await this.allowed([...new Set([...mail.values()].map((x) => x.to))]), base = { category: "deadline" as const, tenantId };
    for (const m of mail.values()) {
      const level = may.get(m.to); if (!level || (!m.own && level === "member")) continue; const what = PERF_ALERTS[m.list[0].kind].label;
      if (m.list.length > SINGLE) { await this.notify.send([m.to], { ...base, type: "perf.alert_many", params: { what, count: m.list.length }, link: `/productivity/alerts?kind=${m.list[0].kind}` }); continue; }
      for (const a of m.list) { const d = a.dealId ? f.deals.get(a.dealId) : undefined, ref = d?.ref ?? f.followUps.get(a.targetId)?.what ?? ""; await this.notify.send([m.to], { ...base, type: m.own ? "perf.alert_own" : "perf.alert_team", params: { what, ref, name: face(a.userId)?.name ?? "" }, link: m.own && d ? (d.bidIds[0] ? `/bids/${d.bidIds[0]}` : `/rfqs/${d.id}`) : `/productivity/alerts?kind=${a.kind}` }); }
    }
  }
  /** Only people who may open the page get a message. */
  private async allowed(ids: string[]) {
    const users = ids.length ? await this.prisma.user.findMany({ where: { id: { in: ids }, status: "ACTIVE", deletedAt: null }, include: { tenant: { include: { plan: true } }, workspace: true } }) : []; const out = new Map<string, string>();
    for (const x of users) { const p = await this.catalog.principal(x, { id: "", stage: "FULL" }); if (can(p, "emp_alerts")) out.set(x.id, p.level); } return out;
  }

  // ---------------------------------------------------------------- Finished periods
  /** Keeps the figures of the last finished week, month, quarter, half-year and financial year with the rules that apply now. Kept results are never calculated again. */
  async keep(tenantId: string) {
    const r = await this.svc.rules(tenantId); let made = 0;
    // The longest period first: what was read for it serves the shorter ones as well.
    const due = SCORE_PERIOD_KEYS.filter((k) => r.policy.keep[k]).map((kind) => ({ kind, p: periodBefore(kind, scorePeriod(kind, r.today, r.fyStart).first, r.fyStart) })).sort((a, b) => a.p.first.localeCompare(b.p.first));
    const boss = { id: "", tenantId, level: "super", isPlatform: false, access: {} as Grants } as unknown as AuthUser; let everyone: Employee[] | null = null;
    for (const { kind, p } of due) {
      const key = `${tenantId}:${kind}:${p.first}`; if (this.kept.has(key)) continue; const firstDay = new Date(p.first);
      if (await this.prisma.performanceRecord.count({ where: { tenantId, kind, firstDay } })) { this.kept.add(key); continue; }
      const d = this.svc.dates(r, { kind, day: p.first }), f = await this.svc.facts(tenantId, d.from, r), pace = this.svc.pace(f, d, r); everyone ??= await this.work.employees(boss, {}, true);
      const rows: Prisma.PerformanceRecordCreateManyInput[] = [];
      for (const [i, x] of everyone.entries()) {
        const s = snapshotOf(this.svc, f, x, d, r, pace), n = s.figures;
        if (n.tasksAssigned + n.tasksDone + n.tasksPending + n.helped + n.quotesPrepared > 0) rows.push({ tenantId, userId: x.id, kind, firstDay, lastDay: new Date(p.last), label: p.label, score: s.score.overall, data: JSON.parse(JSON.stringify(s)) as object, policy: rulesKept(r) });
        if (i % 25 === 24) await new Promise((go) => setImmediate(go)); // Requests of people come first
      }
      // All people of a period or none, so that a failure never leaves half of it behind.
      const parts = Array.from({ length: Math.ceil(rows.length / 100) }, (_, i) => rows.slice(i * 100, i * 100 + 100));
      if (parts.length) made += (await this.prisma.$transaction(parts.map((data) => this.prisma.performanceRecord.createMany({ data, skipDuplicates: true })))).reduce((a, x) => a + x.count, 0); this.kept.add(key);
    }
    return made;
  }
}
/** The part of the rules that explains a score. */
export const rulesKept = (r: PerfRules) => { const { weights, full, minCases, minParams, startHours, complexity } = r.policy; return JSON.parse(JSON.stringify({ weights, full, minCases, minParams, startHours, complexity })) as object; };
