"use client";
import { useMemo } from "react";
import { Plus, Trash2 } from "lucide-react";
import { TERMS_OPS, TERMS_STATUSES, isGroup, whenText, type TermsArea, type TermsAudience, type TermsCondition, type TermsFact, type TermsGroup, type TermsOp, type TermsScope, type TermsSettings } from "@sampbidx/core";
import { Badge, Button, Input, Select } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import { cx } from "@/lib/format";
import { Picker, type Option } from "../ops/bits";

export type Kind = "clause" | "template" | "rule";
export interface Draft { changes: Record<string, unknown>; reason: string; byId: string; at: string; asked: boolean }
export interface Entry { id: string; ref: string | null; audience: TermsAudience; when: TermsGroup | null; priority: number; active: boolean; status: keyof typeof TERMS_STATUSES; version: number; draft: Draft | null; effectiveFrom: string | null; effectiveTo: string | null; archivedAt: string | null; seedKey: string | null; scope: TermsScope; createdBy: string | null; updatedBy: string | null; approvedBy: string | null; approvedAt: string | null; createdAt: string; updatedAt: string }
export interface ClauseRow extends Entry { category: string; title: string; body: string; section: string; mandatory: boolean; topics: Record<string, string>; clientId: string | null; client: string | null; apply: "AUTO" | "TEMPLATE"; sortOrder: number; replaces: string[]; legalReviewed: boolean; versions: { version: number; title: string; body: string; at: string }[]; usedIn: { id: string; ref: string; name: string }[] }
export interface TemplateRow extends Entry { name: string; description: string | null; applicability: string | null; fallback: boolean; clauses: { id: string; on: boolean }[] }
export interface RuleRow extends Entry { name: string; description: string | null; include: string[]; exclude: string[]; set: { advancePercent?: string | null }; needsApproval: boolean }
export interface Rights { canEdit: boolean; canCreate: boolean; canApprove: boolean; canArchive: boolean; canImport: boolean; canConfigure: boolean; canManage: boolean }
export interface Meta extends Rights { facts: TermsFact[]; choices: Record<string, Option[]>; areas: TermsArea[]; settings: TermsSettings; variables: Record<TermsAudience, { key: string; label: string }[]>; purposes: Option[]; notice: string }

export const useMeta = () => useApi<Meta>("/terms/meta", { dedupingInterval: 20_000 });
export const useClauses = () => useApi<{ items: ClauseRow[] } & Rights>("/terms");
export const optionsOf = (m: Meta, f: TermsFact | undefined): Option[] => f?.options ?? (f?.list ? m.choices[f.list] ?? [] : []);
/** What a condition says, with the names the organisation uses. */
export function useWhenText(m: Meta | undefined) {
  return useMemo(() => { const names = new Map<string, string>(); for (const f of m?.facts ?? []) for (const o of optionsOf(m as Meta, f)) names.set(`${f.key} ${o.value}`, o.label); return (w: TermsGroup | null | undefined) => whenText(w, (fact, v) => names.get(`${fact} ${v}`) ?? v); }, [m]);
}
export const isWaiting = (r: Entry) => r.status === "PENDING" || !!r.draft?.asked;

export function StateBadges({ r }: { r: Entry }) {
  const past = r.effectiveTo && new Date(r.effectiveTo) < new Date(new Date().toDateString()), later = r.effectiveFrom && new Date(r.effectiveFrom) > new Date();
  return <>{!r.active ? <Badge tone="neutral">Switched off</Badge> : <Badge tone={r.status === "APPROVED" ? "ok" : r.status === "PENDING" ? "warn" : "neutral"}>{TERMS_STATUSES[r.status]}</Badge>}{r.draft && <Badge tone="warn">{r.draft.asked ? "Change waits for approval" : "Change not published yet"}</Badge>}{past && <Badge tone="bad">Expired</Badge>}{later && <Badge tone="info">Starts later</Badge>}</>;
}

const OPS: Record<string, TermsOp[]> = { choice: ["is", "not", "known", "unknown"], number: ["below", "above", "known", "unknown"] };
/** Conditions with "all" and "any", also inside each other. An empty group fits every bid. */
export function WhenEditor({ value, onChange, meta, audience, depth = 0, onRemove }: { value: TermsGroup | null; onChange: (v: TermsGroup) => void; meta: Meta; audience: TermsAudience; depth?: number; onRemove?: () => void }) {
  const g = value ?? { match: "all", items: [] }; const facts = meta.facts.filter((f) => (audience === "VENDOR" ? ["vendor", "document", "country", "methodology", "currency"].includes(f.key) : f.audience !== "VENDOR"));
  const set = (i: number, x: TermsCondition | TermsGroup) => onChange({ ...g, items: g.items.map((y, j) => (j === i ? x : y)) }); const drop = (i: number) => onChange({ ...g, items: g.items.filter((_, j) => j !== i) });
  const add = () => onChange({ ...g, items: [...g.items, { fact: facts[0].key, op: "is", values: [] }] });
  return (
    <div className={cx("space-y-2.5 rounded-xl border p-3", depth > 0 && "bg-(--surface-2)")}>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {g.items.length > 1 ? <><span className="muted">It fits when</span><Select aria-label="How the conditions belong together" className="w-auto!" value={g.match} onChange={(e) => onChange({ ...g, match: e.target.value as "all" })}><option value="all">all of these are true</option><option value="any">at least one of these is true</option></Select></> : <span className="muted">{g.items.length ? "It fits when" : depth ? "Empty group" : "Without a condition it fits every bid."}</span>}
        {onRemove && <Button size="sm" variant="ghost" className="ms-auto" aria-label="Remove group" icon={<Trash2 className="size-4" />} onClick={onRemove} />}
      </div>
      {g.items.map((x, i) => {
        if (isGroup(x)) return <WhenEditor key={i} value={x} onChange={(v) => set(i, v)} meta={meta} audience={audience} depth={depth + 1} onRemove={() => drop(i)} />;
        const f = meta.facts.find((y) => y.key === x.fact), kind = f?.kind ?? "choice", o = optionsOf(meta, f);
        return (
          <div key={i} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 sm:grid-cols-[minmax(0,11rem)_minmax(0,9.5rem)_minmax(0,1fr)_auto]">
            <Select aria-label="Condition" value={x.fact} onChange={(e) => { const n = meta.facts.find((y) => y.key === e.target.value)!; set(i, { fact: n.key, op: OPS[n.kind][0], values: [] }); }}>{facts.map((y) => <option key={y.key} value={y.key}>{y.label}</option>)}</Select>
            <Select aria-label="Comparison" className="col-start-1 sm:col-start-auto" value={x.op} onChange={(e) => set(i, { ...x, op: e.target.value as TermsOp })}>{OPS[kind].map((op) => <option key={op} value={op}>{TERMS_OPS[op]}</option>)}</Select>
            <div className="col-start-1 min-w-0 sm:col-start-auto">{["known", "unknown"].includes(x.op) ? null : kind === "number" ? <Input aria-label="Number" inputMode="decimal" value={x.values?.[0] ?? ""} onChange={(e) => set(i, { ...x, values: e.target.value ? [e.target.value] : [] })} /> : <Picker multiple label={f?.label} options={[...o, ...(x.values ?? []).filter((v) => !o.some((y) => y.value === v)).map((v) => ({ value: v, label: v }))]} value={x.values ?? []} onChange={(v) => set(i, { ...x, values: v })} />}</div>
            <Button size="sm" variant="ghost" className="col-start-2 row-start-1 sm:col-start-auto sm:row-start-auto" aria-label="Remove condition" icon={<Trash2 className="size-4" />} onClick={() => drop(i)} />
          </div>
        );
      })}
      <div className="flex flex-wrap gap-2"><Button size="sm" variant="soft" icon={<Plus className="size-4" />} onClick={add}>Add condition</Button>{depth < 2 && <Button size="sm" variant="ghost" icon={<Plus className="size-4" />} onClick={() => onChange({ ...g, items: [...g.items, { match: "any", items: [] }] })}>Add group</Button>}</div>
    </div>
  );
}
