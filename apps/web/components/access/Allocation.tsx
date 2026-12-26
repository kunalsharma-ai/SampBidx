"use client";
import { useMemo, useState } from "react";
import { motion } from "motion/react";
import { Check, Search, ShieldOff, Users } from "lucide-react";
import { ACTION_INFO, actionsAt, tidyActions, type AccessAction } from "@sampbidx/core";
import { Button, Empty, PageHeader, Skeleton, Toggle } from "@/components/ui";
import { FeatureIcon } from "@/lib/icons";
import { cx } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { Role } from "@/lib/people";
import { PersonPanel } from "./Person";
import { Review, type Job } from "./Review";
import { ACTION_ICON, AccessPill, Avatar, Ring, RolePill, levelRole, mix, useCapabilities, useDesk, type Feature, type Grant, type State, type Status } from "./kit";

interface Holder { id: string; name: string; email: string; title: string | null; role: Role; primary: boolean; status: Status; manage: boolean; access: Record<string, State> }

/** From the module to the people: choose a module or one feature, tick people, give or take it. */
export function Allocation({ embedded }: { embedded?: boolean }) {
  const desk = useDesk(); const { data: caps } = useCapabilities(); const { data: people, mutate } = useApi<Holder[]>(desk.at("holders"));
  const [module, setModule] = useState<string | null>(null); const [chosen, setChosen] = useState<string[]>([]); const [picked, setPicked] = useState<string[]>([]); const [actions, setActions] = useState<AccessAction[]>(["view"]); const [q, setQ] = useState(""); const [who, setWho] = useState<"all" | "has" | "not">("all"); const [job, setJob] = useState<Job | null>(null); const [open, setOpen] = useState<string | null>(null);
  const m = caps?.modules.find((x) => caps.features.some((f) => f.module === x.key) && (!module || x.key === module)); const fs = useMemo(() => caps?.features.filter((f) => f.module === m?.key) ?? [], [caps, m?.key]);
  if (!caps || !people || !m) return <Skeleton className="h-[60vh]" />;
  const active = chosen.length ? fs.filter((f) => chosen.includes(f.key)) : fs; const has = (p: Holder, f: Feature) => (p.access[f.key]?.level ?? "none") !== "none";
  const reach = (p: Holder) => active.filter((f) => f.key in p.access); const n = (p: Holder) => active.filter((f) => has(p, f)).length;
  const list = people.filter((p) => (!q || `${p.name} ${p.email} ${p.title ?? ""}`.toLowerCase().includes(q.toLowerCase())) && (who === "all" || (n(p) > 0) === (who === "has")));
  const chips = [...new Set(active.flatMap((f) => f.actions))].sort((a, b) => Object.keys(ACTION_INFO).indexOf(a) - Object.keys(ACTION_INFO).indexOf(b));
  const grant = (f: Feature, a: AccessAction[]): Grant => { const fit = f.actions.filter((x) => a.includes(x) && f.mineActions.includes(x)); return fit.length ? { ...tidyActions(f.key, fit, f.maxLevel), visibility: "visible" } as Grant : { level: "none", visibility: "hidden" }; };
  const go = (give: boolean) => {
    const roles = new Set(people.filter((p) => picked.includes(p.id)).map((p) => levelRole[p.role])); const fit = active.filter((f) => f.state !== "locked" && [...roles].every((r) => f.levels.includes(r)));
    setJob({ ids: picked, op: { kind: "access", access: Object.fromEntries(fit.map((f) => [f.key, give ? grant(f, actions) : { level: "none", visibility: "hidden" } as Grant])) }, title: give ? "Give access" : "Take access away", text: fit.length < active.length ? "Features that cannot be given to the role of everybody chosen are left out." : undefined, confirm: give ? "Give access" : "Take access away", danger: !give });
  };
  return (
    <div>
      {!embedded && <PageHeader title="Module allocation" subtitle="Choose a module, see who has it, and give it to or take it from many people at once." />}
      <div className="scroll-none -mx-1 mb-5 flex gap-2.5 overflow-x-auto px-1 pb-2">{caps.modules.filter((x) => caps.features.some((f) => f.module === x.key)).map((x) => { const own = caps.features.filter((f) => f.module === x.key); const cnt = people.filter((p) => own.some((f) => has(p, f))).length; const on = x.key === m.key; return <button key={x.key} type="button" aria-pressed={on} onClick={() => { setModule(x.key); setChosen([]); setActions(["view"]); }} className={cx("relative flex w-44 shrink-0 flex-col gap-2 overflow-hidden rounded-2xl border p-3 text-start transition", on ? "border-transparent text-(--accent-ink)" : "bg-(--surface-solid) hover:-translate-y-0.5 hover:border-(--accent)")}>{on && <motion.span layoutId="module-on" className="absolute inset-0 bg-[linear-gradient(135deg,var(--accent),var(--accent-2))]" transition={{ type: "spring", stiffness: 380, damping: 32 }} />}<span className="relative flex items-center justify-between"><FeatureIcon name={x.icon} className="size-5" /><span className="inline-flex items-center gap-1 text-xs font-bold"><Users className="size-3" />{cnt}</span></span><span className="relative line-clamp-2 text-sm font-bold leading-tight">{x.name}</span></button>; })}</div>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(300px,1fr)_minmax(0,1.5fr)]">
        <section className="card p-4"><div className="mb-3 flex items-center justify-between"><h2 className="font-bold">{m.name}</h2>{chosen.length > 0 && <Button size="sm" variant="ghost" onClick={() => setChosen([])}>Whole module</Button>}</div>
          <ul className="space-y-1.5">{fs.map((f) => { const cnt = people.filter((p) => has(p, f)).length; const on = chosen.includes(f.key); return <li key={f.key}><button type="button" aria-pressed={on} onClick={() => setChosen(on ? chosen.filter((x) => x !== f.key) : [...chosen, f.key])} className="flex w-full items-center gap-3 rounded-xl border px-3 py-2 text-start text-sm transition hover:border-(--accent)" style={on ? { borderColor: "var(--accent)", background: mix("var(--accent)", 8) } : undefined}><Ring on={cnt} of={people.length} size={34} /><span className="min-w-0 flex-1"><b className="block">{f.name}</b><span className="line-clamp-1 text-xs muted">{f.description}</span></span>{on && <Check className="size-4 text-(--accent)" />}</button></li>; })}</ul>
        </section>
        <section className="card overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 border-b p-3"><label className="flex min-w-40 flex-1 items-center gap-2 rounded-xl border px-3 py-2"><Search className="size-4 muted" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a person" aria-label="Find a person" className="w-full bg-transparent text-sm outline-none" /></label><div className="flex gap-1 rounded-xl border bg-(--surface-2) p-1">{([["all", "All"], ["has", "Have it"], ["not", "Do not have it"]] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={who === k} onClick={() => setWho(k)} className={cx("rounded-lg px-2.5 py-1 text-xs font-bold", who === k ? "bg-(--surface-solid) shadow-sm" : "muted")}>{l}</button>)}</div></div>
          {desk.may("manage") && <div className="border-b p-3" style={{ background: mix("var(--accent)", 5) }}><div className="flex flex-wrap items-center gap-1.5">{chips.map((a) => { const I = ACTION_ICON[a]; const on = actions.includes(a); return <button key={a} type="button" aria-pressed={on} onClick={() => setActions(a === "view" ? (on ? [] : ["view"]) : on ? actions.filter((x) => x !== a) : [...new Set<AccessAction>(["view", ...actions, a])])} className={cx("inline-flex min-h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs font-bold", on ? "border-transparent bg-[linear-gradient(135deg,var(--accent),var(--accent-2))] text-(--accent-ink)" : "bg-(--surface-solid) muted")}><I className="size-3.5" />{ACTION_INFO[a].name}</button>; })}<button type="button" className="px-2 text-xs font-bold text-(--accent)" onClick={() => setActions(chips)}>Full access</button></div>
            <div className="mt-2.5 flex flex-wrap items-center gap-2"><span className="flex-1 text-xs muted"><b className="tabular-nums">{picked.length}</b> <span>people chosen</span></span><Button size="sm" disabled={!picked.length || !actions.length} onClick={() => go(true)}>Give access</Button><Button size="sm" variant="outline" className="text-(--bad)!" icon={<ShieldOff className="size-3.5" />} disabled={!picked.length} onClick={() => go(false)}>Take away</Button></div></div>}
          {!list.length ? <Empty icon={<Users className="size-7" />} title="Nobody here" /> : <ul className="scroll-thin max-h-[70vh] divide-y overflow-y-auto">{list.map((p) => { const f = active.length === 1 ? active[0] : null; const cnt = n(p), of = reach(p).length; return (
            <li key={p.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm"><input type="checkbox" aria-label={`Select ${p.name}`} className="size-4 accent-(--accent)" disabled={!p.manage || !of} checked={picked.includes(p.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, p.id] : picked.filter((x) => x !== p.id))} /><Avatar id={p.id} name={p.name} role={p.role} primary={p.primary} status={p.status} size={34} /><button type="button" onClick={() => setOpen(p.id)} className="min-w-32 flex-1 text-start"><b className="block truncate hover:text-(--accent)" data-no-translate>{p.name}</b><span className="text-xs muted" data-no-translate>{p.title ?? p.email}</span></button><RolePill role={p.role} primary={p.primary} />
              {!of ? <span className="text-xs muted">Not for this role</span> : f ? <AccessPill feature={f.key} s={p.access[f.key]} /> : <span className="flex w-24 items-center gap-2"><span className="h-2 flex-1 overflow-hidden rounded-full bg-(--surface-2)"><motion.span className="block h-full bg-[linear-gradient(90deg,var(--accent),var(--accent-2))]" animate={{ width: `${(cnt / of) * 100}%` }} /></span><span className="text-xs tabular-nums muted">{cnt}/{of}</span></span>}
              {p.manage && of > 0 && <Toggle label={`${m.name}: ${p.name}`} checked={cnt > 0} onChange={(v) => { const mine = active.filter((x) => x.key in p.access && x.state !== "locked"); setJob({ ids: [p.id], op: { kind: "access", access: Object.fromEntries(mine.map((x) => [x.key, v ? grant(x, actionsAt(x.key, x.maxLevel).filter((a) => actions.length ? actions.includes(a) : a === "view")) : { level: "none", visibility: "hidden" } as Grant])) }, title: v ? "Give access" : "Take access away", confirm: v ? "Give access" : "Take access away", danger: !v }); }} />}</li>); })}</ul>}
        </section>
      </div>
      {job && <Review job={job} onClose={() => setJob(null)} onDone={() => { setJob(null); setPicked([]); void mutate(); }} />}
      {open && <PersonPanel id={open} onClose={() => setOpen(null)} onChanged={() => void mutate()} onMail={() => {}} onOpen={setOpen} />}
    </div>
  );
}
