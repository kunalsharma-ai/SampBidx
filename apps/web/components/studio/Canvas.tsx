"use client";
import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import { ArrowDown, ArrowUp, Copy, GripVertical, Trash2 } from "lucide-react";
import { cx } from "@/lib/format";
import { IconButton } from "./shared";

/** What is being dragged: a new section, a shared part, or a section that is already there. */
export type Dragged = { type: "new"; kind: string } | { type: "part"; id: string } | { type: "move"; id: string };
interface Box { id: string; top: number; height: number; left: number; width: number }

/** The live message. The frame runs no scripts; choosing and dropping happens on a layer above it. */
export function Canvas({ html, width, selected, onSelect, onDrop, dragged, tools }: { html: string; width: number; selected: string | null; onSelect: (id: string | null) => void; onDrop: (d: Dragged, index: number) => void; dragged: React.RefObject<Dragged | null>; tools: { move: (id: string, by: number) => void; copy: (id: string) => void; remove: (id: string) => void } }) {
  const frame = useRef<HTMLIFrameElement>(null); const layer = useRef<HTMLDivElement>(null); const [boxes, setBoxes] = useState<Box[]>([]); const [h, setH] = useState(700); const [ready, setReady] = useState(false); const [line, setLine] = useState<number | null>(null); const [over, setOver] = useState<string | null>(null);
  const measure = useCallback(() => {
    const d = frame.current?.contentDocument; if (!d?.body) return; setH(Math.max(420, d.body.firstElementChild?.getBoundingClientRect().height ?? d.body.scrollHeight));
    setBoxes([...d.querySelectorAll<HTMLElement>("[data-block]")].map((e) => { const r = e.getBoundingClientRect(); return { id: e.dataset.block!, top: r.top + (d.defaultView?.scrollY ?? 0), height: r.height, left: r.left, width: r.width }; }));
  }, []);
  // The content is exchanged inside the open frame, so that the message does not flash while somebody writes.
  useEffect(() => {
    const d = frame.current?.contentDocument; if (!ready || !d) return; d.documentElement.innerHTML = html.replace(/^[\s\S]*?<html[^>]*>/i, "").replace(/<\/html>\s*$/i, ""); d.documentElement.style.overflow = "hidden"; measure();
    const imgs = [...d.images]; imgs.forEach((i) => i.addEventListener("load", measure)); const t = setTimeout(measure, 250); return () => { clearTimeout(t); imgs.forEach((i) => i.removeEventListener("load", measure)); };
  }, [html, ready, measure, width]);
  useEffect(() => { const t = setTimeout(measure, 330); return () => clearTimeout(t); }, [width, measure]);
  const sel = boxes.find((b) => b.id === selected); useEffect(() => { if (selected) layer.current?.querySelector(`[data-hit="${selected}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [selected]);
  const at = (e: DragEvent) => { const y = e.clientY - (layer.current?.getBoundingClientRect().top ?? 0); const i = boxes.findIndex((b) => y < b.top + b.height / 2); return i < 0 ? boxes.length : i; };
  const lineY = line === null ? 0 : line < boxes.length ? boxes[line].top : boxes.length ? boxes[boxes.length - 1].top + boxes[boxes.length - 1].height : 60; const i = boxes.findIndex((b) => b.id === selected);
  return (
    <div className="relative mx-auto transition-[width] duration-300" style={{ width, maxWidth: "100%", height: h }}>
      <iframe ref={frame} title="Message being edited" sandbox="allow-same-origin" srcDoc="<!doctype html><html><head></head><body></body></html>" onLoad={() => setReady(true)} className="block w-full rounded-xl border-0 bg-white shadow-[0_24px_60px_-34px_rgba(10,14,40,.55)]" style={{ height: h }} />
      <div ref={layer} className="absolute inset-0" data-canvas onClick={() => onSelect(null)} onDragOver={(e) => { if (dragged.current) { e.preventDefault(); setLine(at(e)); } }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setLine(null); }} onDrop={(e) => { e.preventDefault(); if (dragged.current) onDrop(dragged.current, at(e)); dragged.current = null; setLine(null); }}>
        {boxes.map((b) => <button key={b.id} type="button" data-hit={b.id} aria-label="Choose this section" onMouseEnter={() => setOver(b.id)} onMouseLeave={() => setOver(null)} onClick={(e) => { e.stopPropagation(); onSelect(b.id); }} className={cx("absolute rounded-[3px] outline-offset-0", selected === b.id ? "outline-2 outline-(--accent)" : over === b.id ? "outline-2 outline-dashed outline-(--accent)/60" : "outline-none")} style={{ top: b.top, height: b.height, left: b.left, width: b.width }} />)}
        {sel && <div className="absolute z-10 flex items-center rounded-lg border bg-(--surface-solid) shadow-lg" style={{ top: Math.max(4, sel.top - 40), insetInlineEnd: Math.max(4, width - sel.left - sel.width) }} onClick={(e) => e.stopPropagation()}>
          <span draggable onDragStart={(e) => { dragged.current = { type: "move", id: sel.id }; e.dataTransfer.setData("text/plain", sel.id); e.dataTransfer.effectAllowed = "move"; }} className="st-icon cursor-grab" title="Drag to another place"><GripVertical className="size-4" /></span>
          <IconButton label="Move up" disabled={i <= 0} onClick={() => tools.move(sel.id, -1)}><ArrowUp className="size-4" /></IconButton><IconButton label="Move down" disabled={i === boxes.length - 1} onClick={() => tools.move(sel.id, 1)}><ArrowDown className="size-4" /></IconButton><IconButton label="Duplicate section" onClick={() => tools.copy(sel.id)}><Copy className="size-4" /></IconButton><IconButton label="Remove section" onClick={() => tools.remove(sel.id)}><Trash2 className="size-4" /></IconButton>
        </div>}
        {line !== null && <div className="pointer-events-none absolute inset-x-3 h-1 -translate-y-1/2 rounded-full bg-(--accent)" style={{ top: lineY }} data-dropline />}
      </div>
    </div>
  );
}
