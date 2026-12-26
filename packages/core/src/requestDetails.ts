/**
 * Second reading of a pasted request, on top of extractRfq: values that need the organisation's own lists or a fixed format.
 * Fixed rules only. Whatever is not clearly in the text stays empty.
 */
import { countryByCode } from "./countries";
import type { ExtractionResult } from "./extraction";
import { segmentLabel } from "./rateSegments";

export interface RequestLists { industries: string[]; languages: string[]; methodologies: string[]; audiences: string[]; genders: string[]; segments: { panel: string; name: string }[] }
export interface RequestDetails {
  industry: string | null; languages: string[]; methodology: string | null; gender: string | null; segment: string | null; phone: string | null;
  /** Sample named beside a country, for example "US 500, Germany 300" */
  countrySamples: Record<string, number>; dueDate: string | null; budget: string | null; currency: string | null; duration: string | null;
}
/** Industries that are also everyday words in a research request. They are chosen by hand, never read from the text. */
const NOT_A_TOPIC = new Set(["market research", "research services", "social research", "fieldwork & data collection", "panel & survey platforms", "translation & localization", "internet", "online media", "design", "consulting", "customer experience", "human resources", "outsourcing & offshoring", "public service", "other industries", "army", "navy", "marines"]);
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
const has = (text: string, phrase: string) => new RegExp(`(^|[^\\p{L}\\p{N}])${esc(phrase)}(?![\\p{L}\\p{N}])`, "iu").test(text);
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const NAMES: Record<string, string> = { US: "US|USA|U\\.S\\.|United States", GB: "UK|U\\.K\\.|United Kingdom|Great Britain", AE: "UAE|United Arab Emirates" };
const CURRENCY: Record<string, string> = { $: "USD", "€": "EUR", "£": "GBP", "₹": "INR" };

/** "2027-01-15", "15th January 2027" or "Jan 15" as a date. A date without a year is the next one after `today`. */
export function readDate(v: string, today = new Date()): string | null {
  const iso = /\d{4}-\d{2}-\d{2}/.exec(v); let y = 0, m = -1, d = 0;
  if (iso) [y, m, d] = iso[0].split("-").map(Number).map((n, i) => (i === 1 ? n - 1 : n));
  else {
    const mm = /[a-z]{3,}/gi; let w; while ((w = mm.exec(v))) { m = MONTHS.indexOf(w[0].slice(0, 3).toLowerCase()); if (m >= 0) break; }
    d = Number(/\b(\d{1,2})(?:st|nd|rd|th)?\b/i.exec(v.replace(/\d{4}/, ""))?.[1] ?? 0); y = Number(/\b(20\d{2})\b/.exec(v)?.[1] ?? 0);
    if (m < 0 || !d) return null;
    if (!y) { y = today.getUTCFullYear(); if (Date.UTC(y, m, d) < Date.UTC(y, today.getUTCMonth(), today.getUTCDate())) y++; }
  }
  const x = new Date(Date.UTC(y, m, d));
  return x.getUTCMonth() === m && x.getUTCDate() === d ? x.toISOString().slice(0, 10) : null;
}

export function readBudget(v: string): { amount: string; currency: string | null } | null {
  const n = /([\d,]+(?:\.\d+)?)\s*([kKmM])?/.exec(v); if (!n) return null;
  const amount = Number(n[1].replace(/,/g, "")) * (/k/i.test(n[2] ?? "") ? 1000 : /m/i.test(n[2] ?? "") ? 1_000_000 : 1);
  const cur = /USD|EUR|GBP|INR/i.exec(v)?.[0].toUpperCase() ?? CURRENCY[/[$€£₹]/.exec(v)?.[0] ?? ""] ?? null;
  return amount > 0 ? { amount: String(Math.round(amount * 100) / 100), currency: cur } : null;
}

const ROLE = "(?:departments?|professionals?|managers?|decision[- ]makers?|directors?|heads?|executives?|teams?|staff|specialists?|engineers?|buyers?|users?|owners?)";
const SHORT: [RegExp, RegExp][] = [
  [/^information technology/i, new RegExp(`\\bIT\\s+${ROLE}`)], [/^human resource/i, new RegExp(`\\bHR\\s+${ROLE}`)], [/^(medical )?doctors/i, /\b(physicians|doctors)\b/i],
  [/^nurs/i, /\bnurses\b/i], [/^pharmacy/i, /\bpharmacists\b/i], [/^dental prof/i, /\bdentists\b/i], [/^care giver prof/i, /\bprofessional caregivers\b/i], [/^home user care/i, /\b(home|family) caregivers\b/i],
];
/**
 * The rate card segment a request is about. The full name wins. Otherwise a main part of the name counts: two words
 * anywhere ("Information Technology"), one word only next to a role or patients ("marketing managers", "diabetes patients").
 * When two segments fit equally well nothing is chosen, because a wrong segment means a wrong price.
 */
export function segmentInText(text: string, segments: { panel: string; name: string }[]): { panel: string; name: string } | null {
  const full = [...segments].sort((a, b) => b.name.length - a.name.length).find((s) => s.name.length > 3 && has(text, s.name) && (/\s/.test(s.name) || !/^patient/i.test(s.panel)));
  if (full && /\s/.test(full.name)) return full;
  const fits = segments.filter((s) => SHORT.some(([n, re]) => n.test(s.name) && re.test(text)) || s.name.split(/[&/,()]|\band\b|\bor\b/i).map((p) => p.replace(/\b(department|professionals?)\b/gi, "").trim()).some((p) => {
    if (p.length < 4) return false;
    if (/\s/.test(p)) return has(text, p);
    const w = esc(p); return new RegExp(`(^|[^\\p{L}])${w}\\s+${/^patient/i.test(s.panel) ? "patients?" : ROLE}(?![\\p{L}])`, "iu").test(text) || (/^patient/i.test(s.panel) && new RegExp(`(?:patients?|people|adults|respondents)\\s+(?:with|suffering from|diagnosed with)\\s+(?:\\S+\\s+){0,2}${w}(?![\\p{L}])`, "iu").test(text));
  }));
  return fits.length === 1 ? fits[0] : full ?? null;
}

export function requestDetails(text: string, ex: ExtractionResult, lists: RequestLists, today = new Date()): RequestDetails {
  const t = text.slice(0, 200_000);
  const first = (list: string[]) => [...list].sort((a, b) => b.length - a.length).find((x) => x.length > 2 && has(t, x)) ?? null;
  const languages = lists.languages.filter((l) => has(t, l) && !lists.languages.some((x) => x !== l && x.toLowerCase().startsWith(`${l.toLowerCase()} (`) && has(t, x)));
  // "Technology and Software" also counts when only one of its words is used, "Food and Beverages" the same way.
  const topics = lists.industries.filter((i) => !NOT_A_TOPIC.has(i.toLowerCase()));
  const industry = first(topics) ?? topics.find((i) => i.split(/\s+and\s+|\s*\/\s*/i).some((p) => p.length > 5 && has(t, p))) ?? null;
  const alias: Record<string, RegExp> = { CAWI: /cawi|online survey/i, CATI: /cati|telephone survey|phone survey/i, CAPI: /capi|face[- ]to[- ]face/i, IDI: /\bidis?\b|in-?depth interview/i, FGD: /\bfgds?\b|focus group/i };
  const methodology = first(lists.methodologies) ?? lists.methodologies.find((m) => Object.entries(alias).some(([k, re]) => m.includes(k) && re.test(t))) ?? null;
  const g = ex.gender?.value.toLowerCase() ?? "";
  const gender = (/female|women/.test(g) && !/male and/.test(g) && lists.genders.find((x) => /^female/i.test(x))) || (/^(male|men)/.test(g) && !/and female/.test(g) && lists.genders.find((x) => /^male/i.test(x))) || (/nat/.test(g) && lists.genders.find((x) => /^nat/i.test(x))) || null;
  const seg = segmentInText(t, lists.segments);
  const countrySamples: Record<string, number> = {};
  for (const c of ex.countries) {
    const name = NAMES[c.value] ?? esc(countryByCode(c.value)?.name ?? c.value);
    const num = "(?:n\\s*=\\s*)?(\\d{1,3}(?:,\\d{3})+|\\d{2,6})(?!\\s*(?:min|%|years|yrs|-|–|\\d))";
    const m = new RegExp(`(?:^|[^A-Za-z])(?:${name})\\s*[:=(\\-–]?\\s*${num}`, "i").exec(t) ?? new RegExp(`${num}\\s*(?:completes|respondents|interviews)?\\s*(?:in|from)\\s+(?:the\\s+)?(?:${name})(?![A-Za-z])`, "i").exec(t);
    if (m) countrySamples[c.value] = Number(m[1].replace(/,/g, ""));
  }
  // One number for one of several countries is most likely the total, so it only counts when most countries have their own.
  const own = Object.keys(countrySamples).length;
  const phone = /(?:phone|tel|telephone|mobile|mob|cell|call|direct|[mt])\s*[.:]\s*(\+?\d[\d ()./-]{7,20}\d)/i.exec(t)?.[1].trim() ?? null;
  const b = ex.budget ? readBudget(ex.budget.value) : null;
  const dur = /\b(?:project duration|duration|timeline)\s*(?:is|of|[:=])?\s*(\d{1,2}\s*(?:weeks?|months?))\b/i.exec(t)?.[1] ?? null;
  return { industry, languages, methodology, gender, segment: seg ? segmentLabel(seg) : null, phone, countrySamples: own > 1 || ex.countries.length === 1 ? countrySamples : {}, dueDate: ex.deadline ? readDate(ex.deadline.value, today) : null, budget: b?.amount ?? null, currency: b?.currency ?? null, duration: dur };
}
