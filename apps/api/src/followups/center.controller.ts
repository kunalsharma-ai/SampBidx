import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, NotFoundException, Param, Patch, Post, Put, Query } from "@nestjs/common";
import { Prisma, type FollowUpTask } from "@prisma/client";
import {
  completePolicy, FOLLOW_UP_MODES, FOLLOW_UP_PRIORITIES, FOLLOW_UP_STAGES, FOLLOW_UP_STATUS, FOLLOW_UP_TEMPLATES, followUpStatus, isCompleteMail, localParts, MAIL_PLACEHOLDERS, MAIL_PURPOSES, policyChange, policyProblems, REPLY_LABEL, shadowedRules, STARTING_PURPOSES, SYSTEM_CATEGORIES,
  FOLLOWUP_EXCLUDED_REASON, renderMailTemplate, zonedTime, type FollowUpPolicyData, type FollowUpStatus, type MailPurpose,
} from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { bidWhere, workspaceScope } from "../common/scope";
import { parse, z } from "../common/zod";
import { NotifyService } from "../notifications/notify.service";
import { OpsQuery, parseFilters } from "../ops/query";
import { sanitizeMailHtml } from "../smtp/sanitize";
import { FollowUpsService } from "./followups.service";
import { may, OPEN_PLAN, OPEN_TASK, PlansService } from "./plans.service";

const unit = z.enum(["days", "business_days", "weeks"]), after = z.number().int().min(0).max(365), time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM");
const stage = z.object({ after, unit, template: z.string().max(80).nullable().default(null), time: time.nullable().optional() }); const purposes = z.array(z.enum(Object.keys(MAIL_PURPOSES) as [MailPurpose, ...MailPurpose[]])).max(12); const words = z.array(z.string().trim().min(1).max(120)).max(200);
const priority = z.enum(FOLLOW_UP_PRIORITIES), mode = z.enum(["REMIND", "APPROVE", "AUTO"]), money = z.number().min(0).max(1e12).nullable();
const policySchema = z.object({
  enabled: z.boolean(), startsOn: purposes.transform((l) => l.filter((p) => (STARTING_PURPOSES as MailPurpose[]).includes(p))), stages: z.array(stage).max(20), repeat: z.object({ after: after.min(1), unit, template: z.string().max(80).nullable() }), max: z.number().int().min(1).max(20), minGapHours: z.number().int().min(0).max(720),
  days: z.array(z.number().int().min(0).max(6)).max(7).nullable(), skipWeekends: z.boolean(), skipHolidays: z.boolean(), time, mode, priority, manual: z.object({ create: z.boolean(), changeDate: z.boolean(), maxDaysLater: z.number().int().min(0).max(365), pause: z.boolean() }),
  reminders: z.object({ beforeHours: z.number().int().min(0).max(72) }), escalation: z.object({ on: z.boolean(), afterDays: z.number().int().min(1).max(30), to: z.enum(["ADMINS", "SUPER_ADMINS"]) }), closing: z.object({ whenExpired: z.boolean(), onHold: z.enum(["PAUSE", "STOP"]) }),
  categories: z.array(z.object({ key: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/), name: z.string().trim().min(1, "Name the category").max(60), active: z.boolean() })).max(60),
  rules: z.array(z.object({
    id: z.string().min(1).max(60), name: z.string().trim().max(80), active: z.boolean(),
    when: z.object({ purposes, bidCategories: words, priorities: words, clientIds: words, clientGroups: words, minAmount: money, maxAmount: money, currency: z.string().length(3).toUpperCase().nullable() }),
    then: z.object({ off: z.boolean(), stages: z.array(stage).max(20).nullable(), repeat: z.object({ after: after.min(1), unit }).nullable(), max: z.number().int().min(0).max(20).nullable(), mode: mode.nullable(), priority: priority.nullable(), category: z.string().max(40).nullable() }),
  })).max(60),
});
const templateSchema = z.object({ name: z.string().trim().min(2, "Name the template").max(120), stage: z.enum(Object.keys(FOLLOW_UP_STAGES) as [keyof typeof FOLLOW_UP_STAGES]), subject: z.string().trim().min(1, "Add a subject").max(300), html: z.string().min(1, "Write the message").max(200_000), key: z.string().max(60).nullable().optional(), sharedWith: z.array(z.enum(["admin", "member"])).default(["admin", "member"]), teamIds: z.array(z.string().uuid()).max(100).default([]), active: z.boolean().default(true) });
const RIGHTS = { settings: ["follow_up_policy", "edit", "change the follow-up settings"], intervals: ["follow_up_policy", "configure", "change follow-up intervals"], rules: ["follow_up_policy", "create", "change follow-up rules"], escalation: ["follow_up_control", "configure", "change escalations"] } as const;
const REPLIES = ["under_review", "pricing_objection", "revision_requested", "negotiation", "on_hold", "contact_later", "award", "rejection", "cancellation", "opt_out", "out_of_office"] as const;

/** The moment a follow-up stands for: when it was sent or closed, and until then when it is due. */
const when = (r: Pick<FollowUpTask, "status" | "dueAt" | "sentAt" | "completedAt">) => (OPEN_TASK.includes(r.status) ? null : r.sentAt ?? r.completedAt) ?? r.dueAt;

/** Follow-Up Center: the company policy, every follow-up with its actions, the figures and the templates. */
@Controller("follow-up-center")
export class FollowUpCenterController {
  constructor(private prisma: PrismaService, private audit: AuditService, private notify: NotifyService, private plans: PlansService, private followUps: FollowUpsService, private query: OpsQuery) {}
  private tid = (u: AuthUser) => u.tenantId as string;

  // ------------------------------------------------------------------ policy

  @RequireFeature("follow_ups", "view")
  @Get("policy")
  async policy(@CurrentUser() u: AuthUser) {
    const now = await this.plans.policy(this.tid(u));
    const rights = Object.fromEntries(Object.entries(RIGHTS).map(([k, [f, a]]) => [k, may(u, f, a)]));
    const see = can(u, "follow_up_policy");
    // Everybody who works with follow-ups knows the rules that apply to them; rules for single clients and the history belong to the settings.
    if (!see) return { version: now.version, data: { ...now.data, rules: [] }, timezone: now.rules.timezone, rights, view: false, history: [], working: now.rules, options: null };
    const [rows, groups, clients] = await Promise.all([this.prisma.followUpPolicy.findMany({ where: { tenantId: this.tid(u) }, orderBy: { version: "desc" }, take: 100 }), this.prisma.company.findMany({ where: { tenantId: this.tid(u), type: { not: "VENDOR" }, clientGroup: { not: null }, archivedAt: null }, distinct: ["clientGroup"], select: { clientGroup: true } }), this.prisma.company.findMany({ where: { tenantId: this.tid(u), type: { not: "VENDOR" }, archivedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true }, take: 2000 })]);
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.createdById) } }, select: { id: true, name: true } })).map((p) => [p.id, p.name]));
    const state = (r: (typeof rows)[number]) => (r.cancelledAt ? "CANCELLED" : r.version === now.version ? "CURRENT" : r.effectiveFrom > new Date() ? "PLANNED" : "EARLIER");
    return {
      version: now.version, data: now.data, timezone: now.rules.timezone, working: now.rules, rights, view: true, shadowed: shadowedRules(now.data.rules), automatic: await this.prisma.followUpSequence.count({ where: { tenantId: this.tid(u), origin: "POLICY", status: { in: OPEN_PLAN } } }),
      history: rows.map((r, i) => ({ version: r.version, state: state(r), effectiveFrom: r.effectiveFrom, createdAt: r.createdAt, by: names.get(r.createdById) ?? null, note: r.note, existing: r.existing, data: completePolicy(r.data as Partial<FollowUpPolicyData>), changed: policyChange(completePolicy(rows[i + 1]?.data as Partial<FollowUpPolicyData> | undefined), completePolicy(r.data as Partial<FollowUpPolicyData>)) })),
      options: { groups: groups.map((g) => g.clientGroup as string).sort(), clients, purposes: STARTING_PURPOSES.map((k) => ({ key: k, name: MAIL_PURPOSES[k] })), modes: FOLLOW_UP_MODES },
    };
  }

  /** Every change is a new version with a start date. What is already planned changes only when the person says so. */
  @RequireFeature("follow_up_policy", "view")
  @Put("policy")
  async savePolicy(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ data: policySchema, baseVersion: z.number().int().min(0), effectiveFrom: z.coerce.date().nullable().optional(), existing: z.enum(["KEEP", "RECALCULATE"]), note: z.string().trim().max(500).nullable().optional() }), body);
    const data = completePolicy(b.data as Partial<FollowUpPolicyData>); const wrong = policyProblems(data); if (wrong.length) throw new BadRequestException({ message: wrong.join(". "), fields: wrong.map((message) => ({ path: "data", message })) });
    const now = new Date(), from = b.effectiveFrom && b.effectiveFrom > now ? b.effectiveFrom : now;
    const saved = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Tenant" WHERE id = ${this.tid(u)} FOR UPDATE`;
      const last = await tx.followUpPolicy.findFirst({ where: { tenantId: this.tid(u) }, orderBy: { version: "desc" } });
      const base = await this.plans.policy(this.tid(u), from, tx);
      if ((await this.plans.policy(this.tid(u), now, tx)).version !== b.baseVersion) throw new ConflictException("Somebody changed the policy in the meantime. Load it again and repeat your change.");
      const planned = await tx.followUpPolicy.findFirst({ where: { tenantId: this.tid(u), cancelledAt: null, effectiveFrom: { gt: from } } });
      if (planned) throw new ConflictException(`Version ${planned.version} already starts on ${planned.effectiveFrom.toISOString().slice(0, 10)}. Cancel it first.`);
      const parts = policyChange(base.data, data); if (!parts.length) throw new BadRequestException("Nothing was changed");
      for (const p of parts) { const [f, a, text] = RIGHTS[p]; if (!may(u, f, a)) throw new ForbiddenException(`You have not been given the right to ${text}`); }
      const row = await tx.followUpPolicy.create({ data: { tenantId: this.tid(u), version: (last?.version ?? 0) + 1, data: data as unknown as Prisma.InputJsonValue, effectiveFrom: from, existing: b.existing, note: b.note ?? null, createdById: u.id } });
      return { row, parts, before: base.version };
    });
    const moved = from <= new Date() ? await this.plans.applyVersion(saved.row.id) : 0;
    await this.audit.log(u, "followup.policy_changed", { entityType: "FollowUpPolicy", entityId: saved.row.id, details: { version: saved.row.version, before: saved.before, parts: saved.parts, effectiveFrom: from, existing: b.existing, recalculated: moved } });
    return { version: saved.row.version, effectiveFrom: from, recalculated: moved, shadowed: shadowedRules(data.rules) };
  }

  /** Takes back a version that has not started yet. */
  @RequireFeature("follow_up_policy", "edit")
  @Delete("policy/:version")
  async cancelPolicy(@CurrentUser() u: AuthUser, @Param("version") version: string) {
    const done = await this.prisma.followUpPolicy.updateMany({ where: { tenantId: this.tid(u), version: Number(version) || 0, cancelledAt: null, effectiveFrom: { gt: new Date() } }, data: { cancelledAt: new Date() } });
    if (!done.count) throw new ConflictException("Only a version that has not started yet can be cancelled");
    await this.audit.log(u, "followup.policy_cancelled", { details: { version: Number(version) } }); return { ok: true };
  }

  // ------------------------------------------------------------------ follow-ups

  private async load(u: AuthUser, query: Record<string, string>) {
    const q = parse(z.object({ employee: z.string().uuid().optional(), clientId: z.string().uuid().optional(), rfqId: z.string().uuid().optional(), bidId: z.string().uuid().optional(), ref: z.string().trim().max(80).optional(), from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), category: z.string().max(40).optional(), status: z.string().max(20).optional(), priority: priority.optional(), view: z.enum(["today", "tomorrow", "week", "overdue", "upcoming"]).optional(), page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(500).default(50) }), query);
    const rules = await this.plans.working(this.tid(u)), tz = rules.timezone; const start = (d: string) => zonedTime(d, 0, 0, tz); const next = (d: string, n = 1) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
    const has = q.ref ? { contains: q.ref, mode: "insensitive" as const } : null;
    const bids = has ? (await this.prisma.bid.findMany({ where: { tenantId: this.tid(u), OR: [{ ref: has }, { title: has }, { rfq: { ref: has } }, { client: { name: has } }] }, select: { id: true }, take: 3000 })).map((b) => b.id) : null;
    const range = q.from || q.to ? { ...(q.from ? { gte: start(q.from) } : {}), ...(q.to ? { lt: start(next(q.to)) } : {}) } : null;
    const where: Prisma.FollowUpTaskWhereInput = { AND: [await this.query.followUps(u, parseFilters({})), {
      ...(q.employee ? { assigneeId: q.employee } : {}), ...(q.rfqId ? { rfqId: q.rfqId } : {}), ...(q.bidId ? { bidId: q.bidId } : {}), ...(bids ? { bidId: { in: bids } } : {}), ...(q.category ? { category: q.category } : {}), ...(q.priority ? { priority: q.priority } : {}),
    }, ...(range ? [{ OR: [{ dueAt: range }, { sentAt: range }, { completedAt: range }] }] : []), ...(q.clientId ? [{ OR: [{ clientId: q.clientId }, { rfq: { clientId: q.clientId } }] }] : [])] };
    const rows = (await this.prisma.followUpTask.findMany({ where, orderBy: [{ dueAt: "asc" }, { id: "asc" }], take: 10_000 }))
      .filter((r) => !range || ((!range.gte || when(r) >= range.gte) && (!range.lt || when(r) < range.lt))).sort((a, b) => +when(a) - +when(b));
    const last = await this.lastSent(this.tid(u), rows);
    const now = new Date(), today = localParts(now, tz).date, wd = (localParts(now, tz).weekday + 6) % 7, monday = next(today, -wd), sunday = next(monday, 6);
    const all = rows.map((r) => ({ r, status: followUpStatus(r, { now, timezone: tz, latest: last.has(r.id) }), day: localParts(when(r), tz).date }));
    return { q, tz, all, today, tomorrow: next(today), monday, sunday };
  }
  /** Follow-ups the client still has to answer: the last one sent for a bid that is open and has no reply after it. */
  private async lastSent(tenantId: string, rows: Pick<FollowUpTask, "id" | "bidId" | "sentAt" | "respondedAt">[]) {
    const newest = new Map<string, (typeof rows)[number]>(); for (const r of rows) if (r.bidId && r.sentAt) { const x = newest.get(r.bidId); if (!x || (x.sentAt as Date) < r.sentAt) newest.set(r.bidId, r); }
    const ids = [...newest.keys()]; if (!ids.length) return new Set<string>();
    const [newer, closed, answers] = await Promise.all([this.prisma.followUpTask.groupBy({ by: ["bidId"], where: { tenantId, bidId: { in: ids } }, _max: { sentAt: true } }), this.prisma.bid.findMany({ where: { id: { in: ids }, OR: [{ status: { in: Object.keys(FOLLOWUP_EXCLUDED_REASON) } }, { archivedAt: { not: null } }] }, select: { id: true } }), this.prisma.bidRemark.groupBy({ by: ["bidId"], where: { tenantId, bidId: { in: ids }, kind: "CLIENT_FEEDBACK" }, _max: { createdAt: true } })]);
    const top = new Map(newer.map((x) => [x.bidId, x._max.sentAt])); const shut = new Set(closed.map((c) => c.id)), replied = new Map(answers.map((a) => [a.bidId, a._max.createdAt]));
    return new Set([...newest.values()].filter((r) => !r.respondedAt && +(top.get(r.bidId) ?? 0) <= +(r.sentAt as Date) && !shut.has(r.bidId as string) && !((replied.get(r.bidId as string) ?? new Date(0)) > (r.sentAt as Date))).map((r) => r.id));
  }
  private async show(u: AuthUser, list: { r: FollowUpTask; status: FollowUpStatus }[]) {
    const ids = <T,>(f: (r: FollowUpTask) => T | null | undefined) => [...new Set(list.map((x) => f(x.r)).filter((x): x is NonNullable<T> => !!x))];
    const [bids, people, seqs, clients] = await Promise.all([
      this.prisma.bid.findMany({ where: { id: { in: ids((r) => r.bidId) } }, select: { id: true, ref: true, title: true, status: true, client: { select: { id: true, name: true } }, rfq: { select: { id: true, ref: true } } } }), this.prisma.user.findMany({ where: { id: { in: [...ids((r) => r.assigneeId), ...ids((r) => r.createdById)] } }, select: { id: true, name: true } }),
      this.prisma.followUpSequence.findMany({ where: { id: { in: ids((r) => r.sequenceId) } }, select: { id: true, status: true, mode: true, origin: true, attempts: true, maxAttempts: true, stopReason: true, ruleName: true, purpose: true, nextAt: true, steps: true } }), this.prisma.company.findMany({ where: { id: { in: ids((r) => r.clientId) } }, select: { id: true, name: true } }),
    ]);
    const [b, p, s, c] = [new Map(bids.map((x) => [x.id, x])), new Map(people.map((x) => [x.id, x.name])), new Map(seqs.map((x) => [x.id, x])), new Map(clients.map((x) => [x.id, x]))]; const policy = await this.plans.policy(this.tid(u));
    return list.map(({ r, status }) => {
      const bid = r.bidId ? b.get(r.bidId) ?? null : null, plan = r.sequenceId ? s.get(r.sequenceId) ?? null : null, mine = r.assigneeId === u.id, open = OPEN_TASK.includes(r.status), m = policy.data.manual, act = open && can(u, "follow_ups", "edit");
      return { id: r.id, status, statusLabel: FOLLOW_UP_STATUS[status], type: r.type, category: r.category, priority: r.priority, number: r.number, dueAt: r.dueAt, action: r.nextAction, remarks: r.remarks, outcome: r.outcome, contactName: r.contactName, contactEmail: r.contactEmail, sentAt: r.sentAt, respondedAt: r.respondedAt, completedAt: r.completedAt, escalatedAt: r.escalatedAt, emailLogId: r.emailLogId, templateId: r.templateId,
        assignee: { id: r.assigneeId, name: p.get(r.assigneeId) ?? null }, bid: bid && { id: bid.id, ref: bid.ref, title: bid.title, status: bid.status }, rfq: bid?.rfq ?? null, client: bid?.client ?? (r.clientId ? c.get(r.clientId) ?? null : null),
        plan: plan && { id: plan.id, status: plan.status, mode: plan.mode, automatic: plan.origin === "POLICY", done: plan.attempts, of: plan.maxAttempts, rule: plan.ruleName, purpose: plan.purpose ? MAIL_PURPOSES[plan.purpose as MailPurpose] : null, stopReason: plan.stopReason },
        can: { send: act && mine && !!plan && plan.status !== "PAUSED", reschedule: act && r.status !== "PAUSED" && ((mine && m.changeDate) || may(u, "follow_up_control", "edit")), pause: act && !!plan && ((mine && m.pause) || may(u, "follow_up_control", "approve")), reassign: open && may(u, "follow_up_control", "manage"), complete: act && (mine || may(u, "follow_up_control", "manage")), replied: can(u, "bids", "edit") && !!r.bidId && (open || status === "AWAITING") } };
    });
  }

  @RequireFeature("follow_ups", "view")
  @Get("items")
  async items(@CurrentUser() u: AuthUser, @Query() query: Record<string, string>) {
    const { q, tz, all, today, tomorrow, monday, sunday } = await this.load(u, query);
    const n = (f: (x: (typeof all)[number]) => boolean) => all.filter(f).length; const open = (s: FollowUpStatus) => ["SCHEDULED", "DUE_TODAY", "OVERDUE", "IN_PROGRESS"].includes(s);
    const counts = {
      total: all.length, dueToday: n((x) => x.status === "DUE_TODAY"), upcoming: n((x) => x.status === "SCHEDULED"), overdue: n((x) => x.status === "OVERDUE"), completed: n((x) => ["COMPLETED", "SENT", "AWAITING", "RESPONDED"].includes(x.status)), responses: n((x) => x.status === "RESPONDED"), pending: n((x) => x.status === "AWAITING"),
      cancelled: n((x) => x.status === "CANCELLED"), paused: n((x) => x.status === "PAUSED"), tomorrow: n((x) => open(x.status) && x.day === tomorrow), week: n((x) => open(x.status) && x.day >= monday && x.day <= sunday),
    };
    const status = q.status?.split(",") ?? []; const inView = (x: (typeof all)[number]) => (!q.view || (open(x.status) && { today: x.day === today, tomorrow: x.day === tomorrow, week: x.day >= monday && x.day <= sunday, overdue: x.status === "OVERDUE", upcoming: x.status === "SCHEDULED" }[q.view]));
    const rows = all.filter((x) => (!status.length || status.includes(x.status)) && inView(x));
    // Open ones by due time, then finished ones, newest first.
    const live = (x: (typeof all)[number]) => OPEN_TASK.includes(x.r.status); const sorted = [...rows.filter(live), ...rows.filter((x) => !live(x)).reverse()];
    return { counts, total: rows.length, page: q.page, pageSize: q.pageSize, timezone: tz, today, items: await this.show(u, sorted.slice((q.page - 1) * q.pageSize, q.page * q.pageSize)) };
  }

  /** Names for the filters and for handing work over. */
  @RequireFeature("follow_ups", "view")
  @Get("options")
  async options(@CurrentUser() u: AuthUser) {
    const team = await this.team(u); const { data } = await this.plans.policy(this.tid(u));
    const clients = await this.prisma.bid.findMany({ where: await bidWhere(this.prisma, u, { archivedAt: null }), distinct: ["clientId"], select: { client: { select: { id: true, name: true } } }, take: 2000 });
    return { people: team, clients: clients.map((c) => c.client).sort((a, b) => a.name.localeCompare(b.name)), categories: data.categories, statuses: FOLLOW_UP_STATUS, priorities: FOLLOW_UP_PRIORITIES, replies: REPLIES.map((k) => ({ key: k, name: REPLY_LABEL[k] })) };
  }
  private async team(u: AuthUser) {
    const scope = u.level === "member" ? [] : await workspaceScope(this.prisma, u);
    return this.prisma.user.findMany({ where: { tenantId: this.tid(u), status: "ACTIVE", ...(scope ? { OR: [{ id: u.id }, ...(scope.length ? [{ workspaceId: { in: scope } }] : [])] } : {}) }, select: { id: true, name: true, workspace: { select: { name: true } } }, orderBy: { name: "asc" } });
  }

  private async task(u: AuthUser, id: string) {
    const t = await this.prisma.followUpTask.findFirst({ where: { AND: [{ id }, await this.query.followUps(u, parseFilters({}))] } });
    if (!t) throw new NotFoundException("Follow-up not found"); return t;
  }
  @RequireFeature("follow_ups", "view")
  @Get("items/:id")
  async item(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const t = await this.task(u, id); const rules = await this.plans.working(this.tid(u)); const latest = await this.lastSent(this.tid(u), t.bidId ? await this.prisma.followUpTask.findMany({ where: { bidId: t.bidId } }) : [t]);
    const [shown] = await this.show(u, [{ r: t, status: followUpStatus(t, { timezone: rules.timezone, latest: latest.has(t.id) }) }]);
    const events = await this.prisma.followUpEvent.findMany({ where: t.bidId ? { sequence: { tenantId: this.tid(u), bidId: t.bidId, target: "CLIENT" } } : { sequenceId: t.sequenceId ?? "" }, orderBy: { at: "desc" }, take: 100 });
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: events.map((e) => e.byId).filter((x): x is string => !!x) } }, select: { id: true, name: true } })).map((p) => [p.id, p.name]));
    const seq = t.sequenceId ? await this.prisma.followUpSequence.findUnique({ where: { id: t.sequenceId } }) : null;
    const draft = seq && OPEN_PLAN.includes(seq.status) && OPEN_TASK.includes(t.status) ? (seq.pendingDraft as object | null) ?? (await this.followUps.draft(seq)) : null;
    return { ...shown, draft, events: events.map((e) => ({ ...e, by: e.byId ? names.get(e.byId) ?? null : null })) };
  }

  /** Everything that can be done with a follow-up. Its plan and the calendar always change together. */
  @RequireFeature("follow_ups", "view")
  @Patch("items/:id")
  async act(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ action: z.enum(["start", "reschedule", "pause", "resume", "cancel", "complete", "skip", "reassign", "replied", "send"]), dueAt: z.coerce.date().optional(), assigneeId: z.string().uuid().optional(), note: z.string().trim().max(5000).optional(), reply: z.enum(REPLIES).optional() }), body);
    const t = await this.task(u, id), open = OPEN_TASK.includes(t.status), mine = t.assigneeId === u.id, now = new Date();
    const seq = t.sequenceId ? await this.prisma.followUpSequence.findUnique({ where: { id: t.sequenceId } }) : null; const manual = (await this.plans.policy(this.tid(u))).data.manual;
    const need = (own: boolean, a: "manage" | "edit" | "approve", text: string) => { if (!(mine && own) && !may(u, "follow_up_control", a)) throw new ForbiddenException(mine ? `Your organisation has not allowed you to ${text}` : "This follow-up belongs to someone else"); };
    if (b.action !== "replied" && !open) throw new ConflictException("This follow-up is already finished");
    if (!["replied", "reassign"].includes(b.action) && !can(u, "follow_ups", "edit")) throw new ForbiddenException("You can see follow-ups but not change them");
    const log = (details: object = {}) => this.audit.log(u, `followup.${b.action}`, { entityType: "FollowUpTask", entityId: id, rfqId: t.rfqId ?? undefined, details: { bidId: t.bidId, ...details } });

    if (b.action === "send") {
      if (!seq) throw new BadRequestException("Write this e-mail in the composer"); if (!mine) throw new ForbiddenException("Only the responsible person sends this follow-up, because it goes out in their name. Take it over first.");
      if (seq.status === "PAUSED") throw new ConflictException("This follow-up is paused. Resume it first.");
      const sent = await this.followUps.fire(seq.id, { force: true, byId: u.id, draft: (seq.pendingDraft as never) ?? undefined }); await log(); 
      const failed = sent.attempts === seq.attempts && OPEN_PLAN.includes(sent.status) ? await this.prisma.followUpEvent.findFirst({ where: { sequenceId: seq.id, kind: "FAILED", at: { gte: now } }, orderBy: { at: "desc" } }) : null;
      if (failed) throw new BadRequestException(`Not sent: ${failed.note}`);
      return { ok: true };
    }
    if (b.action === "replied") {
      if (!t.bidId || !can(u, "bids", "edit")) throw new ForbiddenException("You cannot record replies for this follow-up");
      const r = await this.followUps.recordReply(u, t.bidId, { text: b.note || "The client replied by e-mail.", classification: b.reply ?? "under_review", fromEmail: t.contactEmail });
      return { ok: true, suggestion: r.suggestion, label: r.classification.labelText };
    }
    if (b.action === "reschedule") {
      need(manual.changeDate, "edit", "change follow-up dates"); if (!b.dueAt || b.dueAt < now) throw new BadRequestException({ message: "Choose a time in the future", fields: [{ path: "dueAt", message: "In the future" }] });
      if (!may(u, "follow_up_control", "edit") && +b.dueAt > +t.dueAt + manual.maxDaysLater * 86400_000 && +b.dueAt > +now + manual.maxDaysLater * 86400_000) throw new ForbiddenException(`You can move a follow-up by at most ${manual.maxDaysLater} days. Ask an Admin for a later date.`);
    }
    if (b.action === "pause" || b.action === "resume") { need(manual.pause, "approve", "pause follow-ups"); if (!seq) throw new BadRequestException("Only automatic follow-ups can be paused. Change the date instead."); if ((b.action === "pause") === (t.status === "PAUSED")) throw new ConflictException(b.action === "pause" ? "This follow-up is already paused" : "This follow-up is not paused"); }
    if (["cancel", "complete", "skip", "start"].includes(b.action)) need(true, "manage", "do this");
    if (b.action === "reassign") {
      if (!may(u, "follow_up_control", "manage")) throw new ForbiddenException("You have not been given the right to assign follow-ups");
      if (!b.assigneeId || !(await this.team(u)).some((p) => p.id === b.assigneeId)) throw new BadRequestException({ message: "Choose an active person of your team", fields: [{ path: "assigneeId", message: "Required" }] });
    }
    if (b.action === "resume" && seq) {
      const why = await this.followUps.stillPending({ ...seq, replySeenAt: now }); if (why) throw new ConflictException(why);
    }
    await this.prisma.$transaction(async (tx) => {
      const s = seq ? await tx.followUpSequence.findUniqueOrThrow({ where: { id: seq.id } }) : null; if (s && !OPEN_PLAN.includes(s.status)) throw new ConflictException("This follow-up has finished in the meantime");
      const event = (kind: string, note?: string) => (s ? this.plans.event(tx, s, kind, { byId: u.id, note, step: s.attempts }) : Promise.resolve());
      if (b.action === "start") { await tx.followUpTask.update({ where: { id }, data: { startedAt: t.startedAt ? null : now } }); return; }
      if (b.action === "reschedule") {
        if (s) { await tx.followUpSequence.update({ where: { id: s.id }, data: { nextAt: b.dueAt, status: "ACTIVE", stopReason: null, pendingDraft: Prisma.DbNull } }); await event("RESCHEDULED", (b.dueAt as Date).toISOString()); }
        await tx.followUpTask.update({ where: { id }, data: { dueAt: b.dueAt, status: "RESCHEDULED", remindedAt: null, escalatedAt: null, ...(b.note ? { remarks: b.note } : {}) } });
      } else if (b.action === "reassign") {
        await tx.followUpTask.update({ where: { id }, data: { assigneeId: b.assigneeId } }); if (s) { await tx.followUpSequence.update({ where: { id: s.id }, data: { ownerId: b.assigneeId } }); await event("REASSIGNED"); }
      } else if (!s) await tx.followUpTask.update({ where: { id }, data: b.action === "complete" || b.action === "skip" ? { status: "COMPLETED", completedAt: now, outcome: b.note ?? null } : { status: "CANCELLED", completedAt: now, outcome: b.note ?? null } });
      else if (b.action === "pause") { await tx.followUpSequence.update({ where: { id: s.id }, data: { status: "PAUSED", stopReason: b.note || "Paused by a person", nextAt: null, pendingDraft: Prisma.DbNull } }); await event("PAUSE", b.note); await this.plans.sync(tx, s.id); }
      else if (b.action === "resume") { const p = await this.plans.policy(s.tenantId, now, tx); const step = this.plans.stepOf(s); await tx.followUpSequence.update({ where: { id: s.id }, data: { status: "ACTIVE", stopReason: null, replySeenAt: now, nextAt: t.dueAt > now ? t.dueAt : step ? this.plans.due(s, step, now, p) : now } }); await event("RESUME", b.note); await this.plans.sync(tx, s.id); }
      else if (b.action === "cancel") await this.plans.close(tx, s, b.note || "Cancelled by a person", { byId: u.id });
      else await this.plans.advance(tx, s, { at: now, byId: u.id, outcome: b.note || (b.action === "skip" ? "Skipped" : "Done without an e-mail") });
    });
    if (b.action === "reassign" && b.assigneeId !== u.id) await this.notify.send([b.assigneeId as string], { category: "deadline", type: "followup.assigned", params: { ref: "", action: t.nextAction, from: u.name }, link: "/follow-up-center", tenantId: this.tid(u) });
    await log({ dueAt: b.dueAt, assigneeId: b.assigneeId }); return { ok: true };
  }

  // ------------------------------------------------------------------ figures

  /** Per person. Only messages a mail server accepted count as sent; "delivered" needs proof from the provider. */
  @RequireFeature("follow_ups", "view")
  @Get("performance")
  async performance(@CurrentUser() u: AuthUser, @Query() query: Record<string, string>) {
    const q = parse(z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }), query); const tz = (await this.plans.working(this.tid(u))).timezone, now = new Date(), today = localParts(now, tz).date;
    const day = (d: string, n = 0) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return zonedTime(x.toISOString().slice(0, 10), 0, 0, tz); };
    const from = day(q.from ?? today), to = day(q.to ?? today, 1), team = await this.team(u), people = u.level === "member" || !can(u, "follow_up_control") ? team.filter((p) => p.id === u.id) : team; const ids = people.map((p) => p.id);
    const [mails, waiting, tasks, replies] = await Promise.all([
      this.prisma.emailLog.findMany({ where: { tenantId: this.tid(u), sentById: { in: ids }, kind: { in: ["COMPOSED", "QUOTATION", "SCHEDULED_QUOTATION", "FOLLOW_UP"] }, OR: [{ sentAt: { gte: from, lt: to } }, { status: "FAILED", updatedAt: { gte: from, lt: to } }] }, select: { sentById: true, status: true, purpose: true, sentAt: true, deliveredAt: true, bouncedAt: true }, take: 200_000 }),
      this.prisma.emailLog.groupBy({ by: ["sentById", "status"], where: { tenantId: this.tid(u), sentById: { in: ids }, status: { in: ["DRAFT", "SCHEDULED", "QUEUED", "RETRYING", "SENDING"] } }, _count: true }),
      this.prisma.followUpTask.findMany({ where: { tenantId: this.tid(u), assigneeId: { in: ids }, OR: [{ status: { in: OPEN_TASK } }, { completedAt: { gte: from, lt: to } }] } }), this.prisma.bidRemark.findMany({ where: { tenantId: this.tid(u), kind: "CLIENT_FEEDBACK", createdAt: { gte: from, lt: to } }, select: { bidId: true } }),
    ]);
    const owners = new Map((await this.prisma.bid.findMany({ where: { id: { in: [...new Set(replies.map((r) => r.bidId))] } }, select: { id: true, ownerId: true } })).map((b) => [b.id, b.ownerId]));
    const rows = people.map((p) => {
      const m = mails.filter((x) => x.sentById === p.id), sent = m.filter((x) => x.sentAt), t = tasks.filter((x) => x.assigneeId === p.id).map((x) => followUpStatus(x, { now, timezone: tz })), w = (s: string[]) => waiting.filter((x) => x.sentById === p.id && s.includes(x.status)).reduce((n, x) => n + x._count, 0);
      return { id: p.id, name: p.name, team: p.workspace?.name ?? null, sent: sent.length, bid: sent.filter((x) => x.purpose && !["FOLLOW_UP", "GENERAL"].includes(x.purpose)).length, followUp: sent.filter((x) => x.purpose === "FOLLOW_UP").length, delivered: sent.filter((x) => x.deliveredAt).length, bounced: sent.filter((x) => x.bouncedAt).length, failed: m.filter((x) => x.status === "FAILED").length,
        responses: replies.filter((r) => owners.get(r.bidId) === p.id).length, scheduled: w(["SCHEDULED"]), waiting: w(["QUEUED", "RETRYING", "SENDING"]), drafts: w(["DRAFT"]), pending: t.filter((s) => ["SCHEDULED", "DUE_TODAY", "IN_PROGRESS"].includes(s)).length, overdue: t.filter((s) => s === "OVERDUE").length, completed: t.filter((s) => ["COMPLETED", "SENT", "AWAITING", "RESPONDED"].includes(s)).length };
    });
    const keys = ["sent", "bid", "followUp", "delivered", "bounced", "failed", "responses", "scheduled", "waiting", "drafts", "pending", "overdue", "completed"] as const;
    return { from, to, timezone: tz, rows: rows.sort((a, b) => b.sent - a.sent || a.name.localeCompare(b.name)), totals: Object.fromEntries(keys.map((k) => [k, rows.reduce((n, r) => n + r[k], 0)])) };
  }

  // ------------------------------------------------------------------ templates

  @RequireFeature("follow_up_templates", "view")
  @Get("templates")
  async templates(@CurrentUser() u: AuthUser) {
    const rows = await this.prisma.mailTemplate.findMany({ where: { tenantId: this.tid(u), category: "FOLLOW_UP", scope: "ORG", archivedAt: null }, orderBy: { name: "asc" } }); const manage = may(u, "follow_up_templates", "edit") || may(u, "follow_up_templates", "approve");
    const seen = (t: { active: boolean; sharedWith: string[]; teamIds: string[] }) => manage || (t.active && (u.level === "super" || t.sharedWith.includes(u.level)) && (!t.teamIds.length || !!(u.workspaceId && t.teamIds.includes(u.workspaceId))));
    const built = FOLLOW_UP_TEMPLATES.map((d) => { const c = rows.find((r) => r.key === d.key); return { id: c?.id ?? `default:${d.key}`, ref: d.key, key: d.key as string | null, name: c?.name ?? d.name, description: d.description, stage: c?.stage ?? (d.stage as string), subject: c?.subject ?? d.subject, html: c?.html ?? d.html, active: c?.active ?? true, builtIn: true, changed: !!c, sharedWith: c?.sharedWith ?? ["admin", "member"], teamIds: c?.teamIds ?? [], updatedAt: c?.updatedAt ?? null, designed: false }; });
    const own = rows.filter((r) => !r.key).map((r) => ({ id: r.id, ref: r.id, key: null, name: r.name, description: "", stage: r.stage ?? "BUSINESS", subject: r.subject, html: r.html, active: r.active, builtIn: false, changed: false, sharedWith: r.sharedWith, teamIds: r.teamIds, updatedAt: r.updatedAt, designed: !!r.doc || isCompleteMail(r.html) }));
    const teams = manage ? await this.prisma.workspace.findMany({ where: { tenantId: this.tid(u), archivedAt: null }, select: { id: true, name: true }, orderBy: { name: "asc" } }) : [];
    return { templates: [...built, ...own].filter(seen), stages: FOLLOW_UP_STAGES, placeholders: MAIL_PLACEHOLDERS.filter((p) => p.group !== "account" && p.group !== "meeting" && p.key !== "new_email"), teams, rights: { create: may(u, "follow_up_templates", "create"), edit: may(u, "follow_up_templates", "edit"), activate: may(u, "follow_up_templates", "approve"), remove: may(u, "follow_up_templates", "delete") } };
  }
  private check(subject: string, html: string) { const r = renderMailTemplate(subject, html, {}); if (r.unknown.length) throw new BadRequestException({ message: `Unknown variables: ${r.unknown.map((k) => `{{${k}}}`).join(", ")}. Use the list of variables.`, fields: [{ path: "html", message: "Unknown variable" }] }); }
  private async one(u: AuthUser, id: string) { const t = await this.prisma.mailTemplate.findFirst({ where: { id, tenantId: this.tid(u), category: "FOLLOW_UP", scope: "ORG" } }); if (!t) throw new NotFoundException("Template not found"); return t; }

  /** A new company template. With `key` it is the company's own wording of a ready-made one. */
  @RequireFeature("follow_up_templates", "view")
  @Post("templates")
  async addTemplate(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(templateSchema, body); if (!may(u, "follow_up_templates", b.key ? "edit" : "create")) throw new ForbiddenException(b.key ? "You have not been given the right to change templates" : "You have not been given the right to create templates");
    this.check(b.subject, b.html); if (!b.active && !may(u, "follow_up_templates", "approve")) throw new ForbiddenException("You have not been given the right to switch templates on or off");
    if (b.key) { if (!FOLLOW_UP_TEMPLATES.some((t) => t.key === b.key)) throw new BadRequestException("Unknown template"); if (await this.prisma.mailTemplate.findFirst({ where: { tenantId: this.tid(u), key: b.key, scope: "ORG" } })) throw new ConflictException("This template was already changed. Load the page again."); }
    const t = await this.prisma.mailTemplate.create({ data: { tenantId: this.tid(u), key: b.key ?? null, category: "FOLLOW_UP", stage: b.stage, name: b.name, subject: b.subject, html: sanitizeMailHtml(b.html), scope: "ORG", sharedWith: b.sharedWith, teamIds: b.teamIds, active: b.active, createdById: u.id } });
    await this.audit.log(u, "followup.template_created", { entityType: "MailTemplate", entityId: t.id, details: { name: t.name, key: t.key } }); return t;
  }
  @RequireFeature("follow_up_templates", "view")
  @Put("templates/:id")
  async saveTemplate(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const t = await this.one(u, id); const b = parse(templateSchema, body); if (t.doc || isCompleteMail(t.html)) throw new BadRequestException("This template has its own design. Change it in the Email Design Studio.");
    this.check(b.subject, b.html); const html = sanitizeMailHtml(b.html); const text = b.name !== t.name || b.subject !== t.subject || html !== t.html || b.stage !== t.stage || JSON.stringify([b.sharedWith, b.teamIds]) !== JSON.stringify([t.sharedWith, t.teamIds]);
    if (text && !may(u, "follow_up_templates", "edit")) throw new ForbiddenException("You have not been given the right to change templates"); if (b.active !== t.active && !may(u, "follow_up_templates", "approve")) throw new ForbiddenException("You have not been given the right to switch templates on or off");
    const saved = await this.prisma.mailTemplate.update({ where: { id }, data: { name: b.name, stage: b.stage, subject: b.subject, html, sharedWith: b.sharedWith, teamIds: b.teamIds, active: b.active, updatedById: u.id } });
    await this.audit.log(u, "followup.template_changed", { entityType: "MailTemplate", entityId: id, details: { name: b.name, active: b.active } }); return saved;
  }
  /** Deleting a changed ready-made template puts the original back. */
  @RequireFeature("follow_up_templates", "full")
  @Delete("templates/:id")
  @HttpCode(200)
  async removeTemplate(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const t = await this.one(u, id); const { data } = await this.plans.policy(this.tid(u));
    if (!t.key && [...data.stages, data.repeat, ...data.rules.flatMap((r) => r.then.stages ?? [])].some((s) => s.template === id)) throw new ConflictException("The follow-up policy uses this template. Choose another one there first.");
    await this.prisma.mailTemplate.delete({ where: { id } }); await this.audit.log(u, "followup.template_deleted", { entityType: "MailTemplate", entityId: id, details: { name: t.name, key: t.key } }); return { ok: true, restored: !!t.key };
  }
}
