import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service";
import { backgroundJobs } from "../common/jobs";
import { closedTenantIds } from "../common/organisation";
import { DesignService } from "./design.service";
import { publishTemplate } from "./emails.controller";
import { MailAutomationService } from "./automations";

/** Every minute: planned publications, waiting automatic e-mails, and the record of seasonal looks that began or ended. */
@Injectable()
export class DesignJob implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("DesignStudio"); private timer: NodeJS.Timeout | null = null; private busy = false;
  constructor(private prisma: PrismaService, private design: DesignService, private automations: MailAutomationService) {}
  onModuleInit() { if (backgroundJobs()) this.timer = setInterval(() => this.tick().catch((e) => this.log.warn(String(e))), 60_000); }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  async tick(now = new Date()) {
    if (this.busy) return; this.busy = true;
    try { await this.publish(now); await this.seasons(now); await this.automations.due(); } finally { this.busy = false; }
  }
  async publish(now: Date) {
    for (const t of await this.prisma.mailTemplate.findMany({ where: { publishAt: { lte: now }, status: { in: ["SCHEDULED", "PUBLISHED"] }, tenantId: { notIn: await closedTenantIds(this.prisma, "design_studio") } }, take: 100 })) await publishTemplate(this.prisma, this.design, t, null, "Published by the schedule").catch((e) => this.log.warn(`${t.id}: ${String(e)}`));
  }
  /** The look itself is worked out for every request; this only writes down when it changed and tells the people who are signed in. */
  async seasons(now: Date) {
    const rows = await this.prisma.designSettings.findMany({ where: { data: { path: ["seasonal", "on"], equals: true } }, select: { tenantId: true } }); const ids = new Set(rows.map((r) => r.tenantId));
    for (const v of await this.prisma.designVersion.findMany({ where: { entity: "EVENT", action: "STARTED", at: { gte: new Date(+now - 60 * 86400_000) } }, distinct: ["tenantId"], select: { tenantId: true } })) ids.add(v.tenantId);
    for (const tenantId of ids) {
      const last = await this.prisma.designVersion.findFirst({ where: { tenantId, entity: "EVENT", action: { in: ["STARTED", "ENDED"] } }, orderBy: { at: "desc" } }); const running = last?.action === "STARTED" ? last : null; const cur = this.design.currentEvent(await this.design.load(tenantId), now); if ((running?.entityId ?? null) === (cur?.id ?? null)) continue;
      if (running) await this.design.version(null, "EVENT", running.entityId, running.version, running.name, "ENDED", running.data, "The default look is back", tenantId); if (cur) await this.design.version(null, "EVENT", cur.id, 0, cur.name, "STARTED", cur, null, tenantId); await this.design.changed(tenantId);
    }
  }
}
