import { Injectable } from "@nestjs/common";
import type { SiteEntry } from "@prisma/client";
import { DEFAULT_FREE_SIGNUP, SITE_ENTRY_PAGES, SITE_KINDS, SITE_PAGES, SITE_SETTINGS, SITE_THEMES, auditSite, matchScore, siteTheme, siteWords, subscriptionRules, type SiteBundle, type SiteData, type SiteHit, type SiteItem, type SitePlan } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { CatalogService } from "../common/catalog.service";
import { keyedHash } from "../common/crypto";
import { AccountService } from "../auth/account.service";
import { FreeSignupService } from "../auth/free-signup.service";
import { publicPlans } from "../common/public-plans";
import { PlanCatalogueService } from "./plan-catalogue.service";
import { captcha } from "../auth/human-check";
import { DROPPED, PAGE_CONTENT, RETIRED, SITE_DEFAULTS, type Built } from "./content-pages";
import { HELP_CONTENT } from "./content-help";

export const BUILT_IN: Built[] = [...PAGE_CONTENT, ...HELP_CONTENT];
/** Which version of the design the stored content belongs to. It rises when built-in entries are replaced by others. */
const DESIGN = 3;
const KEEP_MS = 10_000;
const PREVIEW_MS = 2 * 60 * 60_000;
const list = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
const same = (a: unknown, b: unknown) => stable(a) === stable(b);
const stable = (v: unknown): string => (Array.isArray(v) ? `[${v.map(stable).join()}]` : v && typeof v === "object" ? `{${Object.keys(v).sort().map((k) => `${k}:${stable((v as SiteData)[k])}`).join()}}` : JSON.stringify(v) ?? "null");
export const changed = (e: Pick<SiteEntry, "status" | "draft" | "live">) => e.status === "PUBLISHED" && !same(e.draft, e.live);

/** A reading copy of the website's content. Articles are complete here; the bundle for the pages carries their short form. */
interface Content { entries: SiteEntry[]; settings: Record<string, SiteData>; off: Set<string> }

/**
 * The public website as visitors see it: published entries whose features are switched on, settings with their defaults,
 * and the plans the Console chose. Nothing here ever reads an organisation's data.
 */
type Words = { say: Record<string, string>; closed: RegExp | null };

@Injectable()
export class SiteService {
  private kept = new Map<boolean, { at: number; content: Promise<Content> }>();
  constructor(private prisma: PrismaService, private catalog: CatalogService, private free: FreeSignupService, private account: AccountService, private catalogue: PlanCatalogueService) {}

  invalidate() { this.kept.clear(); }

  /** Puts the content that ships with SampBidx into the database. What the Console changed, hid or archived stays as it is. */
  async seed() {
    const have = new Map((await this.prisma.siteEntry.findMany({ where: { builtin: true } })).map((e) => [e.key, e]));
    const place = new Map<string, number>(), now = new Date(), fresh = [];
    for (const b of BUILT_IN) {
      const sort = place.get(b.kind) ?? 0; place.set(b.kind, sort + 10);
      const slug = (b.data.slug as string) || null, old = have.get(b.key);
      if (!old) fresh.push({ kind: b.kind, key: b.key, sort, status: "PUBLISHED", draft: b.data as object, live: b.data as object, slug, builtin: true, publishedAt: now });
      else if (!old.edited && !same(old.draft, b.data)) await this.prisma.siteEntry.update({ where: { id: old.id }, data: { draft: b.data as object, ...(old.status === "PUBLISHED" ? { live: b.data as object, slug, publishedAt: now } : {}) } });
    }
    if (fresh.length) await this.prisma.siteEntry.createMany({ data: fresh, skipDuplicates: true });
    await this.newDesign();
    this.invalidate();
  }

  /**
   * Once per design: entries of the earlier design move to the archive, where the Console can read and restore them, and
   * the built-in ones take the order of the new one. Entries that the Console wrote stay, behind the built-in ones.
   */
  private async newDesign() {
    const key = "_design", had = await this.prisma.siteSetting.findUnique({ where: { key } });
    const from = Number((had?.data as SiteData | undefined)?.version ?? 1); if (from >= DESIGN) return;
    const rows = await this.prisma.siteEntry.findMany({ select: { id: true, key: true, kind: true, sort: true, builtin: true, status: true } }), place = new Map(BUILT_IN.map((b, i) => [b.key, i * 10]));
    const old = rows.filter((e) => e.builtin && !place.has(e.key) && ((from < 2 && RETIRED.test(e.key)) || DROPPED.test(e.key)));
    await this.prisma.$transaction([
      ...(from < 2 ? rows : []).filter((e) => place.has(e.key) || !e.builtin).map((e) => this.prisma.siteEntry.update({ where: { id: e.id }, data: { sort: place.get(e.key) ?? 1_000_000 + e.sort } })),
      this.prisma.siteEntry.updateMany({ where: { id: { in: old.map((e) => e.id) } }, data: { status: "ARCHIVED", slug: null } }),
      this.prisma.siteSetting.upsert({ where: { key }, create: { key, data: { version: DESIGN } }, update: { data: { version: DESIGN } } }),
    ]);
  }

  original(key: string) { return BUILT_IN.find((b) => b.key === key) ?? null; }

  // ---------- Preview of drafts for the Console ----------
  previewToken() { const until = Date.now() + PREVIEW_MS; return `${until}.${keyedHash(`site-preview:${until}`)}`; }
  isPreview(token: unknown): boolean {
    if (typeof token !== "string") return false;
    const [until, sign] = token.split(".");
    return Number(until) > Date.now() && sign === keyedHash(`site-preview:${until}`);
  }

  // ---------- Content ----------
  async settings(): Promise<Record<string, SiteData>> {
    const saved = new Map((await this.prisma.siteSetting.findMany()).map((s) => [s.key, s.data as SiteData]));
    // The address of the deployment stands in the Console form until another one is saved there.
    const support = { ...SITE_DEFAULTS.support, email: process.env.SITE_SUPPORT_EMAIL?.trim().toLowerCase() || "" };
    const all: Record<string, SiteData> = Object.fromEntries(SITE_SETTINGS.map((g) => [g.key, { ...(g.key === "support" ? support : SITE_DEFAULTS[g.key]), ...saved.get(g.key) }]));
    // A theme that was saved for the first design leads to the one that comes closest.
    const look = all.look, had = list(look.themes), themes = had.length > 3 && had.some((k) => !SITE_THEMES.some((t) => t.key === k)) ? SITE_THEMES.map((t) => t.key) : [...new Set(had.map(siteTheme))];
    all.look = { ...look, theme: look.mode === "dark" ? "midnight" : siteTheme(look.theme), themes, mode: look.mode === "system" ? "system" : "light" };
    return all;
  }

  /** Features that are not built, switched off or locked for the whole platform. */
  async offFeatures() {
    const on = new Set((await this.catalog.features()).filter((f) => f.implemented && f.enabled && !f.locked).map((f) => f.key));
    return { on, hides: (d: SiteData | null) => list(d?.needs).some((k) => !on.has(k)) };
  }

  private async load(preview: boolean): Promise<Content> {
    const [rows, settings, features] = await Promise.all([
      this.prisma.siteEntry.findMany({ where: preview ? { status: { not: "ARCHIVED" } } : { status: "PUBLISHED" }, orderBy: [{ kind: "asc" }, { sort: "asc" }, { createdAt: "asc" }] }), this.settings(), this.offFeatures(),
    ]);
    const entries = rows.map((e) => (preview ? { ...e, live: e.draft } : e)).filter((e) => e.live && !features.hides(e.live as SiteData));
    return { entries, settings, off: features.on };
  }
  private content(preview: boolean): Promise<Content> {
    const k = this.kept.get(preview);
    if (k && Date.now() - k.at < KEEP_MS) return k.content;
    const content = this.load(preview); this.kept.set(preview, { at: Date.now(), content });
    content.catch(() => this.kept.delete(preview));
    return content;
  }

  /** Sentences about sign-up, trial and the end of a subscription, written from the rules that really apply. */
  /** The sentences that follow the rules of the platform, and the pages that no text may link to at the moment. */
  private async words(settings: Record<string, SiteData>): Promise<Words> {
    const [auth, plan, state] = await Promise.all([this.account.settings(), this.free.plan(), this.prisma.systemState.findUnique({ where: { id: 1 } })]);
    const s = subscriptionRules((state?.settings as { subscription?: unknown } | null)?.subscription), r = { ...DEFAULT_FREE_SIGNUP, ...auth };
    const open = auth.publicSignup, atOnce = open && r.autoApprove && !!plan;
    const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
    const reminders = [...s.reminderDays];
    const shut = [...SITE_PAGES.filter(([k]) => k !== "home" && settings.pages[k] !== true).map(([, path]) => path), ...(open ? [] : ["/signup"])];
    return { closed: shut.length ? new RegExp(`\\[([^\\]]+)\\]\\((?:${shut.join("|")})(?:[/?#][^)\\s]*)?\\)`, "g") : null, say: {
      signup: open
        ? `Choose [Create account](/signup) and fill in your name, your company and a password. You receive a 6-digit code by e-mail to confirm your address. ${atOnce ? "Your workspace then opens at once, and you are its Super Admin." : "The SampBidx team then checks the request and opens your workspace."}`
        : "New accounts are opened by the SampBidx team at the moment. [Write to us](/contact?topic=sales) and tell us about your company. If a colleague invited you, use the link in the invitation e-mail.",
      trial: atOnce
        ? `A new account starts on the plan *${plan!.name}*${r.trialEnabled ? `, with a trial of ${days(r.trialDays)}` : " and has no end date"}. The [pricing page](/pricing) shows what it contains.`
        : "Please [ask the SampBidx team](/contact?topic=sales) which options are open for new accounts.",
      expiry: `${reminders.length ? `You are reminded in time, first ${days(reminders[0])} before the end. ` : ""}${s.graceDays ? `After the end you can go on working for ${days(s.graceDays)}. ` : ""}${s.lockMode === "READ_ONLY" ? "Then the workspace can be read but not changed until the subscription is renewed." : "Then the workspace is locked until the subscription is renewed."} Your data is not deleted. The Super Admin can ask for the renewal from the application at any time.`,
    } };
  }
  private fill<T>(v: T, w: Words): T {
    if (typeof v === "string") { const t = v.replace(/\{\{(signup|trial|expiry)\}\}/g, (_, k: string) => w.say[k]); return (w.closed ? t.replace(w.closed, "$1") : t) as T; }
    if (Array.isArray(v)) return v.map((x) => this.fill(x, w)) as T;
    return v && typeof v === "object" ? (Object.fromEntries(Object.entries(v).map(([k, x]) => [k, this.fill(x, w)])) as T) : v;
  }
  private item(e: SiteEntry, w: Words): SiteItem {
    const { needs: _n, ...data } = this.fill(e.live as SiteData, w);
    // The date a reader sees is the day the text last changed for visitors.
    return { key: e.key, data, updated: (e.publishedAt ?? e.createdAt).toISOString() };
  }

  /** The plans the public sees, from the one description that the Master Console and the Sampledge website use as well. */
  async plans(settings: SiteData): Promise<SitePlan[]> {
    const { status, rows, signup, trialDays } = await this.catalogue.view(settings), seen = publicPlans(status), always = status.features.filter((f) => f.always).map((f) => f.key);
    return seen.plans.map((x) => {
      const p = rows.find((r) => r.id === x.key)!, s = status.plans.find((r) => r.id === x.key)!, own = p.id === signup, l = s.limits, shown = s.prices.length > 0 || (!p.priceHidden && (settings.prices === true || own));
      return {
        id: p.id, name: p.name, description: p.description, price: shown ? Number(p.price) : null, currency: p.currency, cycle: p.billingCycle, cycleDays: p.customCycleDays, priceText: p.priceText, points: x.points,
        trialDays: own ? trialDays : p.trialDays, discount: shown ? Number(p.discountPercent) : 0, users: l.users, storageGb: l.storageGb, limits: x.limits, features: [...new Set([...s.features, ...always])], signup: own, highlight: x.highlighted,
      };
    });
  }
  /** For any website: what each public plan contains and costs, in the shape all Samp applications share. */
  async publicPlans() { return publicPlans((await this.catalogue.view((await this.settings()).pricing)).status); }

  async bundle(preview = false): Promise<SiteBundle> {
    const c = await this.content(preview), [w, auth] = await Promise.all([this.words(c.settings), this.account.settings()]);
    const entries: SiteBundle["entries"] = Object.fromEntries(SITE_KINDS.map((k) => [k.key, []]));
    for (const e of c.entries) {
      const it = this.item(e, w);
      // The list pages need the short form only; the full text comes with the article or page itself.
      if (e.kind === "ARTICLE") { const { steps, intro: _i, outro: _o, ...rest } = it.data; it.data = { ...rest, stepCount: Array.isArray(steps) ? steps.length : 0 }; }
      if (e.kind in SITE_ENTRY_PAGES && e.kind !== "ARTICLE") { const { body: _b, ...rest } = it.data; it.data = rest; }
      entries[e.kind]?.push(it);
    }
    const plans = await this.plans(c.settings.pricing), used = new Set(plans.flatMap((p) => p.features));
    const modules = used.size ? await this.modules(used) : [];
    // Where enquiries go is nobody's business outside.
    const { email: _e, salesEmail: _s, ...support } = c.settings.support; const { plans: _p, ...pricing } = c.settings.pricing;
    return { on: c.settings.pages.on === true, preview, entries, settings: { ...c.settings, support, pricing }, signup: auth.publicSignup, plans, modules, captcha: captcha() };
  }
  private async modules(used: Set<string>): Promise<SiteBundle["modules"]> {
    const [features, mods] = await Promise.all([this.catalog.features(), this.prisma.featureModule.findMany({ orderBy: { sortOrder: "asc" } })]);
    return mods.map((m) => ({ name: m.name, features: features.filter((f) => f.module === m.key && used.has(f.key)).map((f) => ({ key: f.key, name: f.name, text: f.description })) })).filter((m) => m.features.length);
  }

  async bySlug(kind: "ARTICLE" | "PAGE" | "FEATURE_GROUP" | "SOLUTION", slug: string, preview = false): Promise<SiteItem | null> {
    const c = await this.content(preview), e = c.entries.find((x) => x.kind === kind && (x.live as SiteData).slug === slug);
    if (!e) return null;
    const it = this.item(e, await this.words(c.settings));
    if (kind === "PAGE") { const own = await this.legalText(slug); if (own) it.data = { ...it.data, body: own }; }
    return it;
  }
  /** Terms and privacy text written in Console Settings, which the sign-up form shows, are the only version there is. */
  private async legalText(slug: string): Promise<string | null> {
    if (slug !== "terms" && slug !== "privacy-policy") return null;
    const s = ((await this.prisma.systemState.findUnique({ where: { id: 1 } }))?.settings ?? {}) as { termsText?: string; privacyText?: string };
    return (slug === "terms" ? s.termsText : s.privacyText)?.trim() || null;
  }

  /** What search engines find on the published website: titles, descriptions, links, redirects and connections. */
  async seo() {
    const c = await this.content(false), w = await this.words(c.settings);
    return auditSite({ settings: c.settings, origin: process.env.WEB_ORIGIN ?? "http://localhost:3000", entries: c.entries.map((e) => ({ id: e.id, kind: e.kind, key: e.key, data: this.fill(e.live as SiteData, w) })) });
  }

  async search(q: string, preview = false): Promise<SiteHit[]> {
    const c = await this.content(preview), w = await this.words(c.settings), hits: (SiteHit & { score: number })[] = [];
    for (const e of c.entries) {
      if ((e.kind !== "FAQ" && e.kind !== "ARTICLE") || (e.kind === "FAQ" ? c.settings.pages.faq : c.settings.pages.knowledge) !== true) continue;
      const d = this.fill(e.live as SiteData, w), title = String(d.title), score = matchScore(q, { title, keywords: list(d.keywords).join(" "), text: siteWords(d) });
      if (score > 0) hits.push({ type: e.kind === "FAQ" ? "faq" : "article", key: e.key, title, text: String(e.kind === "FAQ" ? d.text : d.summary), href: e.kind === "FAQ" ? `/faq#${e.key}` : `/knowledge-base/${String(d.slug)}`, score });
    }
    return hits.sort((a, b) => b.score - a.score).slice(0, 12).map(({ score: _s, ...h }) => h);
  }
}
