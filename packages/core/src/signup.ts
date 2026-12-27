import { BID360_FEATURES } from "./bid360";
/**
 * Free accounts that open by themselves: the platform's rules and the small helpers around names and addresses.
 * Pure functions only. Dates are worked out on the server; nothing here is taken from the visitor's browser.
 */
export const TRIAL_DAYS_DEFAULT = 15;
export const TRIAL_DAYS_MAX = 365;
export const FREE_PLAN_NAME = "Free";

export interface FreeSignupRules {
  /** A verified sign-up opens its organisation at once. Off: each request waits for the Console Admin. */
  autoApprove: boolean;
  /** Off: free accounts have no end date. */
  trialEnabled: boolean;
  trialDays: number;
  /** The plan of new free accounts. Filled in on the first start. */
  freePlanId: string | null;
  /** Refuse throw-away mailboxes */
  blockDisposable: boolean;
}
export const DEFAULT_FREE_SIGNUP: FreeSignupRules = { autoApprove: true, trialEnabled: true, trialDays: TRIAL_DAYS_DEFAULT, freePlanId: null, blockDisposable: true };

/** Keeps only valid settings, so a damaged value can never give an endless or an already ended trial. */
export function freeSignupRules(raw: unknown): FreeSignupRules {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const flag = (k: "autoApprove" | "trialEnabled" | "blockDisposable") => (typeof r[k] === "boolean" ? (r[k] as boolean) : DEFAULT_FREE_SIGNUP[k]);
  const days = r.trialDays;
  return {
    autoApprove: flag("autoApprove"), trialEnabled: flag("trialEnabled"), blockDisposable: flag("blockDisposable"),
    trialDays: Number.isInteger(days) && (days as number) >= 1 && (days as number) <= TRIAL_DAYS_MAX ? (days as number) : TRIAL_DAYS_DEFAULT,
    freePlanId: typeof r.freePlanId === "string" && r.freePlanId ? r.freePlanId : null,
  };
}

/** What the built-in Free plan starts with. The Console Admin can change the plan like any other. */
export const FREE_PLAN_FEATURES = [
  "dashboard", "bid_dashboard", "tat", "rfqs", "rfq_assignment", "bids", "approvals", "clients", "vendors", "view_selling", "view_costs", "view_margins", "users", "reports", "rate_cards",
  "mailer", "templates", "terms", "pdf_documents", "scheduling", "follow_ups", "appearance", "welcome_experience", "languages", "notifications", "support_chat", "smtp", "submissions", "follow_up_tasks", "follow_up_policy", "follow_up_templates", "follow_up_control", "costing", "storage", "branding", ...BID360_FEATURES,
];
export const FREE_PLAN_LIMITS = { users: 5, storageGb: 2 };

const DISPOSABLE = new Set([
  "10minutemail.com", "10minutemail.net", "20minutemail.com", "33mail.com", "burnermail.io", "discard.email", "dispostable.com", "dropmail.me", "emailondeck.com", "fakeinbox.com", "getairmail.com",
  "getnada.com", "grr.la", "guerrillamail.biz", "guerrillamail.com", "guerrillamail.de", "guerrillamail.net", "guerrillamail.org", "guerrillamailblock.com", "inboxkitten.com", "mail-temp.com", "mail.tm",
  "mailcatch.com", "maildrop.cc", "mailinator.com", "mailinator.net", "mailnesia.com", "mailsac.com", "mintemail.com", "moakt.com", "mohmal.com", "mytemp.email", "nada.email", "sharklasers.com", "spam4.me",
  "spamgourmet.com", "temp-mail.io", "temp-mail.org", "tempail.com", "tempmail.com", "tempmail.dev", "tempmail.net", "tempmailo.com", "tempr.email", "throwawaymail.com", "trashmail.com", "trashmail.de",
  "trashmail.net", "yopmail.com", "yopmail.fr", "yopmail.net",
]);
/** Also true for subdomains of a listed provider. */
export function isDisposableMail(email: string): boolean {
  const parts = (email.split("@")[1] ?? "").toLowerCase().split(".");
  return parts.some((_, i) => i < parts.length - 1 && DISPOSABLE.has(parts.slice(i).join(".")));
}

/** "Acme Research Pvt. Ltd." becomes "acme-research-pvt-ltd". Always a valid web address of 2 to 40 characters. */
export function slugFor(name: string): string {
  const s = name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 34).replace(/-+$/, "");
  return s.length >= 2 ? s : `workspace${s ? `-${s}` : ""}`;
}

/** A username to start from, made from the person's name or the part of the address before the @. */
export function usernameFor(name: string, email = ""): string {
  const clean = (v: string) => v.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, ".").replace(/^\.+|\.+$/g, "").slice(0, 28).replace(/\.+$/, "");
  const a = clean(name), b = clean(email.split("@")[0] ?? "");
  return a.length >= 3 ? a : b.length >= 3 ? b : "";
}
