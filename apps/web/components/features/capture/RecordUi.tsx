"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AppWindow, CircleStop, Flag, Globe, Mic, MicOff, Monitor, Pause, PanelTop, Pencil, PictureInPicture2, Play, RotateCcw, Film, Timer, Trash2, Video, Volume2 } from "lucide-react";
import { clock, type CaptureSettings } from "@sampbidx/core";
import { put } from "@/lib/api";
import { cx } from "@/lib/format";
import { Button, Field, Modal, Select, ToggleRow } from "@/components/ui";
import { nameNow } from "./actions";
import { problem, setHub, tell, useHub, type Setup } from "./store";
import { addNote, allow, areaPicked, cancelRecording, devices, pauseRecording, restartRecording, resumeRecording, setMic, startRecording, stopRecording, useRecorder, type RecordPlan } from "./engine/recorder";
import { PickLayer } from "./PickLayer";
import type { Source } from "./engine/screen";
import { fileSize, IconButton, useNow } from "./parts";

const SOURCES: { key: Source; icon: typeof Monitor; name: string; text: string }[] = [{ key: "this", icon: PanelTop, name: "This application", text: "The tab you are in" }, { key: "tab", icon: Globe, name: "Another tab", text: "One tab of the browser" }, { key: "window", icon: AppWindow, name: "A window", text: "One program" }, { key: "screen", icon: Monitor, name: "Entire screen", text: "Any of your screens" }];
let waiting: RecordPlan | null = null; let source: Source = "this";
const begin = (p: RecordPlan, pick = false) => startRecording(p, pick).catch((e: Error) => { if (e.message.startsWith("Nothing was shared")) tell("Nothing was shared, so nothing is recorded.", "info"); else problem(e); });

/** What is recorded and how. The browser asks for the screen after Start. */
export function RecordSetup({ setup }: { setup: Setup }) {
  const { settings: s, user, maxMinutes } = useHub(); const [from, setFrom] = useState<Source>(source); const [area, setArea] = useState(setup.area), [sound, setSound] = useState(setup.system), [quality, setQuality] = useState(String(s.quality)), [fps, setFps] = useState(String(s.fps)), [count, setCount] = useState(String(s.countdown)), [clicks, setClicks] = useState(s.clicks), [corner, setCorner] = useState<RecordPlan["corner"]>("br"); const mic = useDevices("audioinput", setup.mic), cam = useDevices("videoinput", false); const [busy, setBusy] = useState(false);
  const close = () => setHub({ setup: null });
  const start = async () => {
    setBusy(true); source = from; const next = { ...s, quality: Number(quality), fps: Number(fps), countdown: Number(count), clicks } as CaptureSettings; if (JSON.stringify(next) !== JSON.stringify(s)) { setHub({ settings: next }); void put("/captures/settings", next).catch(() => undefined); }
    const plan: RecordPlan = { source: from, area: null, mic: mic.on ? mic.id : null, system: sound, camera: cam.on ? cam.id : null, corner, quality: next.quality, fps: next.fps, countdown: next.countdown, clicks, maxMinutes, name: nameNow("VIDEO"), user }; close();
    if (area && from === "this") { waiting = plan; setHub({ pick: { mode: "area", aim: "record", shot: null, whole: false } }); return; } await begin(plan, area);
  };
  return (
    <Modal open onClose={close} title={area ? "Record a selected area" : "Record the screen"} text={`Up to ${maxMinutes} minutes. The browser asks what to share after you press Start.`} icon={Video} tone="#dc2626" footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button onClick={() => void start()} loading={busy} icon={<Video className="size-4" />}>Start recording</Button></>}>
      <div className="space-y-4" data-capture-ui>
        <div role="radiogroup" aria-label="What to record" className="grid grid-cols-2 gap-2">{SOURCES.map((o) => <button key={o.key} type="button" role="radio" aria-checked={from === o.key} onClick={() => setFrom(o.key)} className={cx("flex items-center gap-2.5 rounded-2xl border p-3 text-start text-sm transition", from === o.key ? "border-(--accent) bg-(--surface-2) shadow-[0_0_0_1px_var(--accent)]" : "hover:border-(--accent)")}><o.icon aria-hidden className="size-5 shrink-0 text-(--accent)" /><span className="min-w-0"><span className="block font-bold leading-tight">{o.name}</span><span className="block text-xs muted">{o.text}</span></span></button>)}</div>
        <ToggleRow label="Only a part that I mark" checked={area} onChange={setArea} />
        <div className="space-y-2"><ToggleRow label="With microphone" checked={mic.on} onChange={mic.turn} />{mic.on && mic.list.length > 0 && <Field label="Microphone" icon={Mic}><Select value={mic.id} onChange={(e) => mic.pick(e.target.value)}>{mic.list.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}</Select></Field>}</div>
        <div><ToggleRow label="With the sound of the computer" checked={sound} onChange={setSound} />{sound && <p className="mt-1 flex items-start gap-1.5 text-xs muted"><Volume2 aria-hidden className="mt-0.5 size-3.5 shrink-0" />Switch on the sound in the browser window too. It works for tabs everywhere, and for the entire screen in Chrome and Edge on Windows.</p>}</div>
        <div className="space-y-2"><ToggleRow label="Show my camera" checked={cam.on} onChange={cam.turn} />{cam.on && <div className="grid gap-3 sm:grid-cols-2">{cam.list.length > 0 && <Field label="Camera" icon={Video}><Select value={cam.id} onChange={(e) => cam.pick(e.target.value)}>{cam.list.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}</Select></Field>}{from !== "this" && <Field label="Camera position"><Select value={corner} onChange={(e) => setCorner(e.target.value as RecordPlan["corner"])}><option value="br">Bottom right</option><option value="bl">Bottom left</option><option value="tr">Top right</option><option value="tl">Top left</option></Select></Field>}</div>}</div>
        <div className="grid gap-3 sm:grid-cols-3"><Field label="Quality" icon={Monitor}><Select value={quality} onChange={(e) => setQuality(e.target.value)}><option value="720">720p</option><option value="1080">1080p</option><option value="1440">1440p</option><option value="2160">4K</option></Select></Field><Field label="Frames per second" icon={Film}><Select value={fps} onChange={(e) => setFps(e.target.value)}>{[15, 24, 30, 60].map((n) => <option key={n} value={n}>{n}</option>)}</Select></Field><Field label="Countdown" icon={Timer}><Select value={count} onChange={(e) => setCount(e.target.value)}><option value="0">None</option><option value="3">3 seconds</option><option value="5">5 seconds</option></Select></Field></div>
        {from === "this" && <ToggleRow label="Show my clicks" checked={clicks} onChange={setClicks} />}
      </div>
    </Modal>
  );
}
function useDevices(kind: "audioinput" | "videoinput", first: boolean) {
  const key = `sbx-cap-${kind}`; const [on, setOn] = useState(false), [list, setList] = useState<{ id: string; label: string }[]>([]), [id, setId] = useState("");
  const turn = async (v: boolean) => { if (!v) return setOn(false); try { await allow(kind); const l = await devices(kind); setList(l); let last = ""; try { last = localStorage.getItem(key) ?? ""; } catch { /* not remembered */ } setId(l.some((d) => d.id === last) ? last : l[0]?.id ?? ""); setOn(true); } catch (e) { setOn(false); problem(e); } };
  useEffect(() => { if (first) void turn(true); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return { on, list, id, turn: (v: boolean) => void turn(v), pick: (v: string) => { setId(v); try { localStorage.setItem(key, v); } catch { /* not remembered */ } } };
}

/** Marking the part to record, on this page before it starts or on a picture of what is shared. */
export function RecordArea() {
  const r = useRecorder(), { pick } = useHub();
  if (pick?.aim === "record") return <PickLayer pick={pick} onCancel={() => { waiting = null; setHub({ pick: null }); }} onArea={(a) => { const p = waiting; waiting = null; setHub({ pick: null }); if (p) void begin({ ...p, area: a }); }} />;
  if (r.phase === "area" && r.still) return <PickLayer pick={{ mode: "area", aim: "record", whole: true, shot: { canvas: r.still, scale: 1, words: [], secrets: [], reduced: false } }} onCancel={cancelRecording} onArea={areaPicked} />; return null;
}

interface PipApi { requestWindow(o: { width: number; height: number }): Promise<Window> }
/** Always in sight while something is recorded: what runs, how long, and everything one can do. */
export function RecordingBar() {
  const r = useRecorder(), now = useNow(), bar = useRef<HTMLDivElement>(null); const [at, setAt] = useState<{ x: number; y: number } | null>(null), [ink, setInk] = useState(false), [note, setNote] = useState<string | null>(null), [pip, setPip] = useState<Window | null>(null), drag = useRef<{ x: number; y: number } | null>(null); const paused = r.phase === "paused", on = r.phase === "recording" || paused, own = r.plan?.source === "this";
  useEffect(() => { if (!on) { setInk(false); setNote(null); pip?.close(); setPip(null); } }, [on, pip]); useEffect(() => { if (r.note) tell(r.note, "info"); }, [r.note]);
  const small = async () => { try { const w = await (window as unknown as { documentPictureInPicture: PipApi }).documentPictureInPicture.requestWindow({ width: 330, height: 120 }); document.querySelectorAll('style, link[rel="stylesheet"]').forEach((s) => w.document.head.append(s.cloneNode(true))); w.document.title = "Recording"; w.addEventListener("pagehide", () => setPip(null)); setPip(w); } catch { tell("The browser did not open the small window.", "info"); } };
  const controls = (mini: boolean) => (
    <>
      <span role="status" className="flex items-center gap-2 px-2 text-sm font-extrabold tabular-nums"><span className="cap-dot" aria-hidden /><span>{paused ? "Paused" : "Recording"}</span><span data-no-translate>{clock(now)}</span>{!mini && <span className="text-xs font-semibold muted max-sm:hidden" data-no-translate>{fileSize(r.bytes)}</span>}</span>
      {r.hasMic && <IconButton icon={r.mic ? Mic : MicOff} label={r.mic ? "Microphone is on. Mute it" : "Microphone is muted. Switch it on"} onClick={() => setMic(!r.mic)} className={r.mic ? "text-(--bad)!" : undefined} />}{r.system && !mini && <span title="The sound of the computer is recorded" className="grid size-9 place-items-center text-(--bad)"><Volume2 aria-label="The sound of the computer is recorded" className="size-[18px]" /></span>}
      {paused ? <IconButton icon={Play} label="Resume" onClick={resumeRecording} /> : <IconButton icon={Pause} label="Pause" onClick={pauseRecording} />}
      <IconButton icon={CircleStop} label="Stop recording" text="Stop" onClick={stopRecording} className="bg-[#b91c1c]! text-white! hover:brightness-110" />
      <IconButton icon={Flag} label="Note at this moment" on={note !== null} onClick={() => (mini ? addNote("") : setNote((n) => (n === null ? "" : null)))} />
      {!mini && <>{own && <IconButton icon={Pencil} label="Draw on the page" on={ink} onClick={() => setInk(!ink)} />}<IconButton icon={RotateCcw} label="Start again" onClick={restartRecording} />{!own && "documentPictureInPicture" in window && <IconButton icon={PictureInPicture2} label="Controls in a small window" onClick={() => void small()} />}<IconButton icon={Trash2} label="Stop without keeping it" onClick={() => { if (now < 5) return cancelRecording(); pauseRecording(); setHub({ busy: "" }); setAsk(true); }} /></>}
    </>
  ); const [ask, setAsk] = useState(false);
  if (r.phase === "finishing") return <div data-capture-ui className="cap-float cap-rec"><span role="status" className="px-3 py-1.5 text-sm font-bold">Finishing the recording…</span></div>;
  if (r.phase === "countdown") return r.count ? <Counting n={r.count} onStop={cancelRecording} text="Recording starts" /> : null; if (r.phase === "asking") return null; if (!on) return null;
  return (
    <>
      <div ref={bar} role="toolbar" aria-label="Recording" data-capture-ui data-recording={r.phase} className={cx("cap-float cap-rec", paused && "is-paused")} style={at ? { left: at.x, top: at.y, bottom: "auto", transform: "none" } : undefined}
        onPointerDown={(e) => { if ((e.target as Element).closest("button, input")) return; const b = bar.current!.getBoundingClientRect(); drag.current = { x: e.clientX - b.left, y: e.clientY - b.top }; bar.current!.setPointerCapture(e.pointerId); }} onPointerMove={(e) => { const d = drag.current, b = bar.current!; if (d) setAt({ x: Math.max(4, Math.min(innerWidth - b.offsetWidth - 4, e.clientX - d.x)), y: Math.max(4, Math.min(innerHeight - b.offsetHeight - 4, e.clientY - d.y)) }); }} onPointerUp={() => { drag.current = null; }}>
        {ask ? <><span className="px-2 text-sm font-bold">Throw this recording away?</span><Button size="sm" variant="ghost" onClick={() => { setAsk(false); resumeRecording(); }}>Keep recording</Button><Button size="sm" variant="danger" onClick={() => { setAsk(false); cancelRecording(); }}>Throw away</Button></> : controls(false)}
        {note !== null && <form className="flex w-full items-center gap-2 px-1 pb-1 pt-1.5" onSubmit={(e) => { e.preventDefault(); addNote(note); setNote(null); tell("Note added"); }}><input autoFocus value={note} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setNote(null)} maxLength={500} aria-label="Note at this moment" placeholder="What happens here?" className="inp h-9! min-w-0 flex-1" /><Button size="sm" type="submit">Add</Button></form>}
      </div>
      {r.camera && own && <FaceCam stream={r.camera} />}{ink && <Ink />}{own && r.plan?.clicks && <Clicks />}
      {own && r.plan?.area && <div aria-hidden className="cap-area" style={{ left: `${r.plan.area.x * 100}vw`, top: `${r.plan.area.y * 100}vh`, width: `${r.plan.area.w * 100}vw`, height: `${r.plan.area.h * 100}vh` }} />}
      {pip && createPortal(<div className={document.querySelector(".ws")?.className} style={{ background: "var(--surface-solid)", minHeight: "100vh", color: "var(--text)" }}><div className={cx("flex h-full flex-wrap items-center justify-center gap-1 p-2", paused && "is-paused")}>{controls(true)}</div></div>, pip.document.body)}
    </>
  );
}
export function Counting({ n, onStop, text }: { n: number; onStop: () => void; text: string }) {
  useEffect(() => { const f = (e: KeyboardEvent) => { if (e.key === "Escape") onStop(); }; window.addEventListener("keydown", f); return () => window.removeEventListener("keydown", f); }, [onStop]);
  return <div data-capture-ui className="cap-count"><div role="timer" aria-label={`${text}: ${n}`}><b key={n} data-no-translate>{n}</b><Button size="sm" variant="outline" onClick={onStop}>Cancel</Button></div></div>;
}
/** The camera as a round picture on the page, which can be moved. It is part of what is recorded. */
function FaceCam({ stream }: { stream: MediaStream }) {
  const v = useRef<HTMLVideoElement>(null), [at, setAt] = useState({ x: 24, y: 24 }), d = useRef<{ x: number; y: number } | null>(null); useEffect(() => { if (v.current) v.current.srcObject = stream; }, [stream]);
  return <div data-capture-ui className="cap-face-cam" style={{ right: at.x, bottom: at.y + 70 }} onPointerDown={(e) => { d.current = { x: e.clientX + at.x, y: e.clientY + at.y }; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={(e) => { if (d.current) setAt({ x: Math.max(4, Math.min(innerWidth - 176, d.current.x - e.clientX)), y: Math.max(-60, Math.min(innerHeight - 246, d.current.y - e.clientY)) }); }} onPointerUp={() => { d.current = null; }}><video ref={v} autoPlay muted playsInline aria-label="Your camera" /></div>;
}
/** Lines drawn over the page while it is recorded. They fade after some seconds. */
function Ink() {
  const c = useRef<HTMLCanvasElement>(null), lines = useRef<{ p: [number, number][]; at: number }[]>([]);
  useEffect(() => { const k = c.current!, x = k.getContext("2d")!; let on = true; const size = () => { k.width = innerWidth * devicePixelRatio; k.height = innerHeight * devicePixelRatio; }; size(); addEventListener("resize", size); const f = () => { if (!on) return; const t = performance.now(); x.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0); x.clearRect(0, 0, innerWidth, innerHeight); x.lineWidth = 5; x.lineCap = x.lineJoin = "round"; x.strokeStyle = "#ef4444"; lines.current = lines.current.filter((l) => t - l.at < 5000); for (const l of lines.current) { x.globalAlpha = Math.min(1, (5000 - t + l.at) / 1000); x.beginPath(); l.p.forEach(([a, b]) => x.lineTo(a, b)); x.stroke(); } requestAnimationFrame(f); }; f(); return () => { on = false; removeEventListener("resize", size); }; }, []);
  return <canvas ref={c} data-capture-ui className="cap-ink size-full" aria-label="Draw on the page" onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); lines.current.push({ p: [[e.clientX, e.clientY]], at: performance.now() }); }} onPointerMove={(e) => { const l = lines.current.at(-1); if (e.buttons && l) { l.p.push([e.clientX, e.clientY]); l.at = performance.now(); } }} />;
}
function Clicks() {
  const [l, setL] = useState<{ id: number; x: number; y: number }[]>([]); useEffect(() => { let n = 0; const f = (e: PointerEvent) => { if ((e.target as Element).closest?.("[data-recording], .cap-ink")) return; const id = ++n; setL((o) => [...o.slice(-5), { id, x: e.clientX, y: e.clientY }]); setTimeout(() => setL((o) => o.filter((c) => c.id !== id)), 600); }; window.addEventListener("pointerdown", f, true); return () => window.removeEventListener("pointerdown", f, true); }, []);
  return <>{l.map((c) => <span key={c.id} aria-hidden className="cap-click" style={{ left: c.x, top: c.y }} />)}</>;
}
