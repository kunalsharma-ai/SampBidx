import { hubField, KEEP_EXTRA, toCountryCode, type FieldMap, type HubProfile } from "./onboardingHub";
import { joinPhone } from "./registration";

/** What an administrator sets for one field of SampBidx, next to where its value comes from. Used by the forms and by SampForce. */
export interface MapRule {
  /** Without a value the record is held back (requests) or marked as incomplete (forms) */
  required?: boolean;
  /** Used when nothing was sent */
  default?: string;
  /** How dates are written when they are not year first */
  dates?: "DMY" | "MDY";
  /** Country added to phone numbers without a country code */
  phoneCountry?: string;
  /** Their word and ours, for lists */
  values?: Record<string, string>;
}
export type MapRules = Record<string, MapRule>;
export type ValueKind = "text" | "long" | "number" | "date" | "country" | "countries" | "list" | "phone" | "email" | "priority" | "currency";
export interface MapProblem { field: string; message: string; blocking: boolean }

const txt = (v: unknown): string => (v === null || v === undefined ? "" : typeof v === "object" ? (Array.isArray(v) ? v.map(txt).filter(Boolean).join(", ") : JSON.stringify(v)) : String(v)).trim();
const items = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => (x && typeof x === "object" ? txt((x as Record<string, unknown>).name ?? (x as Record<string, unknown>).code ?? x) : txt(x))) : txt(v).split(/[,;\n|]+/)).map((x) => x.trim()).filter(Boolean);

/** Reads a date as year first, or in the order the rule names. Returns an ISO text, or null when it is not a real date. */
export function readGivenDate(v: unknown, order?: "DMY" | "MDY"): string | null {
  const s = txt(v);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    // The 31st of February is not a date, although JavaScript would read it as the 3rd of March
    const [y, mo, da] = s.slice(0, 10).split("-").map(Number), day = new Date(Date.UTC(y, mo - 1, da)), d = new Date(s);
    return day.getUTCMonth() === mo - 1 && day.getUTCDate() === da && !Number.isNaN(+d) ? d.toISOString() : null;
  }
  const m = /^(\d{1,2})[./ -](\d{1,2})[./ -](\d{4})$/.exec(s);
  if (m) {
    if (!order && Number(m[1]) <= 12 && Number(m[2]) <= 12 && m[1] !== m[2]) return null; // 03/04/2027 can be two days: only the rule decides
    const dayFirst = order ? order === "DMY" : Number(m[1]) > 12;
    const [d, mo] = dayFirst ? [Number(m[1]), Number(m[2])] : [Number(m[2]), Number(m[1])];
    const at = new Date(Date.UTC(Number(m[3]), mo - 1, d));
    return at.getUTCMonth() === mo - 1 && at.getUTCDate() === d ? at.toISOString() : null;
  }
  if (/^\d{1,2}[ -][A-Za-z]{3,9}[ -,]+\d{4}$/.test(s) || /^[A-Za-z]{3,9} \d{1,2},? \d{4}$/.test(s)) { const d = new Date(`${s.replace(/-/g, " ")} UTC`); return Number.isNaN(+d) ? null : d.toISOString(); }
  return null;
}

const swap = (v: string, values?: Record<string, string>) => { if (!values) return v; const k = Object.keys(values).find((x) => x.trim().toLowerCase() === v.toLowerCase()); return k ? values[k] : v; };

/** Applies one rule. `problem` says why a value could not be used; the value itself is then still kept by the caller. */
export function applyRule(kind: ValueKind, given: unknown, rule: MapRule = {}): { value: string | string[] | number | null; problem?: string } {
  const none = !txt(given);
  const v = none ? rule.default ?? "" : given;
  if (!txt(v)) return { value: null };
  if (kind === "list") return { value: items(v).map((x) => swap(x, rule.values)) };
  if (kind === "countries") {
    const all = items(v).map((x) => swap(x, rule.values)), codes = all.map((x) => toCountryCode(x));
    const bad = all.filter((_, i) => !codes[i]);
    return { value: [...new Set(codes.filter((c): c is string => !!c))], ...(bad.length ? { problem: `Unknown country: ${bad.slice(0, 5).join(", ")}` } : {}) };
  }
  const s = swap(txt(v), rule.values);
  if (kind === "country") { const c = toCountryCode(s); return c ? { value: c } : { value: null, problem: `Unknown country: ${s.slice(0, 60)}` }; }
  if (kind === "number") { const n = Number(s.replace(/[\s,]/g, "").replace(/^[^\d.-]+/, "").replace(/%$/, "")); return Number.isFinite(n) && /\d/.test(s) ? { value: n } : { value: null, problem: `"${s.slice(0, 60)}" is not a number` }; }
  if (kind === "date") { const d = readGivenDate(s, rule.dates); return d ? { value: d } : { value: null, problem: `"${s.slice(0, 40)}" is not a clear date. Choose the order of day and month in the field mapping.` }; }
  if (kind === "phone") return { value: joinPhone(rule.phoneCountry ?? null, s) };
  if (kind === "email") return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? { value: s.toLowerCase() } : { value: null, problem: `"${s.slice(0, 80)}" is not an email address` };
  if (kind === "priority") { const p = s.toUpperCase(); return ["LOW", "NORMAL", "HIGH", "URGENT"].includes(p) ? { value: p } : { value: null, problem: `Unknown priority: ${s.slice(0, 40)}` }; }
  if (kind === "currency") { const c = s.toUpperCase(); return /^[A-Z]{3}$/.test(c) ? { value: c } : { value: null, problem: `Unknown currency: ${s.slice(0, 20)}` }; }
  return { value: s };
}

const HUB_KINDS: Record<string, ValueKind> = { phone: "phone", incorporatedOn: "date", startDate: "date" };
/** Rules for the fields of an onboarding form. A value that cannot be read stays as the form sent it, and the problem is named. */
export function applyProfileRules(profile: HubProfile, rules: MapRules): { profile: HubProfile; problems: MapProblem[] } {
  const out: HubProfile = { ...profile }, problems: MapProblem[] = [];
  for (const [key, rule] of Object.entries(rules)) {
    const f = hubField(key); if (!f) continue;
    const kind: ValueKind = f.rule === "list" ? "list" : key === "country" ? "country" : HUB_KINDS[key] ?? "text";
    const res = applyRule(kind, out[key], rule);
    if (res.problem) problems.push({ field: key, message: `${f.label}: ${res.problem}`, blocking: false });
    else if (res.value !== null && (!Array.isArray(res.value) || res.value.length)) out[key] = Array.isArray(res.value) ? res.value : kind === "date" ? String(res.value).slice(0, 10) : String(res.value);
    if (rule.required && !txt(out[key])) problems.push({ field: key, message: `${f.label} is missing`, blocking: true });
  }
  return { profile: out, problems };
}

/** "_extra:Their budget" keeps an answer under Additional information with a name of our own. */
export const extraLabel = (target: string | undefined) => (target?.startsWith(`${KEEP_EXTRA}:`) ? target.slice(KEEP_EXTRA.length + 1).trim() || null : null);
export const isExtra = (target: string | undefined) => target === KEEP_EXTRA || !!target?.startsWith(`${KEEP_EXTRA}:`);
export type { FieldMap };
