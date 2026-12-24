/**
 * Subscription end: which stage an organisation is in, the Console Admin's rules, and the wording of every notice.
 * Pure functions only. The caller always passes the server's clock; the browser's clock is never used for a decision.
 */
import { escapeHtml, htmlToText, mailPreheader } from "./mail";
import { mailButton, mailFacts, mailLayout, mailSmall, type MailLook } from "./mailDesign";

const DAY = 86400_000;

export type SubscriptionPhase = "NONE" | "ACTIVE" | "EXPIRING" | "GRACE" | "LOCKED";
export type LockMode = "READ_ONLY" | "FULL";
/** The three roles of a client. The client owner is a Super Admin. */
export type SubscriptionAudience = "super" | "admin" | "member";
export type SubscriptionMoment = "reminder" | "expired" | "locked" | "renewed";
export const SUBSCRIPTION_MOMENTS: SubscriptionMoment[] = ["reminder", "expired", "locked", "renewed"];

export interface SubscriptionWording { title: string; superText: string; teamText: string }
export interface SubscriptionRules {
  /** Days before the end date on which a reminder goes out, largest first */
  reminderDays: number[];
  /** Days the workspaces stay open after the end date. 0 locks at once. */
  graceDays: number;
  lockMode: LockMode;
  email: boolean;
  inApp: boolean;
  /** Admins and Members get reminder e-mails too. From expiry on, everyone is always e-mailed. */
  emailTeamReminders: boolean;
  /** Address of the platform's support chat in SAMPCONNECT. Empty: the built-in Help & Support is offered instead. */
  supportChatUrl: string;
  wording: Record<SubscriptionMoment, SubscriptionWording>;
}
export type SubscriptionOverrides = Partial<Omit<SubscriptionRules, "wording">> & { wording?: Partial<Record<SubscriptionMoment, Partial<SubscriptionWording>>> };

export const DEFAULT_SUBSCRIPTION_RULES: SubscriptionRules = {
  reminderDays: [30, 15, 7, 3, 1],
  graceDays: 7,
  lockMode: "FULL",
  email: true,
  inApp: true,
  emailTeamReminders: false,
  supportChatUrl: "",
  wording: {
    reminder: {
      title: "Your {plan} subscription ends in {days}",
      superText: "Renew before {end_date} and {company} carries on without a break.",
      teamText: "It ends on {end_date}. Your Super Admin can renew it for {company}.",
    },
    expired: {
      title: "Your Subscription Has Expired!",
      superText: "You can keep working until {lock_date}. After that the workspaces lock. Your data is safe.",
      teamText: "You can keep working until {lock_date}. Ask your Super Admin to renew. Your data is safe.",
    },
    locked: {
      title: "Your Subscription Has Expired!",
      superText: "The workspaces of {company} are locked. Your data is safe, and everything opens again as soon as you renew.",
      teamText: "The workspaces of {company} are locked. Your work is safe, and everything opens again once your Super Admin renews.",
    },
    renewed: {
      title: "Welcome back!",
      superText: "{company} is renewed until {end_date}. Every workspace is open again.",
      teamText: "{company} is renewed. Your workspace is open and everything is where you left it.",
    },
  },
};

const PLACEHOLDERS = ["company", "plan", "days", "end_date", "lock_date"] as const;
export const SUBSCRIPTION_PLACEHOLDERS: readonly string[] = PLACEHOLDERS;

export const isSupportChatUrl = (v: string) => { try { return new URL(v).protocol === "https:"; } catch { return false; } };

/** Keeps only known, valid settings, so a damaged or older value can never break a lock decision. */
export function sanitizeSubscriptionOverrides(raw: unknown): SubscriptionOverrides {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: SubscriptionOverrides = {};
  if (Array.isArray(r.reminderDays)) out.reminderDays = [...new Set(r.reminderDays.filter((d): d is number => Number.isInteger(d) && (d as number) >= 1 && (d as number) <= 365))].sort((a, b) => b - a).slice(0, 12);
  if (Number.isInteger(r.graceDays) && (r.graceDays as number) >= 0 && (r.graceDays as number) <= 365) out.graceDays = r.graceDays as number;
  if (r.lockMode === "READ_ONLY" || r.lockMode === "FULL") out.lockMode = r.lockMode;
  for (const k of ["email", "inApp", "emailTeamReminders"] as const) if (typeof r[k] === "boolean") out[k] = r[k] as boolean;
  if (typeof r.supportChatUrl === "string" && (r.supportChatUrl === "" || isSupportChatUrl(r.supportChatUrl))) out.supportChatUrl = r.supportChatUrl;
  const w = (r.wording && typeof r.wording === "object" ? r.wording : {}) as Record<string, Record<string, unknown>>;
  const wording: NonNullable<SubscriptionOverrides["wording"]> = {};
  for (const m of SUBSCRIPTION_MOMENTS) {
    const one: Partial<SubscriptionWording> = {};
    for (const k of ["title", "superText", "teamText"] as const) { const v = w[m]?.[k]; if (typeof v === "string" && v.trim()) one[k] = v.trim().slice(0, k === "title" ? 120 : 500); }
    if (Object.keys(one).length) wording[m] = one;
  }
  if (Object.keys(wording).length) out.wording = wording;
  return out;
}

/** Built-in rules, then the Console's defaults, then this client's own overrides. */
export function subscriptionRules(platform: unknown, client?: unknown): SubscriptionRules {
  const layers = [sanitizeSubscriptionOverrides(platform), sanitizeSubscriptionOverrides(client)];
  const wording = Object.fromEntries(SUBSCRIPTION_MOMENTS.map((m) => [m, Object.assign({}, DEFAULT_SUBSCRIPTION_RULES.wording[m], ...layers.map((l) => l.wording?.[m] ?? {}))])) as SubscriptionRules["wording"];
  return { ...DEFAULT_SUBSCRIPTION_RULES, ...layers[0], ...layers[1], wording };
}

/** The date that ends access: the trial end while on trial, or the subscription end, whichever comes first. */
export function subscriptionEnd(t: { status: string; trialEndsAt?: Date | null; validUntil?: Date | null }): Date | null {
  const ends = [t.status === "TRIAL" ? t.trialEndsAt : null, t.validUntil].filter((d): d is Date => !!d);
  return ends.length ? new Date(Math.min(...ends.map(Number))) : null;
}

export interface SubscriptionView {
  phase: SubscriptionPhase;
  endsAt: Date | null;
  /** When the workspaces lock (or locked) */
  locksAt: Date | null;
  /** Whole days until the end date, rounded up. 0 once it has passed. */
  daysLeft: number | null;
  graceDaysLeft: number;
  /** The reminder that applies now, e.g. 7 */
  reminderDay: number | null;
}

/** lockAt: a lock date the Console Admin set by hand for this end date. It replaces end date + grace days. */
export function subscriptionView(o: { endsAt: Date | null; now: Date; rules: Pick<SubscriptionRules, "reminderDays" | "graceDays">; lockAt?: Date | null }): SubscriptionView {
  if (!o.endsAt) return { phase: "NONE", endsAt: null, locksAt: null, daysLeft: null, graceDaysLeft: 0, reminderDay: null };
  const now = o.now.getTime(), end = o.endsAt.getTime();
  const locksAt = new Date(Math.max(end, o.lockAt ? o.lockAt.getTime() : end + o.rules.graceDays * DAY));
  const base = { endsAt: o.endsAt, locksAt };
  if (now < end) {
    const daysLeft = Math.ceil((end - now) / DAY);
    const due = o.rules.reminderDays.filter((d) => d >= daysLeft);
    const reminderDay = due.length ? Math.min(...due) : null;
    return { ...base, phase: reminderDay === null ? "ACTIVE" : "EXPIRING", daysLeft, graceDaysLeft: 0, reminderDay };
  }
  const open = now < locksAt.getTime();
  return { ...base, phase: open ? "GRACE" : "LOCKED", daysLeft: 0, graceDaysLeft: open ? Math.ceil((locksAt.getTime() - now) / DAY) : 0, reminderDay: null };
}

/** Same day next month(s); a day the month does not have becomes its last day. */
export function addMonthsUtc(d: Date, months: number): Date {
  const out = new Date(d);
  out.setUTCDate(1);
  out.setUTCMonth(out.getUTCMonth() + months);
  out.setUTCDate(Math.min(d.getUTCDate(), new Date(Date.UTC(out.getUTCFullYear(), out.getUTCMonth() + 1, 0)).getUTCDate()));
  return out;
}

/** One more billing period: added to the current end date, or to today when that has passed. */
export function renewedEnd(o: { endsAt: Date | null; now: Date; billingCycle: string; customCycleDays?: number | null }): Date {
  const from = o.endsAt && o.endsAt > o.now ? o.endsAt : o.now;
  if (o.billingCycle === "CUSTOM") return new Date(from.getTime() + (o.customCycleDays ?? 30) * DAY);
  return addMonthsUtc(from, o.billingCycle === "ANNUAL" ? 12 : o.billingCycle === "QUARTERLY" ? 3 : 1);
}

export const subscriptionMoment = (phase: SubscriptionPhase): SubscriptionMoment | null => (phase === "EXPIRING" ? "reminder" : phase === "GRACE" ? "expired" : phase === "LOCKED" ? "locked" : null);

const dateText = (d: Date | null) => (d ? d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "further notice");
export const dayCount = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

/** Fills the wording for one audience. */
export function subscriptionText(w: SubscriptionWording, audience: SubscriptionAudience, v: { company: string; plan: string; view: SubscriptionView }) {
  const vars: Record<string, string> = { company: v.company, plan: v.plan, days: dayCount(v.view.daysLeft ?? 0), end_date: dateText(v.view.endsAt), lock_date: dateText(v.view.locksAt) };
  const fill = (s: string) => s.replace(/\{(\w+)\}/g, (whole, k: string) => vars[k] ?? whole);
  return { title: fill(w.title), body: fill(audience === "super" ? w.superText : w.teamText) };
}

const LOOK: Record<SubscriptionMoment, Omit<MailLook, "title">> = {
  reminder: { art: "clock", tone: "amber", eyebrow: "Subscription reminder" }, expired: { art: "hourglass", tone: "red", eyebrow: "Subscription ended" },
  locked: { art: "lock", tone: "red", eyebrow: "Workspaces locked" }, renewed: { art: "back", tone: "green", eyebrow: "Subscription renewed" },
};

/** An e-mail in the shared SampBidX design whose words come from the Console Admin instead of a template. */
export function noticeMail(title: string, bodyHtml: string, look: Omit<MailLook, "title">, subject = title) {
  const text = htmlToText(bodyHtml);
  return { subject, text: `${title}\n\n${text}`, html: mailLayout(bodyHtml, { look, title, preheader: mailPreheader(text) }) };
}

/** The e-mail for one stage. */
export function subscriptionMail(o: { moment: SubscriptionMoment; audience: SubscriptionAudience; text: { title: string; body: string }; userName: string; company: string; plan: string; view: SubscriptionView; lockMode: LockMode; url: string }) {
  const { view, moment } = o;
  const facts: [string, string][] = [["Organisation", o.company], ["Plan", o.plan], [moment === "renewed" ? "Renewed until" : moment === "reminder" ? "Ends on" : "Ended on", dateText(view.endsAt)]];
  if (moment === "expired") facts.push(["Workspaces lock on", dateText(view.locksAt)], ["Grace period left", dayCount(view.graceDaysLeft)]);
  if (moment === "locked") facts.push(["Workspaces", o.lockMode === "READ_ONLY" ? "Read-only" : "Locked"], ["Your data", "Safe and kept"]);
  const button = moment !== "renewed" && o.audience === "super" ? "Renew now" : "Open SampBidX";
  const html = `<p>Hello ${escapeHtml(o.userName)},</p><p>${escapeHtml(o.text.body)}</p>${mailButton(escapeHtml(o.url), button)}${mailFacts(facts.map(([k, v]) => [k, escapeHtml(v)]))}${o.audience !== "super" && moment !== "renewed" ? mailSmall("Only your Super Admin can renew the subscription.") : ""}`;
  const over = moment === "expired" || moment === "locked";
  // A calm reminder turns amber, then red, as the date comes closer: the same steps as the banner.
  const tone = moment !== "reminder" ? LOOK[moment].tone : (view.daysLeft ?? 0) > 7 ? "teal" : (view.daysLeft ?? 0) > 3 ? "amber" : "red";
  return noticeMail(o.text.title, html, { ...LOOK[moment], tone }, over ? `${o.company}: ${o.text.title}` : o.text.title);
}
