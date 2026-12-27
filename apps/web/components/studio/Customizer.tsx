"use client";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, CheckCircle2, Moon, Redo2, RotateCcw, Rocket, Save, Sun, Undo2 } from "lucide-react";
import { APP_THEMES, THEME_CHOICES, THEME_COLORS, THEME_FONTS, appTheme, themeContrast, themeLook, type ThemeColor, type ThemeSpec } from "@sampbidx/core";
import { Badge, Button, Field, Input, PageHeader, Select, Skeleton, ToggleRow, errorText, useToast, CardTitle } from "@/components/ui";
import { post, put } from "@/lib/api";
import { useApi, useMe } from "@/lib/hooks";
import { startLookPreview } from "@/lib/look";
import { cx } from "@/lib/format";
import { ColorField, IconButton, Range, STUDIO } from "./shared";
import { ThemePicture } from "./ThemePicture";
import type { ThemesResp } from "./Themes";

const PRESETS: [string, string, string, string][] = [["Indigo", "#4f46e5", "#7c3aed", "#0ea5e9"], ["Ocean", "#0369a1", "#0891b2", "#f59e0b"], ["Forest", "#166534", "#0f766e", "#ca8a04"], ["Ruby", "#be123c", "#7c2d12", "#f59e0b"], ["Plum", "#7e22ce", "#be185d", "#06b6d4"], ["Slate", "#334155", "#475569", "#0ea5e9"], ["Copper", "#b45309", "#7c2d12", "#0f766e"], ["Rose", "#db2777", "#9333ea", "#fb923c"]];
const GROUPS: [string, ThemeColor[]][] = [["Main colours", ["primary", "secondary", "accent"]], ["Surfaces", ["background", "surface", "border", "header"]], ["Side menu", ["sidebar", "sidebarText", "menuActive"]], ["Buttons", ["button", "buttonText"]], ["Text", ["text", "muted"]], ["Status", ["ok", "warn", "bad"]]];
const Choices = <T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Record<T, string>; onChange: (v: T) => void }) => <div><p className="mb-1.5 text-sm font-medium">{label}</p><div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={label}>{(Object.keys(options) as T[]).map((k) => <button key={k} type="button" role="radio" aria-checked={value === k} onClick={() => onChange(k)} className={cx("min-h-9 rounded-lg border px-3 text-xs font-semibold", value === k ? "border-(--accent) bg-(--accent) text-(--accent-ink)" : "hover:border-(--accent)")}>{options[k]}</button>)}</div></div>;

/** Builds a theme from every colour, font and shape. The whole application wears it while somebody works on it. */
export function ThemeCustomizer() {
  const params = useSearchParams(); const router = useRouter(); const toast = useToast(); const { mutate: refreshMe } = useMe(); const { data, mutate } = useApi<ThemesResp>("/design/themes"); const ref = params.get("theme");
  const own = data?.own.find((t) => t.id === ref); const editing = own?.canEdit ? own : null; const base = appTheme(ref) ?? appTheme(own?.baseKey) ?? (data?.look.theme ? appTheme(data.look.theme.ref) : undefined) ?? APP_THEMES[0];
  const [spec, setSpec] = useState<ThemeSpec | null>(null); const [name, setName] = useState(""); const [past, setPast] = useState<ThemeSpec[]>([]); const [future, setFuture] = useState<ThemeSpec[]>([]); const [tab, setTab] = useState<"colours" | "type" | "layout">("colours"); const [live, setLive] = useState(true); const [mode, setMode] = useState<"light" | "dark">("light"); const [busy, setBusy] = useState("");
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (!data || spec) return; setSpec(own?.spec ?? (ref ? base.spec : data.look.theme?.spec ?? base.spec)); setName(editing ? editing.name : `My ${own?.name ?? base.name}`); }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (spec && live) startLookPreview({ name: name || "New theme", spec, ref: ref ?? undefined }); }, [spec, live, name, ref]); useEffect(() => () => startLookPreview(null), []);
  const checks = useMemo(() => (spec ? themeContrast(spec) : []), [spec]); if (!data || !spec) return <Skeleton className="h-[70vh]" />;
  if (!data.super && !data.mayPersonal) return <div className="card p-8"><h1 className="text-xl font-bold">Your organisation chooses the theme</h1><p className="mt-2 text-sm muted">A Super Admin can allow personal themes.</p></div>;
  const set = (p: Partial<ThemeSpec>) => { setPast([...past.slice(-60), spec]); setFuture([]); setSpec({ ...spec, ...p }); }; const color = (k: ThemeColor, v?: string) => { const c = { ...spec.colors, [k]: v }; if (!v) delete c[k]; set({ colors: c }); };
  const bad = checks.filter((c) => !c.ok); const seen = themeLook(spec, mode);
  const store = async (kind: "save" | "publish" | "copy" | "mine") => {
    setBusy(kind); const body = { name: name.trim(), baseKey: own?.baseKey ?? base.key, spec };
    try {
      let id = editing?.id; if (editing && kind !== "copy" && kind !== "mine") await put(`/design/themes/${editing.id}`, { ...body, publish: kind === "publish" }); else id = (await post<{ id: string }>("/design/themes", { ...body, personal: !data.super || kind === "mine", publish: kind === "publish" })).id;
      if (kind === "mine" || (!data.super && !editing)) await post("/design/themes/apply", { ref: id, scope: "ME" });
      await Promise.all([mutate(), refreshMe()]); toast({ tone: "ok", text: kind === "publish" ? "Published. Apply it from the gallery." : kind === "mine" || !data.super ? "Saved. You work in this theme now." : "Saved as a draft" }); if (id !== ref) router.replace(`${STUDIO}/customizer?theme=${id}`);
    } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy("");
  };
  const Panel = (children: ReactNode) => <div className="space-y-5">{children}</div>;
  return (
    <div data-customizer>
      <PageHeader title="Application Theme Customizer" subtitle="Everything you change is shown at once, only to you. Nothing is saved until you save it." actions={<>
        <IconButton label="Undo" disabled={!past.length} onClick={() => { setFuture([spec, ...future]); setSpec(past[past.length - 1]); setPast(past.slice(0, -1)); }}><Undo2 className="size-4" /></IconButton><IconButton label="Redo" disabled={!future.length} onClick={() => { setPast([...past, spec]); setSpec(future[0]); setFuture(future.slice(1)); }}><Redo2 className="size-4" /></IconButton>
        <Button variant="ghost" icon={<RotateCcw className="size-4" />} onClick={() => set(base.spec)}>Reset</Button>
        {data.super ? <>{editing && !editing.personal && <Button variant="soft" loading={busy === "copy"} disabled={!!bad.length} onClick={() => store("copy")}>Save as copy</Button>}{data.mayPersonal && !editing && <Button variant="ghost" loading={busy === "mine"} disabled={!!bad.length} onClick={() => store("mine")}>Only for me</Button>}<Button variant="soft" icon={<Save className="size-4" />} loading={busy === "save"} disabled={!!bad.length || name.trim().length < 2} onClick={() => store("save")}>{editing?.status === "PUBLISHED" ? "Save" : "Save draft"}</Button>{editing?.status !== "PUBLISHED" && <Button icon={<Rocket className="size-4" />} loading={busy === "publish"} disabled={!!bad.length || name.trim().length < 2} onClick={() => store("publish")}>Publish</Button>}</> : <Button icon={<Save className="size-4" />} loading={busy === "save"} disabled={!!bad.length || name.trim().length < 2} onClick={() => store("save")}>Save as my theme</Button>}</>} />
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(320px,400px)_minmax(0,1fr)]">
        <section className="card order-2 p-5 lg:order-1">
          <div className="grid grid-cols-2 gap-3"><Field required label="Name"><Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} data-no-translate /></Field><Field label="Start from"><Select value="" onChange={(e) => { const t = appTheme(e.target.value); if (t) set(t.spec); }}><option value="">Choose a theme</option>{APP_THEMES.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}</Select></Field></div>
          <div className="my-5 grid grid-cols-3 gap-1 rounded-xl bg-(--surface-2) p-1 text-sm" role="tablist">{([["colours", "Colours"], ["type", "Typography"], ["layout", "Layout"]] as const).map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={cx("min-w-0 truncate rounded-lg px-1 py-2 font-semibold", tab === k ? "bg-(--surface-solid) shadow-sm" : "muted")}>{l}</button>)}</div>
          {tab === "colours" && Panel(<>
            <Choices label="Made for" value={spec.mode} options={{ auto: "Light and dark", light: "Light only", dark: "Dark only" }} onChange={(m) => set({ mode: m })} />
            <div><p className="mb-2 text-sm font-medium">Colour sets</p><div className="grid grid-cols-4 gap-2">{PRESETS.map(([n, a, b, c]) => <button key={n} type="button" onClick={() => set({ colors: { primary: a, secondary: b, accent: c } })} className="min-w-0 truncate rounded-xl border p-1.5 text-xs font-semibold hover:border-(--accent)"><span className="mb-1 flex h-7 overflow-hidden rounded-lg">{[a, b, c].map((x) => <span key={x} className="flex-1" style={{ background: x }} />)}</span>{n}</button>)}</div></div>
            {GROUPS.map(([g, keys]) => <div key={g}><p className="st-panel-title mb-1">{g}</p>{keys.map((k) => <ColorField key={k} label={THEME_COLORS[k]} value={spec.colors[k]} onChange={(v) => color(k, v)} onClear={["primary", "secondary", "accent"].includes(k) ? undefined : () => color(k)} />)}</div>)}
            <div><p className="st-panel-title mb-1">Charts</p><p className="mb-1 text-xs muted">Automatic colours follow the main colours.</p>{[0, 1, 2, 3].map((i) => <ColorField key={i} label={`Series ${i + 1}`} value={spec.charts?.[i]} onChange={(v) => { const c = [...(spec.charts ?? [])]; while (c.length < i) c.push(seen.vars[`--v${c.length + 1}`]); c[i] = v; set({ charts: c }); }} />)}{!!spec.charts?.length && <Button size="sm" variant="ghost" onClick={() => set({ charts: undefined })}>Automatic colours</Button>}</div>
          </>)}
          {tab === "type" && Panel(<>
            <div className="grid grid-cols-2 gap-3"><Field label="Text"><Select value={spec.font} onChange={(e) => set({ font: e.target.value })}>{THEME_FONTS.map((f) => <option key={f.key} value={f.key}>{f.name}</option>)}</Select></Field><Field label="Headings"><Select value={spec.headFont} onChange={(e) => set({ headFont: e.target.value })}>{THEME_FONTS.map((f) => <option key={f.key} value={f.key}>{f.name}</option>)}</Select></Field></div>
            <Range label="Size" value={spec.size} min={13} max={19} step={0.5} unit=" px" onChange={(size) => set({ size })} /><Range label="Weight of text" value={spec.weight} min={300} max={600} step={50} onChange={(weight) => set({ weight })} /><Range label="Weight of headings" value={spec.headWeight} min={500} max={900} step={50} onChange={(headWeight) => set({ headWeight })} /><Range label="Line height" value={spec.line} min={1.25} max={1.9} step={0.05} onChange={(line) => set({ line })} /><Range label="Letter spacing" value={spec.tracking} min={-0.03} max={0.08} step={0.005} unit=" em" onChange={(tracking) => set({ tracking })} />
          </>)}
          {tab === "layout" && Panel(<>
            <Choices label="Side menu" value={spec.sidebar} options={THEME_CHOICES.sidebar} onChange={(sidebar) => set({ sidebar })} /><Choices label="Width of the menu" value={spec.sidebarSize} options={THEME_CHOICES.sidebarSize} onChange={(sidebarSize) => set({ sidebarSize })} /><ToggleRow label="Start with icons only" checked={spec.collapsed} onChange={(collapsed) => set({ collapsed })} /><Choices label="Active entry" value={spec.nav} options={THEME_CHOICES.nav} onChange={(nav) => set({ nav })} /><Choices label="Header" value={spec.header} options={THEME_CHOICES.header} onChange={(header) => set({ header })} /><Choices label="Page background" value={spec.pattern} options={THEME_CHOICES.pattern} onChange={(pattern) => set({ pattern })} />
            <Choices label="Cards" value={spec.card} options={THEME_CHOICES.card} onChange={(card) => set({ card })} /><Choices label="Shadow" value={spec.shadow} options={THEME_CHOICES.shadow} onChange={(shadow) => set({ shadow })} /><Range label="Corners of cards" value={spec.radius} min={0} max={36} unit=" px" onChange={(radius) => set({ radius })} /><Choices label="Buttons" value={spec.button} options={THEME_CHOICES.button} onChange={(button) => set({ button })} /><Range label="Corners of buttons" value={Math.min(40, spec.buttonRadius)} min={0} max={40} unit=" px" onChange={(v) => set({ buttonRadius: v >= 40 ? 999 : v })} /><Choices label="Spacing" value={spec.spacing} options={THEME_CHOICES.spacing} onChange={(spacing) => set({ spacing })} />
            <p className="text-xs muted">Animations and glow are set for the whole organisation in the effects studio.</p>
          </>)}
        </section>
        <div className="order-1 space-y-5 lg:sticky lg:top-20 lg:order-2">
          <section className="card overflow-hidden p-0"><div className="flex flex-wrap items-center gap-3 border-b px-4 py-3"><b className="flex-1" data-no-translate>{name || "New theme"}</b>{spec.mode === "auto" && <div className="inline-flex rounded-full border p-0.5"><IconButton label="Light" on={mode === "light"} onClick={() => setMode("light")}><Sun className="size-4" /></IconButton><IconButton label="Dark" on={mode === "dark"} onClick={() => setMode("dark")}><Moon className="size-4" /></IconButton></div>}<ToggleRow label="Wear it while I work" checked={live} onChange={(v) => { setLive(v); if (!v) startLookPreview(null); }} /></div><ThemePicture spec={spec} mode={mode} tall /></section>
          <Sample spec={spec} mode={mode} />
          <section className="card p-5"><CardTitle>Readability</CardTitle><ul className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">{checks.map((c) => <li key={c.what} className="flex items-center gap-2">{c.ok ? <CheckCircle2 className="size-4 shrink-0 text-(--ok)" /> : <AlertTriangle className="size-4 shrink-0 text-(--bad)" />}<span className="flex-1">{c.what}</span><span className="tabular-nums muted">{c.ratio.toFixed(1)} of {c.needed}</span></li>)}</ul>{bad.length > 0 && <p className="mt-3 text-sm text-(--bad)">Choose stronger colours for these before saving.</p>}</section>
        </div>
      </div>
    </div>
  );
}

/** Real parts of the interface in the theme, also when the page itself does not wear it. */
function Sample({ spec, mode }: { spec: ThemeSpec; mode: "light" | "dark" }) {
  const t = themeLook(spec, mode);
  return (
    <div className="overflow-hidden rounded-3xl border p-5 text-(--text)" style={{ ...t.vars, background: "var(--bg)", fontFamily: "var(--font)" } as React.CSSProperties} {...t.attrs}>
      <h2 className="text-2xl font-extrabold">Quotation for a brand tracker</h2><p className="mt-1 text-sm muted">Two countries, 1,000 interviews, due on Friday.</p>
      <div className="mt-4 flex flex-wrap items-center gap-2"><Button>Send quotation</Button><Button variant="soft">Save draft</Button><Button variant="outline">Preview</Button><Badge tone="ok">Approved</Badge><Badge tone="warn">Due soon</Badge><Badge tone="bad">Overdue</Badge></div>
      <div className="mt-4 grid gap-4 sm:grid-cols-2"><div className="card p-4"><p className="text-sm muted">Bids this month</p><p className="text-3xl font-extrabold">128</p><div className="mt-3 flex h-14 items-end gap-1.5" aria-hidden>{[40, 65, 50, 82, 60, 96, 74].map((h, i) => <span key={i} className="flex-1 rounded-t" style={{ height: `${h}%`, background: `var(--v${(i % 4) + 1})` }} />)}</div></div><div className="card space-y-3 p-4"><Field label="Project title"><Input defaultValue="Soft drinks usage study" /></Field><ToggleRow label="Send a reminder" checked onChange={() => {}} /></div></div>
    </div>
  );
}
