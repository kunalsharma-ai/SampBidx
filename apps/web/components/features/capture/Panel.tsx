"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AppWindow, ArrowRight, Camera, ClipboardPaste, Crop, FileImage, Globe, History, Lasso, Mic, MonitorUp, Monitor, PenTool, Radio, RectangleHorizontal, ScrollText, Settings2, SquareDashedMousePointer, SquareMousePointer, Timer, Video, Volume2, FileText, Repeat2, type LucideIcon } from "lucide-react";
import type { CaptureSettings } from "@sampbidx/core";
import { put } from "@/lib/api";
import { cx, timeAgo } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { mutate } from "swr";
import { capture, nameNow, openPicture, pastePicture, type Kind } from "./actions";
import { canShare } from "./engine/screen";
import { canRecordScreen, useRecorder } from "./engine/recorder";
import { problem, setHub, useHubPart } from "./store";
import { blobOf, kept, type Kept } from "./engine/keep";
import { Tip } from "./parts";
import type { Row } from "./types";

type Entry = { icon: LucideIcon; name: string; text: string; tone: string; run: () => void; keys?: string; off?: string };
const NO_SHARE = "This device does not let websites see the screen. Use its own screenshot button and open the picture here.";

export default function Panel({ may, home, settings: s }: { may: { record: boolean; share: boolean }; home: string; settings: CaptureSettings }) {
  const rec = useRecorder(), share = canShare(), video = canRecordScreen(), last = useHubPart((h) => h.last), file = useRef<HTMLInputElement>(null); const [delay, setDelay] = useState<number>(s.delay); const [more, setMore] = useState(false);
  const go = (k: Kind) => () => void capture(k, delay), record = (x: { mic?: boolean; system?: boolean; area?: boolean }) => () => setHub({ panel: false, setup: { mic: !!x.mic, system: !!x.system, area: !!x.area } }); const out = share ? undefined : NO_SHARE, noVideo = !video ? "This browser cannot record the screen. Use Chrome, Edge, Firefox or Safari on a computer." : rec.phase !== "idle" ? "A recording is already running." : undefined;
  const pictures: Entry[] = [
    { icon: Camera, name: "Capture Screenshot", text: "What you see on this page now", tone: "#2563eb", run: go("visible"), keys: s.keys.visible },
    { icon: ScrollText, name: "Full Page Screenshot", text: "The whole page from top to bottom", tone: "#0891b2", run: go("fullpage"), keys: s.keys.fullpage },
    { icon: SquareDashedMousePointer, name: "Select Area Screenshot", text: "Drag over the part you need", tone: "#7c3aed", run: go("area"), keys: s.keys.area },
    { icon: Monitor, name: "Capture Entire Screen", text: "Any of your screens", tone: "#0f766e", run: go("screen"), off: out },
    { icon: AppWindow, name: "Capture Active Window", text: "One program or browser window", tone: "#c2410c", run: go("window"), off: out },
    { icon: PenTool, name: "Capture & Annotate", text: "Take it and draw on it at once", tone: "#be185d", run: go("annotate") },
  ];
  const others: Entry[] = [
    { icon: Lasso, name: "Freeform area", text: "Draw around something", tone: "#9333ea", run: go("freeform") }, { icon: SquareMousePointer, name: "One part of the page", text: "Click a card or a table, also its hidden rows", tone: "#0369a1", run: go("section") },
    { icon: RectangleHorizontal, name: "Fixed size", text: "Exact width and height", tone: "#4f46e5", run: go("size") }, { icon: FileText, name: "Page without menu", text: "The full content only", tone: "#0e7490", run: go("content") },
    { icon: Globe, name: "Browser tab", text: "Another tab of this browser", tone: "#15803d", run: go("tab"), off: out }, { icon: Crop, name: "Area of the screen", text: "Outside this page as well", tone: "#a21caf", run: go("screenarea"), off: out },
    { icon: MonitorUp, name: "Scrolling window", text: "Scroll another window, it is joined to one picture", tone: "#b45309", run: go("scroll"), off: out }, { icon: Repeat2, name: "Same area again", text: last ? `${Math.round(last.w)} × ${Math.round(last.h)}` : "After your first area", tone: "#475569", run: go("last"), off: last ? undefined : "Select an area first." },
    { icon: ClipboardPaste, name: "Paste a picture", text: "From the clipboard, also with Ctrl+V", tone: "#0d9488", run: () => { setHub({ panel: false }); void pastePicture(); } }, { icon: FileImage, name: "Open a picture", text: "From this device", tone: "#6d28d9", run: () => file.current?.click() },
  ];
  const films: Entry[] = [
    { icon: Video, name: "Screen Recording", text: "Screen, window or tab", tone: "#dc2626", run: record({}), keys: s.keys.record, off: noVideo }, { icon: SquareDashedMousePointer, name: "Record Selected Area", text: "Only the part you mark", tone: "#be123c", run: record({ area: true }), off: noVideo },
    { icon: Mic, name: "Record Screen with Microphone", text: "Explain while you show", tone: "#c2410c", run: record({ mic: true }), off: noVideo }, { icon: Volume2, name: "Record Screen with System Audio", text: "With the sound of the computer", tone: "#9333ea", run: record({ system: true }), off: noVideo },
  ];
  const keepDelay = (n: number) => { setDelay(n); setHub((h) => ({ settings: { ...h.settings, delay: n as CaptureSettings["delay"] } })); void put("/captures/settings", { ...s, delay: n }).then(() => mutate("/captures/overview")).catch(() => undefined); };
  return (
    <div role="dialog" aria-label="Capture & Record" data-capture-ui>
      <div className="cap-head"><span aria-hidden className="cap-head-sign"><Camera className="size-5" /></span><div className="min-w-0 flex-1"><h2 className="text-base font-extrabold leading-tight">Capture & Record</h2><p className="text-xs">Nothing leaves this device until you save or share it.</p></div>
        <Link href={`${home}?settings=1`} onClick={() => setHub({ panel: false })} aria-label="Capture settings" title="Capture settings" className="grid size-9 shrink-0 place-items-center rounded-full bg-white/15 text-white transition hover:bg-white/30"><Settings2 aria-hidden className="size-[18px]" /></Link></div>
      <div className="space-y-4 p-4">
        <div className="flex flex-wrap items-center gap-2 text-sm"><Timer aria-hidden className="size-4 text-(--accent)" /><span className="font-semibold">Timer</span><div role="radiogroup" aria-label="Timer" className="flex rounded-full border bg-(--surface-2) p-0.5">{[0, 3, 5, 10].map((n) => <button key={n} type="button" role="radio" aria-checked={delay === n} onClick={() => keepDelay(n)} className={cx("rounded-full px-3 py-1 text-xs font-bold transition", delay === n ? "bg-(--accent) text-(--accent-ink)" : "hover:text-(--accent)")}>{n ? `${n} s` : "Off"}</button>)}</div><span className="text-xs muted">Time to open a menu before the picture</span></div>
        <Group name="Screenshots" list={pictures} />
        <div><button type="button" onClick={() => setMore((m) => !m)} aria-expanded={more} className="text-sm font-bold text-(--accent) hover:underline">{more ? "Fewer ways" : "More ways to capture"}</button>{more && <div className="mt-2"><Tiles list={others} small /></div>}</div>
        {may.record && <Group name="Recording" list={films} />}
        <Recent home={home} />
      </div>
      <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (!f) return; setHub({ panel: false }); openPicture(f, f.name.replace(/\.\w+$/, "") || nameNow("IMAGE")).catch(problem); }} />
    </div>
  );
}
const Group = ({ name, list }: { name: string; list: Entry[] }) => <section aria-label={name}><h3 className="mb-2 text-xs font-extrabold uppercase tracking-wide muted">{name}</h3><Tiles list={list} /></section>;
function Tiles({ list, small }: { list: Entry[]; small?: boolean }) {
  return <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,13.5rem),1fr))] gap-2">{list.map((e) => <li key={e.name}><button type="button" onClick={e.run} disabled={!!e.off} title={e.off ?? (e.keys ? `${e.name} · ${e.keys}` : undefined)} className={cx("cap-tile", small && "is-small")} style={{ "--pick": e.tone } as React.CSSProperties}><span aria-hidden className="pick-solid cap-tile-sign"><e.icon className="size-[18px]" /></span><span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-x-1.5 font-bold leading-tight">{e.name}</span><span className="mt-0.5 block text-xs muted">{e.off ?? e.text}</span>{e.keys && !e.off && <span className="mt-1 block max-sm:hidden"><Tip>{e.keys}</Tip></span>}</span></button></li>)}</ul>;
}

/** What was captured last: saved captures and, first, those that lie only on this device. */
function Recent({ home }: { home: string }) {
  const n = useHubPart((h) => h.kept), user = useHubPart((h) => h.user); const { data, mutate: again } = useApi<{ captures: Row[] }>("/captures?pageSize=6"); const [here, setHere] = useState<Kept[]>([]);
  useEffect(() => { let on = true; void kept(user).then((k) => on && setHere(k.slice(0, 6))); void again(); return () => { on = false; }; }, [n, user]); // eslint-disable-line react-hooks/exhaustive-deps
  const saved = (data?.captures ?? []).filter((c) => !here.some((h) => h.id === c.id));
  return (
    <section aria-label="Recent Captures">
      <div className="mb-2 flex items-center justify-between gap-2"><h3 className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide muted"><Radio aria-hidden className="size-3.5" />Recent Captures</h3></div>
      {here.length + saved.length > 0 ? <ul className="cap-recent scroll-thin">{here.map((k) => <li key={k.id}><button type="button" onClick={() => void openKept(k)} title={k.name} aria-label={`Open ${k.name}`}><Face src={k.thumb} video={k.kind === "VIDEO"} /><span className="cap-only">{k.kind === "VIDEO" && !k.done ? "Interrupted" : "Not saved"}</span></button></li>)}{saved.map((c) => <li key={c.id}><Link href={`${home}?open=${c.id}`} onClick={() => setHub({ panel: false })} title={`${c.name} · ${timeAgo(c.createdAt)}`} aria-label={`Open ${c.name}`}><Face src={`/api/captures/${c.id}/thumb`} video={c.kind === "VIDEO"} /></Link></li>)}</ul> : <p className="text-sm muted">Your screenshots and recordings appear here.</p>}
      <Link href={home} onClick={() => setHub({ panel: false })} className="cap-tile mt-3" style={{ "--pick": "#1d4ed8" } as React.CSSProperties}><span aria-hidden className="pick-solid cap-tile-sign"><History className="size-[18px]" /></span><span className="flex-1"><span className="block font-bold">Capture History</span><span className="block text-xs muted">Search, sort, share and organise everything</span></span><ArrowRight aria-hidden className="size-4 rtl:rotate-180" /></Link>
    </section>
  );
}
export const Face = ({ src, video }: { src?: string; video?: boolean }) => <span className="cap-face">{src ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={src} alt="" loading="lazy" /> : <Video aria-hidden className="size-6 muted" />}{video && <span className="cap-play" aria-hidden><Video className="size-3" /></span>}</span>;
/** Goes on with something that was not saved, also after the page was closed in the middle of a recording. */
export async function openKept(k: Kept) {
  const b = await blobOf(k); setHub({ panel: false }); if (!b) return problem(new Error("This capture is no longer on this device.")); if (k.kind === "IMAGE") return openPicture(b, k.name, { id: k.id }).catch(problem);
  const { finished, facts } = await import("./engine/video"); try { const f = await finished(b), x = await facts(f); setHub({ video: { blob: f, name: k.name, seconds: x.seconds, w: x.w, h: x.h, notes: k.notes, id: k.id } }); } catch { problem(new Error("This recording was interrupted too early to be opened.")); }
}
