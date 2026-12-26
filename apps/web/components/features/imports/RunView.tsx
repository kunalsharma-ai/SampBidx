"use client";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { motion } from "motion/react";
import { CheckCircle2, Database, Download, FileUp, ShieldAlert } from "lucide-react";
import { AnimatedNumber, Button, Empty, Skeleton, errorText } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import { cx, fmtDateTime, numLocale } from "@/lib/format";
import { Confetti, Ring } from "../clients/bits";
import { KIND_LOOK, count, grad, homeOf, type ImportRun } from "./bits";

/** One import from start to end: how far it is, and what became of every row. It can be opened again at any time. */
export function RunView({ id, onDone, onAgain, home }: { id: string; onDone?: () => unknown; onAgain?: () => void; home?: string }) {
  const { data: r, error } = useApi<ImportRun>(`/imports/runs/${id}`, { refreshInterval: (d) => (!d || d.status === "RUNNING" ? 700 : 0), dedupingInterval: 300, keepPreviousData: false }); const told = useRef(false); const watched = useRef(false);
  useEffect(() => { if (r?.status === "RUNNING") watched.current = true; if (r?.status === "DONE" && !told.current) { told.current = true; void onDone?.(); } }, [r?.status]); // eslint-disable-line react-hooks/exhaustive-deps
  if (error && !r) return <div className="card"><Empty icon={<ShieldAlert className="size-6" />} title="Import not found" text={errorText(error)} /></div>;
  if (!r) return <Skeleton className="h-80" />;
  const look = KIND_LOOK[r.kind], to = home ?? homeOf(r.kind, r.list);
  if (r.status === "RUNNING") { const p = r.rows ? Math.min(99, Math.round((r.progress / r.rows) * 100)) : 0; return (
    <div role="status" className="card relative overflow-hidden px-6 py-12 text-center"><div className="mx-auto w-fit" style={{ color: look.tone }}><Ring percent={p} size={148} stroke={12} tone={look.tone}><span className="text-3xl text-(--text)">{p}%</span></Ring></div>
      <h2 className="mt-6 text-2xl font-extrabold">Importing your file</h2><p className="mt-1 text-sm muted" data-no-translate>{r.fileName}</p>
      <div className="relative mx-auto mt-6 h-3 max-w-xl overflow-hidden rounded-full bg-(--surface-2)"><motion.div className="relative h-full overflow-hidden rounded-full" style={grad(r.kind)} animate={{ width: `${Math.max(4, p)}%` }} transition={{ duration: 0.6 }}><span aria-hidden className="desk-gleam" /></motion.div></div>
      <p className="mt-3 text-sm tabular-nums"><b>{r.progress.toLocaleString(numLocale())}</b> <span className="muted">of</span> <b>{r.rows.toLocaleString(numLocale())}</b> <span className="muted">rows</span></p><p className="mt-4 text-sm muted">You can leave this page. The import goes on, and the result stays in the import history.</p></div>); }
  const ok = r.status === "DONE", work = r.added + r.updated, tiles = [["Added", r.added, "var(--ok)"], ["Changed", r.updated, "var(--accent)"], ...(r.contacts ? [["Contacts added", r.contacts, "#0284c7"]] : []), ["Left out", r.skipped, "var(--warn)"], ["Failed", r.failed, "var(--bad)"]] as [string, number, string][];
  return (
    <div className="card relative overflow-hidden px-5 py-10 text-center sm:px-8">{ok && work > 0 && watched.current && <Confetti />}
      <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 240, damping: 14 }} style={ok ? grad(r.kind) : undefined} className={cx("mx-auto grid size-20 place-items-center rounded-full text-white shadow-xl", !ok && "bg-(--bad)")}>{ok ? <CheckCircle2 className="size-10" /> : <ShieldAlert className="size-10" />}</motion.span>
      <h2 className="mt-5 text-2xl font-extrabold">{ok ? (work ? "The import is finished" : "Nothing had to be saved") : "The import did not finish"}</h2><p className="mt-1 text-sm break-words muted" data-no-translate>{r.fileName} · {fmtDateTime(r.createdAt)}{r.by ? ` · ${r.by}` : ""}</p>
      {!ok && <p role="alert" className="mx-auto mt-4 max-w-xl rounded-2xl border border-(--bad) bg-[color-mix(in_oklab,var(--bad)_8%,transparent)] p-4 text-sm font-medium">{r.error ?? "Nothing was saved. Please try again."}</p>}
      <div className="mx-auto mt-7 grid max-w-3xl grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(7rem,1fr))]">{tiles.map(([l, n, tone]) => <div key={l} className="rounded-2xl border bg-(--surface-solid) p-4" style={{ borderBottom: `4px solid ${tone}` }}><AnimatedNumber value={n} className="text-3xl font-extrabold" /><div className="text-xs font-semibold muted">{l}</div></div>)}</div>
      {!!r.newValues?.length && <p className="mx-auto mt-5 flex max-w-2xl flex-wrap items-center justify-center gap-1.5 text-sm"><Database className="size-4 text-(--accent)" /><span className="font-semibold">Added to Master Data:</span>{r.newValues.flatMap((v) => v.values).slice(0, 15).map((v) => <span key={v} className="pick-chip rounded-lg px-2 py-0.5 text-xs font-semibold" data-no-translate>{v}</span>)}</p>}
      {!!r.reportRows && <div className="mx-auto mt-6 max-w-2xl rounded-2xl border border-dashed p-4 text-sm"><p>Every row that was left out is in the report, with the reason next to it. Correct it and upload the same file again.</p><div className="mt-3 flex flex-wrap justify-center gap-2">{(["xlsx", "csv"] as const).map((f) => <a key={f} href={`/api/imports/runs/${r.id}/report?format=${f}`} download><Button variant="outline" tabIndex={-1} icon={<Download className="size-4" />}>{f === "xlsx" ? "Report, Excel" : "Report, CSV"}</Button></a>)}</div></div>}
      <div className="mt-8 flex flex-wrap justify-center gap-3"><Link href={to}><Button size="lg" tabIndex={-1}><span>See your</span><span>{count(2, r.kind)}</span></Button></Link>{onAgain && <Button size="lg" variant="outline" icon={<FileUp className="size-4" />} onClick={onAgain}>Import another file</Button>}</div>
    </div>
  );
}
