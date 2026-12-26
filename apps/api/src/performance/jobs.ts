import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { backgroundJobs } from "../common/jobs";
import { PrismaService } from "../common/prisma.service";
import type { AuthUser } from "../common/context";
import { closedTenantIds } from "../common/organisation";
import { syncPayments } from "./credit";
import { HubFacts } from "./hub.facts";
import { MoneyService } from "./money.service";
import { SendersService } from "./senders.service";

/** Payments from SAMPTREK, targets that were reached or end soon, and rewards of finished periods. Every two hours. */
@Injectable()
export class PerformanceJobs implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("Performance"); private timers: NodeJS.Timeout[] = []; private busy = false;
  constructor(private prisma: PrismaService, private facts: HubFacts, private money: MoneyService, private senders: SendersService) {}
  onModuleInit() { if (!backgroundJobs()) return; const go = () => { this.tick().catch((e) => this.log.warn(String(e))); }; this.timers = [setInterval(go, 2 * 3600_000), setTimeout(go, 90_000)]; }
  onModuleDestroy() { this.timers.forEach((t) => clearInterval(t)); }
  async tick() {
    if (this.busy) return; this.busy = true;
    try {
      const closed = await closedTenantIds(this.prisma, "rp");
      for (const t of await this.prisma.tenant.findMany({ where: { id: { notIn: closed }, archivedAt: null }, select: { id: true } })) { try { await this.senders.backfill(t.id); } catch (e) { this.log.warn(`${t.id}: ${(e as Error).message}`); } if (!(await this.prisma.relationshipOwner.findFirst({ where: { tenantId: t.id }, select: { id: true } }))) continue; try { await this.run(t.id); } catch (e) { this.log.warn(`${t.id}: ${(e as Error).message}`); } }
    } finally { this.busy = false; }
  }
  async run(tenantId: string) {
    await this.prisma.$transaction((tx) => syncPayments(tx, tenantId), { timeout: 60_000 });
    const [target, program] = await Promise.all([this.prisma.performanceTarget.findFirst({ where: { tenantId, archivedAt: null, result: null }, select: { id: true } }), this.prisma.incentiveProgram.findFirst({ where: { tenantId, active: true }, select: { id: true } })]); if (!target && !program) return;
    const h = await this.facts.load(system(tenantId), { period: "all" }); if (target) await this.money.watchTargets(h); if (program) await this.money.award(tenantId, null, h);
  }
}
/** Reads for the background work only. It never answers a request. */
const system = (tenantId: string): AuthUser => ({ id: "-", email: "", name: "SampBidX", tenantId, isPlatform: false, platformRole: null, level: "super", workspaceId: null, manageScope: "ORG", managedTeamIds: [], mayManageAdmins: false, mayManageSuperAdmins: false, isPrimary: true, access: Object.fromEntries(["rfqs", "bids", "view_selling", "rp", "rp_people", "rp_company", "rp_portfolio", "rp_money"].map((k) => [k, { key: k, level: "view" as const, state: "active" as const }])), sessionId: "", stage: "FULL" });
