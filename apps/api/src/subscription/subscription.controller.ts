import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Param, Post, Put } from "@nestjs/common";
import type { Plan, Tenant } from "@prisma/client";
import { addMonthsUtc, DEFAULT_SUBSCRIPTION_RULES, escapeHtml, isSupportChatUrl, noticeMail, renewedEnd, TRIAL_DAYS_MAX, sanitizeSubscriptionOverrides, subscriptionMoment, subscriptionRules, subscriptionText } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { AllowWhenLocked, CurrentUser, Platform } from "../common/decorators";
import { type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { NotifyService } from "../notifications/notify.service";
import { SubscriptionAccess } from "./access";
import { SampConnectService } from "../sampconnect/sampconnect.service";
import { QUOTATION_SUBJECT, RENEWAL_SUBJECT, SubscriptionService } from "./subscription.service";

const DAY = 86400_000;
const CELEBRATE_DAYS = 7;

/** What a signed-in person of a client sees and can ask for. Works in every stage, also while locked. */
@AllowWhenLocked()
@Controller("subscription")
export class SubscriptionController {
  constructor(private prisma: PrismaService, private audit: AuditService, private access: SubscriptionAccess, private notify: NotifyService, private sampconnect: SampConnectService) {}

  @Get()
  async mine(@CurrentUser() u: AuthUser) {
    const now = new Date();
    if (!u.tenantId) return { phase: "NONE", serverNow: now };
    const [t, me, sys] = await Promise.all([
      this.prisma.tenant.findUniqueOrThrow({ where: { id: u.tenantId }, include: { plan: true } }),
      this.prisma.user.findUniqueOrThrow({ where: { id: u.id }, select: { createdAt: true } }),
      this.prisma.systemState.findUnique({ where: { id: 1 }, select: { settings: true } }),
    ]);
    const { state, rules, view } = await this.access.read(t, now);
    const audience = u.level as "super" | "admin" | "member";
    const plan = t.plan?.name ?? "SampBidX";
    const text = (m: Parameters<typeof subscriptionMoment>[0] | "RENEWED") => { const k = m === "RENEWED" ? "renewed" : subscriptionMoment(m); return k ? subscriptionText(rules.wording[k], audience, { company: t.name, plan, view }) : null; };
    const open = view.phase === "ACTIVE" || view.phase === "EXPIRING" || view.phase === "NONE";
    const renewedAt = open && state?.renewedAt && now.getTime() - state.renewedAt.getTime() < CELEBRATE_DAYS * DAY && me.createdAt < state.renewedAt ? state.renewedAt : null;
    const requests = u.level === "super" && !["ACTIVE", "NONE"].includes(view.phase)
      ? await this.prisma.supportTicket.findMany({ where: { tenantId: t.id, category: "BILLING", subject: { in: [RENEWAL_SUBJECT, QUOTATION_SUBJECT] }, status: { notIn: ["RESOLVED", "CLOSED"] } }, select: { id: true, number: true, subject: true } }) : [];
    const req = (s: string) => { const r = requests.find((x) => x.subject === s); return r ? { id: r.id, number: r.number } : null; };
    return {
      serverNow: now, ...view, audience, company: t.name, plan, trial: t.status === "TRIAL", lockMode: rules.lockMode, firstReminder: rules.reminderDays[0] ?? 30,
      text: text(view.phase), renewed: renewedAt ? { at: renewedAt, ...text("RENEWED") } : null,
      supportChatUrl: rules.supportChatUrl || null, supportEmail: (sys?.settings as { supportEmail?: string } | null)?.supportEmail || null, helpDesk: this.sampconnect.inSupport(u, await this.sampconnect.state(t.id)),
      renewal: req(RENEWAL_SUBJECT), quotation: req(QUOTATION_SUBJECT),
    };
  }

  /** One tap: Renew or Request quotation. Makes one request for the Console Admin; a second tap finds the same one. */
  @Post("request")
  @HttpCode(200)
  async request(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    if (u.level !== "super") throw new ForbiddenException("Only the Super Admin can do this. Ask your Super Admin.");
    const { kind } = parse(z.object({ kind: z.enum(["RENEWAL", "QUOTATION"]) }), body);
    const subject = kind === "RENEWAL" ? RENEWAL_SUBJECT : QUOTATION_SUBJECT;
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: u.tenantId as string }, include: { plan: true } });
    const { view } = await this.access.read(t);
    const end = view.endsAt?.toISOString().slice(0, 10) ?? "no end date";
    const r = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`subscription:${t.id}:${kind}`}))`;
      const open = await tx.supportTicket.findFirst({ where: { tenantId: t.id, category: "BILLING", subject, status: { notIn: ["RESOLVED", "CLOSED"] } } });
      if (open) return { ticket: open, created: false, text: "" };
      const text = kind === "RENEWAL" ? `${u.name} asks to renew the ${t.plan?.name ?? "current"} plan (ends ${end}).` : `${u.name} asks for a quotation to renew or change the ${t.plan?.name ?? "current"} plan (ends ${end}).`;
      return { ticket: await tx.supportTicket.create({ data: { tenantId: t.id, subject, category: "BILLING", priority: "HIGH", createdById: u.id, tenantReadAt: new Date(), messages: { create: { authorId: u.id, fromConsole: false, body: text } } } }), created: true, text };
    });
    if (r.created) {
      await this.audit.log(u, kind === "RENEWAL" ? "platform.subscription_renewal_requested" : "platform.subscription_quotation_requested", { entityType: "tenant", entityId: t.id, details: { ticket: r.ticket.number } });
      const console = await this.prisma.user.findMany({ where: { isPlatform: true, status: "ACTIVE" }, select: { id: true } });
      await this.notify.send(console.map((c) => c.id), { category: "support_message", type: "support.request", params: { number: r.ticket.number, tenant: t.name, subject }, link: "/console/subscriptions", tenantId: null, priority: "high" });
      this.sampconnect.sayInSupport(t.id, u.id, r.ticket.id, r.text);
    }
    return { id: r.ticket.id, number: r.ticket.number, created: r.created };
  }

  /** "Ask your Super Admin": one notification to the Super Admins per person and day. */
  @Post("ask")
  @HttpCode(200)
  async ask(@CurrentUser() u: AuthUser) {
    if (!u.tenantId || u.level === "super") throw new ForbiddenException("This is for Admins and Members");
    const already = await this.prisma.notification.findFirst({ where: { tenantId: u.tenantId, type: "subscription.asked", createdAt: { gt: new Date(Date.now() - DAY) }, params: { path: ["by"], equals: u.id } }, select: { id: true } });
    if (!already) await this.notify.send(await this.notify.superAdmins(u.tenantId), { category: "announcement", type: "subscription.asked", params: { by: u.id, name: u.name }, tenantId: u.tenantId, priority: "high" });
    return { ok: true, already: !!already };
  }
}

const wordingOne = z.object({ title: z.string().trim().max(120), superText: z.string().trim().max(500), teamText: z.string().trim().max(500) }).partial();
const rulesSchema = z.object({
  reminderDays: z.array(z.number().int().min(1, "Reminder days start at 1").max(365)).max(12, "Use at most 12 reminders"),
  graceDays: z.number().int().min(0, "Grace days cannot be negative").max(365),
  lockMode: z.enum(["READ_ONLY", "FULL"]),
  email: z.boolean(), inApp: z.boolean(), emailTeamReminders: z.boolean(),
  supportChatUrl: z.string().trim().max(500).refine((v) => v === "" || isSupportChatUrl(v), "Enter a full https:// address"),
  wording: z.object({ reminder: wordingOne, expired: wordingOne, locked: wordingOne, renewed: wordingOne }).partial(),
}).partial();
const reason = z.string().trim().max(500).optional();
/** The end date the Console Admin was looking at. Stops a second click, or a second person, from adding the same time twice. */
const seenEnd = z.coerce.date().nullable().optional();

/** Console Admin: rules, the list of clients, and overrides by hand. Every change is written to the audit log. */
@Platform()
@Controller("console/subscriptions")
export class ConsoleSubscriptionsController {
  constructor(private prisma: PrismaService, private audit: AuditService, private access: SubscriptionAccess, private svc: SubscriptionService) {}

  @Get()
  async list() {
    const now = new Date();
    const [tenants, states, platform, tickets, notices] = await Promise.all([
      this.prisma.tenant.findMany({ include: { plan: true }, orderBy: { name: "asc" } }),
      this.prisma.subscriptionState.findMany(),
      this.access.platformRules(),
      this.prisma.supportTicket.findMany({ where: { category: "BILLING", subject: { in: [RENEWAL_SUBJECT, QUOTATION_SUBJECT] }, status: { notIn: ["RESOLVED", "CLOSED"] } }, select: { id: true, tenantId: true, subject: true } }),
      this.prisma.subscriptionNotice.findMany({ orderBy: { at: "desc" }, distinct: ["tenantId"], select: { tenantId: true, stage: true, at: true, detail: true } }),
    ]);
    const st = new Map(states.map((s) => [s.tenantId, s]));
    const last = new Map(notices.map((n) => [n.tenantId, n]));
    const items = tenants.map((t) => {
      const s = st.get(t.id) ?? null;
      const { view, rules } = this.access.compute(t, s, platform, now);
      const n = last.get(t.id);
      return {
        id: t.id, name: t.name, status: t.status, plan: t.plan ? { name: t.plan.name, billingCycle: t.plan.billingCycle } : null, ...view, lockMode: rules.lockMode,
        nextEnd: t.plan ? renewedEnd({ endsAt: view.endsAt, now, billingCycle: t.plan.billingCycle, customCycleDays: t.plan.customCycleDays }) : null,
        overrides: sanitizeSubscriptionOverrides(s?.overrides), renewalTicket: tickets.find((k) => k.tenantId === t.id && k.subject === RENEWAL_SUBJECT)?.id ?? null, quotationTicket: tickets.find((k) => k.tenantId === t.id && k.subject === QUOTATION_SUBJECT)?.id ?? null,
        lastNotice: n && !(n.detail as { skipped?: string } | null)?.skipped ? { stage: n.stage.split("@")[0], at: n.at, detail: n.detail } : null,
      };
    });
    return { serverNow: now, rules: subscriptionRules(platform), defaults: DEFAULT_SUBSCRIPTION_RULES, items: items.sort((a, b) => (a.endsAt?.getTime() ?? Infinity) - (b.endsAt?.getTime() ?? Infinity)) };
  }

  @Get("log")
  async log() {
    const rows = await this.prisma.auditLog.findMany({ where: { action: { startsWith: "platform.subscription_" } }, orderBy: { at: "desc" }, take: 200 });
    const names = new Map((await this.prisma.tenant.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.tenantId).filter((x): x is string => !!x))] } }, select: { id: true, name: true } })).map((t) => [t.id, t.name]));
    return rows.map((r) => ({ id: r.id.toString(), action: r.action, by: r.actorEmail, client: r.tenantId ? names.get(r.tenantId) ?? "Removed client" : null, details: r.details, at: r.at }));
  }

  @Put("rules")
  async setRules(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const next = sanitizeSubscriptionOverrides(parse(rulesSchema, body));
    const s = await this.prisma.systemState.findUniqueOrThrow({ where: { id: 1 } });
    const before = subscriptionRules((s.settings as { subscription?: unknown }).subscription);
    await this.prisma.systemState.update({ where: { id: 1 }, data: { settings: { ...(s.settings as object), subscription: next } as object } });
    await this.audit.log(u, "platform.subscription_rules_updated", { tenantId: null, before, after: next });
    // New rules can lock or open clients at once.
    await this.svc.tick();
    return subscriptionRules(next);
  }

  /** A client's own rules. An empty object returns it to the defaults. */
  @Put(":id/rules")
  async setClientRules(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const t = await this.client(id);
    const next = sanitizeSubscriptionOverrides(parse(rulesSchema, body));
    const before = (await this.access.read(t)).state?.overrides ?? {};
    await this.prisma.subscriptionState.upsert({ where: { tenantId: id }, create: { tenantId: id, overrides: next as object }, update: { overrides: next as object } });
    await this.audit.log(u, "platform.subscription_client_rules_updated", { tenantId: id, entityType: "tenant", entityId: id, before, after: next });
    await this.changed(id);
    return next;
  }

  @Post(":id/extend")
  @HttpCode(200)
  async extend(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ days: z.number().int().min(1, "Enter at least 1 day").max(3650), seenEnd, reason }), body);
    const t = await this.client(id);
    const { view } = await this.access.read(t);
    if (!view.endsAt) throw new BadRequestException("This client has no end date, so there is nothing to extend");
    const to = new Date(Math.max(view.endsAt.getTime(), Date.now()) + b.days * DAY);
    await this.setEnd(t, view.endsAt, b.seenEnd, to, { extend: true });
    await this.audit.log(u, "platform.subscription_extended", { tenantId: id, entityType: "tenant", entityId: id, details: { days: b.days, reason: b.reason }, before: { endsAt: view.endsAt }, after: { endsAt: to } });
    await this.changed(id);
    return { endsAt: to };
  }

  /** Sets how long a trial still runs, counted from now: longer or shorter. */
  @Post(":id/trial")
  @HttpCode(200)
  async trial(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ days: z.number().int("Use whole days").min(1, "Enter at least 1 day").max(TRIAL_DAYS_MAX), seenEnd, reason }), body);
    const t = await this.client(id);
    if (t.status !== "TRIAL") throw new BadRequestException("This client is not on a trial");
    const { view } = await this.access.read(t);
    const to = new Date(Date.now() + b.days * DAY);
    await this.setEnd(t, view.endsAt, b.seenEnd, to, { extend: true });
    await this.audit.log(u, "platform.subscription_trial_changed", { tenantId: id, entityType: "tenant", entityId: id, details: { days: b.days, reason: b.reason }, before: { endsAt: view.endsAt }, after: { endsAt: to } });
    await this.changed(id);
    return { endsAt: to };
  }

  /** One more period of the plan, or up to a date the Console Admin picks. A trial becomes a paid subscription. */
  @Post(":id/renew")
  @HttpCode(200)
  async renew(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ until: z.coerce.date().optional(), seenEnd, reason }), body ?? {});
    const t = await this.client(id);
    const { view } = await this.access.read(t);
    if (!b.until && !t.plan) throw new BadRequestException("This client has no plan. Choose the new end date.");
    const now = new Date();
    const to = b.until ?? renewedEnd({ endsAt: view.endsAt, now, billingCycle: (t.plan as Plan).billingCycle, customCycleDays: (t.plan as Plan).customCycleDays });
    if (to <= now) throw new BadRequestException("Choose an end date in the future");
    if (to > addMonthsUtc(now, 240)) throw new BadRequestException("Choose an end date within 20 years");
    await this.setEnd(t, view.endsAt, b.seenEnd, to, { extend: false });
    await this.audit.log(u, "platform.subscription_renewed", { tenantId: id, entityType: "tenant", entityId: id, details: { plan: t.plan?.name, wasTrial: t.status === "TRIAL", reason: b.reason }, before: { endsAt: view.endsAt }, after: { endsAt: to } });
    await this.changed(id, { renewed: true });
    return { endsAt: to };
  }

  /** A request for a quotation was answered. A renewal request closes by itself with Renew. */
  @Post("requests/:id/done")
  @HttpCode(200)
  async done(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const k = await this.prisma.supportTicket.findFirst({ where: { id, category: "BILLING", subject: { in: [RENEWAL_SUBJECT, QUOTATION_SUBJECT] }, status: { notIn: ["RESOLVED", "CLOSED"] } } });
    if (!k) throw new NotFoundException("This request is already closed");
    await this.prisma.supportTicket.update({ where: { id }, data: { status: "RESOLVED", resolvedAt: new Date(), consoleReadAt: new Date(), messages: { create: { authorId: u.id, fromConsole: true, body: `status:${k.status}->RESOLVED`, system: true } } } });
    await this.audit.log(u, "platform.subscription_request_done", { tenantId: k.tenantId, entityType: "SupportTicket", entityId: id, details: { number: k.number, subject: k.subject } });
    await this.svc.tell(k.tenantId);
    return { ok: true };
  }

  /** Opens an ended subscription for a few days without changing its end date. */
  @Post(":id/unlock")
  @HttpCode(200)
  async unlock(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ days: z.number().int().min(1).max(365).default(7), reason }), body ?? {});
    return this.setLock(u, id, new Date(Date.now() + b.days * DAY), "platform.subscription_unlocked", { days: b.days, reason: b.reason });
  }

  /** Ends the grace period now. */
  @Post(":id/lock")
  @HttpCode(200)
  async lock(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ reason }), body ?? {});
    return this.setLock(u, id, new Date(), "platform.subscription_locked_by_hand", { reason: b.reason });
  }

  @Post(":id/message")
  @HttpCode(200)
  async message(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ title: z.string().trim().min(3, "Add a title").max(140), body: z.string().trim().min(1, "Write your message").max(2000), everyone: z.boolean().default(false) }), body);
    const t = await this.client(id);
    const sent = await this.svc.deliver(id, {
      inApp: true, email: () => true, only: b.everyone ? undefined : "super",
      write: (_a, name) => ({ title: b.title, body: b.body, mail: noticeMail(b.title, `<p>Hello ${escapeHtml(name)},</p><p>${escapeHtml(b.body).replace(/\n/g, "<br>")}</p>`, { art: "chat", tone: "blue", eyebrow: "Message from SampBidX" }) }),
    });
    await this.audit.log(u, "platform.subscription_message_sent", { tenantId: id, entityType: "tenant", entityId: id, details: { client: t.name, title: b.title, everyone: b.everyone, ...sent } });
    return sent;
  }

  private async client(id: string) {
    const t = await this.prisma.tenant.findUnique({ where: { id }, include: { plan: true } });
    if (!t) throw new NotFoundException("Client not found");
    return t;
  }

  private async setEnd(t: Tenant, current: Date | null, seen: Date | null | undefined, to: Date, o: { extend: boolean }) {
    const stale = () => new ConflictException("The end date of this client has just changed. Check the new date and try again.");
    if (seen !== undefined && (seen?.getTime() ?? 0) !== (current?.getTime() ?? 0)) throw stale();
    const trial = t.status === "TRIAL";
    const data = o.extend && trial
      ? { trialEndsAt: to, ...(t.validUntil && t.validUntil < to ? { validUntil: to } : {}) }
      : { validUntil: to, ...(trial ? { status: "ACTIVE" as const } : {}) };
    const r = await this.prisma.tenant.updateMany({ where: { id: t.id, validUntil: t.validUntil, trialEndsAt: t.trialEndsAt, status: t.status }, data });
    if (!r.count) throw stale();
  }

  private async setLock(u: AuthUser, id: string, lockAt: Date, action: string, details: Record<string, unknown>) {
    const t = await this.client(id);
    const { view } = await this.access.read(t);
    if (view.phase !== "GRACE" && view.phase !== "LOCKED") throw new BadRequestException("This subscription has not ended, so its workspaces are open");
    await this.prisma.subscriptionState.upsert({ where: { tenantId: id }, create: { tenantId: id, endsAt: view.endsAt, phase: view.phase, lockAt }, update: { endsAt: view.endsAt, lockAt } });
    await this.audit.log(u, action, { tenantId: id, entityType: "tenant", entityId: id, details, before: { phase: view.phase, locksAt: view.locksAt }, after: { locksAt: lockAt } });
    await this.changed(id);
    return { locksAt: lockAt };
  }

  private async changed(id: string, o: { renewed?: boolean } = {}) {
    await this.svc.process(id, o);
    await this.svc.tell(id);
  }
}
