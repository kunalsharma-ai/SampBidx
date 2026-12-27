"use client";
import { useState } from "react";
import { motion } from "motion/react";
import { Archive, ArrowDown, ArrowUp, Download, Eye, GitBranch, History, Lock, Pause, Play, Plus, RotateCcw, Search, ShieldCheck, Trash2, Undo2, Workflow as WfIcon, X } from "lucide-react";
import { AnimatedNumber, Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Skeleton, Tabs, Textarea, ToggleRow, errorText, useToast } from "@/components/ui";
import { patch, post, put } from "@/lib/api";
import { canDo, canUse, useApi, useMe } from "@/lib/hooks";
import { cx, fmtDate, fmtDateTime, timeAgo, numLocale } from "@/lib/format";
import { fmtSize } from "@/lib/upload";
import { ActivityPanel } from "./Activity";
import { RecordActions, WithArchive } from "./records";

const human = (s: string) => s.replace(/[._]/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

function Bars({ rows, label, value, color = "from-(--accent) to-(--accent)/60" }: { rows: { k: string; n: number }[]; label: string; value?: (n: number) => string; color?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <div className="card p-5">
      <div className="mb-3 text-sm font-semibold">{label}</div>
      {!rows.length ? <p className="text-sm muted">No data for this period.</p> : <div className="space-y-1.5">{rows.slice(0, 12).map((r, i) => (
        <div key={r.k} className="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-3 text-xs">
          <span className="truncate" title={r.k}>{r.k}</span>
          <div className="h-4 overflow-hidden rounded-md bg-(--accent)/8"><motion.div initial={{ width: 0 }} animate={{ width: `${(r.n / max) * 100}%` }} transition={{ duration: 0.6, delay: i * 0.04 }} className={cx("h-full rounded-md bg-gradient-to-r shadow-[inset_0_-2px_0_rgba(0,0,0,.15)]", color)} /></div>
          <span className="tabular-nums">{value ? value(r.n) : r.n.toLocaleString(numLocale())}</span>
        </div>))}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- Activity monitoring
type Summary = { total: number; series: { day: string; count: number }[]; logins: { success: number; failed: number; recentFailed: { email: string; at: string; ip: string | null; reason: string | null }[] }; byUser: { id: string; name: string; count: number }[]; byModule: { module: string; count: number }[]; byWorkspace: { workspace: string; count: number }[]; people: { id: string; name: string }[]; workspaces: { id: string; name: string }[] };

export function ActivityMonitor() {
  const [days, setDays] = useState(7);
  const [userId, setUserId] = useState("");
  const [ws, setWs] = useState("");
  const [tab, setTab] = useState<"overview" | "log">("overview");
  const qs = new URLSearchParams({ days: String(days), ...(userId ? { userId } : {}), ...(ws ? { workspaceId: ws } : {}) });
  const { data } = useApi<Summary>(`/activity/summary?${qs}`);
  const max = Math.max(1, ...(data?.series.map((s) => s.count) ?? [1]));
  return (
    <div>
      <PageHeader title="Activity monitoring" subtitle="Who did what, when and where across the teams you look after. Entries are permanent and cannot be edited." />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Tabs value={tab} onChange={setTab} tabs={[{ key: "overview", label: "Overview" }, { key: "log", label: "Full log" }]} />
        {tab === "overview" && <>
          <Select className="ms-auto w-36" value={days} onChange={(e) => setDays(Number(e.target.value))}>{[1, 7, 30, 90].map((d) => <option key={d} value={d}>Last {d} day{d > 1 ? "s" : ""}</option>)}</Select>
          <Select className="w-44" value={ws} onChange={(e) => setWs(e.target.value)}><option value="">All teams</option>{data?.workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</Select>
          <Select className="w-44" value={userId} onChange={(e) => setUserId(e.target.value)}><option value="">All people</option>{data?.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>
        </>}
      </div>
      {tab === "log" ? <ActivityPanel title="" subtitle="" /> : !data ? <Skeleton className="h-96" /> : (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="card p-4"><div className="text-xs muted">Actions</div><div className="text-2xl font-extrabold"><AnimatedNumber value={data.total} /></div></div>
            <div className="card p-4"><div className="text-xs muted">Active people</div><div className="text-2xl font-extrabold"><AnimatedNumber value={data.byUser.length} /></div></div>
            <div className="card p-4"><div className="text-xs muted">Successful sign-ins</div><div className="text-2xl font-extrabold text-emerald-600"><AnimatedNumber value={data.logins.success} /></div></div>
            <div className="card p-4"><div className="text-xs muted">Failed sign-ins</div><div className={cx("text-2xl font-extrabold", data.logins.failed ? "text-red-600" : "")}><AnimatedNumber value={data.logins.failed} /></div></div>
          </div>
          <div className="card p-5">
            <div className="mb-3 text-sm font-semibold">Actions per day</div>
            <div className="flex h-40 items-end gap-1" style={{ perspective: 600 }}>
              {data.series.map((s, i) => (
                <div key={s.day} className="group relative flex h-full flex-1 flex-col justify-end" title={`${s.day}: ${s.count}`}>
                  <motion.div initial={{ height: 0 }} animate={{ height: `${(s.count / max) * 100}%` }} transition={{ duration: 0.5, delay: i * 0.015 }} className="min-h-[2px] rounded-t-md bg-gradient-to-t from-(--accent) to-(--accent)/50 shadow-[inset_-3px_0_0_rgba(0,0,0,.12)]" />
                  {data.series.length <= 31 && <span className="mt-1 text-center text-[10px] muted">{s.day.slice(8)}</span>}
                </div>
              ))}
            </div>
          </div>
          <div className="grid gap-5 lg:grid-cols-3">
            <Bars label="By person" rows={data.byUser.map((u) => ({ k: u.name, n: u.count }))} />
            <Bars label="By module" rows={data.byModule.map((m) => ({ k: human(m.module), n: m.count }))} color="from-sky-500 to-sky-400/60" />
            <Bars label="By team" rows={data.byWorkspace.map((w) => ({ k: w.workspace, n: w.count }))} color="from-violet-500 to-violet-400/60" />
          </div>
          {data.logins.recentFailed.length > 0 && <div className="card p-5"><div className="mb-2 text-sm font-semibold">Recent failed sign-ins</div><div className="scroll-thin overflow-x-auto"><table className="w-full text-sm">{data.logins.recentFailed.map((l, i) => <tr key={i} className="border-t"><td className="py-1.5">{l.email}</td><td className="muted">{l.reason ? human(l.reason) : "Failed"}</td><td className="muted">{l.ip ?? ""}</td><td className="text-right muted">{fmtDateTime(l.at)}</td></tr>)}</table></div></div>}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Archive log management
type Arch = { id: string; fromAt: string; toAt: string; rows: number; rawSize: number; size: number; sha256: string; modules: string[]; status: string; legalHold: boolean; createdAt: string; recycledAt: string | null; protectedUntil: string | null };
type Settings = { retentionDays: number; autoArchive: boolean; autoDeleteDays: number | null; protectedRetentionDays: number; recycleDays: number };
type ArchList = { rows: Arch[]; settings: Settings; eligible: number; active: number; people: { id: string; name: string }[]; totals: { archives: number; size: number; rawSize: number }; canFull: boolean };
type LogRow = { id: string; at: string; actorEmail: string | null; action: string; entityType: string | null; entityId: string | null; ip: string | null; archiveId?: string };

const MODULES = ["auth", "bid", "rfq", "user", "team", "procurement", "report", "followup", "contract", "security", "integration", "smtp", "portal", "workflow", "owner", "ownership", "revenue", "commission", "incentive", "target", "ranking", "performance"];

async function downloadPost(path: string, body: object, name: string) {
  const r = await fetch(`/api${path}`, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", "x-sbx-csrf": "1" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).message ?? r.statusText);
  const url = URL.createObjectURL(await r.blob()); const a = document.createElement("a"); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function ArchiveManager() {
  const { data: me } = useMe();
  const [tab, setTab] = useState<"archives" | "search" | "recycle" | "jobs" | "deletions" | "settings">("archives");
  const [filters, setFilters] = useState({ from: "", to: "", module: "", userId: "" });
  const status = tab === "recycle" ? "RECYCLED" : "ACTIVE";
  const qs = new URLSearchParams({ status, ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)) });
  const { data, mutate } = useApi<ArchList>(`/archive?${qs}`);
  const [sel, setSel] = useState<string[]>([]);
  const [preview, setPreview] = useState<Arch | null>(null);
  const [purge, setPurge] = useState(false);
  const [busy, setBusy] = useState(false);
  const [format, setFormat] = useState("csv");
  const toast = useToast();
  const edit = canUse(me, "log_archive", "edit"), full = !!data?.canFull;
  const act = async (action: string, ids = sel) => { try { const r = await post<{ done: string[]; skipped: { reason: string }[] }>("/archive/action", { ids, action }); toast({ tone: r.skipped.length ? "info" : "ok", text: `${r.done.length} done${r.skipped.length ? `, ${r.skipped.length} skipped: ${[...new Set(r.skipped.map((s) => s.reason))].join("; ")}` : ""}` }); setSel([]); mutate(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  return (
    <div>
      <PageHeader title="Archive log management" subtitle="Activity logs older than the retention window are compressed, verified with SHA-256 and moved here. Archives can be searched, previewed, downloaded and restored. Deletion is never automatic unless you turn it on." info={<Lock className="size-4" />}
        actions={edit && <Button loading={busy} icon={<Archive className="size-4" />} onClick={async () => { setBusy(true); try { const r = await post<{ rows: number; error?: string }>("/archive/run", {}); toast({ tone: r.error ? "bad" : "ok", text: r.error ?? (r.rows ? `${r.rows} records archived and verified` : "Nothing old enough to archive") }); mutate(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false); }}>Archive now</Button>} />
      {data && <div className="mb-5 grid gap-3 sm:grid-cols-4">
        <div className="card p-4"><div className="text-xs muted">Active log records</div><div className="text-2xl font-extrabold"><AnimatedNumber value={data.active} /></div></div>
        <div className="card p-4"><div className="text-xs muted">Ready to archive (older than {data.settings.retentionDays} days)</div><div className="text-2xl font-extrabold"><AnimatedNumber value={data.eligible} /></div></div>
        <div className="card p-4"><div className="text-xs muted">{status === "ACTIVE" ? "Archives" : "In recycle bin"}</div><div className="text-2xl font-extrabold"><AnimatedNumber value={data.totals.archives} /></div></div>
        <div className="card p-4"><div className="text-xs muted">Archive size</div><div className="text-2xl font-extrabold">{fmtSize(data.totals.size)}</div><div className="text-xs muted">{fmtSize(data.totals.rawSize)} before compression</div></div>
      </div>}
      <div className="mb-4"><Tabs value={tab} onChange={(t) => { setTab(t); setSel([]); }} tabs={[{ key: "archives", label: "Archives" }, { key: "search", label: "Search" }, { key: "recycle", label: "Recycle bin" }, { key: "jobs", label: "Archive jobs" }, { key: "deletions", label: "Deletion record" }, ...(full ? [{ key: "settings" as const, label: "Retention settings" }] : [])]} /></div>
      {(tab === "archives" || tab === "recycle") && (
        <>
          <div className="mb-3 flex flex-wrap items-end gap-2">
            <Field label="From"><Input type="date" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} /></Field>
            <Field label="To"><Input type="date" value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })} /></Field>
            <Field label="Module"><Select value={filters.module} onChange={(e) => setFilters({ ...filters, module: e.target.value })}><option value="">All</option>{MODULES.map((m) => <option key={m} value={m}>{human(m)}</option>)}</Select></Field>
            <Field label="Person"><Select value={filters.userId} onChange={(e) => setFilters({ ...filters, userId: e.target.value })}><option value="">Anyone</option>{data?.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
            {tab === "archives" && <div className="ms-auto flex items-end gap-2"><Select className="w-24" value={format} onChange={(e) => setFormat(e.target.value)}>{["csv", "xlsx", "json", "txt", "pdf"].map((f) => <option key={f} value={f}>{f.toUpperCase()}</option>)}</Select>
              <Button variant="ghost" icon={<Download className="size-4" />} disabled={!data?.rows.length} onClick={() => downloadPost("/archive/bulk-download", sel.length ? { ids: sel, format } : { all: true, format }, "audit-archives.zip").catch((e) => toast({ tone: "bad", text: errorText(e) }))}>{sel.length ? `Download ${sel.length}` : "Download all"}</Button></div>}
          </div>
          {sel.length > 0 && full && <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border bg-(--surface-2) px-4 py-2 text-sm"><b>{sel.length} selected</b>
            {tab === "archives" ? <><Button size="sm" variant="ghost" icon={<Trash2 className="size-4" />} onClick={() => act("recycle")}>Move to recycle bin</Button><Button size="sm" variant="ghost" icon={<Lock className="size-4" />} onClick={() => act("hold")}>Legal hold</Button><Button size="sm" variant="ghost" onClick={() => act("release")}>Release hold</Button><Button size="sm" variant="ghost" icon={<RotateCcw className="size-4" />} onClick={() => act("restore")}>Restore to active log</Button></>
              : <><Button size="sm" variant="ghost" icon={<Undo2 className="size-4" />} onClick={() => act("unrecycle")}>Put back</Button>{me?.level === "super" && <Button size="sm" variant="danger" icon={<Trash2 className="size-4" />} onClick={() => setPurge(true)}>Delete permanently</Button>}</>}
          </div>}
          {!data ? <Skeleton className="h-64" /> : !data.rows.length ? <Empty icon={<Archive className="size-6" />} title={tab === "recycle" ? "Recycle bin is empty" : "No archives yet"} text={tab === "recycle" ? undefined : `Logs older than ${data.settings.retentionDays} days are archived ${data.settings.autoArchive ? "every night" : "when you press Archive now"}.`} /> : (
            <div className="card overflow-x-auto"><table className="w-full text-sm">
              <thead><tr className="text-left text-xs muted"><th className="p-3"><input type="checkbox" aria-label="Select all" checked={sel.length === data.rows.length} onChange={(e) => setSel(e.target.checked ? data.rows.map((r) => r.id) : [])} /></th><th className="p-3">Period</th><th className="p-3">Records</th><th className="p-3">Size</th><th className="p-3">Modules</th><th className="p-3">Protection</th><th className="p-3" /></tr></thead>
              <tbody>{data.rows.map((a) => (
                <tr key={a.id} className="border-t">
                  <td className="p-3"><input type="checkbox" aria-label="Select" checked={sel.includes(a.id)} onChange={(e) => setSel(e.target.checked ? [...sel, a.id] : sel.filter((x) => x !== a.id))} /></td>
                  <td className="p-3"><div className="font-semibold">{fmtDate(a.fromAt)} – {fmtDate(a.toAt)}</div><div className="font-mono text-[11px] muted" title={a.sha256}>SHA-256 {a.sha256.slice(0, 16)}…</div></td>
                  <td className="p-3 tabular-nums">{a.rows.toLocaleString(numLocale())}</td>
                  <td className="p-3">{fmtSize(a.size)}<div className="text-xs muted">{Math.round((1 - a.size / Math.max(1, a.rawSize)) * 100)}% smaller</div></td>
                  <td className="p-3 text-xs">{a.modules.slice(0, 5).map(human).join(", ")}{a.modules.length > 5 ? ` +${a.modules.length - 5}` : ""}</td>
                  <td className="p-3">{a.legalHold && <Badge tone="bad">Legal hold</Badge>} {a.protectedUntil && <Badge tone="warn">Protected until {fmtDate(a.protectedUntil)}</Badge>}{!a.legalHold && !a.protectedUntil && <span className="text-xs muted">Standard</span>}{a.recycledAt && <div className="text-xs muted">Recycled {timeAgo(a.recycledAt)}</div>}</td>
                  <td className="p-3"><div className="flex justify-end gap-1"><Button size="sm" variant="ghost" icon={<Eye className="size-4" />} onClick={() => setPreview(a)}>Preview</Button><a className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm hover:bg-(--surface-2)" href={`/api/archive/${a.id}/download?format=${format}`}><Download className="size-4" />{format.toUpperCase()}</a></div></td>
                </tr>))}</tbody>
            </table></div>
          )}
        </>
      )}
      {tab === "search" && <ArchiveSearch people={data?.people ?? []} />}
      {tab === "jobs" && <ArchiveJobs />}
      {tab === "deletions" && <Deletions />}
      {tab === "settings" && data && <ArchiveSettings s={data.settings} onSaved={mutate} />}
      {preview && <ArchivePreview a={preview} onClose={() => setPreview(null)} />}
      {purge && <PurgeModal ids={sel} onClose={() => setPurge(false)} onDone={() => { setPurge(false); setSel([]); mutate(); }} />}
    </div>
  );
}

function LogTable({ rows }: { rows: LogRow[] }) {
  return <div className="max-h-[60vh] overflow-auto rounded-xl border"><table className="w-full text-xs"><thead className="sticky top-0 z-1 bg-(--surface-solid)"><tr className="text-left">{["When", "Who", "Action", "Record", "IP"].map((h) => <th key={h} className="border-b px-3 py-2">{h}</th>)}</tr></thead>
    <tbody>{rows.map((r) => <tr key={`${r.archiveId ?? ""}${r.id}`} className="odd:bg-(--accent)/3"><td className="whitespace-nowrap border-b px-3 py-1.5">{fmtDateTime(r.at)}</td><td className="border-b px-3 py-1.5">{r.actorEmail ?? "System"}</td><td className="border-b px-3 py-1.5 font-mono">{r.action}</td><td className="border-b px-3 py-1.5">{[r.entityType, r.entityId?.slice(0, 8)].filter(Boolean).join(" ")}</td><td className="border-b px-3 py-1.5">{r.ip ?? ""}</td></tr>)}</tbody></table></div>;
}

function ArchivePreview({ a, onClose }: { a: Arch; onClose: () => void }) {
  const { data } = useApi<{ integrity: string; rows: LogRow[]; total: number }>(`/archive/${a.id}/preview`);
  return (
    <Modal wide open onClose={onClose} title={`Archive ${fmtDate(a.fromAt)} – ${fmtDate(a.toAt)}`}>
      {!data ? <Skeleton className="h-64" /> : <>
        <div className="mb-3 flex items-center gap-2 text-sm">{data.integrity === "VERIFIED" ? <Badge tone="ok"><ShieldCheck className="mr-1 inline size-3.5" />Integrity verified</Badge> : <Badge tone="bad">Checksum mismatch</Badge>}<span className="muted">Showing {data.rows.length} of {data.total.toLocaleString(numLocale())} records</span></div>
        <LogTable rows={data.rows} />
      </>}
    </Modal>
  );
}

function ArchiveSearch({ people }: { people: { id: string; name: string }[] }) {
  const [f, setF] = useState({ q: "", userId: "", module: "" });
  const [go, setGo] = useState<string | null>(null);
  const { data, isLoading } = useApi<{ hits: LogRow[]; truncated: boolean }>(go);
  return (
    <div>
      <form className="mb-3 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); setGo(`/archive/search?${new URLSearchParams(Object.fromEntries(Object.entries(f).filter(([, v]) => v)))}`); }}>
        <Field label="Text"><Input value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder="Action, e-mail or record id" /></Field>
        <Field label="Person"><Select value={f.userId} onChange={(e) => setF({ ...f, userId: e.target.value })}><option value="">Anyone</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
        <Field label="Module"><Select value={f.module} onChange={(e) => setF({ ...f, module: e.target.value })}><option value="">All</option>{MODULES.map((m) => <option key={m} value={m}>{human(m)}</option>)}</Select></Field>
        <Button type="submit" icon={<Search className="size-4" />}>Search archives</Button>
      </form>
      {isLoading ? <Skeleton className="h-48" /> : data && (data.hits.length ? <><LogTable rows={data.hits} />{data.truncated && <p className="mt-2 text-xs muted">Showing the first 300 matches. Narrow the search to see more.</p>}</> : <Empty title="No archived records match" />)}
    </div>
  );
}

function ArchiveJobs() {
  const { data } = useApi<{ id: string; kind: string; status: string; rows: number; error: string | null; startedAt: string; finishedAt: string | null }[]>("/archive/jobs");
  if (!data) return <Skeleton className="h-48" />;
  if (!data.length) return <Empty icon={<History className="size-6" />} title="No archive jobs yet" />;
  return <div className="card overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs muted"><th className="p-3">Started</th><th className="p-3">Kind</th><th className="p-3">Result</th><th className="p-3">Records</th><th className="p-3">Note</th></tr></thead>
    <tbody>{data.map((j) => <tr key={j.id} className="border-t"><td className="p-3">{fmtDateTime(j.startedAt)}</td><td className="p-3">{human(j.kind)}</td><td className="p-3"><Badge tone={j.status === "DONE" ? "ok" : j.status === "FAILED" ? "bad" : "neutral"}>{human(j.status)}</Badge></td><td className="p-3">{j.rows.toLocaleString(numLocale())}</td><td className="p-3 text-xs">{j.error ?? ""}</td></tr>)}</tbody></table></div>;
}

function Deletions() {
  const { data } = useApi<{ rows: { id: string; archiveId: string; sha256: string; rows: number; fromAt: string; toAt: string; byEmail: string; reason: string | null; hash: string; at: string }[]; intact: boolean }>("/archive/deletions");
  if (!data) return <Skeleton className="h-48" />;
  return (
    <div>
      <div className="mb-3 flex items-center gap-2 text-sm">{data.intact ? <Badge tone="ok"><ShieldCheck className="mr-1 inline size-3.5" />Chain intact</Badge> : <Badge tone="bad">Chain broken</Badge>}<span className="muted">Every permanent deletion is recorded here with a hash linked to the previous one, so the record cannot be altered unnoticed.</span></div>
      {!data.rows.length ? <Empty title="Nothing has been deleted" /> : <div className="card overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs muted"><th className="p-3">When</th><th className="p-3">By</th><th className="p-3">Archive period</th><th className="p-3">Records</th><th className="p-3">Reason</th><th className="p-3">Hash</th></tr></thead>
        <tbody>{data.rows.map((r) => <tr key={r.id} className="border-t"><td className="p-3">{fmtDateTime(r.at)}</td><td className="p-3">{r.byEmail}</td><td className="p-3">{fmtDate(r.fromAt)} – {fmtDate(r.toAt)}</td><td className="p-3">{r.rows}</td><td className="p-3">{r.reason ?? ""}</td><td className="p-3 font-mono text-[11px]">{r.hash.slice(0, 16)}…</td></tr>)}</tbody></table></div>}
    </div>
  );
}

function ArchiveSettings({ s, onSaved }: { s: Settings; onSaved: () => void }) {
  const [f, setF] = useState(s);
  const toast = useToast();
  return (
    <div className="card max-w-2xl space-y-4 p-5">
      <Field label="Keep activity in the live log for (days)" hint="Older records are archived."><Input type="number" min={1} max={365} value={f.retentionDays} onChange={(e) => setF({ ...f, retentionDays: Number(e.target.value) })} /></Field>
      <ToggleRow checked={f.autoArchive} onChange={(v) => setF({ ...f, autoArchive: v })} label="Archive automatically every night" />
      <Field label="Protected retention (days)" hint="Security, sign-in, user, contract, purchase order and invoice records cannot be deleted before this. Minimum 365."><Input type="number" min={365} max={3650} value={f.protectedRetentionDays} onChange={(e) => setF({ ...f, protectedRetentionDays: Number(e.target.value) })} /></Field>
      <Field label="Recycle bin keeps archives for (days)"><Input type="number" min={7} max={365} value={f.recycleDays} onChange={(e) => setF({ ...f, recycleDays: Number(e.target.value) })} /></Field>
      <div className="rounded-xl border p-3"><ToggleRow checked={f.autoDeleteDays != null} onChange={(v) => setF({ ...f, autoDeleteDays: v ? 1095 : null })} label="Move old archives to the recycle bin automatically" />
        {f.autoDeleteDays != null && <Field className="mt-3" label="After (days)" hint="Archives under legal hold or protected retention are always skipped."><Input type="number" min={30} max={3650} value={f.autoDeleteDays} onChange={(e) => setF({ ...f, autoDeleteDays: Number(e.target.value) })} /></Field>}
        <p className="mt-2 text-xs muted">Off by default. Permanent deletion always needs a Super Admin to re-enter their password.</p></div>
      <Button onClick={async () => { try { await put("/archive/settings", f); toast({ tone: "ok", text: "Retention settings saved" }); onSaved(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } }}>Save settings</Button>
    </div>
  );
}

function PurgeModal({ ids, onClose, onDone }: { ids: string[]; onClose: () => void; onDone: () => void }) {
  const [password, setPassword] = useState(""); const [reason, setReason] = useState(""); const [ok, setOk] = useState(false); const [busy, setBusy] = useState(false);
  const toast = useToast();
  return (
    <Modal open onClose={onClose} title={`Delete ${ids.length} archive(s) permanently`} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="danger" disabled={!ok || !password} loading={busy} onClick={async () => { setBusy(true); try { const r = await post<{ deleted: string[]; skipped: { reason: string }[] }>("/archive/purge", { ids, password, reason: reason || undefined }); toast({ tone: "ok", text: `${r.deleted.length} deleted${r.skipped.length ? `, ${r.skipped.length} skipped` : ""}` }); onDone(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false); }}>Delete permanently</Button></>}>
      <div className="space-y-4">
        <p className="text-sm">This cannot be undone. A record of the deletion, with each archive&apos;s checksum, is kept in the deletion record.</p>
        <Field label="Reason"><Input value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <Field required label="Your password"><Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} />I understand these archives will be gone for good.</label>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- Storage
type Storage = { areas: { key: string; label: string; bytes: number; files: number }[]; used: number; limitBytes: number | null; percent: number | null; growth: { month: string; bytes: number }[]; recommendations: { key: string; text: string; bytes: number; action: boolean }[]; notTracked: string[] };

export function StorageDashboard() {
  const { data, mutate } = useApi<Storage>("/storage");
  const toast = useToast();
  if (!data) return <Skeleton className="h-96" />;
  const gmax = Math.max(1, ...data.growth.map((g) => g.bytes));
  return (
    <div>
      <PageHeader title="Storage" subtitle="What your organisation stores, how fast it grows, and what can be cleaned up." />
      <div className="mb-5 grid gap-5 lg:grid-cols-[1fr_2fr]">
        <div className="card flex flex-col items-center justify-center p-6">
          <div className="relative size-44">
            <svg viewBox="0 0 100 100" className="size-full -rotate-90"><circle cx="50" cy="50" r="42" fill="none" strokeWidth="12" className="stroke-(--accent)/10" />
              <motion.circle cx="50" cy="50" r="42" fill="none" strokeWidth="12" strokeLinecap="round" className={cx((data.percent ?? 0) > 85 ? "stroke-red-500" : "stroke-(--accent)")} strokeDasharray={2 * Math.PI * 42} initial={{ strokeDashoffset: 2 * Math.PI * 42 }} animate={{ strokeDashoffset: 2 * Math.PI * 42 * (1 - Math.min(1, (data.percent ?? 0) / 100)) }} transition={{ duration: 1 }} /></svg>
            <div className="absolute inset-0 grid place-items-center text-center"><div><div className="text-2xl font-extrabold">{fmtSize(data.used)}</div><div className="text-xs muted">{data.limitBytes ? `of ${fmtSize(data.limitBytes)} (${data.percent}%)` : "no plan limit set"}</div></div></div>
          </div>
        </div>
        <Bars label="By area" rows={data.areas.map((a) => ({ k: a.label, n: a.bytes }))} value={fmtSize} />
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="card p-5"><div className="mb-3 text-sm font-semibold">New files per month</div>
          {!data.growth.length ? <p className="text-sm muted">No files stored in the last 12 months.</p> : <div className="flex h-40 items-end gap-2">{data.growth.map((g, i) => <div key={g.month} className="flex h-full flex-1 flex-col justify-end" title={`${g.month}: ${fmtSize(g.bytes)}`}><motion.div initial={{ height: 0 }} animate={{ height: `${(g.bytes / gmax) * 100}%` }} transition={{ duration: 0.5, delay: i * 0.04 }} className="min-h-[2px] rounded-t-md bg-gradient-to-t from-(--accent) to-(--accent)/50" /><span className="mt-1 text-center text-[10px] muted">{g.month.slice(2)}</span></div>)}</div>}
        </div>
        <div className="card p-5"><div className="mb-3 text-sm font-semibold">Recommendations</div>
          {!data.recommendations.length ? <p className="text-sm muted">Nothing to clean up right now.</p> : data.recommendations.map((r) => <div key={r.key} className="mb-2 flex items-center gap-2 rounded-xl border p-3 text-sm"><span className="flex-1">{r.text}{r.bytes ? ` (${fmtSize(r.bytes)})` : ""}</span>{r.action && <Button size="sm" variant="ghost" onClick={async () => { try { const x = await post<{ removed: number }>("/storage/cleanup", { kind: r.key }); toast({ tone: "ok", text: `${x.removed} file(s) removed` }); mutate(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } }}>Clean up</Button>}</div>)}
          <p className="mt-3 text-xs muted">Not counted here: {data.notTracked.join("; ")}.</p>
        </div>
      </div>
      <div className="card mt-5 overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs muted"><th className="p-3">Area</th><th className="p-3 text-right">Items</th><th className="p-3 text-right">Size</th></tr></thead><tbody>{data.areas.map((a) => <tr key={a.key} className="border-t"><td className="p-3">{a.label}</td><td className="p-3 text-right tabular-nums">{a.files.toLocaleString(numLocale())}</td><td className="p-3 text-right tabular-nums">{fmtSize(a.bytes)}</td></tr>)}</tbody></table></div>
    </div>
  );
}

export function ConsoleStorage() {
  const { data } = useApi<{ databaseBytes: number; tenants: { id: string; name: string; fileBytes: number; archiveBytes: number; activeLogs: number; limitGb: number | null }[] }>("/console/storage");
  if (!data) return <Skeleton className="h-96" />;
  return (
    <div>
      <PageHeader title="Storage" subtitle="Space used per client. Only sizes are shown, never client content." />
      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <div className="card p-4"><div className="text-xs muted">Database</div><div className="text-2xl font-extrabold">{fmtSize(data.databaseBytes)}</div></div>
        <div className="card p-4"><div className="text-xs muted">Client files</div><div className="text-2xl font-extrabold">{fmtSize(data.tenants.reduce((a, t) => a + t.fileBytes, 0))}</div></div>
        <div className="card p-4"><div className="text-xs muted">Log archives</div><div className="text-2xl font-extrabold">{fmtSize(data.tenants.reduce((a, t) => a + t.archiveBytes, 0))}</div></div>
      </div>
      <div className="card overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs muted"><th className="p-3">Client</th><th className="p-3 text-right">Files</th><th className="p-3 text-right">Archives</th><th className="p-3 text-right">Live log records</th><th className="p-3">Plan limit</th></tr></thead>
        <tbody>{data.tenants.map((t) => { const used = t.fileBytes + t.archiveBytes; const pct = t.limitGb ? (used / (t.limitGb * 1024 ** 3)) * 100 : null; return <tr key={t.id} className="border-t"><td className="p-3 font-semibold">{t.name}</td><td className="p-3 text-right">{fmtSize(t.fileBytes)}</td><td className="p-3 text-right">{fmtSize(t.archiveBytes)}</td><td className="p-3 text-right">{t.activeLogs.toLocaleString(numLocale())}</td><td className="p-3">{t.limitGb ? <div className="flex items-center gap-2"><div className="h-2 w-28 overflow-hidden rounded bg-white/10"><div className={cx("h-full", (pct ?? 0) > 85 ? "bg-red-500" : "bg-(--accent)")} style={{ width: `${Math.min(100, pct ?? 0)}%` }} /></div><span className="text-xs">{pct!.toFixed(1)}% of {t.limitGb} GB</span></div> : <span className="muted">No limit</span>}</td></tr>; })}</tbody></table></div>
    </div>
  );
}

// ---------------------------------------------------------------- Workflow builder
type WStep = { id: string; type: string; config: Record<string, unknown> };
type Wf = { id: string; name: string; description: string | null; trigger: string; config: Record<string, unknown>; steps: WStep[]; status: string; version: number; versions: { version: number; at: string }[]; lastRunAt: string | null; updatedAt: string; runs: Record<string, number> };
type WfList = { rows: Wf[]; triggers: Record<string, string>; actions: Record<string, string>; statuses: { key: string; label: string }[]; people: { id: string; name: string }[] };
type Run = { id: string; version: number; status: string; log: { at: string; step: number; type: string; result: string }[]; test: boolean; error: string | null; startedAt: string; finishedAt: string | null };
const COND_FIELDS = ["status", "category", "priority", "client", "industry", "countryCount", "quotedValue", "classification", "source"];
const COND_OPS: Record<string, string> = { equals: "equals", not_equals: "is not", contains: "contains", gt: "greater than", lt: "less than", in: "is one of (comma separated)" };
const W_TONE: Record<string, "ok" | "warn" | "neutral" | "bad"> = { ACTIVE: "ok", PAUSED: "warn", DRAFT: "neutral", ARCHIVED: "neutral" };
const uid = () => Math.random().toString(36).slice(2, 10);

export function WorkflowsCenter() {
  const { data: me } = useMe();
  const { data, mutate } = useApi<WfList>("/workflows");
  const [open, setOpen] = useState<Wf | "new" | null>(null);
  const toast = useToast();
  const edit = canDo(me, "workflows", "edit"), full = canUse(me, "workflows", "full");
  const act = async (w: Wf, action: string, version?: number) => { try { await patch(`/workflows/${w.id}`, { action, version }); toast({ tone: "ok", text: action === "activate" ? "Workflow is live" : action === "pause" ? "Paused" : "Rolled back" }); mutate(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  return (
    <div>
      <PageHeader title="Workflows" subtitle="Automate routine steps: when something happens, check conditions, then notify, assign, change stage, start follow-ups, request approval, generate reports or add remarks. Test before you turn one on." actions={edit && <Button icon={<Plus className="size-4" />} onClick={() => setOpen("new")}>New workflow</Button>} />
      <WithArchive kind="workflow" onChanged={() => mutate()}>
      {!data ? <Skeleton className="h-64" /> : !data.rows.some((w) => w.status !== "ARCHIVED") ? <Empty icon={<WfIcon className="size-6" />} title="No workflows yet" text="Start with one rule, for example: when a new bid arrives with high priority, notify the Admins." /> : (
        <div className="grid gap-4 md:grid-cols-2">{data.rows.filter((w) => w.status !== "ARCHIVED").map((w) => (
          <div key={w.id} className="card p-5">
            <div className="flex items-center gap-2"><GitBranch className="size-4 text-(--accent)" /><button className="font-bold hover:underline" onClick={() => setOpen(w)}>{w.name}</button><Badge tone={W_TONE[w.status] ?? "neutral"}>{human(w.status)}</Badge><span className="ms-auto text-xs muted">v{w.version}</span></div>
            <div className="mt-1 text-sm muted">When: {data.triggers[w.trigger] ?? w.trigger}{w.trigger === "schedule.daily" ? ` at ${w.config.time}` : ""}</div>
            <ol className="mt-3 space-y-1 text-sm">{w.steps.slice(0, 5).map((s, i) => <li key={s.id} className="flex items-center gap-2"><span className="grid size-5 place-items-center rounded-full bg-(--surface-2) text-[10px] font-bold">{i + 1}</span>{data.actions[s.type] ?? s.type}</li>)}{w.steps.length > 5 && <li className="text-xs muted">+{w.steps.length - 5} more</li>}</ol>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs muted"><span>Runs: {Object.entries(w.runs).map(([k, v]) => `${v} ${k.toLowerCase()}`).join(", ") || "none"}</span>{w.lastRunAt && <span>· last {timeAgo(w.lastRunAt)}</span>}</div>
            {full && <div className="mt-3 flex gap-2">{w.status === "ACTIVE" ? <Button size="sm" variant="ghost" icon={<Pause className="size-4" />} onClick={() => act(w, "pause")}>Pause</Button> : <Button size="sm" icon={<Play className="size-4" />} onClick={() => act(w, "activate")}>Activate</Button>}<RecordActions size="sm" kind="workflow" id={w.id} archived={false} onDone={() => mutate()} /></div>}
          </div>))}</div>
      )}
      </WithArchive>
      {open && data && <WorkflowEditor w={open === "new" ? null : open} meta={data} canEdit={edit} canFull={full} onRollback={(v) => open !== "new" && act(open, "rollback", v)} onClose={() => setOpen(null)} onDone={() => { setOpen(null); mutate(); }} />}
    </div>
  );
}

function WorkflowEditor({ w, meta, canEdit, canFull, onRollback, onClose, onDone }: { w: Wf | null; meta: WfList; canEdit: boolean; canFull: boolean; onRollback: (v: number) => void; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ name: w?.name ?? "", description: w?.description ?? "", trigger: w?.trigger ?? "rfq.created", config: w?.config ?? {}, steps: w?.steps ?? [] as WStep[] });
  const [tab, setTab] = useState<"build" | "test" | "runs" | "versions">("build");
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const setStep = (i: number, p: Partial<WStep>) => setF({ ...f, steps: f.steps.map((s, j) => (j === i ? { ...s, ...p } : s)) });
  const setCfg = (i: number, k: string, v: unknown) => setStep(i, { config: { ...f.steps[i].config, [k]: v } });
  const move = (i: number, d: number) => { const s = [...f.steps]; const [x] = s.splice(i, 1); s.splice(i + d, 0, x); setF({ ...f, steps: s }); };
  const save = async () => {
    setBusy(true);
    try { if (w) await put(`/workflows/${w.id}`, { ...f, description: f.description || null }); else await post("/workflows", { ...f, description: f.description || null }); toast({ tone: "ok", text: w?.status === "ACTIVE" ? "Saved as a new version and paused. Test it, then activate." : "Saved" }); onDone(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
    setBusy(false);
  };
  return (
    <Modal wide open onClose={onClose} title={w ? `${w.name} · v${w.version}` : "New workflow"} footer={<><Button variant="ghost" onClick={onClose}>Close</Button>{canEdit && tab === "build" && <Button loading={busy} onClick={save}>Save</Button>}</>}>
      {w && <div className="mb-4"><Tabs value={tab} onChange={setTab} tabs={[{ key: "build", label: "Build" }, { key: "test", label: "Test" }, { key: "runs", label: "Runs" }, { key: "versions", label: "Versions" }]} /></div>}
      {tab === "build" && (
        <div className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2"><Field label="Name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field><Field label="Description"><Input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field></div>
          <div className="relative mx-auto max-w-2xl">
            <div className="rounded-2xl border-2 border-(--accent) bg-(--accent)/5 p-4">
              <div className="mb-2 text-xs font-bold uppercase tracking-wide text-(--accent)">When</div>
              <div className="flex flex-wrap gap-2"><Select className="w-64" value={f.trigger} onChange={(e) => setF({ ...f, trigger: e.target.value })}>{Object.entries(meta.triggers).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
                {f.trigger === "schedule.daily" && <Input type="time" className="w-32" value={String(f.config.time ?? "09:00")} onChange={(e) => setF({ ...f, config: { ...f.config, time: e.target.value } })} />}</div>
            </div>
            {f.steps.map((s, i) => (
              <div key={s.id}>
                <div className="mx-auto h-6 w-0.5 bg-(--border)" />
                <motion.div layout className={cx("rounded-2xl border p-4", s.type === "condition" && "border-amber-400 bg-amber-50/40", s.type === "delay" && "border-sky-300 bg-sky-50/40")}>
                  <div className="mb-2 flex items-center gap-2"><span className="grid size-6 place-items-center rounded-full bg-(--accent) text-xs font-bold text-(--accent-ink)">{i + 1}</span>
                    <Select className="w-56" value={s.type} onChange={(e) => setStep(i, { type: e.target.value, config: {} })}>{Object.entries(meta.actions).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
                    <span className="ms-auto flex">{i > 0 && <Button size="sm" variant="ghost" aria-label="Move up" icon={<ArrowUp className="size-4" />} onClick={() => move(i, -1)} />}{i < f.steps.length - 1 && <Button size="sm" variant="ghost" aria-label="Move down" icon={<ArrowDown className="size-4" />} onClick={() => move(i, 1)} />}<Button size="sm" variant="ghost" aria-label="Remove step" icon={<X className="size-4" />} onClick={() => setF({ ...f, steps: f.steps.filter((_, j) => j !== i) })} /></span></div>
                  <StepConfig s={s} meta={meta} set={(k, v) => setCfg(i, k, v)} />
                </motion.div>
              </div>
            ))}
            <div className="mx-auto h-6 w-0.5 bg-(--border)" />
            <div className="text-center"><Button size="sm" variant="ghost" icon={<Plus className="size-4" />} onClick={() => setF({ ...f, steps: [...f.steps, { id: uid(), type: "notify", config: { to: "owner", message: "" } }] })}>Add step</Button></div>
          </div>
          {w?.status === "ACTIVE" && <p className="text-center text-xs muted">Saving changes to a live workflow creates version {w.version + 1} and pauses it until it is activated again.</p>}
        </div>
      )}
      {tab === "test" && w && <WorkflowTest w={w} />}
      {tab === "runs" && w && <WorkflowRuns id={w.id} />}
      {tab === "versions" && w && (
        <div className="space-y-2 text-sm">
          <div className="rounded-xl border p-3"><b>v{w.version}</b> (current) · updated {fmtDateTime(w.updatedAt)}</div>
          {w.versions.slice().reverse().map((v) => <div key={v.version} className="flex items-center rounded-xl border p-3"><span><b>v{v.version}</b> · {fmtDateTime(v.at)}</span>{canFull && <Button size="sm" variant="ghost" className="ms-auto" icon={<RotateCcw className="size-4" />} onClick={() => onRollback(v.version)}>Roll back to this</Button>}</div>)}
          {!w.versions.length && <p className="muted">No earlier versions.</p>}
        </div>
      )}
    </Modal>
  );
}

function StepConfig({ s, meta, set }: { s: WStep; meta: WfList; set: (k: string, v: unknown) => void }) {
  const c = s.config;
  const { data: reports } = useApi<{ reports: { key: string; name: string }[] }>(s.type === "generate_report" ? "/reports/library" : null);
  switch (s.type) {
    case "condition": return <div className="flex flex-wrap gap-2"><Select className="w-40" value={String(c.field ?? "")} onChange={(e) => set("field", e.target.value)}><option value="">Field…</option>{COND_FIELDS.map((x) => <option key={x} value={x}>{human(x)}</option>)}</Select><Select className="w-48" value={String(c.op ?? "")} onChange={(e) => set("op", e.target.value)}><option value="">Operator…</option>{Object.entries(COND_OPS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select><Input className="w-48" value={String(c.value ?? "")} onChange={(e) => set("value", e.target.value)} placeholder="Value" /><p className="w-full text-xs muted">If the condition is not met, the workflow stops here.</p></div>;
    case "delay": return <div className="flex items-center gap-2 text-sm">Wait <Input type="number" min={1} max={720} className="w-24" value={Number(c.hours ?? 24)} onChange={(e) => set("hours", Number(e.target.value))} /> hours</div>;
    case "notify": return <div className="space-y-2"><div className="flex gap-2"><Select className="w-48" value={String(c.to ?? "owner")} onChange={(e) => set("to", e.target.value)}><option value="owner">Record owner</option><option value="managers">Admins of the team</option><option value="super_admins">Super Admins</option><option value="user">A specific person</option></Select>{c.to === "user" && <Select className="w-48" value={String(c.userId ?? "")} onChange={(e) => set("userId", e.target.value)}><option value="">Choose…</option>{meta.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>}</div><Textarea className="min-h-16" value={String(c.message ?? "")} onChange={(e) => set("message", e.target.value)} placeholder="Message. You can use {ref}, {title} and {client}." /></div>;
    case "assign": return <Select className="w-64" value={String(c.userId ?? "")} onChange={(e) => set("userId", e.target.value)}><option value="">Choose a person…</option>{meta.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>;
    case "set_status": return <Select className="w-64" value={String(c.to ?? "")} onChange={(e) => set("to", e.target.value)}><option value="">Choose a stage…</option>{meta.statuses.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</Select>;
    case "start_followup": return <Select className="w-64" value={String(c.mode ?? "SEMI")} onChange={(e) => set("mode", e.target.value)}><option value="SEMI">Semi-automatic (review before sending)</option><option value="REMINDER">Reminder to the owner only</option><option value="AUTO">Automatic</option></Select>;
    case "request_approval": return <p className="text-sm muted">Sends an approval request to the people who can approve in this team.</p>;
    case "generate_report": return <div className="flex flex-wrap gap-2"><Select className="w-72" value={String(c.reportKey ?? "")} onChange={(e) => set("reportKey", e.target.value)}><option value="">Choose a report…</option>{reports?.reports?.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}</Select><Select className="w-28" value={String(c.format ?? "xlsx")} onChange={(e) => set("format", e.target.value)}>{["xlsx", "csv", "pdf"].map((x) => <option key={x} value={x}>{x.toUpperCase()}</option>)}</Select><Select className="w-40" value={String(c.period ?? "last_7_days")} onChange={(e) => set("period", e.target.value)}><option value="today">Today</option><option value="last_7_days">Last 7 days</option><option value="this_month">This month</option><option value="last_month">Last month</option></Select></div>;
    case "add_remark": return <Textarea className="min-h-16" value={String(c.text ?? "")} onChange={(e) => set("text", e.target.value)} placeholder="Remark text" />;
    default: return null;
  }
}

function WorkflowTest({ w }: { w: Wf }) {
  const { data: bids } = useApi<{ id: string; ref: string; title: string }[]>(w.trigger.startsWith("rfq") ? null : "/bids");
  const { data: rfqs } = useApi<{ id: string; ref: string; title: string }[]>(w.trigger.startsWith("rfq") ? "/rfqs" : null);
  const [target, setTarget] = useState("");
  const [res, setRes] = useState<{ problems: string[]; run: Run | null } | null>(null);
  const toast = useToast();
  const list = (w.trigger.startsWith("rfq") ? rfqs : bids) ?? [];
  return (
    <div className="space-y-4">
      <p className="text-sm muted">Test mode walks through every step against a real record and shows what would happen. Nothing is changed and nobody is notified.</p>
      {w.trigger !== "schedule.daily" && <Field label={w.trigger.startsWith("rfq") ? "Request" : "Bid"}><Select value={target} onChange={(e) => setTarget(e.target.value)}><option value="">Choose…</option>{(Array.isArray(list) ? list : []).slice(0, 100).map((x) => <option key={x.id} value={x.id}>{x.ref} · {x.title}</option>)}</Select></Field>}
      <Button icon={<Play className="size-4" />} onClick={async () => { try { setRes(await post(`/workflows/${w.id}/test`, w.trigger.startsWith("rfq") ? { rfqId: target || undefined } : { bidId: target || undefined })); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } }}>Run test</Button>
      {res && <div className="space-y-2">{res.problems.length > 0 && <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{res.problems.map((p) => <div key={p}>{p}</div>)}</div>}{res.run && <RunLog run={res.run} />}</div>}
    </div>
  );
}

function RunLog({ run }: { run: Run }) {
  return <div className="rounded-xl border p-3"><div className="mb-2 flex items-center gap-2 text-sm"><Badge tone={run.status === "FAILED" ? "bad" : run.status === "WAITING" ? "info" : "ok"}>{run.test ? "Test" : human(run.status)}</Badge><span className="muted">v{run.version} · {fmtDateTime(run.startedAt)}</span></div>
    <ol className="space-y-1 text-sm">{run.log.map((l, i) => <li key={i}><span className="font-semibold">Step {l.step}</span> · {l.result}</li>)}</ol>{run.error && <div className="mt-2 text-sm text-red-600">{run.error}</div>}</div>;
}

function WorkflowRuns({ id }: { id: string }) {
  const { data, mutate } = useApi<Run[]>(`/workflows/${id}/runs`);
  const toast = useToast();
  if (!data) return <Skeleton className="h-48" />;
  if (!data.length) return <Empty title="No runs yet" />;
  return <div className="space-y-2">{data.map((r) => <div key={r.id}><RunLog run={r} />{r.status === "FAILED" && <Button size="sm" variant="ghost" className="mt-1" icon={<RotateCcw className="size-4" />} onClick={async () => { try { await post(`/workflows/runs/${r.id}/retry`); mutate(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } }}>Retry from the failed step</Button>}</div>)}</div>;
}


