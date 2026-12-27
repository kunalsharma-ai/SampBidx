"use client";
import { useMemo, useState, type ReactNode } from "react";
import { Reorder, motion } from "motion/react";
import { ArrowDown, ArrowUp, Eye, EyeOff, GripVertical, LayoutDashboard, Lightbulb, RotateCcw } from "lucide-react";
import Link from "next/link";
import { Button, Modal, errorText, useToast } from "@/components/ui";
import { put } from "@/lib/api";
import { useMe } from "@/lib/hooks";
import { useControls } from "@/lib/controls";
import { cx } from "@/lib/format";
import { InfoTip } from "@/components/ui/InfoTip";
import { PAGE_HELP, type DashboardArrangement, type DashboardLayout, type WidgetSpan } from "@sampbidx/core";

export interface Widget { id: string; title: string; span: WidgetSpan; node: ReactNode }
const UNITS: Record<WidgetSpan, number> = { third: 2, half: 3, wide: 4, full: 6 };
/* Written out, so that the style sheet contains every width */
const COL = ["", "", "@3xl:col-span-2", "@3xl:col-span-3", "@3xl:col-span-4", "@3xl:col-span-5", "@3xl:col-span-6"];
/* In between, on a tablet: two columns */
const PAIR = ["", "@xl:col-span-1", "@xl:col-span-2"];
const WIDTHS: [WidgetSpan, string, string][] = [["third", "⅓", "One third"], ["half", "½", "Half"], ["wide", "⅔", "Two thirds"], ["full", "1", "Full width"]];
const SHAPES: { key: DashboardArrangement; name: string; text: string; draw: ReactNode }[] = [
  { key: "signature", name: "Signature", text: "The layout made for your role", draw: <span className="grid h-12 grid-cols-6 grid-rows-2 gap-1"><i className="col-span-4" /><i className="col-span-2" /><i className="col-span-2" /><i className="col-span-4" /></span> },
  { key: "columns", name: "Main and side", text: "Work in the middle, short lists beside it", draw: <span className="grid h-12 grid-cols-3 grid-rows-3 gap-1"><i className="col-span-2 row-span-2" /><i /><i /><i className="col-span-2" /><i /></span> },
  { key: "focus", name: "Focus", text: "One calm column, one thing at a time", draw: <span className="mx-auto grid h-12 w-2/3 grid-rows-3 gap-1"><i /><i /><i /></span> },
];

/** Fills every row: what stays empty at the end of a row goes to its last widget, so no holes appear when something is hidden. */
export function packRows(units: number[], width = 6): number[] {
  const out: number[] = []; let row = 0, start = 0;
  const close = (end: number) => { if (row && row < width) out[end] += width - row; row = 0; start = end + 1; };
  units.forEach((u, i) => { if (row + u > width) close(i - 1); out.push(u); row += u; if (row === width) { row = 0; start = i + 1; } });
  if (start < units.length) close(units.length - 1);
  return out;
}

/** The widgets of a dashboard in the person's own order, width and arrangement. It only shows what the page passes in, so a saved layout can never bring back a widget the person has no right to. */
export function WidgetBoard({ level, widgets: given, base = "signature", lead }: { level: string; widgets: Widget[]; /** What "Signature" means for this role */ base?: DashboardArrangement; /** Stands left of the customise button */ lead?: ReactNode }) {
  const { data: me, mutate } = useMe();
  const toast = useToast(); const rules = useControls()?.widgets;
  // Parts the Console Admin switched off are not there at all; others may have another name
  const widgets = useMemo(() => { const of = (id: string) => rules?.[`${level.charAt(0).toUpperCase()}${level.slice(1)}Home.${id}`]; return given.filter((w) => of(w.id)?.state !== "off").map((w) => ({ ...w, title: of(w.id)?.label ?? w.title })); }, [given, rules, level]);
  const saved = me?.preferences.dashboard?.[level];
  const ordered = useMemo(() => {
    const ids = widgets.map((w) => w.id);
    const order = [...(saved?.order ?? []).filter((id) => ids.includes(id)), ...ids.filter((id) => !(saved?.order ?? []).includes(id))];
    return order.map((id) => { const w = widgets.find((x) => x.id === id)!; return { ...w, span: saved?.spans?.[id] ?? w.span }; });
  }, [widgets, saved]);
  const hidden = new Set(saved?.hidden ?? []);
  const [draft, setDraft] = useState<Required<DashboardLayout> | null>(null); const [busy, setBusy] = useState(false);
  const save = async (layout: DashboardLayout | null) => {
    if (!me) return;
    const dashboard = { ...(me.preferences.dashboard ?? {}) };
    // Widgets that are not shown at the moment, for example without the right to them, keep their saved place and state.
    const gone = (saved?.order ?? []).filter((id) => !widgets.some((w) => w.id === id));
    if (layout) dashboard[level] = { ...layout, order: [...layout.order, ...gone] }; else delete dashboard[level];
    setBusy(true);
    try { await put("/auth/preferences", { ...me.preferences, dashboard }); await mutate(); setDraft(null); toast({ tone: "ok", text: layout ? "Layout saved" : "Default layout restored" }); }
    catch (e) { toast({ tone: "bad", text: errorText(e) }); } finally { setBusy(false); }
  };
  const own = (id: string) => widgets.find((w) => w.id === id);
  const move = (id: string, by: number) => { if (!draft) return; const o = [...draft.order]; const i = o.indexOf(id); const j = i + by; if (j < 0 || j >= o.length) return; [o[i], o[j]] = [o[j], o[i]]; setDraft({ ...draft, order: o }); };
  const shown = ordered.filter((w) => !hidden.has(w.id)); const shape = saved?.arrangement && saved.arrangement !== "signature" ? saved.arrangement : base;
  const cell = (w: Widget, className?: string) => <motion.div key={w.id} layout="position" transition={{ duration: 0.25 }} data-widget={w.id} className={cx("min-w-0", className)}>{w.node}</motion.div>;
  const grid = (list: Widget[], key: string) => { const units = packRows(list.map((w) => UNITS[w.span])); const pairs = packRows(list.map((w) => (UNITS[w.span] > 3 ? 2 : 1)), 2); return <div key={key} className="grid grid-cols-1 gap-5 @xl:grid-cols-2 @3xl:grid-cols-6">{list.map((w, i) => cell(w, cx(PAIR[pairs[i]], COL[units[i]])))}</div>; };
  /** Full widgets stand across the page. Between them, narrow ones go to the side column. */
  const columns = () => {
    const parts: Widget[][] = []; for (const w of shown) { const last = parts[parts.length - 1]; if (w.span === "full" || !last || last[0].span === "full") parts.push([w]); else last.push(w); }
    return parts.map((p, n) => {
      const side = p.filter((w) => w.span === "third"); const main = p.filter((w) => w.span !== "third");
      if (!side.length || !main.length) return grid(p, `p${n}`);
      return <div key={`p${n}`} className="grid grid-cols-1 items-start gap-5 @xl:grid-cols-2 @3xl:grid-cols-[minmax(0,1fr)_300px] @7xl:grid-cols-[minmax(0,1fr)_380px]"><div className="grid min-w-0 grid-cols-1 gap-5">{main.map((w) => cell(w))}</div><div className="grid min-w-0 grid-cols-1 gap-5">{side.map((w) => cell(w))}</div></div>;
    });
  };
  return (
    <div className="space-y-5" data-arrangement={saved?.arrangement ?? "signature"}>
      <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex min-w-0 flex-wrap items-center gap-2">{lead}</div><div className="ms-auto flex items-center gap-2"><InfoTip entry={PAGE_HELP[level === "console" ? "console" : ""] ?? PAGE_HELP[""]} /><Button size="sm" variant="outline" icon={<LayoutDashboard className="size-4" />} onClick={() => setDraft({ order: ordered.map((w) => w.id), hidden: [...hidden], arrangement: saved?.arrangement ?? "signature", spans: { ...(saved?.spans ?? {}) } })}>Customise dashboard</Button></div></div>
      {/* Measured by the room beside the menu, not by the window, so an open menu never squeezes the columns */}
      <div className="@container space-y-5">{!shown.length ? <div className="card p-8 text-center text-sm muted">Every widget is hidden. Choose Customise dashboard to bring them back.</div>
        : shape === "focus" ? <div className="mx-auto grid max-w-4xl grid-cols-1 gap-5">{shown.map((w) => cell(w))}</div> : shape === "columns" ? columns() : grid(shown, "g")}</div>
      {draft && (
        <Modal open wide onClose={() => setDraft(null)} title="Customise dashboard" footer={<><Button variant="ghost" disabled={busy} icon={<RotateCcw className="size-4" />} onClick={() => save(null)}>Reset to default</Button><Button loading={busy} onClick={() => save(draft)}>Save layout</Button></>}>
          <p className="mb-3 text-sm font-bold">Arrangement</p>
          <div className="mb-5 grid gap-2 sm:grid-cols-3">{SHAPES.map((x) => <button key={x.key} type="button" aria-pressed={draft.arrangement === x.key} onClick={() => setDraft({ ...draft, arrangement: x.key })} className="arrange-card">{x.draw}<span className="mt-2 block text-sm font-bold">{x.name}</span><span className="block text-xs muted">{x.text}</span></button>)}</div>
          <p className="text-sm font-bold">Widgets</p>
          <p className="mb-3 mt-1 text-sm muted">Drag a widget or use the arrows to move it, choose its width, and use the eye to show or hide it. Colours and light or dark mode are under the palette button at the top. Your layout is saved to your account.</p>
          <Reorder.Group axis="y" values={draft.order} onReorder={(order) => setDraft({ ...draft, order })} className="space-y-2">
            {draft.order.map((id, i) => {
              const off = draft.hidden.includes(id); const w = own(id); if (!w) return null; const span = draft.spans[id] ?? w.span;
              return (
                <Reorder.Item key={id} value={id} className="flex cursor-grab flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border bg-(--surface-solid) px-3 py-2 text-sm active:cursor-grabbing">
                  <GripVertical className="size-4 shrink-0 muted" aria-hidden />
                  <span className={cx("min-w-32 flex-1 font-semibold", off && "muted line-through")}>{w.title}</span>
                  <span className={cx("width-pick", draft.arrangement === "focus" && "invisible")} role="group" aria-label={`Width of ${w.title}`}>{WIDTHS.map(([k, short, name]) => <button key={k} type="button" title={name} aria-label={name} aria-pressed={span === k} onClick={() => setDraft({ ...draft, spans: { ...draft.spans, [id]: k } })}>{short}</button>)}</span>
                  <span className="flex items-center">
                    <button type="button" aria-label="Move up" disabled={!i} onClick={() => move(id, -1)} className="rounded-lg p-1.5 hover:bg-(--surface-2) disabled:opacity-30"><ArrowUp className="size-4" /></button>
                    <button type="button" aria-label="Move down" disabled={i === draft.order.length - 1} onClick={() => move(id, 1)} className="rounded-lg p-1.5 hover:bg-(--surface-2) disabled:opacity-30"><ArrowDown className="size-4" /></button>
                    <button type="button" aria-label={off ? "Show" : "Hide"} aria-pressed={!off} onClick={() => setDraft({ ...draft, hidden: off ? draft.hidden.filter((x) => x !== id) : [...draft.hidden, id] })} className="rounded-lg p-1.5 hover:bg-(--surface-2)">{off ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button>
                  </span>
                </Reorder.Item>
              );
            })}
          </Reorder.Group>
        </Modal>
      )}
    </div>
  );
}

export interface Rec { text: string; href?: string; tone: "bad" | "warn" | "info" }
/** Next steps worked out from the dashboard figures by fixed rules (no AI service). */
export function Recommendations({ items }: { items: Rec[] }) {
  return (
    <div className="card @container h-full p-5">
      <h3 className="panel-title mb-3">Recommended next steps<Lightbulb className="ms-auto size-4 text-(--accent)" aria-hidden /></h3>
      {items.length ? <ul className={cx("grid gap-2", items.length > 1 && "@2xl:grid-cols-2")}>{items.map((r, i) => (
        <li key={i} className={cx("rounded-xl border-s-4 bg-(--surface-2) px-3 py-2 text-sm", r.tone === "bad" ? "border-(--bad)" : r.tone === "warn" ? "border-(--warn)" : "border-(--accent)")}>
          {r.href ? <Link href={r.href} className="hover:underline">{r.text}</Link> : r.text}
        </li>
      ))}</ul> : <p className="text-sm muted">Nothing needs attention right now.</p>}
      <p className="mt-3 text-xs muted">Worked out from your figures by fixed rules.</p>
    </div>
  );
}

/** The rules behind "Recommended next steps". */
export function recommend(d: { bids: { awaitingApproval: number; drafts: number }; rfqs: { new: number }; deadlines: { kind?: string; dueAt: string; ref: string; title?: string; id?: string }[]; converted?: { pipeline: { missing: string[] } } | null }, base: string, approver = true): Rec[] {
  const out: Rec[] = [];
  const soon = d.deadlines.filter((x) => new Date(x.dueAt).getTime() - Date.now() < 48 * 3600_000);
  if (soon.length) out.push({ text: `${soon.length} deadline(s) in the next 48 hours, starting with ${soon[0].ref}.`, href: `${base}/bids`, tone: "bad" });
  if (d.bids.awaitingApproval) out.push({ text: `${d.bids.awaitingApproval} bid(s) are waiting for approval.`, href: approver ? `${base}/approvals` : `${base}/bids`, tone: "warn" });
  if (d.rfqs.new) out.push({ text: `${d.rfqs.new} new request(s) have not been picked up yet.`, href: `${base}/rfqs`, tone: "warn" });
  if (d.bids.drafts > 3) out.push({ text: `${d.bids.drafts} bids are still drafts. Close the ones you will not quote.`, href: `${base}/bids`, tone: "info" });
  if (d.converted?.pipeline.missing.length) out.push({ text: `Add exchange rates for ${d.converted.pipeline.missing.join(", ")} so totals can be added up.`, href: `${base}/settings/currency`, tone: "info" });
  return out;
}
