import { catalogueFormat, changeMethodology, countriesOfGroup, fitsStudyType, RESEARCH, specParts, withGroupRows, type BidChoice, type BidPart, type BidScope, type CatalogueEntry, type CountrySpec } from "@sampbidx/core";

type Row = CountrySpec;
export type Line = { id: string; svc: string; prd: string; unit: string; name: string };
const text = (v: unknown) => (v === undefined || v === null ? "" : String(v));
const groupId = (n: number) => (n === 1 ? "" : `g${n}`);

/** The choice with its names, in the shape a saved bid has. */
export function namesOf(c: BidChoice, entries: CatalogueEntry[], before?: BidScope | null): Pick<BidScope, "products" | "services"> {
  const name = (k: string, old?: { key: string; name: string }[]) => entries.find((e) => e.key === k)?.name ?? old?.find((x) => x.key === k)?.name ?? k;
  return { products: c.productKeys.map((key) => ({ key, name: name(key, before?.products) })), services: c.services.map((s) => { const old = before?.services.find((x) => x.key === s.key); return { key: s.key, name: name(s.key, before?.services), subs: s.subs.map((key) => ({ key, name: name(key, old?.subs) })) }; }) };
}
type Names = ReturnType<typeof namesOf>;
/** One price line for every service, and for every product it is delivered for. */
export function wantedLines(n: Names, entries: CatalogueEntry[]): Omit<Line, "id">[] {
  return n.services.flatMap((s) => {
    const e = entries.find((x) => x.key === s.key); const unit = e?.data.units?.[0] ?? "Project"; const fits = n.products.filter((p) => !e?.productKeys.length || e.productKeys.includes(p.key));
    return fits.length ? fits.map((p) => ({ svc: s.key, prd: p.key, unit, name: `${p.name}: ${s.name}` })) : [{ svc: s.key, prd: "", unit, name: s.name }];
  });
}
/** The lines that are in the rows now, in their order. */
export function linesIn(rows: Row[]): Line[] {
  const by = new Map<string, Line>();
  for (const r of rows) for (const p of specParts(r.country, r.values, "other")) if (p.values.svc && !by.has(p.group)) by.set(p.group, { id: p.group, svc: text(p.values.svc), prd: text(p.values.prd), unit: text(p.values.unit) || "Project", name: text(p.values.methodology) });
  return [...by.values()].sort((a, b) => Number(a.id.slice(1) || 1) - Number(b.id.slice(1) || 1));
}
const valuesOf = (l: Omit<Line, "id">, n: Names) => { const subs = n.services.find((s) => s.key === l.svc)?.subs.map((x) => x.name) ?? []; return { methodology: l.name, svc: l.svc, ...(l.prd ? { prd: l.prd } : {}), unit: l.unit, ...(subs.length ? { subs } : {}) }; };
export function addLine(rows: Row[], l: Omit<Line, "id">, n: Names): Row[] {
  const used = new Set(rows.flatMap((r) => specParts(r.country, r.values, "other").map((p) => p.group))); let i = 1; while (used.has(groupId(i))) i++;
  return withGroupRows(rows, groupId(i), rows.map((r) => ({ country: r.country, overridden: [], locked: r.locked, values: valuesOf(l, n) })));
}
/** Brings the rows in line with the choice: removed services go, new ones come, everything that was typed stays. */
export function syncLines(rows: Row[], n: Names, entries: CatalogueEntry[]): Row[] {
  const want = wantedLines(n, entries); const same = (a: { svc: string; prd: string }, b: { svc: string; prd: string }) => a.svc === b.svc && a.prd === b.prd; const codes = rows.map((r) => r.country); let next = rows;
  // Rows of another industry leave only their countries behind.
  if (!linesIn(rows).length) next = [];
  for (const l of linesIn(next)) { const w = want.find((x) => same(x, l)); next = withGroupRows(next, l.id, w ? countriesOfGroup(next, l.id).map((r) => { const { subs: _s, ...v } = r.values; return { ...r, values: { ...v, ...valuesOf({ ...w, unit: l.unit }, n) } }; }) : []); }
  const have = linesIn(next); for (const c of codes) if (!next.some((r) => r.country === c)) next = [...next, { country: c, overridden: [], locked: false, values: { off: true } }];
  for (const w of want) if (!have.some((l) => same(l, w))) next = addLine(next, w, n);
  return next.filter((r) => !r.values.off || r.values.groups);
}
/** Another list of countries. A new one starts with every service. */
export function withCountries(rows: Row[], codes: string[], n: Names, entries: CatalogueEntry[]): Row[] {
  const lines = linesIn(rows); const kept = rows.filter((r) => codes.includes(r.country)); const fresh = codes.filter((c) => !rows.some((r) => r.country === c)); if (!fresh.length) return kept;
  if (!lines.length) return syncLines(codes.map((country) => ({ country, values: { off: true, groups: {} }, overridden: [], locked: false })), n, entries);
  let next: Row[] = [...kept, ...fresh.map((country) => ({ country, values: { off: true } as Record<string, unknown>, overridden: [], locked: false }))];
  for (const l of lines) next = withGroupRows(next, l.id, [...countriesOfGroup(next, l.id), ...fresh.map((country) => ({ country, overridden: [], locked: false, values: valuesOf(l, n) }))]);
  return next;
}
export const lineUnit = (l: Line) => catalogueFormat({ svc: l.svc, unit: l.unit })!.unit;

/** Market research: the study type and the target groups that follow from the chosen services. */
export function researchPlan(c: BidChoice, entries: CatalogueEntry[]): { category: string | null; groups: { part: BidPart; service: string }[] } {
  if (c.industryKey !== RESEARCH) return { category: "other", groups: [] };
  const list = c.services.flatMap((s) => entries.filter((e) => e.key === s.key)); const parts = new Set(list.map((e) => e.data.part).filter(Boolean)); const quant = parts.has("quantitative"), qual = parts.has("qualitative");
  const category = quant && qual ? "mixed" : qual ? "qualitative" : quant ? "quantitative" : parts.has("other") ? "other" : null;
  return { category, groups: category ? list.filter((e) => e.data.part && e.data.methodology && (category === "mixed" ? e.data.part !== "other" : e.data.part === category)).map((e) => ({ part: e.data.part!, service: e.data.methodology! })) : [] };
}
/** Puts the chosen services into rows that are already there, group by group. */
export function researchRows(rows: Row[], plan: { part: BidPart; service: string }[], category: string): Row[] {
  let next = rows.flatMap((r): Row[] => { const p = specParts(r.country, r.values, category).filter((x) => !x.values.svc); return p.length ? [r] : [{ ...r, overridden: [], values: {} }]; });
  plan.forEach((g, i) => { const id = groupId(i + 1); const mine = countriesOfGroup(next, id); if (mine.length) next = withGroupRows(next, id, mine.map((r) => { const old = text(r.values.methodology); const v = old === g.service ? r.values : changeMethodology(r.values, fitsStudyType(g.service, g.part) ? g.service : "", g.part); return { ...r, values: { ...v, ...(category === "mixed" ? { part: g.part } : {}) } }; })); });
  return next;
}
export const researchGroups = (plan: { part: BidPart; service: string }[]) => Object.fromEntries(plan.map((g, i) => [groupId(i + 1), { id: groupId(i + 1), name: "", industry: "", part: g.part, service: g.service, audience: "" }]));
