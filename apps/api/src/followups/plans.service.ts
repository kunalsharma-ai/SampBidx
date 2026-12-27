import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { Prisma, type EmailLog, type FollowUpSequence, type FollowUpTask } from "@prisma/client";
import {
  addInterval, completePolicy, DEFAULT_RULES, FOLLOWUP_EXCLUDED_REASON, followUpDue, grantedActions, letterDate, localParts, MAIL_PURPOSES, planFor, stageAt,
  type AccessAction, type FollowUpPolicyData, type FollowUpStep, type MailPurpose, type PolicyStage, type WorkingRules,
} from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import type { AuthUser } from "../common/context";
import { closedTenantIds, teamAdmins } from "../common/organisation";
import { NotifyService } from "../notifications/notify.service";
import { CLIENT_KINDS, SmtpService } from "../smtp/smtp.service";

type Tx = Prisma.TransactionClient;
export const OPEN_PLAN = ["ACTIVE", "AWAITING_APPROVAL", "PAUSED"];
export const OPEN_TASK = ["PENDING", "RESCHEDULED", "PAUSED"];
/** One step of a plan the policy made. `template` is a built-in key or the id of a company template. */
export type PlanStep = FollowUpStep & { template?: string | null; time?: string | null };
/** Choices of the composer that travel with the message until it is sent. */
export interface FollowUpChoice { on?: boolean | null; at?: string | null; template?: string | null; assigneeId?: string | null; chain?: "continue" | "new" | null }
export interface PolicyNow { version: number; data: FollowUpPolicyData; rules: WorkingRules }

/** Has this person a single action of a feature? Levels alone do not say so. */
export const may = (u: Pick<AuthUser, "access">, feature: string, a: AccessAction) => grantedActions(feature, u.access[feature]).includes(a);

/**
 * The bridge between sent mail and follow-ups. A mail a server really accepted starts, moves on or restarts the plan of
 * its bid; every plan has exactly one open follow-up (FollowUpTask), which dashboard, calendar and reminders use.
 */
@Injectable()
export class PlansService implements OnModuleInit {
  private log = new Logger("FollowUpPlans");
  constructor(private prisma: PrismaService, private notify: NotifyService, private smtp: SmtpService) {}
  onModuleInit() { this.smtp.onSent((l) => this.mailSent(l)); }

  async working(tenantId: string, tx: Tx = this.prisma): Promise<WorkingRules> {
    const t = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } });
    return { ...DEFAULT_RULES, ...((t.settings as { scheduling?: Partial<WorkingRules> }).scheduling ?? {}) };
  }
  /** The version in effect at a moment. Without one the built-in policy applies as version 0. */
  async policy(tenantId: string, at = new Date(), tx: Tx = this.prisma): Promise<PolicyNow> {
    const [row, rules] = await Promise.all([tx.followUpPolicy.findFirst({ where: { tenantId, cancelledAt: null, effectiveFrom: { lte: at } }, orderBy: [{ effectiveFrom: "desc" }, { version: "desc" }] }), this.working(tenantId, tx)]);
    return { version: row?.version ?? 0, data: completePolicy(row?.data as Partial<FollowUpPolicyData> | undefined), rules };
  }

  /** What the policy would do after a mail with this purpose. */
  async effective(tenantId: string, bidId: string, purpose: MailPurpose, tx: Tx = this.prisma) {
    const p = await this.policy(tenantId, new Date(), tx);
    const b = await tx.bid.findUniqueOrThrow({ where: { id: bidId }, include: { rfq: { select: { priority: true } }, client: { select: { clientGroup: true } } } });
    return { policy: p, plan: planFor(p.data, { purpose, bidCategory: b.category, priority: b.rfq?.priority, clientId: b.clientId, clientGroup: b.client.clientGroup, amount: b.quotedValue === null ? null : Number(b.quotedValue), currency: b.currency }) };
  }

  due(seq: Pick<FollowUpSequence, "origin">, step: PlanStep, from: Date, p: PolicyNow): Date {
    if (seq.origin !== "POLICY") return addInterval(from, step.after, step.unit, p.rules);
    return followUpDue(from, step as PolicyStage, p.data, p.rules);
  }
  stepOf(seq: Pick<FollowUpSequence, "steps" | "attempts">, at = seq.attempts): PlanStep | undefined { const s = seq.steps as unknown as PlanStep[]; return s[Math.min(at, s.length - 1)]; }
  more(seq: Pick<FollowUpSequence, "steps" | "maxAttempts" | "continuous">, attempts: number) { return attempts < seq.maxAttempts && (attempts < (seq.steps as unknown[]).length || seq.continuous); }

  // ------------------------------------------------------------------ after a mail was sent

  /** Runs once per message. The claim and everything it causes are one transaction, so a second worker or a crash cannot schedule twice. */
  async mailSent(log: EmailLog): Promise<void> {
    if (!log.tenantId || log.followUpAt || !log.sentAt) return;
    if (!log.bidId || !log.purpose || !CLIENT_KINDS.includes(log.kind)) { await this.prisma.emailLog.updateMany({ where: { id: log.id, followUpAt: null }, data: { followUpAt: new Date() } }); return; }
    for (let attempt = 0; ; attempt++) {
      try {
        const told = await this.prisma.$transaction((tx) => this.process(tx, log), { timeout: 20_000 });
        if (told) await this.notify.send([told.to], { category: "deadline", type: "followup.planned", params: { ref: told.ref, at: told.at }, link: "/follow-up-center", tenantId: log.tenantId }).catch(() => undefined);
        return;
      } catch (e) { if ((e as { code?: string }).code !== "P2002" || attempt > 2) throw e; }
    }
  }

  private async process(tx: Tx, log: EmailLog): Promise<{ to: string; ref: string; at: Date } | null> {
    const claimed = await tx.emailLog.updateMany({ where: { id: log.id, followUpAt: null }, data: { followUpAt: new Date() } });
    if (!claimed.count) return null;
    const tenantId = log.tenantId as string, bidId = log.bidId as string;
    await tx.$queryRaw`SELECT id FROM "Bid" WHERE id = ${bidId} FOR UPDATE`;
    const bid = await tx.bid.findFirst({ where: { id: bidId, tenantId } }); if (!bid) return null;
    const purpose = log.purpose as MailPurpose, choice = (log.followUp ?? {}) as FollowUpChoice, at = log.sentAt as Date;
    const open = await tx.followUpSequence.findFirst({ where: { tenantId, bidId, target: "CLIENT", status: { in: OPEN_PLAN } } });
    const conversationId = log.conversationId;

    if (purpose === "FOLLOW_UP") {
      if (open) { await this.advance(tx, open, { at, log, byId: log.sentById, choice }); return null; }
      if (choice.on !== true) {
        await tx.followUpTask.create({ data: { tenantId, bidId, rfqId: bid.rfqId, clientId: bid.clientId, type: "PROPOSAL", category: "CLIENT", nextAction: log.subject.slice(0, 1000), dueAt: at, assigneeId: log.sentById ?? bid.ownerId, createdById: log.sentById ?? bid.ownerId, contactEmail: log.to[0] ?? null, status: "COMPLETED", completedAt: at, sentAt: at, emailLogId: log.id } });
        return null;
      }
    }
    if (purpose === "GENERAL" && choice.on !== true) { if (open) await this.postpone(tx, open, at, log); return null; }

    if (FOLLOWUP_EXCLUDED_REASON[bid.status] || bid.archivedAt) return null;
    const { policy, plan } = await this.effective(tenantId, bidId, purpose, tx);
    // The person switched it off for this mail, or the policy has nothing for it. A running plan then only waits longer.
    const wanted = choice.on === false ? false : choice.on === true || plan.on;
    if (!wanted || !plan.stages.length || plan.max < 1) { if (open && choice.on === false) await this.close(tx, open, "Switched off when the e-mail was sent", { byId: log.sentById }); else if (open) await this.postpone(tx, open, at, log); return null; }
    // Somebody set up their own plan for this bid: it stays, and waits from now on.
    if (open && open.origin !== "POLICY") { await this.postpone(tx, open, at, log); return null; }
    if (open) await this.close(tx, open, `Started again after: ${MAIL_PURPOSES[purpose]}`, { byId: log.sentById });

    const steps: PlanStep[] = []; for (let i = 0; i < Math.min(20, plan.max); i++) { const s = stageAt(plan, i) as PolicyStage; steps.push({ after: s.after, unit: s.unit, template: s.template, time: s.time ?? null }); }
    if (choice.template) steps[0].template = choice.template;
    const owner = await this.owner(tx, tenantId, [choice.assigneeId, bid.ownerId, log.sentById]);
    if (!owner) return null;
    const own = choice.at ? new Date(choice.at) : null;
    const nextAt = own && own > at ? own : followUpDue(at, steps[0] as PolicyStage, policy.data, policy.rules);
    const seq = await tx.followUpSequence.create({ data: {
      tenantId, target: "CLIENT", bidId, origin: "POLICY", mode: { REMIND: "MANUAL", APPROVE: "SEMI", AUTO: "AUTO" }[plan.mode], steps: steps as object[], maxAttempts: steps.length, recipients: log.to, nextAt, createdById: owner, ownerId: owner,
      purpose, emailLogId: log.id, conversationId, category: plan.category, priority: plan.priority, policyVersion: policy.version, ruleName: plan.ruleName, createdAt: at,
    } });
    await this.event(tx, seq, "STARTED", { byId: log.sentById, emailLogId: log.id, note: `${MAIL_PURPOSES[purpose]} sent. ${plan.ruleName ? `Rule "${plan.ruleName}"` : "Company policy"}${policy.version ? `, version ${policy.version}` : ""}` });
    await this.sync(tx, seq.id);
    return owner !== log.sentById ? { to: owner, ref: bid.ref, at: nextAt } : null;
  }

  private async owner(tx: Tx, tenantId: string, ids: (string | null | undefined)[]) {
    for (const id of ids) if (id && (await tx.user.findFirst({ where: { id, tenantId, status: "ACTIVE" }, select: { id: true } }))) return id;
    return null;
  }

  event(tx: Tx, s: Pick<FollowUpSequence, "id" | "tenantId">, kind: string, o: { step?: number; note?: string; byId?: string | null; emailLogId?: string } = {}) {
    return tx.followUpEvent.create({ data: { sequenceId: s.id, tenantId: s.tenantId, kind, ...o, byId: o.byId ?? undefined } });
  }

  /** The follow-up is done: by this mail, or without one (a call). The next one gets its date from now. */
  async advance(tx: Tx, s: FollowUpSequence, o: { at: Date; log?: EmailLog; byId?: string | null; outcome?: string; choice?: FollowUpChoice }) {
    const attempts = s.attempts + 1, more = this.more(s, attempts) && o.choice?.on !== false, p = await this.policy(s.tenantId, o.at, tx);
    const task = await tx.followUpTask.findFirst({ where: { sequenceId: s.id, status: { in: OPEN_TASK } } });
    if (task) await tx.followUpTask.update({ where: { id: task.id }, data: { status: "COMPLETED", completedAt: o.at, ...(o.log ? { sentAt: o.at, emailLogId: o.log.id } : {}), ...(o.outcome ? { outcome: o.outcome } : {}) } });
    await this.event(tx, s, o.log ? "SENT" : "DONE", { step: s.attempts, note: o.log?.subject ?? o.outcome ?? "Done without an e-mail", emailLogId: o.log?.id, byId: o.byId });
    const own = o.choice?.at ? new Date(o.choice.at) : null;
    const next = more && s.status !== "PAUSED" ? (own && own > o.at ? own : this.due(s, this.stepOf(s, attempts) as PlanStep, o.at, p)) : null;
    const steps = s.steps as unknown as PlanStep[]; if (o.choice?.template && steps[attempts]) steps[attempts] = { ...steps[attempts], template: o.choice.template };
    const upd = await tx.followUpSequence.update({ where: { id: s.id }, data: { attempts, steps: steps as object[], ...(o.log ? { lastSentAt: o.at, recipients: o.log.to, conversationId: o.log.conversationId } : {}), status: more ? (s.status === "PAUSED" ? "PAUSED" : "ACTIVE") : "COMPLETED", stopReason: more ? s.status === "PAUSED" ? s.stopReason : null : "All follow-ups done", nextAt: next, pendingDraft: Prisma.DbNull } });
    if (!more) await this.event(tx, s, "COMPLETED", { note: "All follow-ups done" });
    await this.sync(tx, s.id);
    return upd;
  }

  /** Another mail went to the client: the planned follow-up waits its full interval again, so the client is not written to twice in a row. */
  private async postpone(tx: Tx, s: FollowUpSequence, at: Date, log: EmailLog) {
    if (s.status === "PAUSED") return;
    const step = this.stepOf(s); if (!step) return;
    const next = this.due(s, step, at, await this.policy(s.tenantId, at, tx)); const was = s.nextAt ?? (await tx.followUpTask.findFirst({ where: { sequenceId: s.id, status: { in: OPEN_TASK } } }))?.dueAt;
    if (was && was >= next) return;
    await tx.followUpSequence.update({ where: { id: s.id }, data: { status: "ACTIVE", nextAt: next, pendingDraft: Prisma.DbNull, conversationId: log.conversationId } });
    await this.event(tx, s, "MOVED", { note: `Another e-mail was sent: ${log.subject}`.slice(0, 500), emailLogId: log.id, byId: log.sentById });
    await this.sync(tx, s.id);
  }

  async close(tx: Tx, s: FollowUpSequence, reason: string, o: { byId?: string | null; status?: "STOPPED" | "COMPLETED" } = {}) {
    const upd = await tx.followUpSequence.update({ where: { id: s.id }, data: { status: o.status ?? "STOPPED", stopReason: reason, nextAt: null, pendingDraft: Prisma.DbNull } });
    await this.event(tx, s, o.status === "COMPLETED" ? "COMPLETED" : "STOPPED", { note: reason, byId: o.byId });
    await this.sync(tx, s.id);
    return upd;
  }

  // ------------------------------------------------------------------ the open follow-up of a plan

  /** Makes the open follow-up say what the plan says. Called after every change of a plan. */
  async sync(tx: Tx, id: string): Promise<FollowUpTask | null> {
    const s = await tx.followUpSequence.findUnique({ where: { id } });
    const task = await tx.followUpTask.findFirst({ where: { sequenceId: id, status: { in: OPEN_TASK } } });
    if (!s || !OPEN_PLAN.includes(s.status)) { if (task) await tx.followUpTask.update({ where: { id: task.id }, data: { status: "CANCELLED", completedAt: new Date(), outcome: s?.stopReason ?? null } }); return null; }
    if (s.target === "APPROVAL") return null;
    const step = this.stepOf(s), number = s.attempts + 1;
    if (task && task.number === number) {
      const status = s.status === "PAUSED" ? "PAUSED" : task.status === "PAUSED" ? "PENDING" : task.status; const dueAt = s.nextAt ?? task.dueAt;
      const moved = +dueAt !== +task.dueAt;
      return tx.followUpTask.update({ where: { id: task.id }, data: { status, dueAt, assigneeId: s.ownerId ?? s.createdById, priority: s.priority, category: s.category ?? task.category, ...(moved ? { remindedAt: null, escalatedAt: null } : {}) } });
    }
    if (task) await tx.followUpTask.update({ where: { id: task.id }, data: { status: "COMPLETED", completedAt: new Date() } });
    const bid = s.bidId ? await tx.bid.findUnique({ where: { id: s.bidId }, select: { rfqId: true, clientId: true } }) : null;
    const last = !this.more(s, number);
    const type = s.target !== "CLIENT" ? "PROPOSAL" : s.purpose === "NEGOTIATION" ? "NEGOTIATION" : last && number > 1 ? "FINAL" : s.purpose?.includes("QUOTATION") ? "QUOTATION" : number === 1 ? "INITIAL" : "PROPOSAL";
    return tx.followUpTask.create({ data: {
      tenantId: s.tenantId, sequenceId: s.id, number, rfqId: bid?.rfqId ?? null, bidId: s.bidId, clientId: s.target === "CLIENT" ? bid?.clientId ?? null : null, type, category: s.category ?? (s.target === "CLIENT" ? "CLIENT" : "VENDOR"), priority: s.priority,
      contactEmail: s.recipients[0] ?? null, dueAt: s.nextAt ?? new Date(), nextAction: `Follow-up ${number} by e-mail`, assigneeId: s.ownerId ?? s.createdById, createdById: s.createdById, status: s.status === "PAUSED" ? "PAUSED" : "PENDING", templateId: step?.template ?? null,
    } });
  }

  /** The bid changed: closed bids end their follow-ups, bids on hold pause them. Runs inside the change itself. */
  static async bidStatus(tx: Tx, bidId: string, to: string, byId: string | null) {
    const why = FOLLOWUP_EXCLUDED_REASON[to]; if (!why) return;
    const s = await tx.followUpSequence.findMany({ where: { bidId, target: "CLIENT", status: { in: OPEN_PLAN } } }); if (!s.length) return;
    const row = await tx.followUpPolicy.findFirst({ where: { tenantId: s[0].tenantId, cancelledAt: null, effectiveFrom: { lte: new Date() } }, orderBy: [{ effectiveFrom: "desc" }, { version: "desc" }] });
    const closing = completePolicy(row?.data as Partial<FollowUpPolicyData> | undefined).closing;
    if (to === "expired" && !closing.whenExpired) return;
    const pause = to === "on_hold" && closing.onHold === "PAUSE"; const ids = s.map((x) => x.id);
    await tx.followUpSequence.updateMany({ where: { id: { in: ids } }, data: { status: pause ? "PAUSED" : "STOPPED", stopReason: why, nextAt: null, pendingDraft: Prisma.DbNull } });
    await tx.followUpEvent.createMany({ data: s.map((x) => ({ tenantId: x.tenantId, sequenceId: x.id, kind: pause ? "PAUSE" : "STOPPED", note: why, byId })) });
    await tx.followUpTask.updateMany({ where: { sequenceId: { in: ids }, status: { in: OPEN_TASK } }, data: pause ? { status: "PAUSED" } : { status: "CANCELLED", completedAt: new Date(), outcome: why } });
  }

  /** The client answered: the last follow-up (or, before the first one, the open one) got the response. */
  async responded(tx: Tx, bidId: string, at = new Date()) {
    const sent = await tx.followUpTask.findFirst({ where: { bidId, sentAt: { not: null }, respondedAt: null }, orderBy: { sentAt: "desc" } });
    const answered = sent && !(await tx.followUpTask.findFirst({ where: { bidId, respondedAt: { gte: sent.sentAt as Date } } })) ? sent : null;
    if (answered) await tx.followUpTask.update({ where: { id: answered.id }, data: { respondedAt: at } });
    return !!answered;
  }

  // ------------------------------------------------------------------ background work

  /** Every minute: messages whose follow-ups were not planned yet, plans changed elsewhere, reminders, escalations and new policy versions. */
  async tick(now = new Date()) {
    const missed = await this.prisma.emailLog.findMany({ where: { bidId: { not: null }, purpose: { not: null }, followUpAt: null, status: { in: ["SENT", "DELIVERED"] }, sentAt: { gte: new Date(+now - 3 * 86400_000) } }, take: 100 });
    for (const m of missed) await this.mailSent(m).catch((e) => this.log.warn(`${m.id}: ${String(e)}`));
    const drift = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT s.id FROM "FollowUpSequence" s LEFT JOIN "FollowUpTask" t ON t."sequenceId" = s.id AND t.status IN ('PENDING','RESCHEDULED','PAUSED')
      WHERE s.target <> 'APPROVAL' AND ((s.status IN ('ACTIVE','AWAITING_APPROVAL','PAUSED') AND (t.id IS NULL OR t.number IS DISTINCT FROM s.attempts + 1 OR (s.status = 'PAUSED') <> (t.status = 'PAUSED') OR (s."nextAt" IS NOT NULL AND s."nextAt" <> t."dueAt")))
        OR (s.status NOT IN ('ACTIVE','AWAITING_APPROVAL','PAUSED') AND t.id IS NOT NULL)) LIMIT 200`;
    for (const d of drift) await this.prisma.$transaction((tx) => this.sync(tx, d.id)).catch((e) => this.log.warn(`${d.id}: ${String(e)}`));
    await this.newVersions(now);
    await this.remind(now);
    return missed.length;
  }

  /** A policy version starts: with RECALCULATE, open follow-ups made by the policy get new dates. With KEEP they stay as they are. */
  private async newVersions(now: Date) {
    const list = await this.prisma.followUpPolicy.findMany({ where: { appliedAt: null, cancelledAt: null, effectiveFrom: { lte: now } }, orderBy: { version: "asc" }, take: 50 });
    for (const v of list) await this.applyVersion(v.id, now).catch((e) => this.log.warn(`policy ${v.id}: ${String(e)}`));
  }
  async applyVersion(id: string, now = new Date()) {
    return this.prisma.$transaction(async (tx) => {
      if (!(await tx.followUpPolicy.updateMany({ where: { id, appliedAt: null, cancelledAt: null }, data: { appliedAt: now } })).count) return 0;
      const v = await tx.followUpPolicy.findUniqueOrThrow({ where: { id } }); if (v.existing !== "RECALCULATE") return 0;
      const open = await tx.followUpSequence.findMany({ where: { tenantId: v.tenantId, origin: "POLICY", target: "CLIENT", status: "ACTIVE", bidId: { not: null } } });
      let n = 0;
      for (const s of open) {
        const { policy, plan } = await this.effective(v.tenantId, s.bidId as string, (s.purpose ?? "QUOTATION") as MailPurpose, tx);
        if (!plan.on || s.attempts >= plan.max) { await this.close(tx, s, `Follow-up policy version ${v.version}`, { byId: v.createdById }); n++; continue; }
        const steps: PlanStep[] = []; for (let i = 0; i < Math.min(20, plan.max); i++) { const x = stageAt(plan, i) as PolicyStage; steps.push({ after: x.after, unit: x.unit, template: x.template, time: x.time ?? null }); }
        let next = followUpDue(s.lastSentAt ?? s.createdAt, steps[s.attempts] as PolicyStage, policy.data, policy.rules);
        if (next < now) next = followUpDue(now, { after: 0, unit: "days", time: steps[s.attempts].time }, policy.data, policy.rules);
        await tx.followUpSequence.update({ where: { id: s.id }, data: { steps: steps as object[], maxAttempts: steps.length, mode: { REMIND: "MANUAL", APPROVE: "SEMI", AUTO: "AUTO" }[plan.mode], priority: plan.priority, category: plan.category, ruleName: plan.ruleName, policyVersion: v.version, nextAt: next } });
        await this.event(tx, s, "RECALCULATED", { byId: v.createdById, note: `Follow-up policy version ${v.version}` });
        await this.sync(tx, s.id); n++;
      }
      return n;
    }, { timeout: 120_000 });
  }

  /** Reminder before or at the due time, and one report to the people above when a follow-up stays late. */
  private async remind(now: Date) {
    const skip = await closedTenantIds(this.prisma, "follow_ups"); const cache = new Map<string, PolicyNow>();
    const get = async (t: string) => { let p = cache.get(t); if (!p) cache.set(t, (p = await this.policy(t, now))); return p; };
    const soon = await this.prisma.followUpTask.findMany({ where: { tenantId: { notIn: skip }, sequenceId: { not: null }, status: { in: ["PENDING", "RESCHEDULED"] }, remindedAt: null, dueAt: { lte: new Date(+now + 72 * 3600_000) }, sequence: { status: "ACTIVE" } }, include: { sequence: true }, take: 500, orderBy: { dueAt: "asc" } });
    for (const t of soon) {
      const p = await get(t.tenantId); if (+t.dueAt - p.data.reminders.beforeHours * 3600_000 > +now) continue;
      if (!(await this.prisma.followUpTask.updateMany({ where: { id: t.id, remindedAt: null }, data: { remindedAt: now } })).count) continue;
      // Automatic ones go out by themselves; approval has its own message.
      if (t.sequence?.mode === "AUTO" || (t.sequence?.mode === "SEMI" && t.dueAt <= now)) continue;
      const bid = t.bidId ? await this.prisma.bid.findUnique({ where: { id: t.bidId }, select: { ref: true } }) : null;
      await this.notify.send([t.assigneeId], { category: "deadline", type: "followup.due", params: { id: t.id, action: t.nextAction, ref: bid?.ref ?? "" }, link: "/follow-up-center", tenantId: t.tenantId }).catch(() => undefined);
      if (t.sequence) await this.event(this.prisma, t.sequence, "REMINDER", { step: t.sequence.attempts, note: t.nextAction });
    }
    const late = await this.prisma.followUpTask.findMany({ where: { tenantId: { notIn: skip }, sequenceId: { not: null }, status: { in: ["PENDING", "RESCHEDULED"] }, escalatedAt: null, dueAt: { lt: new Date(+now - 20 * 3600_000) } }, take: 500 });
    for (const t of late) {
      const p = await get(t.tenantId), e = p.data.escalation; if (!e.on || +t.dueAt + e.afterDays * 86400_000 > +now) continue;
      if (!(await this.prisma.followUpTask.updateMany({ where: { id: t.id, escalatedAt: null }, data: { escalatedAt: now } })).count) continue;
      const who = await this.prisma.user.findUnique({ where: { id: t.assigneeId }, select: { name: true, workspaceId: true } }); const bid = t.bidId ? await this.prisma.bid.findUnique({ where: { id: t.bidId }, select: { ref: true } }) : null;
      let to = e.to === "ADMINS" && who?.workspaceId ? (await teamAdmins(this.prisma, t.tenantId, who.workspaceId)) : [];
      to = to.filter((x) => x !== t.assigneeId); if (!to.length) to = (await this.notify.superAdmins(t.tenantId)).filter((x) => x !== t.assigneeId);
      if (to.length) await this.notify.send(to, { category: "deadline", type: "followup.escalated", params: { ref: bid?.ref ?? "", name: who?.name ?? "", days: Math.floor((+now - +t.dueAt) / 86400_000) }, link: "/follow-up-center", tenantId: t.tenantId }).catch(() => undefined);
      if (t.sequenceId) await this.event(this.prisma, { id: t.sequenceId, tenantId: t.tenantId }, "ESCALATED", { note: `Late since ${letterDate(t.dueAt)}` });
    }
  }

  dayOf = (d: Date, tz: string) => localParts(d, tz).date;
}
