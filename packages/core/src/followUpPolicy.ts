/**
 * The company follow-up policy: when the next follow-up after a bid e-mail is due, how often, who may change it,
 * and which rule applies to which bid. Pure functions; the API and the web app share them.
 */
import { DEFAULT_RULES, localParts, zonedTime, type WorkingRules } from "./scheduling";
import type { FollowUpStage } from "./followUpTemplates";

/** What an e-mail to a client is about. Chosen in the composer; quotations get theirs by themselves. */
export const MAIL_PURPOSES = {
  INITIAL_BID: "Initial bid", QUOTATION: "Quotation", REVISED_QUOTATION: "Revised quotation", UPDATED_PROPOSAL: "Updated proposal", COMMERCIAL_PROPOSAL: "Commercial proposal", TECHNICAL_PROPOSAL: "Technical proposal",
  ADDITIONAL_INFO: "Additional information", NEGOTIATION: "Commercial negotiation", FOLLOW_UP: "Follow-up", GENERAL: "Other message",
} as const;
export type MailPurpose = keyof typeof MAIL_PURPOSES;
export const MAIL_PURPOSE_KEYS = Object.keys(MAIL_PURPOSES) as MailPurpose[];
/** Purposes that can start automatic follow-ups */
export const STARTING_PURPOSES = MAIL_PURPOSE_KEYS.filter((p) => p !== "FOLLOW_UP" && p !== "GENERAL");

export const FOLLOW_UP_MODES = { REMIND: "Remind the employee, who sends it", APPROVE: "Prepare it and wait for approval", AUTO: "Send it automatically" } as const;
export type PolicyMode = keyof typeof FOLLOW_UP_MODES;
export const FOLLOW_UP_PRIORITIES = ["LOW", "NORMAL", "HIGH", "URGENT"] as const;
export type FollowUpPriority = (typeof FOLLOW_UP_PRIORITIES)[number];
export type PolicyUnit = "days" | "business_days" | "weeks";
export interface PolicyStage { after: number; unit: PolicyUnit; /** Built-in key or the id of a company template */ template: string | null; /** Local time HH:MM; empty uses the preferred time */ time?: string | null }
export interface FollowUpCategory { key: string; name: string; active: boolean }
export interface PolicyRule {
  id: string; name: string; active: boolean;
  /** Empty lists match everything. All filled conditions have to match. */
  when: { purposes: MailPurpose[]; bidCategories: string[]; priorities: string[]; clientIds: string[]; clientGroups: string[]; minAmount: number | null; maxAmount: number | null; currency: string | null };
  then: { off: boolean; stages: PolicyStage[] | null; repeat: { after: number; unit: PolicyUnit } | null; max: number | null; mode: PolicyMode | null; priority: FollowUpPriority | null; category: string | null };
}
export interface FollowUpPolicyData {
  enabled: boolean;
  startsOn: MailPurpose[];
  stages: PolicyStage[];
  /** After the last stage, up to `max` follow-ups */
  repeat: { after: number; unit: PolicyUnit; template: string | null };
  max: number;
  /** Shortest time between two follow-ups to the same client about the same bid */
  minGapHours: number;
  /** null: the company's working days */
  days: number[] | null;
  skipWeekends: boolean; skipHolidays: boolean;
  time: string;
  mode: PolicyMode;
  priority: FollowUpPriority;
  /** What the responsible employee may do without a delegated right */
  manual: { create: boolean; changeDate: boolean; maxDaysLater: number; pause: boolean };
  reminders: { beforeHours: number; };
  escalation: { on: boolean; afterDays: number; to: "ADMINS" | "SUPER_ADMINS" };
  closing: { whenExpired: boolean; onHold: "PAUSE" | "STOP" };
  categories: FollowUpCategory[];
  rules: PolicyRule[];
}

export const SYSTEM_CATEGORIES: FollowUpCategory[] = [["BID", "Bid follow-ups"], ["QUOTATION", "Quotation follow-ups"], ["COMMERCIAL", "Commercial follow-ups"], ["TECHNICAL", "Technical follow-ups"], ["NEGOTIATION", "Negotiation follow-ups"], ["CLIENT", "Client follow-ups"], ["VENDOR", "Vendor follow-ups"], ["GENERAL", "General business follow-ups"]].map(([key, name]) => ({ key, name, active: true }));

export const DEFAULT_POLICY: FollowUpPolicyData = {
  enabled: true, startsOn: STARTING_PURPOSES,
  stages: [
    { after: 1, unit: "business_days", template: "FU_CONFIRM_RECEIPT" }, { after: 2, unit: "business_days", template: "FU_POLITE_FIRST" }, { after: 2, unit: "business_days", template: "FU_SECOND_REMINDER" },
  ],
  repeat: { after: 5, unit: "business_days", template: "FU_LAST_BEFORE_CLOSING" }, max: 4, minGapHours: 24, days: null, skipWeekends: true, skipHolidays: true, time: "10:00",
  mode: "REMIND", priority: "NORMAL", manual: { create: true, changeDate: true, maxDaysLater: 14, pause: true }, reminders: { beforeHours: 0 }, escalation: { on: true, afterDays: 2, to: "ADMINS" },
  closing: { whenExpired: true, onHold: "PAUSE" }, categories: SYSTEM_CATEGORIES, rules: [],
};
/** Fills what an older or partly saved policy does not have. */
export function completePolicy(d: Partial<FollowUpPolicyData> | null | undefined): FollowUpPolicyData {
  const o = { ...DEFAULT_POLICY, ...(d ?? {}) } as FollowUpPolicyData;
  for (const k of ["manual", "reminders", "escalation", "closing", "repeat"] as const) (o as unknown as Record<string, unknown>)[k] = { ...(DEFAULT_POLICY[k] as object), ...((d?.[k] as object | undefined) ?? {}) };
  const own = o.categories ?? [];
  o.categories = [...SYSTEM_CATEGORIES.map((c) => own.find((x) => x.key === c.key) ?? c), ...own.filter((x) => !SYSTEM_CATEGORIES.some((c) => c.key === x.key))];
  return o;
}

const CATEGORY_OF: Record<MailPurpose, string> = { INITIAL_BID: "BID", QUOTATION: "QUOTATION", REVISED_QUOTATION: "QUOTATION", UPDATED_PROPOSAL: "BID", COMMERCIAL_PROPOSAL: "COMMERCIAL", TECHNICAL_PROPOSAL: "TECHNICAL", ADDITIONAL_INFO: "CLIENT", NEGOTIATION: "NEGOTIATION", FOLLOW_UP: "CLIENT", GENERAL: "GENERAL" };
export interface PolicyFacts { purpose: MailPurpose; bidCategory?: string | null; priority?: string | null; clientId?: string | null; clientGroup?: string | null; amount?: number | null; currency?: string | null }
export interface EffectivePlan { on: boolean; ruleId: string | null; ruleName: string | null; stages: PolicyStage[]; repeat: FollowUpPolicyData["repeat"]; max: number; mode: PolicyMode; priority: FollowUpPriority; category: string }

export function ruleMatches(r: PolicyRule, f: PolicyFacts): boolean {
  const w = r.when; const one = (list: string[], v: string | null | undefined) => !list.length || (!!v && list.includes(v));
  if (!r.active || !one(w.purposes, f.purpose) || !one(w.bidCategories, f.bidCategory) || !one(w.priorities, f.priority) || !one(w.clientIds, f.clientId) || !one(w.clientGroups, f.clientGroup)) return false;
  if (w.minAmount !== null || w.maxAmount !== null) {
    if (f.amount === null || f.amount === undefined || (w.currency && w.currency !== f.currency)) return false;
    if (w.minAmount !== null && f.amount < w.minAmount) return false;
    if (w.maxAmount !== null && f.amount > w.maxAmount) return false;
  }
  return true;
}
/** The first matching rule wins, so two rules can never both apply. Without one, the company policy applies. */
export function planFor(p: FollowUpPolicyData, f: PolicyFacts): EffectivePlan {
  const r = p.rules.find((x) => ruleMatches(x, f)); const t = r?.then;
  const stages = t?.stages?.length ? t.stages : p.stages;
  const max = Math.max(0, t?.max ?? p.max);
  return {
    on: p.enabled && p.startsOn.includes(f.purpose) && !t?.off && max > 0 && stages.length > 0, ruleId: r?.id ?? null, ruleName: r?.name ?? null, stages,
    repeat: t?.repeat ? { ...p.repeat, ...t.repeat } : p.repeat, max, mode: t?.mode ?? p.mode, priority: t?.priority ?? p.priority, category: t?.category ?? CATEGORY_OF[f.purpose],
  };
}
/** Rules that can never be used because an earlier one always wins. Shown as a warning in the settings. */
export function shadowedRules(rules: PolicyRule[]): { rule: string; by: string }[] {
  const out: { rule: string; by: string }[] = []; const live = rules.filter((r) => r.active);
  const covers = (a: string[], b: string[]) => !a.length || (b.length > 0 && b.every((x) => a.includes(x)));
  live.forEach((r, i) => {
    const by = live.slice(0, i).find((e) => covers(e.when.purposes, r.when.purposes) && covers(e.when.bidCategories, r.when.bidCategories) && covers(e.when.priorities, r.when.priorities) && covers(e.when.clientIds, r.when.clientIds) && covers(e.when.clientGroups, r.when.clientGroups)
      && (e.when.minAmount === null || (r.when.minAmount !== null && r.when.minAmount >= e.when.minAmount)) && (e.when.maxAmount === null || (r.when.maxAmount !== null && r.when.maxAmount <= e.when.maxAmount)) && (e.when.currency === null || e.when.currency === r.when.currency || (e.when.minAmount === null && e.when.maxAmount === null)));
    if (by) out.push({ rule: r.name, by: by.name });
  });
  return out;
}

const addDay = (date: string, n: number) => { const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();
export type DayRules = Pick<FollowUpPolicyData, "days" | "skipWeekends" | "skipHolidays" | "time" | "minGapHours">;
export function sendingDay(date: string, p: DayRules, r: WorkingRules = DEFAULT_RULES): boolean {
  if (p.skipHolidays && r.holidays.includes(date)) return false;
  const wd = weekday(date);
  if (p.days) return p.days.includes(wd);
  return !p.skipWeekends || r.workingDays.includes(wd);
}
/** When a follow-up is due: whole days in the company's time zone, at the preferred time, on an allowed day, after the shortest gap. */
export function followUpDue(from: Date, s: Pick<PolicyStage, "after" | "unit" | "time">, p: DayRules, r: WorkingRules = DEFAULT_RULES): Date {
  const [h, m] = (s.time || p.time).split(":").map(Number);
  let date = localParts(from, r.timezone).date;
  if (s.unit === "business_days") { let left = s.after; for (let i = 0; left > 0 && i < 1500; i++) { date = addDay(date, 1); if (r.workingDays.includes(weekday(date)) && !r.holidays.includes(date)) left--; } }
  else date = addDay(date, s.unit === "weeks" ? s.after * 7 : s.after);
  const earliest = s.after === 0 ? from.getTime() : from.getTime() + Math.min(p.minGapHours, s.after * (s.unit === "weeks" ? 7 : 1) * 24 - 12) * 3600_000;
  for (let i = 0; i < 400; i++, date = addDay(date, 1)) {
    if (!sendingDay(date, p, r)) continue;
    const at = zonedTime(date, h, m, r.timezone);
    if (at.getTime() >= earliest) return at;
  }
  return zonedTime(date, h, m, r.timezone);
}
/** The stage a plan is at. Null when all follow-ups are done. */
export function stageAt(plan: Pick<EffectivePlan, "stages" | "repeat" | "max">, done: number): PolicyStage | null {
  if (done >= plan.max) return null;
  return plan.stages[done] ?? { after: plan.repeat.after, unit: plan.repeat.unit, template: plan.repeat.template };
}
export const intervalText = (s: { after: number; unit: string }) => (s.after === 0 ? "the same day" : `${s.after} ${s.unit === "business_days" ? "business day" : s.unit.replace(/s$/, "")}${s.after === 1 ? "" : "s"} later`);

/** Mistakes that would make a policy useless or harmful. */
export function policyProblems(p: FollowUpPolicyData): string[] {
  const out: string[] = []; const time = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (p.enabled && !p.stages.length) out.push("Add at least one follow-up");
  if (!time.test(p.time)) out.push("Enter the preferred time as HH:MM");
  for (const s of [...p.stages, ...p.rules.flatMap((r) => r.then.stages ?? [])]) { if (s.after < 0 || s.after > 365 || !Number.isInteger(s.after)) out.push("An interval must be between 0 and 365"); if (s.time && !time.test(s.time)) out.push("Enter times as HH:MM"); }
  if (p.repeat.after < 1) out.push("Later follow-ups need at least one day between them");
  if (p.max < 1 || p.max > 20) out.push("The highest number of follow-ups must be between 1 and 20");
  if (p.days && !p.days.length) out.push("Choose at least one day for follow-ups");
  if (new Set(p.categories.map((c) => c.name.trim().toLowerCase())).size !== p.categories.length) out.push("Two categories have the same name");
  for (const r of p.rules) { if (!r.name.trim()) out.push("Give every rule a name"); if (r.when.minAmount !== null && r.when.maxAmount !== null && r.when.minAmount > r.when.maxAmount) out.push(`${r.name}: the lowest amount is above the highest`); if ((r.when.minAmount !== null || r.when.maxAmount !== null) && !r.when.currency) out.push(`${r.name}: choose the currency of the amount`); }
  return [...new Set(out)];
}

/** Which rights a change needs. Each part of the policy can be delegated on its own. */
export function policyChange(a: FollowUpPolicyData, b: FollowUpPolicyData): ("settings" | "intervals" | "rules" | "escalation")[] {
  const differ = (...k: (keyof FollowUpPolicyData)[]) => k.some((x) => JSON.stringify(a[x]) !== JSON.stringify(b[x])); const out: ReturnType<typeof policyChange> = [];
  if (differ("stages", "repeat", "max", "minGapHours")) out.push("intervals");
  if (differ("rules")) out.push("rules");
  if (differ("escalation")) out.push("escalation");
  if (differ("enabled", "startsOn", "days", "skipWeekends", "skipHolidays", "time", "mode", "priority", "manual", "reminders", "closing", "categories")) out.push("settings");
  return out;
}

// ------------------------------------------------------------------ one follow-up

export const FOLLOW_UP_STATUS = { SCHEDULED: "Scheduled", DUE_TODAY: "Due today", OVERDUE: "Overdue", IN_PROGRESS: "In progress", SENT: "Sent", AWAITING: "Awaiting response", RESPONDED: "Responded", PAUSED: "Paused", CANCELLED: "Cancelled", COMPLETED: "Completed" } as const;
export type FollowUpStatus = keyof typeof FOLLOW_UP_STATUS;
/** What a follow-up is called today. `latest`: no later follow-up exists for the same bid and the client has not answered. */
export function followUpStatus(t: { status: string; dueAt: Date | string; startedAt?: Date | string | null; sentAt?: Date | string | null; respondedAt?: Date | string | null }, o: { latest?: boolean; timezone?: string; now?: Date } = {}): FollowUpStatus {
  if (t.respondedAt) return "RESPONDED";
  if (t.status === "PAUSED") return "PAUSED";
  if (t.status === "CANCELLED") return "CANCELLED";
  if (t.status === "COMPLETED") return t.sentAt ? (o.latest ? "AWAITING" : "SENT") : "COMPLETED";
  if (t.startedAt) return "IN_PROGRESS";
  const now = o.now ?? new Date(), tz = o.timezone ?? "UTC"; const due = localParts(new Date(t.dueAt), tz).date, today = localParts(now, tz).date;
  return due < today ? "OVERDUE" : due === today ? "DUE_TODAY" : "SCHEDULED";
}

export type { FollowUpStage };
/** The subject of an answer in a chain: "Re:" once, whatever stood before it. */
export const replySubject = (s: string) => `Re: ${s.replace(/^(\s*(re|aw|sv|antw|fw|fwd|wg)\s*(\[\d+\])?\s*:\s*)+/i, "").trim()}`.slice(0, 300);
export const sameSubject = (a: string, b: string) => replySubject(a).toLowerCase() === replySubject(b).toLowerCase();

/** Message-ID, References, Subject, From and Date from pasted message headers ("Show original" in Gmail, "Message source" in Outlook), or a bare Message-ID. */
export function parseChainHeaders(text: string): { messageId: string; references: string[]; subject: string | null; from: string | null; date: string | null } | null {
  const flat = text.replace(/\r\n/g, "\n").replace(/\n[ \t]+/g, " "); const head = (n: string) => new RegExp(`^${n}\\s*:\\s*(.+)$`, "im").exec(flat)?.[1].trim() ?? null; const ids = (s: string | null) => [...(s ?? "").matchAll(/<[^<>\s]+@[^<>\s]+>/g)].map((m) => m[0]);
  const own = ids(head("Message-ID"))[0] ?? (/^\s*<?[^<>\s]+@[^<>\s]+>?\s*$/.test(text) ? `<${text.trim().replace(/^<|>$/g, "")}>` : null);
  if (!own || own.length > 500) return null;
  const refs = ids(head("References")); const before = refs.length ? refs : ids(head("In-Reply-To"));
  return { messageId: own, references: before.filter((x) => x !== own).slice(-30), subject: head("Subject"), from: /[^\s<>"]+@[^\s<>"]+/.exec(head("From") ?? "")?.[0]?.toLowerCase() ?? null, date: head("Date") };
}
