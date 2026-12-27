"use client";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Reorder, useDragControls, useReducedMotion } from "motion/react";
import { ArrowDown, ArrowUp, Building2, Clock, GripVertical, Image as ImageIcon, ListOrdered, MessageSquareQuote, Play, Plus, SlidersHorizontal, Sparkles, Trash2, Undo2, Upload, X } from "lucide-react";
import { DAY_PARTS, DEFAULT_WELCOME, WELCOME_ELEMENTS, WELCOME_LEVELS, WELCOME_LIMITS, WELCOME_STAGES, stagesOfLevel, welcomeFor, type DayPart, type WelcomeElement, type WelcomeLevel, type WelcomeMessage, type WelcomeMode, type WelcomeSettings } from "@sampbidx/core";
import { Badge, Button, DropZone, Field, FormSection, Input, PageHeader, Select, Skeleton, Tabs, Toggle, ToggleRow, errorText, useToast } from "@/components/ui";
import { cx, fmtDateTime } from "@/lib/format";
import { del, post, put } from "@/lib/api";
import { useApi, useMe } from "@/lib/hooks";
import { WelcomePlayer } from "./Player";
import { SCENES } from "./Scenes";
import { ROLE_NAME, guestOf } from "./WelcomeExperience";

interface View { live: WelcomeSettings; draft: WelcomeSettings | null; draftAt: string | null; draftBy: string | null; publishedAt: string | null; publishedBy: string | null; version: number }
const PART: Record<DayPart, string> = { morning: "Morning", afternoon: "Afternoon", evening: "Evening", night: "Night" };
const HOURS: Record<DayPart, string> = { morning: "5 to 12", afternoon: "12 to 17", evening: "17 to 22", night: "22 to 5" };
const HOUR: Record<DayPart, number> = { morning: 9, afternoon: 14, evening: 19, night: 23 };
const MODE: Record<WelcomeMode, string> = { full: "Full animation", short: "Short: logo and greeting", off: "No welcome" };
const PAUSE: Record<number, string> = { 0: "Only after signing in", 1: "Also after a break of 1 hour", 4: "Also after a break of 4 hours", 8: "Also after a break of 8 hours", 12: "Also after a break of 12 hours", 24: "Also after a break of 24 hours" };
const WAY: Record<WelcomeSettings["transition"], string> = { cinematic: "Cinematic: closes into the logo", fade: "Fade", zoom: "Zoom through", slide: "Curtain up" };
const media = (id: string) => `/api/auth/welcome/media/${id}`;
const toBase64 = (f: File) => new Promise<string>((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] ?? ""); r.onerror = () => bad(new Error("The file could not be read")); r.readAsDataURL(f); });

/** Console Admin: everything about the welcome after signing in. Changes stay a draft until they are published. */
export function WelcomeSettingsPage() {
  const toast = useToast(), { data, mutate } = useApi<View>("/console/welcome"), { data: me } = useMe(), reduced = useReducedMotion();
  const [own, setOwn] = useState<WelcomeSettings | null>(null), [busy, setBusy] = useState<string | null>(null);
  const [level, setLevel] = useState<WelcomeLevel>("super"), [part, setPart] = useState<DayPart>("morning"), [dark, setDark] = useState(false), [short, setShort] = useState(false), [run, setRun] = useState(0), [playing, setPlaying] = useState(false);
  useEffect(() => { if (!own) return; const f = (e: BeforeUnloadEvent) => e.preventDefault(); window.addEventListener("beforeunload", f); return () => window.removeEventListener("beforeunload", f); }, [own]);
  if (!data) return <div className="space-y-4"><Skeleton className="h-20" /><Skeleton className="h-64" /><Skeleton className="h-64" /></div>;
  const s = own ?? data.draft ?? data.live, set = (p: Partial<WelcomeSettings>) => setOwn({ ...s, ...p });
  const send = async (what: string, f: () => Promise<View>, text: string) => { setBusy(what); try { await mutate(await f(), { revalidate: false }); setOwn(null); toast({ tone: "ok", text }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(null); };
  const upload = async (kind: keyof WelcomeSettings["media"], file: File) => {
    if (file.size > 8 * 1024 * 1024) return toast({ tone: "bad", text: "Choose a picture of at most 8 MB" });
    setBusy(kind); try { const r = await post<{ id: string }>(`/console/welcome/media/${kind}`, { dataBase64: await toBase64(file) }); setOwn((o) => { const now = o ?? s; return { ...now, media: { ...now.media, [kind]: r.id } }; }); toast({ tone: "ok", text: "Picture added. It counts once you publish." }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(null);
  };
  const plan = playing ? { ...welcomeFor({ ...s, enabled: true, start: "full", workspaces: { ...s.workspaces, [level]: { ...s.workspaces[level], on: true } } }, { level, can: () => true }) } : null;
  const waiting = !!own || !!data.draft;

  return (
    <div className="space-y-5 pb-24">
      <PageHeader title="Welcome experience" subtitle="The animated welcome everybody sees after signing in: words, pictures, timing and who sees what." actions={<ToggleRow checked={s.enabled} onChange={(v) => set({ enabled: v })} label="Welcome is on" />} />

      <section className="card p-5">
        <div className="flex flex-wrap items-end gap-x-5 gap-y-4">
          <div><p className="mb-1.5 text-[0.8rem] font-semibold">Workspace</p><Tabs tabs={WELCOME_LEVELS.map((l) => ({ key: l, label: ROLE_NAME[l] }))} value={level} onChange={setLevel} /></div>
          <div className="w-40"><Field label="Time of day" icon={null}><Select value={part} onChange={(e) => setPart(e.target.value as DayPart)}>{DAY_PARTS.map((p) => <option key={p} value={p}>{PART[p]}</option>)}</Select></Field></div>
          <div className="space-y-2 pb-1"><ToggleRow checked={dark} onChange={setDark} label="Dark mode" /><ToggleRow checked={short} onChange={setShort} label="Short version" /></div>
          <Button size="lg" className="ms-auto" icon={<Play className="size-5" />} onClick={() => { setRun((n) => n + 1); setPlaying(true); }}>Play preview</Button>
        </div>
        <p className="mt-3 text-xs muted">Plays what is on this page now, also before it is saved, with your own name. People see only the steps and messages of modules they can use.{reduced ? " Your device asks for less motion, so the preview stands still." : ""}</p>
      </section>

      <div className="grid gap-5 xl:grid-cols-2">
        <FormSection title="Timing and behaviour" text="How long it lasts and when it plays." icon={SlidersHorizontal} tone="time" cols={2}>
          <Field label="Length of the full animation" hint="People can skip it at any moment."><div className="flex items-center gap-3"><input type="range" min={WELCOME_LIMITS.seconds[0]} max={WELCOME_LIMITS.seconds[1]} step={0.5} value={s.seconds} onChange={(e) => set({ seconds: Number(e.target.value) })} className="w-full accent-(--accent)" aria-label="Length in seconds" /><span className="shrink-0 whitespace-nowrap text-sm font-bold tabular-nums"><span>{s.seconds}</span> <span>seconds</span></span></div></Field>
          <Field label="Transition into the workspace"><Select value={s.transition} onChange={(e) => set({ transition: e.target.value as WelcomeSettings["transition"] })}>{Object.entries(WAY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field label="For new users" hint="Counts for everybody who has not chosen for themselves."><Select value={s.start} onChange={(e) => set({ start: e.target.value as WelcomeMode })}>{Object.entries(MODE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field label="When it plays" hint="Never on a refresh, between pages or in a second tab."><Select value={String(s.pauseHours)} onChange={(e) => set({ pauseHours: Number(e.target.value) })}>{WELCOME_LIMITS.pauses.map((p) => <option key={p} value={p}>{PAUSE[p]}</option>)}</Select></Field>
          <div className="sm:col-span-2"><ToggleRow checked={s.allowOwn} onChange={(v) => set({ allowOwn: v })} label="People may choose for themselves" /><p className="mt-1.5 text-xs muted">In My Security they can pick the full or the short welcome, or none. Reduced motion of the device always counts.</p></div>
        </FormSection>

        <FormSection title="Parts of the animation" text="Switch single effects on or off." icon={Sparkles} tone="text" cols={2}>
          {(Object.keys(WELCOME_ELEMENTS) as WelcomeElement[]).map((k) => <div key={k} className="flex items-start gap-3"><Toggle checked={s.elements[k]} onChange={(v) => set({ elements: { ...s.elements, [k]: v } })} label={WELCOME_ELEMENTS[k].name} /><div className="min-w-0"><div className="text-sm font-bold">{WELCOME_ELEMENTS[k].name}</div><div className="text-xs muted">{WELCOME_ELEMENTS[k].hint}</div></div></div>)}
        </FormSection>
      </div>

      <FormSection title="Introduction" text="The line below the logo and the steps of the story." icon={ListOrdered} tone="company" cols={1}>
        <p className="text-xs muted">The second line of a step is shown only when the step stands long enough to be read. A longer animation or fewer steps give it that time.</p>
        <Field label="Tagline"><Input maxLength={WELCOME_LIMITS.tagline} value={s.tagline} onChange={(e) => set({ tagline: e.target.value })} /></Field>
        <div className="grid gap-3 lg:grid-cols-2">
          {WELCOME_STAGES.map((st) => { const v = s.stages[st.key], I = SCENES[st.key].icon, edit = (p: Partial<typeof v>) => set({ stages: { ...s.stages, [st.key]: { ...v, ...p } } }); return (
            <div key={st.key} className={cx("flex items-start gap-3 rounded-2xl border p-3.5 transition-opacity", !v.on && "opacity-60")}>
              <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-xl bg-(--surface-2) text-(--accent)"><I className="size-5" /></span>
              <div className="min-w-0 flex-1 space-y-2"><Input aria-label="Title of the step" maxLength={WELCOME_LIMITS.stageTitle} value={v.title} onChange={(e) => edit({ title: e.target.value })} className="font-bold" /><Input aria-label="Text of the step" maxLength={WELCOME_LIMITS.stageText} value={v.text} onChange={(e) => edit({ text: e.target.value })} />{st.console && <p className="text-xs muted">Only in the Console</p>}</div>
              <Toggle checked={v.on} onChange={(on) => edit({ on })} label={v.title} />
            </div>); })}
        </div>
      </FormSection>

      <FormSection title="Workspaces" text="Each role has its own opening line and its own choice of steps." icon={Building2} tone="place" cols={2}>
        {WELCOME_LEVELS.map((l) => { const w = s.workspaces[l], edit = (p: Partial<typeof w>) => set({ workspaces: { ...s.workspaces, [l]: { ...w, ...p } } }); return (
          <div key={l} className="rounded-2xl border p-4">
            <div className="mb-3 flex items-center justify-between gap-3"><b>{ROLE_NAME[l]}</b><ToggleRow checked={w.on} onChange={(on) => edit({ on })} label="Shown" /></div>
            <Field label="Opening line"><Input maxLength={WELCOME_LIMITS.lead} value={w.lead} onChange={(e) => edit({ lead: e.target.value })} /></Field>
            <p className="mb-2 mt-3 text-[0.8rem] font-semibold">Steps</p>
            <div className="flex flex-wrap gap-2">{stagesOfLevel(l).map((st) => { const on = !w.without.includes(st.key), live = s.stages[st.key].on; return <button key={st.key} type="button" aria-pressed={on && live} disabled={!live} title={live ? undefined : "Switched off for everybody above"} onClick={() => edit({ without: on ? [...w.without, st.key] : w.without.filter((k) => k !== st.key) })} className={cx("min-h-9 rounded-full border px-3 text-xs font-semibold transition disabled:opacity-40", on && live ? "border-(--accent) bg-[color-mix(in_srgb,var(--accent)_14%,transparent)]" : "muted line-through")}>{s.stages[st.key].title}</button>; })}</div>
          </div>); })}
      </FormSection>

      <FormSection title="Greetings by time of day" text="{name} becomes the first name from the person's profile. The first one comes up most often." icon={Clock} tone="money" cols={4}>
        {DAY_PARTS.map((p) => { const list = s.headlines[p], edit = (next: string[]) => set({ headlines: { ...s.headlines, [p]: next } }); return (
          <div key={p} className="min-w-0 space-y-2"><p className="text-sm font-bold"><span>{PART[p]}</span> <span className="font-normal muted" data-no-translate>{HOURS[p].replace(" to ", "–")}</span></p>
            {list.map((h, i) => <div key={i} className="flex items-center gap-1.5"><Input aria-label={`${PART[p]} greeting`} maxLength={WELCOME_LIMITS.headline} value={h} onChange={(e) => edit(list.map((x, j) => (j === i ? e.target.value : x)))} />{list.length > 1 && <button type="button" aria-label="Remove greeting" onClick={() => edit(list.filter((_, j) => j !== i))} className="grid size-9 shrink-0 place-items-center rounded-lg muted hover:bg-(--surface-2) hover:text-(--bad)"><X className="size-4" /></button>}</div>)}
            {list.length < WELCOME_LIMITS.headlines && <Button size="sm" variant="ghost" icon={<Plus className="size-4" />} onClick={() => edit([...list, "Hello, {name}!"])}>Add greeting</Button>}
          </div>); })}
      </FormSection>

      <Messages s={s} set={set} />

      <FormSection title="Logo and pictures" text="Without an own picture the official animated SampBidx logo is used." icon={ImageIcon} tone="people" cols={3}>
        {([["logoLight", "Logo for light mode", "Replaces the animated logo in the welcome only, as a still picture."], ["logoDark", "Logo for dark mode", "Also used while a festival look is running."], ["background", "Background", "Shown softly behind the animation. At least 1000 pixels wide."]] as const).map(([k, label, hint]) => (
          <div key={k} className="min-w-0"><p className="mb-1.5 text-[0.8rem] font-semibold">{label}</p>
            <div className="mb-2 grid h-32 place-items-center overflow-hidden rounded-2xl border p-3" style={{ background: k === "logoLight" ? "#ffffff" : k === "logoDark" ? "#0b1226" : "var(--surface-2)" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {k !== "background" || s.media[k] ? <img src={s.media[k] ? media(s.media[k]!) : `/brand/sampbidx-logo-${k === "logoDark" ? "dark" : "light"}.svg`} alt={label} className="max-h-full max-w-full object-contain" /> : <span className="text-sm muted">No picture</span>}
            </div>
            <DropZone small busy={busy === k} accept="image/png,image/jpeg,image/webp,image/svg+xml" title={s.media[k] ? "Replace" : "Upload"} text="PNG, JPG, WebP or SVG, up to 8 MB" label={label} icon={Upload} onFiles={(f) => upload(k, f[0])} />
            <p className="mt-1.5 text-xs muted">{hint}</p>
            {s.media[k] && <Button size="sm" variant="ghost" className="mt-1" icon={<Trash2 className="size-4" />} onClick={() => set({ media: { ...s.media, [k]: null } })}>{k === "background" ? "Remove picture" : "Use the official logo"}</Button>}
          </div>))}
      </FormSection>

      <div className="sticky bottom-3 z-20 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border bg-(--surface-solid) px-4 py-3 shadow-xl">
        <div className="min-w-0 flex-1 text-sm">{own ? <Badge tone="warn">Changes not saved</Badge> : data.draft ? <Badge tone="info">Draft, not published</Badge> : <Badge tone="ok">Published</Badge>}
          {data.publishedAt ? <span className="ms-2 inline-block text-xs muted"><span>Published</span> <span data-no-translate>{fmtDateTime(data.publishedAt)} · {data.publishedBy}</span></span> : <span className="ms-2 inline-block text-xs muted">The standard welcome is running</span>}</div>
        <Button variant="ghost" icon={<Undo2 className="size-4" />} onClick={() => setOwn({ ...DEFAULT_WELCOME })}>Standard texts and settings</Button>
        {waiting && <Button variant="ghost" loading={busy === "discard"} icon={<X className="size-4" />} onClick={() => (data.draft ? send("discard", () => del<View>("/console/welcome/draft"), "Draft discarded") : setOwn(null))}>Discard changes</Button>}
        <Button variant="outline" disabled={!own} loading={busy === "draft"} onClick={() => send("draft", () => put<View>("/console/welcome/draft", { settings: s }), "Draft saved. People still see the published version.")}>Save draft</Button>
        <Button disabled={!waiting} loading={busy === "publish"} onClick={() => send("publish", () => post<View>("/console/welcome/publish", { settings: s }), "Published. It counts from the next sign-in.")}>Publish</Button>
      </div>

      {plan && me && createPortal(
        <div className={cx("ws", level === "console" ? "ws-console" : "ws-app", `mode-${dark ? "dark" : "light"}`)} data-role={level} style={{ position: "fixed", inset: 0, zIndex: 95, minHeight: 0, background: "transparent" }}>
          <WelcomePlayer key={run} run={run + 1} plan={plan} level={level} dark={dark} short={short} calm={!!reduced} hour={HOUR[part]} guest={{ ...guestOf(me), role: ROLE_NAME[level], place: level === "console" ? "SampBidx" : null }} onEnd={() => setPlaying(false)} />
        </div>, document.body)}
    </div>
  );
}

function Messages({ s, set }: { s: WelcomeSettings; set: (p: Partial<WelcomeSettings>) => void }) {
  const [only, setOnly] = useState<WelcomeLevel | "all">("all"), all = s.messages;
  const save = (messages: WelcomeMessage[]) => set({ messages }), shown = all.filter((m) => only === "all" || m.level === "any" || m.level === only);
  // Moving inside a filtered list keeps the hidden messages where they are
  const order = (next: WelcomeMessage[]) => { const ids = new Set(shown.map((m) => m.id)); let i = 0; save(all.map((m) => (ids.has(m.id) ? next[i++] : m))); };
  const add = () => save([{ id: `m${Date.now().toString(36)}`, text: "", part: "any", level: only === "all" ? "any" : only, about: null, on: true }, ...all]);
  return (
    <FormSection title="Messages" text="One of them stands below the greeting. The same one does not come back before others had their turn." icon={MessageSquareQuote} tone="people" cols={1}>
      <div className="flex flex-wrap items-center gap-3">
        <Tabs tabs={[{ key: "all" as const, label: "All" }, ...WELCOME_LEVELS.map((l) => ({ key: l, label: ROLE_NAME[l] }))]} value={only} onChange={setOnly} />
        <Select aria-label="Order of the messages" className="w-auto!" value={s.order} onChange={(e) => set({ order: e.target.value as WelcomeSettings["order"] })}><option value="mixed">Mixed</option><option value="turn">One after the other, in this order</option></Select>
        <Button className="ms-auto" disabled={all.length >= WELCOME_LIMITS.messages} onClick={add} icon={<Plus className="size-4" />}>Add message</Button>
      </div>
      {!shown.length && <p className="rounded-2xl border border-dashed p-6 text-center text-sm muted">No message yet. The greeting stands alone.</p>}
      <Reorder.Group axis="y" values={shown} onReorder={order} className="space-y-2">
        {shown.map((m, i) => <Row key={m.id} m={m} first={i === 0} last={i === shown.length - 1} change={(p) => save(all.map((x) => (x.id === m.id ? { ...x, ...p } : x)))} remove={() => save(all.filter((x) => x.id !== m.id))} move={(by) => { const n = [...shown]; [n[i], n[i + by]] = [n[i + by], n[i]]; order(n); }} />)}
      </Reorder.Group>
    </FormSection>
  );
}

function Row({ m, first, last, change, remove, move }: { m: WelcomeMessage; first: boolean; last: boolean; change: (p: Partial<WelcomeMessage>) => void; remove: () => void; move: (by: 1 | -1) => void }) {
  const drag = useDragControls(), icon = "grid size-9 shrink-0 place-items-center rounded-lg muted transition hover:bg-(--surface-2) hover:text-(--text) disabled:opacity-30";
  return (
    <Reorder.Item value={m} dragListener={false} dragControls={drag} className={cx("rounded-2xl border bg-(--surface-solid) p-2.5", !m.on && "opacity-60")}>
      <div className="flex flex-wrap items-center gap-2">
        <span onPointerDown={(e) => drag.start(e)} aria-hidden className="hidden size-9 shrink-0 cursor-grab touch-none place-items-center rounded-lg muted sm:grid"><GripVertical className="size-4" /></span>
        <div className="min-w-[min(100%,26rem)] flex-1"><Input aria-label="Message" placeholder="Write a short message" maxLength={WELCOME_LIMITS.message} value={m.text} invalid={!m.text.trim()} onChange={(e) => change({ text: e.target.value })} /></div>
        <div className="grid w-full grid-cols-1 gap-2 sm:w-auto sm:grid-cols-3 sm:[&>*]:w-40">
          <Select aria-label="For which workspace" value={m.level} onChange={(e) => change({ level: e.target.value as WelcomeMessage["level"], about: null })}><option value="any">All workspaces</option>{WELCOME_LEVELS.map((l) => <option key={l} value={l}>{ROLE_NAME[l]}</option>)}</Select>
          <Select aria-label="At what time" value={m.part} onChange={(e) => change({ part: e.target.value as WelcomeMessage["part"] })}><option value="any">Any time</option>{DAY_PARTS.map((p) => <option key={p} value={p}>{PART[p]}</option>)}</Select>
          <Select aria-label="Only with this module" title="Only people who can use this module get the message" value={m.about ?? ""} onChange={(e) => change({ about: e.target.value || null })}><option value="">For everybody</option>{(m.level === "any" ? WELCOME_STAGES.filter((x) => !x.console) : stagesOfLevel(m.level)).map((x) => <option key={x.key} value={x.key}>{x.title}</option>)}</Select>
        </div>
        <div className="ms-auto flex items-center gap-0.5"><Toggle checked={m.on} onChange={(on) => change({ on })} label="Message is used" /><button type="button" className={icon} disabled={first} aria-label="Move up" onClick={() => move(-1)}><ArrowUp className="size-4" /></button><button type="button" className={icon} disabled={last} aria-label="Move down" onClick={() => move(1)}><ArrowDown className="size-4" /></button><button type="button" className={icon} aria-label="Remove message" onClick={remove}><Trash2 className="size-4" /></button></div>
      </div>
    </Reorder.Item>
  );
}
