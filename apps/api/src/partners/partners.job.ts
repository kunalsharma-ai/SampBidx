import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service";
import { backgroundJobs } from "../common/jobs";
import { closedTenantIds } from "../common/organisation";
import { PartnersService } from "./partners.service";

/** Classes also change when nothing happens: a client that stays silent becomes dormant. Checked every hour, one organisation after the other. */
@Injectable()
export class PartnersJob implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("Partners"); private timer: NodeJS.Timeout | null = null; private running = false;
  constructor(private prisma: PrismaService, private partners: PartnersService) {}
  onModuleInit() { if (backgroundJobs()) this.timer = setInterval(() => { this.run().catch((e) => this.log.warn(String(e))); }, 3600_000); }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }
  async run(now?: Date) {
    if (this.running) return; this.running = true;
    try { const [clients, vendors] = [await closedTenantIds(this.prisma, "client_intelligence"), await closedTenantIds(this.prisma, "vendor_performance")]; const closed = clients.filter((id) => vendors.includes(id)); for (const t of await this.prisma.tenant.findMany({ where: { id: { notIn: closed } }, select: { id: true } })) await this.partners.snapshot(t.id, { force: true, now }).catch((e) => this.log.warn(`${t.id}: ${e}`)); } finally { this.running = false; }
  }
}
