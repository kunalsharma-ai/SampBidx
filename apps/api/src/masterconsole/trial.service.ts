import { Injectable, Logger } from "@nestjs/common";
import { Prisma, type MasterTrialOffer, type Plan, type Tenant } from "@prisma/client";
import { isDisposableMail, LIMITS, resolveLimits, slugFor, TRIAL_DAYS_MAX, type LimitKey } from "@sampbidx/core";
import { ActivationService } from "../auth/activation.service";
import { FreeSignupService } from "../auth/free-signup.service";
import { SystemMailer } from "../auth/mailer";
import { openOrganisation } from "../auth/organisation-opener";
import { AuditService } from "../common/audit.service";
import { CatalogService } from "../common/catalog.service";
import type { AuthUser } from "../common/context";
import { PrismaService } from "../common/prisma.service";
import { z } from "../common/zod";
import { planLimits } from "../console/console.controller";
import { NotifyService } from "../notifications/notify.service";
import { IdentityService } from "../sampguard/identity.service";
import { SampGuardService } from "../sampguard/sampguard.service";
import { hash } from "./kit";

// The shapes of packages/contract/src/trial.ts in the SampConsole repository.
const key = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,99}$/);
export const trialSaveSchema = z.object({
  baseVersion: z.string().min(1).max(200),
  settings: z.object({ days: z.number().int("Enter whole days").min(1, "Enter at least 1 day").max(TRIAL_DAYS_MAX), plan: z.string().min(1).max(200).nullable(), features: z.record(key, z.boolean()), limits: z.record(key, z.number().nullable()) }),
});
export const trialStartSchema = z.object({
  id: z.string().min(8).max(150), company: z.string().trim().min(2).max(120), name: z.string().trim().min(1).max(120), email: z.string().trim().toLowerCase().max(254).email(),
  phone: z.string().trim().max(40).nullable(), country: z.string().regex(/^[A-Z]{2}$/).nullable(), source: z.string().max(120),
  /** The person has signed in with their Sampledge account, so they choose no password here. */
  identity: z.object({ issuer: z.string().min(1).max(300), sub: z.string().min(1).max(255) }).nullish(),
  /** The answers of the common registration form, by field. */
  answers: z.record(z.string().max(40), z.union([z.string().max(2000), z.boolean(), z.array(z.string().max(80)).max(100)])).default({}),
});
type Start = z.infer<typeof trialStartSchema>;
type Answer = { outcome: "started"; client: { id: string; name: string }; endsAt: string } | { outcome: "exists"; message?: string } | { outcome: "refused"; message: string };

const DAY = 86400_000, MAIL_WAIT_MS = 5000, INVITING_MS = 2 * 60_000;
/** Part of every company, whatever its plan (CatalogService.booked). */
const ALWAYS = ["users", "permanent_delete", "company_setup"];
/** The limit of requests stays as the plan has it: the Master Console shows nothing about RFQs. */
const AMOUNTS = LIMITS.filter((l) => l.key !== "rfqsPerMonth");
type Own = Partial<Record<LimitKey, number | null>>;
type Offer = Pick<MasterTrialOffer, "days" | "planId" | "extraFeatures" | "removedFeatures"> & { limits: Own };
type Db = Prisma.TransactionClient;
/** What SampBidX keeps of a company and its first person. The other answers stay with the Master Console. */
const kept = (a: Start["answers"]) => Object.fromEntries(["website", "state", "city", "designation"].flatMap((k) => { const v = a[k]; return typeof v === "string" && v.trim() ? [[k, v.trim().slice(0, 300)]] : []; }));
class Exists extends Error {}

/**
 * Free trials a visitor of the website asked for. The Master Console has confirmed the address. The trial opens through the same code
 * as an approved request, with its own length, plan, features and limits. Sign-ups and approvals of SampBidX itself are not touched.
 */
@Injectable()
export class MasterTrialService {
  private log = new Logger("MasterTrial");
  constructor(private prisma: PrismaService, private catalog: CatalogService, private free: FreeSignupService, private mailer: SystemMailer, private activation: ActivationService, private audit: AuditService, private notify: NotifyService, private sampguard: SampGuardService, private people: IdentityService) {}

  /** Until it is changed in the Master Console, a trial is like a free account of SampBidX. */
  private async offer(db: Db = this.prisma): Promise<Offer> {
    const o = await db.masterTrialOffer.findUnique({ where: { id: 1 } });
    if (o) return { ...o, limits: o.limits as Own };
    const rules = await this.free.rules();
    return { days: rules.trialDays, planId: (await this.free.plan(rules))?.id ?? null, extraFeatures: [], removedFeatures: [], limits: {} };
  }
  private plans = (db: Db = this.prisma) => db.plan.findMany({ where: { status: "ACTIVE", forTenantId: null }, orderBy: [{ price: "asc" }, { name: "asc" }], take: 100 });

  private async view(db: Db = this.prisma) {
    const [o, plans, all, modules, mail] = await Promise.all([this.offer(db), this.plans(db), this.catalog.features(), this.prisma.featureModule.findMany({ select: { key: true, name: true } }), this.mailer.canDeliver(null)]);
    const plan = plans.find((p) => p.id === o.planId) ?? null;
    // A company that does not exist yet, as it would be on its first day
    const t = { id: "", planId: plan?.id ?? null, plan, extraFeatures: o.extraFeatures, removedFeatures: o.removedFeatures } as unknown as Tenant & { plan: Plan | null };
    const booked = new Set(this.catalog.booked(t)), has = new Set(this.catalog.allocation(t)), names = new Map(modules.map((m) => [m.key, m.name]));
    const features = all.filter((f) => f.implemented && f.enabled).slice(0, 400).map((f) => ({
      key: f.key, label: f.name.slice(0, 160), group: names.get(f.module)?.slice(0, 80) ?? null, included: has.has(f.key),
      // Locked, part of every company, or decided by a rule of the control centre
      fixed: f.locked || ALWAYS.includes(f.key) || booked.has(f.key) !== has.has(f.key),
    }));
    const now = resolveLimits(plan?.limits as Own | undefined, o.limits), limits = AMOUNTS.map((l) => ({ key: l.key as string, label: l.key === "storageGb" ? "Storage, GB" : l.label, value: now[l.key], min: l.key === "users" || l.key === "superAdmins" ? 1 : 0, max: null, fixed: false }));
    const blocked = !plan ? "No plan is chosen for trials, or it is no longer active in SampBidX." : !mail ? "Email is not set up in SampBidX, so nobody would get the invitation." : null;
    const status = { version: hash([o.days, plan?.id ?? null, features, limits]), blocked, appliesTo: "new" as const, days: o.days, plan: plan?.id ?? null, plans: plans.map((p) => ({ value: p.id, label: p.name.slice(0, 160) })), features, limits };
    return { o, plan, plans, status };
  }
  async status() { return (await this.view()).status; }

  async save(u: AuthUser, { baseVersion, settings: s }: z.infer<typeof trialSaveSchema>) {
    const done = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('master-trial-offer'))`;
      const { o, plans, status: now } = await this.view(tx);
      if (now.version !== baseVersion) return { outcome: "conflict", message: "The free trial was changed in SampBidX meanwhile." };
      const fields: Record<string, string> = {}, plan = plans.find((p) => p.id === s.plan);
      if (!plan) fields.plan = "Choose an active plan";
      const extra = new Set(o.extraFeatures), removed = new Set(o.removedFeatures), own: Own = { ...o.limits };
      const standard = new Set(this.catalog.booked({ plan: plan ?? null, extraFeatures: [], removedFeatures: [] } as unknown as Tenant & { plan: Plan | null }));
      for (const [k, want] of Object.entries(s.features)) {
        const f = now.features.find((x) => x.key === k);
        if (!f) { fields[k] = "SampBidX has no such feature"; continue; }
        if (f.fixed) { if (f.included !== want) fields[k] = `${f.label} cannot be changed here`; continue; }
        extra.delete(k); removed.delete(k);
        if (want !== standard.has(k)) (want ? extra : removed).add(k);
      }
      // A feature without one it is built on would be included and still not work.
      const all = new Map((await this.catalog.features()).map((f) => [f.key, f])), next = new Set(this.catalog.booked({ plan: plan ?? null, extraFeatures: [...extra], removedFeatures: [...removed] } as unknown as Tenant & { plan: Plan | null }));
      for (const [k, want] of Object.entries(s.features)) {
        const missing = want && !fields[k] ? (all.get(k)?.dependsOn ?? []).filter((d) => !next.has(d)) : [];
        if (missing.length) fields[k] = `${all.get(k)!.name} needs ${missing.map((d) => all.get(d)?.name ?? d).join(", ")} as well`.slice(0, 300);
      }
      // The form sends every limit. One that was not touched follows the plan, also a newly chosen one.
      for (const [k, v] of Object.entries(s.limits)) {
        const l = now.limits.find((x) => x.key === k);
        if (!l) { fields[k] = "SampBidX has no such limit"; continue; }
        if (l.value === v) continue;
        const r = planLimits.partial().safeParse({ [k]: v });
        if (!r.success) fields[k] = v === null ? "Enter a number. This limit is always needed." : r.error.issues[0].message;
        else if (plan && resolveLimits(plan.limits as Own, {})[k as LimitKey] === v) delete own[k as LimitKey]; else own[k as LimitKey] = v;
      }
      if (Object.keys(fields).length) return { outcome: "refused", message: `${[...new Set(Object.values(fields))].join(". ")}.`.replace(/\.\.+/g, ".").slice(0, 1000), fields };
      const data = { days: s.days, planId: plan!.id, extraFeatures: [...extra], removedFeatures: [...removed], limits: own };
      await tx.masterTrialOffer.upsert({ where: { id: 1 }, create: { id: 1, ...data }, update: data });
      await new AuditService(tx as PrismaService).log(u, "platform.trial_offer_changed", { tenantId: null, entityType: "trial_offer", entityId: "1", before: o, after: data, details: { plan: plan!.name, days: s.days } });
      return { outcome: "applied" };
    });
    return { ...done, status: await this.status() };
  }

  async start(u: AuthUser, s: Start): Promise<Answer> {
    const before = await this.prisma.masterTrial.findUnique({ where: { id: s.id } });
    if (before?.result) return this.finish(u, s, before.result as Answer);
    const exists: Answer = { outcome: "exists", message: "An account with this email exists in SampBidX." };
    const taken = (db: Db) => db.user.findUnique({ where: { email: s.email }, select: { id: true } });
    if (await taken(this.prisma)) return exists;
    const who = s.identity ? await this.people.checkTrial(s.identity) : null;
    if (who && "exists" in who) return exists;
    if (who && "refused" in who) return { outcome: "refused", message: who.refused };
    const { o, plan, status } = await this.view();
    if (status.blocked || !plan) return { outcome: "refused", message: status.blocked ?? "No plan is chosen for trials." };
    if ((await this.free.rules()).blockDisposable && isDisposableMail(s.email)) return { outcome: "refused", message: "SampBidX does not accept temporary mailboxes." };

    for (let attempt = 0; ; attempt++) {
      try {
        const answer = await this.prisma.$transaction(async (tx): Promise<Answer> => {
          // A second request with the same id waits here until the first one has ended.
          const { count } = await tx.masterTrial.createMany({ data: [{ id: s.id }], skipDuplicates: true });
          if (!count) return (await tx.masterTrial.findUniqueOrThrow({ where: { id: s.id } })).result as Answer;
          if (await taken(tx)) throw new Exists();
          const base = slugFor(s.company); let slug = base;
          for (let n = 2; await tx.tenant.findUnique({ where: { slug }, select: { id: true } }); n++) slug = `${base}-${n}`;
          const start = new Date(), trialEndsAt = new Date(start.getTime() + o.days * DAY);
          const { tenant, user } = await openOrganisation(tx, { companyName: s.company, name: s.name, email: s.email, phone: s.phone, country: s.country, username: null, passwordHash: null, emailVerifiedAt: start, data: kept(s.answers), consents: {} }, { plan, slug, start, trialEndsAt, createdById: u.id });
          await tx.tenant.update({ where: { id: tenant.id }, data: { extraFeatures: o.extraFeatures, removedFeatures: o.removedFeatures, limitOverrides: o.limits } });
          if (who) await this.people.linkInTrial(tx, user.id, { issuer: who.issuer, sub: s.identity!.sub, email: s.email });
          const result: Answer = { outcome: "started", client: { id: tenant.id, name: tenant.name }, endsAt: trialEndsAt.toISOString() };
          await tx.masterTrial.update({ where: { id: s.id }, data: { tenantId: tenant.id, userId: user.id, result } });
          await new AuditService(tx as PrismaService).log(u, "platform.trial_started", { tenantId: tenant.id, entityType: "tenant", entityId: tenant.id, details: { name: tenant.name, plan: plan.name, admin: s.email, source: s.source, trialDays: o.days, trialEndsAt } });
          return result;
        });
        return this.finish(u, s, answer);
      } catch (e) {
        if (e instanceof Exists) return exists;
        // Two trials of the same moment can meet at a web address or an e-mail address. The next round sees the other one.
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002" && attempt < 4) continue;
        throw e;
      }
    }
  }

  /**
   * Sends the invitation of a started trial, once. The e-mail cannot be part of the transaction, so the trial notes that it is
   * still owed. When SampBidX stopped in between, the Master Console asks again with the same id and it goes out then.
   */
  private async finish(u: AuthUser, s: Start, answer: Answer): Promise<Answer> {
    if (answer.outcome !== "started") return answer;
    const mine = await this.prisma.masterTrial.updateMany({ where: { id: s.id, invitedAt: null, OR: [{ invitingSince: null }, { invitingSince: { lt: new Date(Date.now() - INVITING_MS) } }] }, data: { invitingSince: new Date() } });
    if (!mine.count) return answer;
    const t = await this.prisma.masterTrial.findUniqueOrThrow({ where: { id: s.id } }), user = await this.prisma.user.findUnique({ where: { id: t.userId ?? "" }, include: { tenant: { include: { plan: true } } } });
    const work = (async () => {
      const sent = user && (await this.prisma.activationLink.count({ where: { userId: user.id, emailLogId: { not: null } } }));
      if (user && !user.activatedAt && !sent) {
        await this.activation.invite(user.id, u);
        const quietly = (what: string, p: Promise<unknown>) => p.catch((e) => this.log.warn(`Trial ${s.id} ${what}: ${String(e)}`));
        const owners = await this.prisma.user.findMany({ where: { isPlatform: true, status: "ACTIVE" }, select: { id: true } });
        await quietly("console notification", this.notify.send(owners.map((o) => o.id), { tenantId: null, category: "announcement", type: "account.free_signup", params: { company: answer.client.name, plan: user.tenant?.plan?.name ?? "" }, link: `/console/clients/${answer.client.id}` }));
        await quietly("SampGuard event", this.sampguard.enqueue("sampbidx.account.created", { user_id: user.id, email: user.email, name: user.name, organisation: answer.client.name, workspace_level: "super", role: "SUPER_ADMIN", created_via: "website_trial" }));
      }
      await this.prisma.masterTrial.update({ where: { id: s.id }, data: { invitedAt: new Date() } });
    })().catch((e) => this.log.error(`The invitation of trial ${s.id} did not finish: ${String(e)}`));
    // A slow mail server must not hold up the answer. Sending carries on.
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([work, new Promise((ok) => { timer = setTimeout(ok, MAIL_WAIT_MS); })]).finally(() => clearTimeout(timer));
    return answer;
  }
}
