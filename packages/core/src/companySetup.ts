import { countryByCode } from "./countries";
import { DIAL_CODES } from "./registration";
import { localParts, zonedTime } from "./scheduling";
import type { ConsoleFeature, FeatureLimits } from "./permissions";

/**
 * Company Setup: the limits the Console gives an organisation, the state of its features, its regional format and the
 * steps of the setup. Everything here is plain calculation, shared by the server, the pages and the tests.
 */

// ------------------------------------------------------------------ Limits
/** level: counted now, falls when something is removed. month: counted per calendar month of the organisation, never falls. */
export type LimitKind = "level" | "month";
export interface LimitDef { key: LimitKey; label: string; one: string; kind: LimitKind; group: "people" | "work" | "files"; hint: string }
export const LIMIT_KEYS = ["users", "superAdmins", "admins", "storageGb", "rfqsPerMonth", "clients", "vendors", "uploadsPerMonth", "reportsPerMonth", "exportsPerMonth"] as const;
export type LimitKey = (typeof LIMIT_KEYS)[number];
export const LIMITS: LimitDef[] = [
  { key: "users", label: "Users", one: "user", kind: "level", group: "people", hint: "Active accounts, whatever their role. Invited people already hold their place." },
  { key: "superAdmins", label: "Super Admins", one: "Super Admin", kind: "level", group: "people", hint: "Active Super Admins. Counted inside the total number of users." },
  { key: "admins", label: "Admins", one: "Admin", kind: "level", group: "people", hint: "Active Admins. Counted inside the total number of users." },
  { key: "storageGb", label: "Storage", one: "GB", kind: "level", group: "files", hint: "Files and log archives of the company." },
  { key: "rfqsPerMonth", label: "New requests this month", one: "request", kind: "month", group: "work", hint: "Every bid request received or created in this month, also when it was removed later." },
  { key: "clients", label: "Clients", one: "client", kind: "level", group: "work", hint: "Clients that are not archived." },
  { key: "vendors", label: "Vendors", one: "vendor", kind: "level", group: "work", hint: "Vendors that are not archived." },
  { key: "uploadsPerMonth", label: "Files uploaded this month", one: "file", kind: "month", group: "files", hint: "Files that people of the company attach. Quotation PDFs and reports are not counted here." },
  { key: "reportsPerMonth", label: "Reports made this month", one: "report", kind: "month", group: "files", hint: "Report files prepared for download, scheduled ones included." },
  { key: "exportsPerMonth", label: "List downloads this month", one: "download", kind: "month", group: "files", hint: "Lists and dashboards downloaded as Excel, CSV or PDF." },
];
export const limitDef = (key: string) => LIMITS.find((l) => l.key === key);
/** null: the Console has set no separate limit. */
export type LimitValues = Record<LimitKey, number | null>;
/** The two limits every plan has. All others are open until the Console sets them. */
export const BASE_LIMITS = { users: 10, storageGb: 5 } as const;
type StoredLimits = Partial<Record<LimitKey, number | null>>;

/** Plan limits with the company's own on top. An own entry of null lifts the limit of the plan. */
export function resolveLimits(plan?: StoredLimits | null, own?: StoredLimits | null): LimitValues {
  const out = {} as LimitValues;
  for (const k of LIMIT_KEYS) {
    const base = (BASE_LIMITS as StoredLimits)[k];
    const v = own && k in own && !(base !== undefined && own[k] === null) ? own[k] : plan?.[k] ?? base;
    out[k] = typeof v === "number" && v >= 0 ? v : null;
  }
  return out;
}

export interface UsageThresholds { info: number; warning: number; critical: number }
export const DEFAULT_THRESHOLDS: UsageThresholds = { info: 70, warning: 85, critical: 95 };
export type UsageLevel = "ok" | "info" | "warning" | "critical" | "reached";
export const USAGE_LEVELS: UsageLevel[] = ["ok", "info", "warning", "critical", "reached"];
export function usageThresholds(raw: unknown): UsageThresholds {
  const r = { ...DEFAULT_THRESHOLDS, ...((raw as Partial<UsageThresholds>) ?? {}) };
  return r.info > 0 && r.info < r.warning && r.warning < r.critical && r.critical < 100 ? { info: r.info, warning: r.warning, critical: r.critical } : DEFAULT_THRESHOLDS;
}
export function usageLevel(used: number, limit: number | null, t: UsageThresholds = DEFAULT_THRESHOLDS): UsageLevel {
  if (limit === null) return "ok";
  if (used >= limit) return "reached";
  const p = (used / limit) * 100;
  return p >= t.critical ? "critical" : p >= t.warning ? "warning" : p >= t.info ? "info" : "ok";
}
export interface Meter { key: LimitKey; used: number; limit: number | null; remaining: number | null; percent: number | null; level: UsageLevel }
export function meter(key: LimitKey, used: number, limit: number | null, t?: UsageThresholds): Meter {
  return { key, used, limit, remaining: limit === null ? null : Math.max(0, limit - used), percent: limit === null ? null : limit === 0 ? 100 : Math.round((used / limit) * 1000) / 10, level: usageLevel(used, limit, t) };
}
/** The calendar month of the organisation, for example 2026-12. */
export const monthIn = (d: Date, tz: string) => localParts(d, tz).date.slice(0, 7);

// ------------------------------------------------------------------ Features
export type EntitlementState = "included" | "additional" | "restricted" | "disabled" | "upgrade" | "soon";
export interface Entitlement {
  key: string; module: string; name: string; description: string; icon: string; state: EntitlementState; reason: string;
  /** The most anybody in the company can do with it */
  level: string; meter: Meter | null; near: boolean; /** Plans the Console offers that contain it */ upgradeIn: string[];
}
export const ENTITLEMENT_LABEL: Record<EntitlementState, string> = { included: "Included", additional: "Additional", restricted: "Restricted", disabled: "Switched off", upgrade: "Requires upgrade", soon: "Coming later" };
/** The meter that belongs to a feature. */
export const FEATURE_METER: Partial<Record<string, LimitKey>> = { users: "users", rfqs: "rfqsPerMonth", clients: "clients", vendors: "vendors", storage: "storageGb", reports: "reportsPerMonth", dashboard_export: "exportsPerMonth", contracts: "uploadsPerMonth" };

export function entitlements(o: { features: ConsoleFeature[]; planFeatures: string[]; extra: string[]; removed: string[]; allocated: string[]; limits: FeatureLimits | null | undefined; meters: Meter[]; offers: { name: string; features: string[] }[] }): Entitlement[] {
  const has = new Set(o.allocated);
  return o.features.map((f) => {
    const cap = o.limits?.[f.key]; const own = has.has(f.key);
    const m = own && FEATURE_METER[f.key] ? o.meters.find((x) => x.key === FEATURE_METER[f.key]) ?? null : null;
    const [state, reason]: [EntitlementState, string] =
      !f.implemented ? ["soon", "This feature is planned. It cannot be used yet."]
      : !f.enabled ? ["disabled", "Switched off for all companies by the SampBidx team."]
      : !own ? (o.removed.includes(f.key) ? ["restricted", "Taken out of your package by the SampBidx team."] : ["upgrade", "Not part of your package."])
      : f.locked ? ["restricted", "Locked by the SampBidx team."]
      : cap?.level === "none" ? ["restricted", "Not released for your company by the SampBidx team."]
      : cap && (cap.level !== f.maxLevel || cap.actions) ? ["restricted", "Available with fewer rights, set by the SampBidx team."]
      : !o.planFeatures.includes(f.key) && o.extra.includes(f.key) ? ["additional", "Added to your plan by the SampBidx team."]
      : ["included", "Part of your plan."];
    const usable = own && f.enabled && f.implemented && !f.locked && cap?.level !== "none";
    return { key: f.key, module: f.module, name: f.name, description: f.description, icon: f.icon, state, reason, level: usable ? cap?.level ?? f.maxLevel : "none", meter: m && m.limit !== null ? m : null,
      near: !!m && ["warning", "critical", "reached"].includes(m.level), upgradeIn: state === "upgrade" ? o.offers.filter((p) => p.features.includes(f.key)).map((p) => p.name) : [] };
  });
}

/** What is different between two states of an account, for the notices to its Super Admins. */
export interface AccountSnapshot { plan: string | null; status: string; features: string[]; limits: Partial<LimitValues> }
export function accountChanges(before: AccountSnapshot, after: AccountSnapshot) {
  return {
    plan: before.plan !== after.plan ? { from: before.plan, to: after.plan } : null,
    status: before.status !== after.status ? { from: before.status, to: after.status } : null,
    granted: after.features.filter((f) => !before.features.includes(f)), revoked: before.features.filter((f) => !after.features.includes(f)),
    limits: LIMIT_KEYS.filter((k) => (before.limits[k] ?? null) !== (after.limits[k] ?? null)).map((k) => ({ key: k, from: before.limits[k] ?? null, to: after.limits[k] ?? null })),
  };
}

// ------------------------------------------------------------------ Regional format
export const DATE_FORMATS = ["D MMM YYYY", "DD/MM/YYYY", "MM/DD/YYYY", "YYYY-MM-DD", "DD.MM.YYYY", "DD-MM-YYYY"] as const;
export type DateFormat = (typeof DATE_FORMATS)[number];
export const NUMBER_FORMATS = [
  { key: "en-US", sample: "1,234,567.89", name: "Comma, then point" }, { key: "en-IN", sample: "12,34,567.89", name: "Indian grouping" },
  { key: "de-DE", sample: "1.234.567,89", name: "Point, then comma" }, { key: "fr-FR", sample: "1 234 567,89", name: "Space, then comma" }, { key: "de-CH", sample: "1’234’567.89", name: "Apostrophe, then point" },
] as const;
export type NumberFormat = (typeof NUMBER_FORMATS)[number]["key"];
export interface RegionalFormat { timeZone: string; dateFormat: DateFormat; timeFormat: "12" | "24"; numberFormat: NumberFormat; /** 0 is Sunday */ weekStart: number }

const zones = new Map<string, boolean>();
export function isTimeZone(tz: unknown): tz is string {
  if (typeof tz !== "string" || !tz) return false;
  if (!zones.has(tz)) { try { new Intl.DateTimeFormat("en", { timeZone: tz }); zones.set(tz, true); } catch { zones.set(tz, false); } }
  return zones.get(tz)!;
}

const pad = (n: number) => String(n).padStart(2, "0");
/** A day in the chosen order. `locale` names the month in the language of the page. */
export function formatDateIn(d: Date, f: Pick<RegionalFormat, "timeZone" | "dateFormat">, locale = "en-GB"): string {
  if (f.dateFormat === "D MMM YYYY") return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric", timeZone: f.timeZone }).format(d);
  const [y, m, day] = localParts(d, f.timeZone).date.split("-");
  return f.dateFormat.replace("DD", day).replace("MM", m).replace("YYYY", y);
}
export function formatTimeIn(d: Date, f: Pick<RegionalFormat, "timeZone" | "timeFormat">): string {
  const p = localParts(d, f.timeZone);
  return f.timeFormat === "24" ? `${pad(p.hour)}:${pad(p.minute)}` : `${p.hour % 12 || 12}:${pad(p.minute)} ${p.hour < 12 ? "AM" : "PM"}`;
}
export const formatDateTimeIn = (d: Date, f: Omit<RegionalFormat, "numberFormat" | "weekStart">, locale?: string) => `${formatDateIn(d, f, locale)}, ${formatTimeIn(d, f)}`;
/** "GMT+5:30" for a moment in a zone. */
export function zoneOffset(tz: string, at = new Date()): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "shortOffset" }).formatToParts(at).find((p) => p.type === "timeZoneName")?.value ?? "GMT";
}
/** The value of a date and time field, read as wall-clock time of a zone. */
export const zonedInput = (d: Date, tz: string) => { const p = localParts(d, tz); return `${p.date}T${pad(p.hour)}:${pad(p.minute)}`; };
export function fromZonedInput(v: string, tz: string): Date | null {
  const m = /^(\d{4}-\d\d-\d\d)T(\d\d):(\d\d)/.exec(v);
  return m ? zonedTime(m[1], Number(m[2]), Number(m[3]), tz) : null;
}

const DMY = { MONTH_FIRST: ["US", "PH"], ISO: ["CN", "JP", "KR", "TW", "HU", "LT", "SE", "CA"], DOTS: ["DE", "AT", "CH", "PL", "CZ", "SK", "NO", "FI", "RO", "BG", "RU", "UA", "TR", "HR", "RS", "SI", "EE", "LV", "IS", "DK"] };
const COMMA = ["DE", "AT", "ES", "IT", "NL", "BE", "PT", "BR", "AR", "CL", "CO", "ID", "TR", "DK", "GR", "RO", "HR", "SI", "RS", "VN", "UY"], SPACE = ["FR", "PL", "CZ", "SK", "NO", "FI", "SE", "RU", "UA", "HU", "BG", "LT", "LV", "EE"], LAKH = ["IN", "PK", "BD", "NP", "LK"];
const SUNDAY = ["US", "CA", "IN", "JP", "KR", "TW", "HK", "BR", "MX", "CO", "PE", "IL", "ZA", "PH", "SA", "PK", "BD"], SATURDAY = ["EG", "BH", "KW", "QA", "OM", "JO"];
const FRI_SAT = ["SA", "EG", "BH", "KW", "QA", "OM", "JO", "BD"], TWELVE = ["US", "CA", "IN", "AU", "NZ", "PH", "PK", "BD", "EG", "SA", "MY"];
const YEAR_START: Record<string, number> = { IN: 4, JP: 4, GB: 4, CA: 4, HK: 4, SG: 4, ZA: 3, AU: 7, PK: 7, BD: 7, EG: 7, KE: 7, US: 1 };
/** Usual choices of a country, offered as a starting point. Nothing is saved until somebody confirms. */
export function regionalSuggestion(country: string) {
  const c = countryByCode(country); if (!c) return null;
  const x = c.code;
  const dateFormat: DateFormat = DMY.MONTH_FIRST.includes(x) ? "MM/DD/YYYY" : DMY.ISO.includes(x) ? "YYYY-MM-DD" : DMY.DOTS.includes(x) ? "DD.MM.YYYY" : x === "IN" || x === "NL" ? "DD-MM-YYYY" : "DD/MM/YYYY";
  const numberFormat: NumberFormat = LAKH.includes(x) ? "en-IN" : x === "CH" ? "de-CH" : SPACE.includes(x) ? "fr-FR" : COMMA.includes(x) ? "de-DE" : "en-US";
  return { currency: c.currency, dialCode: DIAL_CODES.find((d) => d.code === x)?.dial ?? "", dateFormat, timeFormat: (TWELVE.includes(x) ? "12" : "24") as "12" | "24", numberFormat, weekStart: SUNDAY.includes(x) ? 0 : SATURDAY.includes(x) ? 6 : 1, workingDays: FRI_SAT.includes(x) ? [0, 1, 2, 3, 4] : [1, 2, 3, 4, 5], financialYearStart: YEAR_START[x] ?? 1 };
}

// ------------------------------------------------------------------ Setup steps
export const SETUP_STEPS = [
  { key: "company", label: "Company Information", hint: "Name, contact, address and registration", optional: false },
  { key: "branding", label: "Branding", hint: "Logo, banner and colours", optional: true },
  { key: "regional", label: "Regional Settings", hint: "Time zone, currency, dates and working days", optional: false },
  { key: "subscription", label: "Subscription Overview", hint: "Your plan, dates and payments", optional: false },
  { key: "people", label: "User Hierarchy", hint: "Who works here and how many places are left", optional: false },
  { key: "features", label: "Feature Entitlements", hint: "What your package contains", optional: false },
  { key: "preferences", label: "Workspace Preferences", hint: "Start pages, notices and uploads", optional: true },
  { key: "review", label: "Final Review", hint: "Look over everything and finish", optional: false },
] as const;
export type SetupStep = (typeof SETUP_STEPS)[number]["key"];
export const isSetupStep = (v: string): v is SetupStep => SETUP_STEPS.some((s) => s.key === v);
export interface SetupState { /** Steps somebody confirmed, with the time */ confirmed?: Partial<Record<SetupStep, string>>; current?: SetupStep; finishedAt?: string | null; finishedBy?: string | null; hidden?: boolean }
export interface SetupProgress { steps: { key: SetupStep; status: "completed" | "pending" | "optional"; missing: string[] }[]; done: number; total: number; percent: number; next: SetupStep; finished: boolean }

/** Facts decide, not clicks: a step with missing details stays pending even when it was confirmed. */
export function setupProgress(s: SetupState, missing: Partial<Record<SetupStep, string[]>>): SetupProgress {
  const steps = SETUP_STEPS.map((d) => {
    const gaps = missing[d.key] ?? []; const ok = !!s.confirmed?.[d.key] && !gaps.length;
    return { key: d.key as SetupStep, status: (ok ? "completed" : d.optional ? "optional" : "pending") as "completed" | "pending" | "optional", missing: gaps };
  });
  const done = steps.filter((x) => x.status === "completed").length;
  return { steps, done, total: steps.length, percent: Math.round((done / steps.length) * 100), next: steps.find((x) => x.status !== "completed")?.key ?? "review", finished: !!s.finishedAt };
}

// ------------------------------------------------------------------ Account status
export type AccountStatus = "active" | "trial" | "expiring" | "expired" | "suspended" | "cancelled" | "inactive";
export const ACCOUNT_STATUS_LABEL: Record<AccountStatus, string> = { active: "Active", trial: "Trial", expiring: "Expiring Soon", expired: "Expired", suspended: "Suspended", cancelled: "Cancelled", inactive: "Inactive" };
export function accountStatus(t: { status: string }, phase: string): AccountStatus {
  if (t.status === "SUSPENDED") return "suspended";
  if (t.status === "ARCHIVED") return "cancelled";
  if (t.status === "INACTIVE") return "inactive";
  return phase === "GRACE" || phase === "LOCKED" ? "expired" : phase === "EXPIRING" ? "expiring" : t.status === "TRIAL" ? "trial" : "active";
}

export const PAYMENT_STATUSES = ["DUE", "PAID", "VOID", "REFUNDED"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];
/** What people see: a due payment whose day has passed is overdue. */
export const paymentState = (p: { status: string; dueAt?: Date | string | null }, now = new Date()) => (p.status === "DUE" && p.dueAt && new Date(p.dueAt) < now ? "OVERDUE" : p.status);

export const COMPANY_FILE_KINDS = ["Certificate of incorporation", "Tax registration", "Business licence", "Insurance", "Bank details", "Agreement", "Company profile", "Other"] as const;
export const OFFICE_KINDS = { REGISTERED: "Registered office", OPERATIONAL: "Operational office", BRANCH: "Branch" } as const;
