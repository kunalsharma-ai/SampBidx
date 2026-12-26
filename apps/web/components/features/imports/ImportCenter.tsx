"use client";
import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Download, FileUp, History, Lock } from "lucide-react";
import { IMPORTS, isImportKind, masterList, type ImportKind } from "@sampbidx/core";
import { Badge, Button, Empty, PageHeader, Select, Skeleton, errorText } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import { cx, fmtDateTime, numLocale } from "@/lib/format";
import { Bar, Pager, useQuery } from "../ops/bits";
import { ImportWizard } from "./ImportWizard";
import { RunView } from "./RunView";
import { KIND_LOOK, grad, homeOf, importHref, type ImportRun } from "./bits";

const useKinds = () => useApi<{ key: ImportKind; allowed: boolean }[]>("/imports/kinds");

/** The import of one kind of record, next to the list it fills. ?run=… shows one import of the past. */
export function ImportPage({ kind }: { kind: ImportKind }) {
  const { q, set, replace } = useQuery(); const kinds = useKinds(); const may = kinds.data?.find((k) => k.key === kind)?.allowed; const look = KIND_LOOK[kind], home = homeOf(kind, q.list);
  const back = <Link href={home}><Button variant="ghost" tabIndex={-1} icon={<ArrowLeft className="size-4 rtl:rotate-180" />}>{BACK[kind]}</Button></Link>;
  const history = <Link href={importHref(kind, "/history")}><Button variant="outline" tabIndex={-1} icon={<History className="size-4" />}>Import history</Button></Link>;
  if (q.run) return <div><PageHeader title="Import result" subtitle="What became of every row of the file." actions={<>{back}{history}</>} /><RunView id={q.run} onAgain={() => replace({})} /></div>;
  if (kinds.error && !kinds.data) return <Empty icon={<Lock className="size-6" />} title="Not available" text={errorText(kinds.error)} />;
  if (!kinds.data) return <div className="space-y-4"><Skeleton className="h-16" /><Skeleton className="h-80" /></div>;
  if (!may) return <div><PageHeader title={`Import ${IMPORTS[kind].many}`} actions={back} /><div className="card"><Empty icon={<Lock className="size-6" />} title="You may not import this" text="A Super Admin can give you the right to import under Roles & Permissions." /></div></div>;
  return (
    <div>
      <PageHeader title={<><span aria-hidden className="grid size-10 place-items-center rounded-2xl text-white shadow-lg" style={grad(kind)}><look.Icon className="size-5" /></span><span>{`Import ${IMPORTS[kind].label}`}</span></>} subtitle="Excel or CSV, in your own layout. Nothing is saved before you have seen the result." actions={<>{back}{history}</>} />
      <ImportWizard key={kind} kind={kind} list={kind === "master-data" ? q.list : undefined} onList={(list) => set({ list })} />
      <Runs title="Latest imports" size={5} kind={kind} />
    </div>
  );
}
const BACK: Record<ImportKind, string> = { clients: "Back to the clients", vendors: "Back to the vendors", bids: "Back to the requests", "master-data": "Back to Master Data" };

/** Addresses from the time when all imports shared one page lead to the import of their own list. */
export function ImportForward({ history }: { history?: boolean }) {
  const { q } = useQuery(); const router = useRouter(); const run = useApi<ImportRun>(q.run ? `/imports/runs/${q.run}` : null); const kind = isImportKind(q.kind ?? "") ? (q.kind as ImportKind) : run.data?.kind ?? (q.run && !run.error ? null : "master-data");
  useEffect(() => { if (kind) { const { kind: _kind, ...rest } = q; const s = new URLSearchParams(rest).toString(); router.replace(`${importHref(kind, history ? "/history" : "")}${s ? `?${s}` : ""}`); } }, [kind]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Skeleton className="h-80" />;
}

const STATUS: Record<ImportRun["status"], { label: string; tone: "ok" | "bad" | "info" }> = { DONE: { label: "Finished", tone: "ok" }, FAILED: { label: "Failed", tone: "bad" }, RUNNING: { label: "Running", tone: "info" } };
/** Every import of one kind with its file, person, time and result. */
export function ImportHistory({ kind }: { kind: ImportKind }) {
  const { q, set } = useQuery();
  return <div><PageHeader title={`${IMPORTS[kind].label}: import history`} subtitle="Every file, who brought it in and what became of its rows." actions={<><Link href={homeOf(kind)}><Button variant="ghost" tabIndex={-1} icon={<ArrowLeft className="size-4 rtl:rotate-180" />}>{BACK[kind]}</Button></Link><Link href={importHref(kind)}><Button tabIndex={-1} icon={<FileUp className="size-4" />}>Import a file</Button></Link></>} />
    <div className="mb-4"><Select aria-label="Status" className="sm:w-52" value={q.status ?? ""} onChange={(e) => set({ status: e.target.value })}><option value="">Every status</option>{(Object.keys(STATUS) as ImportRun["status"][]).map((k) => <option key={k} value={k}>{STATUS[k].label}</option>)}</Select></div>
    <Runs size={20} kind={kind} status={q.status} page={Number(q.page) || 1} onPage={(p) => set({ page: String(p) }, true)} /></div>;
}
export function Runs({ title, size, kind, status, page = 1, onPage }: { title?: string; size: number; kind?: string; status?: string; page?: number; onPage?: (p: number) => void }) {
  const { data: d, error } = useApi<{ total: number; page: number; pageSize: number; items: ImportRun[] }>(`/imports?${new URLSearchParams({ page: String(page), pageSize: String(size), ...(kind ? { kind } : {}), ...(status ? { status } : {}) })}`, { refreshInterval: (x) => (x?.items.some((r: ImportRun) => r.status === "RUNNING") ? 2000 : 0) });
  if (error && !d) return <div className="card mt-6 p-5 text-sm">{errorText(error)}</div>; if (!d) return <Skeleton className="mt-6 h-40" />;
  if (!d.items.length) return title ? null : <div className="card"><Empty icon={<History className="size-6" />} title={status ? "Nothing found" : "No imports yet"} text={status ? "Change the filters to see more." : "Every import is listed here with its result."} /></div>;
  return (
    <section className={cx("card overflow-hidden", title && "mt-6")}>{title && <h2 className="flex items-center gap-2 border-b px-5 py-4 font-extrabold"><History className="size-4 text-(--accent)" />{title}</h2>}
      <ul className="divide-y">{d.items.map((r) => { const l = KIND_LOOK[r.kind]; return <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5 text-sm sm:px-5"><span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-xl text-white" style={grad(r.kind)}><l.Icon className="size-5" /></span>
        <Link href={`${importHref(r.kind)}?run=${r.id}`} className="min-w-0 flex-1 basis-56 hover:text-(--accent)"><b className="block break-words" data-no-translate>{r.fileName}</b><span className="text-xs muted"><span>{r.list ? masterList(r.list)?.label ?? IMPORTS[r.kind].label : IMPORTS[r.kind].label}</span> · <span data-no-translate>{fmtDateTime(r.createdAt)}{r.by ? ` · ${r.by}` : ""}</span></span></Link>
        <span className="flex flex-wrap items-center gap-1.5"><Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>{r.status === "RUNNING" ? <span className="w-28"><Bar percent={(r.progress / Math.max(1, r.rows)) * 100} /></span> : <><Badge><b>{r.rows.toLocaleString(numLocale())}</b><span>rows</span></Badge><Badge tone="ok"><b>{r.added.toLocaleString(numLocale())}</b><span>added</span></Badge>{r.updated > 0 && <Badge tone="accent"><b>{r.updated.toLocaleString(numLocale())}</b><span>changed</span></Badge>}{r.skipped > 0 && <Badge tone="warn"><b>{r.skipped.toLocaleString(numLocale())}</b><span>left out</span></Badge>}{r.failed > 0 && <Badge tone="bad"><b>{r.failed.toLocaleString(numLocale())}</b><span>failed</span></Badge>}</>}</span>
        {r.status !== "RUNNING" && r.skipped + r.failed > 0 && <a href={`/api/imports/runs/${r.id}/report?format=xlsx`} download title="Download the report" aria-label={`Download the report of ${r.fileName}`} className="rounded-xl border p-2 transition hover:border-(--accent) hover:text-(--accent)"><Download className="size-4" /></a>}</li>; })}</ul>
      {onPage && <Pager page={d.page} pageSize={d.pageSize} total={d.total} onPage={onPage} />}</section>
  );
}
