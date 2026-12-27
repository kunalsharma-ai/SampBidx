import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Put } from "@nestjs/common";
import { POLICY_LIMITS, productivityPolicy, SCORE_KEYS, SCORE_PERIOD_KEYS, weightsProblem, type ProductivityPolicy } from "@sampbidx/core";
import { AuditService } from "../common/audit.service";
import { CatalogService } from "../common/catalog.service";
import type { AuthUser } from "../common/context";
import { CurrentUser, Platform } from "../common/decorators";
import { PrismaService } from "../common/prisma.service";
import { parse, z } from "../common/zod";
import { ALERT_RULES } from "./alerts.controller";
import { ProductivityService } from "./productivity.service";

const L = POLICY_LIMITS, pct = z.number().min(0).max(100), bonus = z.number().min(L.bonus[0]).max(L.bonus[1]); const each = <K extends string>(keys: readonly K[], v: z.ZodType) => z.object(Object.fromEntries(keys.map((k) => [k, v])));
const POLICY = z.object({
  weights: each(SCORE_KEYS, pct), full: each(SCORE_KEYS, z.number().min(1).max(100)), minCases: z.number().int().min(L.minCases[0]).max(L.minCases[1]), minParams: z.number().int().min(L.minParams[0]).max(L.minParams[1]), startHours: z.number().min(L.startHours[0]).max(L.startHours[1]),
  complexity: z.object({ countries: bonus, methods: bonus, vendors: bonus, rounds: bonus, max: z.number().min(L.max[0]).max(L.max[1]) }), show: z.object({ ownScore: z.boolean(), ranking: z.boolean(), managerPeople: z.boolean() }), keep: each(SCORE_PERIOD_KEYS, z.boolean()), selfEvaluation: z.boolean(), ownAlerts: z.boolean(), alerts: ALERT_RULES,
});
const CODE = ["emp_perf", "emp_contribution", "emp_compare", "emp_reports", "emp_alerts", "emp_history", "emp_appraisals", "emp_confidential"];

/** The rules of Employee Productivity & Performance: for everybody, and different ones for single organisations. Which parts an organisation has is decided by its plan. */
@Platform()
@Controller("console/employee-performance")
export class ConsoleProductivityController {
  constructor(private prisma: PrismaService, private audit: AuditService, private catalog: CatalogService, private svc: ProductivityService) {}
  private async all(): Promise<ProductivityPolicy> { const s = await this.prisma.systemState.findUnique({ where: { id: 1 }, select: { settings: true } }); return productivityPolicy((s?.settings as { productivity?: unknown } | null)?.productivity); }
  private read(body: unknown): ProductivityPolicy { const b = parse(z.object({ policy: POLICY }), body).policy as unknown as ProductivityPolicy; const bad = weightsProblem(b.weights); if (bad) throw new BadRequestException({ message: bad, fields: [{ path: "policy.weights", message: bad }] }); return b; }

  @Get()
  async get() {
    const [policy, tenants] = await Promise.all([this.all(), this.prisma.tenant.findMany({ where: { status: { not: "ARCHIVED" } }, include: { plan: true }, orderBy: { name: "asc" } })]);
    return { policy, organisations: tenants.map((t) => { const has = this.catalog.allocation(t); return { id: t.id, name: t.name, parts: CODE.filter((k) => has.includes(k)), own: !!(t.settings as { productivity?: unknown }).productivity, alerts: !!(t.settings as { performanceAlerts?: unknown }).performanceAlerts }; }) };
  }
  @Put()
  async put(@CurrentUser() u: AuthUser, @Body() body: unknown) { const next = this.read(body), before = await this.all(); await this.prisma.$executeRaw`UPDATE "SystemState" SET "settings" = jsonb_set("settings", '{productivity}', ${JSON.stringify(next)}::jsonb) WHERE id = 1`; await this.audit.log(u, "platform.performance_rules_changed", { entityType: "platform", entityId: "performance", before, after: next }); return { policy: next }; }

  private async tenant(id: string) { const t = await this.prisma.tenant.findUnique({ where: { id }, select: { id: true, name: true, settings: true } }); if (!t) throw new NotFoundException("Organisation not found"); return t; }
  @Get(":id")
  async one(@Param("id") id: string) { const t = await this.tenant(id), own = (t.settings as { productivity?: unknown }).productivity; return { id, name: t.name, own: !!own, policy: productivityPolicy(own, await this.all()) }; }
  /** Without a policy the organisation follows the rules for everybody again. */
  @Put(":id")
  async change(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const t = await this.tenant(id), reset = (body as { policy?: unknown } | null)?.policy === null, next = reset ? null : this.read(body), before = (t.settings as { productivity?: unknown }).productivity ?? null;
    if (reset) await this.prisma.$executeRaw`UPDATE "Tenant" SET "settings" = "settings" - 'productivity' WHERE id = ${id}`; else await this.prisma.$executeRaw`UPDATE "Tenant" SET "settings" = jsonb_set("settings", '{productivity}', ${JSON.stringify(next)}::jsonb) WHERE id = ${id}`;
    this.svc.forget(id); await this.audit.log(u, "platform.performance_rules_changed", { tenantId: id, entityType: "tenant", entityId: id, before, after: next, details: { name: t.name } }); return this.one(id);
  }
}
