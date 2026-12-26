"use client";
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { useSWRConfig } from "swr";
import { Ban, Check, Eye, FormInput, LayoutGrid, Link2, ListTree, Lock, MenuSquare, PanelTop, PanelsTopLeft, ShieldAlert, SquareStack, TextCursorInput, Undo2, type LucideIcon } from "lucide-react";
import type { ControlScope, ControlState, Effect, NodeKind } from "@sampbidx/core";
import { PARTS } from "@sampbidx/core";
import { Badge, Button, Field, Modal, Select, Textarea, errorText, useToast } from "@/components/ui";
import { ApiError, post } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { cx } from "@/lib/format";

export type Shown = ControlState | "not_included";
export interface NodeItem { key: string; kind: NodeKind; name: string; path: { key: string; name: string }[]; data: Record<string, unknown>; feature: string | null; fresh: boolean; children: number; state: Shown; effect: Effect | null; strict: boolean; startsAt: string | null; until: string | null; others: number; fixed: string | null }
export interface Rule { id: string; node: string; name: string; kind: string; scope: ControlScope; tenantId: string | null; tenantName: string | null; target: string | null; targetName: string | null; effect: Effect; strict: boolean; startsAt: string | null; until: string | null; source: "rule" | "library" | "company"; reason: string | null; by: string | null; at: string | null; active: boolean }
export interface Change { node: string; scope: ControlScope; tenantId?: string | null; target?: string | null; effect: Effect | null; strict?: boolean; startsAt?: string | null; until?: string | null }
export interface Entry { id: string; at: string; byName: string | null; node: string; nodeName: string; kind: string; scope: ControlScope; tenantName: string | null; targetName: string | null; before: { effect?: Effect } | null; after: { effect?: Effect } | null; reason: string | null }
export interface Plan { critical: boolean; warnings: string[]; dependants: { key: string; name: string; needs: string }[]; pages: { path: string; name: string }[]; kept: string | null; companies: { count: number; names: string[] }; people: number; changes: { name: string; kind: string; scope: ControlScope; company: string | null; target: string | null; effect: Effect | null; until: string | null }[] }

export const KIND: Record<NodeKind | "item", { name: string; Icon: LucideIcon }> = {
  module: { name: "Module", Icon: SquareStack }, feature: { name: "Feature", Icon: LayoutGrid }, section: { name: "Menu section", Icon: MenuSquare }, entry: { name: "Menu entry", Icon: ListTree }, page: { name: "Page", Icon: PanelTop },
  form: { name: "Form", Icon: FormInput }, field: { name: "Field", Icon: TextCursorInput }, widget: { name: "Dashboard part", Icon: PanelsTopLeft }, list: { name: "Master Data list", Icon: ListTree }, operation: { name: "API address", Icon: Link2 }, item: { name: "Entry", Icon: ListTree },
};
export const STATE: Record<ControlState, { name: string; Icon: LucideIcon; tone: "ok" | "info" | "warn" | "bad"; text: string }> = {
  on: { name: "On", Icon: Check, tone: "ok", text: "Can be used" }, readonly: { name: "Read only", Icon: Eye, tone: "info", text: "Can be seen, not changed" },
  locked: { name: "Locked", Icon: Lock, tone: "warn", text: "Shown with a lock, cannot be opened" }, off: { name: "Off", Icon: Ban, tone: "bad", text: "Not there at all" },
};
export const SCOPE: Record<ControlScope, string> = { GLOBAL: "Everyone", PLAN: "Plan", TENANT: "Company", WORKSPACE: "Workspace", ROLE: "Role", USER: "Person" };
export const ROLES = [["super", "Super Admin"], ["admin", "Admin"], ["member", "Member"]] as const;

export function StateBadge({ state }: { state: Shown }) {
  if (state === "not_included") return <Badge>Not in the plan</Badge>;
  const s = STATE[state]; return <Badge tone={s.tone}><s.Icon className="size-3" />{s.name}</Badge>;
}

/* ---------- For whom ---------- */
export interface Scope { scope: ControlScope; tenantId: string | null; target: string | null; name: string }
export const EVERYONE: Scope = { scope: "GLOBAL", tenantId: null, target: null, name: "Everyone" };
export const at = (s: Scope) => ({ scope: s.scope, tenantId: s.tenantId, target: s.target });
export const scopeQuery = (s: Scope) => ({ scope: s.scope, ...(s.tenantId ? { tenantId: s.tenantId } : {}), ...(s.target ? { target: s.target } : {}) });
type Scopes = { companies: { id: string; name: string; plan: { id: string; name: string } | null }[]; plans: { id: string; name: string; companies: number }[] };
type Inside = { workspaces: { id: string; name: string }[]; people: { id: string; name: string; email: string; role: string }[] };

/** Everyone, a plan, a role, or a company with its workspaces, roles and people. */
export function ScopeBar({ value, onChange }: { value: Scope; onChange: (s: Scope) => void }) {
  const { data } = useApi<Scopes>("/console/control/scopes"); const [mode, setMode] = useState<"GLOBAL" | "PLAN" | "ROLE" | "TENANT">(value.tenantId ? "TENANT" : (value.scope as "GLOBAL")); const { data: inside } = useApi<Inside>(value.tenantId ? `/console/control/scopes/${value.tenantId}` : null);
  const company = data?.companies.find((c) => c.id === value.tenantId); const role = (k: string) => ROLES.find(([r]) => r === k)?.[1] ?? k;
  const go = (m: typeof mode) => { setMode(m); if (m === "GLOBAL") onChange(EVERYONE); else if (m === "PLAN" && data?.plans[0]) onChange({ scope: "PLAN", tenantId: null, target: data.plans[0].id, name: data.plans[0].name }); else if (m === "ROLE") onChange({ scope: "ROLE", tenantId: null, target: "admin", name: "Admin" }); else if (m === "TENANT" && data?.companies[0]) onChange({ scope: "TENANT", tenantId: data.companies[0].id, target: null, name: data.companies[0].name }); };
  const inner = (v: string) => {
    if (!company) return; const base = { tenantId: company.id }; const [k, id] = v.split(":");
    if (k === "w") onChange({ ...base, scope: "WORKSPACE", target: id, name: `${company.name}, ${inside?.workspaces.find((w) => w.id === id)?.name}` }); else if (k === "r") onChange({ ...base, scope: "ROLE", target: id, name: `${company.name}, ${role(id)}` });
    else if (k === "u") onChange({ ...base, scope: "USER", target: id, name: `${inside?.people.find((p) => p.id === id)?.name}, ${company.name}` }); else onChange({ ...base, scope: "TENANT", target: null, name: company.name });
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-sm font-semibold">Settings for</span>
      <div role="group" aria-label="Settings for" className="inline-flex flex-wrap gap-1 rounded-(--radius-sm) border bg-(--surface-2) p-1">{([["GLOBAL", "Everyone"], ["PLAN", "A plan"], ["ROLE", "A role"], ["TENANT", "A company"]] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={mode === k} onClick={() => go(k)} className={cx("rounded-[calc(var(--radius-sm)-4px)] px-3 py-1.5 text-sm font-semibold transition", mode === k ? "bg-[linear-gradient(135deg,var(--accent),var(--accent-2))] text-(--accent-ink) shadow" : "muted hover:text-(--text)")}>{l}</button>)}</div>
      {mode === "PLAN" && <Select aria-label="Plan" className="w-52" value={value.target ?? ""} onChange={(e) => { const p = data?.plans.find((x) => x.id === e.target.value); if (p) onChange({ scope: "PLAN", tenantId: null, target: p.id, name: p.name }); }}>{data?.plans.map((p) => <option key={p.id} value={p.id} data-no-translate>{p.name}</option>)}</Select>}
      {mode === "ROLE" && <Select aria-label="Role" className="w-44" value={value.target ?? ""} onChange={(e) => onChange({ scope: "ROLE", tenantId: null, target: e.target.value, name: role(e.target.value) })}>{ROLES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>}
      {mode === "TENANT" && <><Select aria-label="Company" className="w-60" value={value.tenantId ?? ""} onChange={(e) => { const c = data?.companies.find((x) => x.id === e.target.value); if (c) onChange({ scope: "TENANT", tenantId: c.id, target: null, name: c.name }); }}>{data?.companies.map((c) => <option key={c.id} value={c.id} data-no-translate>{c.name}</option>)}</Select>
        <Select aria-label="Part of the company" className="w-64" value={value.scope === "WORKSPACE" ? `w:${value.target}` : value.scope === "ROLE" ? `r:${value.target}` : value.scope === "USER" ? `u:${value.target}` : ""} onChange={(e) => inner(e.target.value)}>
          <option value="">The whole company</option>
          {!!inside?.workspaces.length && <optgroup label="Workspaces">{inside.workspaces.map((w) => <option key={w.id} value={`w:${w.id}`} data-no-translate>{w.name}</option>)}</optgroup>}
          <optgroup label="Roles">{ROLES.map(([k, l]) => <option key={k} value={`r:${k}`}>{l}</option>)}</optgroup>
          {!!inside?.people.length && <optgroup label="People">{inside.people.map((p) => <option key={p.id} value={`u:${p.id}`} data-no-translate>{p.name}</option>)}</optgroup>}
        </Select></>}
    </div>
  );
}

/* ---------- Changing ---------- */
type Run = (changes: Change[], done?: string) => Promise<boolean>;
const Ctx = createContext<{ change: Run; undo: (id: string) => Promise<boolean>; busy: boolean }>({ change: async () => false, undo: async () => false, busy: false });
export const useChange = () => useContext(Ctx);
export const useControlRefresh = () => { const { mutate } = useSWRConfig(); return useCallback(() => mutate((k) => typeof k === "string" && k.startsWith("/console/")), [mutate]); };

/** Every change is looked at first. When something else depends on it, or many people are affected, it asks before it saves. */
export function ChangeProvider({ children }: { children: ReactNode }) {
  const toast = useToast(); const refresh = useControlRefresh(); const [busy, setBusy] = useState(false); const [reason, setReason] = useState(""); const [ask, setAsk] = useState<{ plan: Plan; go: (reason: string) => Promise<unknown>; text: string; answer: (ok: boolean) => void } | null>(null);
  const finish = async (go: () => Promise<unknown>, text: string) => { setBusy(true); try { await go(); await refresh(); toast({ tone: "ok", text }); return true; } catch (e) { toast({ tone: "bad", text: errorText(e) }); return false; } finally { setBusy(false); } };
  const change: Run = async (changes, text = "Saved. It applies at once.") => {
    setBusy(true); let plan: Plan; try { plan = await post<Plan>("/console/control/plan", { changes }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); setBusy(false); return false; }
    setBusy(false); const go = (why: string) => post("/console/control/apply", { changes, confirm: true, reason: why });
    if (!plan.critical && !plan.warnings.length) return finish(() => go(""), text);
    setReason(""); return new Promise<boolean>((answer) => setAsk({ plan, go, text, answer }));
  };
  const undo = async (id: string) => {
    const go = (confirm: boolean) => post(`/console/control/history/${id}/undo`, { confirm }); setBusy(true);
    try { await go(false); await refresh(); toast({ tone: "ok", text: "Taken back" }); return true; } catch (e) { const plan = e instanceof ApiError && e.body.needsConfirmation ? e.body.plan as Plan : null; if (!plan) { toast({ tone: "bad", text: errorText(e) }); return false; } return new Promise<boolean>((answer) => setAsk({ plan, go: () => go(true), text: "Taken back", answer })); } finally { setBusy(false); }
  };
  const p = ask?.plan; const shut = (ok: boolean) => { ask?.answer(ok); setAsk(null); };
  return (
    <Ctx.Provider value={{ change, undo, busy }}>{children}
      <Modal open={!!ask} wide icon={ShieldAlert} tone="#d97706" onClose={() => shut(false)} title="Please check this change" text="Look at what it means before you save." footer={<><Button variant="ghost" onClick={() => shut(false)}>Cancel</Button><Button loading={busy} onClick={async () => { if (ask && (await finish(() => ask.go(reason), ask.text))) shut(true); }}>Confirm change</Button></>}>
        {p && <div className="space-y-5 text-sm">
          <ul className="space-y-2">{p.changes.slice(0, 12).map((c, i) => <li key={i} className="flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2"><b data-no-translate>{c.name}</b><EffectText effect={c.effect} /><span className="muted" data-no-translate>{[c.company, c.target].filter(Boolean).join(", ")}</span>{!c.company && !c.target && <span className="muted">Everyone</span>}</li>)}</ul>{p.changes.length > 12 && <p className="muted">{`and ${p.changes.length - 12} more`}</p>}
          <div className="grid gap-3 sm:grid-cols-3">{[["Companies", p.companies.count], ["People", p.people], ["Pages that close", p.pages.length]].map(([l, n]) => <div key={l} className="rounded-xl bg-(--surface-2) px-4 py-3"><div className="text-2xl font-extrabold tabular-nums">{n}</div><div className="text-xs font-semibold muted">{l}</div></div>)}</div>
          {!!p.dependants.length && <div><b>These stop as well, because they need it</b><div className="mt-2 flex flex-wrap gap-1.5">{p.dependants.map((d) => <span key={d.key} title={`Needs ${d.needs}`}><Badge tone="warn">{d.name}</Badge></span>)}</div></div>}
          {!!p.warnings.length && <ul className="space-y-1.5 rounded-xl border border-[color-mix(in_oklab,var(--warn)_45%,transparent)] bg-[color-mix(in_oklab,var(--warn)_10%,transparent)] p-3">{p.warnings.map((w) => <li key={w} className="flex gap-2"><ShieldAlert className="mt-0.5 size-4 shrink-0 text-(--warn)" />{w}</li>)}</ul>}
          {!!p.companies.count && p.companies.count <= 30 && <p className="text-xs muted" data-no-translate>{p.companies.names.join(", ")}</p>}
          {p.kept && <p className="flex items-center gap-2 font-semibold text-(--ok)"><Check className="size-4 shrink-0" />{p.kept}</p>}
          <Field label="Reason (optional)" hint="Kept in the history."><Textarea className="min-h-16" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        </div>}
      </Modal>
    </Ctx.Provider>
  );
}

const PART: Partial<Record<keyof Effect, string>> = { label: "Name", hint: "Help text", order: "Place", required: "Required", default: "Usual value", min: "Lowest value", max: "Highest value", minLength: "Shortest", maxLength: "Longest", pattern: "Pattern", patternText: "Message", level: "At most", actions: "Actions" };
/** A setting in a few words. */
export function EffectText({ effect }: { effect: Effect | null | undefined }) {
  if (!effect) return <Badge>Back to normal</Badge>; const { state, ...rest } = effect;
  return <span className="inline-flex flex-wrap items-center gap-1.5">{state && <StateBadge state={state} />}{Object.entries(rest).map(([k, v]) => <span key={k} className="rounded-full border px-2 py-0.5 text-[0.72rem]"><span className="muted">{PART[k as keyof Effect] ?? k}</span> <b data-no-translate>{v === true ? "✓" : v === false ? "✕" : Array.isArray(v) ? v.join(", ") : String(v)}</b></span>)}</span>;
}

/** What a choice of state means for the rule of the chosen scope. */
export function withState(n: { effect: Effect | null; kind: string }, s: Scope, state: ControlState): Effect | null { const { state: _s, ...rest } = n.effect ?? {}; if (state === "on" && s.scope === "GLOBAL") return Object.keys(rest).length ? rest : null; return { ...rest, state }; }
/** Three or four signs beside every part. The one that applies now is filled; with a rule of its own the arrow takes it away. */
export function StateSwitch({ n, scope, small }: { n: NodeItem; scope: Scope; small?: boolean }) {
  const { change, busy } = useChange(); const states = PARTS[n.kind].states; const own = n.effect?.state;
  const keep = { strict: n.strict, startsAt: n.startsAt, until: n.until };
  return (
    <span className="inline-flex items-center gap-1.5">
      {n.effect && scope.scope !== "GLOBAL" && <button type="button" title="Follow the wider setting again" aria-label={`Follow the wider setting again: ${n.name}`} disabled={busy} onClick={() => void change([{ node: n.key, ...at(scope), effect: null }])} className="rounded-lg p-1.5 muted hover:bg-(--surface-2) hover:text-(--text)"><Undo2 className="size-4" /></button>}
      <span role="radiogroup" aria-label={n.name} className="inline-flex overflow-hidden rounded-xl border bg-(--surface-2)">{states.map((k) => { const s = STATE[k], on = n.state === k, shut = k !== "on" && !!n.fixed; return (
        <button key={k} type="button" role="radio" aria-checked={on} disabled={busy || shut} title={shut ? n.fixed! : `${s.name}: ${s.text}`} aria-label={s.name} onClick={() => { if (!on || (scope.scope !== "GLOBAL" && own !== k)) void change([{ node: n.key, ...at(scope), ...keep, effect: withState(n, scope, k) }]); }}
          className={cx("inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold transition disabled:cursor-not-allowed", on ? cx("ctl-on", `ctl-${s.tone}`, !own && scope.scope !== "GLOBAL" && "ctl-from") : "muted hover:text-(--text) disabled:opacity-30")}><s.Icon className="size-3.5" />{!small && on && <span>{s.name}</span>}</button>); })}</span>
    </span>
  );
}
