import { Body, Controller, Get, NotFoundException, Param, Put } from "@nestjs/common";
import { addCounts, localDay, type WorkCounts } from "@sampbidx/core";
import { AuditService } from "../common/audit.service";
import { CatalogService } from "../common/catalog.service";
import type { AuthUser } from "../common/context";
import { CurrentUser, Platform } from "../common/decorators";
import { PrismaService } from "../common/prisma.service";
import { parse, z } from "../common/zod";
import { consoleAllows, forgetRules, platformOff } from "./record";
import { daysOf, WorkService } from "./work.service";

type Totals = Pick<WorkCounts, "bid_submitted" | "cost_completed" | "followups" | "rfq_processed" | "activities" | "bid_pending">;
interface Org { id: string; name: string; people: number; here: number; worked: number; today: Totals; week: Totals; included: boolean; activeTimeOff: boolean }
const KEYS = ["bid_submitted", "cost_completed", "followups", "rfq_processed", "activities", "bid_pending"] as const;
const pick = (c: WorkCounts) => Object.fromEntries(KEYS.map((k) => [k, c[k]])) as Totals;

/** The Console sees how much every organisation works with the application, as numbers only: no people, no bids, no prices. */
@Platform()
@Controller("console/work-status")
export class ConsoleWorkController {
  private kept: { at: number; v: Promise<Org[]> } | null = null;
  constructor(private prisma: PrismaService, private svc: WorkService, private audit: AuditService, private catalog: CatalogService) {}

  @Get()
  async overview() {
    // Many organisations are counted one after the other, so the answer is kept for a minute.
    if (!this.kept || Date.now() - this.kept.at > (process.env.NODE_ENV === "test" ? 0 : 60_000)) { const v = this.count(); this.kept = { at: Date.now(), v }; v.catch(() => { this.kept = null; }); }
    const sys = await this.prisma.systemState.findUnique({ where: { id: 1 }, select: { settings: true } }); return { at: new Date(this.kept.at), activeTime: consoleAllows(sys?.settings), organisations: await this.kept.v };
  }
  private async count(): Promise<Org[]> {
    const tenants = await this.prisma.tenant.findMany({ where: { status: { not: "ARCHIVED" } }, include: { plan: true }, orderBy: { name: "asc" } }); const out: Org[] = [];
    const one = async (t: (typeof tenants)[number]): Promise<Org> => {
      const r = await this.svc.rules(t.id), first = daysOf(localDay(new Date(+r.now - 6 * 86400_000), r.tz), r.today)[0];
      const users = await this.prisma.user.findMany({ where: { tenantId: t.id, status: "ACTIVE", activatedAt: { not: null }, deletedAt: null }, select: { id: true, presence: { select: { shown: true } } } });
      const [day, week] = await Promise.all([this.svc.counts(t.id, r, this.svc.dayRange(r.today, r.today, r.tz)), this.svc.counts(t.id, r, this.svc.dayRange(first, r.today, r.tz))]);
      return { id: t.id, name: t.name, people: users.length, here: users.filter((x) => x.presence && x.presence.shown !== "OFFLINE").length, worked: users.filter((x) => week(x.id).activities > 0).length, today: pick(addCounts(users.map((x) => day(x.id)))), week: pick(addCounts(users.map((x) => week(x.id)))), included: this.catalog.allocation(t).includes("work_status"), activeTimeOff: platformOff(t.settings) };
    };
    for (let i = 0; i < tenants.length; i += 4) out.push(...(await Promise.all(tenants.slice(i, i + 4).map(one)))); return out;
  }

  /** Whether the time people use the application may be kept at all. Finished work is always counted. */
  @Put("settings")
  async settings(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ activeTime: z.boolean() }), body);
    await this.prisma.$executeRaw`UPDATE "SystemState" SET "settings" = jsonb_set("settings", '{work}', ${JSON.stringify(b)}::jsonb) WHERE id = 1`; forgetRules(); await this.audit.log(u, "platform.work_tracking_changed", { after: b }); return b;
  }
  @Put(":id")
  async organisation(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ activeTimeOff: z.boolean() }), body); const t = await this.prisma.tenant.findUnique({ where: { id }, select: { id: true, name: true } }); if (!t) throw new NotFoundException("Organisation not found");
    await this.prisma.$executeRaw`UPDATE "Tenant" SET "settings" = jsonb_set("settings", '{workPlatform}', ${JSON.stringify(b)}::jsonb) WHERE id = ${id}`; forgetRules(id); this.kept = null; await this.audit.log(u, "platform.work_tracking_changed", { tenantId: id, entityType: "tenant", entityId: id, after: b, details: { name: t.name } }); return b;
  }
}
