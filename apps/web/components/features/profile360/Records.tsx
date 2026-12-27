"use client";
import Link from "next/link";
import { useState } from "react";
import { ListFilter } from "lucide-react";
import { Badge, Empty, Modal, Skeleton, errorText } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import { APP } from "@/lib/routing";
import { fmtDate, fmtMoney } from "@/lib/format";
import { Pager } from "../ops/bits";
import { ExportMenu, pick, type Q } from "../desk/kit";
import { FILTERS, RANGE, type Pick, type Side } from "./types";

type Cell = string | number | null | { amount: string; currency: string }; interface List { title: string; def: string; of: string; columns: string[]; total: number; page: number; pageSize: number; items: { id: string; href: string | null; cells: Cell[] }[] }
const show = (c: Cell) => (c === null ? "–" : typeof c === "object" ? fmtMoney(c.amount, c.currency) : typeof c === "string" && /^\d{4}-\d{2}-\d{2}T/.test(c) ? fmtDate(c) : c);
/** The records behind a figure, a slice or a column. It holds exactly as many as the figure says. */
export function RecordsDialog({ side, id, p, q, onClose }: { side: Side; id: string; p: Pick; /** Dates and filters of the page */ q: Q; onClose: () => void }) {
  const [page, setPage] = useState(1); const query = new URLSearchParams(pick(q, [...RANGE, ...FILTERS])); for (const k of ["of", "set", "dim", "key", "bucket"] as const) if (p[k]) query.set(k, p[k]!); const { data: d, error } = useApi<List>(`/partner360/${side}/${id}/records?${query}&page=${page}`, { keepPreviousData: true });
  return <Modal open wide onClose={onClose} icon={ListFilter} title={<>{(d?.title ?? p.title ?? "Records").split(" · ").map((x, i) => <span key={i}>{i > 0 && " · "}<span>{x}</span></span>)}</>} text={d?.def}>
    {error && !d ? <Empty title="These records are not available" text={errorText(error)} /> : !d ? <Skeleton className="h-72" /> : <div className="space-y-4"><div className="flex flex-wrap items-center justify-between gap-3"><span className="text-sm"><b className="tabular-nums">{d.total}</b> <span className="muted">{d.total === 1 ? "record" : "records"}</span></span><ExportMenu path={`/partner360/${side}/${id}/records/export`} query={query.toString()} right={side === "clients" ? "client_export" : "vendor_export"} disabled={!d.total} /></div>
      {!d.total ? <Empty title="Nothing here for this choice" text="Choose other dates or remove a filter." /> : <div className="scroll-thin max-h-[56vh] overflow-auto rounded-2xl border"><table className="tbl text-sm"><thead><tr>{d.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead><tbody>{d.items.map((r) => <tr key={r.id}>{r.cells.map((c, i) => <td key={i} className={typeof c === "object" ? "whitespace-nowrap tabular-nums" : i === 1 ? "min-w-44" : "whitespace-nowrap"}>{i === 0 ? r.href ? <Link href={`${APP}${r.href}`} className="font-mono font-bold text-(--accent) hover:underline" data-no-translate>{show(c)}</Link> : <b className="font-mono" data-no-translate>{show(c)}</b> : d.columns[i] === "Status" ? <Badge>{String(c)}</Badge> : <span data-no-translate={["Title", "Employee", "Bid", "Project type"].includes(d.columns[i]) || undefined}>{show(c)}</span>}</td>)}</tr>)}</tbody></table></div>}
      {d.total > d.pageSize && <Pager page={d.page} pageSize={d.pageSize} total={d.total} onPage={setPage} />}</div>}
  </Modal>;
}
