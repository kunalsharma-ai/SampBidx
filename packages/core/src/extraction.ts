import { COUNTRIES, COUNTRY_GROUPS, UNCLEAR_COUNTRIES } from "./countries";

/**
 * Private, rule-based RFQ requirement extraction (spec sections 14 and 24).
 * Runs entirely on the SampBidX server with no external AI service. It never invents a value:
 * anything it cannot find is listed as missing, and conflicting values are flagged.
 */

export interface Extracted<T> { value: T; confidence: "high" | "medium" | "low"; source: string; start: number }
export interface ExtractionResult {
  sampleSize?: Extracted<number>;
  loiMinutes?: Extracted<number>;
  incidenceRate?: Extracted<number>;
  countries: Extracted<string>[];
  ageRange?: Extracted<string>;
  gender?: Extracted<string>;
  methodologies: Extracted<string>[];
  category?: Extracted<"quantitative" | "qualitative" | "mixed">;
  audience?: Extracted<string>;
  deadline?: Extracted<string>;
  budget?: Extracted<string>;
  devices: Extracted<string>[];
  missing: string[];
  conflicts: string[];
  engine: string;
}

const QUANT = ["CAWI", "CATI", "CAPI", "online survey", "telephone survey", "face-to-face survey", "tracking study", "tracker", "survey programming", "data processing", "conjoint", "maxdiff", "U&A"];
const QUAL = ["IDI", "in-depth interview", "focus group", "FGD", "online community", "bulletin board", "ethnograph", "diary study", "recruitment only", "moderation", "transcription"];

function snippet(text: string, start: number, len: number) {
  const s = Math.max(0, start - 30);
  const e = Math.min(text.length, start + len + 30);
  return (s > 0 ? "…" : "") + text.slice(s, e).replace(/\s+/g, " ").trim() + (e < text.length ? "…" : "");
}

function all(re: RegExp, text: string) {
  return [...text.matchAll(new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g"))];
}

export function extractRfq(text: string): ExtractionResult {
  const r: ExtractionResult = { countries: [], methodologies: [], devices: [], missing: [], conflicts: [], engine: "sampbidx-rules-v1" };
  if (!text?.trim()) {
    r.missing = ["sample size", "LOI", "IR", "countries", "methodology"];
    return r;
  }
  const t = text.slice(0, 200_000);

  // Sample size
  const ns = [
    ...all(/\bn\s*[=:]\s*([\d,]{2,7})/gi, t).map((m) => ({ m, conf: "high" as const })),
    ...all(/\b([\d,]{2,7})\s*(?:completes|complete interviews|respondents|interviews|participants|responses)\b/gi, t).map((m) => ({ m, conf: "medium" as const })),
    ...all(/sample(?:\s*size)?\s*(?:of|[:=])?\s*([\d,]{2,7})/gi, t).map((m) => ({ m, conf: "high" as const })),
  ];
  const nVals = [...new Set(ns.map((x) => Number(x.m[1].replace(/,/g, ""))))].filter((v) => v > 0);
  if (ns.length) {
    const first = ns.sort((a, b) => (a.m.index ?? 0) - (b.m.index ?? 0))[0];
    r.sampleSize = { value: Number(first.m[1].replace(/,/g, "")), confidence: nVals.length > 1 ? "low" : first.conf, source: snippet(t, first.m.index ?? 0, first.m[0].length), start: first.m.index ?? 0 };
    if (nVals.length > 1) r.conflicts.push(`Several sample sizes mentioned (${nVals.join(", ")}). They may be per country; please confirm.`);
  } else r.missing.push("sample size");

  // LOI
  const lois = [...all(/\bLOI\s*(?:of|[:=~])?\s*(\d{1,3})\s*(?:min|mins|minutes)?/gi, t), ...all(/\b(\d{1,3})\s*[- ]?(?:min|mins|minute|minutes)\b(?:\s*(?:survey|interview|questionnaire|LOI))?/gi, t)];
  const loiVals = [...new Set(lois.map((m) => Number(m[1])))].filter((v) => v > 0 && v <= 240);
  if (lois.length && loiVals.length) {
    const m = lois.sort((a, b) => (a.index ?? 0) - (b.index ?? 0))[0];
    r.loiMinutes = { value: Number(m[1]), confidence: loiVals.length > 1 ? "low" : /LOI/i.test(m[0]) ? "high" : "medium", source: snippet(t, m.index ?? 0, m[0].length), start: m.index ?? 0 };
    if (loiVals.length > 1) r.conflicts.push(`Different LOIs mentioned (${loiVals.join(", ")} minutes).`);
  } else r.missing.push("LOI");

  // IR
  const irs = [...all(/\b(?:IR|incidence(?:\s*rate)?)\s*(?:of|[:=~])?\s*(\d{1,3}(?:\.\d+)?)\s*%/gi, t), ...all(/\b(\d{1,3}(?:\.\d+)?)\s*%\s*(?:IR|incidence)\b/gi, t)];
  const irVals = [...new Set(irs.map((m) => Number(m[1])))].filter((v) => v > 0 && v <= 100);
  if (irs.length && irVals.length) {
    const m = irs.sort((a, b) => (a.index ?? 0) - (b.index ?? 0))[0];
    r.incidenceRate = { value: Number(m[1]), confidence: irVals.length > 1 ? "low" : "high", source: snippet(t, m.index ?? 0, m[0].length), start: m.index ?? 0 };
    if (irVals.length > 1) r.conflicts.push(`Different incidence rates mentioned (${irVals.join("%, ")}%).`);
  } else r.missing.push("IR");

  // Countries and groups
  const seen = new Set<string>();
  for (const [group, codes] of Object.entries(COUNTRY_GROUPS)) {
    const m = new RegExp(`\\b${group.replace(/\s+/g, "\\s+")}\\b`, "i").exec(t);
    if (m && group !== "EU" ) for (const c of codes) if (!seen.has(c)) { seen.add(c); r.countries.push({ value: c, confidence: "medium", source: snippet(t, m.index, m[0].length) + ` (group ${group})`, start: m.index }); }
  }
  const aliases: Record<string, string> = { UK: "GB", USA: "US", US: "US", "U.S.": "US", "U.K.": "GB", UAE: "AE", KSA: "SA", Holland: "NL", "South Korea": "KR", Korea: "KR" };
  for (const c of COUNTRIES) {
    if (UNCLEAR_COUNTRIES.includes(c.code)) continue;
    const m = new RegExp(`\\b${c.name.replace(/\s+/g, "\\s+")}\\b`, "i").exec(t);
    if (m && !seen.has(c.code)) { seen.add(c.code); r.countries.push({ value: c.code, confidence: "high", source: snippet(t, m.index, m[0].length), start: m.index }); }
  }
  for (const [alias, code] of Object.entries(aliases)) {
    // "US" counts in capitals, but not in a headline such as "CONTACT US".
    const m = new RegExp(`${alias === "US" ? "(?<![A-Z]{2}\\s)" : ""}(^|[^A-Za-z])${alias.replace(/\./g, "\\.")}(?![A-Za-z])`).exec(t);
    if (m && !seen.has(code)) { seen.add(code); r.countries.push({ value: code, confidence: "high", source: snippet(t, m.index, m[0].length), start: m.index }); }
  }
  // Two-letter codes only in an explicit list like "Markets: US, DE, FR"
  const list = /\b(?:markets?|countries|country list|geograph(?:y|ies))\s*[:\-]\s*([A-Z]{2}(?:\s*[,/;&]\s*(?:and\s+)?[A-Z]{2})+)/.exec(t);
  if (list) for (const code of list[1].split(/[^A-Z]+/).filter(Boolean)) {
    if (COUNTRIES.some((c) => c.code === code) && !seen.has(code)) { seen.add(code); r.countries.push({ value: code, confidence: "medium", source: snippet(t, list.index, list[0].length), start: list.index }); }
  }
  if (!r.countries.length) r.missing.push("countries");

  // Age and gender
  const age = /\b(?:aged?\s*)?(\d{2})\s*(?:-|–|to)\s*(\d{2})\s*(?:years|yrs|y\/o|year olds)?\b/i.exec(t) ?? /\b(?:aged?\s*)(\d{2})\s*\+/i.exec(t);
  if (age && Number(age[1]) >= 12 && Number(age[1]) <= 99) r.ageRange = { value: age[2] ? `${age[1]}-${age[2]}` : `${age[1]}+`, confidence: "medium", source: snippet(t, age.index, age[0].length), start: age.index };
  const g = /\b(males? only|females? only|men only|women only|male and female|both genders|nat(?:ional)?\s*rep|gender[: ]+\w+)\b/i.exec(t);
  if (g) r.gender = { value: g[1], confidence: "medium", source: snippet(t, g.index, g[0].length), start: g.index };

  // Methodology and category
  for (const k of [...QUANT, ...QUAL]) {
    const m = new RegExp(`\\b${k.replace(/[&]/g, "\\&")}`, "i").exec(t);
    if (m) r.methodologies.push({ value: k, confidence: "high", source: snippet(t, m.index, m[0].length), start: m.index });
  }
  const hasQual = r.methodologies.some((m) => QUAL.includes(m.value));
  const hasQuant = r.methodologies.some((m) => QUANT.includes(m.value)) || (!hasQual && (!!r.loiMinutes || !!r.incidenceRate));
  if (hasQuant || hasQual) {
    const value = hasQuant && hasQual ? "mixed" : hasQual ? "qualitative" : "quantitative";
    const src = r.methodologies[0] ?? r.loiMinutes ?? r.incidenceRate!;
    r.category = { value, confidence: r.methodologies.length ? "high" : "low", source: src.source, start: src.start };
  } else r.missing.push("methodology");

  // Audience
  const aud = /\b(?:target(?:\s*audience)?|audience|respondents?\s*(?:are|:)|TG)\s*[:\-]?\s*([^\n.;]{3,120})/i.exec(t);
  if (aud) r.audience = { value: aud[1].trim(), confidence: "medium", source: snippet(t, aud.index, aud[0].length), start: aud.index };
  else r.missing.push("audience");

  // Deadline
  const dl = /\b(?:deadline|due|by|before|needed by|submit by)\s*[:\-]?\s*(\d{4}-\d{2}-\d{2}|\d{1,2}(?:st|nd|rd|th)?\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?:\s+\d{4})?|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?)/i.exec(t);
  if (dl) r.deadline = { value: dl[1], confidence: "medium", source: snippet(t, dl.index, dl[0].length), start: dl.index };

  // Budget
  const bud = /\bbudget\s*(?:of|is|[:=~])?\s*((?:USD|EUR|GBP|INR|\$|€|£|₹)\s*[\d,]+(?:\.\d+)?\s*[kKmM]?|[\d,]+(?:\.\d+)?\s*(?:USD|EUR|GBP|INR))/i.exec(t);
  if (bud) r.budget = { value: bud[1], confidence: "high", source: snippet(t, bud.index, bud[0].length), start: bud.index };

  for (const d of ["mobile", "desktop", "tablet", "smartphone"]) {
    const m = new RegExp(`\\b${d}\\b`, "i").exec(t);
    if (m) r.devices.push({ value: d, confidence: "medium", source: snippet(t, m.index, m[0].length), start: m.index });
  }
  return r;
}
