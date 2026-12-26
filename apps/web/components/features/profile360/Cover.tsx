"use client";
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { Check, ImagePlus, RotateCcw, Trash2, Upload, ZoomIn } from "lucide-react";
import { COVERS } from "@sampbidx/core";
import { Button, Modal } from "@/components/ui";
import { put } from "@/lib/api";
import { cx } from "@/lib/format";
import { useAct } from "../ops/bits";
import { LogoStatus } from "../logos/LogoStatus";
import { refreshLogos } from "../logos/Mark";
import { CompanyMark } from "../logos/Mark";
import type { Profile, Side } from "./types";

const colors = (cover: string) => (COVERS[cover] ?? COVERS.royal).colors; export const coverStyle = (cover: string) => { const [a, b, c] = colors(cover); return { "--c1": a, "--c2": b, "--c3": c } as CSSProperties; };
const Cube = ({ s, t, style }: { s: number; t: number; style: CSSProperties }) => <span className="p360-cube" style={{ "--s": `${s}px`, "--t": `${t}s`, ...style } as CSSProperties}><i /><i /><i /><i /><i /><i /></span>;
/** Floor, light and turning solids behind the header. Still for people who prefer less motion. */
/** `calm`: beside a long name, with only what stands at the end. */
export function Scene({ calm }: { calm?: boolean }) {
  return <div aria-hidden className="p360-scene" data-calm={calm || undefined}><div className="p360-floor" /><span className="p360-glow" style={{ width: 260, height: 260, right: "8%", top: "-30%", background: "var(--c3)" }} /><span className="p360-glow" style={{ width: 220, height: 220, right: "42%", bottom: "-45%", background: "#8b5cf6", animationDelay: "-7s" }} />
    <Cube s={62} t={24} style={{ right: "9%", top: "16%" }} /><Cube s={34} t={17} style={{ right: "25%", top: "9%" }} /><span className="p360-ring" style={{ "--s": "190px", "--t": "30s", right: "3%", top: "-4%" } as CSSProperties} /><span className="p360-ring" style={{ "--s": "120px", "--t": "19s", right: "20%", top: "2%" } as CSSProperties} /></div>;
}
export const isPhoto = (c: string) => !(c in COVERS);

const load = (file: File) => new Promise<HTMLImageElement>((ok, bad) => { const url = URL.createObjectURL(file), i = new Image(); i.onload = () => ok(i); i.onerror = () => { URL.revokeObjectURL(url); bad(new Error("This picture could not be read. Use PNG, JPG, SVG or WebP.")); }; i.src = url; });
/** Move with the pointer or the arrow keys, change the size with the slider. What the frame shows is what is saved. */
function Crop({ img, w, h, fill, onReady }: { img: HTMLImageElement; w: number; h: number; /** The picture covers the frame, for covers */ fill: boolean; onReady: (get: () => string) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null); const [zoom, setZoom] = useState(1); const [at, setAt] = useState({ x: 0, y: 0 }); const drag = useRef<{ x: number; y: number } | null>(null);
  const iw = img.naturalWidth || w, ih = img.naturalHeight || h, k = (fill ? Math.max(w / iw, h / ih) : Math.min(w / iw, h / ih)) * zoom; const lim = (v: number, size: number, frame: number) => { const m = Math.abs(size - frame) / 2; return fill || size > frame ? Math.max(-m, Math.min(m, v)) : Math.max(-m, Math.min(m, v)); };
  const x = lim(at.x, iw * k, w), y = lim(at.y, ih * k, h);
  useEffect(() => { const c = canvas.current; if (!c) return; const g = c.getContext("2d")!; g.imageSmoothingQuality = "high"; g.clearRect(0, 0, w, h); g.drawImage(img, (w - iw * k) / 2 + x, (h - ih * k) / 2 + y, iw * k, ih * k); onReady(() => c.toDataURL(fill ? "image/jpeg" : "image/png", 0.82).split(",")[1]); });
  const move = (e: PointerEvent) => { if (!drag.current || !canvas.current) return; const s = w / canvas.current.clientWidth; setAt({ x: x + (e.clientX - drag.current.x) * s, y: y + (e.clientY - drag.current.y) * s }); drag.current = { x: e.clientX, y: e.clientY }; };
  return <div className="space-y-3"><div className="overflow-hidden rounded-2xl border bg-[repeating-conic-gradient(#e6eaf4_0_25%,#fff_0_50%)] bg-[length:18px_18px]"><canvas ref={canvas} width={w} height={h} tabIndex={0} role="img" aria-label="Preview. Move the picture with the pointer or the arrow keys." className="block w-full cursor-grab touch-none active:cursor-grabbing" onPointerDown={(e) => { drag.current = { x: e.clientX, y: e.clientY }; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={move} onPointerUp={() => { drag.current = null; }} onKeyDown={(e) => { const d = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] }[e.key]; if (d) { e.preventDefault(); setAt({ x: x + d[0], y: y + d[1] }); } }} /></div>
    <div className="flex items-center gap-3"><ZoomIn aria-hidden className="size-4 muted" /><input type="range" aria-label="Size" min={fill ? 1 : 0.4} max={4} step={0.02} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className="min-w-0 flex-1 accent-(--d1)" /><Button size="sm" variant="ghost" icon={<RotateCcw className="size-3.5" />} onClick={() => { setZoom(1); setAt({ x: 0, y: 0 }); }}>Reset</Button></div></div>;
}

/** Logo and cover of one company: upload, crop, fetch again, remove, or a cover drawn by the application. */
export function LookDialog({ p, side, start, onClose, onDone }: { p: Profile; side: Side; start: "logo" | "cover"; onClose: () => void; onDone: () => unknown }) {
  const [tab, setTab] = useState(start); const [img, setImg] = useState<HTMLImageElement | null>(null); const [problem, setProblem] = useState(""); const get = useRef<() => string>(() => ""); const input = useRef<HTMLInputElement>(null); const { act, busy } = useAct(); const logo = tab === "logo";
  const choose = async (f?: File) => { if (!f) return; setProblem(""); try { setImg(await load(f)); } catch (e) { setProblem((e as Error).message); } }; const swap = (t: "logo" | "cover") => { setTab(t); setImg(null); setProblem(""); };
  const save = (body: object, text: string) => act("s", async () => { await put(logo ? `/companies/${p.id}/logo` : `/partner360/${side}/${p.id}/cover`, body); if (logo) refreshLogos(); setImg(null); await onDone(); }, text);
  return <Modal open onClose={onClose} title="Logo and cover" footer={img ? <><Button variant="ghost" onClick={() => setImg(null)}>Back</Button><Button loading={busy === "s"} onClick={() => save({ dataBase64: get.current() }, logo ? "Logo saved" : "Cover saved")}>Save</Button></> : <Button onClick={onClose}>Done</Button>}>
    <div className="p360 space-y-4"><div role="tablist" className="inline-flex max-w-full flex-wrap rounded-xl border p-1 text-sm font-bold">{([["logo", "Logo"], ["cover", "Cover"]] as const).map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => swap(k)} className={cx("rounded-lg px-4 py-1.5", tab === k ? "bg-(--d1) text-(--surface-solid)" : "muted")}>{l}</button>)}</div>
      <input ref={input} type="file" aria-label="Choose a picture" className="hidden" accept="image/png,image/jpeg,image/svg+xml,image/webp" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void choose(f); }} />
      {img ? <Crop key={tab} img={img} w={logo ? 480 : 1200} h={logo ? 240 : 320} fill={!logo} onReady={(g) => { get.current = g; }} /> : logo ? <div className="space-y-3"><div className="grid min-h-32 place-items-center rounded-2xl border bg-(--surface-2) p-5"><CompanyMark id={p.id} name={p.name} logo={p.logoUrl} className="size-24 rounded-2xl! text-2xl" /></div>
        <div className="flex flex-wrap gap-2"><Button variant="soft" icon={<Upload className="size-4" />} onClick={() => input.current?.click()}>{p.logoUrl ? "Replace the logo" : "Upload a logo"}</Button>{p.logoUrl && <Button variant="ghost" loading={busy === "s"} icon={<Trash2 className="size-4" />} onClick={() => save({ dataBase64: null }, "Logo removed")}>Remove</Button>}</div><LogoStatus id={p.id} shown={p.logoUrl} canEdit onChange={() => void onDone()} /></div>
        : <div className="space-y-4"><div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{Object.entries(COVERS).map(([k, c]) => <button key={k} type="button" aria-pressed={p.cover === k} onClick={() => save({ preset: k }, "Cover saved")} className={cx("relative h-20 overflow-hidden rounded-xl p-2 text-start text-xs font-bold text-white transition hover:-translate-y-0.5", p.cover === k && "ring-2 ring-(--d1) ring-offset-2")} style={{ background: `linear-gradient(118deg, ${c.colors[0]}, ${c.colors[1]} 58%, ${c.colors[2]})` }}><span className="absolute bottom-2 start-2.5">{c.label}</span>{p.cover === k && <Check className="absolute end-2 top-2 size-4" />}</button>)}</div>
          <div className="flex flex-wrap gap-2"><Button variant="soft" icon={<ImagePlus className="size-4" />} onClick={() => input.current?.click()}>Use a picture</Button>{p.coverSet && <Button variant="ghost" onClick={() => save({ preset: null }, "Cover reset")}>Back to the automatic cover</Button>}</div></div>}
      {problem && <p role="alert" className="text-sm text-(--bad)">{problem}</p>}</div>
  </Modal>;
}
