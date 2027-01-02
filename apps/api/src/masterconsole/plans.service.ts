import { HttpException, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { SiteData } from "@sampbidx/core";
import { AuditService } from "../common/audit.service";
import { CatalogService } from "../common/catalog.service";
import type { AuthUser } from "../common/context";
import { PrismaService } from "../common/prisma.service";
import type { PlanStatus } from "../common/public-plans";
import { z } from "../common/zod";
import { ConsoleController } from "../console/console.controller";
import { ALWAYS, NEEDED_LIMITS, PlanCatalogueService } from "../site/plan-catalogue.service";
import { SiteService } from "../site/site.service";
import { reasonOf } from "./kit";

// The shapes of packages/contract/src/plans.ts in the SampConsole repository.
const amount = z.number({ message: "Enter a number" }).min(0, "Enter 0 or more").max(1_000_000_000).refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, "Use two decimals at most");
const edit = z.object({
  name: z.string().trim().min(1, "Enter a name").max(80), text: z.string().trim().max(500), priceText: z.string().trim().max(80),
  prices: z.array(z.object({ currency: z.string().regex(/^[A-Z]{3}$/, "Enter three letters, such as INR"), every: z.enum(["month", "quarter", "year"]), amount })).max(60),
  features: z.array(z.string().max(100)).max(600), limits: z.record(z.string().max(100), z.number().nullable()), points: z.array(z.string().trim().min(1).max(160)).max(30),
  public: z.boolean(), active: z.boolean(), highlighted: z.boolean(),
}).partial();
type Edit = z.infer<typeof edit>;
const id = z.string().min(1).max(200);
export const plansSaveSchema = z.object({ baseVersion: id, change: z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("add"), plan: edit.required({ name: true }) }), z.object({ kind: z.literal("change"), id, plan: edit }),
  z.object({ kind: z.literal("subscriptions"), on: z.boolean() }), z.object({ kind: z.literal("order"), ids: z.array(id).max(200) }),
]) });
const CYCLE = { month: "MONTHLY", quarter: "QUARTERLY", year: "ANNUAL" };
/** What the Console calls these parts of a plan. */
const PART: Record<string, string> = { description: "text", price: "prices", currency: "prices", billingCycle: "prices" };
class Refused extends Error { constructor(message: string, readonly fields?: Record<string, string>) { super(message); } }
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Plans, features and prices, managed from the Master Samp Console. A plan is written by the code behind "Plans" in the Console
 * Admin, so limits and features are really enforced. Which plans are public is the website setting the Console Admin edits as well.
 */
@Injectable()
export class MasterPlansService {
  constructor(private prisma: PrismaService, private catalogue: PlanCatalogueService, private catalog: CatalogService, private site: SiteService, private console: ConsoleController) {}

  async status() { return (await this.catalogue.view((await this.site.settings()).pricing)).status; }

  async save(u: AuthUser, { baseVersion, change: c }: z.infer<typeof plansSaveSchema>) {
    let after: (() => Promise<void>) | undefined;
    try {
      const conflict = await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('plan-catalogue'))`;
        const pricing = (await this.site.settings()).pricing, { status: now, shown, signup } = await this.catalogue.view(pricing, tx);
        if (now.version !== baseVersion) return true;
        if (c.kind === "subscriptions") throw new Refused("SampBidX always works with subscriptions.");
        if (c.kind === "order") {
          if (!same([...c.ids].sort(), now.plans.map((p) => p.id).sort())) throw new Refused("The new order must contain every plan once.");
          for (const [i, x] of c.ids.entries()) await tx.plan.update({ where: { id: x }, data: { sortOrder: i + 1 } });
          await new AuditService(tx as PrismaService).log(u, "platform.plans_ordered", { tenantId: null, entityType: "plan", details: { order: c.ids.map((x) => now.plans.find((p) => p.id === x)!.name) } });
          await this.website(tx, u, pricing, { plans: c.ids.filter((x) => shown.includes(x)) });
          return false;
        }
        const had = c.kind === "change" ? now.plans.find((p) => p.id === c.id) : undefined;
        if (c.kind === "change" && !had) throw new Refused("This plan no longer exists in SampBidX.");
        if (had?.locked) throw new Refused(had.locked);
        // The form may send parts nobody touched. Only what differs is written.
        const want = Object.fromEntries(Object.entries(c.plan).filter(([k, v]) => !had || !same(v, had[k as keyof PlanStatus]))) as Edit;
        const data = await this.data(tx, want, had, now);
        let planId = had?.id;
        if (!had) planId = (await this.console.addPlan(tx, u, { ...data, sortOrder: Math.max(0, ...(await tx.plan.findMany({ select: { sortOrder: true } })).map((p) => p.sortOrder)) + 1 })).id;
        else if (Object.keys(data).length) after = (await this.console.changePlan(tx, u, had.id, data)).after;
        if (!had && want.active === false) await tx.plan.update({ where: { id: planId }, data: { status: "INACTIVE" } });

        const site: SiteData = {};
        const plans = want.public === true ? [...shown, planId!] : want.public === false ? shown.filter((x) => x !== planId) : null;
        if (plans) { site.plans = plans; if (want.public === false && planId === signup) site.showFree = false; }
        if (want.highlighted !== undefined) site.highlight = want.highlighted ? planId! : "";
        // The website kept every price to itself so far. This one is meant to be seen; the others stay hidden until somebody enters theirs.
        if (pricing.prices !== true && (want.prices?.length || want.priceText)) {
          site.prices = true;
          await tx.plan.updateMany({ where: { forTenantId: null, id: { notIn: [planId!, ...(signup ? [signup] : [])] } }, data: { priceHidden: true } });
        }
        if (Object.keys(site).length) await this.website(tx, u, pricing, site);
        return false;
      }, { timeout: 20_000 });
      if (conflict) return { outcome: "conflict", message: "The plans were changed in SampBidX meanwhile.", status: await this.status() };
    } catch (e) {
      const fields = e instanceof Refused ? e.fields : e instanceof HttpException ? this.fields(e) : null;
      if (fields === null) throw e;
      return { outcome: "refused", message: (e instanceof HttpException ? reasonOf(e) : (e as Error).message).slice(0, 1000), fields, status: await this.status() };
    }
    this.site.invalidate();
    await after?.();
    return { outcome: "applied", status: await this.status() };
  }

  /** The changed parts, as the Console keeps them. */
  private async data(tx: Prisma.TransactionClient, want: Edit, had: PlanStatus | undefined, now: { features: { key: string; label: string }[]; limits: { key: string }[] }) {
    const row = had ? await tx.plan.findUniqueOrThrow({ where: { id: had.id } }) : null, fields: Record<string, string> = {}, data: Record<string, unknown> = {};
    if (want.name !== undefined) data.name = want.name;
    if (want.text !== undefined) data.description = want.text;
    if (want.points) data.points = want.points;
    if (want.priceText !== undefined) data.priceText = want.priceText;
    if (want.public !== undefined) data.listed = want.public;
    if (want.active !== undefined && had) data.status = want.active ? "ACTIVE" : "INACTIVE";
    const price = want.prices?.[0];
    if ((want.prices?.length ?? 0) > 1) fields.prices = "A plan of SampBidX has one price, for one currency and one period.";
    // The amount is what a client pays, so an earlier discount is part of it from now on.
    else if (price) Object.assign(data, { price: String(price.amount), currency: price.currency, billingCycle: CYCLE[price.every], customCycleDays: null, discountPercent: 0, priceHidden: false });
    else if (want.prices || !had) Object.assign(data, { priceHidden: true, ...(had ? {} : { price: "0" }) });

    if (want.features) {
      const known = new Set(now.features.map((f) => f.key)), before = row?.features ?? [], all = new Map((await this.catalog.features()).map((f) => [f.key, f]));
      // Parts of a plan that are not listed, such as ones not built yet, stay as they are.
      const next = new Set([...before.filter((f) => !known.has(f)), ...want.features]), has = (k: string) => next.has(k) || ALWAYS.includes(k), had = (k: string) => before.includes(k) || ALWAYS.includes(k);
      for (const k of want.features) {
        if (!known.has(k)) { fields[`features.${k}`] = "SampBidX has no such feature"; continue; }
        const missing = (all.get(k)?.dependsOn ?? []).filter((d) => !has(d) && (!before.includes(k) || had(d)));
        if (missing.length) fields[`features.${k}`] = `${all.get(k)!.name} needs ${missing.map((d) => all.get(d)?.name ?? d).join(", ")} as well`.slice(0, 300);
      }
      data.features = [...next];
    }
    if (want.limits) {
      const own = { ...((row?.limits ?? { users: 5, storageGb: 1 }) as Record<string, number | null>) };
      for (const [k, v] of Object.entries(want.limits)) {
        if (!now.limits.some((l) => l.key === k)) fields[`limits.${k}`] = "SampBidX has no such limit";
        else if (v === null && NEEDED_LIMITS.includes(k)) { if (own[k] !== undefined && own[k] !== null) fields[`limits.${k}`] = "Enter a number. This limit is always needed."; }
        else own[k] = v;
      }
      data.limits = own;
    }
    if (Object.keys(fields).length) throw new Refused(`${[...new Set(Object.values(fields))].join(". ")}.`.replace(/\.\.+/g, "."), fields);
    return data;
  }

  private async website(tx: Prisma.TransactionClient, u: AuthUser, before: SiteData, part: SiteData) {
    const data = { ...before, ...part };
    if (same(data, before)) return;
    await tx.siteSetting.upsert({ where: { key: "pricing" }, create: { key: "pricing", data: data as Prisma.InputJsonValue, updatedByName: u.name }, update: { data: data as Prisma.InputJsonValue, updatedByName: u.name } });
    await new AuditService(tx as PrismaService).log(u, "platform.website_settings", { tenantId: null, entityType: "site_setting", entityId: "pricing", details: { group: "Pricing page" }, before, after: data });
  }

  private fields(e: HttpException) {
    const f = (e.getResponse() as { fields?: { path: string; message: string }[] }).fields ?? [];
    return Object.fromEntries(f.map((x) => [PART[x.path] ?? (x.path.startsWith("points") ? "points" : x.path), x.message.slice(0, 300)]));
  }
}
