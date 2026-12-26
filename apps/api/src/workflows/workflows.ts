import { closedTenantIds } from "../common/organisation";
import { assignOwner, recordBidStatus } from "../ops/flow";
import { backgroundJobs } from "../common/jobs";
import { BadRequestException, Body, Controller, Delete, Get, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Param, Patch, Post, Put } from "@nestjs/common";
import {
  BID_STATUS_LABELS, canTransition, checkCondition, DEFAULT_SEQUENCE, localParts, validateWorkflow, WORKFLOW_ACTIONS, WORKFLOW_TRIGGERS, zonedTime,
  type BidStatus, type WorkflowStep,
} from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { MailAutomationService } from "../design/automations";
import { AuditService } from "../common/audit.service";
import { NotifyService } from "../notifications/notify.service";
import { DocumentsService } from "../documents/documents.service";
import { FollowUpsService } from "../followups/followups.service";
import { ReportsService } from "../reports/reports.service";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";

/** Stages a workflow may set. Stages that need approval, a sent quotation or an outcome value stay manual. */
export const WORKFLOW_STATUSES: BidStatus[] = ["under_analysis", "procurement_pending", "quotation_prepared", "awaiting_response", "negotiation", "on_hold"];
type Ctx = Record<string, unknown> & { tenantId: string; bidId?: string; rfqId?: string };
type LogEntry = { at: string; step: number; type: string; result: string };

@Injectable()
export class WorkflowService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("Workflows");
  private timer: NodeJS.Timeout | null = null;
  constructor(private prisma: PrismaService, private notify: NotifyService, private docs: DocumentsService, private followups: FollowUpsService, private reports: ReportsService, private audit: AuditService, private automations: MailAutomationService) {}
  onModuleInit() { if (!backgroundJobs()) return; this.timer = setInterval(() => this.tick().catch((e) => this.log.warn(String(e))), 60_000); }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  /** Called by the app when something happens. Never throws into the caller. */
  async emit(tenantId: string, event: string, ctx: Omit<Ctx, "tenantId">) {
    try {
      const flows = await this.prisma.workflow.findMany({ where: { tenantId, trigger: event, status: "ACTIVE" } });
      for (const w of flows) await this.start(w, { tenantId, ...ctx }, false);
    } catch (e) { this.log.warn(`emit ${event}: ${String(e)}`); }
    await this.automations.on(tenantId, event, ctx);
  }

  async context(tenantId: string, ctx: Ctx): Promise<Ctx> {
    if (ctx.bidId) {
      const b = await this.prisma.bid.findFirst({ where: { id: ctx.bidId, tenantId }, include: { client: { select: { name: true } }, _count: { select: { countries: true } } } });
      if (b) return { ...ctx, ref: b.ref, title: b.title, status: b.status, category: b.category, client: b.client.name, industry: b.industry, countryCount: b._count.countries, quotedValue: b.quotedValue?.toString() ?? null, ownerId: b.ownerId, workspaceId: b.workspaceId };
    }
    if (ctx.rfqId) {
      const r = await this.prisma.rfq.findFirst({ where: { id: ctx.rfqId, tenantId }, include: { client: { select: { name: true } } } });
      if (r) return { ...ctx, ref: r.ref, title: r.title, status: r.status, priority: r.priority, client: r.client?.name ?? null, source: r.source, ownerId: r.assigneeId ?? r.createdById, workspaceId: r.workspaceId };
    }
    return ctx;
  }

  async start(w: { id: string; tenantId: string; version: number; steps: unknown; createdById: string }, ctx: Ctx, test: boolean) {
    const full = await this.context(w.tenantId, ctx);
    const run = await this.prisma.workflowRun.create({ data: { tenantId: w.tenantId, workflowId: w.id, version: w.version, status: test ? "TEST" : "RUNNING", context: full as object, test } });
    await this.prisma.workflow.update({ where: { id: w.id }, data: { lastRunAt: new Date() } });
    return this.continue(run.id, w, 0, test);
  }

  /** Runs steps from index i. In test mode nothing is changed or sent: each step reports what it would do. */
  async continue(runId: string, w: { id: string; tenantId: string; steps: unknown; createdById: string }, i: number, test: boolean) {
    const steps = w.steps as WorkflowStep[];
    const run = await this.prisma.workflowRun.findUniqueOrThrow({ where: { id: runId } });
    const ctx = run.context as Ctx;
    const log = [...(run.log as LogEntry[])];
    const add = (step: number, type: string, result: string) => log.push({ at: new Date().toISOString(), step: step + 1, type, result });
    const actor = await this.docs.actingUser(w.createdById);
    if (!actor) { await this.prisma.workflowRun.update({ where: { id: runId }, data: { status: "FAILED", error: "The workflow owner is no longer active", log, finishedAt: new Date() } }); return runId; }
    const fill = (s: unknown) => String(s ?? "").replace(/\{(\w+)\}/g, (_, k) => String(ctx[k] ?? ""));
    try {
      for (; i < steps.length; i++) {
        const s = steps[i]; const c = s.config;
        switch (s.type) {
          case "condition": {
            const ok = checkCondition(ctx, c);
            add(i, s.type, ok ? `Condition met (${c.field} ${c.op} ${c.value})` : `Condition not met (${c.field} is "${ctx[String(c.field)] ?? ""}"): stopped`);
            if (!ok) { await this.prisma.workflowRun.update({ where: { id: runId }, data: { status: test ? "TEST" : "DONE", log, stepIndex: i, finishedAt: new Date() } }); return runId; }
            break;
          }
          case "delay": {
            const hours = Number(c.hours);
            if (test) { add(i, s.type, `Would wait ${hours} hour(s)`); break; }
            add(i, s.type, `Waiting ${hours} hour(s)`);
            await this.prisma.workflowRun.update({ where: { id: runId }, data: { status: "WAITING", resumeAt: new Date(Date.now() + hours * 3600_000), stepIndex: i + 1, log } });
            return runId;
          }
          case "notify": {
            let to: string[] = [];
            if (c.to === "owner" && ctx.ownerId) to = [String(ctx.ownerId)];
            else if (c.to === "managers") to = await this.notify.workspaceAudience(w.tenantId, (ctx.workspaceId as string) ?? null);
            else if (c.to === "super_admins") to = await this.notify.superAdmins(w.tenantId);
            else if (c.to === "user" && c.userId) to = (await this.prisma.user.findMany({ where: { id: String(c.userId), tenantId: w.tenantId, status: "ACTIVE" }, select: { id: true } })).map((x) => x.id);
            const msg = fill(c.message).slice(0, 300);
            if (!test) await this.notify.send(to, { category: "announcement", type: "workflow.message", params: { message: msg }, link: ctx.bidId ? `/bids/${ctx.bidId}` : ctx.rfqId ? `/rfqs/${ctx.rfqId}` : undefined, tenantId: w.tenantId });
            add(i, s.type, `${test ? "Would notify" : "Notified"} ${to.length} person(s): ${msg}`);
            break;
          }
          case "assign": {
            const target = await this.prisma.user.findFirst({ where: { id: String(c.userId), tenantId: w.tenantId, status: "ACTIVE" } });
            if (!target) { add(i, s.type, "Skipped: person not found"); break; }
            if (!can(actor, "bids", "full") && !can(actor, "rfq_assignment", "full")) { add(i, s.type, "Skipped: the owner lacks assignment rights"); break; }
            if (!test) {
              await this.prisma.$transaction(async (tx) => {
                const rfqId = ctx.bidId ? (await tx.bid.findUnique({ where: { id: ctx.bidId }, select: { rfqId: true } }))?.rfqId : ctx.rfqId;
                if (rfqId) await assignOwner(tx, rfqId, target, w.createdById, { reason: "Workflow automation" });
                if (ctx.bidId) await tx.bid.update({ where: { id: ctx.bidId }, data: { ownerId: target.id, workspaceId: target.workspaceId ?? undefined } });
              });
              await this.notify.send([target.id], { category: ctx.bidId ? "bid_status" : "rfq_assigned", type: ctx.bidId ? "bid.assigned" : "rfq.assigned", params: { ref: ctx.ref }, link: ctx.bidId ? `/bids/${ctx.bidId}` : `/rfqs/${ctx.rfqId}`, tenantId: w.tenantId });
            }
            add(i, s.type, `${test ? "Would assign" : "Assigned"} to ${target.name}`);
            break;
          }
          case "set_status": {
            const to = String(c.to) as BidStatus;
            if (!ctx.bidId) { add(i, s.type, "Skipped: no bid"); break; }
            const bid = await this.prisma.bid.findUniqueOrThrow({ where: { id: ctx.bidId } });
            if (!WORKFLOW_STATUSES.includes(to) || !canTransition(bid.status as BidStatus, to) || !can(actor, "bids", "edit")) { add(i, s.type, `Skipped: cannot move from ${bid.status} to ${to}`); break; }
            if (!test) {
              await this.prisma.$transaction(async (tx) => {
                await tx.bid.update({ where: { id: bid.id }, data: { status: to } });
                await recordBidStatus(tx, { bidId: bid.id, from: bid.status, to, byId: w.createdById, note: "Workflow automation" });
              });
              ctx.status = to;
            }
            add(i, s.type, `${test ? "Would move" : "Moved"} to ${BID_STATUS_LABELS[to]}`);
            break;
          }
          case "start_followup": {
            if (!ctx.bidId) { add(i, s.type, "Skipped: no bid"); break; }
            if (test) { add(i, s.type, `Would start a ${String(c.mode ?? "SEMI")} follow-up sequence`); break; }
            try { await this.followups.create(actor, { target: "CLIENT", bidId: ctx.bidId, mode: (c.mode as "AUTO") ?? "SEMI", steps: DEFAULT_SEQUENCE }); add(i, s.type, "Follow-up started"); }
            catch (e) { add(i, s.type, `Skipped: ${(e as Error).message}`); }
            break;
          }
          case "request_approval": {
            const to = await this.notify.workspaceAudience(w.tenantId, (ctx.workspaceId as string) ?? null);
            if (!test) await this.notify.send(to.filter((x) => x !== ctx.ownerId), { category: "approval", type: "workflow.message", params: { message: fill(c.message || "Approval needed for {ref}: {title}") }, link: ctx.bidId ? `/bids/${ctx.bidId}` : undefined, tenantId: w.tenantId });
            add(i, s.type, `${test ? "Would ask" : "Asked"} ${to.length} approver(s) to review`);
            break;
          }
          case "generate_report": {
            if (test) { add(i, s.type, `Would generate ${String(c.reportKey)} as ${String(c.format ?? "xlsx").toUpperCase()}`); break; }
            if (!can(actor, "reports")) { add(i, s.type, "Skipped: the owner has no report access"); break; }
            const ex = await this.reports.createExport(actor, String(c.reportKey), { period: (c.period as "this_month") ?? "this_month" }, String(c.format ?? "xlsx"));
            await this.reports.process(ex.id);
            add(i, s.type, `Report ${ex.name} generated for the workflow owner`);
            break;
          }
          case "add_remark": {
            if (!ctx.bidId) { add(i, s.type, "Skipped: no bid"); break; }
            if (!test) await this.prisma.bidRemark.create({ data: { tenantId: w.tenantId, bidId: ctx.bidId, kind: "INTERNAL", text: fill(c.text), byId: w.createdById, tags: ["Workflow"] } });
            add(i, s.type, `${test ? "Would add" : "Added"} remark`);
            break;
          }
        }
      }
      await this.prisma.workflowRun.update({ where: { id: runId }, data: { status: test ? "TEST" : "DONE", log, stepIndex: steps.length, finishedAt: new Date(), context: ctx as object } });
    } catch (e) {
      add(i, steps[i]?.type ?? "?", `Failed: ${(e as Error).message}`);
      await this.prisma.workflowRun.update({ where: { id: runId }, data: { status: "FAILED", error: (e as Error).message.slice(0, 500), log, stepIndex: i, finishedAt: new Date() } });
    }
    return runId;
  }

  async tick(now = new Date()) {
    const waiting = await this.prisma.workflowRun.findMany({ where: { tenantId: { notIn: await closedTenantIds(this.prisma) }, status: "WAITING", resumeAt: { lte: now } }, take: 50 });
    for (const r of waiting) {
      const w = await this.prisma.workflow.findUnique({ where: { id: r.workflowId } });
      if (!w || w.status !== "ACTIVE") { await this.prisma.workflowRun.update({ where: { id: r.id }, data: { status: "STOPPED", finishedAt: now } }); continue; }
      await this.prisma.workflowRun.update({ where: { id: r.id }, data: { status: "RUNNING", resumeAt: null } });
      await this.continue(r.id, w, r.stepIndex, false);
    }
    const daily = await this.prisma.workflow.findMany({ where: { tenantId: { notIn: await closedTenantIds(this.prisma) }, status: "ACTIVE", trigger: "schedule.daily" } });
    for (const w of daily) {
      const cfg = w.config as { time?: string; timezone?: string };
      const tz = cfg.timezone || "UTC";
      const [hh, mm] = String(cfg.time ?? "09:00").split(":").map(Number);
      const due = zonedTime(localParts(now, tz).date, hh, mm, tz);
      if (now >= due && (!w.lastRunAt || w.lastRunAt < due)) await this.start(w, { tenantId: w.tenantId }, false);
    }
  }
}

const stepSchema = z.object({ id: z.string().max(40), type: z.enum(Object.keys(WORKFLOW_ACTIONS) as [string, ...string[]]), config: z.record(z.string(), z.unknown()) });
const body = z.object({ name: z.string().trim().min(3).max(120), description: z.string().max(500).nullish(), trigger: z.enum(Object.keys(WORKFLOW_TRIGGERS) as [string, ...string[]]), config: z.record(z.string(), z.unknown()).default({}), steps: z.array(stepSchema).max(25) });

@Controller("workflows")
export class WorkflowsController {
  constructor(private prisma: PrismaService, private svc: WorkflowService, private audit: AuditService) {}
  private tid(u: AuthUser) { return u.tenantId as string; }

  @RequireFeature("workflows", "view")
  @Get()
  async list(@CurrentUser() u: AuthUser) {
    const rows = await this.prisma.workflow.findMany({ where: { tenantId: this.tid(u) }, orderBy: { updatedAt: "desc" } });
    const runs = await this.prisma.workflowRun.groupBy({ by: ["workflowId", "status"], where: { tenantId: this.tid(u) }, _count: true });
    const people = await this.prisma.user.findMany({ where: { tenantId: this.tid(u), status: "ACTIVE" }, select: { id: true, name: true } });
    return { rows: rows.map((w) => ({ ...w, runs: Object.fromEntries(runs.filter((r) => r.workflowId === w.id).map((r) => [r.status, r._count])) })), triggers: WORKFLOW_TRIGGERS, actions: WORKFLOW_ACTIONS, statuses: WORKFLOW_STATUSES.map((s) => ({ key: s, label: BID_STATUS_LABELS[s] })), people };
  }

  @RequireFeature("workflows", "edit")
  @Post()
  async create(@CurrentUser() u: AuthUser, @Body() b0: unknown) {
    const b = parse(body, b0);
    const w = await this.prisma.workflow.create({ data: { tenantId: this.tid(u), name: b.name, description: b.description, trigger: b.trigger, config: b.config as object, steps: b.steps as object[], createdById: u.id } });
    await this.audit.log(u, "workflow.create", { entityType: "workflow", entityId: w.id });
    return w;
  }

  @RequireFeature("workflows", "edit")
  @Put(":id")
  async update(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b0: unknown) {
    const b = parse(body, b0);
    const w = await this.prisma.workflow.findFirst({ where: { id, tenantId: this.tid(u) } });
    if (!w) throw new NotFoundException("Workflow not found");
    const versions = [...(w.versions as object[]), { version: w.version, trigger: w.trigger, config: w.config, steps: w.steps, at: w.updatedAt }];
    const n = await this.prisma.workflow.update({ where: { id }, data: { name: b.name, description: b.description, trigger: b.trigger, config: b.config as object, steps: b.steps as object[], version: w.version + 1, versions, status: w.status === "ACTIVE" ? "PAUSED" : w.status } });
    await this.audit.log(u, "workflow.update", { entityType: "workflow", entityId: id, details: { version: n.version } });
    return n;
  }

  @RequireFeature("workflows", "edit")
  @Patch(":id")
  async action(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b0: unknown) {
    const b = parse(z.object({ action: z.enum(["activate", "pause", "rollback"]), version: z.number().int().optional() }), b0);
    const w = await this.prisma.workflow.findFirst({ where: { id, tenantId: this.tid(u) } });
    if (!w) throw new NotFoundException("Workflow not found");
    if (b.action === "activate") {
      if (!can(u, "workflows", "full")) throw new BadRequestException("Activating workflows needs full workflow access");
      const errs = validateWorkflow(w.trigger, w.steps as unknown as WorkflowStep[], w.config as Record<string, unknown>);
      if (errs.length) throw new BadRequestException({ message: errs[0], errors: errs });
    }
    let data: Record<string, unknown> = { status: b.action === "activate" ? "ACTIVE" : "PAUSED" };
    if (b.action === "rollback") {
      const v = (w.versions as { version: number; trigger: string; config: object; steps: object[] }[]).find((x) => x.version === b.version);
      if (!v) throw new NotFoundException("Version not found");
      data = { trigger: v.trigger, config: v.config, steps: v.steps, version: w.version + 1, versions: [...(w.versions as object[]), { version: w.version, trigger: w.trigger, config: w.config, steps: w.steps, at: w.updatedAt }], status: "PAUSED" };
    }
    const n = await this.prisma.workflow.update({ where: { id }, data: data as object });
    await this.audit.log(u, `workflow.${b.action}`, { entityType: "workflow", entityId: id });
    return n;
  }

  /** Test mode: runs against a real record without changing or sending anything. */
  @RequireFeature("workflows", "edit")
  @Post(":id/test")
  async test(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b0: unknown) {
    const b = parse(z.object({ bidId: z.string().uuid().optional(), rfqId: z.string().uuid().optional() }), b0 ?? {});
    const w = await this.prisma.workflow.findFirst({ where: { id, tenantId: this.tid(u) } });
    if (!w) throw new NotFoundException("Workflow not found");
    const errs = validateWorkflow(w.trigger, w.steps as unknown as WorkflowStep[], w.config as Record<string, unknown>);
    const runId = await this.svc.start(w, { tenantId: this.tid(u), bidId: b.bidId, rfqId: b.rfqId }, true);
    return { problems: errs, run: await this.prisma.workflowRun.findUnique({ where: { id: runId } }) };
  }

  @RequireFeature("workflows", "view")
  @Get(":id/runs")
  async runs(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    return this.prisma.workflowRun.findMany({ where: { tenantId: this.tid(u), workflowId: id }, orderBy: { startedAt: "desc" }, take: 50 });
  }

  @RequireFeature("workflows", "edit")
  @Post("runs/:runId/retry")
  async retry(@CurrentUser() u: AuthUser, @Param("runId") runId: string) {
    const r = await this.prisma.workflowRun.findFirst({ where: { id: runId, tenantId: this.tid(u), status: "FAILED" } });
    if (!r) throw new NotFoundException("Failed run not found");
    const w = await this.prisma.workflow.findUniqueOrThrow({ where: { id: r.workflowId } });
    await this.prisma.workflowRun.update({ where: { id: runId }, data: { status: "RUNNING", error: null } });
    await this.svc.continue(runId, w, r.stepIndex, false);
    return this.prisma.workflowRun.findUnique({ where: { id: runId } });
  }

  @RequireFeature("workflows", "full")
  @Delete(":id")
  async remove(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const w = await this.prisma.workflow.findFirst({ where: { id, tenantId: this.tid(u) } });
    if (!w) throw new NotFoundException("Workflow not found");
    await this.prisma.workflow.update({ where: { id }, data: { status: "ARCHIVED" } });
    await this.audit.log(u, "workflow.archive", { entityType: "workflow", entityId: id });
    return { ok: true };
  }
}
