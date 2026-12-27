"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { motion } from "motion/react";
import { STAGE_STATE, type StageState } from "@sampbidx/core";
import { cx } from "@/lib/format";
import { StageIcon } from "./kit";

export interface MapStage { key: string; name: string; icon: string; tone: string; row: number; next: { key: string }[]; state?: StageState; optional?: boolean; mine?: boolean }
interface Line { id: string; d: string; kind: "done" | "flow" | "plain" | "soft" }
const useIso = typeof window === "undefined" ? useEffect : useLayoutEffect;
const CARD = 218, GAP = 54;

/**
 * Stages as a line map. On a wide screen the line runs in turns, forth and back, so the page never scrolls sideways; stages of one
 * step that can happen together stand above each other. On a phone it is one line from top to bottom. The connections are drawn
 * from where the stations really are, so they fit every size, language and direction.
 */
export function StageMap<T extends MapStage>({ stages, onOpen, body, label }: { stages: T[]; onOpen: (s: T) => void; body?: (s: T) => ReactNode; label: string }) {
  const box = useRef<HTMLDivElement>(null), stops = useRef(new Map<string, HTMLElement>()); const [cols, setCols] = useState(0), [lines, setLines] = useState<Line[]>([]);
  const rows: T[][] = []; for (const s of stages) (rows[s.row] ??= []).push(s); const steps = rows.filter(Boolean); const sig = stages.map((s) => `${s.key}:${s.row}:${s.state ?? ""}:${s.next.map((n) => n.key).join()}`).join("|");
  const draw = useCallback(() => {
    const el = box.current; if (!el) return; const b = el.getBoundingClientRect(); setCols(b.width < 620 ? 1 : Math.max(2, Math.min(4, Math.floor((b.width - 24) / (CARD + GAP))))); if (b.width < 620) return setLines([]);
    const at = (k: string) => { const r = stops.current.get(k)?.getBoundingClientRect(); return r && { l: r.left - b.left, r: r.right - b.left, y: r.top - b.top + r.height / 2, cx: r.left - b.left + r.width / 2, line: Number(stops.current.get(k)!.dataset.line) }; }; const out: Line[] = [];
    for (const s of stages) for (const n of s.next) {
      const x = at(s.key), y = at(n.key), t = stages.find((q) => q.key === n.key); if (!x || !y || !t) continue; const right = y.cx >= x.cx; let d: string;
      if (x.line === y.line) { const a = right ? x.r : x.l, c = right ? y.l : y.r, m = (a + c) / 2; d = `M${a} ${x.y} C${m} ${x.y} ${m} ${y.y} ${c} ${y.y}`; }
      // The turn to the next line runs around the outside, where nothing stands.
      else { const outer = x.cx > b.width / 2, a = outer ? x.r : x.l, c = outer ? y.r : y.l, e = outer ? Math.min(b.width - 3, Math.max(a, c) + 26) : Math.max(3, Math.min(a, c) - 26); d = `M${a} ${x.y} C${e} ${x.y} ${e} ${x.y} ${e} ${(x.y + y.y) / 2} C${e} ${y.y} ${e} ${y.y} ${c} ${y.y}`; }
      const done = s.state === "done" || s.state === "skipped", kind = !s.state ? "flow" : done && t.state === "done" ? "done" : done && t.state && t.state !== "pending" && t.state !== "skipped" ? "flow" : "plain"; out.push({ id: `${s.key}-${n.key}`, d, kind: s.optional && s.state !== "done" && !!s.state ? "soft" : kind });
    }
    setLines(out);
  }, [sig]); // eslint-disable-line react-hooks/exhaustive-deps
  useIso(() => { draw(); const o = new ResizeObserver(() => draw()); if (box.current) { o.observe(box.current); for (const e of stops.current.values()) o.observe(e); } return () => o.disconnect(); }, [draw, cols]);

  const stop = (s: T, line: number, i: number) => { const c = s.state ? STAGE_STATE[s.state].color : s.tone, live = s.state && !["done", "skipped", "pending"].includes(s.state); return (
    <motion.div key={s.key} data-line={line} ref={(e: HTMLDivElement | null) => { if (e) stops.current.set(s.key, e); else stops.current.delete(s.key); }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: Math.min(0.5, i * 0.05), duration: 0.35 }} className="relative min-w-0">
      <button type="button" className="gd-stop p-3.5" data-state={s.state} data-mine={s.mine} style={{ ["--tone" as string]: s.tone, ["--sc" as string]: c }} onClick={() => onOpen(s)} aria-label={`${s.name}${s.state ? `, ${STAGE_STATE[s.state].label}` : ""}. Show what happens here`}>
        <span className="flex items-start gap-3"><span className="relative shrink-0">{live && <span aria-hidden className="gd-beat absolute inset-1 rounded-xl" style={{ background: c }} />}<span className="gd-tile relative size-9"><StageIcon icon={s.icon} className="size-[1.1rem]" /></span></span><span className="min-w-0 flex-1 pt-0.5 text-[0.95rem] font-extrabold leading-tight">{s.name}</span></span>
        {body && <span className="mt-2.5 block">{body(s)}</span>}
      </button>
    </motion.div>); };
  let n = 0;
  if (cols === 1) return <div ref={box} role="group" aria-label={label}><ol className="relative space-y-4 ps-9">
    <span aria-hidden className="absolute inset-y-4 start-[13px] w-[3px] rounded-full bg-(--gd-line)" />
    {steps.map((r, i) => { const past = r.every((s) => s.state === "done" || s.state === "skipped"), now = r.some((s) => s.state && !["done", "skipped", "pending"].includes(s.state)); return <li key={i} className="relative"><span aria-hidden className={cx("absolute -start-9 top-3 grid size-7 place-items-center rounded-full border-[3px] text-xs font-extrabold tabular-nums", past ? "border-(--gd-go)" : now ? "border-(--gd-sig) bg-(--surface-solid)" : "border-(--gd-line) bg-(--surface-solid)")} style={past ? { color: "#fff", background: "#0b7a68" } : undefined}>{i + 1}</span>{r.length > 1 && <p className="mb-1.5 text-xs font-bold muted">At the same time</p>}<div className="space-y-2.5">{r.map((s) => stop(s, 0, n++))}</div></li>; })}</ol></div>;
  const turns: T[][][] = []; if (cols) for (let i = 0; i < steps.length; i += cols) turns.push(steps.slice(i, i + cols));
  return <div ref={box} role="group" aria-label={label} className="relative min-h-40 px-8"><svg className="pointer-events-none absolute inset-0 size-full overflow-visible" aria-hidden>{lines.map((l) => <g key={l.id}><path d={l.d} className={cx("gd-link", l.kind === "done" && "done", l.kind === "soft" && "soft")} />{l.kind === "flow" && <path d={l.d} className="gd-flow" />}</g>)}</svg>
    <div className="relative space-y-10">{turns.map((t, line) => <div key={line} className="grid items-center" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, columnGap: GAP }}>{t.map((r, i) => <div key={i} className="space-y-4" style={{ gridColumn: line % 2 ? cols - i : i + 1, gridRow: 1 }}>{r.map((s) => stop(s, line, n++))}</div>)}</div>)}</div></div>;
}
