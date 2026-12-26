import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import type { Plan, Tenant } from "@prisma/client";
import { subscriptionMail, subscriptionMoment, subscriptionText, type SubscriptionAudience, type SubscriptionMoment, type SubscriptionRules, type SubscriptionView } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { backgroundJobs } from "../common/jobs";
import { isClosed } from "../common/organisation";
import { NotifyService } from "../notifications/notify.service";
import { EventsService } from "../realtime/events.service";
import { SystemMailer } from "../auth/mailer";
import { SubscriptionAccess } from "./access";

export const RENEWAL_SUBJECT = "Renewal request";
export const QUOTATION_SUBJECT = "Quotation request";
const webOrigin = () => process.env.WEB_ORIGIN ?? "http://localhost:3000";
const AUTO_ACTION: Record<SubscriptionMoment, string> = {
  reminder: "platform.subscription_reminder_sent", expired: "platform.subscription_grace_started", locked: "platform.subscription_locked", renewed: "platform.subscription_reopened",
};

export const audienceOf = (u: { role: string | null }): SubscriptionAudience => (u.role === "SUPER_ADMIN" ? "super" : u.role === "ADMIN" ? "admin" : "member");

/**
 * Runs the end of a subscription by itself: reminders, grace period, lock, and opening again after renewal.
 * Locking itself does not wait for this service: the sign-in guard works it out from the server clock on every request.
 */
@Injectable()
export class SubscriptionService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("Subscription");
  private timer: NodeJS.Timeout | null = null;
  private busy = false;
  constructor(private prisma: PrismaService, private audit: AuditService, private notify: NotifyService, private events: EventsService, private mailer: SystemMailer, private access: SubscriptionAccess) {}

  onModuleInit() {
    if (!backgroundJobs()) return;
    this.timer = setInterval(() => { this.tick().catch((e) => this.log.warn(String(e))); }, 60_000);
    setTimeout(() => { this.tick().catch((e) => this.log.warn(String(e))); }, 10_000);
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  /** Every client once. One client's failure never holds up the others. */
  async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      const ids = await this.prisma.tenant.findMany({ where: { status: { in: ["ACTIVE", "TRIAL"] } }, select: { id: true } });
      for (const { id } of ids) await this.process(id).catch((e) => this.log.warn(`client ${id}: ${String(e)}`));
    } finally { this.busy = false; }
  }

  /** Brings one client up to date: records a change of stage and announces it once. */
  async process(tenantId: string, o: { renewed?: boolean } = {}) {
    const t = await this.prisma.tenant.findUnique({ where: { id: tenantId }, include: { plan: true } });
    if (!t || isClosed(t.status)) return;
    await this.prisma.subscriptionState.createMany({ data: [{ tenantId }], skipDuplicates: true });
    const { state, rules, view } = await this.access.read(t);
    if (!state) return;
    const open = view.phase === "ACTIVE" || view.phase === "EXPIRING" || view.phase === "NONE";
    const wasOver = state.phase === "GRACE" || state.phase === "LOCKED";
    const renewed = open && (!!o.renewed || wasOver);
    const newPeriod = (state.endsAt?.getTime() ?? 0) !== (view.endsAt?.getTime() ?? 0);
    if (newPeriod || renewed || state.phase !== view.phase) {
      // Compare-and-set: when two workers get here together, only one of them announces the change.
      const won = await this.prisma.subscriptionState.updateMany({
        where: { tenantId, phase: state.phase, endsAt: state.endsAt, renewedAt: state.renewedAt },
        data: { phase: view.phase, endsAt: view.endsAt, ...(newPeriod ? { lockAt: null } : {}), ...(renewed ? { renewedAt: new Date() } : {}) },
      });
      if (!won.count) return;
      // SampConnect gets the new dates at its next look
      await this.prisma.sampConnectState.updateMany({ where: { tenantId }, data: { peopleCheckedAt: null } });
      if (renewed) await this.closeRenewalRequests(tenantId);
      await this.tell(tenantId);
    }
    if (renewed) return this.announce(t, "RENEWED", "renewed", rules, view);
    const moment = subscriptionMoment(view.phase);
    if (!moment) return;
    const manual = !newPeriod && state.lockAt ? `@${state.lockAt.toISOString()}` : "";
    await this.announce(t, moment === "reminder" ? `REMIND_${view.reminderDay}` : moment === "expired" ? "EXPIRED" : `LOCKED${manual}`, moment, rules, view);
  }

  /** Open pages of this client load their subscription again straight away. */
  async tell(tenantId: string) {
    const users = await this.prisma.user.findMany({ where: { tenantId, status: "ACTIVE" }, select: { id: true } });
    this.events.publish(users.map((u) => u.id), "subscription", {});
  }

  private async announce(t: Tenant & { plan: Plan | null }, stage: string, moment: SubscriptionMoment, rules: SubscriptionRules, view: SubscriptionView) {
    const key = { tenantId: t.id, endsAt: view.endsAt ?? new Date(0), stage };
    if (!(await this.prisma.subscriptionNotice.createMany({ data: [key], skipDuplicates: true })).count) return;
    try {
      const plan = t.plan?.name ?? "SampBidX";
      const detail = await this.deliver(t.id, {
        inApp: rules.inApp,
        email: (a) => rules.email && (a === "super" || moment !== "reminder" || rules.emailTeamReminders),
        write: (audience, userName) => {
          const text = subscriptionText(rules.wording[moment], audience, { company: t.name, plan, view });
          return { ...text, mail: subscriptionMail({ moment, audience, text, userName, company: t.name, plan, view, lockMode: rules.lockMode, url: `${webOrigin()}/login` }) };
        },
      });
      await this.prisma.subscriptionNotice.update({ where: { tenantId_endsAt_stage: key }, data: { detail } });
      await this.audit.log(null, AUTO_ACTION[moment], { tenantId: t.id, entityType: "tenant", entityId: t.id, details: { automatic: true, stage, endsAt: view.endsAt, locksAt: view.locksAt, ...detail } });
    } catch (e) {
      // Nothing was announced, so the next run tries again.
      await this.prisma.subscriptionNotice.deleteMany({ where: key });
      throw e;
    }
  }

  /** In-app notification and e-mail to everyone in the organisation, worded for each person's role. */
  async deliver(tenantId: string, o: { inApp: boolean; email: (a: SubscriptionAudience) => boolean; only?: SubscriptionAudience; write: (a: SubscriptionAudience, userName: string) => { title: string; body: string; mail: { subject: string; html: string; text: string } } }) {
    const users = await this.prisma.user.findMany({ where: { tenantId, status: "ACTIVE", activatedAt: { not: null } }, select: { id: true, email: true, name: true, role: true } });
    // These notices come from the platform, so its own mail server is used first; the client's is the fallback.
    const via = (await this.mailer.platformConfigured()) ? null : tenantId;
    const canMail = await this.mailer.canDeliver(via);
    let emails = 0, inApp = 0, failed = 0;
    for (const u of users) {
      const audience = audienceOf(u);
      if (o.only && audience !== o.only) continue;
      const { title, body, mail } = o.write(audience, u.name);
      try {
        if (o.inApp) { await this.notify.send([u.id], { category: "announcement", type: "subscription.notice", params: { title, body }, tenantId, priority: "high", email: false }); inApp++; }
        if (canMail && o.email(audience)) {
          const r = await this.mailer.send({ to: u.email, subject: mail.subject, html: mail.html, text: mail.text }, { tenantId: via, userId: u.id, queue: true });
          if (r.ok) emails++; else failed++;
        }
      } catch (e) { failed++; this.log.warn(`notice to one person of client ${tenantId} failed: ${String(e)}`); }
    }
    return { emails, inApp, failed, mailServer: canMail };
  }

  private async closeRenewalRequests(tenantId: string) {
    const open = await this.prisma.supportTicket.findMany({ where: { tenantId, category: "BILLING", subject: RENEWAL_SUBJECT, status: { notIn: ["RESOLVED", "CLOSED"] } }, select: { id: true, status: true, createdById: true } });
    for (const k of open) await this.prisma.supportTicket.update({ where: { id: k.id }, data: { status: "RESOLVED", resolvedAt: new Date(), lastMessageAt: new Date(), messages: { create: { authorId: k.createdById, fromConsole: true, body: `status:${k.status}->RESOLVED`, system: true } } } });
  }
}
