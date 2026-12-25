"use client";
import { useState } from "react";
import { Copy, Plus, Trash2, Users } from "lucide-react";
import { changeMethodology, countriesOfGroup, fitsStudyType, formatFor, groupValues, targetGroups, withGroupMeta, withGroupRows, type BidPart, type GroupMeta } from "@sampbidx/core";
import { Button, Field, Input, Select } from "@/components/ui";
import { fmtMoney } from "@/lib/format";
import { MasterMany } from "../MasterPick";
import { ServicePick } from "./ServicePick";
import { SpecTable, totalAt, type OwnPrices, type Spec, type useCardPrices } from "./SpecTable";

type Draft = GroupMeta & { service: string };
/**
 * The target groups of a bid. What belongs to a country is kept in its values; a group without countries lives here until it gets some.
 * `category` is the study type; in a bid with both, every group has its own part.
 */
export function useGroups(rows: Spec[], setRows: (r: Spec[]) => void, category: string) {
  const [draft, setDraft] = useState<Record<string, Draft>>({});
  const saved = rows.length ? targetGroups(rows, category) : []; const ids = [...new Set([...saved.map((g) => g.id), ...Object.keys(draft)])].sort((a, b) => Number(a.slice(1) || 1) - Number(b.slice(1) || 1)); if (!ids.length) ids.push("");
  const fixed: BidPart | null = category === "mixed" ? null : category === "qualitative" ? "qualitative" : category === "other" ? "other" : "quantitative";
  const groups = ids.map((id): Draft => {
    const own = countriesOfGroup(rows, id); const used = [...new Set(own.map((r) => String(r.values.methodology ?? "")))]; const none: Draft = { id, name: "", industry: "", part: "quantitative", service: "" }; const g: Draft = { ...none, ...saved.find((x) => x.id === id), ...draft[id] };
    return { ...g, part: fixed ?? (g.part === "qualitative" ? "qualitative" : "quantitative"), service: own.length ? (used.length === 1 ? used[0] : "") : g.service };
  });
  const change = (g: Draft, p: Partial<Draft>) => {
    const next = { ...g, ...p }; let r = rows;
    if (p.service !== undefined || p.part) {
      if (p.part && !fitsStudyType(next.service, next.part)) next.service = "";
      r = withGroupRows(r, g.id, countriesOfGroup(r, g.id).map((x) => (x.locked ? x : { ...x, values: changeMethodology(x.values, p.part && fitsStudyType(String(x.values.methodology ?? ""), next.part) ? String(x.values.methodology ?? "") : next.service, next.part) })));
    }
    setDraft((d) => ({ ...d, [g.id]: next })); if (r.length) setRows(withGroupMeta(r, next, category));
  };
  return {
    groups, change, reset: () => setDraft({}),
    /** Groups without countries, for a bid that is put aside and opened again. */
    pending: draft, restore: setDraft,
    add: (p: Partial<Draft> = {}) => { const id = `g${Math.max(1, ...ids.map((x) => Number(x.slice(1) || 1))) + 1}`; const last = groups[groups.length - 1]; setDraft((d) => ({ ...d, ...Object.fromEntries(groups.map((g) => [g.id, g])), [id]: { id, name: "", industry: "", part: last.part, service: last.service, ...p } })); },
    remove: (id: string) => { setDraft((d) => Object.fromEntries(Object.entries(d).filter(([k]) => k !== id))); setRows(withGroupRows(rows, id, [])); },
    /** Another study type for the whole bid: services that do not belong to it are taken off. */
    study: (to: string) => {
      const part = (g: Draft): BidPart => (to === "mixed" ? (g.part === "qualitative" ? "qualitative" : "quantitative") : to === "qualitative" ? "qualitative" : to === "other" ? "other" : "quantitative"); let r = rows; const d: Record<string, Draft> = {};
      for (const g of groups) { const x = part(g); const service = fitsStudyType(g.service, x) ? g.service : ""; d[g.id] = { ...g, part: x, service }; r = withGroupMeta(withGroupRows(r, g.id, countriesOfGroup(r, g.id).map((c) => ({ ...c, values: x === g.part ? c.values : changeMethodology(c.values, fitsStudyType(String(c.values.methodology ?? ""), x) ? String(c.values.methodology ?? "") : "", x) }))), d[g.id], to); }
      if (to === "mixed" && new Set(Object.values(d).map((g) => g.part)).size < 2) d.g2 ??= { id: "g2", name: "", industry: "", part: groups[0].part === "qualitative" ? "quantitative" : "qualitative", service: "" };
      setDraft(d); setRows(r);
    },
  };
}

export function TargetGroups({ rows, setRows, category, state, editable, clientId, currency, prices, own = {}, setOwn, defaults = {} }: { rows: Spec[]; setRows: (r: Spec[]) => void; category: string; state: ReturnType<typeof useGroups>; editable: boolean; clientId: string | null; currency: string; prices: ReturnType<typeof useCardPrices>; own?: OwnPrices; setOwn?: (v: OwnPrices) => void; defaults?: Record<string, unknown> }) {
  const { groups, change } = state; const many = groups.length > 1;
  return (
    <div className="divide-y">
      {groups.map((g, i) => {
        const mine = countriesOfGroup(rows, g.id); const x = formatFor(g.service, g.part); const first = countriesOfGroup(rows, groups[0].id); const sum = totalAt(mine, prices.q, own, g.id, g.part);
        // A price belongs to its service: with another one, prices typed for the group are taken back.
        const service = (v: string) => { const next = formatFor(v, g.part); if (setOwn && next.unit[0] !== x.unit[0]) setOwn({ ...own, ...Object.fromEntries(mine.map((r) => [g.id ? `${r.country}:${g.id}` : r.country, null])) }); change(g, { service: v }); };
        return (
          <section key={g.id} aria-label={many ? `Target group ${i + 1}` : undefined} className={many ? "border-s-4 border-s-(--accent)" : ""}>
            <div className="bg-(--surface-2) p-4">
              {many && <div className="mb-3 flex flex-wrap items-center gap-2"><Users className="size-4 text-(--accent)" /><b>Target group {i + 1}</b>{g.name && <span data-no-translate>{g.name}</span>}{sum > 0 && <span className="text-sm muted tabular-nums">{fmtMoney(sum, currency)}</span>}{editable && <Button size="sm" variant="ghost" className="ms-auto" disabled={mine.some((r) => r.locked)} icon={<Trash2 className="size-3.5" />} onClick={() => state.remove(g.id)}>Remove group</Button>}</div>}
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {category === "mixed" && <Field label="Part"><Select disabled={!editable} value={g.part} onChange={(e) => change(g, { part: e.target.value as BidPart })}><option value="quantitative">Quantitative</option><option value="qualitative">Qualitative</option></Select></Field>}
                <Field label="Service / methodology"><ServicePick part={g.part} disabled={!editable} value={g.service} onChange={service} placeholder={mine.length && !g.service && mine.some((r) => r.values.methodology) ? "Differs by country" : "Choose"} /></Field>
                <Field label="Target group name"><Input disabled={!editable} value={g.name} placeholder={many ? "For example: IT decision makers" : "Optional"} onChange={(e) => change(g, { name: e.target.value.slice(0, 120) })} /></Field>
                <Field label="Industry of this group"><MasterMany list="industries" label="Industry of this group" disabled={!editable} value={g.industry} onChange={(v) => change(g, { industry: v })} /></Field>
              </div>
              {editable && !g.service && <p className="mt-2 text-xs muted">The columns below change to fit the service you choose.</p>}
            </div>
            <SpecTable rows={mine} setRows={(r) => setRows(withGroupRows(rows, g.id, r))} category={g.part} group={g.id} service={g.service} editable={editable} clientId={clientId} currency={currency} prices={prices} own={own} setOwn={setOwn} defaults={{ ...(i ? {} : defaults), methodology: g.service, ...groupValues(g, category) }}
              copy={editable && i > 0 && !mine.length && first.length ? <Button size="sm" variant="soft" icon={<Copy className="size-3.5" />} onClick={() => setRows(withGroupRows(rows, g.id, first.map((r) => ({ country: r.country, overridden: [], locked: false, values: { methodology: g.service, ...groupValues(g, category) } }))))}>Same countries as the first group</Button> : null} />
          </section>);
      })}
      {editable && <div className="flex flex-wrap items-center gap-3 p-4"><Button variant="soft" icon={<Plus className="size-4" />} onClick={() => state.add()}>Add target group</Button><span className="text-xs muted">Each group has its own industry, service, countries, sample and price.</span></div>}
    </div>
  );
}
