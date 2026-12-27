"use client";
import Link from "next/link";
import { useState } from "react";
import { ExternalLink, ListTree, PencilLine } from "lucide-react";
import { biFormat, reasonList, type BiColumn, type Drill } from "@sampbidx/core";
import { Badge, Button, Empty, Field, Input, Modal, Skeleton, Textarea, Toggle } from "@/components/ui";
import { patch } from "@/lib/api";
import { cx, fmtDate, fmtDateTime } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { APP } from "@/lib/routing";
import { Pager, useAct } from "../ops/bits";
import { Failed } from "../ops/Work";
import { ExportMenu } from "../desk/kit";

type List = { title: string; def: string; columns: BiColumn[]; rows: { id: string; href: string | null; cells: (string | number | null)[]; bidId?: string | null; reason?: string | null; canReason?: boolean }[]; total: number; page: number; pageSize: number };
const DATES = new Set(["rec", "sub", "dec", "at", "due", "an", "st", "e", "d"]); const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d\d-\d\dT/.test(v);
export const drillQuery = (d: Drill) => Object.fromEntries(Object.entries(d).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)]));

/** The records behind a figure or a part of a chart. */
export function Records({ base = "/bi", section, drill, query, onClose, onChanged }: { /** Where the lists come from */ base?: string; section: string; drill: Drill; query: string; onClose: () => void; onChanged: () => void }) {
  const [page, setPage] = useState(1); const [edit, setEdit] = useState<{ id: string; ref: string } | null>(null); const q = new URLSearchParams(query); for (const [k, v] of Object.entries(drillQuery(drill))) q.set(k, v); q.set("section", section);
  const { data: d, error, mutate } = useApi<List>(`${base}/records?${q}&rp=${page}`, { keepPreviousData: true });
  const show = (v: string | number | null, c: BiColumn) => (v === null || v === "" ? <span className="muted">–</span> : isDate(v) && DATES.has(c.key) ? <span className="whitespace-nowrap" title={fmtDateTime(v)}>{fmtDate(v)}</span> : typeof v === "number" ? biFormat(v, c.unit) : v);
  return <><Modal open wide onClose={onClose} title={<span className="flex items-center gap-2.5"><span className="grid size-8 shrink-0 place-items-center rounded-xl bg-(--accent)/12 text-(--accent)"><ListTree className="size-4" /></span><span className="min-w-0 wrap-anywhere">{d?.title ?? "Records"}</span>{d && <Badge tone="accent">{d.total}</Badge>}</span>}>
    {error && !d ? <Failed e={error} /> : !d ? <Skeleton className="h-72" /> : <div className="space-y-4"><div className="flex flex-wrap items-start justify-between gap-3"><p className="max-w-2xl text-sm muted">{d.def}</p><ExportMenu right={base === "/bi" ? undefined : "rp_export"} path={`${base}/records/export`} query={q.toString()} disabled={!d.total} /></div>
      {!d.rows.length ? <Empty icon={<ListTree className="size-6" />} title="No records" text="There is nothing behind this figure for the chosen dates and filters." /> : <div className="overflow-hidden rounded-2xl border"><div className="scroll-thin overflow-x-auto"><table className="tbl text-sm"><thead><tr>{d.columns.map((c) => <th key={c.key}>{c.label}</th>)}{d.rows.some((r) => r.canReason) && <th aria-label="Reason" />}</tr></thead>
        <tbody>{d.rows.map((r) => <tr key={r.id}>{r.cells.map((v, i) => <td key={i} data-no-translate className={cx(i === 1 && "min-w-44 font-medium", d.columns[i].unit !== "text" && "tabular-nums")}>{i === 0 && r.href ? <Link href={`${APP}${r.href}`} className="inline-flex items-center gap-1 whitespace-nowrap font-mono text-xs font-bold text-(--accent) hover:underline">{v ?? "Open"}<ExternalLink className="size-3" /></Link> : show(v, d.columns[i])}</td>)}{d.rows.some((x) => x.canReason) && <td>{r.canReason && <Button size="sm" variant="soft" icon={<PencilLine className="size-3.5" />} onClick={() => setEdit({ id: r.bidId!, ref: String(r.cells[0]) })}>{r.reason ? "Change reason" : "Add reason"}</Button>}</td>}</tr>)}</tbody></table></div><Pager page={d.page} pageSize={d.pageSize} total={d.total} onPage={setPage} /></div>}</div>}
  </Modal>{edit && <ReasonEditor id={edit.id} bidRef={edit.ref} onClose={() => setEdit(null)} onDone={() => { setEdit(null); void mutate(); onChanged(); }} />}</>;
}

type Out = { primary: string | null; secondary?: string[]; custom?: string | null; notDisclosed?: boolean; clientCommunication?: string | null; internalAnalysis?: string | null; competitor?: string | null };
/** Records or corrects why a bid was lost or won. */
export function ReasonEditor({ id, bidRef, onClose, onDone }: { id: string; bidRef: string; onClose: () => void; onDone: () => void }) {
  const { data, error } = useApi<{ title: string; kind: "won" | "lost"; outcome: Out | null; outcomeReason: string | null }>(`/bi/bids/${id}/reason`); const [changed, setChanged] = useState<Out | null>(null); const { act, busy } = useAct(); const o: Out = changed ?? data?.outcome ?? { primary: null }; const put = (x: Partial<Out>) => setChanged({ ...o, ...x }); const list = data ? reasonList(data.kind) : {}; const second = o.secondary ?? [];
  const save = async () => { if (await act("save", () => patch(`/bi/bids/${id}/reason`, { primary: o.primary, secondary: second, custom: o.custom || null, notDisclosed: !!o.notDisclosed, clientCommunication: o.clientCommunication || null, internalAnalysis: o.internalAnalysis || null, competitor: o.competitor || null }), "Reason saved")) onDone(); };
  const chip = (on: boolean) => cx("rounded-full border px-3 py-1.5 text-xs font-semibold transition disabled:opacity-40", on ? "border-transparent bg-(--accent) text-(--accent-ink)" : "hover:border-(--accent)");
  return <Modal open onClose={onClose} title={`${data?.kind === "won" ? "Why we won" : "Why we lost"} ${bidRef}`} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy === "save"} disabled={!changed || (!o.primary && !o.notDisclosed) || (o.primary === "custom" && !o.custom?.trim())} onClick={save}>Save reason</Button></>}>
    {error ? <Failed e={error} /> : !data ? <Skeleton className="h-60" /> : <div className="space-y-5"><p className="text-sm font-semibold" data-no-translate>{data.title}</p>
      <div><div className="mb-2 text-sm font-semibold">Main reason</div><div className="flex flex-wrap gap-2">{[...Object.entries(list).filter(([k]) => k !== "other" || o.primary === "other"), ["custom", "Other (describe)"]].map(([k, l]) => <button key={k} type="button" aria-pressed={o.primary === k} disabled={!!o.notDisclosed} className={chip(o.primary === k)} onClick={() => put({ primary: k, secondary: second.filter((x) => x !== k) })}>{l}</button>)}</div>{o.primary === "custom" && <Input className="mt-3" aria-label="Describe the reason" placeholder="Describe the reason" maxLength={300} value={o.custom ?? ""} onChange={(e) => put({ custom: e.target.value })} />}<div className="mt-3 flex items-center gap-3 text-sm"><Toggle label="The client did not say why" checked={!!o.notDisclosed} onChange={(v) => put({ notDisclosed: v, primary: v ? null : o.primary })} /><span>The client did not say why</span></div></div>
      {o.primary && <div><div className="mb-2 text-sm font-semibold">Other reasons <span className="font-normal muted">(optional)</span></div><div className="flex flex-wrap gap-2">{Object.entries(list).filter(([k]) => k !== o.primary && k !== "other").map(([k, l]) => <button key={k} type="button" aria-pressed={second.includes(k)} className={chip(second.includes(k))} onClick={() => put({ secondary: second.includes(k) ? second.filter((x) => x !== k) : [...second, k] })}>{l}</button>)}</div></div>}
      {data.kind === "lost" && <Field label="Competitor chosen (if known)"><Input maxLength={200} value={o.competitor ?? ""} onChange={(e) => put({ competitor: e.target.value })} /></Field>}
      <Field label="What the client said"><Textarea value={o.clientCommunication ?? ""} onChange={(e) => put({ clientCommunication: e.target.value })} /></Field><Field label="Internal analysis"><Textarea value={o.internalAnalysis ?? ""} onChange={(e) => put({ internalAnalysis: e.target.value })} /></Field></div>}
  </Modal>;
}
