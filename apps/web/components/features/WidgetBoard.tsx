"use client";
import { useMemo, useState, type ReactNode } from "react";
import { Reorder, motion } from "motion/react";
import { Eye, EyeOff, GripVertical, LayoutDashboard, Lightbulb, RotateCcw } from "lucide-react";
import Link from "next/link";
import { Button, Modal, errorText, useToast } from "@/components/ui";
import { put } from "@/lib/api";
import { useMe } from "@/lib/hooks";
import { cx } from "@/lib/format";
import { InfoTip } from "@/components/ui/InfoTip";
import { PAGE_HELP } from "@sampbidx/core";

export interface Widget { id: string; title: string; span: "full" | "wide" | "half" | "third"; node: ReactNode }
const SPAN = { full: "lg:col-span-6", wide: "lg:col-span-4", half: "lg:col-span-3", third: "lg:col-span-2" } as const;

/** Dashboard widgets in the person's saved order, with a drag-and-drop layout editor (spec 11). */
export function WidgetBoard({ level, widgets }: { level: string; widgets: Widget[] }) {
  const { data: me, mutate } = useMe();
  const toast = useToast();
  const saved = me?.preferences.dashboard?.[level];
  const ordered = useMemo(() => {
    const ids = widgets.map((w) => w.id);
    const order = [...(saved?.order ?? []).filter((id) => ids.includes(id)), ...ids.filter((id) => !(saved?.order ?? []).includes(id))];
    return order.map((id) => widgets.find((w) => w.id === id)!);
  }, [widgets, saved]);
  const hidden = new Set(saved?.hidden ?? []);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<{ order: string[]; hidden: string[] }>({ order: [], hidden: [] });
  const open = () => { setDraft({ order: ordered.map((w) => w.id), hidden: [...hidden] }); setEditing(true); };
  const save = async (layout: { order: string[]; hidden: string[] } | null) => {
    if (!me) return;
    const dashboard = { ...(me.preferences.dashboard ?? {}) };
    if (layout) dashboard[level] = layout; else delete dashboard[level];
    try { await put("/auth/preferences", { ...me.preferences, dashboard }); await mutate(); setEditing(false); toast({ tone: "ok", text: layout ? "Layout saved" : "Default layout restored" }); }
    catch (e) { toast({ tone: "bad", text: errorText(e) }); }
  };
  const title = (id: string) => widgets.find((w) => w.id === id)?.title ?? id;
  return (
    <>
      <div className="flex items-center justify-end gap-2"><InfoTip entry={PAGE_HELP[""]} /><Button size="sm" variant="ghost" icon={<LayoutDashboard className="size-4" />} onClick={open}>Customise dashboard</Button></div>
      <div className="grid gap-5 lg:grid-cols-6">
        {ordered.filter((w) => !hidden.has(w.id)).map((w) => <motion.div key={w.id} layout transition={{ duration: 0.25 }} className={cx("min-w-0", SPAN[w.span])}>{w.node}</motion.div>)}
      </div>
      {editing && (
        <Modal open onClose={() => setEditing(false)} title="Customise dashboard" footer={<><Button variant="ghost" icon={<RotateCcw className="size-4" />} onClick={() => save(null)}>Reset to default</Button><Button onClick={() => save(draft)}>Save layout</Button></>}>
          <p className="mb-3 text-sm muted">Drag widgets to change their order. Use the eye to show or hide a widget. Your layout is saved to your account.</p>
          <Reorder.Group axis="y" values={draft.order} onReorder={(order) => setDraft({ ...draft, order })} className="space-y-2">
            {draft.order.map((id) => {
              const off = draft.hidden.includes(id);
              return (
                <Reorder.Item key={id} value={id} className={cx("flex cursor-grab items-center gap-3 rounded-xl border bg-(--surface) px-3 py-2.5 text-sm active:cursor-grabbing", off && "opacity-50")}>
                  <GripVertical className="size-4 muted" />
                  <span className="flex-1 font-semibold">{title(id)}</span>
                  <button type="button" aria-label={off ? "Show" : "Hide"} onClick={() => setDraft({ ...draft, hidden: off ? draft.hidden.filter((x) => x !== id) : [...draft.hidden, id] })} className="rounded-lg p-1.5 hover:bg-(--surface-2)">{off ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button>
                </Reorder.Item>
              );
            })}
          </Reorder.Group>
        </Modal>
      )}
    </>
  );
}

export interface Rec { text: string; href?: string; tone: "bad" | "warn" | "info" }
/** Next steps worked out from the dashboard figures by fixed rules (no AI service). */
export function Recommendations({ items }: { items: Rec[] }) {
  return (
    <div className="card h-full p-5">
      <div className="mb-3 flex items-center gap-2 font-bold"><Lightbulb className="size-4 text-(--accent)" />Recommended next steps</div>
      {items.length ? <ul className="space-y-2">{items.map((r, i) => (
        <li key={i} className={cx("rounded-xl border-s-4 bg-(--surface-2) px-3 py-2 text-sm", r.tone === "bad" ? "border-(--bad)" : r.tone === "warn" ? "border-(--warn)" : "border-(--accent)")}>
          {r.href ? <Link href={r.href} className="hover:underline">{r.text}</Link> : r.text}
        </li>
      ))}</ul> : <p className="text-sm muted">Nothing needs attention right now.</p>}
      <p className="mt-3 text-xs muted">Worked out from your figures by fixed rules.</p>
    </div>
  );
}

/** The rules behind "Recommended next steps". */
export function recommend(d: { bids: { awaitingApproval: number; drafts: number }; rfqs: { new: number }; deadlines: { kind?: string; dueAt: string; ref: string; title?: string; id?: string }[]; converted?: { pipeline: { missing: string[] } } | null }, base: string): Rec[] {
  const out: Rec[] = [];
  const soon = d.deadlines.filter((x) => new Date(x.dueAt).getTime() - Date.now() < 48 * 3600_000);
  if (soon.length) out.push({ text: `${soon.length} deadline(s) in the next 48 hours, starting with ${soon[0].ref}.`, href: `${base}/bids`, tone: "bad" });
  if (d.bids.awaitingApproval) out.push({ text: `${d.bids.awaitingApproval} bid(s) are waiting for approval.`, href: base === "/exec" ? `${base}/bids` : `${base}/approvals`, tone: "warn" });
  if (d.rfqs.new) out.push({ text: `${d.rfqs.new} new RFQ(s) have not been picked up yet.`, href: `${base}/rfqs`, tone: "warn" });
  if (d.bids.drafts > 3) out.push({ text: `${d.bids.drafts} bids are still drafts. Close the ones you will not quote.`, href: `${base}/bids`, tone: "info" });
  if (base === "/super" && d.converted?.pipeline.missing.length) out.push({ text: `Add exchange rates for ${d.converted.pipeline.missing.join(", ")} so totals can be added up.`, href: `${base}/settings/currency`, tone: "info" });
  return out;
}
