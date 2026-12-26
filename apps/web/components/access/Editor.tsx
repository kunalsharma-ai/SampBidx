"use client";
import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { CalendarClock, ChevronDown, Lock, RotateCcw, Search, TriangleAlert } from "lucide-react";
import { actionInfo, actionsAt, tidyActions, type AccessAction } from "@sampbidx/core";
import { Badge, Button, Skeleton, Toggle } from "@/components/ui";
import { FeatureIcon } from "@/lib/icons";
import { cx, fmtDateTime, timeAgo } from "@/lib/format";
import { ACTION_ICON, AccessPill, Ring, mix, useCapabilities, type Capabilities, type Feature, type Grant, type Grants, type Level, type RoleLevel, type State } from "./kit";

const OFF: State = { level: "none", actions: [] };
export const grantState = (key: string, g?: Grant): State => (!g || g.level === "none" || g.visibility === "hidden" ? { ...OFF, ...(g?.until ? { until: g.until } : {}) } : { level: g.level, actions: g.actions ?? actionsAt(key, g.level), ...(g.visibility === "locked" ? { locked: true, actions: [] } : {}), ...(g.until ? { until: g.until } : {}) });
const text = (key: string, g?: Grant) => { const s = grantState(key, g); return `${!!s.locked}|${s.actions.join()}|${s.until ?? ""}`; };
export const sameEntry = (key: string, a?: Grant, b?: Grant) => !!a === !!b && text(key, a) === text(key, b);
export const changedKeys = (a: Grants, b: Grants) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !sameEntry(k, a[k], b[k]));

type Preset = "none" | "view" | "edit" | "full" | "base";
const PRESETS: [Preset, string][] = [["none", "No access"], ["view", "View only"], ["edit", "Work"], ["full", "Full access"]];

export interface EditorProps {
  value: Grants; onChange?: (v: Grants) => void; role: RoleLevel;
  /** What applies where `value` says nothing: the role's access. Without it, a missing entry means no access. */
  base?: Grants; baseWord?: string;
  /** What the administrator above has: more than that has no effect */
  above?: Record<string, State> | null; aboveName?: string;
  last?: Record<string, { by: string; at: string; reason: string | null }>;
  /** Lets access end by itself, or show a feature as locked */
  temporary?: boolean; lockable?: boolean;
  /** Several people at once: features not touched stay as they are */
  bulk?: boolean;
  caps?: Capabilities; start?: string;
}

/** Modules, their features and the single actions of each. One editor for people, roles, templates and the limits of the Console. */
export function AccessEditor(props: EditorProps) {
  const own = useCapabilities(); const caps = props.caps ?? own.data;
  const [q, setQ] = useState(""); const [open, setOpen] = useState<string | null>(props.start ?? null); const [only, setOnly] = useState<"all" | "on" | "off" | "own">("all");
  const { value, base, role } = props;
  const now = (f: Feature) => grantState(f.key, value[f.key] ?? base?.[f.key]);
  const features = useMemo(() => (caps?.features ?? []).filter((f) => f.levels.includes(role)), [caps, role]);
  if (!caps) return <div className="space-y-2">{[1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-16" />)}</div>;
  const needle = q.trim().toLowerCase();
  const fits = (f: Feature) => (!needle || `${f.name} ${f.description}`.toLowerCase().includes(needle)) && (only === "all" || (only === "own" ? f.key in value : (now(f).actions.length > 0) === (only === "on")));
  const groups = caps.modules.map((m) => ({ m, all: features.filter((f) => f.module === m.key), shown: features.filter((f) => f.module === m.key && fits(f)) })).filter((g) => g.shown.length);
  const preset = (fs: Feature[], p: Preset) => {
    const next = { ...value };
    for (const f of fs) {
      if (f.state === "locked") continue;
      if (p === "base") { delete next[f.key]; continue; }
      const allowed = pool(f, value[f.key]); const g = p === "none" ? [] : actionsAt(f.key, p).filter((a) => allowed.includes(a));
      next[f.key] = toGrant(f, p !== "none" && !g.length && allowed.includes("view") ? ["view"] : g);
    }
    props.onChange?.(next);
  };
  const filters: [typeof only, string][] = [["all", "All"], ["on", "Given"], ["off", "Not given"], ...(base || props.bulk ? [["own", props.bulk ? "Chosen here" : "Set individually"] as [typeof only, string]] : [])];
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label className="flex min-w-52 flex-1 items-center gap-2 rounded-xl border bg-(--surface-solid) px-3 py-2"><Search className="size-4 muted" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a module or feature" aria-label="Find a module or feature" className="w-full bg-transparent text-sm outline-none" /></label>
        <div className="flex gap-1 rounded-xl border bg-(--surface-2) p-1">{filters.map(([k, l]) => <button key={k} type="button" aria-pressed={only === k} onClick={() => setOnly(k)} className={cx("rounded-lg px-2.5 py-1 text-xs font-bold transition", only === k ? "bg-(--surface-solid) shadow-sm" : "muted")}>{l}</button>)}</div>
      </div>
      <div className="space-y-2.5">
        {groups.map(({ m, all, shown }) => {
          const on = all.filter((f) => now(f).actions.length).length; const wide = open === m.key || !!needle; const touched = all.filter((f) => f.key in value).length;
          return (
            <section key={m.key} className="overflow-hidden rounded-2xl border bg-(--surface-solid) transition-shadow" style={wide ? { boxShadow: `0 14px 34px -24px var(--accent)`, borderColor: mix("var(--accent)", 45) } : undefined}>
              <div className="flex flex-wrap items-center gap-3 px-3.5 py-3">
                <button type="button" aria-expanded={wide} onClick={() => setOpen(wide ? null : m.key)} className="flex min-w-0 flex-1 basis-full items-center gap-3 text-start sm:basis-0">
                  <Ring on={on} of={all.length} size={42} />
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl text-(--accent)" style={{ background: mix("var(--accent)", 12) }}><FeatureIcon name={m.icon} className="size-[18px]" /></span>
                  <span className="min-w-0"><span className="block truncate font-bold">{m.name}</span><span className="block text-xs muted"><span className="tabular-nums">{on} / {all.length}</span> <span>given</span>{touched > 0 && base && <> · <span className="font-semibold text-(--accent)"><span className="tabular-nums">{touched}</span> <span>individual</span></span></>}</span></span>
                  <ChevronDown className={cx("ms-auto size-4 shrink-0 muted transition-transform sm:ms-1", wide && "rotate-180")} />
                </button>
                {props.onChange && <div className="flex flex-wrap gap-1" role="group" aria-label={m.name}>{PRESETS.map(([k, l]) => <button key={k} type="button" onClick={() => preset(all, k)} className="rounded-lg border px-2 py-1 text-[0.7rem] font-bold muted transition hover:border-(--accent) hover:text-(--accent)">{l}</button>)}{(base || props.bulk) && touched > 0 && <button type="button" title={props.bulk ? "Leave as it is" : props.baseWord ?? "Follow the role"} aria-label={props.bulk ? "Leave as it is" : props.baseWord ?? "Follow the role"} onClick={() => preset(all, "base")} className="rounded-lg border px-1.5 py-1 muted hover:border-(--accent) hover:text-(--accent)"><RotateCcw className="size-3.5" /></button>}</div>}
              </div>
              <AnimatePresence initial={false}>{wide && (
                <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.22 }} className="overflow-hidden">
                  <div className="divide-y border-t">{shown.map((f) => <FeatureRow key={f.key} f={f} p={props} now={now(f)} missing={f.dependsOn.filter((d) => { const x = features.find((y) => y.key === d); return x && !now(x).actions.length; }).map((d) => features.find((y) => y.key === d)!.name)} />)}</div>
                </motion.div>)}
              </AnimatePresence>
            </section>
          );
        })}
        {!groups.length && <p className="rounded-2xl border p-6 text-center text-sm muted">Nothing matches.</p>}
      </div>
    </div>
  );
}

/** Actions that can be chosen: what the giver has, and what is there already. */
const pool = (f: Feature, own?: Grant): AccessAction[] => { const had = grantState(f.key, own).actions; return f.actions.filter((a) => f.mineActions.includes(a) || had.includes(a)); };
const toGrant = (f: Feature, actions: AccessAction[], more: Partial<Grant> = {}): Grant => (!actions.length ? { level: "none", visibility: "hidden", ...more } : { ...tidyActions(f.key, actions, f.maxLevel), visibility: "visible", ...more }) as Grant;

function FeatureRow({ f, p, now, missing }: { f: Feature; p: EditorProps; now: State; missing: string[] }) {
  const own = p.value[f.key]; const edit = !!p.onChange && f.state !== "locked"; const can = pool(f, own); const [timing, setTiming] = useState(false);
  const set = (g: Grant | null) => { const next = { ...p.value }; if (g) next[f.key] = g; else delete next[f.key]; p.onChange?.(next); };
  const keep = now.until ? { until: now.until } : {};
  const toggle = (a: AccessAction) => {
    if (a === "view") return set(toGrant(f, now.actions.length ? [] : ["view"], keep));
    set(toGrant(f, now.actions.includes(a) ? now.actions.filter((x) => x !== a) : [...new Set<AccessAction>(["view", ...now.actions, a])], keep));
  };
  const up = p.above?.[f.key]; const beyond = up ? now.actions.filter((a) => !up.actions.includes(a)) : []; const last = p.last?.[f.key];
  const usual = p.base?.[f.key]; const start = grantState(f.key, usual).actions.filter((a) => can.includes(a)); const idle = p.bulk && !own;
  return (
    <div className={cx("px-3.5 py-3 transition-colors", now.actions.length > 0 && !idle && "bg-[linear-gradient(90deg,color-mix(in_oklab,var(--accent)_5%,transparent),transparent)]")}>
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <Toggle label={f.name} disabled={!edit || !can.length} checked={now.actions.length > 0} onChange={(v) => set(toGrant(f, v ? (start.length ? start : can.includes("view") ? ["view"] : can) : []))} />
        <div className="min-w-44 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><FeatureIcon name={f.icon} className="size-4 text-(--accent)" /><span className="text-sm font-bold">{f.name}</span>{idle ? <span className="text-xs muted">Stays as it is</span> : <AccessPill feature={f.key} s={now} />}{own && p.base && <Badge tone="accent">Individual</Badge>}{f.state === "locked" && <Badge tone="bad">Locked by the platform</Badge>}{!f.implemented && <Badge tone="warn">Not live yet</Badge>}</div>
          <div className="mt-0.5 text-[0.74rem] muted">{f.description}</div>
          {now.actions.length > 0 && missing.length > 0 && <div className="mt-1 flex items-center gap-1 text-xs font-semibold text-(--warn)"><TriangleAlert className="size-3.5" /><span>Works only together with</span> <span>{missing.join(", ")}</span></div>}
          {beyond.length > 0 && <div className="mt-1 flex items-center gap-1 text-xs font-semibold text-(--warn)"><TriangleAlert className="size-3.5" /><span>Has no effect yet, because the administrator above does not have it</span>{p.aboveName && <span data-no-translate>({p.aboveName})</span>}</div>}
          {last && <div className="mt-1 text-[0.72rem] muted" title={fmtDateTime(last.at)}><span>Last changed by</span> <b data-no-translate>{last.by}</b> · {timeAgo(last.at)}{last.reason && <> · <span data-no-translate>{last.reason}</span></>}</div>}
        </div>
        {edit && <div className="flex items-center gap-1">
          {p.temporary && now.actions.length > 0 && <Icon label="Temporary access" on={!!now.until || timing} onClick={() => { if (now.until) { set(toGrant(f, now.actions)); setTiming(false); } else setTiming(!timing); }}><CalendarClock className="size-4" /></Icon>}
          {p.lockable && can.length > 0 && <Icon label={now.locked ? "Unlock" : "Show, but keep locked"} on={!!now.locked} onClick={() => set(now.locked ? toGrant(f, start.length ? start : ["view"]) : { level: own && own.level !== "none" ? own.level : "view", visibility: "locked" })}><Lock className="size-4" /></Icon>}
          {own && (p.base || p.bulk) && <Icon label={p.bulk ? "Leave as it is" : p.baseWord ?? "Follow the role"} onClick={() => set(null)}><RotateCcw className="size-4" /></Icon>}
        </div>}
      </div>
      {!now.locked && f.actions.length > 1 && <div className="mt-2.5 flex flex-wrap gap-1.5 sm:ps-14">{f.actions.map((a) => { const I = ACTION_ICON[a]; const on = now.actions.includes(a); const off = !edit || (!can.includes(a) && !on); return (
        <motion.button key={a} type="button" whileTap={off ? undefined : { scale: 0.92 }} aria-pressed={on} disabled={off} title={!can.includes(a) ? "You do not have this yourself" : actionInfo(f.key, a).text} onClick={() => toggle(a)} className={cx("inline-flex min-h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs font-bold transition-colors disabled:cursor-default", on ? "border-transparent text-(--accent-ink) bg-[linear-gradient(135deg,var(--accent),var(--accent-2))]" : "muted hover:border-(--accent)", off && !on && "opacity-45")}><I className="size-3.5" />{actionInfo(f.key, a).name}</motion.button>); })}</div>}
      {(now.until || timing) && edit && <Until value={now.until} onChange={(until) => { set(toGrant(f, now.actions, until ? { until } : {})); setTiming(false); }} />}
    </div>
  );
}
const Icon = ({ label, on, onClick, children }: { label: string; on?: boolean; onClick: () => void; children: React.ReactNode }) => <button type="button" aria-label={label} title={label} aria-pressed={on} onClick={onClick} className={cx("grid size-8 place-items-center rounded-lg border transition hover:border-(--accent) hover:text-(--accent)", on ? "border-(--accent) text-(--accent)" : "muted")}>{children}</button>;

const day = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); d.setHours(23, 59, 0, 0); return d.toISOString(); };
const local = (iso?: string) => { if (!iso) return ""; const d = new Date(iso); return new Date(+d - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };
/** When temporary access ends. Afterwards the earlier access applies again by itself. */
export function Until({ value, onChange }: { value?: string; onChange: (iso: string | undefined) => void }) {
  return (
    <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-xl p-2.5 text-xs sm:ms-14" style={{ background: mix("var(--warn)", 10) }}>
      <CalendarClock className="size-4 text-(--warn)" /><b>Ends on</b>
      <input type="datetime-local" aria-label="Ends on" min={local(new Date().toISOString())} value={local(value)} onChange={(e) => onChange(e.target.value ? new Date(e.target.value).toISOString() : undefined)} className="rounded-lg border bg-(--surface-solid) px-2 py-1" />
      {([[1, "1 day"], [7, "1 week"], [30, "30 days"]] as [number, string][]).map(([n, l]) => <Button key={n} size="sm" variant="ghost" onClick={() => onChange(day(n))}>{l}</Button>)}
      <span className="muted">Then the earlier access applies again by itself.</span>
    </div>
  );
}
export type { Level };
