import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service";
import { backgroundJobs } from "../common/jobs";
import { closedTenantIds } from "../common/organisation";
import { PartnersService } from "./partners.service";
import { Alerts360 } from "../profile360/alerts.service";

/** Classes also change when nothing happens: a client that stays silent becomes dormant. Checked every hour, one organisation after the other. */
@Injectable()
export class PartnersJob implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("Partners"); private timer: NodeJS.Timeout | null = null; private running = false;
  constructor(private prisma: PrismaService, private partners: PartnersService, private alerts: Alerts360) {}
  onModuleInit() { if (backgroundJobs()) this.timer = setInterval(() => { this.run().catch((e) => this.log.warn(String(e))); }, 3600_000); }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }
  async run(now?: Date) {
    if (this.running) return; this.running = true;
    try {
      const [expired, clients, vendors] = [await closedTenantIds(this.prisma), await closedTenantIds(this.prisma, "client_intelligence"), await closedTenantIds(this.prisma, "vendor_performance")];
      for (const t of await this.prisma.tenant.findMany({ where: { id: { notIn: expired } }, select: { id: true } })) {
        const off = clients.includes(t.id) && vendors.includes(t.id);
        await (off ? Promise.resolve() : this.partners.snapshot(t.id, { force: true, now })).then(() => this.alerts.refresh(t.id, undefined, true, now)).catch((e) => this.log.warn(`${t.id}: ${e}`));
      }
    } finally { this.running = false; }
  }
}
