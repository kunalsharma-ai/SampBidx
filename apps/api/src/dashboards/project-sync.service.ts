import { BadRequestException, ConflictException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { projectState } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { backgroundJobs } from "../common/jobs";
import { IntegrationError, IntegrationsService } from "../integrations/integrations.service";

const PROVIDER = "samptrek";
/** Changes are asked for from a little before the last sync, so clocks that differ lose nothing. A repeated project changes nothing. */
const OVERLAP_MS = 5 * 60_000;
/** A run that never ended (the server stopped) no longer blocks the next one after this time. */
const STALE_MS = 30 * 60_000;
const MAX_PAGES = 1000;
type Item = Record<string, unknown>;
type Outcome = "created" | "updated" | "unchanged";

const str = (v: unknown, n = 200) => (v === undefined || v === null || typeof v === "object" ? null : String(v).trim().slice(0, n) || null);
const date = (v: unknown) => { if (!v) return undefined; const d = new Date(String(v)); return isNaN(+d) ? undefined : d; };
const named = (v: unknown) => (v && typeof v === "object" ? str((v as { name?: unknown }).name) : str(v));

/**
 * Reads projects from SAMPTREK for the PM Dashboard. Only the fields the dashboard shows are stored, nothing else that SAMPTREK may send.
 * SAMPTREK stays the owner: SampBidX never changes a project there.
 */
@Injectable()
export class ProjectSyncService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("ProjectSync");
  private timer: NodeJS.Timeout | null = null;
  constructor(private prisma: PrismaService, private svc: IntegrationsService) {}
  onModuleInit() { if (backgroundJobs()) this.timer = setInterval(() => { this.scheduled().catch((e) => this.log.warn(String(e))); }, 60_000); }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  /** Stores one project. The same project always lands on the same row, older news never replaces newer. */
  async apply(tenantId: string, item: Item): Promise<{ outcome: Outcome; id: string; note?: string }> {
    const externalId = str(item.project_id ?? item.id); const name = str(item.project_name ?? item.name);
    if (!externalId) throw new Error("The project has no project_id");
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`project:${tenantId}:${externalId}`}))`;
      // Either field may carry the internal ID or the readable BID- number.
      const ids = [...new Set([str(item.sampbidx_bid_id), str(item.bid_id), str(item.bid_ref)].filter(Boolean) as string[])]; const wanted = ids[0] ?? null, ref = ids.find((x) => /^BID-/i.test(x)) ?? ids[1] ?? ids[0] ?? null;
      const bid = wanted || ref ? await tx.bid.findFirst({ where: { tenantId, OR: [...(wanted ? [{ id: wanted }] : []), ...(ref ? [{ ref: { equals: ref, mode: "insensitive" as const } }] : [])] }, select: { id: true, ref: true } }) : null;
      let row = await tx.projectTracking.findUnique({ where: { tenantId_externalKey: { tenantId, externalKey: externalId } } });
      const ofBid = bid && row?.bidId !== bid.id ? await tx.projectTracking.findUnique({ where: { tenantId_bidId: { tenantId, bidId: bid.id } } }) : null;
      let note: string | undefined, bidId = row?.bidId ?? null;
      // The won bid already waits for its project: this is it.
      if (!row && ofBid && (!ofBid.externalKey || ofBid.externalId === externalId)) { row = ofBid; bidId = ofBid.bidId; }
      else if (bid && !bidId) { if (ofBid) note = `${bid.ref} already belongs to project ${ofBid.externalRef ?? ofBid.externalId ?? ofBid.name}. ${externalId} was stored without a bid.`; else bidId = bid.id; }
      if (!row && !name) throw new Error(`Project ${externalId} has no name`);
      const changed = date(item.updated_at ?? item.last_updated);
      if (row?.externalUpdatedAt && changed && changed < row.externalUpdatedAt) return { outcome: "unchanged", id: row.id };
      const has = (...k: string[]) => k.some((x) => item[x] !== undefined); const p = Number(item.completion_percent ?? item.completion_percentage ?? item.progress);
      const progress = has("completion_percent", "completion_percentage", "progress") && item.completion_percent !== null && Number.isFinite(p) ? Math.max(0, Math.min(100, Math.round(p))) : undefined;
      const status = str(item.status ?? item.project_status, 60) ?? undefined; const day = (k: string) => (item[k] === null ? null : date(item[k]));
      const closedAt = has("closure_date", "closed_at") ? (item.closure_date ?? item.closed_at) === null ? null : date(item.closure_date ?? item.closed_at) : undefined;
      const url = str(item.project_url ?? item.url, 1000);
      const data = {
        bidId, name: name ?? undefined, externalId, externalKey: externalId, externalRef: str(item.project_code ?? item.project_number, 100) ?? undefined, externalUrl: url && /^https:\/\//i.test(url) ? url : undefined,
        clientName: named(item.client_name ?? item.client) ?? undefined, bidRef: bid?.ref ?? ref ?? undefined, projectManager: named(item.project_manager ?? item.project_manager_name) ?? undefined,
        externalCreatedAt: date(item.created_at), startDate: day("start_date"), expectedCompletion: day("expected_completion_date"), actualCompletion: day("actual_completion_date"), projectStatus: status, progress, closedAt, externalUpdatedAt: changed,
        state: projectState(status ?? row?.projectStatus, { closed: !!(closedAt === undefined ? row?.closedAt : closedAt), progress: progress ?? row?.progress }),
      } satisfies Prisma.ProjectTrackingUncheckedUpdateInput;
      const same = (a: unknown, b: unknown) => (a instanceof Date || b instanceof Date ? +(a as Date) === +(b as Date) : (a ?? null) === (b ?? null));
      const now = new Date();
      if (row) {
        const differs = Object.entries(data).some(([k, v]) => v !== undefined && !same(v, row![k as keyof typeof row]));
        await tx.projectTracking.update({ where: { id: row.id }, data: { ...(differs ? { ...data, lastUpdateAt: changed ?? now, pushStatus: "PUSHED" } : {}), lastSyncAt: now } });
        return { outcome: differs ? "updated" : "unchanged", id: row.id, note };
      }
      const made = await tx.projectTracking.create({ data: { ...data, tenantId, name: name!, pushStatus: "PUSHED", lastUpdateAt: changed ?? now, lastSyncAt: now } });
      return { outcome: "created", id: made.id, note };
    });
  }

  /** A signed message from SAMPTREK. */
  async event(tenantId: string, event: string, d: Item): Promise<string> {
    if (event === "project.created" || event === "project.updated") { const r = await this.apply(tenantId, d); if (r.note) await this.conflict(tenantId, r.id, r.note); return r.id; }
    const externalId = str(d.project_id); const at = date(d.updated_at);
    const t = externalId ? await this.prisma.projectTracking.findUnique({ where: { tenantId_externalKey: { tenantId, externalKey: externalId } } }) : null;
    // Messages can overtake each other. An old one must not undo a newer state.
    if (t?.externalUpdatedAt && at && at < t.externalUpdatedAt && event !== "project.payment_updated") return `${t.id} (older than what is stored, nothing changed)`;
    const r = await this.svc.samptrekEvent(tenantId, event, d);
    if (at && event !== "project.payment_updated") await this.prisma.projectTracking.update({ where: { id: r.id }, data: { externalUpdatedAt: at } });
    return r.id;
  }
  private conflict(tenantId: string, id: string, message: string) { return this.svc.writeLog({ tenantId, provider: PROVIDER }, { direction: "INBOUND", action: "project_mapping", status: "CONFLICT", entityType: "ProjectTracking", entityId: id, message }); }

  /** Starts a sync and answers at once. The first one reads every project, later ones only what changed. */
  async start(tenantId: string, kind: "MANUAL" | "SCHEDULED" | "RETRY", byId: string | null, everything = false) {
    const c = await this.svc.conn(tenantId, PROVIDER);
    if (!(await this.svc.allocated(tenantId, PROVIDER))) throw new BadRequestException("SAMPTREK is not part of this organisation's plan");
    this.svc.requireConnected(c);
    const run = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`sync:${PROVIDER}:${tenantId}`}))`;
      await tx.syncRun.updateMany({ where: { tenantId, provider: PROVIDER, status: "RUNNING", startedAt: { lt: new Date(Date.now() - STALE_MS) } }, data: { status: "FAILED", error: "The run was interrupted", finishedAt: new Date() } });
      if (await tx.syncRun.findFirst({ where: { tenantId, provider: PROVIDER, status: "RUNNING" }, select: { id: true } })) throw new ConflictException("A sync is already running");
      const last = everything ? null : await tx.syncRun.findFirst({ where: { tenantId, provider: PROVIDER, status: "SUCCESS" }, orderBy: { startedAt: "desc" } });
      return tx.syncRun.create({ data: { tenantId, provider: PROVIDER, kind: last ? kind : "INITIAL", since: last ? new Date(+last.startedAt - OVERLAP_MS) : null, startedById: byId } });
    });
    const done = this.work(run, c).catch((e) => { this.log.warn(`${tenantId}: ${e}`); });
    return { run, done };
  }

  private async work(run: { id: string; tenantId: string; since: Date | null; startedAt: Date }, c: Parameters<IntegrationsService["call"]>[0]) {
    const n = { fetched: 0, created: 0, updated: 0, unchanged: 0, failed: 0 }; let error: string | null = null, firstBad: string | null = null;
    try {
      let cursor: string | null = null, pages = 0;
      do {
        const query: Record<string, string> = { limit: "200", ...(cursor ? { cursor } : {}) };
        const page = (await this.svc.call(c, run.since ? "updatedSince" : "listProjects", { ...(run.since ? { params: { since: run.since.toISOString() } } : {}), query, action: "pull_projects", retryable: false })) as { data?: unknown; projects?: unknown; next_cursor?: unknown; has_more?: unknown } | unknown[] | null;
        const items = Array.isArray(page) ? page : Array.isArray(page?.data) ? page.data : Array.isArray(page?.projects) ? page.projects : null;
        if (!items) throw new IntegrationError("SAMPTREK answered without a list of projects (expected {\"data\": [...]})", false);
        for (const item of items as Item[]) {
          n.fetched++;
          try { const r = await this.apply(run.tenantId, item ?? {}); n[r.outcome]++; if (r.note) await this.conflict(run.tenantId, r.id, r.note); }
          catch (e) { n.failed++; firstBad ??= (e as Error).message.slice(0, 300); if (n.failed <= 50) await this.svc.writeLog(c, { direction: "INBOUND", action: "pull_projects", status: "FAILED", externalId: str(item?.project_id ?? item?.id) ?? undefined, message: (e as Error).message.slice(0, 500), retryable: false }); }
        }
        const next = !Array.isArray(page) && page?.next_cursor && page.has_more !== false ? String(page.next_cursor) : null;
        if (next && next === cursor) throw new IntegrationError("SAMPTREK repeated the same page. The sync was stopped.", false);
        cursor = next;
        if (cursor && ++pages >= MAX_PAGES) throw new IntegrationError(`Stopped after ${MAX_PAGES} pages`, false);
        await this.prisma.syncRun.update({ where: { id: run.id }, data: n });
      } while (cursor);
    } catch (e) { error = (e as Error).message.slice(0, 500); }
    // Only a complete run moves the starting point, so whatever failed is asked for again next time.
    const status = error ? "FAILED" : n.failed ? "PARTIAL" : "SUCCESS";
    await this.prisma.syncRun.update({ where: { id: run.id }, data: { ...n, status, error: error ?? firstBad, finishedAt: new Date() } });
    if (!error) await this.prisma.integrationConnection.update({ where: { id: c.id }, data: { lastSyncAt: run.startedAt, ...(status === "SUCCESS" ? { lastError: null } : {}) } });
  }

  /** Every minute: who is due? After a failure the next try comes after 5, 15 and then every 60 minutes, or later when the interval is longer. */
  async scheduled(now = new Date()) {
    for (const c of await this.prisma.integrationConnection.findMany({ where: { provider: PROVIDER, status: "CONNECTED", enabled: true } })) {
      const o = c.options as { autoSync?: boolean; syncEveryMinutes?: number }; if (!o.autoSync) continue;
      const every = Math.max(5, Math.min(1440, o.syncEveryMinutes ?? 15));
      const last = await this.prisma.syncRun.findMany({ where: { tenantId: c.tenantId, provider: PROVIDER }, orderBy: { startedAt: "desc" }, take: 4 });
      const ok = last.findIndex((r) => r.status !== "FAILED"); const fails = ok < 0 ? last.length : ok;
      const wait = fails ? Math.max(fails === 1 ? 5 : fails === 2 ? 15 : 60, fails > 3 ? every : 0) : every;
      if (last[0] && (last[0].status === "RUNNING" ? +now - +last[0].startedAt < STALE_MS : +now - +last[0].startedAt < wait * 60_000)) continue;
      if (!(await this.svc.allocated(c.tenantId, PROVIDER))) continue;
      await this.start(c.tenantId, fails ? "RETRY" : "SCHEDULED", null).then((r) => r.done).catch((e) => this.log.warn(`${c.tenantId}: ${e}`));
    }
  }
}
