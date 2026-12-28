"use client";
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { Reorder, useDragControls } from "motion/react";
import { ArrowDown, ArrowUp, Check, GripVertical, RotateCcw, X, type LucideIcon } from "lucide-react";
import { arrangeKeys, type MenuArrangement } from "@sampbidx/core";
import { useToast } from "@/components/ui";
import { put } from "@/lib/api";
import { cx } from "@/lib/format";
import { useMe } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import type { MenuSection } from "./menu";

/** The sections in the order this person chose. Only the order changes; what is in the list was decided before. */
export function arrangeMenu(sections: MenuSection[], saved?: MenuArrangement | null): MenuSection[] {
  if (!saved) return sections;
  // An entry that moved to another section since keeps its place among the entries that moved with it
  const every = Object.values(saved.entries).flat();
  return arrangeKeys(sections.map((s) => s.key), saved.sections).map((k) => {
    const s = sections.find((x) => x.key === k)!; const own = [...(saved.entries[k] ?? []), ...every].filter((e) => s.entries.some((x) => x.key === e));
    return own.length ? { ...s, entries: arrangeKeys(s.entries.map((e) => e.key), own).map((e) => s.entries.find((x) => x.key === e)!) } : s;
  });
}

interface RowProps { id: string; text: string; icon: LucideIcon; index: number; count: number; big?: boolean; style?: CSSProperties; move: (id: string, to: number) => void }

function Row({ id, text, icon: Icon, index, count, big, style, move }: RowProps) {
  const t = useT(); const controls = useDragControls();
  const key = (e: KeyboardEvent) => { const by = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0; if (by) { e.preventDefault(); move(id, index + by); } };
  const step = (by: number, label: string, icon: ReactNode) => { const end = index + by < 0 || index + by >= count; return <button type="button" className="arr-step" aria-label={`${label}: ${text}`} title={label} aria-disabled={end || undefined} onClick={() => !end && move(id, index + by)}>{icon}</button>; };
  return (
    <Reorder.Item as="li" value={id} dragListener={false} dragControls={controls} className={cx("arr-row", big && "arr-big")} style={style} whileDrag={{ scale: 1.03, zIndex: 5 }} data-arrange={id}>
      <button type="button" className="arr-grip" aria-label={`${text}. ${t("side.drag")}`} title={t("side.drag")} onPointerDown={(e) => controls.start(e)} onKeyDown={key} data-grip={id}><GripVertical className="size-4" /></button>
      <span className={big ? "side-tile" : "side-dot"}><Icon className={big ? "size-[18px]" : "size-4"} /></span>
      <span className="min-w-0 flex-1 leading-snug">{text}</span>
      {step(-1, t("side.up"), <ArrowUp className="size-3.5" />)}{step(1, t("side.down"), <ArrowDown className="size-3.5" />)}
    </Reorder.Item>
  );
}

function Rows({ rows, label, big, change }: { rows: { id: string; text: string; icon: LucideIcon; style?: CSSProperties }[]; label: string; big?: boolean; change: (ids: string[]) => void }) {
  const t = useT(); const ids = rows.map((r) => r.id); const [said, setSaid] = useState("");
  const move = (id: string, to: number) => {
    if (to < 0 || to >= ids.length) return; const next = ids.filter((x) => x !== id); next.splice(to, 0, id); change(next);
    setSaid(`${rows.find((r) => r.id === id)!.text}: ${t("side.moved")} ${to + 1} / ${ids.length}`);
  };
  return <><Reorder.Group as="ul" axis="y" values={ids} onReorder={change} className="space-y-1.5" aria-label={label}>{rows.map((r, i) => <Row key={r.id} {...r} index={i} count={rows.length} big={big} move={move} />)}</Reorder.Group><span className="sr-only" aria-live="polite">{said}</span></>;
}

/** Takes the place of the menu while its order is being changed. Nothing is kept until Save. */
export function MenuArrange({ sections, usual, tone, onDone }: { sections: MenuSection[]; /** The order everybody starts with */ usual: MenuSection[]; tone: (s: MenuSection) => CSSProperties; onDone: () => void }) {
  const t = useT(); const toast = useToast(); const { mutate } = useMe(); const box = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState(sections); const [tab, setTab] = useState<"sections" | "entries">("sections"); const [busy, setBusy] = useState(false);
  useEffect(() => { box.current?.focus(); }, []);
  const same = (a: MenuSection[], b: MenuSection[]) => JSON.stringify(a.map((s) => [s.key, s.entries.map((e) => e.key)])) === JSON.stringify(b.map((s) => [s.key, s.entries.map((e) => e.key)]));
  const isUsual = same(draft, usual);
  const save = async () => {
    if (same(draft, sections)) return onDone();
    setBusy(true);
    try {
      const entries = Object.fromEntries(draft.filter((s) => !same([s], usual.filter((u) => u.key === s.key))).map((s) => [s.key, s.entries.map((e) => e.key)]));
      await put("/auth/preferences/menu", { menu: isUsual ? null : { sections: draft.map((s) => s.key), entries } });
      await mutate(); toast({ tone: "ok", text: t("side.saved") }); onDone();
    } catch { toast({ tone: "bad", text: t("side.failed") }); setBusy(false); }
  };
  return (
    <div ref={box} tabIndex={-1} role="group" aria-label={t("side.arrange")} className="arr flex min-h-0 flex-1 flex-col outline-none" onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onDone(); } }}>
      <div className="px-4 pb-3">
        <h2 className="text-base font-extrabold text-(--side-ink)">{t("side.arrange")}</h2>
        <p className="mt-1 text-xs leading-relaxed">{t("side.hint")}</p>
        <div className="arr-tabs mt-3" role="group">{(["sections", "entries"] as const).map((k) => <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)}>{t(`side.${k}`)}</button>)}</div>
      </div>
      <div className="side-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 pb-4 pt-1">
        {tab === "sections" ? <Rows big label={t("side.sections")} rows={draft.map((s) => ({ id: s.key, text: s.text, icon: s.icon, style: tone(s) }))} change={(ids) => setDraft(ids.map((id) => draft.find((s) => s.key === id)!))} />
          : draft.map((s) => { const Icon = s.icon; return (
            <section key={s.key} style={tone(s)} className="mb-5">
              <h3 className="mb-2 flex items-center gap-2 text-sm font-bold text-(--side-ink)"><Icon className="size-4 text-(--c1)" />{s.text}</h3>
              <Rows label={s.text} rows={s.entries.map((e) => ({ id: e.key, text: e.text, icon: e.icon }))} change={(ids) => setDraft((d) => d.map((x) => (x.key === s.key ? { ...x, entries: ids.map((id) => x.entries.find((e) => e.key === id)!) } : x)))} />
            </section>); })}
      </div>
      <div className="side-foot space-y-2 px-4 py-3">
        <div className="flex gap-2">
          <button type="button" className="arr-btn arr-main flex-1" disabled={busy} onClick={save}><Check className="size-4" />{t("side.save")}</button>
          <button type="button" className="arr-btn flex-1" disabled={busy} onClick={onDone}><X className="size-4" />{t("side.cancel")}</button>
        </div>
        <button type="button" className="arr-btn w-full" disabled={busy || isUsual} onClick={() => setDraft(usual)}><RotateCcw className="size-4" />{t("side.reset")}</button>
      </div>
    </div>
  );
}
