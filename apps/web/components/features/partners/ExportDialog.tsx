"use client";
import { useMemo, useState } from "react";
import { motion } from "motion/react";
import { Check, Download, FileSpreadsheet, FileText, FileType2, RotateCcw } from "lucide-react";
import { type PartnerColumn } from "@sampbidx/core";
import { Button, Modal, Skeleton, ToggleRow, errorText, useToast } from "@/components/ui";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { cx, numLocale } from "@/lib/format";
import type { Q, SetQ } from "../desk/kit";
import type { Page } from "../ops/bits";
import { FilterFields, filterQuery, useChoices } from "./filters";
import type { Side } from "./look";

const FORMATS = [["xlsx", "Excel", "One table, ready to filter", FileSpreadsheet, "#15803d"], ["csv", "CSV", "For other programs", FileType2, "#0284c7"], ["pdf", "PDF", "To read and to share", FileText, "#dc2626"]] as const;
type Format = (typeof FORMATS)[number][0];
/** Saves a file the server makes, and says what is wrong when it cannot. */
export async function saveFile(path: string, fallback: string) {
  const r = await fetch(`/api${path}`, { credentials: "same-origin" }); if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { message?: string }).message ?? "The file could not be made");
  const name = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(r.headers.get("content-disposition") ?? "")?.[1]; const a = document.createElement("a"); a.href = URL.createObjectURL(await r.blob()); a.download = name ? decodeURIComponent(name) : fallback; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export function useExportRight(side: Side) { const { data: me } = useMe(); return canUse(me, side) && canUse(me, side === "clients" ? "client_export" : "vendor_export"); }
/** The button above a list. The dialog starts with the filters of the list. */
export function ExportButton({ side, q = {}, label = "Export", variant = "outline" }: { side: Side; q?: Q; label?: string; variant?: "outline" | "soft" }) {
  const [open, setOpen] = useState(false); const may = useExportRight(side); if (!may) return null;
  return <><Button variant={variant} icon={<Download className="size-4" />} onClick={() => setOpen(true)}>{label}</Button>{open && <ExportDialog side={side} start={q} onClose={() => setOpen(false)} />}</>;
}
export function ExportDialog({ side, start, onClose }: { side: Side; start: Q; onClose: () => void }) {
  const { data: me } = useMe(); const { data: c } = useChoices(side); const { data: d, error } = useApi<{ columns: PartnerColumn[]; pdfColumns: number; history: boolean }>(`/partners/${side}/export/columns`, { revalidateOnFocus: false }); const toast = useToast();
  const [q, setQ] = useState<Q>(start); const [format, setFormat] = useState<Format>("xlsx"); const [cols, setCols] = useState<string[] | null>(null); const [history, setHistory] = useState(false); const [more, setMore] = useState(!!Object.keys(start).filter((k) => !["group", "q"].includes(k)).length); const [busy, setBusy] = useState("");
  const set: SetQ = (n) => setQ((p) => Object.fromEntries(Object.entries({ ...p, ...n }).filter(([, v]) => v)) as Q); const base = useMemo(() => (d?.columns ?? []).filter((x) => x.on).map((x) => x.k), [d]); const on = cols ?? base;
  const { data: n } = useApi<Page<unknown>>(c?.sees ? `/partners/${side}/list?${filterQuery(q, { pageSize: "1" })}` : null); const many = format === "pdf" && !!d && on.length > d.pdfColumns; const word = side === "clients" ? "clients" : "vendors";
  const flip = (k: string) => setCols(on.includes(k) ? on.filter((x) => x !== k) : (d?.columns ?? []).map((x) => x.k).filter((x) => x === k || on.includes(x)));
  const get = async (key: string, path: string, name: string) => { setBusy(key); try { await saveFile(path, name); toast({ tone: "ok", text: "The file is ready" }); if (key === "go") onClose(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(""); };
  const sorts = start.sort ? { sort: start.sort, ...(start.dir ? { dir: start.dir } : {}) } : {}; const go = () => get("go", `/partners/${side}/export/file?${filterQuery(q, { format, columns: on.join(","), ...(history && format !== "csv" ? { history: "1" } : {}), ...sorts })}`, `${word}.${format}`);
  return (
    <Modal open wide onClose={onClose} title={side === "clients" ? "Export clients" : "Export vendors"} text="Choose who, which columns and the kind of file." icon={Download} tone={side === "clients" ? "#4338ca" : "#0f766e"} footer={<><span className="me-auto self-center text-sm">{n && <><b className="tabular-nums">{n.total.toLocaleString(numLocale())}</b> <span className="muted">records</span></>}</span><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy === "go"} disabled={!d || !on.length || many || n?.total === 0} icon={<Download className="size-4" />} onClick={go}>Export</Button></>}>
      {error && !d ? <p className="text-sm">{errorText(error)}</p> : !d || !c ? <div className="space-y-4"><Skeleton className="h-32" /><Skeleton className="h-48" /></div> : <div className="space-y-6">
        <section><h3 className="mb-2 text-sm font-extrabold">Which list</h3><div role="radiogroup" className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{[{ key: "", label: side === "clients" ? "All clients" : "All vendors", text: "The complete list", count: c.total }, ...c.groups].map((g) => <button key={g.key} type="button" role="radio" aria-checked={(q.group ?? "") === g.key} title={g.text} onClick={() => set({ group: g.key || undefined })} className={cx("flex items-center gap-2 rounded-xl border px-3 py-2 text-start text-sm font-semibold transition hover:border-(--accent)", (q.group ?? "") === g.key && "border-(--accent) bg-[color-mix(in_oklab,var(--accent)_9%,transparent)] ring-1 ring-(--accent)")}><span className="min-w-0 flex-1">{g.label}</span><span className="text-xs tabular-nums muted">{g.count.toLocaleString(numLocale())}</span></button>)}</div></section>
        <section><button type="button" aria-expanded={more} onClick={() => setMore(!more)} className="text-sm font-extrabold text-(--accent) hover:underline">{more ? "Hide the filters" : "Narrow it down: class, owner, place, category or dates"}</button>{more && <div className="mt-3 rounded-2xl border p-4"><FilterFields side={side} q={q} set={set} c={c} /></div>}</section>
        <section><h3 className="mb-2 text-sm font-extrabold">Kind of file</h3><div role="radiogroup" className="grid gap-2 sm:grid-cols-3">{FORMATS.map(([k, l, t, Icon, tone]) => <button key={k} type="button" role="radio" aria-checked={format === k} onClick={() => setFormat(k)} style={{ "--pick": tone } as React.CSSProperties} className={cx("flex items-center gap-3 rounded-2xl border p-3 text-start transition hover:border-(--pick)", format === k && "border-(--pick) ring-1 ring-(--pick)")}><span className={cx("grid size-10 place-items-center rounded-xl", format === k ? "pick-solid" : "pick-tile")}><Icon className="size-5" /></span><span><b className="block text-sm">{l}</b><span className="text-xs muted">{t}</span></span></button>)}</div>
          {d.history && format !== "csv" && <div className="mt-3"><ToggleRow checked={history} onChange={setHistory} label={side === "clients" ? "Add the complete bidding history" : "Add every request with its answer"} /></div>}</section>
        <section><div className="mb-2 flex flex-wrap items-center gap-2"><h3 className="text-sm font-extrabold">Columns</h3><span className="text-xs tabular-nums muted">{on.length}/{d.columns.length}</span><span className="ms-auto flex gap-1"><Button size="sm" variant="ghost" onClick={() => setCols(d.columns.map((x) => x.k))}>Every column</Button><Button size="sm" variant="ghost" icon={<RotateCcw className="size-3.5" />} onClick={() => setCols(null)}>Usual columns</Button></span></div>
          <div className="flex flex-wrap gap-1.5">{d.columns.map((x) => { const y = on.includes(x.k); return <button key={x.k} type="button" aria-pressed={y} onClick={() => flip(x.k)} className={cx("inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition", y ? "border-(--accent) bg-[color-mix(in_oklab,var(--accent)_12%,transparent)]" : "muted hover:border-(--accent)")}>{y && <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }}><Check className="size-3" strokeWidth={3} /></motion.span>}<span>{x.label}</span></button>; })}</div>
          {many && <p role="alert" className="mt-3 text-sm font-semibold text-(--bad)"><span>A page has room for</span> {d.pdfColumns} <span>columns. Choose fewer, or use Excel.</span></p>}
          {!c.money && <p className="mt-3 text-xs muted">Amounts are only offered to people who may see them.</p>}</section>
        {side === "vendors" && canUse(me, "vendor_dashboard") && <section className="rounded-2xl border border-dashed p-4 text-sm"><b>Vendor list in the layout of the import</b><p className="mt-0.5 muted">Every detail of the vendors. Change it in Excel and import it again to update them.</p><Button size="sm" variant="soft" className="mt-3" loading={busy === "db"} icon={<FileSpreadsheet className="size-4" />} onClick={() => get("db", "/desk/vendors/export?report=database&format=xlsx", "vendors.xlsx")}>Download the layout</Button></section>}
      </div>}
    </Modal>
  );
}
