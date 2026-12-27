import { ConflictException, Injectable, Logger } from "@nestjs/common";
import type { Plan, Registration, Tenant, User } from "@prisma/client";
import { FREE_PLAN_FEATURES, FREE_PLAN_LIMITS, FREE_PLAN_NAME, freeSignupRules, slugFor, type FreeSignupRules } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { SubscriptionAccess } from "../subscription/access";
import { SubscriptionService } from "../subscription/subscription.service";
import { ActivationService, ROLE_NAME } from "./activation.service";
import { openOrganisation } from "./organisation-opener";
import { SystemMailer } from "./mailer";

const DAY = 86400_000;
/** The page never waits longer than this for the mail server. Delivery carries on, and the log shows how it ended. */
const MAIL_WAIT_MS = 5000;
const webOrigin = () => process.env.WEB_ORIGIN ?? "http://localhost:3000";
const day = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export type WelcomeState = "accepted" | "waiting" | "failed";
export interface OpenedAccount { tenant: Tenant; user: User; plan: Plan }

/** Free accounts: a verified sign-up becomes an organisation on the Free plan with a trial, without anyone in the Console doing anything. */
@Injectable()
export class FreeSignupService {
  private log = new Logger("FreeSignup");
  constructor(private prisma: PrismaService, private audit: AuditService, private mailer: SystemMailer, private activation: ActivationService, private subscriptions: SubscriptionService, private access: SubscriptionAccess) {}

  async rules(): Promise<FreeSignupRules> {
    const s = await this.prisma.systemState.findUnique({ where: { id: 1 } });
    return freeSignupRules((s?.settings as { auth?: unknown } | null)?.auth);
  }

  /** The plan new accounts get, or null while the Console has it switched off or archived. */
  async plan(rules?: FreeSignupRules): Promise<Plan | null> {
    const id = (rules ?? (await this.rules())).freePlanId;
    const p = id ? await this.prisma.plan.findUnique({ where: { id } }) : null;
    return p?.status === "ACTIVE" && !p.forTenantId ? p : null;
  }

  /** Once per installation: takes the existing plan named "Free", or creates one. Later the Console decides; an archived plan is not made again. */
  async ensurePlan() {
    if ((await this.rules()).freePlanId) return;
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('free-plan'))`;
      const s = await tx.systemState.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} });
      const settings = (s.settings ?? {}) as { auth?: { freePlanId?: string } };
      if (settings.auth?.freePlanId) return;
      const plan = (await tx.plan.findFirst({ where: { name: { equals: FREE_PLAN_NAME, mode: "insensitive" }, price: 0, status: "ACTIVE", forTenantId: null }, orderBy: { createdAt: "asc" } }))
        ?? (await tx.plan.create({ data: { name: FREE_PLAN_NAME, description: "For new organisations that sign up by themselves.", price: 0, features: FREE_PLAN_FEATURES, limits: FREE_PLAN_LIMITS } }));
      await tx.systemState.update({ where: { id: 1 }, data: { settings: { ...settings, auth: { ...settings.auth, freePlanId: plan.id } } as object } });
    });
  }

  /**
   * Opens the organisation of a registration whose e-mail address was just confirmed. All or nothing: claiming the
   * registration, organisation, owner, plan and trial are one transaction, and only one request can claim it.
   */
  async open(reg: Registration, ip?: string): Promise<OpenedAccount> {
    const rules = await this.rules();
    const plan = await this.plan(rules);
    if (!plan) throw new Error("The Free plan is not active. Choose a plan for free accounts under Sign-in and sign-up.");
    for (let attempt = 0; ; attempt++) {
      try {
        const r = await this.prisma.$transaction(async (tx) => {
          const start = new Date();
          const claimed = await tx.registration.updateMany({ where: { id: reg.id, status: "PENDING_VERIFICATION" }, data: { status: "APPROVED", emailVerifiedAt: start, decidedAt: start, decisionNote: "Opened automatically after the e-mail address was confirmed" } });
          if (!claimed.count) throw new ConflictException("This sign-up has already finished. Sign in with the password you chose.");
          if (await tx.user.findUnique({ where: { email: reg.email }, select: { id: true } })) throw new ConflictException("An account already uses this email. Sign in, or use Forgot password.");
          // Someone else may have taken the username or the address since the form was sent. A free variant is better than a lost sign-up.
          let username = reg.username;
          for (let n = 2; username && (await tx.user.findUnique({ where: { username }, select: { id: true } })); n++) username = `${reg.username!.slice(0, 28)}${n}`;
          const base = slugFor(reg.companyName || reg.name); let slug = base;
          for (let n = 2; await tx.tenant.findUnique({ where: { slug }, select: { id: true } }); n++) slug = `${base}-${n}`;
          const trialEndsAt = rules.trialEnabled ? new Date(start.getTime() + rules.trialDays * DAY) : null;
          const o = await openOrganisation(tx, { ...reg, emailVerifiedAt: start }, { plan, slug, start, trialEndsAt, username, createdById: null });
          await tx.registration.update({ where: { id: reg.id }, data: { tenantId: o.tenant.id, userId: o.user.id, username, passwordHash: null } });
          return o;
        });
        await this.audit.log(null, "platform.client_self_registered", { tenantId: r.tenant.id, entityType: "tenant", entityId: r.tenant.id, ip, details: { ref: reg.ref, name: r.tenant.name, plan: plan.name, email: reg.email, trialDays: rules.trialEnabled ? rules.trialDays : null, trialEndsAt: r.tenant.trialEndsAt } });
        await this.quietStart(r.tenant).catch((e) => this.log.warn(`Subscription state of ${r.tenant.id}: ${String(e)}`));
        return { ...r, plan };
      } catch (e) {
        // Two sign-ups of the same moment can still meet at a unique name; the next round picks another one.
        if ((e as { code?: string }).code === "P2002" && attempt < 4) continue;
        throw e;
      }
    }
  }

  /** The welcome e-mail already names the end of the trial, so the reminder that would be due on the first day is left out. */
  private async quietStart(t: Tenant) {
    const { view } = await this.access.read(t);
    if (view.endsAt && view.reminderDay) await this.prisma.subscriptionNotice.createMany({ data: [{ tenantId: t.id, endsAt: view.endsAt, stage: `REMIND_${view.reminderDay}`, detail: { skipped: "The welcome e-mail named the end date" } }], skipDuplicates: true });
    await this.subscriptions.process(t.id);
  }

  /** The welcome e-mail: username, workspace, plan, trial dates and a single-use link to choose another password. Never a password. */
  async welcome(userId: string, actor: { id: string; email: string; tenantId: string | null } | null = null): Promise<{ state: WelcomeState; error: string | null }> {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, include: { tenant: { include: { plan: true } } } });
    const t = u.tenant!;
    const { link, token } = await this.activation.issue(u.id, "RESET", actor?.id ?? null, { resend: true });
    const s = await this.prisma.systemState.findUnique({ where: { id: 1 } });
    const support = (s?.settings as { supportEmail?: string } | null)?.supportEmail;
    const trial = t.status === "TRIAL" && t.trialEndsAt ? t.trialEndsAt : null;
    const days = trial ? Math.max(1, Math.round((trial.getTime() - t.subscriptionStart.getTime()) / DAY)) : 0;
    const sending = this.mailer.sendTemplate("WELCOME_FREE", u.email, {
      user_name: u.name, user_email: u.email, username: u.username ?? u.email, company_name: t.name, role_name: `${ROLE_NAME[u.role ?? "MEMBER"]}, owner of this workspace`, plan_name: t.plan?.name ?? FREE_PLAN_NAME,
      login_url: `${webOrigin()}/login`, workspace_url: `${webOrigin()}/w/${t.slug}`, trial_days: trial ? `${days} ${days === 1 ? "day" : "days"}` : undefined, trial_start: trial ? day(t.subscriptionStart) : undefined, trial_end: trial ? day(trial) : undefined,
      activation_url: `${webOrigin()}/activate?token=${encodeURIComponent(token)}`, expires_on: `${day(link.expiresAt)}, ${link.expiresAt.toISOString().slice(11, 16)} UTC`, support_contact: support ? `SampBidX support (${support})` : "the SampBidX team by replying to this e-mail",
    }, { tenantId: t.id, userId: u.id, platform: true }).catch((e) => { this.log.error(`Welcome e-mail for ${u.id}: ${String(e)}`); return { ok: false, error: "The e-mail could not be prepared", queued: false, logId: undefined }; }).then(async (r) => {
      if (r.logId) await this.prisma.activationLink.update({ where: { id: link.id }, data: { emailLogId: r.logId } });
      await this.audit.log(actor, r.ok && !r.queued ? "platform.welcome_email_accepted" : r.queued ? "platform.welcome_email_waiting" : "platform.welcome_email_failed", { tenantId: t.id, entityType: "user", entityId: u.id, details: { email: u.email, error: r.error } });
      return { state: (r.ok ? (r.queued ? "waiting" : "accepted") : "failed") as WelcomeState, error: r.error ?? null };
    });
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<{ state: WelcomeState; error: null }>((res) => { timer = setTimeout(() => res({ state: "waiting", error: null }), MAIL_WAIT_MS); });
    return Promise.race([sending.catch((e) => { this.log.error(String(e)); return { state: "failed" as const, error: "The result could not be stored" }; }), late]).finally(() => clearTimeout(timer));
  }
}
