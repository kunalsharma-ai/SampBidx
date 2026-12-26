"use client";
import { Activity as Pulse, Archive, Download, Eye, FileImage, FileSpreadsheet, FileText, FolderOpen, Lock, Share2, UserRound } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ACTIVITY_GROUPS, type ActivityGroup } from "@sampbidx/core";
import { Badge, Button, Empty, Input, Modal, Select, Skeleton, errorText } from "@/components/ui";
import { Avatar } from "@/components/ui/Avatar";
import { useApi } from "@/lib/hooks";
import { dayOf, fmtDate, fmtTime, regional } from "@/lib/format";
import { fileUrl, fmtSize } from "@/lib/upload";
import { Pager } from "../../ops/bits";
import { Card, TONE, when } from "./parts";
import type { ActivityPage, Doc } from "./types";

const DOT: Record<string, string> = { ok: "var(--ok)", warn: "var(--warn)", bad: "var(--bad)", info: "var(--accent)" };
/** Everything that happened on the bid, newest first, with the person and the time. */
export function ActivityLog({ id, i }: { id: string; i: number }) {
  const [f, setF] = useState({ group: "", by: "", from: "", to: "" }); const [page, setPage] = useState(1); const [size, setSize] = useState(25);
  const zone = regional()?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone; const query = new URLSearchParams({ ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)), zone, page: String(page), pageSize: String(size) });
  const { data, error } = useApi<ActivityPage>(`/bids/${id}/360/activity?${query}`, { keepPreviousData: true, refreshInterval: 60_000 });
  const set = (k: keyof typeof f, v: string) => { setF({ ...f, [k]: v }); setPage(1); }; const filtered = Object.values(f).some(Boolean);
  const days: [string, ActivityPage["items"]][] = []; for (const x of data?.items ?? []) { const day = dayOf(x.at); if (days.at(-1)?.[0] === day) days.at(-1)![1].push(x); else days.push([day, [x]]); }
  return (
    <Card id="activity" title="Activity log" note={data && <><span className="tabular-nums">{data.total}</span> <span>recorded activities</span></>} icon={Pulse} color={TONE.activity} i={i} flush>
      <div className="grid gap-2 border-b p-4 sm:grid-cols-2 lg:grid-cols-[1.3fr_1.3fr_1fr_1fr_auto]">
        <Select aria-label="Type of activity" value={f.group} onChange={(e) => set("group", e.target.value)}><option value="">All activities</option>{(Object.entries(ACTIVITY_GROUPS) as [ActivityGroup, string][]).filter(([k]) => !data || data.counts[k] > 0).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
        <Select aria-label="Team member" value={f.by} onChange={(e) => set("by", e.target.value)}><option value="">Everyone</option>{data?.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>
        <Input type="date" aria-label="From" title="From" value={f.from} max={f.to || undefined} onChange={(e) => set("from", e.target.value)} /><Input type="date" aria-label="To" title="To" value={f.to} min={f.from || undefined} onChange={(e) => set("to", e.target.value)} />
        <Button variant="ghost" disabled={!filtered} onClick={() => { setF({ group: "", by: "", from: "", to: "" }); setPage(1); }}>Clear filters</Button>
      </div>
      {error ? <p role="alert" className="p-5 text-sm text-(--bad)">{errorText(error)}</p> : !data ? <div className="p-5"><Skeleton className="h-56" /></div> : !data.items.length ? <Empty icon={<Pulse className="size-7" />} title={filtered ? "Nothing matches these filters" : "Nothing recorded yet"} /> :
        <div className="space-y-5 p-4 sm:p-5">{days.map(([day, items]) => <div key={day}><h3 className="mb-2 text-xs font-bold muted" data-no-translate>{fmtDate(items[0].at)}</h3><ul className="space-y-1">{items.map((x) => <li key={x.id} className="grid grid-cols-[3.6rem_auto_minmax(0,1fr)] items-start gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-(--surface-2)">
          <time dateTime={x.at} className="pt-1.5 text-xs font-semibold tabular-nums muted" data-no-translate>{fmtTime(x.at)}</time>{x.person.id ? <Avatar id={x.person.id} name={x.person.name} size={32} hideStatus /> : <span className="grid size-8 place-items-center rounded-full bg-(--surface-2) muted"><UserRound className="size-4" /></span>}
          <div className="b3-wrap min-w-0 text-sm"><div className="flex flex-wrap items-center gap-x-2 gap-y-1">{x.tone && <span className="size-2 shrink-0 rounded-full" style={{ background: DOT[x.tone] }} aria-hidden />}<b>{x.what}</b><Badge>{ACTIVITY_GROUPS[x.group]}</Badge></div>{x.detail && <p className="mt-0.5 whitespace-pre-wrap" data-no-translate>{x.detail}</p>}<div className="text-xs muted" data-no-translate>{x.person.name}</div></div>
        </li>)}</ul></div>)}</div>}
      {data && <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} onSize={(n) => { setSize(n); setPage(1); }} />}
      {data?.archivedUntil && <p className="flex items-start gap-2 border-t p-4 text-xs muted"><Archive className="size-4 shrink-0" /><span><span>Every step of the bid is listed. Small edits up to</span> {when(data.archivedUntil)} <span>are kept in the log archive.</span></span></p>}
    </Card>
  );
}

const GROUP: [Doc["group"], string][] = [["request", "Original request"], ["quotation", "Quotations and proposals"], ["costing", "Internal costing"], ["communication", "Communication with the client"], ["supporting", "Supporting documents"]];
const REACH = { internal: ["Internal", "neutral", Lock], from_client: ["From the client", "info", FolderOpen], shared: ["Shared with the client", "ok", Share2] } as const;
const canShow = (x: Doc) => !!x.text || (!!x.fileId && ["application/pdf", "image/png", "image/jpeg", "image/gif", "image/webp", "text/plain"].includes(x.mime ?? ""));
/** All papers of the bid, with who has them. A file somebody may not open is named but stays closed. */
export function Documents({ id, i, go, upload }: { id: string; i: number; go: (tab: string) => void; upload?: ReactNode }) {
  const { data, error } = useApi<Doc[]>(`/bids/${id}/360/documents`, { refreshInterval: 60_000 }); const [show, setShow] = useState<Doc | null>(null); const [old, setOld] = useState(false); const hidden = data?.filter((x) => !x.latest).length ?? 0;
  return (
    <Card id="documents" title="Documents and files" note={data && <><span className="tabular-nums">{data.length}</span> <span>in total</span></>} icon={FolderOpen} color={TONE.documents} i={i} actions={upload}>
      {error ? <p role="alert" className="text-sm text-(--bad)">{errorText(error)}</p> : !data ? <Skeleton className="h-40" /> : !data.length ? <Empty icon={<FolderOpen className="size-7" />} title="No documents yet" /> : GROUP.map(([g, l]) => { const rows = data.filter((x) => x.group === g && (old || x.latest)); return !rows.length ? null : <div key={g}><h3 className="mb-2 text-sm font-bold">{l}</h3><ul className="divide-y rounded-xl border">{rows.map((x) => { const [rl, rt, RI] = REACH[x.reach]; const I = x.mime?.startsWith("image/") ? FileImage : /sheet|excel|csv/.test(x.mime ?? "") || x.group === "costing" ? FileSpreadsheet : FileText;
        return <li key={x.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 text-sm"><span className="grid size-9 shrink-0 place-items-center rounded-lg bg-(--surface-2)"><I className="b3-ink size-4.5" aria-hidden /></span>
          <div className="b3-wrap min-w-40 flex-1"><b className="block" data-no-translate>{x.name}</b><span className="text-xs muted"><span>{x.label}</span>{x.version !== null && <> · <span>version</span> {x.version}</>}{x.size !== null && <> · <span data-no-translate>{fmtSize(x.size)}</span></>}{x.by && <> · <span data-no-translate>{x.by}</span></>} · {when(x.at)}</span></div>
          <div className="flex items-center gap-1"><Badge tone={rt}><RI className="size-3" />{rl}</Badge>{!x.allowed ? <span className="grid size-9 place-items-center muted" title="You cannot open this file"><Lock className="size-4" /><span className="sr-only">You cannot open this file</span></span> : <>{canShow(x) && <Button size="sm" variant="ghost" aria-label={`Preview ${x.name}`} title="Preview" icon={<Eye className="size-4" />} onClick={() => setShow(x)} />}{x.fileId && <a href={fileUrl(x.fileId)} download aria-label={`Download ${x.name}`} title="Download" className="grid size-9 place-items-center rounded-lg hover:bg-(--surface-2)"><Download className="size-4" /></a>}{!x.fileId && !x.text && x.tab && <Button size="sm" variant="ghost" onClick={() => go(x.tab as string)}>Open</Button>}</>}</div></li>; })}</ul></div>; })}
      {hidden > 0 && <Button size="sm" variant="ghost" onClick={() => setOld(!old)}>{old ? "Hide earlier versions" : "Show earlier versions"}</Button>}
      {show && <Modal open wide onClose={() => setShow(null)} title={show.name} footer={show.fileId && <a href={fileUrl(show.fileId)} download><Button icon={<Download className="size-4" />}>Download</Button></a>}>{show.text ? <pre className="b3-wrap whitespace-pre-wrap rounded-xl bg-(--surface-2) p-4 font-sans text-sm" data-no-translate>{show.text}</pre> : show.mime?.startsWith("image/") ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={`${fileUrl(show.fileId as string)}?inline=1`} alt={show.name} className="mx-auto max-h-[70vh] rounded-xl object-contain" /> : <iframe src={`${fileUrl(show.fileId as string)}?inline=1`} title={show.name} className="h-[70vh] w-full rounded-xl border bg-white" />}</Modal>}
    </Card>
  );
}
