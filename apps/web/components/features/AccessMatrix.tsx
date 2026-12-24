"use client";
import { Fragment, useState } from "react";
import { Search } from "lucide-react";
import { Badge } from "@/components/ui";
import { FeatureIcon } from "@/lib/icons";
import { cx } from "@/lib/format";
import { useApi } from "@/lib/hooks";

export type Grant = { level: "none" | "view" | "edit" | "full"; visibility: "visible" | "hidden" | "locked" };
export type Grants = Record<string, Grant>;
export type Capability = { key: string; module: string; name: string; description: string; icon: string; levels: string[]; maxLevel: Grant["level"]; dependsOn: string[]; state: "active" | "locked" | "not_live"; implemented: boolean; mine: Grant["level"] };
export type Capabilities = { modules: { key: string; name: string; icon: string }[]; features: Capability[] };
export const useCapabilities = () => useApi<Capabilities>("/org/features");

const ORDER: Grant["level"][] = ["none", "view", "edit", "full"];
const NAME: Record<Grant["level"], string> = { none: "Off", view: "View", edit: "Edit", full: "Full" };
const OFF: Grant = { level: "none", visibility: "visible" };
const isOff = (g?: Grant) => !g || g.level === "none" || g.visibility === "hidden";
export const sameGrant = (a?: Grant, b?: Grant) => (isOff(a) && isOff(b)) || (a?.level === b?.level && a?.visibility === b?.visibility);
export const grantText = (g?: Grant) => (isOff(g) ? NAME.none : g!.visibility === "locked" ? "Locked" : NAME[g!.level]);

/** One column of the matrix: a role, a person or a set of people. */
export interface Column {
  id: string; title: string; note?: string; role: "admin" | "member"; value: Grants; onChange?: (next: Grants) => void;
  /** What applies when a feature is not listed in `value`. Shown as the first choice. */
  base?: Grants; baseLabel?: string;
}

/** Access per feature. Offers only what the organisation has and, for an Admin, no more than their own access. */
export function AccessMatrix({ caps, columns }: { caps: Capabilities; columns: Column[] }) {
  const [q, setQ] = useState("");
  const shown = caps.features.filter((f) => `${f.name} ${f.description}`.toLowerCase().includes(q.toLowerCase()));
  const groups = caps.modules.map((m) => ({ m, items: shown.filter((f) => f.module === m.key) })).filter((g) => g.items.length);
  return (
    <div>
      <div className="flex items-center gap-2 border-b px-4 py-2.5"><Search className="size-4 muted" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a feature" aria-label="Find a feature" className="flex-1 bg-transparent text-sm outline-none" /></div>
      <div className="overflow-x-auto scroll-thin">
        <table className="w-full text-sm">
          <thead><tr><th className="px-4 py-3 text-start text-xs font-semibold muted">Feature</th>{columns.map((c) => <th key={c.id} className="px-2 py-3 text-center"><div className="text-xs font-bold">{c.title}</div>{c.note && <div className="text-[0.68rem] font-normal muted">{c.note}</div>}</th>)}</tr></thead>
          <tbody>
            {groups.map(({ m, items }) => (
              <Fragment key={m.key}>
                <tr><td colSpan={columns.length + 1} className="bg-(--surface-2) px-4 py-1.5 text-[0.7rem] font-bold uppercase tracking-widest muted">{m.name}</td></tr>
                {items.map((f) => (
                  <tr key={f.key} className="border-t">
                    <td className="px-4 py-2">
                      <div className="flex flex-wrap items-center gap-2"><FeatureIcon name={f.icon} className="size-4 text-(--accent)" /><span className="font-semibold">{f.name}</span>{f.state === "locked" && <Badge tone="bad">Locked by the platform</Badge>}{!f.implemented && <Badge tone="warn">Not live yet</Badge>}</div>
                      <div className="max-w-xl ps-6 text-[0.72rem] muted">{f.description}{f.dependsOn.length > 0 && <> <span>Needs</span> {f.dependsOn.map((k) => caps.features.find((x) => x.key === k)?.name ?? k).join(", ")}.</>}</div>
                    </td>
                    {columns.map((c) => <td key={c.id} className="px-2 py-1.5 text-center"><Cell f={f} c={c} /></td>)}
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
        {!groups.length && <p className="p-6 text-center text-sm muted">No feature matches.</p>}
      </div>
    </div>
  );
}

function Cell({ f, c }: { f: Capability; c: Column }) {
  if (!f.levels.includes(c.role)) return <span className="text-xs muted">{f.levels.length === 1 ? "Super Admins only" : "Admins only"}</span>;
  const own = c.value[f.key];
  const now = own ?? c.base?.[f.key] ?? OFF;
  if (!c.onChange || f.state === "locked") return <span className={cx("text-xs font-semibold", isOff(now) && "muted")}>{grantText(now)}</span>;
  const cap = Math.min(ORDER.indexOf(f.maxLevel), Math.max(ORDER.indexOf(f.mine), ORDER.indexOf(isOff(own) ? "none" : own!.level)));
  const value = own ? (own.visibility === "locked" ? "locked" : isOff(own) ? "none" : own.level) : c.base ? "base" : "none";
  const pick = (v: string) => {
    const { [f.key]: _, ...rest } = c.value; // eslint-disable-line @typescript-eslint/no-unused-vars
    if (v === "base") return c.onChange!(rest);
    const g: Grant = v === "locked" ? { level: isOff(now) ? "view" : now.level, visibility: "locked" } : v === "none" ? { level: "none", visibility: "hidden" } : { level: v as Grant["level"], visibility: "visible" };
    c.onChange!({ ...rest, [f.key]: g });
  };
  return (
    <select aria-label={`${f.name}: ${c.title}`} value={value} onChange={(e) => pick(e.target.value)} className={cx("rounded-lg border bg-(--surface-solid) px-2 py-1 text-xs font-semibold", value === "base" || value === "none" ? "muted" : "border-(--accent) text-(--accent)")}>
      {c.base && <option value="base">{c.baseLabel ?? `As the role: ${grantText(c.base[f.key])}`}</option>}
      {ORDER.filter((_, i) => i <= cap).map((l) => <option key={l} value={l}>{NAME[l]}</option>)}
      {cap > 0 && <option value="locked">Shown, but locked</option>}
    </select>
  );
}
