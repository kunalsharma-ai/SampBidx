"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Play, Save } from "lucide-react";
import { EFFECTS, EFFECT_PLACES, PARTICLE_EFFECTS, cleanEffects, type EffectKey, type EffectPlace, type EffectSettings } from "@sampbidx/core";
import { Button, PageHeader, Skeleton, Toggle, ToggleRow, errorText, useToast } from "@/components/ui";
import { put } from "@/lib/api";
import { useApi, useMe } from "@/lib/hooks";
import { dress, startLookPreview } from "@/lib/look";
import { cx } from "@/lib/format";
import { EffectsLayer } from "./Effects";
import { Range, STUDIO } from "./shared";
import type { SettingsResp } from "./Themes";

/** Every moving thing of the interface, with a stage to try it on. */
export function EffectsStudio() {
  const { data, mutate } = useApi<SettingsResp>("/design/settings"); const { data: me, mutate: refreshMe } = useMe(); const toast = useToast(); const [e, setE] = useState<EffectSettings | null>(null); const [cur, setCur] = useState<EffectKey>("snow"); const [run, setRun] = useState(0); const [busy, setBusy] = useState(false); const [seasonal, setSeasonal] = useState(true);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (data) { setE(cleanEffects(data.data.effects)); setSeasonal(data.data.seasonal.effects); } }, [data]);
  const colors = useMemo(() => { const d = dress(me?.look, null, "light", "home"); return d.event?.look.colors ?? (d.themed ? ["--theme-1", "--theme-2", "--theme-3"].map((k) => String((d.style as Record<string, string>)[k])) : ["#8b7bff", "#ff7ab6", "#ffd166"]); }, [me]);
  if (!data || !e) return <Skeleton className="h-[70vh]" />; const v = e[cur], info = EFFECTS[cur], can = data.super; const particle = PARTICLE_EFFECTS.includes(cur); const set = (p: Partial<typeof v>) => setE({ ...e, [cur]: { ...v, ...p } }); const changed = JSON.stringify(e) !== JSON.stringify(cleanEffects(data.data.effects)) || seasonal !== data.data.seasonal.effects;
  const save = async () => { setBusy(true); try { await put("/design/settings", { effects: e, seasonal: { effects: seasonal } }); await Promise.all([mutate(), refreshMe()]); toast({ tone: "ok", text: "Saved for the organisation" }); } catch (x) { toast({ tone: "bad", text: errorText(x) }); } setBusy(false); };
  return (
    <div>
      <PageHeader title="Animation & Visual Effects Studio" subtitle="Light, colour and movement for the sign-in page, the dashboards and celebrations. Pages people work on stay calm." actions={can && <Button loading={busy} disabled={!changed} icon={<Save className="size-4" />} onClick={save}>Save</Button>} />
      <div className="grid items-start gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
        <section className="card p-3"><ul>{(Object.keys(EFFECTS) as EffectKey[]).map((k) => <li key={k} className={cx("flex items-center gap-3 rounded-xl pe-3", cur === k && "bg-(--surface-2)")}><button type="button" aria-pressed={cur === k} onClick={() => { setCur(k); setRun((n) => n + 1); }} className="min-h-12 flex-1 px-3 py-2 text-start text-sm font-semibold leading-snug">{EFFECTS[k].name}</button><Toggle label={EFFECTS[k].name} checked={e[k].on} disabled={!can} onChange={(on) => setE({ ...e, [k]: { ...e[k], on } })} /></li>)}</ul><div className="mt-3 border-t p-3"><ToggleRow label="Effects of festivals" checked={seasonal} disabled={!can} onChange={setSeasonal} /><p className="mt-1.5 text-xs muted">When off, a festival keeps its colours and pictures without falling or floating effects.</p></div></section>
        <div className="space-y-5">
          <section className="relative isolate h-80 overflow-hidden rounded-(--radius) text-white" style={{ background: "linear-gradient(125deg, #14122b, #40245e 60%, #7a2d54)" }} data-stage={cur}>
            {particle ? <EffectsLayer key={`${cur}${run}`} fixed={false} effects={[{ key: cur, intensity: v.intensity, duration: v.duration, every: 0, colors }]} /> : <Stage key={`${cur}${run}`} k={cur} />}
            <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-4 p-5"><div><h2 className="text-xl font-extrabold">{info.name}</h2><p className="text-sm text-white/80">{info.hint}</p></div><button type="button" onClick={() => setRun(run + 1)} className="flex items-center gap-2 rounded-full bg-white/20 px-4 py-2 text-sm font-bold hover:bg-white/30"><Play className="size-4" />Play again</button></div>
          </section>
          {particle ? <section className="card grid gap-6 p-5 sm:grid-cols-2"><Range label="Strength" value={v.intensity} min={1} max={5} disabled={!can} onChange={(intensity) => { set({ intensity }); setRun(run + 1); }} /><Range label={v.duration ? "Duration" : "Duration: as long as the page is open"} value={v.duration} min={0} max={60} unit=" s" disabled={!can} onChange={(duration) => set({ duration })} /><Range label={v.every ? "Repeat every" : "Repeat: once per visit"} value={v.every} min={0} max={60} unit=" min" disabled={!can || !v.duration} onChange={(every) => set({ every })} />
            <fieldset disabled={!can}><legend className="mb-2 text-sm font-medium">Where it is shown</legend><div className="flex flex-wrap gap-2">{(Object.keys(EFFECT_PLACES) as EffectPlace[]).map((p) => <button key={p} type="button" className="st-chip" aria-pressed={v.places.includes(p)} onClick={() => set({ places: v.places.includes(p) ? v.places.filter((x) => x !== p) : [...v.places, p] })}>{EFFECT_PLACES[p]}</button>)}</div></fieldset>
            {can && <div className="sm:col-span-2"><Button size="sm" variant="soft" onClick={() => startLookPreview({ name: info.name, effects: { ...e, [cur]: { ...v, on: true, places: ["login", "home", "dashboards", "studio"] } } })}>Try it on the dashboards</Button></div>}</section>
            : <section className="card p-5 text-sm"><ToggleRow label={v.on ? "On for everyone" : "Off for everyone"} checked={v.on} disabled={!can} onChange={(on) => set({ on })} /></section>}
          <p className="text-sm muted">Which effect belongs to a festival is chosen <Link className="font-semibold text-(--accent)" href={`${STUDIO}/festivals`}>in the event itself</Link>. People who asked their device for less movement, or switched animations off in their account, never see moving effects.</p>
        </div>
      </div>
    </div>
  );
}
function Stage({ k }: { k: EffectKey }) {
  if (k === "background") return <div className="pt pt-aurora" style={{ ["--theme-1" as string]: "#8b7bff", ["--theme-2" as string]: "#ff7ab6", ["--theme-3" as string]: "#2dd4bf", animationDuration: "6s" }} />;
  if (k === "gradient") return <div className="grad-move absolute inset-0" style={{ background: "linear-gradient(110deg,#312e81,#a21caf,#ea580c,#312e81)", animationDuration: "6s" }} />;
  if (k === "entrance" || k === "transitions") return <div className="grid h-52 grid-cols-3 gap-4 p-6">{[0, 1, 2].map((i) => <div key={i} className="rounded-2xl bg-white/15" style={{ animation: `sx-rise .6s ${k === "entrance" ? i * 0.18 : 0}s both ease-out` }} />)}</div>;
  if (k === "welcome") return <div className="grid h-56 place-items-center text-4xl font-black"><span><span className="greet-word" style={{ animationDelay: ".1s" }}>Good&nbsp;</span><span className="greet-word" style={{ animationDelay: ".35s" }}>morning,&nbsp;</span><span className="greet-word" style={{ animationDelay: ".6s" }}>Asha!</span></span></div>;
  return <div className="grid h-56 place-items-center"><Button size="lg" className={cx(k === "glow" && "shadow-[0_0_44px_#ff7ab6]!", k === "icons" && "[&_svg]:transition-transform hover:[&_svg]:rotate-12 hover:[&_svg]:scale-150")} icon={<Play className="size-5" />}>{k === "glow" ? "Shining button" : "Point at me and press"}</Button></div>;
}
