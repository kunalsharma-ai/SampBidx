import { Injectable } from "@nestjs/common";
import { Prisma, type Plan } from "@prisma/client";
import { LIMITS, type LimitKey, type SiteData } from "@sampbidx/core";
import { createHash } from "node:crypto";
import { AccountService } from "../auth/account.service";
import { FreeSignupService } from "../auth/free-signup.service";
import { CatalogService } from "../common/catalog.service";
import { PrismaService } from "../common/prisma.service";
import { PLAN_PARTS, type Period, type PlansStatus } from "../common/public-plans";

/** Part of every company, whatever its plan (CatalogService.booked). */
export const ALWAYS = ["users", "permanent_delete", "company_setup"];
/** The limit of requests stays as the plan has it: nothing about RFQs leaves SampBidX this way. */
export const PLAN_LIMITS = LIMITS.filter((l) => l.key !== "rfqsPerMonth");
/** Every plan has these. */
export const NEEDED_LIMITS = ["users", "storageGb"];
const EVERY: Record<string, Period> = { MONTHLY: "month", QUARTERLY: "quarter", ANNUAL: "year" };
const words = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
export type PlanRow = Plan & { clients: number };

/**
 * The plans with what each contains and costs. The Master Samp Console, the website of SampBidX and the Sampledge website all
 * read this one description. Which plans the public sees, and which is recommended, stands in the website settings "pricing".
 */
@Injectable()
export class PlanCatalogueService {
  constructor(private prisma: PrismaService, private catalog: CatalogService, private free: FreeSignupService, private account: AccountService) {}

  /** What one client really pays, after the discount of the plan. */
  paid = (p: Pick<Plan, "price" | "discountPercent">) => new Prisma.Decimal(p.price).mul(new Prisma.Decimal(1).sub(new Prisma.Decimal(p.discountPercent).div(100))).toDecimalPlaces(2).toNumber();

  async view(pricing: SiteData, db: Prisma.TransactionClient = this.prisma) {
    const [rows, features, modules, auth, free] = await Promise.all([
      db.plan.findMany({ orderBy: [{ sortOrder: "asc" }, { price: "asc" }, { name: "asc" }, { id: "asc" }], include: { _count: { select: { tenants: true } } }, take: 200 }),
      this.catalog.features(), this.prisma.featureModule.findMany({ orderBy: { sortOrder: "asc" }, select: { key: true, name: true } }), this.account.settings(), this.free.plan(),
    ]);
    // The plan of new accounts is shown by itself while sign-up is open.
    const signup = pricing.showFree === true && auth.publicSignup && auth.autoApprove ? free?.id ?? null : null, open = new Set(rows.filter((p) => !p.forTenantId).map((p) => p.id));
    const chosen = words(pricing.plans).filter((id) => open.has(id)), shown = signup && open.has(signup) && !chosen.includes(signup) ? [signup, ...chosen] : chosen;
    // The public ones stand in the order of the website, in the places that public plans have among all.
    const next = [...shown], sorted = rows.map((p) => (shown.includes(p.id) ? rows.find((x) => x.id === next[0] && next.shift())! : p));
    const listed = modules.flatMap((m) => features.filter((f) => f.module === m.key && f.implemented && f.enabled && !f.locked && !f.key.startsWith("bid_360_")).map((f) => ({ key: f.key, label: f.name.slice(0, 160), text: f.description.slice(0, 300), group: m.name.slice(0, 80), always: ALWAYS.includes(f.key) })));
    const keys = new Set(listed.map((f) => f.key));
    const hidden = (p: Plan) => p.priceHidden || (pricing.prices !== true && p.id !== signup);
    const status: Omit<PlansStatus, "version"> = {
      parts: PLAN_PARTS, canAdd: true, subscriptions: { on: true, canSwitch: false }, priceAppliesTo: "all", contentsApplyTo: "all",
      pricing: { per: "", currencies: [], periods: ["month", "quarter", "year"], single: true, yearlyByMonth: false }, features: listed,
      limits: PLAN_LIMITS.map((l) => ({ key: l.key, label: l.label, unit: l.key === "storageGb" ? "GB" : "", min: l.key === "users" || l.key === "superAdmins" ? 1 : 0, max: null, unlimited: !NEEDED_LIMITS.includes(l.key) })),
      plans: sorted.map((p) => {
        const l = (p.limits ?? {}) as Partial<Record<LimitKey, number | null>>, amount = this.paid(p), every = EVERY[p.billingCycle] ?? (amount ? null : "month"), price = !hidden(p);
        return {
          id: p.id, name: p.name, text: p.description.slice(0, 500), prices: price && every ? [{ currency: p.currency, every, amount }] : [],
          priceText: p.priceText || (price && !every ? `${p.currency} ${amount} for ${p.customCycleDays ?? 30} days` : ""),
          features: p.features.filter((f) => keys.has(f)), limits: Object.fromEntries(PLAN_LIMITS.map((x) => [x.key, l[x.key] ?? null])), points: p.points,
          public: shown.includes(p.id), active: p.status === "ACTIVE", highlighted: pricing.highlight === p.id, subscribers: p._count.tenants, locked: p.forTenantId ? "Made for one client. It is changed in the SampBidX console." : null,
        };
      }),
    };
    return { status: { version: createHash("sha256").update(JSON.stringify(status)).digest("base64url").slice(0, 22), ...status } as PlansStatus, rows, signup, shown, trialDays: auth.trialEnabled ? auth.trialDays : 0 };
  }
}
