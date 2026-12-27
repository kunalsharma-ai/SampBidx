/**
 * The shape of a bid for each service or methodology: which columns the country list has, what is counted,
 * and what one unit of the price is. The form, the price lines, the PDF, e-mails and the client portal all read it from here.
 *
 * A methodology is an entry of Master Data, so it is recognised by its name. Entries nobody foresaw get the general format of the study type.
 */
import { COUNTRIES } from "./countries";
import { isPassed } from "./pricing";
import { catalogueRateKey } from "./catalogue";

export type BidPart = "quantitative" | "qualitative" | "other";
export type Values = Record<string, unknown>;
export interface FormatField { k: string; label: string; kind: "num" | "segment" | "one" | "many"; list?: string; max?: number; /** Text behind the figure in a sentence */ unit?: string }

const f = (k: string, label: string, kind: FormatField["kind"], o: Partial<FormatField> = {}): FormatField => ({ k, label, kind, ...o });
export const FORMAT_FIELDS: FormatField[] = [
  f("methodology", "Methodology", "one", { list: "methodologies" }), f("segment", "Panel / Segment", "segment"), f("sessions", "Groups", "num", { max: 10_000 }), f("sampleSize", "Sample (N)", "num", { max: 10_000_000 }), f("perSession", "People per group", "num", { max: 1000, unit: "people per group" }),
  f("loi", "LOI (min)", "num", { max: 600 }), f("ir", "IR (%)", "num", { max: 100 }), f("duration", "Duration (min)", "num", { max: 1440, unit: "minutes" }), f("days", "Days", "num", { max: 730, unit: "days" }), f("tasks", "Tasks per person", "num", { max: 1000, unit: "tasks per person" }),
  f("products", "Products per person", "num", { max: 1000, unit: "products per person" }), f("locations", "Cities / locations", "num", { max: 10_000, unit: "cities / locations" }), f("setting", "Setting", "one", { list: "settings" }), f("recruitment", "Recruitment", "one", { list: "recruitment" }), f("incentive", "Incentive", "one", { list: "incentives" }), f("deliverables", "Deliverables", "many", { list: "deliverables" }),
  f("audience", "Target audience", "one", { list: "audiences" }), f("languages", "Language", "many", { list: "languages" }), f("age", "Age", "one", { list: "ages" }), f("gender", "Gender", "one", { list: "genders" }),
];
const field = new Map(FORMAT_FIELDS.map((x) => [x.k, x]));

export interface BidFormat {
  key: string; name: string; match: RegExp | null;
  /** Study types it is offered for */
  parts: BidPart[];
  /** Columns in the order of the form */
  fields: string[];
  /** The column that is multiplied by the price, its heading and one of its units */
  qty: "sampleSize" | "sessions"; quantity: string; unit: [one: string, many: string];
  /** Heading of the price */
  price: string;
  /** Segment-wise rate cards hold a price for one complete. They only price formats that are sold that way. */
  card: boolean;
  /** Sentences for the scope of work on the quotation */
  scope: string;
}
const WHO = ["audience", "languages", "age", "gender"];
const SURVEY = ["segment", "sampleSize", "loi", "ir", "audience", "methodology", "languages", "age", "gender"];
const CPI = { qty: "sampleSize", quantity: "Sample (N)", unit: ["complete", "completes"], price: "CPI", card: true } as const;
const survey = (key: string, name: string, match: RegExp | null, scope: string, extra: string[] = []): BidFormat => ({ key, name, match, parts: ["quantitative"], fields: [...SURVEY.slice(0, 4), ...extra, ...SURVEY.slice(4)], ...CPI, unit: ["complete", "completes"], scope });
const qual = (key: string, name: string, match: RegExp | null, quantity: string, unit: [string, string], fields: string[], scope: string, qty: BidFormat["qty"] = "sampleSize"): BidFormat => ({ key, name, match, parts: ["qualitative"], fields: ["methodology", qty, ...fields, "recruitment", "incentive", "deliverables", ...WHO], qty, quantity, unit, price: `Price per ${unit[0]}`, card: false, scope });
const service = (key: string, name: string, match: RegExp | null, quantity: string, unit: [string, string], fields: string[], scope: string): BidFormat => ({ key, name, match, parts: ["other"], fields: ["methodology", "sampleSize", ...fields], qty: "sampleSize", quantity, unit, price: `Price per ${unit[0]}`, card: false, scope });

/** The first match counts, so the narrower names stand first. */
export const BID_FORMATS: BidFormat[] = [
  { key: "recruitment", name: "Recruitment only", match: /\brecruit(ment|ing)?\b/i, parts: ["quantitative", "qualitative", "other"], fields: ["methodology", "sampleSize", "ir", "setting", "incentive", ...WHO], qty: "sampleSize", quantity: "Recruits", unit: ["recruit", "recruits"], price: "Price per recruit", card: false, scope: "We recruit and screen the participants against the agreed screener, confirm them and share the final participant list. Interviewing and moderation are done by the client." },
  { key: "mystery", name: "Mystery shopping", match: /myster(y|ious)\s*(shop|visit|audit|call)/i, parts: ["quantitative", "qualitative"], fields: ["methodology", "sampleSize", "locations", "duration", "recruitment", "deliverables", "audience", "languages"], qty: "sampleSize", quantity: "Visits", unit: ["visit", "visits"], price: "Price per visit", card: false, scope: "Trained shoppers carry out the visits against the agreed scenario and complete a structured report for each one. Every report is checked before it is delivered." },
  { key: "transcription", name: "Transcription", match: /transcri(pt|b)/i, ...pick(service("", "", null, "Audio hours", ["audio hour", "audio hours"], ["languages", "deliverables"], "We transcribe the recordings and check every transcript against the audio.")) },
  { key: "translation", name: "Translation", match: /translat/i, ...pick(service("", "", null, "Words", ["word", "words"], ["languages", "deliverables"], "Native speakers translate the material, and a second linguist proofreads it.")) },
  { key: "programming", name: "Programming and hosting", match: /programming|scripting|hosting/i, ...pick(service("", "", null, "Surveys", ["survey", "surveys"], ["loi", "languages", "deliverables"], "We program, test and host the questionnaire, and share a test link for approval before launch.")) },
  { key: "processing", name: "Data processing and coding", match: /data\s*(processing|entry|cleaning)|tabulation|\bcoding\b/i, ...pick(service("", "", null, "Records", ["record", "records"], ["languages", "deliverables"], "We clean the data, code open answers against an agreed code frame and deliver the files in the agreed format.")) },
  { key: "reporting", name: "Report writing", match: /report/i, ...pick(service("", "", null, "Reports", ["report", "reports"], ["languages", "deliverables"], "We analyse the results and deliver the report in the agreed format, with one round of changes included.")) },
  { key: "management", name: "Project management", match: /project\s*management/i, ...pick(service("", "", null, "Hours", ["hour", "hours"], ["languages", "deliverables"], "A named project manager plans the work, coordinates everybody involved and reports progress.")) },
  { key: "moderation", name: "Moderation", match: /\bmoderat/i, ...pick(service("", "", null, "Sessions", ["session", "sessions"], ["duration", "setting", "languages", "deliverables"], "An experienced moderator prepares and leads the sessions along the agreed discussion guide.")), parts: ["qualitative", "other"] },
  qual("fgd", "Focus group (FGD)", /focus\s*group|\bfgds?\b|group\s*discussion|\b(mini|online)\s*groups?\b|\b(dyads?|triads?)\b|workshop/i, "Groups", ["group", "groups"], ["perSession", "duration", "setting"], "We recruit the participants, provide the venue or online platform, moderate each group along the agreed discussion guide and record it.", "sessions"),
  qual("community", "Online community", /communit|bulletin\s*board|\bmroc\b/i, "Participants", ["participant", "participants"], ["days", "tasks"], "We recruit the participants, set up the online community, moderate it every day and post the agreed tasks."),
  qual("diary", "Diary study", /diar(y|ies)/i, "Participants", ["participant", "participants"], ["days", "tasks"], "We recruit the participants, brief them, remind them of their entries and check the entries while the study is running."),
  qual("ethnography", "Ethnography", /ethnograph|shop[- ]?along|accompanied|in[- ]?home\s*visit|home\s*visit|observation/i, "Visits", ["visit", "visits"], ["duration", "setting"], "A researcher spends the agreed time with each participant in their own surroundings, observes, asks and documents what happens."),
  qual("usability", "Usability test", /usability|\bux\b|user\s*test/i, "Sessions", ["session", "sessions"], ["duration", "setting"], "Each participant works through the agreed tasks with a moderator, and the session is recorded."),
  qual("idi", "In-depth interview (IDI)", /in-?\s?depth|\b(tele)?-?\s?(idi|tdi)s?\b|expert\s*interview|\bkii\b|key\s*informant/i, "Interviews", ["interview", "interviews"], ["duration", "setting"], "We recruit the participants and carry out one-to-one interviews along the agreed discussion guide."),
  survey("ihut", "Product test (IHUT)", /\bihuts?\b|\bhuts?\b|product\s*test|home\s*use/i, "Participants receive the product, use it at home for the agreed time and then answer the questionnaire.", ["products", "days"]),
  survey("clt", "Central location test (CLT)", /\bclts?\b|central\s*location|hall\s*test/i, "Participants are invited to a central location, test the products there and answer the questionnaire on site.", ["products", "locations"]),
  survey("cati", "Telephone survey (CATI)", /\bcati\b|telephone|\bphone\b/i, "Trained interviewers conduct the interviews by telephone with a programmed questionnaire. A share of the calls is monitored for quality."),
  survey("capi", "Face-to-face survey (CAPI)", /\bcapi\b|\btapi\b|face[- ]to[- ]face|\bf2f\b|door[- ]to[- ]door|intercept/i, "Trained interviewers conduct the interviews in person on tablets. A share of the interviews is checked by supervisors.", ["locations"]),
  survey("papi", "Paper survey (PAPI)", /\bpapi\b|paper/i, "Trained interviewers conduct the interviews in person on paper, and the answers are entered and checked afterwards.", ["locations"]),
  survey("sample", "Sample only", /sample\s*only|panel\s*sample/i, "We supply the respondents for a survey that is programmed and hosted by the client, and manage the quotas."),
  survey("cawi", "Online survey (CAWI)", /\bcawi\b|online\s*(survey|panel|quant)|web\s*survey/i, "Respondents from our panels answer the programmed questionnaire online. Every complete passes our quality checks before delivery."),
];
/** Used until a methodology is chosen, and for entries without a format of their own. */
export const GENERAL_FORMATS: Record<BidPart, BidFormat> = {
  quantitative: survey("quantitative", "Survey", null, ""),
  qualitative: qual("qualitative", "Qualitative study", null, "Participants", ["participant", "participants"], ["duration", "setting"], ""),
  other: { ...service("other", "Service", null, "Quantity", ["unit", "units"], ["languages", "deliverables"], ""), card: true },
};
function pick({ key: _k, name: _n, match: _m, ...rest }: BidFormat) { return rest; }

/** The bid field that the "from / to" columns of a service's price list refer to. */
export const bandField = (x: BidFormat): "duration" | "days" | "loi" | null => x.parts[0] === "quantitative" && x.fields.includes("loi") ? "loi" : (["duration", "days", "loi"] as const).find((k) => x.fields.includes(k)) ?? null;
/**
 * Which rate card belongs to a methodology: the key of its format, or "own:…" for an entry the organisation added itself.
 * Null for a bid without a methodology, which only the general survey card can price.
 */
export function serviceKey(methodology: unknown): string | null { const t = text(methodology); return t ? knownFormat(t)?.key ?? `own:${t.toLowerCase().replace(/\s+/g, " ").slice(0, 100)}` : null; }
export const formatByKey = (key: string | null | undefined): BidFormat | null => BID_FORMATS.find((x) => x.key === key) ?? null;

const text = (v: unknown) => (v === undefined || v === null ? "" : Array.isArray(v) ? v.join(", ") : String(v).trim());
const number = (v: unknown) => (text(v) !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
const partOf = (category: string): BidPart => (category === "qualitative" ? "qualitative" : category === "other" ? "other" : "quantitative");

/**
 * A row for a service of the catalogue (see catalogue.ts) carries the key of the service in `svc` and its own unit, so it is never
 * recognised by its name: "Report design" of a creative agency is not the report of a survey.
 */
export function catalogueFormat(v: Values): BidFormat | null {
  const svc = text(v.svc); if (!svc) return null; const one = (text(v.unit) || "unit").toLowerCase(), many = /s$/.test(one) ? one : `${one}s`;
  return { ...GENERAL_FORMATS.other, key: catalogueRateKey(svc, text(v.prd)), name: text(v.methodology) || "Service", fields: ["methodology", "sampleSize"], unit: [one, many], price: `Price per ${one}`, card: false };
}
/** The format to fill in for these values. */
export const formatForValues = (v: Values, category: string): BidFormat => catalogueFormat(v) ?? formatFor(v.methodology, category);
export const knownFormat = (methodology: unknown): BidFormat | null => { const t = text(methodology); return t ? BID_FORMATS.find((x) => x.match!.test(t)) ?? null : null; };
/** The format to fill in for this methodology. */
export const formatFor = (methodology: unknown, category: string): BidFormat => knownFormat(methodology) ?? GENERAL_FORMATS[partOf(category)];
/**
 * The format that saved values are in. Bids from before the formats counted participants also for focus groups:
 * without a number of groups they keep doing so.
 */
export function formatOf(v: Values, category: string): BidFormat {
  const x = formatForValues(v, category);
  return x.qty === "sessions" && (number(v.sessions) === null || text(v.participants)) ? GENERAL_FORMATS.qualitative : x;
}
/** True when a methodology belongs to the study type. Own entries that are not recognised belong to every one. */
export const fitsStudyType = (methodology: string, category: string) => { const x = knownFormat(methodology); return !x || x.parts.includes(partOf(category)); };
/** Quantity of a country that is multiplied by its price. Null: not entered yet. */
export const formatQuantity = (v: Values, category: string): number | null => number(v[formatOf(v, category).qty]);
/** The same, with zero for a country that is not quoted. */
export const quotedQuantity = (v: Values, category: string) => (isPassed(v.feasibility) ? 0 : formatQuantity(v, category) ?? 0);
/** People who take part, for lists that compare the size of studies. */
export const formatPeople = (v: Values, category: string) => { const n = formatQuantity(v, category); return n !== null && formatOf(v, category).qty === "sessions" ? n * (number(v.perSession) ?? 1) : n; };

/** Heading of a field in one format, for example "Interviews" for the sample of in-depth interviews. */
export function formatField(k: string, x: BidFormat): FormatField {
  const d = field.get(k)!;
  return k === x.qty ? { ...d, label: x.quantity } : k === "methodology" && x.parts[0] === "other" ? { ...d, label: "Service" } : d;
}
/** Columns for a list of countries. Rows with different methodologies share one list; a column that is counted differently gets a neutral heading. */
export function formatColumns(rows: Values[], category: string, fallback?: unknown): FormatField[] {
  const used = [...new Set(rows.length ? rows.map((v) => formatForValues(v, category)) : [formatFor(fallback, category)])];
  const keys = new Set(used.flatMap((x) => x.fields));
  // In a general format nothing that was entered earlier may disappear from view.
  for (const v of rows) if (!v.svc && !knownFormat(v.methodology)) for (const d of FORMAT_FIELDS) if (text(v[d.k])) keys.add(d.k);
  const first = used.reduce((a, x) => (x.fields.length > a.fields.length ? x : a), used[0]).fields;
  const order = [...first, ...FORMAT_FIELDS.map((d) => d.k).filter((k) => !first.includes(k))].filter((k) => keys.has(k));
  return order.map((k) => { const labels = new Set(used.filter((x) => x.fields.includes(k)).map((x) => formatField(k, x).label)); return labels.size === 1 ? { ...field.get(k)!, label: [...labels][0] } : labels.size ? { ...field.get(k)!, label: k === "methodology" ? "Methodology" : "Quantity" } : field.get(k)!; });
}
/** True when the field means something for the methodology of this row. */
export const usesField = (v: Values, k: string, category: string) => { const x = formatForValues(v, category); return x.fields.includes(k) || (!v.svc && !knownFormat(v.methodology) && text(v[k]) !== ""); };

/** Values after another methodology was chosen. Figures that count something else in the new format are dropped, so that 500 completes never become 500 groups. */
export function changeMethodology(v: Values, methodology: string, category: string): Values {
  const was = formatFor(v.methodology, category), now = formatFor(methodology, category);
  const next: Values = { ...v, methodology };
  if (was === now) return next;
  const same = was.unit[0] === now.unit[0] && was.qty === now.qty;
  for (const d of FORMAT_FIELDS) if (d.k !== "methodology" && (!now.fields.includes(d.k) || (!same && ["sampleSize", "sessions"].includes(d.k)))) delete next[d.k];
  if (!same) { delete next.feasibility; delete next.cpi; delete next.participants; }
  return next;
}

/** "4 groups, 8 people per group, 90 minutes": the format in one line, without prices. */
export function formatSummary(v: Values, category: string): string {
  const x = formatOf(v, category); const n = formatQuantity(v, category);
  const more = x.fields.flatMap((k) => { const d = field.get(k)!; const t = text(v[k]); return k === x.qty || !t ? [] : d.unit ? [`${t} ${d.unit}`] : k === "loi" ? [`LOI ${t} min`] : k === "ir" ? [`IR ${t}%`] : ["setting", "recruitment", "incentive"].includes(k) ? [`${d.label.toLowerCase()}: ${t}`] : []; });
  return [n === null ? "" : `${n.toLocaleString("en-US")} ${x.unit[n === 1 ? 0 : 1]}`, ...more].filter(Boolean).join(", ");
}
/** Name of a price line: "Germany: Focus group (FGD)" */
export const formatLineLabel = (country: string, v: Values, category: string) => `${country}: ${v.groupName ? `${text(v.groupName)}, ` : ""}${text(v.segment) || text(v.methodology) || formatOf(v, category).unit[1]}`;

// ------------------------------------------------------------------ target groups
/**
 * A bid can quote several target groups. Each has its own countries, industry, service and figures, and in a bid with both study types its own part.
 * The first group is kept in the values of the country itself, further ones in `values.groups` under "g2", "g3" and so on.
 * A country that only belongs to a further group has `off` set, so that nothing is quoted for the first one.
 */
export interface SpecPart { /** "US", or "US:g2" for a further group */ key: string; country: string; group: string; part: BidPart; values: Values }
export interface GroupMeta { id: string; name: string; industry: string; part: BidPart }
const META = ["groupName", "industry", "part"];
const isValues = (v: unknown): v is Values => !!v && typeof v === "object" && !Array.isArray(v);
const groupsIn = (v: Values): [string, Values][] => (isValues(v.groups) ? Object.entries(v.groups).filter((e): e is [string, Values] => /^g\d{1,3}$/.test(e[0]) && isValues(e[1])).sort((a, b) => Number(a[0].slice(1)) - Number(b[0].slice(1))) : []);
export const priceKey = (country: string, group?: string | null) => (group ? `${country}:${group}` : country);
const partIn = (v: Values, category: string): BidPart => (category === "mixed" ? (v.part === "qualitative" ? "qualitative" : "quantitative") : partOf(category));
/** Everything that is priced in one country. */
export function specParts(country: string, v: Values, category: string): SpecPart[] {
  const { groups: _g, off, ...main } = v ?? {};
  return [...(off ? [] : [["", main] as [string, Values]]), ...groupsIn(v ?? {})].map(([group, values]) => ({ key: priceKey(country, group), country, group, part: partIn(values, category), values }));
}
/** The values behind one price line. */
export const lineValues = (v: Values, group: string | undefined, category: string): Values => specParts("", v, category).find((p) => p.group === (group ?? ""))?.values ?? {};

type Row = { country: string; values: Values; overridden: string[]; locked: boolean };
/** The target groups of a bid in their order. A bid always has at least one. */
export function targetGroups(rows: { values: Values }[], category: string): GroupMeta[] {
  const by = new Map<string, GroupMeta>();
  for (const r of rows) for (const p of specParts("", r.values, category)) { const g = by.get(p.group); by.set(p.group, { id: p.group, name: g?.name || text(p.values.groupName), industry: g?.industry || text(p.values.industry), part: g?.part ?? p.part }); }
  return by.size ? [...by.values()].sort((a, b) => Number(a.id.slice(1) || 1) - Number(b.id.slice(1) || 1)) : [{ id: "", name: "", industry: "", part: partIn({}, category) }];
}
/** The countries of one group, as a list of their own. */
export const countriesOfGroup = (rows: Row[], id: string): Row[] => rows.flatMap((r) => { const p = specParts(r.country, r.values, "quantitative").find((x) => x.group === id); return p ? [{ ...r, values: p.values }] : []; });
/** Puts the edited list of one group back. Countries that are left in no group disappear. */
export function withGroupRows(rows: Row[], id: string, next: Row[]): Row[] {
  const by = new Map(next.map((r) => [r.country, r]));
  const put = (r: Row, n: Row | undefined): Row => {
    const { groups: _g, off: _o, ...main } = r.values; const groups = Object.fromEntries(groupsIn(r.values)); let own: Values | null = r.values.off ? null : main;
    if (!id) own = n ? n.values : null; else if (n) groups[id] = n.values; else delete groups[id];
    return { ...r, locked: n?.locked ?? r.locked, overridden: id ? r.overridden : n?.overridden ?? [], values: { ...(own ?? { off: true }), ...(Object.keys(groups).length ? { groups } : {}) } };
  };
  const kept = rows.map((r) => put(r, by.get(r.country))).filter((r) => !r.values.off || r.values.groups);
  const added = next.filter((n) => !rows.some((r) => r.country === n.country)).map((n) => put({ ...n, values: { off: true } }, n));
  return [...kept, ...added];
}
/** Writes name, industry and part of a group into its countries. */
export const withGroupMeta = (rows: Row[], g: GroupMeta, category: string): Row[] => withGroupRows(rows, g.id, countriesOfGroup(rows, g.id).map((r) => { const v = { ...r.values }; for (const k of META) delete v[k]; return { ...r, values: { ...v, ...groupValues(g, category) } }; }));
export const groupValues = (g: GroupMeta, category: string): Values => ({ ...(g.name ? { groupName: g.name } : {}), ...(g.industry ? { industry: g.industry } : {}), ...(category === "mixed" ? { part: g.part } : {}) });
/** Several industries are written as one text with commas. */
export const industryList = (v: unknown) => [...new Set(text(v).split(/\s*,\s*/).filter(Boolean))];

/** Wording for the scope and the methodology on the quotation, from what the bid contains. */
export function formatWording(countries: { name: string; values: Values }[], category: string): { scope: string; methodology: string } {
  const by = new Map<string, { x: BidFormat; name: string; rows: string[] }>();
  for (const c of countries) for (const p of specParts("", c.values, category)) {
    if (isPassed(p.values.feasibility)) continue;
    const x = formatForValues(p.values, p.part); const name = text(p.values.methodology) || x.name; const s = formatSummary(p.values, p.part);
    if (!p.values.svc && !knownFormat(p.values.methodology) && !s) continue;
    const g = by.get(name) ?? { x, name, rows: [] }; if (s) g.rows.push(`${c.name}${p.values.groupName ? `, ${text(p.values.groupName)}` : ""}: ${s}`); by.set(name, g);
  }
  const list = [...by.values()];
  return { scope: list.filter((g) => g.x.scope).map((g) => (list.length > 1 ? `${g.name}: ${g.x.scope}` : g.x.scope)).join("\n\n"), methodology: list.map((g) => [g.name, ...g.rows].join("\n")).join("\n\n") };
}

/** Numbers of a qualitative request in plain text: "6 focus groups with 8 participants each, 90 minutes". Nothing is guessed. */
export function qualitativeInText(t: string): { sessions: number | null; perSession: number | null; interviews: number | null; duration: number | null; /** Groups or interviews written next to a country: "4 focus groups in India and 3 in Germany" */ byCountry: Record<string, number> } {
  const n = (re: RegExp) => { const m = re.exec(t); return m ? Number(m[1].replace(/,/g, "")) : null; };
  const groups = "(?:fgds?|focus\\s*groups?(?:\\s*discussions?)?|group\\s*discussions?)", talks = "(?:idis?|tdis?|in-?\\s?depth\\s*interviews?)", lead = "\\b(\\d{1,3}(?:,\\d{3})?)\\s*(?:x\\s*)?(?:[a-z-]+\\s+){0,2}?";
  // Two different figures are no total of the project, so neither is offered as one.
  const only = (unit: string) => { const all = new Set([...t.matchAll(new RegExp(`${lead}${unit}\\b`, "gi"))].map((m) => Number(m[1].replace(/,/g, "")))); return all.size === 1 ? [...all][0] : null; };
  const has = (unit: string) => new RegExp(`${lead}${unit}\\b`, "i").test(t); const byCountry: Record<string, number> = {};
  if (has(groups) !== has(talks)) {
    const unit = has(groups) ? groups : talks;
    for (const c of COUNTRIES) {
      const name = [c.name, ...(c.code === "US" ? ["USA", "US"] : c.code === "GB" ? ["UK"] : c.code === "AE" ? ["UAE"] : [])].map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
      const m = new RegExp(`${lead}${unit}\\s+(?:each\\s+)?(?:in|for)\\s+(?:the\\s+)?(?:${name})\\b`, "i").exec(t) ?? new RegExp(`\\b(\\d{1,3})\\s+in\\s+(?:the\\s+)?(?:${name})\\b`, "i").exec(t) ?? new RegExp(`\\b(?:${name})\\s*[:=–-]\\s*(\\d{1,3})\\s*(?:[a-z-]+\\s+){0,2}?${unit}\\b`, "i").exec(t);
      if (m) byCountry[c.code] = Number(m[1].replace(/,/g, ""));
    }
  }
  return {
    sessions: only(groups),
    perSession: n(/\b(\d{1,3})\s*(?:participants|respondents|people|persons|pax)\s*(?:each|per\s*(?:group|session|fgd))/i) ?? n(/groups?\s*of\s*(\d{1,3})\b/i),
    interviews: only(talks),
    duration: n(/\b(\d{2,3})[\s-]*(?:min|mins|minutes?)\b/i),
    byCountry: Object.keys(byCountry).length > 1 ? byCountry : {},
  };
}

/** What the rate cards need to know about one part of a country. */
export interface PriceQuery { key: string; country: string; segment: string | null; loi: number | null; ir: number | null; qty: number | null; audience: string | null; component: string; service: string | null; /** Duration, days or LOI, whichever the service is priced by */ band: number | null; /** The general survey card may price it */ general: boolean; /** What one unit of a catalogue service is, and its chosen sub-services */ unit?: string | null; subs?: string[] }
export function priceQuery(p: SpecPart): PriceQuery {
  const v = p.values, x = formatOf(v, p.part), b = bandField(x);
  return { key: p.key, country: p.country, segment: text(v.segment) || null, loi: number(v.loi), ir: number(v.ir), qty: formatQuantity(v, p.part), audience: text(v.audience) || null, component: p.part === "qualitative" ? "qualitative" : "quantitative", service: v.svc ? x.key : serviceKey(v.methodology), band: b ? number(v[b]) : null, general: x.card, ...(v.svc ? { unit: text(v.unit) || null, subs: Array.isArray(v.subs) ? v.subs.map(text).filter(Boolean) : [] } : {}) };
}
