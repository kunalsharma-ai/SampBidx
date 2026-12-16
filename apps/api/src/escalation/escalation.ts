import { backgroundJobs } from "../common/jobs";
import { Body, Controller, Delete, Get, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Param, Post, Put } from "@nestjs/common";
import { ESCALATION_AUDIENCES, ESCALATION_TRIGGERS, type EscalationAudience, type EscalationTrigger } from "@sampbidx/core";
import type { EscalationRule } from "@prisma/client";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, RequireFeature, SuperOnly } from "../common/decorators";
import type { AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { NotifyService } from "../notifications/notify.service";

interface Hit { entityId: string; ref: string; title: string; ownerId: string | null; workspaceId: string | null; link: string }
const OPEN_BID = ["draft", "under_analysis", "procurement_pending", "quotation_prepared", "approval_pending", "approved", "revised", "negotiation"];

@Injectable()
export class EscalationService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("Escalation");
  private timer: NodeJS.Timeout | null = null;
  constructor(private prisma: PrismaService, private notify: NotifyService) {}
  onModuleInit() {
    if (!backgroundJobs()) return;
    this.timer = setInterval(() => this.tick().catch((e) => this.log.warn(String(e))), 15 * 60_000);
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  /** Records that currently match a rule. */
  async matches(rule: EscalationRule, now = new Date()): Promise<Hit[]> {
    const before = new Date(now.getTime() - rule.afterHours * 3600_000);
    const t = rule.tenantId;
    switch (rule.trigger as EscalationTrigger) {
      case "APPROVAL_WAITING": {
        const rows = await this.prisma.approval.findMany({ where: { tenantId: t, status: "PENDING", createdAt: { lte: before } }, include: { bid: { select: { id: true, ref: true, title: true, ownerId: true, workspaceId: true } } } });
        return rows.map((a) => ({ entityId: a.id, ref: a.bid.ref, title: a.bid.title, ownerId: a.bid.ownerId, workspaceId: a.bid.workspaceId, link: `/bids/${a.bid.id}` }));
      }
      case "RFQ_UNASSIGNED": {
        const rows = await this.prisma.rfq.findMany({ where: { tenantId: t, assigneeId: null, status: { in: ["NEW", "IN_REVIEW"] }, createdAt: { lte: before } } });
        return rows.map((r) => ({ entityId: r.id, ref: r.ref, title: r.title, ownerId: r.ownerId, workspaceId: r.workspaceId, link: `/rfqs/${r.id}` }));
      }
      case "DEADLINE_NOT_SUBMITTED": {
        const rows = await this.prisma.bid.findMany({ where: { tenantId: t, archivedAt: null, status: { in: OPEN_BID }, dueAt: { gte: now, lte: new Date(now.getTime() + rule.afterHours * 3600_000) } } });
        return rows.map((b) => ({ entityId: b.id, ref: b.ref, title: b.title, ownerId: b.ownerId, workspaceId: b.workspaceId, link: `/bids/${b.id}` }));
      }
      case "CLIENT_NO_REPLY": {
        const sent = await this.prisma.bidStatusHistory.findMany({ where: { to: "quotation_sent", at: { lte: before }, bid: { tenantId: t, status: "quotation_sent", archivedAt: null } }, include: { bid: true }, orderBy: { at: "desc" } });
        const seen = new Set<string>(); const out: Hit[] = [];
        for (const h of sent) { if (seen.has(h.bidId)) continue; seen.add(h.bidId); out.push({ entityId: `${h.bidId}:${h.bid.revision}`, ref: h.bid.ref, title: h.bid.title, ownerId: h.bid.ownerId, workspaceId: h.bid.workspaceId, link: `/bids/${h.bidId}` }); }
        return out;
      }
      case "VENDOR_NO_RESPONSE": {
        const rows = await this.prisma.vendorInvite.findMany({ where: { tenantId: t, status: "INVITED", respondedAt: null, sentAt: { lte: before } }, include: { vendorRfq: { select: { ref: true, title: true, bidId: true } } } });
        const bids = new Map((await this.prisma.bid.findMany({ where: { tenantId: t, id: { in: rows.map((r) => r.vendorRfq.bidId) } }, select: { id: true, ownerId: true, workspaceId: true } })).map((b) => [b.id, b]));
        return rows.map((v) => ({ entityId: v.id, ref: v.vendorRfq.ref, title: v.vendorRfq.title, ownerId: bids.get(v.vendorRfq.bidId)?.ownerId ?? null, workspaceId: bids.get(v.vendorRfq.bidId)?.workspaceId ?? null, link: `/procurement` }));
      }
    }
    return [];
  }

  private async audience(rule: EscalationRule, h: Hit) {
    switch (rule.notify as EscalationAudience) {
      case "OWNER": return h.ownerId ? [h.ownerId] : await this.notify.superAdmins(rule.tenantId);
      case "MANAGERS": {
        const ws = h.workspaceId ? await this.prisma.workspace.findFirst({ where: { id: h.workspaceId, tenantId: rule.tenantId } }) : null;
        const mgrWs = ws ? (ws.parentId ?? ws.id) : null;
        const users = mgrWs ? await this.prisma.user.findMany({ where: { tenantId: rule.tenantId, workspaceId: mgrWs, status: "ACTIVE" }, select: { id: true } }) : [];
        return users.length ? users.map((u) => u.id) : await this.notify.superAdmins(rule.tenantId);
      }
      case "SUPER_ADMINS": return this.notify.superAdmins(rule.tenantId);
      case "USERS": return (await this.prisma.user.findMany({ where: { tenantId: rule.tenantId, id: { in: rule.userIds }, status: "ACTIVE" }, select: { id: true } })).map((u) => u.id);
    }
    return [];
  }

  /** Fires each enabled rule once per matching record. */
  async tick(tenantId?: string, now = new Date()) {
    const rules = await this.prisma.escalationRule.findMany({ where: { enabled: true, ...(tenantId ? { tenantId } : {}) } });
    let fired = 0;
    for (const r of rules) {
      for (const h of await this.matches(r, now)) {
        const exists = await this.prisma.escalationEvent.findUnique({ where: { ruleId_entityId: { ruleId: r.id, entityId: h.entityId } } });
        if (exists) continue;
        const to = await this.audience(r, h);
        await this.prisma.escalationEvent.create({ data: { ruleId: r.id, tenantId: r.tenantId, entityId: h.entityId, notified: to.length } });
        await this.notify.send(to, { category: r.trigger === "APPROVAL_WAITING" ? "approval" : r.trigger === "RFQ_UNASSIGNED" ? "rfq_assigned" : r.trigger === "DEADLINE_NOT_SUBMITTED" ? "deadline" : "bid_status", type: "escalation.rule", params: { rule: r.name, ref: h.ref, title: h.title, hours: r.afterHours }, link: h.link, tenantId: r.tenantId, priority: r.priority === "urgent" ? "urgent" : "high" });
        fired++;
      }
    }
    return fired;
  }
}

const RULE = z.object({
  name: z.string().trim().min(2).max(80),
  trigger: z.enum(Object.keys(ESCALATION_TRIGGERS) as [EscalationTrigger, ...EscalationTrigger[]]),
  afterHours: z.number().int().min(1).max(24 * 60),
  notify: z.enum(Object.keys(ESCALATION_AUDIENCES) as [EscalationAudience, ...EscalationAudience[]]),
  userIds: z.array(z.string().uuid()).max(50).default([]),
  priority: z.enum(["high", "urgent"]).default("high"),
  enabled: z.boolean().default(true),
});

@SuperOnly()
@RequireFeature("notifications", "full")
@Controller("escalations")
export class EscalationController {
  constructor(private prisma: PrismaService, private svc: EscalationService, private audit: AuditService) {}
  private tid(u: AuthUser) { return u.tenantId as string; }

  @Get()
  async list(@CurrentUser() u: AuthUser) {
    const rules = await this.prisma.escalationRule.findMany({ where: { tenantId: this.tid(u) }, orderBy: { createdAt: "asc" }, include: { _count: { select: { events: true } } } });
    const recent = await this.prisma.escalationEvent.findMany({ where: { tenantId: this.tid(u) }, orderBy: { createdAt: "desc" }, take: 30, include: { rule: { select: { name: true } } } });
    return { rules: rules.map(({ _count, ...r }) => ({ ...r, fired: _count.events })), recent: recent.map((e) => ({ id: e.id, rule: e.rule.name, entityId: e.entityId, notified: e.notified, at: e.createdAt })), triggers: ESCALATION_TRIGGERS, audiences: ESCALATION_AUDIENCES };
  }

  @Post()
  async create(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(RULE, body);
    const r = await this.prisma.escalationRule.create({ data: { ...b, tenantId: this.tid(u), createdById: u.id } });
    await this.audit.log(u, "escalation.rule_created", { entityType: "EscalationRule", entityId: r.id, details: b });
    return r;
  }

  @Put(":id")
  async update(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(RULE, body);
    const r = await this.prisma.escalationRule.findFirst({ where: { id, tenantId: this.tid(u) } });
    if (!r) throw new NotFoundException("Rule not found");
    await this.prisma.escalationRule.update({ where: { id }, data: b });
    await this.audit.log(u, "escalation.rule_updated", { entityType: "EscalationRule", entityId: id, details: b });
    return { ok: true };
  }

  @Delete(":id")
  async remove(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const r = await this.prisma.escalationRule.findFirst({ where: { id, tenantId: this.tid(u) } });
    if (!r) throw new NotFoundException("Rule not found");
    await this.prisma.escalationRule.delete({ where: { id } });
    await this.audit.log(u, "escalation.rule_deleted", { entityType: "EscalationRule", entityId: id, details: { name: r.name } });
    return { ok: true };
  }

  /** Checks the rules now instead of waiting for the 15-minute cycle. */
  @Post("run")
  async run(@CurrentUser() u: AuthUser) { return { fired: await this.svc.tick(this.tid(u)) }; }
}
