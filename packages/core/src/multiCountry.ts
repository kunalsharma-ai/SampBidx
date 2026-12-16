/**
 * Multi-country smart setup (spec section 22): enter common specifications once and
 * let every country inherit them, with overrides, locks and fill-empty-only behaviour.
 */
export type SpecValues = Record<string, unknown>;

export interface CountrySpec {
  country: string;
  values: SpecValues;
  /** Fields whose value was set for this country on purpose; inheritance leaves them alone. */
  overridden: string[];
  /** Locked countries ignore all bulk changes. */
  locked: boolean;
}

/** These are never copied by bulk actions unless the user names them explicitly. */
export const COUNTRY_SPECIFIC_FIELDS = ["cpi", "currency", "tax", "language"] as const;

export type ApplyMode = "all" | "selected" | "region" | "fill_empty";

export interface ApplyOptions {
  mode: ApplyMode;
  /** Countries to target for "selected" and "region" modes. */
  targets?: string[];
  /** Restrict which fields to apply. Defaults to every field in the master minus country-specific ones. */
  fields?: string[];
  /** Explicit opt-in to copy country-specific fields such as CPI or currency. */
  includeCountrySpecific?: boolean;
  /** Overwrite fields the user overrode for a country. Default false. */
  overwriteOverrides?: boolean;
}

export interface ApplyResult {
  countries: CountrySpec[];
  changes: { country: string; field: string; from: unknown; to: unknown }[];
  skippedLocked: string[];
}

const isEmpty = (v: unknown) => v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);

export function applyMaster(master: SpecValues, countries: CountrySpec[], opts: ApplyOptions): ApplyResult {
  const changes: ApplyResult["changes"] = [];
  const skippedLocked: string[] = [];
  const targets = opts.mode === "all" || opts.mode === "fill_empty" ? null : new Set((opts.targets ?? []).map((c) => c.toUpperCase()));
  if (targets && targets.size === 0) throw new Error("Choose at least one country to apply to");
  let fields = opts.fields ?? Object.keys(master);
  if (!opts.includeCountrySpecific) fields = fields.filter((f) => !(COUNTRY_SPECIFIC_FIELDS as readonly string[]).includes(f));

  const next = countries.map((c) => {
    if (targets && !targets.has(c.country)) return c;
    if (c.locked) {
      skippedLocked.push(c.country);
      return c;
    }
    const values = { ...c.values };
    for (const f of fields) {
      if (!(f in master)) continue;
      if (opts.mode === "fill_empty" && !isEmpty(values[f])) continue;
      if (c.overridden.includes(f) && !opts.overwriteOverrides) continue;
      if (JSON.stringify(values[f]) === JSON.stringify(master[f])) continue;
      changes.push({ country: c.country, field: f, from: values[f], to: master[f] });
      values[f] = master[f];
    }
    const overridden = opts.overwriteOverrides ? c.overridden.filter((f) => !fields.includes(f)) : c.overridden;
    return { ...c, values, overridden };
  });
  return { countries: next, changes, skippedLocked };
}

export function copyFromCountry(source: string, countries: CountrySpec[], targetsIn: string[], fields?: string[], includeCountrySpecific = false): ApplyResult {
  const src = countries.find((c) => c.country === source.toUpperCase());
  if (!src) throw new Error(`Country ${source} is not in this bid`);
  return applyMaster(src.values, countries, { mode: "selected", targets: targetsIn.filter((t) => t !== src.country), fields, includeCountrySpecific, overwriteOverrides: false });
}

export function overrideCountry(countries: CountrySpec[], country: string, field: string, value: unknown): CountrySpec[] {
  return countries.map((c) => {
    if (c.country !== country) return c;
    if (c.locked) throw new Error(`${country} is locked. Unlock it before editing.`);
    return { ...c, values: { ...c.values, [field]: value }, overridden: c.overridden.includes(field) ? c.overridden : [...c.overridden, field] };
  });
}

/** Undo: reverts a previous apply result's changes in reverse order. */
export function undoChanges(countries: CountrySpec[], changes: ApplyResult["changes"]): CountrySpec[] {
  const byCountry = new Map(countries.map((c) => [c.country, { ...c, values: { ...c.values } }]));
  for (const ch of [...changes].reverse()) {
    const c = byCountry.get(ch.country);
    if (!c) continue;
    if (ch.from === undefined) delete c.values[ch.field];
    else c.values[ch.field] = ch.from;
  }
  return countries.map((c) => byCountry.get(c.country)!);
}

/** CSV export/import for bulk editing in Excel. */
export function countrySpecsToCsv(countries: CountrySpec[], fields: string[]): string {
  const esc = (v: unknown) => {
    const s = v === undefined || v === null ? "" : Array.isArray(v) ? v.join("|") : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = [["country", "locked", ...fields].join(",")];
  for (const c of countries) rows.push([c.country, c.locked ? "yes" : "no", ...fields.map((f) => esc(c.values[f]))].join(","));
  return rows.join("\n");
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cur); cur = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cur); rows.push(row); row = []; cur = "";
    } else cur += ch;
  }
  if (cur !== "" || row.length) { row.push(cur); rows.push(row); }
  return rows.filter((r) => r.some((c) => c !== ""));
}
