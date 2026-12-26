"use client";
import Link from "next/link";
import { ArrowRight, Download, FileUp, History, Lock } from "lucide-react";
import { IMPORT_KINDS, IMPORTS, isImportKind, masterList, type ImportKind } from "@sampbidx/core";
import { Badge, Button, Empty, Item, PageHeader, Select, Skeleton, Stagger, errorText } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import { APP } from "@/lib/routing";
import { cx, fmtDateTime } from "@/lib/format";
import { Bar, Pager, useQuery } from "../ops/bits";
import { ImportWizard } from "./ImportWizard";
import { RunView } from "./RunView";
import { KIND_LOOK, grad, type ImportRun } from "./bits";

const useKinds = () => useApi<{ key: ImportKind; allowed: boolean }[]>("/imports/kinds");

/** /import chooses what to bring in, /import?kind=clients starts at once, /import?run=… shows one import. */
export function ImportCenter() {
  const { q, set, replace } = useQuery(); const kinds = useKinds(); const kind = isImportKind(q.kind ?? "") ? (q.kind as ImportKind) : null; const may = kinds.data?.find((k) => k.key === kind)?.allowed;
  const history = <Link href={`${APP}/import/history${kind ? `?kind=${kind}` : ""}`}><Button variant="outline" tabIndex={-1} icon={<History className="size-4" />}>Import history</Button></Link>;
  const start = <Link href={`${APP}/import`}><Button variant="ghost" tabIndex={-1}>All imports</Button></Link>;
  if (q.run && !kind) return <div><PageHeader title="Import result" subtitle="What became of every row of the file." actions={<>{start}{history}</>} /><RunView id={q.run} onAgain={() => replace({})} /></div>;
  if (kinds.error && !kinds.data) return <Empty icon={<Lock className="size-6" />} title="Not available" text={errorText(kinds.error)} />;
  if (!kinds.data) return <div className="space-y-4"><Skeleton className="h-16" /><Skeleton className="h-80" /></div>;
  if (kind && !may) return <div><PageHeader title={`Import ${IMPORTS[kind].many}`} actions={start} /><div className="card"><Empty icon={<Lock className="size-6" />} title="You may not import this" text="A Super Admin can give you the right to import under Roles & Permissions." /></div></div>;
  if (kind) { const look = KIND_LOOK[kind]; return <div>
    <PageHeader title={<><span aria-hidden className="grid size-10 place-items-center rounded-2xl text-white shadow-lg" style={grad(kind)}><look.Icon className="size-5" /></span><span>{`Import ${IMPORTS[kind].label}`}</span></>} subtitle="Excel or CSV, in your own layout. Nothing is saved before you have seen the result." actions={<>{start}{history}</>} />
    <ImportWizard key={kind} kind={kind} list={kind === "master-data" ? q.list : undefined} onList={(list) => set({ list })} /></div>; }
  const open = kinds.data.filter((k) => k.allowed);
  return (
    <div>
      <PageHeader title="Import" subtitle="Bring your lists from Excel or CSV. Choose what the file contains." actions={history} />
      {!open.length ? <div className="card"><Empty icon={<Lock className="size-6" />} title="No imports for you yet" text="A Super Admin can give you the right to import under Roles & Permissions." /></div> :
        <Stagger className="grid gap-4 sm:grid-cols-2">{IMPORT_KINDS.filter((k) => open.some((x) => x.key === k)).map((k) => { const l = KIND_LOOK[k]; return <Item key={k}><Link href={`${APP}/import?kind=${k}`} className="group card relative flex h-full flex-col gap-4 overflow-hidden p-6 transition hover:-translate-y-1" style={{ "--pick": l.tone } as React.CSSProperties}>
          <span aria-hidden className="absolute -end-10 -top-10 size-40 rounded-full opacity-15 transition duration-500 group-hover:scale-125" style={grad(k)} /><span className="grid size-14 place-items-center rounded-2xl text-white shadow-lg" style={grad(k)}><l.Icon className="size-7" /></span>
          <span><span className="block text-xl font-extrabold">{IMPORTS[k].label}</span><span className="mt-1 block text-sm muted">{l.text}</span></span><span className="mt-auto flex items-center justify-between text-sm font-bold"><span className="muted"><span>Up to</span> {IMPORTS[k].maxRows.toLocaleString("en-US")} <span>rows</span></span><span className="flex items-center gap-1.5 text-(--accent)">Start<ArrowRight className="size-4 transition group-hover:translate-x-1 rtl:rotate-180" /></span></span></Link></Item>; })}</Stagger>}
      <Runs title="Latest imports" size={5} />
    </div>
  );
}

const STATUS: Record<ImportRun["status"], { label: string; tone: "ok" | "bad" | "info" }> = { DONE: { label: "Finished", tone: "ok" }, FAILED: { label: "Failed", tone: "bad" }, RUNNING: { label: "Running", tone: "info" } };
/** Every import with its file, person, time and result. */
export function ImportHistory() {
  const { q, set } = useQuery();
  return <div><PageHeader title="Import history" subtitle="Every file, who brought it in and what became of its rows." actions={<Link href={`${APP}/import`}><Button tabIndex={-1} icon={<FileUp className="size-4" />}>Import a file</Button></Link>} />
    <div className="mb-4 flex flex-wrap gap-2"><Select aria-label="Kind" className="sm:w-52" value={q.kind ?? ""} onChange={(e) => set({ kind: e.target.value })}><option value="">All kinds</option>{IMPORT_KINDS.map((k) => <option key={k} value={k}>{IMPORTS[k].label}</option>)}</Select><Select aria-label="Status" className="sm:w-52" value={q.status ?? ""} onChange={(e) => set({ status: e.target.value })}><option value="">Every status</option>{(Object.keys(STATUS) as ImportRun["status"][]).map((k) => <option key={k} value={k}>{STATUS[k].label}</option>)}</Select></div>
    <Runs size={20} kind={q.kind} status={q.status} page={Number(q.page) || 1} onPage={(p) => set({ page: String(p) }, true)} /></div>;
}
export function Runs({ title, size, kind, status, page = 1, onPage }: { title?: string; size: number; kind?: string; status?: string; page?: number; onPage?: (p: number) => void }) {
  const { data: d, error } = useApi<{ total: number; page: number; pageSize: number; items: ImportRun[] }>(`/imports?${new URLSearchParams({ page: String(page), pageSize: String(size), ...(kind ? { kind } : {}), ...(status ? { status } : {}) })}`, { refreshInterval: (x) => (x?.items.some((r: ImportRun) => r.status === "RUNNING") ? 2000 : 0) });
  if (error && !d) return <div className="card mt-6 p-5 text-sm">{errorText(error)}</div>; if (!d) return <Skeleton className="mt-6 h-40" />;
  if (!d.items.length) return title ? null : <div className="card"><Empty icon={<History className="size-6" />} title={kind || status ? "Nothing found" : "No imports yet"} text={kind || status ? "Change the filters to see more." : "Every import is listed here with its result."} /></div>;
  return (
    <section className={cx("card overflow-hidden", title && "mt-6")}>{title && <h2 className="flex items-center gap-2 border-b px-5 py-4 font-extrabold"><History className="size-4 text-(--accent)" />{title}</h2>}
      <ul className="divide-y">{d.items.map((r) => { const l = KIND_LOOK[r.kind]; return <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5 text-sm sm:px-5"><span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-xl text-white" style={grad(r.kind)}><l.Icon className="size-5" /></span>
        <Link href={`${APP}/import?run=${r.id}`} className="min-w-0 flex-1 basis-56 hover:text-(--accent)"><b className="block break-words" data-no-translate>{r.fileName}</b><span className="text-xs muted"><span>{r.list ? masterList(r.list)?.label ?? IMPORTS[r.kind].label : IMPORTS[r.kind].label}</span> · <span data-no-translate>{fmtDateTime(r.createdAt)}{r.by ? ` · ${r.by}` : ""}</span></span></Link>
        <span className="flex flex-wrap items-center gap-1.5"><Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>{r.status === "RUNNING" ? <span className="w-28"><Bar percent={(r.progress / Math.max(1, r.rows)) * 100} /></span> : <><Badge><b>{r.rows.toLocaleString("en-US")}</b><span>rows</span></Badge><Badge tone="ok"><b>{r.added.toLocaleString("en-US")}</b><span>added</span></Badge>{r.updated > 0 && <Badge tone="accent"><b>{r.updated.toLocaleString("en-US")}</b><span>changed</span></Badge>}{r.skipped > 0 && <Badge tone="warn"><b>{r.skipped.toLocaleString("en-US")}</b><span>left out</span></Badge>}{r.failed > 0 && <Badge tone="bad"><b>{r.failed.toLocaleString("en-US")}</b><span>failed</span></Badge>}</>}</span>
        {r.status !== "RUNNING" && r.skipped + r.failed > 0 && <a href={`/api/imports/runs/${r.id}/report?format=xlsx`} download title="Download the report" aria-label={`Download the report of ${r.fileName}`} className="rounded-xl border p-2 transition hover:border-(--accent) hover:text-(--accent)"><Download className="size-4" /></a>}</li>; })}</ul>
      {onPage && <Pager page={d.page} pageSize={d.pageSize} total={d.total} onPage={onPage} />}</section>
  );
}
