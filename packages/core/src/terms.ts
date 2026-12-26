/**
 * Terms and conditions engine: which clauses belong to a bid, why, and what stands in the way of sending them.
 * It knows no industry. Everything it uses (clauses, templates, rules, lists) is data of the organisation, so a new
 * industry is a new entry, not new code. Pure functions; the server loads the data and stores the outcome.
 */
import { knownFormat, serviceKey } from "./bidFormats";

export const TERMS_AUDIENCES = { CLIENT: "Clients", VENDOR: "Vendors" } as const;
export type TermsAudience = keyof typeof TERMS_AUDIENCES;
export const TERMS_STATUSES = { DRAFT: "Draft", PENDING: "Waiting for approval", APPROVED: "Published" } as const;

// ------------------------------------------------------------------ facts
export type FactKind = "choice" | "number";
export interface TermsFact { key: string; label: string; kind: FactKind; /** Master Data list with the choices */ list?: string; options?: { value: string; label: string }[]; audience?: TermsAudience }
const STUDY = [["quantitative", "Quantitative"], ["qualitative", "Qualitative"], ["mixed", "Mixed method"], ["other", "Other products and services"]].map(([value, label]) => ({ value, label }));
export const TERMS_FACTS: TermsFact[] = [
  { key: "industry", label: "Industry", kind: "choice", list: "areas" },
  { key: "service", label: "Service", kind: "choice", list: "services" },
  { key: "product", label: "Product", kind: "choice", list: "products" },
  { key: "projectType", label: "Project type", kind: "choice", list: "projectCategories" },
  { key: "methodology", label: "Methodology", kind: "choice", list: "methodologies" },
  { key: "studyType", label: "Study type", kind: "choice", options: STUDY },
  { key: "clientIndustry", label: "Client's industry", kind: "choice", list: "industries" },
  { key: "country", label: "Project country", kind: "choice", list: "countries" },
  { key: "clientCountry", label: "Client's country", kind: "choice", list: "countries" },
  { key: "currency", label: "Currency", kind: "choice", list: "currencies" },
  { key: "paymentTerms", label: "Payment terms", kind: "choice", list: "paymentTerms" },
  { key: "pricingMethod", label: "Pricing method", kind: "choice", list: "pricingMethods" },
  { key: "sampleType", label: "Sample type", kind: "choice", list: "sampleTypes" },
  { key: "client", label: "Client", kind: "choice", list: "clients" },
  { key: "vendor", label: "Vendor", kind: "choice", list: "vendors", audience: "VENDOR" },
  { key: "document", label: "Vendor document", kind: "choice", audience: "VENDOR", options: [{ value: "RFQ", label: "Request for quotation" }, { value: "PO", label: "Purchase order" }] },
  { key: "ir", label: "Incidence rate (%)", kind: "number" },
  { key: "loi", label: "Interview length (minutes)", kind: "number" },
  { key: "sampleSize", label: "Sample size", kind: "number" },
  { key: "amount", label: "Quotation amount", kind: "number" },
];
const FACT = new Map(TERMS_FACTS.map((f) => [f.key, f]));
export type Facts = Record<string, string[]>;

const loose = (s: unknown) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** Methodologies are entries of a list, so "CAWI (online survey)" and "Online survey" both count as the same one. */
const sameValue = (fact: string, a: string, b: string) => loose(a) === loose(b) || (fact === "methodology" && !!knownFormat(a) && serviceKey(a) === serviceKey(b));

// ------------------------------------------------------------------ conditions
export const TERMS_OPS = { is: "is one of", not: "is none of", below: "is below", above: "is above", known: "is filled in", unknown: "is not filled in" } as const;
export type TermsOp = keyof typeof TERMS_OPS;
export interface TermsCondition { fact: string; op: TermsOp; values?: string[] }
export interface TermsGroup { match: "all" | "any"; items: (TermsCondition | TermsGroup)[] }
export const EVERY_BID: TermsGroup = { match: "all", items: [] };
export const isGroup = (x: TermsCondition | TermsGroup): x is TermsGroup => "items" in x;

export function fitsWhen(when: TermsGroup | null | undefined, facts: Facts): boolean {
  if (!when?.items?.length) return true;
  const one = (x: TermsCondition | TermsGroup): boolean => {
    if (isGroup(x)) return fitsWhen(x, facts);
    const have = facts[x.fact] ?? [], want = x.values ?? [];
    if (x.op === "known") return have.length > 0; if (x.op === "unknown") return !have.length;
    const hit = want.some((w) => have.some((h) => sameValue(x.fact, h, w)));
    if (x.op === "is") return hit; if (x.op === "not") return !hit;
    const n = Number(have[0]), limit = Number(want[0]); if (!have.length || !Number.isFinite(n) || !want.length || !Number.isFinite(limit)) return false;
    return x.op === "below" ? n < limit : n > limit;
  };
  return when.match === "any" ? when.items.some(one) : when.items.every(one);
}
/** The reason a condition cannot be saved, or null. */
export function whenProblem(when: TermsGroup | null | undefined, depth = 0): string | null {
  if (!when) return null; if (depth > 3) return "Conditions can be nested three levels deep"; if (when.items.length > 30) return "Use at most 30 conditions in one group";
  for (const x of when.items) {
    if (isGroup(x)) { const p = whenProblem(x, depth + 1); if (p) return p; continue; }
    const f = FACT.get(x.fact); if (!f) return `Unknown condition: ${x.fact}`;
    if (["below", "above"].includes(x.op)) { if (f.kind !== "number") return `${f.label} cannot be compared with a number`; if (!x.values?.length || !Number.isFinite(Number(x.values[0]))) return `Enter a number for ${f.label}`; }
    else if (["is", "not"].includes(x.op) && !x.values?.length) return `Choose at least one entry for ${f.label}`;
  }
  return null;
}
export function whenText(when: TermsGroup | null | undefined, name: (fact: string, value: string) => string = (_, v) => v): string {
  if (!when?.items?.length) return "Every bid";
  return when.items.map((x) => (isGroup(x) ? `(${whenText(x, name)})` : `${FACT.get(x.fact)?.label ?? x.fact} ${x.op === "is" && x.values?.length === 1 ? "is" : x.op === "not" && x.values?.length === 1 ? "is not" : TERMS_OPS[x.op]}${["known", "unknown"].includes(x.op) ? "" : ` ${(x.values ?? []).map((v) => name(x.fact, v)).join(", ")}`}`)).join(when.match === "any" ? " or " : " and ");
}
/** The entries picked for one fact in the simple fields of a form, and the group after another pick. */
export const pickedValues = (when: TermsGroup | null | undefined, fact: string): string[] => (when?.match === "any" && when.items.length > 1 ? [] : (when?.items.find((x) => !isGroup(x) && x.fact === fact && x.op === "is") as TermsCondition | undefined)?.values ?? []);
export function withPick(when: TermsGroup | null | undefined, fact: string, values: string[]): TermsGroup {
  const items = (when?.items ?? []).filter((x) => isGroup(x) || x.fact !== fact || x.op !== "is"); const next = values.length ? [{ fact, op: "is" as const, values }, ...items] : items;
  return when?.match === "any" && when.items.length > 1 ? { match: "all", items: [...(values.length ? [{ fact, op: "is" as const, values }] : []), when] } : { match: "all", items: next };
}

// ------------------------------------------------------------------ scope
/** From the widest to the narrowest. A narrower clause takes the place of a wider one on the same subject. */
export const TERMS_SCOPES = ["ORGANISATION", "INDUSTRY", "SERVICE", "COUNTRY", "CLIENT", "PROJECT"] as const;
export type TermsScope = (typeof TERMS_SCOPES)[number];
export const TERMS_SCOPE_LABEL: Record<TermsScope, string> = { ORGANISATION: "Whole organisation", INDUSTRY: "Industry", SERVICE: "Service", COUNTRY: "Country", CLIENT: "Client", PROJECT: "This bid" };
const SCOPE_OF: Record<string, TermsScope> = { industry: "INDUSTRY", product: "SERVICE", clientIndustry: "INDUSTRY", service: "SERVICE", projectType: "SERVICE", methodology: "SERVICE", studyType: "SERVICE", sampleType: "SERVICE", pricingMethod: "SERVICE", country: "COUNTRY", clientCountry: "COUNTRY", client: "CLIENT", vendor: "CLIENT" };
export function scopeOf(when: TermsGroup | null | undefined): TermsScope {
  let at = 0; const walk = (g: TermsGroup) => { for (const x of g.items) { if (isGroup(x)) walk(x); else if (x.op === "is") at = Math.max(at, TERMS_SCOPES.indexOf(SCOPE_OF[x.fact] ?? "ORGANISATION")); } };
  if (when) walk(when); return TERMS_SCOPES[at];
}

// ------------------------------------------------------------------ variables
export const TERMS_VARIABLES: { key: string; label: string }[] = [
  ["client_name", "Client name"], ["company_name", "Our company name"], ["project_name", "Project name"], ["rfq_id", "RFQ number"], ["bid_id", "Bid number"], ["industry", "Industry"], ["service_category", "Service"], ["methodology", "Methodology"],
  ["country", "Countries"], ["currency", "Currency"], ["quotation_amount", "Quotation amount"], ["payment_terms", "Payment terms"], ["advance_percentage", "Advance payment"], ["project_start_date", "Project start date"], ["project_completion_date", "Project completion date"],
  ["quotation_validity", "Quotation valid until"], ["applicable_tax", "Applicable tax"], ["ir", "Incidence rate"], ["loi", "Interview length"], ["sample_size", "Sample size"],
].map(([key, label]) => ({ key, label }));
export const VENDOR_VARIABLES: { key: string; label: string }[] = [["vendor_name", "Vendor name"], ["company_name", "Our company name"], ["request_id", "Request number"], ["project_name", "Project name"], ["country", "Countries"], ["currency", "Currency"], ["response_deadline", "Response deadline"], ["po_number", "Purchase order number"], ["po_amount", "Purchase order amount"]].map(([key, label]) => ({ key, label }));
const VARIABLE = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;
export const termsVariablesIn = (text: string) => [...new Set([...text.matchAll(VARIABLE)].map((m) => m[1].toLowerCase()))];
/** Fills the variables. What has no value is listed and stands in square brackets, so that a preview shows the gap. */
export function fillTerms(text: string, values: Record<string, string | null | undefined>, labels: Record<string, string> = {}) {
  const missing = new Set<string>();
  const out = text.replace(VARIABLE, (_, k: string) => { const key = k.toLowerCase(), v = values[key]; if (v !== undefined && v !== null && String(v).trim() !== "") return String(v); missing.add(key); return `[${labels[key] ?? key.replace(/_/g, " ")}]`; });
  return { text: out, missing: [...missing] };
}
/** Anything that still looks like a placeholder, including a half-typed one. */
export const hasPlaceholder = (text: string) => /\{\{|\}\}/.test(text);

// ------------------------------------------------------------------ the engine
export interface TermsClause {
  id: string; ref: string; title: string; body: string; section: string; version: number; mandatory: boolean; priority: number; order: number;
  /** AUTO: its own conditions decide. TEMPLATE: only where a template or rule brings it in. */
  apply: "AUTO" | "TEMPLATE"; when: TermsGroup | null; topics?: Record<string, string> | null;
  /** Clauses it takes the place of, also mandatory ones. Set and approved with the clause */
  replaces?: string[]; clientId?: string | null;
}
export interface TermsTemplate { id: string; ref: string; name: string; version: number; when: TermsGroup | null; priority: number; /** Used only when no other template fits */ fallback?: boolean; clauses: { id: string; on: boolean }[] }
export interface TermsRule { id: string; ref: string; name: string; version: number; when: TermsGroup | null; priority: number; include: string[]; exclude: string[]; set?: { advancePercent?: string | null } | null; needsApproval?: boolean }
export interface TermsExceptionData { id: string; clauseId: string | null; kind: "CHANGE" | "REMOVE" | "ADD"; title?: string | null; body?: string | null; section?: string | null; approvedBy?: string | null }
export interface OwnTerms { id: string; title: string; body: string }
export interface ResolvedClause {
  id: string; ref: string; title: string; /** With the values of the bid */ body: string; /** With its variables */ raw: string; section: string; version: number; mandatory: boolean; scope: TermsScope;
  /** Why it is here */ from: { kind: "TEMPLATE" | "RULE" | "CLAUSE" | "CLIENT" | "EXCEPTION"; id: string; ref: string; name: string }[];
  on: boolean; missing: string[]; topics: Record<string, string>; exception?: { id: string; kind: string; by?: string | null; original?: { title: string; body: string } } | null; uploaded?: boolean;
}
export interface TermsIssue { code: "CONFLICT" | "DUPLICATE" | "MISSING_VALUE" | "NO_TERMS" | "ADVANCE" | "RULE_CONFLICT" | "NEEDS_APPROVAL" | "MANDATORY_KEPT" | "OWN_PAYMENT" | "REVISION" | "NO_METHODOLOGY"; block: boolean; text: string; clauses?: string[]; variables?: string[] }
export interface TermsTrace { kind: "TEMPLATE" | "RULE" | "REPLACED" | "DUPLICATE" | "EXCLUDED" | "EXCEPTION"; id: string; ref: string; name: string; text: string }
export interface TermsInput {
  facts: Facts; clauses: TermsClause[]; templates: TermsTemplate[]; rules: TermsRule[]; values: Record<string, string | null | undefined>; labels?: Record<string, string>;
  /** Clauses kept on the bid. Without it everything that fits applies. Mandatory ones always stay. */ chosen?: string[] | null;
  /** Templates added by hand */ extraTemplates?: string[]; exceptions?: TermsExceptionData[]; clientTerms?: OwnTerms | null;
  /** Advance payment in the price of the bid. Undefined: there is no price yet */ advance?: { type: "percent" | "fixed"; value: string } | null; ownPayment?: string | null; required?: boolean;
}
export interface TermsResult { clauses: ResolvedClause[]; templates: { id: string; ref: string; name: string; version: number; added: boolean }[]; rules: { id: string; ref: string; name: string; version: number }[]; trace: TermsTrace[]; issues: TermsIssue[]; advancePercent: string | null }

export const sameText = (a: string, b: string) => loose(a) === loose(b);
/** What the rules of the organisation ask for, without looking at clauses: used for the first price of a bid. */
export function advanceFrom(rules: TermsRule[], facts: Facts): string | null {
  const hit = [...rules].sort((a, b) => b.priority - a.priority || TERMS_SCOPES.indexOf(scopeOf(b.when)) - TERMS_SCOPES.indexOf(scopeOf(a.when))).find((r) => r.set?.advancePercent && fitsWhen(r.when, facts));
  return hit?.set?.advancePercent ?? null;
}

export function resolveTerms(i: TermsInput): TermsResult {
  const trace: TermsTrace[] = [], issues: TermsIssue[] = []; const byId = new Map(i.clauses.map((c) => [c.id, c]));
  type Found = { c: TermsClause; scope: TermsScope; at: [number, number, number]; from: ResolvedClause["from"] };
  const found = new Map<string, Found>();
  const add = (c: TermsClause | undefined, from: ResolvedClause["from"][number], scope: TermsScope, at: [number, number, number]) => {
    if (!c) return; const f = found.get(c.id); if (!f) { found.set(c.id, { c, scope, at, from: [from] }); return; }
    f.from.push(from); if (TERMS_SCOPES.indexOf(scope) > TERMS_SCOPES.indexOf(f.scope)) f.scope = scope;
  };
  const wider = (a: TermsScope, b: TermsScope) => (TERMS_SCOPES.indexOf(a) >= TERMS_SCOPES.indexOf(b) ? a : b);

  // 1. Templates, the general ones first, so that the document reads from the general to the special.
  const extra = new Set(i.extraTemplates ?? []); const order = (a: { priority: number; name: string; when: TermsGroup | null }, b: { priority: number; name: string; when: TermsGroup | null }) => a.priority - b.priority || TERMS_SCOPES.indexOf(scopeOf(a.when)) - TERMS_SCOPES.indexOf(scopeOf(b.when)) || a.name.localeCompare(b.name);
  let templates = i.templates.filter((t) => extra.has(t.id) || (!t.fallback && fitsWhen(t.when, i.facts))).sort(order);
  if (!templates.length) templates = i.templates.filter((t) => t.fallback && fitsWhen(t.when, i.facts)).sort(order);
  templates.forEach((t, n) => {
    trace.push({ kind: "TEMPLATE", id: t.id, ref: t.ref, name: t.name, text: extra.has(t.id) && !fitsWhen(t.when, i.facts) ? "Added by hand" : t.fallback ? "Used because no other template fits" : whenText(t.when) });
    t.clauses.forEach((x, k) => { const c = byId.get(x.id); if (x.on && c && fitsWhen(c.when, i.facts)) add(c, { kind: "TEMPLATE", id: t.id, ref: t.ref, name: t.name }, wider(scopeOf(t.when), scopeOf(c.when)), [0, n, k]); });
  });
  // 2. Clauses that decide for themselves.
  for (const c of i.clauses) if (c.apply === "AUTO" && fitsWhen(c.when, i.facts)) add(c, { kind: "CLAUSE", id: c.id, ref: c.ref, name: c.title }, scopeOf(c.when), [1, c.priority, c.order]);
  // 3. Rules, the most important first.
  const rules = i.rules.filter((r) => fitsWhen(r.when, i.facts)).sort((a, b) => b.priority - a.priority || order(a, b)); const say = new Map<string, { rule: TermsRule; on: boolean }>(); let advance: { rule: TermsRule; value: string } | null = null;
  for (const r of rules) {
    trace.push({ kind: "RULE", id: r.id, ref: r.ref, name: r.name, text: whenText(r.when) });
    for (const [ids, on] of [[r.include, true], [r.exclude, false]] as const) for (const id of ids) {
      const was = say.get(id); if (!was) { say.set(id, { rule: r, on }); continue; }
      if (was.on !== on && was.rule.priority === r.priority) issues.push({ code: "RULE_CONFLICT", block: true, text: `The rules "${was.rule.name}" and "${r.name}" disagree about "${byId.get(id)?.title ?? id}". Give one of them a higher priority.`, clauses: [id] });
    }
    if (r.set?.advancePercent) { if (!advance) advance = { rule: r, value: r.set.advancePercent }; else if (Number(advance.value) !== Number(r.set.advancePercent) && advance.rule.priority === r.priority) issues.push({ code: "RULE_CONFLICT", block: true, text: `The rules "${advance.rule.name}" and "${r.name}" ask for different advance payments.` }); }
    if (r.needsApproval) issues.push({ code: "NEEDS_APPROVAL", block: false, text: `The rule "${r.name}" asks the approver to read these terms.` });
  }
  for (const [id, { rule, on }] of say) {
    const c = byId.get(id); if (!c) continue; const from = { kind: "RULE" as const, id: rule.id, ref: rule.ref, name: rule.name };
    if (on) add(c, from, wider(scopeOf(rule.when), scopeOf(c.when)), [2, rules.indexOf(rule), c.order]);
    else if (found.has(id)) {
      if (c.mandatory) issues.push({ code: "MANDATORY_KEPT", block: false, text: `"${c.title}" is mandatory, so the rule "${rule.name}" does not take it out.`, clauses: [id] });
      else { found.delete(id); trace.push({ kind: "EXCLUDED", id, ref: c.ref, name: c.title, text: `Left out by the rule "${rule.name}"` }); }
    }
  }
  // 4. Replacements that were approved together with the clause that replaces.
  for (const f of [...found.values()]) for (const id of f.c.replaces ?? []) { const old = found.get(id); if (old && id !== f.c.id) { found.delete(id); trace.push({ kind: "REPLACED", id, ref: old.c.ref, name: old.c.title, text: `Replaced by ${f.c.ref} "${f.c.title}"` }); } }
  // 5. The client's own terms take the place of the general ones. Mandatory clauses and clauses for this client stay.
  if (i.clientTerms) for (const f of [...found.values()]) if (!f.c.mandatory && f.scope !== "CLIENT") { found.delete(f.c.id); trace.push({ kind: "REPLACED", id: f.c.id, ref: f.c.ref, name: f.c.title, text: "Replaced by the client's own terms" }); }
  // 6. The same text once.
  let list = [...found.values()].sort((a, b) => a.at[0] - b.at[0] || a.at[1] - b.at[1] || a.at[2] - b.at[2]);
  const kept: Found[] = [];
  for (const f of list) {
    const twin = kept.find((k) => sameText(k.c.body, f.c.body)); if (!twin) { kept.push(f); continue; }
    const [stay, go] = f.c.mandatory && !twin.c.mandatory ? [f, twin] : [twin, f]; if (stay === f) kept[kept.indexOf(twin)] = f; stay.from = [...stay.from, ...go.from];
    trace.push({ kind: "DUPLICATE", id: go.c.id, ref: go.c.ref, name: go.c.title, text: `Same text as ${stay.c.ref}, printed once` });
  }
  list = kept;
  // 7. A narrower clause wins over a wider one on the same subject; two of the same width are a question for a person.
  const chosen = i.chosen ? new Set(i.chosen) : null; const isOn = (f: Found) => f.c.mandatory || !chosen || chosen.has(f.c.id);
  const settled = new Set((i.exceptions ?? []).map((e) => e.clauseId));
  const clash = (a: TermsClause, b: TermsClause) => { const t = Object.keys(a.topics ?? {}).find((k) => b.topics?.[k] !== undefined && loose(b.topics[k]) !== loose(a.topics![k])); return t ? `different values for ${t.replace(/_/g, " ")} (${a.topics![t]} and ${b.topics![t]})` : loose(a.title) === loose(b.title) && loose(a.section) === loose(b.section) ? "the same title but different texts" : null; };
  for (let x = 0; x < list.length; x++) for (let y = x + 1; y < list.length; y++) {
    const a = list[x], b = list[y]; if (!isOn(a) || !isOn(b)) continue; const why = clash(a.c, b.c); if (!why) continue;
    const d = TERMS_SCOPES.indexOf(a.scope) - TERMS_SCOPES.indexOf(b.scope); const wide = d < 0 ? a : b, narrow = d < 0 ? b : a;
    if (d !== 0 && !wide.c.mandatory) { list.splice(list.indexOf(wide), 1); trace.push({ kind: "REPLACED", id: wide.c.id, ref: wide.c.ref, name: wide.c.title, text: `${narrow.c.ref} "${narrow.c.title}" is more specific` }); x = -1; break; }
    if (settled.has(a.c.id) || settled.has(b.c.id)) continue;
    issues.push({ code: "CONFLICT", block: true, text: `"${a.c.title}" (${a.c.ref}) and "${b.c.title}" (${b.c.ref}) have ${why}. Leave one out or ask for an exception.`, clauses: [a.c.id, b.c.id] });
  }
  // 8. Approved exceptions of this bid, then the values.
  const labels = Object.fromEntries([...TERMS_VARIABLES, ...VENDOR_VARIABLES].map((v) => [v.key, v.label])); Object.assign(labels, i.labels ?? {});
  const make = (c: Pick<TermsClause, "id" | "ref" | "title" | "body" | "section" | "version" | "mandatory" | "topics">, scope: TermsScope, from: ResolvedClause["from"], on: boolean, more: Partial<ResolvedClause> = {}): ResolvedClause => {
    const t = fillTerms(c.title, i.values, labels), b = more.uploaded ? { text: c.body, missing: [] } : fillTerms(c.body, i.values, labels);
    return { id: c.id, ref: c.ref, title: t.text, body: b.text, raw: c.body, section: c.section, version: c.version, mandatory: c.mandatory, scope, from, on, missing: [...new Set([...t.missing, ...b.missing])], topics: c.topics ?? {}, ...more };
  };
  const out: ResolvedClause[] = [];
  if (i.clientTerms) out.push(make({ ...i.clientTerms, ref: "", section: "Client's own terms", version: 1, mandatory: true }, "CLIENT", [{ kind: "CLIENT", id: i.clientTerms.id, ref: "", name: "Terms kept on the client" }], true, { uploaded: true }));
  for (const f of list) {
    const e = (i.exceptions ?? []).find((x) => x.clauseId === f.c.id && x.kind !== "ADD");
    if (e?.kind === "REMOVE") { trace.push({ kind: "EXCEPTION", id: f.c.id, ref: f.c.ref, name: f.c.title, text: `Left out by an approved exception${e.approvedBy ? ` (${e.approvedBy})` : ""}` }); continue; }
    if (e) { trace.push({ kind: "EXCEPTION", id: f.c.id, ref: f.c.ref, name: f.c.title, text: `Changed by an approved exception${e.approvedBy ? ` (${e.approvedBy})` : ""}` }); out.push(make({ ...f.c, title: e.title || f.c.title, body: e.body ?? f.c.body }, "PROJECT", f.from, true, { exception: { id: e.id, kind: e.kind, by: e.approvedBy, original: { title: f.c.title, body: f.c.body } } })); continue; }
    out.push(make(f.c, f.scope, f.from, isOn(f)));
  }
  for (const e of i.exceptions ?? []) if (e.kind === "ADD") out.push(make({ id: e.id, ref: "", title: e.title ?? "", body: e.body ?? "", section: e.section || "Other Commercial Conditions", version: 1, mandatory: true, topics: {} }, "PROJECT", [{ kind: "EXCEPTION", id: e.id, ref: "", name: "Approved for this bid" }], true, { exception: { id: e.id, kind: "ADD", by: e.approvedBy } }));

  // 9. What still stands in the way.
  const live = out.filter((c) => c.on); const missing = [...new Set(live.flatMap((c) => c.missing))];
  // The missing advance payment is shown once, with the rule that asks for it.
  const gaps = advance && i.advance === null ? missing.filter((k) => k !== "advance_percentage") : missing;
  if (gaps.length) issues.push({ code: "MISSING_VALUE", block: true, text: `These values are missing: ${gaps.map((k) => labels[k] ?? k.replace(/_/g, " ")).join(", ")}.`, variables: gaps, clauses: live.filter((c) => c.missing.length).map((c) => c.id) });
  if (!live.length) issues.push({ code: "NO_TERMS", block: i.required !== false, text: "No published terms fit this bid." });
  const freed = advance && live.every((c) => c.exception || c.topics.advance === undefined) && (i.exceptions ?? []).some((e) => e.clauseId && byId.get(e.clauseId)?.topics?.advance !== undefined);
  if (advance && i.advance !== undefined && !freed && !(i.advance?.type === "percent" && Number(i.advance.value) === Number(advance.value)))
    issues.push({ code: "ADVANCE", block: true, text: `The rule "${advance.rule.name}" asks for ${Number(advance.value)}% advance payment, but the price of this bid has ${!i.advance ? "none" : i.advance.type === "percent" ? `${Number(i.advance.value)}%` : "a fixed amount"}.` });
  if (i.ownPayment?.trim() && live.some((c) => /payment/i.test(c.section))) issues.push({ code: "OWN_PAYMENT", block: false, text: `This bid also states its own payment terms ("${i.ownPayment.trim().slice(0, 120)}"). Check that both say the same.` });
  if ((i.facts.studyType ?? []).some((s) => ["quantitative", "qualitative"].includes(s)) && !i.facts.methodology?.length) issues.push({ code: "NO_METHODOLOGY", block: false, text: "No methodology is chosen, so terms for a certain methodology are not included." });
  return { clauses: out, templates: templates.map((t) => ({ id: t.id, ref: t.ref, name: t.name, version: t.version, added: extra.has(t.id) })), rules: rules.map((r) => ({ id: r.id, ref: r.ref, name: r.name, version: r.version })), trace, issues, advancePercent: advance?.value ?? null };
}
/** True when two sets of terms differ for the reader, apart from the values of the bid. */
export const termsDiffer = (a: { id: string; raw?: string; body: string; title: string }[], b: { id: string; raw?: string; body: string; title: string }[]) => { const k = (l: typeof a) => JSON.stringify(l.map((c) => [loose(c.title), loose(c.raw ?? c.body)]).sort()); return k(a) !== k(b); };

// ------------------------------------------------------------------ settings
export const TERMS_PURPOSES = ["INITIAL_BID", "QUOTATION", "REVISED_QUOTATION", "UPDATED_PROPOSAL", "COMMERCIAL_PROPOSAL", "TECHNICAL_PROPOSAL", "NEGOTIATION", "ADDITIONAL_INFO", "FOLLOW_UP"] as const;
export interface TermsSettings {
  /** Mail purposes that carry the terms PDF */ attachFor: string[]; /** Without terms a quotation cannot be submitted or sent */ required: boolean; /** People with the right to steer terms may send a mail without the PDF */ mayRemove: boolean;
  /** How the quotation PDF shows the terms */ inProposal: "FULL" | "SUMMARY" | "NONE"; /** Changes in these categories need the approval of a second person */ sensitive: string[]; secondPerson: boolean;
  /** Industries and services with their names. Null: the ones the application starts with */ areas: TermsArea[] | null;
  vendorFor: string[]; variables: { key: string; label: string; value: string }[];
  pdf: { theme: string | null; from: string | null; to: string | null; accent: string | null; font: "POPPINS" | "DEJAVU"; footer: string; notice: string; clientLogo: boolean; title: string };
}
export const SENSITIVE_SECTIONS = ["Payment Terms", "Advance Payment", "Cancellation", "Liability", "Confidentiality", "Intellectual Property", "Dispute Resolution"];
export const DEFAULT_TERMS_SETTINGS: TermsSettings = {
  attachFor: ["INITIAL_BID", "QUOTATION", "REVISED_QUOTATION", "UPDATED_PROPOSAL", "COMMERCIAL_PROPOSAL", "TECHNICAL_PROPOSAL", "NEGOTIATION"], required: true, mayRemove: true, inProposal: "FULL", sensitive: SENSITIVE_SECTIONS, secondPerson: false, areas: null, vendorFor: ["RFQ", "PO"], variables: [],
  pdf: { theme: null, from: null, to: null, accent: null, font: "POPPINS", footer: "", notice: "Confidential. Prepared for the company named above.", clientLogo: true, title: "Terms and Conditions" },
};
export const completeTermsSettings = (s: Partial<TermsSettings> | null | undefined): TermsSettings => ({ ...DEFAULT_TERMS_SETTINGS, ...(s ?? {}), pdf: { ...DEFAULT_TERMS_SETTINGS.pdf, ...(s?.pdf ?? {}) } });
export const CLAUSE_SECTIONS = ["Pricing and Costing", "Payment Terms", "Advance Payment", "Taxation", "Project Scope", "Project Changes", "Feasibility", "Deliverables", "Timelines", "Cancellation", "Postponement", "Confidentiality", "Data Protection", "Intellectual Property", "Liability", "Warranty", "Support and Maintenance", "Dispute Resolution", "Governing Law", "Other Commercial Conditions"];
/** An industry the organisation offers services in. The key never changes, the name may. */
export interface TermsArea { key: string; name: string; active?: boolean; services: { key: string; name: string; active?: boolean }[] }
export const DEFAULT_AREAS: TermsArea[] = [["market-research", "Market Research"], ["digital-marketing", "Digital Marketing"], ["it-software-development", "IT and Software Development"], ["finance-accounting", "Finance and Accounting"], ["saas-products", "SaaS Products"]].map(([key, name]) => ({ key, name, services: [] }));
/** Study types that stand for an industry by themselves, so that nobody has to choose it on every bid. */
export const AREA_OF_STUDY: Record<string, string> = { quantitative: "market-research", qualitative: "market-research", mixed: "market-research" };
export const areaKey = (name: string) => name.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60);
/** A mail with terms is an offer. A master agreement or NDA is only signed when both parties have signed it. */
export const TERMS_NOT_SIGNED = "These terms accompany the quotation. They are not a signed MSA or NDA, and attaching them to an e-mail does not show that a separate agreement was signed or accepted.";
