import { formatWording, RESEARCH, scopeFacts, specParts, type BidScope, type SnapshotCountry } from "@sampbidx/core";

/** What the bid form holds about the project besides figures. It goes into the PDF without being typed a second time. */
export interface ProjectText { facts: [string, string][]; scope: string; description: string; requirements: string }

const str = (v: unknown) => (v === null || v === undefined ? "" : Array.isArray(v) ? v.join(", ") : String(v).trim());
const flat = (t: string) => t.replace(/\s+/g, " ").trim().toLowerCase();

/** The client's budget, the priority and the dates of the request are for the team only and are left out on purpose. */
export function projectText(bid: { category: string; industry: string | null; industryKey?: string; scope?: unknown; rfq: { projectCategory: string | null; description: string | null; sourceText: string | null; spec: unknown } | null }, countries: SnapshotCountry[]): ProjectText {
  const spec = (bid.rfq?.spec ?? {}) as Record<string, unknown>; const parts = countries.flatMap((c) => specParts(c.country, c.values, bid.category));
  const all = (k: string) => [...new Set(parts.flatMap((p) => str(p.values[k]).split(/\s*,\s*/)).filter(Boolean))].join(", ");
  // A bid of another industry states what was chosen for it; the sector of the client says nothing there.
  const scope = (bid.scope ?? null) as BidScope | null, other = !!scope && bid.industryKey !== RESEARCH; const chosen = scopeFacts(scope);
  const facts = ([
    ["Project category", str(bid.rfq?.projectCategory)], ...(other ? chosen : [["Industry", str(bid.industry) || all("industry")], ["Service / methodology", all("methodology")], ...chosen.filter(([k]) => k !== "Industry")] as [string, string][]), ["Target audience", all("audience")],
    ["Fieldwork timeline", str(spec.timeline)], ["Target completes per group", str(spec.targetCompletes)],
  ] as [string, string][]).filter(([, v]) => v);
  // A description that was taken over from the client's e-mail is the client's own letter, not a text of the quotation.
  const description = str(bid.rfq?.description); const source = flat(str(bid.rfq?.sourceText));
  return {
    facts, description: source && description && source.includes(flat(description)) ? "" : description, requirements: str(spec.notes),
    scope: formatWording(countries.map((c) => ({ name: c.countryName ?? c.country, values: c.values })), bid.category).scope,
  };
}
