import { Body, Controller, ForbiddenException, Get, Put, Query } from "@nestjs/common";
import { PERF_ALERT_KEYS, PERF_ALERTS, productivityPolicy, type PerfAlert, type ProductivityPolicy } from "@sampbidx/core";
import { AuditService } from "../common/audit.service";
import { mayDo, type AuthUser } from "../common/context";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { PrismaService } from "../common/prisma.service";
import { parse, z } from "../common/zod";
import { WorkService } from "../work/work.service";
import { findAlerts } from "./alerts";
import { tidy } from "./productivity.controller";
import { ProductivityService } from "./productivity.service";

export const ALERT_RULES = z.object(Object.fromEntries(PERF_ALERT_KEYS.map((k) => [k, z.object({ on: z.boolean(), after: z.number().int().min(PERF_ALERTS[k].min, `At least ${PERF_ALERTS[k].min}`).max(PERF_ALERTS[k].max, `At most ${PERF_ALERTS[k].max}`), person: z.boolean(), managers: z.boolean(), supers: z.boolean() })])) as unknown as Record<PerfAlert, z.ZodType<ProductivityPolicy["alerts"][PerfAlert]>>);

/** Delays and risks as they are now. A person sees the own ones, managers those of their people. */
@RequireFeature("emp_alerts", "view")
@Controller("productivity/alerts")
export class PerfAlertsController {
  constructor(private prisma: PrismaService, private svc: ProductivityService, private work: WorkService, private audit: AuditService) {}

  @Get()
  async list(@CurrentUser() u: AuthUser, @Query() query: unknown) {
    const q = parse(z.object({ kind: z.enum(PERF_ALERT_KEYS as [PerfAlert, ...PerfAlert[]]).optional(), userId: z.string().uuid().optional(), teamId: z.string().uuid().optional(), page: z.coerce.number().int().min(1).default(1) }), tidy(query)); const t = u.tenantId as string, r = await this.svc.rules(t), people = await this.svc.people(u, r, { userId: q.userId, teamId: q.teamId }), who = new Map(people.map((p) => [p.id, p])), size = 30;
    const f = await this.svc.facts(t, r.now, r); const all = findAlerts(f, r.policy, r.cal, r.now).filter((a) => who.has(a.userId)); const rows = all.filter((a) => !q.kind || a.kind === q.kind).sort((a, b) => +a.external - +b.external || PERF_ALERT_KEYS.indexOf(a.kind) - PERF_ALERT_KEYS.indexOf(b.kind) || b.value - a.value), page = rows.slice((q.page - 1) * size, q.page * size); const refs = await this.svc.refs(u, page.flatMap((x) => (x.dealId ? [x.dealId] : [])));
    return { timezone: r.tz, own: u.level === "member", canConfigure: mayDo(u, "emp_alerts", "configure") && r.policy.ownAlerts, total: rows.length, page: q.page, pageSize: size, counts: PERF_ALERT_KEYS.filter((k) => r.policy.alerts[k].on).map((k) => ({ kind: k, label: PERF_ALERTS[k].label, n: all.filter((a) => a.kind === k).length })), rows: page.map((a) => ({ key: `${a.kind}:${a.targetId}:${a.userId}`, kind: a.kind, label: PERF_ALERTS[a.kind].label, unit: PERF_ALERTS[a.kind].unit, text: PERF_ALERTS[a.kind].text, value: a.value, external: a.external, person: { id: a.userId, name: who.get(a.userId)!.name, photo: who.get(a.userId)!.photo }, what: f.followUps.get(a.targetId)?.what ?? null, bid: refs.get(a.dealId ?? "") ?? null, dealId: a.dealId, taskId: f.followUps.has(a.targetId) ? a.targetId : null })) };
  }

  @Get("settings")
  async settings(@CurrentUser() u: AuthUser) { const r = await this.svc.rules(u.tenantId as string); return { alerts: r.policy.alerts, canEdit: mayDo(u, "emp_alerts", "configure") && r.policy.ownAlerts, byConsole: !r.policy.ownAlerts }; }
  @RequireFeature("emp_alerts", "full")
  @Put("settings")
  async save(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ alerts: ALERT_RULES }), body), t = u.tenantId as string, r = await this.svc.rules(t); if (!r.policy.ownAlerts) throw new ForbiddenException("The alert limits of your organisation are set by the platform"); const next = productivityPolicy({ alerts: b.alerts }, r.policy).alerts;
    await this.prisma.$executeRaw`UPDATE "Tenant" SET "settings" = jsonb_set("settings", '{performanceAlerts}', ${JSON.stringify(next)}::jsonb) WHERE id = ${t}`; await this.audit.log(u, "performance.alerts_changed", { entityType: "performance", entityId: "alerts", before: r.policy.alerts, after: next }); return { alerts: next };
  }
}
