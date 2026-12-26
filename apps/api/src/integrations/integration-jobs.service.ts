import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { SENT_BACK_STATUS } from "@sampbidx/core";
import type { IncomingRfq, IntegrationConnection } from "@prisma/client";
import { PrismaService } from "../common/prisma.service";
import { backgroundJobs } from "../common/jobs";
import { closedTenantIds } from "../common/organisation";
import { IntegrationError, IntegrationsService } from "./integrations.service";
import { nextTry, RfqIntakeService } from "./rfq-intake.service";

const CHECK_EVERY = 15 * 60_000;

/** Repeats what failed, tells SampForce about bids and checks that connections still work. Runs on one server only. */
@Injectable()
export class IntegrationJobs implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("IntegrationJobs");
  private timer: NodeJS.Timeout | null = null;
  private busy = false;
  constructor(private prisma: PrismaService, private svc: IntegrationsService, private rfqs: RfqIntakeService) {}
  onModuleInit() { if (backgroundJobs()) this.timer = setInterval(() => { this.tick().catch((e) => this.log.warn(String(e))); }, 60_000); }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  async tick(now = new Date()) {
    if (this.busy) return;
    this.busy = true;
    try {
      const closed = await closedTenantIds(this.prisma);
      for (const step of [this.requests, this.documents, this.handovers, this.statuses, this.health]) await step.call(this, now, closed).catch((e: unknown) => this.log.warn(String(e)));
    } finally { this.busy = false; }
  }

  /** Requests that could not become a bid for a passing reason */
  private async requests(now: Date, closed: string[]) {
    const [noForce, noKeys] = [await closedTenantIds(this.prisma, "sampforce"), await closedTenantIds(this.prisma, "api_access")];
    for (const r of await this.prisma.incomingRfq.findMany({ where: { NOT: [{ source: "SAMPFORCE", tenantId: { in: noForce } }, { source: { startsWith: "API:" }, tenantId: { in: noKeys } }], state: "FAILED", nextAttemptAt: { lte: now }, tenantId: { notIn: closed } }, orderBy: { receivedAt: "asc" }, take: 50 })) {
      await this.rfqs.transfer(r, this.svc.rulesOf(r.source === "SAMPFORCE" ? await this.svc.conn(r.tenantId, "sampforce") : null));
    }
  }
  private async documents(now: Date, closed: string[]) {
    for (const r of await this.prisma.incomingRfq.findMany({ where: { state: "TRANSFERRED", filesNextAt: { lte: now }, tenantId: { notIn: closed } }, select: { id: true }, take: 20 })) await this.rfqs.fetchFiles(r.id);
  }
  /** Released bids that did not reach SampTrek, also those won while there was no connection */
  private async handovers(now: Date, closed: string[]) {
    const rows = await this.prisma.projectTracking.findMany({ where: { tenantId: { notIn: closed }, bidId: { not: null }, externalId: null, releasedAt: { not: null }, OR: [{ pushStatus: "PENDING_PUSH" }, { pushStatus: "PUSH_FAILED", pushNextAt: { lte: now } }, { pushStatus: "PUSHING", pushingSince: { lt: new Date(+now - 5 * 60_000) } }] }, orderBy: { createdAt: "asc" }, take: 50 });
    const ready = new Map<string, boolean>(), shelved = new Set((await this.prisma.bid.findMany({ where: { id: { in: rows.map((t) => t.bidId as string) }, archivedAt: { not: null } }, select: { id: true } })).map((b) => b.id));
    for (const t of rows) {
      if (shelved.has(t.bidId as string)) continue;
      if (!ready.has(t.tenantId)) { const c = await this.svc.conn(t.tenantId, "samptrek"); ready.set(t.tenantId, !!c && c.enabled && c.status === "CONNECTED" && (await this.svc.allocated(t.tenantId, "samptrek"))); }
      if (ready.get(t.tenantId)) await this.svc.samptrekPush(t.tenantId, t.bidId as string).catch(() => undefined);
    }
  }

  /** Bid status for requests that came from SampForce. Only the status word goes out, never a price, and only when it changed. */
  private async statuses(now: Date, closed: string[]) {
    for (const c of await this.prisma.integrationConnection.findMany({ where: { provider: "sampforce", status: "CONNECTED", enabled: true, tenantId: { notIn: closed } } })) {
      if ((c.options as { sendBidStatus?: boolean }).sendBidStatus === false || !(await this.svc.allocated(c.tenantId, "sampforce"))) continue;
      const rows = await this.prisma.incomingRfq.findMany({ where: { tenantId: c.tenantId, source: "SAMPFORCE", state: "TRANSFERRED", rfqId: { not: null }, OR: [{ sendNextAt: null }, { sendNextAt: { lte: now } }] }, orderBy: { sentAt: { sort: "asc", nulls: "first" } }, take: 5000 });
      const stage = new Map((await this.prisma.rfq.findMany({ where: { id: { in: rows.map((r) => r.rfqId as string) } }, select: { id: true, stage: true } })).map((r) => [r.id, r.stage]));
      let n = 0;
      for (const r of rows) {
        const status = SENT_BACK_STATUS[stage.get(r.rfqId as string) ?? ""];
        if (!status || status === r.sentStatus) continue;
        if (++n > 60) break; // well inside SampForce's 120 calls a minute
        if (!(await this.sendStatus(c, r, status))) break;
      }
    }
  }
  /** False when the connection itself has a problem, so the rest can wait. */
  async sendStatus(c: IntegrationConnection, r: IncomingRfq, status: string): Promise<boolean> {
    const ok = () => this.prisma.incomingRfq.update({ where: { id: r.id }, data: { sentStatus: status, sentAt: new Date(), sendError: null, sendAttempts: 0, sendNextAt: null } });
    const bid = await this.prisma.bid.findFirst({ where: { rfqId: r.rfqId as string, tenantId: c.tenantId }, orderBy: { createdAt: "desc" }, select: { id: true } });
    const rfq = await this.prisma.rfq.findUniqueOrThrow({ where: { id: r.rfqId as string }, select: { ref: true } });
    try {
      try {
        await this.svc.call(c, "pushRfqStatus", { params: { id: r.externalId }, body: { status, bid_ref: rfq.ref, sampbidx_bid_id: bid?.id ?? null, changed_at: new Date().toISOString() }, idempotencyKey: `sbx-status-${r.id}-${r.sendAttempts}-${status}`, action: "push_status", entity: { type: "Rfq", id: r.rfqId as string }, expect: [404, 405], retryable: false });
      } catch (e) {
        if (!(e instanceof IntegrationError) || ![404, 405].includes(e.httpStatus ?? 0)) throw e;
        // SampForce does not offer the status address yet: the bid message it does accept carries the status as well
        if (!bid) { await this.prisma.incomingRfq.update({ where: { id: r.id }, data: { sendError: "SampForce has no address for the status of a request yet. It is told as soon as there is a quotation.", sendNextAt: new Date(Date.now() + 60 * 60_000) } }); return true; }
        await this.svc.sampforcePush(c.tenantId, "bid", bid.id, { selling: false, statusOnly: true });
      }
      await ok();
      return true;
    } catch (e) {
      const n = r.sendAttempts + 1;
      await this.prisma.incomingRfq.update({ where: { id: r.id }, data: { sendError: (e as Error).message.slice(0, 500), sendAttempts: n, sendNextAt: nextTry(n) ?? new Date(Date.now() + 86400_000) } });
      return !(e instanceof IntegrationError) || (!!e.httpStatus && e.httpStatus !== 401 && e.httpStatus < 500);
    }
  }

  /** Every 15 minutes. A connection that stopped working is no longer shown as connected, and one that works again is. */
  private async health(now: Date, closed: string[]) {
    for (const c of await this.prisma.integrationConnection.findMany({ where: { enabled: true, credentialsEnc: { not: null }, baseUrl: { not: null }, status: { in: ["CONNECTED", "ERROR"] }, lastTestedAt: { lt: new Date(+now - CHECK_EVERY) }, tenantId: { notIn: closed } }, take: 200 })) {
      const after = await this.svc.test(c, true);
      if (c.status === "CONNECTED" && after.status === "ERROR") await this.svc.reportDown(c, after.lastError ?? "The connection does not answer");
      if (c.status === "ERROR" && after.status === "CONNECTED") await this.svc.writeLog(c, { direction: "OUTBOUND", action: "health_check", status: "SUCCESS", message: "The connection works again" });
    }
  }
}
