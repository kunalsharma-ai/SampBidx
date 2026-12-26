"use client";
import { useCallback, useEffect, useRef, useState, type PointerEvent as P } from "react";
import { ImagePlus, RotateCw, ZoomIn, ZoomOut } from "lucide-react";
import { Button, Modal, errorText, useToast } from "@/components/ui";
import { put } from "@/lib/api";

const KIND = {
  photo: { title: "Profile picture", w: 512, h: 512, min: [96, 96], hint: "JPG, PNG or WebP, at least 96 × 96 pixels" },
  banner: { title: "Profile banner", w: 1600, h: 400, min: [600, 150], hint: "JPG, PNG or WebP, at least 600 × 150 pixels" },
} as const;
export type PictureKind = keyof typeof KIND;
const TYPES = ["image/jpeg", "image/png", "image/webp"]; const MAX_ZOOM = 5;

async function load(f: File, kind: PictureKind): Promise<ImageBitmap> {
  if (!TYPES.includes(f.type)) throw new Error("Use a JPG, PNG or WebP picture");
  if (f.size > 20 * 1048576) throw new Error("The picture can be at most 20 MB");
  let b: ImageBitmap; try { b = await createImageBitmap(f, { imageOrientation: "from-image" }); } catch { throw new Error("The picture is damaged"); }
  const [w, h] = KIND[kind].min; if (b.width < w || b.height < h) throw new Error(`The picture needs at least ${w} × ${h} pixels`);
  return b;
}

/** Choose a picture, move, zoom and turn it, see the result, then save. Only the visible part is sent. */
export function CropDialog({ kind, first, onClose, onSaved }: { kind: PictureKind; first?: File | null; onClose: () => void; onSaved: (id: string) => void }) {
  const k = KIND[kind]; const toast = useToast(); const canvas = useRef<HTMLCanvasElement>(null); const small = useRef<HTMLCanvasElement>(null); const input = useRef<HTMLInputElement>(null);
  const [img, setImg] = useState<ImageBitmap | null>(null); const [v, setV] = useState({ zoom: 1, x: 0, y: 0, turn: 0 }); const [busy, setBusy] = useState(false); const [over, setOver] = useState(false); const fingers = useRef(new Map<number, { x: number; y: number }>());
  const take = useCallback(async (f?: File | null) => { if (!f) return; try { const b = await load(f, kind); setImg(b); setV({ zoom: 1, x: 0, y: 0, turn: 0 }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } }, [kind, toast]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void take(first); }, []);

  /** Scale that just fills the frame, and how far the picture may move without leaving a gap. x and y are in pixels of the result. */
  const fit = (s: typeof v) => { const flat = s.turn % 180 === 0; const iw = flat ? img!.width : img!.height, ih = flat ? img!.height : img!.width; const scale = Math.max(k.w / iw, k.h / ih) * s.zoom; return { scale, mx: (iw * scale - k.w) / 2, my: (ih * scale - k.h) / 2 }; };
  const change = (n: Partial<typeof v>) => setV((o) => { if (!img) return o; const s = { ...o, ...n }; s.zoom = Math.min(MAX_ZOOM, Math.max(1, s.zoom)); const f = fit(s), r = s.zoom / o.zoom; if (n.zoom !== undefined && n.x === undefined) { s.x *= r; s.y *= r; } s.x = Math.min(f.mx, Math.max(-f.mx, s.x)); s.y = Math.min(f.my, Math.max(-f.my, s.y)); return s; });
  const draw = (c: HTMLCanvasElement) => { const g = c.getContext("2d"); if (!g || !img) return; const f = fit(v), q = c.width / k.w; g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = "high"; g.translate((k.w / 2 + v.x) * q, (k.h / 2 + v.y) * q); g.rotate((v.turn * Math.PI) / 180); g.scale(f.scale * q, f.scale * q); g.drawImage(img, -img.width / 2, -img.height / 2); };
  useEffect(() => { if (canvas.current) draw(canvas.current); if (small.current) draw(small.current); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [img, v]);
  // React listens to the wheel passively, so scrolling the page could not be prevented there.
  const zoomBy = useRef((_: number) => {}); zoomBy.current = (by) => change({ zoom: v.zoom * by });
  useEffect(() => { const c = canvas.current; if (!c) return; const w = (e: WheelEvent) => { e.preventDefault(); zoomBy.current(e.deltaY < 0 ? 1.08 : 1 / 1.08); }; c.addEventListener("wheel", w, { passive: false }); return () => c.removeEventListener("wheel", w); }, [img]);

  const move = (e: P<HTMLCanvasElement>) => {
    const f = fingers.current, old = f.get(e.pointerId); if (!old) return; const q = k.w / e.currentTarget.getBoundingClientRect().width; const now = { x: e.clientX, y: e.clientY };
    if (f.size === 2) { const other = [...f].find(([id]) => id !== e.pointerId)![1]; const d = (a: typeof now) => Math.hypot(a.x - other.x, a.y - other.y); change({ zoom: v.zoom * (d(now) / Math.max(1, d(old))) }); }
    else change({ x: v.x + (now.x - old.x) * q, y: v.y + (now.y - old.y) * q });
    f.set(e.pointerId, now);
  };
  const lift = (e: P<HTMLCanvasElement>) => fingers.current.delete(e.pointerId);
  const save = async () => {
    setBusy(true);
    try {
      const c = document.createElement("canvas"); c.width = k.w; c.height = k.h; draw(c);
      const { id } = await put<{ id: string }>(`/profile/picture/${kind}`, { dataBase64: c.toDataURL("image/jpeg", 0.9).split(",")[1] });
      onSaved(id); toast({ tone: "ok", text: kind === "photo" ? "Your picture is updated everywhere" : "Your banner is updated" }); onClose();
    } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
    setBusy(false);
  };
  return (
    <Modal open wide={kind === "banner"} onClose={onClose} title={k.title} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button>{img && <Button variant="outline" onClick={() => input.current?.click()}>Choose another</Button>}<Button disabled={!img} loading={busy} onClick={save}>Save picture</Button></>}>
      <input ref={input} type="file" accept={TYPES.join(",")} className="hidden" aria-label={k.title} onChange={(e) => { void take(e.target.files?.[0]); e.target.value = ""; }} />
      {!img ? (
        <button type="button" onClick={() => input.current?.click()} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void take(e.dataTransfer.files[0]); }} className={`grid w-full place-items-center gap-2 rounded-2xl border-2 border-dashed px-6 py-14 text-center transition hover:border-(--accent) ${over ? "border-(--accent) bg-(--surface-2)" : ""}`}>
          <ImagePlus className="size-8 text-(--accent)" /><b>Drop a picture here or choose one</b><span className="text-xs muted">{k.hint}</span>
        </button>
      ) : (
        <div className="space-y-4">
          <div className="relative mx-auto overflow-hidden rounded-2xl border" style={{ maxWidth: kind === "photo" ? 340 : undefined }}>
            <canvas ref={canvas} width={k.w} height={k.h} tabIndex={0} role="img" aria-label="Drag the picture, or use the arrow keys to move it and plus or minus to zoom" className="block w-full cursor-grab touch-none active:cursor-grabbing"
              onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); }} onPointerMove={move} onPointerUp={lift} onPointerCancel={lift}
              onKeyDown={(e) => { const s = k.w / 40; const a: Record<string, Partial<typeof v>> = { ArrowLeft: { x: v.x - s }, ArrowRight: { x: v.x + s }, ArrowUp: { y: v.y - s }, ArrowDown: { y: v.y + s }, "+": { zoom: v.zoom * 1.1 }, "=": { zoom: v.zoom * 1.1 }, "-": { zoom: v.zoom / 1.1 } }; if (a[e.key]) { e.preventDefault(); change(a[e.key]); } }} />
            {kind === "photo" && <span aria-hidden className="pointer-events-none absolute inset-0 rounded-full shadow-[0_0_0_999px_rgb(0_0_0/.5)] ring-2 ring-white/80" />}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <ZoomOut className="size-4 muted" /><input type="range" min={1} max={MAX_ZOOM} step={0.01} value={v.zoom} aria-label="Zoom" onChange={(e) => change({ zoom: Number(e.target.value) })} className="min-w-32 flex-1 accent-(--accent)" /><ZoomIn className="size-4 muted" />
            <Button size="sm" variant="outline" icon={<RotateCw className="size-3.5" />} onClick={() => change({ turn: (v.turn + 90) % 360, x: 0, y: 0 })}>Turn</Button>
            <canvas ref={small} width={kind === "photo" ? 96 : 240} height={kind === "photo" ? 96 : 60} aria-label="Preview" role="img" className={kind === "photo" ? "size-12 rounded-full border" : "h-[30px] w-[120px] rounded-md border"} />
          </div>
          <p className="text-xs muted">Drag to move, scroll or pinch to zoom.</p>
        </div>
      )}
    </Modal>
  );
}
