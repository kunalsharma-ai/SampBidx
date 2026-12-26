import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service";
import { backgroundJobs } from "../common/jobs";
import { closedTenantIds } from "../common/organisation";
import { VendorDeskController } from "./vendor-desk.controller";

/** Once a day, only where an organisation switched automatic ranking on. Locked priorities never change. */
@Injectable()
export class RankingJob implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("Ranking");
  private timer: NodeJS.Timeout | null = null;
  constructor(private prisma: PrismaService, private desk: VendorDeskController) {}
  onModuleInit() { if (backgroundJobs()) this.timer = setInterval(() => { this.run().catch((e) => this.log.warn(String(e))); }, 24 * 3600_000); }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }
  async run() {
    const closed = await closedTenantIds(this.prisma, "vendors");
    for (const t of await this.prisma.tenant.findMany({ where: { id: { notIn: closed }, settings: { path: ["vendorRanking", "enabled"], equals: true } }, select: { id: true } })) await this.desk.rank(t.id, null).catch((e) => this.log.warn(`${t.id}: ${e}`));
  }
}
