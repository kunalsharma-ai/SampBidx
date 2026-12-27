/**
 * The global service catalogue and what a client sees of it.
 *
 * There is one catalogue for the whole platform, kept by the Console: industries, categories, products, services, sub-services
 * and the fields that belong to them. A client never gets the catalogue itself, only the entries that are switched on for it.
 * Every rule about what is switched on lives here, so the API, the forms and the tests read the same one.
 */
export type CatalogueKind = "INDUSTRY" | "CATEGORY" | "PRODUCT" | "SERVICE" | "SUBSERVICE" | "FIELD";
export const CATALOGUE_KINDS: Record<CatalogueKind, { one: string; many: string }> = {
  INDUSTRY: { one: "industry", many: "Industries" }, CATEGORY: { one: "category", many: "Categories" }, PRODUCT: { one: "product", many: "Products" },
  SERVICE: { one: "service", many: "Services" }, SUBSERVICE: { one: "sub-service", many: "Sub-services" }, FIELD: { one: "field", many: "Fields" },
};
/** These reach a client only when the Console switches them on. The others follow what they belong to and can be switched off. */
export const SHARED_ONE_BY_ONE: CatalogueKind[] = ["INDUSTRY", "PRODUCT", "SERVICE"];

export const CATALOGUE_FIELD_TYPES = {
  select: "Single-select dropdown", multiselect: "Multi-select dropdown", search: "Searchable dropdown", dependent: "Dependent dropdown", radio: "Radio buttons", text: "Text", textarea: "Long text", number: "Number", currency: "Amount of money",
  date: "Date", daterange: "Date range", checkbox: "Checkbox", toggle: "On / off switch", file: "File upload",
} as const;
export type CatalogueFieldType = keyof typeof CATALOGUE_FIELD_TYPES;
export const CHOICE_TYPES: CatalogueFieldType[] = ["select", "multiselect", "search", "radio", "dependent"];
export interface CatalogueOption { value: string; /** Shown only while the field it depends on has one of these values */ when?: string[]; off?: boolean }
export interface CatalogueFieldData { type: CatalogueFieldType; options?: CatalogueOption[]; default?: unknown; required?: boolean; hint?: string; min?: number; max?: number; /** Key of the field a dependent dropdown follows */ dependsOn?: string; /** For the team only: never printed on a quotation */ internal?: boolean; /** Levels that may fill it in; empty for everybody who may write bids */ roles?: string[] }
/** `plans` to `modules` are lists the Console fills for a product. They start empty, because nobody may invent them. */
export interface EntryData extends Partial<CatalogueFieldData> { icon?: string; accent?: string; logo?: string | null; aka?: string; category?: string; /** The methodology of Master Data this service stands for, and the study type it belongs to */ methodology?: string; part?: "quantitative" | "qualitative" | "other"; /** Describes who is asked, not work that is priced on its own */ audienceOnly?: boolean; units?: string[]; plans?: string[]; licences?: string[]; support?: string[]; modules?: string[] }
export interface CatalogueEntry {
  key: string; kind: CatalogueKind; name: string; description?: string | null;
  /** Empty for a field that belongs to every industry */
  industryKeys: string[]; categoryKey?: string | null; parentKey?: string | null; serviceKeys: string[]; productKeys: string[];
  data: EntryData; sort: number; active: boolean; locked: boolean;
  /** Set for an entry a client added for itself */
  ownerTenantId?: string | null;
}
/** What the Console and the client decided about one entry. */
export interface EntryAccess { entryKey: string; /** Decision of the Console; null leaves the usual rule */ on: boolean | null; /** Switched off by the client's own Super Admin */ clientOff: boolean; data: { required?: boolean; optionsOff?: string[] } }
export interface EnabledEntry extends CatalogueEntry { own: boolean; clientOff: boolean }

const text = (v: unknown) => (v === undefined || v === null ? "" : String(v).trim());
/** Part of a key that a person can read: "SEO & Content" becomes "seo-content". */
export const catalogueSlug = (v: string) => v.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "entry";
/** Two names that differ only in case, spaces, "&" and "and" or punctuation are the same name. */
export const catalogueNameKey = (v: string) => v.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replace(/&/g, " and ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const words = (v: string) => new Set(catalogueNameKey(v).split(" ").filter((w) => w && !["and", "or", "of", "the", "for", "services", "service"].includes(w)).map((w) => w.replace(/(?<=\w{3})s$/, "")));
/** Entries whose name means the same or nearly the same, the closest first. `exact` marks the ones that are the same. */
export function similarEntries<T extends { name: string; data?: EntryData }>(name: string, entries: T[]): { entry: T; exact: boolean }[] {
  const key = catalogueNameKey(name), mine = words(name); if (!key) return [];
  return entries.flatMap((entry) => {
    let best = 0;
    for (const n of [entry.name, ...text(entry.data?.aka).split("; ").filter(Boolean)]) {
      if (catalogueNameKey(n) === key) { best = 2; break; }
      const w = words(n); const same = [...mine].filter((x) => w.has(x)).length; if (same) best = Math.max(best, same / Math.max(mine.size, w.size));
    }
    return best >= 0.67 ? [{ entry, exact: best === 2, best }] : [];
  }).sort((a, b) => b.best - a.best).map(({ entry, exact }) => ({ entry, exact }));
}

/** True when the Console lets this client have the entry, whatever the client itself chose. Entries above it are not looked at. */
export function allowedByConsole(e: CatalogueEntry, a: EntryAccess | undefined, tenantId: string): boolean {
  if (!e.active || (e.ownerTenantId && e.ownerTenantId !== tenantId)) return false;
  return e.ownerTenantId || !SHARED_ONE_BY_ONE.includes(e.kind) ? a?.on !== false : a?.on === true;
}
/**
 * The catalogue of one client. An entry is there when it is active, the Console allows it, everything it belongs to is there too,
 * and the client has not switched it off. `forManaging` keeps what the client switched off itself, marked with `clientOff`.
 */
export function clientCatalogue(entries: CatalogueEntry[], access: EntryAccess[], tenantId: string, forManaging = false): EnabledEntry[] {
  const by = new Map(access.map((a) => [a.entryKey, a])); const on = new Map<string, EnabledEntry>();
  const any = (keys: string[]) => !keys.length || keys.some((k) => on.has(k));
  for (const kind of ["INDUSTRY", "CATEGORY", "PRODUCT", "SERVICE", "SUBSERVICE", "FIELD"] as const) for (const e of entries) {
    if (e.kind !== kind) continue; const a = by.get(e.key);
    if (!allowedByConsole(e, a, tenantId)) continue;
    const clientOff = !!a?.clientOff && !e.locked; if (clientOff && !forManaging) continue;
    if (kind === "SUBSERVICE" ? !on.has(e.parentKey ?? "") : !any(e.industryKeys) || !any(e.productKeys) || !any(e.serviceKeys)) continue;
    const keep = (keys: string[]) => keys.filter((k) => on.has(k));
    const off = new Set(a?.data.optionsOff ?? []); const data = kind !== "FIELD" ? e.data : { ...e.data, ...(e.data.options ? { options: e.data.options.filter((o) => !o.off && !off.has(o.value)) } : {}), required: a?.data.required ?? e.data.required ?? false };
    on.set(e.key, { ...e, industryKeys: keep(e.industryKeys), productKeys: keep(e.productKeys), serviceKeys: keep(e.serviceKeys), categoryKey: e.categoryKey && on.has(e.categoryKey) ? e.categoryKey : null, data, own: !!e.ownerTenantId, clientOff });
  }
  return [...on.values()].sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
}

/** What a person chose for a bid. */
export interface BidChoice { industryKey: string; productKeys: string[]; services: { key: string; subs: string[] }[]; fields: Record<string, unknown> }
/** The same with the names of that day. It stays readable when entries are renamed, switched off or taken away later. */
export interface BidScope { industry: { key: string; name: string }; products: { key: string; name: string }[]; services: { key: string; name: string; subs: { key: string; name: string }[] }[]; fields: { key: string; label: string; type: CatalogueFieldType; value: unknown; internal?: boolean }[] }
/** The industry whose bids are written with countries, sample, length and incidence, as before there was a catalogue. */
export const RESEARCH = "market-research";

/** The services one can choose for an industry and, where the industry sells products, for the chosen products. */
export const servicesFor = <T extends CatalogueEntry>(entries: T[], industryKey: string, productKeys: string[]): T[] => entries.filter((e) => e.kind === "SERVICE" && e.industryKeys.includes(industryKey) && (!e.productKeys.length || e.productKeys.some((k) => productKeys.includes(k))));
export const productsFor = <T extends CatalogueEntry>(entries: T[], industryKey: string): T[] => entries.filter((e) => e.kind === "PRODUCT" && e.industryKeys.includes(industryKey));
/** The fields that belong to a choice. A field tied to services or products appears only with one of them. */
export const fieldsFor = <T extends CatalogueEntry>(entries: T[], c: Pick<BidChoice, "industryKey" | "productKeys"> & { serviceKeys: string[] }): T[] => entries.filter((e) => e.kind === "FIELD" && (!e.industryKeys.length || e.industryKeys.includes(c.industryKey)) && (!e.serviceKeys.length || e.serviceKeys.some((k) => c.serviceKeys.includes(k))) && (!e.productKeys.length || e.productKeys.some((k) => c.productKeys.includes(k))));
/** The options a person can choose now. Those of a dependent dropdown follow the field it depends on. */
export function optionsNow(d: Partial<CatalogueFieldData>, values: Record<string, unknown>): string[] {
  const above = d.dependsOn ? [values[d.dependsOn]].flat().map(text).filter(Boolean) : [];
  return (d.options ?? []).filter((o) => !o.off && (!o.when?.length || o.when.some((w) => above.includes(w)))).map((o) => o.value);
}
export const emptyValue = (v: unknown) => v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length) || (typeof v === "object" && !Array.isArray(v) && !Object.values(v as object).some(Boolean));
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** What is wrong with one value, or null. `values` holds the other fields, for dropdowns that depend on them. */
export function fieldProblem(name: string, d: Partial<CatalogueFieldData>, v: unknown, values: Record<string, unknown>): string | null {
  if (emptyValue(v) || (d.type === "checkbox" && v === false)) return d.required && !(d.type === "toggle") ? `Fill in "${name}"` : null;
  const one = (x: unknown) => (typeof x === "string" && optionsNow(d, values).includes(x) ? null : `"${text(x).slice(0, 60)}" cannot be chosen for "${name}"`);
  switch (d.type) {
    case "select": case "search": case "radio": case "dependent": return one(v);
    case "multiselect": return Array.isArray(v) ? v.map(one).find(Boolean) ?? null : `Choose from the list for "${name}"`;
    case "number": { const n = Number(v); return !Number.isFinite(n) ? `Enter a number for "${name}"` : d.min !== undefined && n < d.min ? `"${name}" must be at least ${d.min}` : d.max !== undefined && n > d.max ? `"${name}" can be at most ${d.max}` : null; }
    case "currency": return /^\d{1,12}(\.\d{1,2})?$/.test(text(v)) ? null : `Enter an amount for "${name}"`;
    case "date": return DAY.test(text(v)) && !Number.isNaN(Date.parse(text(v))) ? null : `Choose a date for "${name}"`;
    case "daterange": { const r = v as { from?: unknown; to?: unknown }; const a = text(r.from), b = text(r.to); return !DAY.test(a) || !DAY.test(b) ? `Choose both dates for "${name}"` : a > b ? `"${name}" ends before it starts` : null; }
    case "checkbox": case "toggle": return typeof v === "boolean" ? null : `"${name}" is on or off`;
    case "file": return Array.isArray(v) && v.length <= 10 && v.every((x) => x && typeof x === "object" && typeof (x as { id?: unknown }).id === "string" && typeof (x as { name?: unknown }).name === "string") ? null : `Upload a file for "${name}"`;
    default: return typeof v === "string" && v.length <= (d.type === "textarea" ? 5000 : 500) ? null : `"${name}" is too long`;
  }
}
/** A value as it is written on paper. */
export function fieldText(type: CatalogueFieldType, v: unknown): string {
  if (emptyValue(v)) return "";
  if (type === "checkbox" || type === "toggle") return v ? "Yes" : "No";
  if (type === "daterange") { const r = v as { from: string; to: string }; return `${r.from} to ${r.to}`; }
  if (type === "file") return (v as { name: string }[]).map((x) => x.name).join(", ");
  return Array.isArray(v) ? v.join(", ") : text(v);
}

/**
 * Checks a choice against the catalogue of the client and writes down its names. `before` is what the bid already has: entries that were
 * switched off since then may stay on a bid that carries them, but none can be added.
 */
export function readChoice(c: BidChoice, entries: EnabledEntry[], level: string, before?: BidScope | null): { scope: BidScope } | { problem: string; field?: string } {
  const by = new Map(entries.map((e) => [e.key, e])); const gone = { problem: "This is not part of your catalogue any more. Choose again." };
  const industry = by.get(c.industryKey); const oldIndustry = before?.industry.key === c.industryKey ? before.industry : null;
  if (industry?.kind !== "INDUSTRY" && !oldIndustry) return { problem: "Choose an industry that is available to your organisation" };
  const products: BidScope["products"] = [];
  for (const k of new Set(c.productKeys)) {
    const p = by.get(k), old = before?.products.find((x) => x.key === k); if (p?.kind === "PRODUCT" && p.industryKeys.includes(c.industryKey)) products.push({ key: k, name: p.name }); else if (old) products.push(old); else return gone;
  }
  const services: BidScope["services"] = [];
  for (const s of c.services) {
    if (services.some((x) => x.key === s.key)) continue;
    const e = by.get(s.key), old = before?.services.find((x) => x.key === s.key);
    const fits = e?.kind === "SERVICE" && e.industryKeys.includes(c.industryKey) && (!e.productKeys.length || e.productKeys.some((k) => products.some((p) => p.key === k)));
    if (!fits && !old) return gone;
    const subs: { key: string; name: string }[] = [];
    for (const k of new Set(s.subs)) { const x = by.get(k), was = old?.subs.find((y) => y.key === k); if (x?.kind === "SUBSERVICE" && x.parentKey === s.key) subs.push({ key: k, name: x.name }); else if (was) subs.push(was); else return gone; }
    services.push({ key: s.key, name: fits ? e!.name : old!.name, subs });
  }
  const ask = fieldsFor(entries, { industryKey: c.industryKey, productKeys: products.map((p) => p.key), serviceKeys: services.map((s) => s.key) }); const fields: BidScope["fields"] = [];
  for (const f of ask) {
    const d = f.data as CatalogueFieldData, v = c.fields[f.key], old = before?.fields.find((x) => x.key === f.key); const same = !!old && JSON.stringify(old.value) === JSON.stringify(v);
    const may = !d.roles?.length || d.roles.includes(level);
    if (!may && !emptyValue(v) && !same) return { problem: `You may not fill in "${f.name}"`, field: f.key };
    const wrong = same || !may ? null : fieldProblem(f.name, d, v, c.fields); if (wrong) return { problem: wrong, field: f.key };
    if (!emptyValue(v)) fields.push({ key: f.key, label: f.name, type: d.type, value: v, ...(d.internal ? { internal: true } : {}) });
  }
  // What was filled in for a field that has been switched off since then stays on the bid.
  for (const old of before?.fields ?? []) if (!ask.some((f) => f.key === old.key) && !by.has(old.key)) fields.push(old);
  return { scope: { industry: industry?.kind === "INDUSTRY" ? { key: industry.key, name: industry.name } : oldIndustry!, products, services, fields } };
}
/** Industry, services and fields for the facts on a quotation. What is for the team only is left out. */
export function scopeFacts(s: BidScope | null | undefined): [string, string][] {
  if (!s?.industry) return [];
  return [["Industry", s.industry.name], ["Products", s.products.map((p) => p.name).join(", ")], ["Services", s.services.map((x) => x.name + (x.subs.length ? ` (${x.subs.map((y) => y.name).join(", ")})` : "")).join(", ")], ...s.fields.filter((f) => !f.internal).map((f) => [f.label, fieldText(f.type, f.value)] as [string, string])].filter(([, v]) => v) as [string, string][];
}

/** The rate card of a catalogue service, or of a service for one product. The rest of the program treats it as the name of a service. */
export const catalogueRateKey = (service: string, product?: string | null) => `cat:${service}${product ? `@${product}` : ""}`;
export function readRateKey(key: string | null | undefined): { service: string; product: string | null } | null { const m = /^cat:([^@]+)(?:@(.+))?$/.exec(key ?? ""); return m ? { service: m[1], product: m[2] ?? null } : null; }
/** The names a rate card is looked up under, the most exact first. */
export const rateKeysFor = (key: string): string[] => { const k = readRateKey(key); return k?.product ? [key, catalogueRateKey(k.service)] : [key]; };
export const PRICING_UNITS = ["Project", "Month", "Hour", "Day", "Week", "Quarter", "Year", "User", "Licence", "Milestone", "Campaign", "Page", "Word", "Record", "Transaction", "Report", "Employee", "Session", "Visit", "Unit"];
export const sameUnit = (a: unknown, b: unknown) => text(a).toLowerCase().replace(/^per\s+/, "").replace(/s$/, "") === text(b).toLowerCase().replace(/^per\s+/, "").replace(/s$/, "");
