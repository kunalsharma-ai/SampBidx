import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { Prisma, type Plan, type Tenant } from "@prisma/client";
import Decimal from "decimal.js";
import {
  accountChanges, accountStatus, countryByCode, DEFAULT_RULES, entitlements, LIMITS, LIMIT_KEYS, limitDef, meter, monthIn, setupProgress, subscriptionEnd, tatSettings, usageThresholds, USAGE_LEVELS,
  type AccountSnapshot, type FeatureLimits, type LimitKey, type Meter, type RegionalFormat, type SetupState, type SetupStep, type TatSettings, type UsageThresholds, type WorkingRules,
} from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { CatalogService } from "../common/catalog.service";
import { backgroundJobs } from "../common/jobs";
import { isClosed } from "../common/organisation";
import { NotifyService } from "../notifications/notify.service";
import { SubscriptionAccess } from "../subscription/access";
import { SubscriptionService } from "../subscription/subscription.service";
import { companyZone } from "./limits";

export type Org = Tenant & { plan: Plan | null };
type Db = PrismaService | Prisma.TransactionClient;
export interface ProfileData {
  coverUrl?: string; altPhone?: string; registrationNo?: string; industry?: string; description?: string; established?: number | null; companySize?: string; employees?: number | null;
  contactTitle?: string; repName?: string; repTitle?: string; repEmail?: string; repPhone?: string;
}
export interface Commercial { price?: string | null; currency?: string | null; note?: string; purchasedAt?: string | null }
export interface RegionalSettings extends Omit<RegionalFormat, "timeZone"> { country: string; dialCode: string; language: string; savedAt?: string }
export interface CompanySettings {
  defaultCurrency?: string; financialYearStart?: number; regional?: Partial<RegionalSettings>; scheduling?: Partial<WorkingRules>; tat?: Partial<TatSettings>;
  startPage?: Partial<Record<"super" | "admin" | "member", string>>; uploads?: { maxMb?: number; kinds?: string[] }; companyNotices?: { email?: boolean; admins?: boolean };
  bidOps?: { quoteDefaults?: { taxes?: unknown[] } };
}
interface Branding { displayName?: string; accent?: string; secondary?: string; tagline?: string; social?: { network: string; url: string }[]; logoUrl?: string; address?: string; email?: string; phone?: string; website?: string; taxId?: string }

const EVERY = 5 * 60_000;
const GB = 1024 ** 3;

/** Reads everything Company Setup shows, for the company itself and for the Console, and tells the Super Admins about changes and used-up limits. */
@Injectable()
export class CompanyService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("Company");
  private timer: NodeJS.Timeout | null = null;
  private busy = false;
  constructor(private prisma: PrismaService, private catalog: CatalogService, private notify: NotifyService, private access: SubscriptionAccess, private subscriptions: SubscriptionService) {}

  onModuleInit() {
    if (!backgroundJobs()) return;
    this.timer = setInterval(() => { this.tick().catch((e) => this.log.warn(String(e))); }, EVERY);
    setTimeout(() => { this.tick().catch((e) => this.log.warn(String(e))); }, 20_000);
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  org(id: string, db: Db = this.prisma): Promise<Org> { return db.tenant.findUniqueOrThrow({ where: { id }, include: { plan: true } }); }
  async row(tenantId: string, db: Db = this.prisma) {
    const r = await db.companyProfile.findUnique({ where: { tenantId } });
    return { data: (r?.data ?? {}) as ProfileData, setup: (r?.setup ?? {}) as SetupState, commercial: (r?.commercial ?? {}) as Commercial, announced: (r?.announced ?? null) as AccountSnapshot | null, updatedAt: r?.updatedAt ?? null };
  }
  /** Changes one part of the profile row, starting from what is stored at that moment. */
  async saveRow(tx: Prisma.TransactionClient, tenantId: string, part: "data" | "setup" | "commercial", change: object, by?: string) {
    await tx.companyProfile.createMany({ data: [{ tenantId }], skipDuplicates: true });
    await tx.$queryRaw`SELECT "tenantId" FROM "CompanyProfile" WHERE "tenantId" = ${tenantId} FOR UPDATE`;
    const had = (await tx.companyProfile.findUniqueOrThrow({ where: { tenantId } }))[part] as object;
    await tx.companyProfile.update({ where: { tenantId }, data: { [part]: { ...had, ...change } as Prisma.InputJsonValue, ...(by ? { updatedById: by } : {}) } });
  }
  /** Locks the organisation row and changes its settings, so that two people saving at once never undo each other. */
  async patchOrg(tx: Prisma.TransactionClient, tenantId: string, change: (t: Tenant) => Prisma.TenantUpdateInput) {
    await tx.$queryRaw`SELECT id FROM "Tenant" WHERE id = ${tenantId} FOR UPDATE`;
    return tx.tenant.update({ where: { id: tenantId }, data: change(await tx.tenant.findUniqueOrThrow({ where: { id: tenantId } })), include: { plan: true } });
  }

  // ------------------------------------------------------------------ usage
  async thresholds(): Promise<UsageThresholds> {
    const s = await this.prisma.systemState.findUnique({ where: { id: 1 }, select: { settings: true } });
    return usageThresholds((s?.settings as { usageAlerts?: unknown } | null)?.usageAlerts);
  }
  /** Files and log archives, the same sum the database checks before it takes another upload. */
  async storageBytes(tenantId: string): Promise<number> {
    const [f, a, c] = await Promise.all([this.prisma.attachment.aggregate({ where: { tenantId }, _sum: { size: true } }), this.prisma.logArchive.aggregate({ where: { tenantId }, _sum: { size: true } }), this.prisma.capture.aggregate({ where: { tenantId }, _sum: { size: true } })]);
    return (f._sum.size ?? 0) + (a._sum.size ?? 0) + (c._sum.size ?? 0);
  }
  /** Real numbers from the records of this company, measured against its limits. */
  async meters(t: Org, th?: UsageThresholds): Promise<Meter[]> {
    const tenantId = t.id; const limits = this.catalog.limitValues(t); const month = monthIn(new Date(), companyZone(t.settings) ?? "UTC");
    const [roles, companies, bytes, counters, alerts] = await Promise.all([
      this.prisma.user.groupBy({ by: ["role"], where: { tenantId, status: "ACTIVE" }, _count: true }),
      this.prisma.company.groupBy({ by: ["type"], where: { tenantId, archivedAt: null }, _count: true }),
      this.storageBytes(tenantId), this.prisma.usageCounter.findMany({ where: { tenantId, month } }), th ?? this.thresholds(),
    ]);
    const role = (r: string) => roles.find((x) => x.role === r)?._count ?? 0; const kind = (...k: string[]) => companies.filter((x) => k.includes(x.type)).reduce((n, x) => n + x._count, 0);
    const used: Record<LimitKey, number> = {
      users: roles.reduce((n, x) => n + x._count, 0), superAdmins: role("SUPER_ADMIN"), admins: role("ADMIN"), storageGb: bytes / GB, clients: kind("CLIENT", "BOTH"), vendors: kind("VENDOR", "BOTH"),
      ...(Object.fromEntries(LIMITS.filter((l) => l.kind === "month").map((l) => [l.key, counters.find((c) => c.key === l.key)?.used ?? 0])) as Pick<Record<LimitKey, number>, "rfqsPerMonth" | "uploadsPerMonth" | "reportsPerMonth" | "exportsPerMonth">),
    };
    return LIMIT_KEYS.map((k) => meter(k, used[k], limits[k], alerts));
  }
  /** The last months of what is counted monthly. */
  async usageTrend(tenantId: string) {
    const rows = await this.prisma.usageCounter.findMany({ where: { tenantId }, orderBy: { month: "desc" }, take: 48 });
    const months = [...new Set(rows.map((r) => r.month))].sort().slice(-12);
    return months.map((m) => ({ month: m, ...Object.fromEntries(LIMITS.filter((l) => l.kind === "month").map((l) => [l.key, rows.find((r) => r.month === m && r.key === l.key)?.used ?? 0])) }));
  }
  /** One download of a list. Refused when the month is used up. */
  async countExport(tenantId: string) { await this.prisma.$executeRaw`SELECT sbx_count(${tenantId}, 'exportsPerMonth', 1)`; }

  // ------------------------------------------------------------------ people
  /** Counts only. A person is in exactly one of active, pending, suspended, deactivated and archived. */
  async people(t: Org) {
    const rows = await this.prisma.user.findMany({ where: { tenantId: t.id, deletedAt: null }, select: { role: true, status: true, activatedAt: true, suspendedAt: true } });
    const state = (x: (typeof rows)[number]) => (x.status === "ARCHIVED" ? "archived" : x.status === "INACTIVE" ? (x.suspendedAt ? "suspended" : "deactivated") : x.activatedAt ? "active" : "pending") as "active" | "pending" | "suspended" | "deactivated" | "archived";
    const of = (list: typeof rows) => { const n = { active: 0, pending: 0, suspended: 0, deactivated: 0, archived: 0 }; for (const x of list) n[state(x)]++; return { ...n, inactive: n.suspended + n.deactivated, seats: n.active + n.pending, total: list.length - n.archived }; };
    const by = (r: string) => of(rows.filter((x) => x.role === r)); const limits = this.catalog.limitValues(t); const all = of(rows);
    const roles = { superAdmins: by("SUPER_ADMIN"), admins: by("ADMIN"), members: by("MEMBER") };
    const left = (limit: number | null, used: number) => (limit === null ? null : Math.max(0, limit - used)); const free = left(limits.users, all.seats) ?? 0;
    return {
      ...all, roles, codes: await this.prisma.invitation.count({ where: { tenantId: t.id, usedAt: null, revokedAt: null, expiresAt: { gt: new Date() } } }),
      limits: { users: limits.users, superAdmins: limits.superAdmins, admins: limits.admins },
      // A role can never have more room than the whole company
      free: { users: free, superAdmins: Math.min(free, left(limits.superAdmins, roles.superAdmins.seats) ?? free), admins: Math.min(free, left(limits.admins, roles.admins.seats) ?? free) },
      teams: await this.prisma.workspace.count({ where: { tenantId: t.id, archivedAt: null } }),
    };
  }

  // ------------------------------------------------------------------ plan
  /** What this company pays: its own agreement first, otherwise the plan with its discount. Null while no price is set. */
  priceOf(t: Org, c: Commercial): { amount: string; currency: string; own: boolean } | null {
    if (c.price) return { amount: new Decimal(c.price).toFixed(2), currency: c.currency || t.plan?.currency || "USD", own: true };
    return t.plan ? { amount: new Decimal(t.plan.price.toString()).mul(new Decimal(1).sub(new Decimal(t.plan.discountPercent.toString()).div(100))).toFixed(2), currency: t.plan.currency, own: false } : null;
  }
  async plan(t: Org, money: boolean) {
    const [{ commercial }, { view }, offers, payments, features] = await Promise.all([
      this.row(t.id), this.access.read(t), this.prisma.plan.findMany({ where: { status: "ACTIVE", OR: [{ listed: true, forTenantId: null }, { forTenantId: t.id }], id: { not: t.planId ?? undefined } }, orderBy: { price: "asc" } }),
      money ? this.prisma.subscriptionPayment.findMany({ where: { tenantId: t.id }, orderBy: [{ issuedAt: "desc" }, { createdAt: "desc" }] }) : [], this.catalog.features(),
    ]);
    const ends = subscriptionEnd(t); const names = new Map(features.map((f) => [f.key, f.name])); const mine = this.catalog.allocation(t); const has = new Set(mine);
    const name = (k: string) => names.get(k); const extra = t.extraFeatures.filter((k) => has.has(k) && !t.plan?.features.includes(k)).map(name).filter(Boolean);
    return {
      name: t.plan?.name ?? null, category: t.plan?.category ?? "", description: t.plan?.description ?? "", billingCycle: t.plan?.billingCycle ?? null, customCycleDays: t.plan?.customCycleDays ?? null,
      status: accountStatus(t, view.phase), phase: view.phase, trial: t.status === "TRIAL", purchasedAt: commercial.purchasedAt ?? t.createdAt, activatedAt: t.subscriptionStart, endsAt: ends, renewsAt: t.status === "TRIAL" ? null : t.validUntil,
      durationDays: ends ? Math.max(0, Math.round((+ends - +t.subscriptionStart) / 86400_000)) : null, locksAt: view.locksAt, benefits: mine.map(name).filter(Boolean), extra,
      limits: this.catalog.limitValues(t),
      ...(money ? { price: this.priceOf(t, commercial), listPrice: t.plan ? { amount: t.plan.price.toString(), currency: t.plan.currency, discountPercent: t.plan.discountPercent.toString() } : null, agreement: commercial.note ?? "", payments: payments.map(paymentView) } : {}),
      offers: offers.map((p) => ({ id: p.id, name: p.name, category: p.category, description: p.description, billingCycle: p.billingCycle, customCycleDays: p.customCycleDays, ...(money && !p.priceHidden && !p.priceText ? { price: new Decimal(p.price.toString()).mul(new Decimal(1).sub(new Decimal(p.discountPercent.toString()).div(100))).toFixed(2), currency: p.currency } : {}),
        limits: this.catalog.limitValues({ plan: p, limitOverrides: {} }), gains: p.features.filter((k) => !has.has(k)).map(name).filter(Boolean), loses: (t.plan?.features ?? []).filter((k) => !p.features.includes(k) && !t.extraFeatures.includes(k)).map(name).filter(Boolean) })),
    };
  }
  async entitlements(t: Org, meters?: Meter[]) {
    const [features, modules, offers] = await Promise.all([this.catalog.features(), this.prisma.featureModule.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }), this.prisma.plan.findMany({ where: { status: "ACTIVE", listed: true, forTenantId: null }, select: { name: true, features: true } })]);
    const items = entitlements({ features, planFeatures: t.plan?.features ?? [], extra: t.extraFeatures, removed: t.removedFeatures, allocated: this.catalog.allocation(t), limits: t.featureLimits as unknown as FeatureLimits, meters: meters ?? (await this.meters(t)), offers });
    // What every company has is part of the package, also when the plan does not list it.
    for (const e of items) if (e.state === "additional" && ["users", "permanent_delete", "company_setup"].includes(e.key)) e.state = "included";
    return { modules: modules.map((m) => ({ key: m.key, name: m.name, icon: m.icon })).filter((m) => items.some((i) => i.module === m.key)), items };
  }

  // ------------------------------------------------------------------ profile and regional settings
  async profile(t: Org) {
    const [{ data, updatedAt }, offices] = await Promise.all([this.row(t.id), this.prisma.companyOffice.findMany({ where: { tenantId: t.id, archivedAt: null }, orderBy: { createdAt: "asc" } })]);
    const b = t.branding as Branding; const order = ["REGISTERED", "OPERATIONAL", "BRANCH"]; const { coverUrl, ...rest } = data;
    const p = {
      name: t.name, slug: t.slug, displayName: b.displayName ?? "", tagline: b.tagline ?? "", logoUrl: b.logoUrl ?? "", coverUrl: coverUrl ?? "", accent: b.accent ?? "", secondary: b.secondary ?? "", social: b.social ?? [],
      website: b.website || t.website || "", email: b.email || t.contactEmail || "", phone: b.phone || t.phone || "", taxId: b.taxId || t.taxId || "", country: t.country ?? "", contactName: t.contactName ?? "", contactEmail: t.contactEmail ?? "", contactPhone: t.phone ?? "",
      altPhone: "", registrationNo: "", industry: "", description: "", established: null as number | null, companySize: "", employees: null as number | null, contactTitle: "", repName: "", repTitle: "", repEmail: "", repPhone: "", ...rest,
      address: b.address || t.address || "", offices: offices.sort((x, y) => order.indexOf(x.kind) - order.indexOf(y.kind)).map(({ tenantId: _t, archivedAt: _a, ...o }) => o), updatedAt,
    };
    const office = (k: string) => offices.some((o) => o.kind === k && o.address);
    const checks: [string, boolean][] = [["Company name", !!p.name], ["Logo", !!p.logoUrl], ["Banner", !!p.coverUrl], ["Website", !!p.website], ["Business e-mail", !!p.email], ["Contact number", !!p.phone], ["Registration number", !!p.registrationNo], ["Tax number", !!p.taxId], ["Registered office", office("REGISTERED") || !!p.address], ["Operational office", office("OPERATIONAL")],
      ["Country", !!p.country], ["Industry", !!p.industry], ["Description", !!p.description], ["Year established", !!p.established], ["Company size", !!p.companySize], ["Primary contact", !!p.contactName], ["Authorized representative", !!p.repName], ["Social profiles", p.social.length > 0]];
    const missing = checks.filter(([, ok]) => !ok).map(([k]) => k);
    return { ...p, completeness: { percent: Math.round(((checks.length - missing.length) / checks.length) * 100), missing } };
  }
  /** Regional settings live where the calendars, the turnaround time and the quotations already read them. */
  regional(t: Tenant) {
    const s = t.settings as CompanySettings; const r = s.regional ?? {}; const zone = companyZone(s); const work = tatSettings({ ...(s.scheduling?.timezone ? { timezone: s.scheduling.timezone } : {}), ...(s.tat ?? {}) });
    const sched = { ...DEFAULT_RULES, ...(s.scheduling ?? {}) }; const hour = (n: number) => `${String(n).padStart(2, "0")}:00`; const own = s.tat?.start ? work : null;
    return {
      configured: !!s.regional && !!zone, country: r.country ?? t.country ?? "", timeZone: zone ?? "", currency: s.defaultCurrency ?? "USD", dateFormat: r.dateFormat ?? "D MMM YYYY", timeFormat: r.timeFormat ?? "24", numberFormat: r.numberFormat ?? "en-US", weekStart: r.weekStart ?? 1, dialCode: r.dialCode ?? "", language: r.language ?? "",
      financialYearStart: Number(s.financialYearStart ?? 4) || 4, workingDays: own?.workingDays ?? sched.workingDays, start: own?.start ?? hour(sched.startHour), end: own?.end ?? hour(sched.endHour), holidays: [...new Set([...(s.scheduling?.holidays ?? []), ...(s.tat?.holidays ?? [])])].sort(), taxes: s.bidOps?.quoteDefaults?.taxes ?? [],
    };
  }

  // ------------------------------------------------------------------ setup
  async progress(t: Org) {
    const [p, { setup }] = [await this.profile(t), await this.row(t.id)]; const r = this.regional(t);
    const missing: Partial<Record<SetupStep, string[]>> = {
      company: [...(p.name ? [] : ["Company name"]), ...(p.country ? [] : ["Country"]), ...(p.email ? [] : ["Business e-mail"]), ...(p.contactName ? [] : ["Primary contact"])],
      regional: r.configured ? [] : ["Time zone and formats"],
    };
    return { ...setupProgress(setup, missing), hidden: !!setup.hidden, finishedAt: setup.finishedAt ?? null };
  }

  // ------------------------------------------------------------------ notices
  async snapshot(t: Org): Promise<AccountSnapshot> {
    const features = await this.catalog.featuresOf(t); const has = new Set(this.catalog.allocation(t));
    return { plan: t.plan?.name ?? null, status: t.status, features: features.filter((f) => has.has(f.key) && f.implemented && f.enabled && !f.locked && f.maxLevel !== "none").map((f) => f.key).sort(), limits: this.catalog.limitValues(t) };
  }
  private async audience(t: Tenant) {
    const c = (t.settings as CompanySettings).companyNotices ?? {};
    const ids = await this.notify.superAdmins(t.id);
    if (c.admins) ids.push(...(await this.prisma.user.findMany({ where: { tenantId: t.id, role: "ADMIN", status: "ACTIVE" }, select: { id: true } })).map((u) => u.id));
    return { ids, email: c.email !== false };
  }
  async tell(t: Tenant, type: string, params: Record<string, unknown>, o: { high?: boolean; link?: string; quiet?: boolean; superOnly?: boolean; not?: string } = {}) {
    const a = await this.audience(t); const ids = (o.superOnly ? await this.notify.superAdmins(t.id) : a.ids).filter((x) => x !== o.not);
    await this.notify.send(ids, { category: "company", type, params, link: o.link ?? "/company/notices", tenantId: t.id, priority: o.high ? "high" : "normal", ...(a.email && !o.quiet ? {} : { email: false }) });
  }

  /** Compares the account with what was last told and announces the difference. The first look only takes note. */
  async announce(tenantId: string) {
    const t = await this.org(tenantId); const now = await this.snapshot(t);
    const before = await this.prisma.$transaction(async (tx) => {
      await tx.companyProfile.createMany({ data: [{ tenantId }], skipDuplicates: true });
      const [r] = await tx.$queryRaw<{ announced: AccountSnapshot | null }[]>`SELECT announced FROM "CompanyProfile" WHERE "tenantId" = ${tenantId} FOR UPDATE`;
      await tx.companyProfile.update({ where: { tenantId }, data: { announced: now as unknown as Prisma.InputJsonValue } });
      return r.announced;
    });
    if (!before) return;
    const c = accountChanges(before, now); const lib = new Map((await this.catalog.features()).map((f) => [f.key, f.name])); const names = (k: string[]) => k.map((x) => lib.get(x) ?? x);
    if (!c.plan && !c.status && !c.granted.length && !c.revoked.length && !c.limits.length) return;
    // A closed company has nobody to tell; its people learn it at the sign-in.
    if (!isClosed(t.status)) {
      if (c.plan) await this.tell(t, "company.plan_changed", { from: c.plan.from ?? "none", to: c.plan.to ?? "none" }, { high: true, link: "/company/plan" });
      if (c.status) await this.tell(t, "company.status_changed", { from: c.status.from, to: c.status.to }, { high: true, link: "/company/plan" });
      const list = (k: string[]) => { const n = names(k); return n.length > 4 ? `${n.slice(0, 4).join(", ")} +${n.length - 4}` : n.join(", "); };
      if (c.granted.length) await this.tell(t, "company.features_added", { names: list(c.granted), count: c.granted.length }, { link: "/company/features" });
      if (c.revoked.length) await this.tell(t, "company.features_removed", { names: list(c.revoked), count: c.revoked.length }, { high: true, link: "/company/features" });
      if (c.limits.length) await this.tell(t, "company.limits_changed", { list: c.limits.map((l) => `${limitDef(l.key)!.label}: ${l.to ?? "no limit"}`).join(", ") }, { link: "/company/usage" });
    }
    await this.subscriptions.tell(tenantId);
  }

  /** One notice per limit and level. Going below the first threshold again starts from the beginning. */
  async watchUsage(tenantId: string, th?: UsageThresholds) {
    const t = await this.org(tenantId); const zone = companyZone(t.settings) ?? "UTC";
    for (const m of await this.meters(t, th)) {
      const monthly = limitDef(m.key)!.kind === "month"; const id = { tenantId, key: m.key, period: monthly ? monthIn(new Date(), zone) : "now" };
      if (m.level === "ok") { await this.prisma.usageNotice.deleteMany({ where: id }); continue; }
      const had = await this.prisma.usageNotice.findUnique({ where: { tenantId_key_period: id } });
      if (had && USAGE_LEVELS.indexOf(had.level as Meter["level"]) >= USAGE_LEVELS.indexOf(m.level)) continue;
      const won = had ? (await this.prisma.usageNotice.updateMany({ where: { ...id, level: had.level }, data: { level: m.level, createdAt: new Date() } })).count : (await this.prisma.usageNotice.createMany({ data: [{ ...id, level: m.level }], skipDuplicates: true })).count;
      if (!won) continue;
      const show = (n: number) => (m.key === "storageGb" ? Math.round(n * 100) / 100 : n);
      await this.tell(t, m.level === "reached" ? "company.limit_reached" : "company.usage", { key: m.key, label: limitDef(m.key)!.label, used: show(m.used), limit: m.limit, percent: Math.floor(m.percent ?? 0), level: m.level }, { high: m.level !== "info", quiet: m.level === "info", link: "/company/usage" });
    }
  }

  async refresh(tenantId: string) { await this.announce(tenantId); await this.watchUsage(tenantId); }
  async tick() {
    if (this.busy) return; this.busy = true;
    try {
      const th = await this.thresholds();
      for (const { id } of await this.prisma.tenant.findMany({ where: { status: { in: ["ACTIVE", "TRIAL"] } }, select: { id: true } })) await this.announce(id).then(() => this.watchUsage(id, th)).catch((e) => this.log.warn(`company ${id}: ${String(e)}`));
    } finally { this.busy = false; }
  }
}

export const paymentView = (p: Prisma.SubscriptionPaymentGetPayload<object>) => ({
  id: p.id, number: p.number, planName: p.planName, description: p.description, periodFrom: p.periodFrom, periodTo: p.periodTo, amount: p.amount.toFixed(2), taxLabel: p.taxLabel, taxAmount: p.taxAmount.toFixed(2), total: p.total.toFixed(2),
  currency: p.currency, status: p.status, issuedAt: p.issuedAt, dueAt: p.dueAt, paidAt: p.paidAt, method: p.method, reference: p.reference,
});
export const officeLine = (o: { address: string; city: string | null; state: string | null; postal: string | null; country: string | null }) => [o.address, [o.postal, o.city].filter(Boolean).join(" "), o.state, o.country ? countryByCode(o.country)?.name ?? o.country : null].filter(Boolean).join(", ");
