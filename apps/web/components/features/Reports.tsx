"use client";
import { MasterOne } from "@/components/features/MasterPick";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { BI_SECTIONS, PROJECT_STATES } from "@sampbidx/core";
import { motion } from "motion/react";
import { ArrowRight, BarChart3, ChartPie, CalendarClock, Download, FileSpreadsheet, Lock, Pause, Play, Plus, Save, Star, Trash2, Wand2, X } from "lucide-react";
import { AnimatedNumber, Badge, Button, Empty, Field, Input, Modal, Select, Skeleton, Tabs, ToggleRow, errorText, useToast } from "@/components/ui";
import { del, patch, post } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { cx, fmtDateTime, numLocale } from "@/lib/format";
import { APP } from "@/lib/routing";
import { Picker, type Option } from "./ops/bits";
import { BI_PERIODS, biQuery } from "./bi/BiView";
import { Motif } from "./bi/Motif";
import { RecordActions, WithArchive } from "./records";

type Col = { key: string; label: string; type: string; sensitivity?: string };
type Def = { key: string; name: string; group: string; source: string; description: string; available: boolean; reason: string | null; groupBy?: string };
type Saved = { id: string; name: string; description: string | null; source: string; baseKey: string | null; config: Params; shared: boolean; favorite: boolean; mine: boolean; updatedAt: string };
type Library = { reports: Def[]; sources: { key: string; columns: Col[] }[]; saved: Saved[]; periods: { key: string; label: string }[]; basis: Record<string, string>; categories: Record<string, string>; access: { selling: boolean; cost: boolean; margin: boolean }; canEdit: boolean; canFull: boolean; pages: { key: string; path: string; name: string; text: string }[]; canExportPages: boolean };
type Choices = { clients: Option[]; countries: Option[]; methodologies: Option[]; people: Option[]; vendors: Option[]; projectStates: Option[] };
const pageHref = (key: string, q?: Record<string, string>) => { const s = BI_SECTIONS.find((x) => x.key === key); return `${APP}/analytics${s?.path ? `/${s.path}` : ""}${q ? `?${biQuery(q)}` : ""}`; };
type Params = { period?: string; from?: string; to?: string; basis?: string; compare?: boolean; status?: string[]; category?: string[]; clientGroup?: string; industry?: string; search?: string; clientIds?: string[]; ownerIds?: string[]; country?: string; vendorIds?: string[]; bidRef?: string; methodology?: string; projectState?: string[]; financial?: string; tat?: string; bi?: Record<string, string>; columns?: string[]; groupBy?: string | null; sort?: { key: string; dir: "asc" | "desc" }[]; calculated?: { key: string; label: string; formula: string }[]; source?: string };
type Metrics = { total: number; sent: number; won: number; partiallyWon: number; lost: number; pending: number; winRate: number | null; lossRate: number | null; responseRate: number | null; avgTurnaroundHours: number | null; quoted: Record<string, string> | null; awarded: Record<string, string> | null; lostValue: Record<string, string> | null };
type Result = { key: string; name: string; source: string; range: { from: string | null; to: string | null }; columns: Col[]; availableColumns: Col[]; groupBy: string | null; groups: Record<string, string | number | null>[] | null; metrics: Metrics | null; previous: Metrics | null; total: number; truncated: boolean; rows: Record<string, string | number | null>[]; hiddenSensitive: string[] };
type Exp = { id: string; name: string; format: string; structure: string; status: string; progress: number; rows: number | null; error: string | null; expiresAt: string | null; downloads: number; createdAt: string; scheduleId: string | null };
type Sched = { id: string; name: string; reportKey: string; format: string; frequency: string; weekday: number | null; monthDay: number | null; time: string; timezone: string; recipientIds: string[]; delivery: string; status: string; nextRunAt: string | null; lastRunAt: string | null; lastStatus: string | null; lastError: string | null; ownerId: string };

const SOURCE_LABEL: Record<string, string> = { bids: "Bids", rfqs: "Requests", components: "Mixed-method components", vendor_quotes: "Vendor quotations", purchase_orders: "Purchase orders", negotiations: "Negotiations", schedules: "Scheduled e-mails", audit: "User activity", followups: "Follow-ups", remarks: "Remarks and feedback" };
const STATUSES = ["draft", "under_analysis", "procurement_pending", "quotation_prepared", "approval_pending", "approved", "scheduled", "quotation_sent", "awaiting_response", "negotiation", "revised", "won", "partially_won", "lost", "on_hold", "cancelled", "expired", "no_bid", "converted_to_project"];
const human = (s: string) => s.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
const money = (m: Record<string, string> | null) => (m === null ? "Hidden" : Object.entries(m).map(([k, v]) => `${k} ${Number(v).toLocaleString(numLocale(), { maximumFractionDigits: 0 })}`).join(" · ") || "0");
const cell = (v: unknown, c: Col) => (v == null || v === "" ? "—" : c.type === "date" ? String(v).slice(0, 10) : c.key === "status" ? human(String(v)) : c.type === "percent" ? `${v}%` : String(v));
const EXPORTS = [["xlsx", "Excel workbook"], ["csv", "CSV"], ["pdf", "PDF"], ["html", "HTML"], ["json", "JSON"], ["zip", "ZIP bundle"]] as const;

/** Reporting and business intelligence center. Every figure comes from a server query in the person's own scope; restricted values never reach the browser. */
export function ReportsCenter() {
  const { data: lib, mutate } = useApi<Library>("/reports/library");
  const [tab, setTab] = useState<"library" | "builder" | "saved" | "schedules" | "exports">("library");
  const [running, setRunning] = useState<{ key: string; name: string; params: Params } | null>(null);
  useEffect(() => { const t = new URLSearchParams(window.location.search).get("tab"); if (t && ["library", "builder", "saved", "schedules", "exports"].includes(t)) setTab(t as typeof tab); }, []);
  if (!lib) return <Skeleton className="h-96" />;
  const groups = [...new Set(lib.reports.map((r) => r.group))];
  return (
    <div className="bi bi-reports space-y-5">
      <header className="bi-hero px-5 py-6 sm:px-8 sm:py-8"><Motif page="reports" /><h1 className="max-w-2xl text-3xl font-extrabold leading-tight tracking-tight text-balance md:text-[2.6rem]">Custom Reports &amp; Data Export</h1><p className="mt-2 max-w-xl text-sm leading-relaxed text-white/80 md:text-base">Ready reports, your own reports, every Analytics page as a file, and delivery every day, week or month. Values you are not allowed to see are left out on the server, also in every export.</p></header>
      <Tabs value={tab} onChange={setTab} tabs={[{ key: "library", label: `Library (${lib.reports.length})` }, ...(lib.canEdit ? [{ key: "builder" as const, label: "Custom builder" }] : []), { key: "saved", label: `Saved (${lib.saved.length})` }, ...(lib.canEdit ? [{ key: "schedules" as const, label: "Scheduled" }] : []), { key: "exports", label: "Exports" }]} />
      {tab === "library" && (
        <div className="space-y-6">
          {lib.pages.length > 0 && <section><h3 className="mb-2 text-xs font-semibold uppercase tracking-wider muted">Analytics pages</h3><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{lib.pages.map((p) => <Link key={p.key} href={pageHref(p.key)} className={cx("desk-panel group flex items-start gap-3 p-4 transition hover:-translate-y-0.5 hover:border-(--d1)", `bi-${p.key}`)}><span className="grid size-9 shrink-0 place-items-center rounded-xl bg-(--d1)/12 text-(--d1)"><ChartPie className="size-4" /></span><span className="min-w-0 flex-1"><span className="flex items-center gap-1 font-semibold">{p.name}<ArrowRight className="size-3.5 text-(--d1) transition group-hover:translate-x-1" /></span><span className="mt-0.5 block text-xs muted">{p.text}</span></span></Link>)}</div></section>}
          {groups.map((g) => (
            <section key={g}>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider muted">{g}</h3>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {lib.reports.filter((r) => r.group === g).map((r, i) => (
                  <motion.button key={r.key} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 8) * 0.03 }} disabled={!r.available} onClick={() => setRunning({ key: r.key, name: r.name, params: {} })}
                    className={cx("card group p-4 text-start transition", r.available ? "hover:-translate-y-0.5 hover:shadow-lg" : "opacity-60")}>
                    <div className="flex items-start gap-3">
                      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-(--accent)/12 text-(--accent)">{r.available ? <BarChart3 className="size-4" /> : <Lock className="size-4" />}</span>
                      <div className="min-w-0"><div className="font-semibold">{r.name}</div><p className="mt-0.5 text-xs muted">{r.reason ?? r.description}</p></div>
                    </div>
                  </motion.button>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
      {tab === "builder" && <Builder lib={lib} onSaved={() => { mutate(); setTab("saved"); }} />}
      {tab === "saved" && <WithArchive kind="report" onChanged={() => mutate()}>{lib.saved.length === 0 ? <Empty icon={<Save className="size-6" />} title="No saved reports yet" text="Build one in the custom builder, or save an Analytics page with its filters." /> : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {lib.saved.map((s) => (
            <div key={s.id} className="card p-4">
              <div className="flex items-start gap-2"><div className="min-w-0 flex-1"><div className="font-semibold">{s.name}</div><div className="text-xs muted">{s.source === "analytics" ? `Analytics: ${BI_SECTIONS.find((x) => `bi:${x.key}` === s.baseKey)?.name ?? ""}` : SOURCE_LABEL[s.source]} · updated {fmtDateTime(s.updatedAt)}</div></div>{s.shared && <Badge tone="info">Shared</Badge>}</div>
              {s.description && <p className="mt-2 text-sm muted">{s.description}</p>}
              <div className="mt-3 flex gap-2">
                {s.source === "analytics" ? <Link href={pageHref((s.baseKey ?? "").slice(3), s.config.bi)}><Button size="sm" variant="primary" tabIndex={-1}>Open</Button></Link> : <Button size="sm" variant="primary" onClick={() => setRunning({ key: `saved:${s.id}`, name: s.name, params: {} })}>Run</Button>}
                {s.mine && <Button size="sm" variant="ghost" aria-label="Favourite" icon={<Star className={cx("size-4", s.favorite && "fill-amber-400 text-amber-400")} />} onClick={async () => { await patch(`/reports/saved/${s.id}/favorite`); mutate(); }} />}
                {s.mine && <RecordActions compact size="sm" kind="report" id={s.id} archived={false} onDone={() => mutate()} />}
              </div>
            </div>
          ))}
        </div>
      )}</WithArchive>}
      {tab === "schedules" && <Schedules lib={lib} />}
      {tab === "exports" && <Exports />}
      {running && <Runner lib={lib} target={running} onClose={() => setRunning(null)} onExported={() => setTab("exports")} />}
    </div>
  );
}

const FINANCE: Option[] = [["quoted", "Quoted"], ["confirmed", "Confirmed (won)"], ["collected", "Payment received"], ["outstanding", "Payment outstanding"]].map(([value, label]) => ({ value, label })); const TAT: Option[] = [["met", "Within TAT"], ["missed", "TAT exceeded"], ["running", "Clock running"], ["overdue", "Overdue"], ["none", "Not measured"]].map(([value, label]) => ({ value, label }));
const PAGE_FORMATS = new Set(["xlsx", "csv", "pdf"]);
/** Filters that hang on other records: they narrow every kind of report to the bids that match. */
function MoreFilters({ lib, p, set, source }: { lib: Library; p: Params; set: (p: Params) => void; source: string }) {
  const { data: o } = useApi<Choices>("/bi/options", { dedupingInterval: 60_000 }); const many = (k: "clientIds" | "ownerIds" | "vendorIds" | "projectState", label: string, options: Option[] | undefined) => options?.length ? <Field label={label}><Picker multiple label={label} placeholder="Any" options={options} value={p[k] ?? []} onChange={(v) => set({ ...p, [k]: v.length ? v : undefined })} /></Field> : null; const one = (k: "country" | "methodology" | "financial" | "tat", label: string, options: Option[] | undefined) => options?.length ? <Field label={label}><Picker label={label} placeholder="Any" options={options} value={p[k] ? [p[k]!] : []} onChange={(v) => set({ ...p, [k]: v[0] || undefined })} /></Field> : null; const bids = ["bids", "components"].includes(source);
  if (["audit", "schedules"].includes(source)) return null;
  return <>{(bids || source === "rfqs") && many("clientIds", "Client", o?.clients)}{bids && many("ownerIds", "Employee", o?.people)}{bids && one("country", "Country", o?.countries)}<Field label="Bid ID"><Input value={p.bidRef ?? ""} placeholder="BID-" onChange={(e) => set({ ...p, bidRef: e.target.value || undefined })} /></Field>{one("methodology", "Methodology", o?.methodologies)}{many("vendorIds", "Vendor", o?.vendors)}{many("projectState", "Project status", o?.projectStates?.length ? Object.entries(PROJECT_STATES).map(([value, label]) => ({ value, label })) : [])}{lib.access.selling && one("financial", "Financial status", FINANCE)}{one("tat", "TAT status", TAT)}</>;
}
function Filters({ lib, p, set, source }: { lib: Library; p: Params; set: (p: Params) => void; source: string }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Field label="Period"><Select value={p.period ?? "all"} onChange={(e) => set({ ...p, period: e.target.value })}>{lib.periods.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</Select></Field>
      {p.period === "custom" && <><Field label="From"><Input type="date" value={p.from ?? ""} onChange={(e) => set({ ...p, from: e.target.value })} /></Field><Field label="To"><Input type="date" value={p.to ?? ""} onChange={(e) => set({ ...p, to: e.target.value })} /></Field></>}
      {source === "bids" && <Field label="Date basis"><Select value={p.basis ?? "created"} onChange={(e) => set({ ...p, basis: e.target.value })}>{Object.entries(lib.basis).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>}
      {["bids", "components"].includes(source) && <Field label="Study type"><Select value={p.category?.[0] ?? ""} onChange={(e) => set({ ...p, category: e.target.value ? [e.target.value] : undefined })}><option value="">All study types</option>{Object.entries(lib.categories).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>}
      {["bids", "components"].includes(source) && <Field label="Status"><Select value={p.status?.length === 1 ? p.status[0] : ""} onChange={(e) => set({ ...p, status: e.target.value ? [e.target.value] : undefined })}><option value="">{p.status && p.status.length > 1 ? "Report preset" : "All statuses"}</option>{STATUSES.map((s) => <option key={s} value={s}>{human(s)}</option>)}</Select></Field>}
      {source === "bids" && <Field label="Client group"><Input value={p.clientGroup ?? ""} onChange={(e) => set({ ...p, clientGroup: e.target.value || undefined })} placeholder="Any" /></Field>}
      {source === "bids" && <Field label="Industry"><MasterOne list="industries" label="Industry" placeholder="Any" value={p.industry ?? ""} onChange={(v) => set({ ...p, industry: v || undefined })} /></Field>}
      {["bids", "components"].includes(source) && <Field label="Search"><Input value={p.search ?? ""} onChange={(e) => set({ ...p, search: e.target.value || undefined })} placeholder="Reference or title" /></Field>}
      <MoreFilters lib={lib} p={p} set={set} source={source} />
    </div>
  );
}

function MetricTiles({ m, prev }: { m: Metrics; prev: Metrics | null }) {
  const delta = (a: number | null, b: number | null | undefined) => (a == null || b == null ? null : Math.round((a - b) * 10) / 10);
  const tiles: [string, number | null, string, number | null][] = [
    ["Bids", m.total, "", delta(m.total, prev?.total)], ["Sent", m.sent, "", delta(m.sent, prev?.sent)], ["Won + partial", m.won + m.partiallyWon, "", prev ? delta(m.won + m.partiallyWon, prev.won + prev.partiallyWon) : null],
    ["Lost", m.lost, "", delta(m.lost, prev?.lost)], ["Win rate", m.winRate, "%", delta(m.winRate, prev?.winRate)], ["Response rate", m.responseRate, "%", delta(m.responseRate, prev?.responseRate)], ["Avg turnaround", m.avgTurnaroundHours, " h", delta(m.avgTurnaroundHours, prev?.avgTurnaroundHours)],
  ];
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        {tiles.map(([l, v, suf, d]) => (
          <div key={l} className="rounded-xl border p-3">
            <div className="text-[11px] muted">{l}</div>
            <div className="text-xl font-bold">{v == null ? "n/a" : <AnimatedNumber value={v} decimals={suf === "%" || suf === " h" ? 1 : 0} suffix={suf} />}</div>
            {d != null && <div className={cx("text-[11px]", d > 0 ? "text-emerald-600" : d < 0 ? "text-red-600" : "muted")}>{d > 0 ? "▲" : d < 0 ? "▼" : "•"} {Math.abs(d)} vs previous</div>}
          </div>
        ))}
      </div>
      {m.quoted !== null && <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs"><span><b>Quoted:</b> {money(m.quoted)}</span><span><b>Awarded:</b> {money(m.awarded)}</span><span><b>Lost opportunity:</b> {money(m.lostValue)}</span><span className="muted">Values are per currency; no exchange rates applied.</span></div>}
      <p className="text-[11px] muted">Win rate = (won + partially won) ÷ decided bids (won, partial, lost). Pending, on-hold, cancelled and no-bid are excluded.</p>
    </div>
  );
}

function GroupChart({ res }: { res: Result }) {
  if (!res.groups?.length) return null;
  const top = res.groups.slice(0, 12);
  const max = Math.max(...top.map((g) => Number(g.count) || 0), 1);
  const label = res.availableColumns.find((c) => c.key === res.groupBy)?.label ?? res.groupBy;
  return (
    <div className="rounded-xl border p-4">
      <div className="mb-3 text-sm font-semibold">By {label}</div>
      <div className="space-y-1.5">
        {top.map((g, i) => (
          <div key={String(g[res.groupBy!])} className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-3 text-xs">
            <span className="truncate" title={String(g[res.groupBy!])}>{res.groupBy === "status" ? human(String(g[res.groupBy!])) : String(g[res.groupBy!])}</span>
            <div className="relative h-5 overflow-hidden rounded-md bg-(--accent)/8">
              <motion.div initial={{ width: 0 }} animate={{ width: `${(Number(g.count) / max) * 100}%` }} transition={{ duration: 0.6, delay: i * 0.04 }} className="h-full rounded-md bg-gradient-to-r from-(--accent) to-(--accent)/60 shadow-[inset_0_-2px_0_rgba(0,0,0,.15)]" />
              {g.won != null && Number(g.count) > 0 && <motion.div initial={{ width: 0 }} animate={{ width: `${(Number(g.won) / max) * 100}%` }} transition={{ duration: 0.6, delay: 0.2 + i * 0.04 }} className="absolute inset-y-0 start-0 rounded-md bg-emerald-500/80" />}
            </div>
            <span className="tabular-nums">{g.count}{g.winRate != null && <span className="muted"> · {g.winRate}% won</span>}</span>
          </div>
        ))}
      </div>
      {res.groups[0]?.won != null && <div className="mt-2 flex gap-4 text-[11px] muted"><span className="flex items-center gap-1"><i className="size-2 rounded-full bg-(--accent)" /> all bids</span><span className="flex items-center gap-1"><i className="size-2 rounded-full bg-emerald-500" /> won or partial</span></div>}
    </div>
  );
}

function ResultTable({ res }: { res: Result }) {
  return (
    <div className="overflow-auto rounded-xl border">
      <table className="w-full text-xs">
        <thead className="sticky top-0 z-1 bg-(--surface-solid)"><tr>{res.columns.map((c) => <th key={c.key} className="whitespace-nowrap border-b px-3 py-2 text-start font-semibold">{c.label}</th>)}</tr></thead>
        <tbody>{res.rows.map((r, i) => <tr key={i} className="odd:bg-(--accent)/3">{res.columns.map((c) => <td key={c.key} className={cx("whitespace-nowrap border-b px-3 py-1.5", ["money", "number", "percent", "hours"].includes(c.type) && "text-end tabular-nums")}>{cell(r[c.key], c)}</td>)}</tr>)}</tbody>
      </table>
      {!res.rows.length && <div className="p-6 text-center text-sm muted">No records match these filters.</div>}
    </div>
  );
}

function ExportMenu({ target, params, onDone, source }: { target: string; params: Params; onDone: () => void; source: string }) {
  const toast = useToast();
  const [format, setFormat] = useState("xlsx");
  const [structure, setStructure] = useState("SHEETS");
  const [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); try { await post("/reports/exports", { key: target, params, format, structure }); toast({ tone: "ok", text: "Export started. You will be notified when it is ready." }); onDone(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false); };
  return (
    <div className="flex flex-wrap items-end gap-2">
      <Field label="Format"><Select value={format} onChange={(e) => setFormat(e.target.value)}>{EXPORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      {source === "bids" && format === "xlsx" && <Field label="Categories"><Select value={structure} onChange={(e) => setStructure(e.target.value)}><option value="SHEETS">Separate sheets per category</option><option value="COMBINED">One combined register</option><option value="FILES">Separate files (ZIP)</option></Select></Field>}
      <Button variant="primary" icon={<Download className="size-4" />} loading={busy} onClick={go}>Export</Button>
    </div>
  );
}

function Runner({ lib, target, onClose, onExported }: { lib: Library; target: { key: string; name: string; params: Params }; onClose: () => void; onExported: () => void }) {
  const toast = useToast();
  const def = lib.reports.find((r) => r.key === target.key);
  const [p, setP] = useState<Params>({ period: "all", ...target.params });
  const [res, setRes] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (params = p) => { setBusy(true); try { setRes(await post<Result>("/reports/run", { key: target.key, params })); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false); };
  useEffect(() => { run(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const source = res?.source ?? def?.source ?? "bids";
  return (
    <Modal open wide onClose={onClose} title={<span className="flex items-center gap-2"><FileSpreadsheet className="size-5 text-(--accent)" />{target.name}</span>}>
      <div className="space-y-4">
        {def && <p className="text-sm muted">{def.description}</p>}
        <Filters lib={lib} p={p} set={setP} source={source} />
        <div className="flex flex-wrap items-center gap-3">
          {source === "bids" && <ToggleRow checked={!!p.compare} onChange={(v) => setP({ ...p, compare: v })} label="Compare with the previous period" />}
          {res && <Field label="Group by"><Select value={p.groupBy ?? res.groupBy ?? ""} onChange={(e) => setP({ ...p, groupBy: e.target.value || null })}><option value="">No grouping</option>{res.availableColumns.filter((c) => ["text"].includes(c.type)).map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</Select></Field>}
          <Button variant="primary" loading={busy} onClick={() => run()}>Run report</Button>
        </div>
        {!res && <Skeleton className="h-48" />}
        {res && (
          <>
            <div className="text-xs muted">{res.total} record(s){res.range.from ? ` from ${res.range.from.slice(0, 10)} to ${res.range.to?.slice(0, 10)}` : ", all time"}{res.truncated && ". Showing the first 500 here; exports include everything."}</div>
            {res.hiddenSensitive.length > 0 && <div className="flex items-center gap-2 rounded-lg bg-amber-500/10 px-3 py-2 text-xs"><Lock className="size-3.5" />Not included for your access level: {res.hiddenSensitive.join(", ")}</div>}
            {res.metrics && <MetricTiles m={res.metrics} prev={res.previous} />}
            <GroupChart res={res} />
            <ResultTable res={res} />
            <div className="border-t pt-3"><ExportMenu target={target.key} params={p} source={source} onDone={() => { onClose(); onExported(); }} /></div>
          </>
        )}
      </div>
    </Modal>
  );
}

function Builder({ lib, onSaved }: { lib: Library; onSaved: () => void }) {
  const toast = useToast();
  const [source, setSource] = useState(lib.sources[0]?.key ?? "bids");
  const cols = lib.sources.find((s) => s.key === source)?.columns ?? [];
  const [p, setP] = useState<Params>({ period: "all", columns: cols.slice(0, 8).map((c) => c.key) });
  const [calc, setCalc] = useState<{ key: string; label: string; formula: string }[]>([]);
  const [res, setRes] = useState<Result | null>(null);
  const [name, setName] = useState("");
  const [shared, setShared] = useState(false);
  const [busy, setBusy] = useState(false);
  const params = useMemo(() => ({ ...p, calculated: calc.filter((c) => c.key && c.formula), source }), [p, calc, source]);
  useEffect(() => { setP((x) => ({ ...x, columns: cols.slice(0, 8).map((c) => c.key), groupBy: null, sort: [] })); setRes(null); }, [source]); // eslint-disable-line react-hooks/exhaustive-deps
  const preview = async () => { setBusy(true); try { setRes(await post<Result>("/reports/run", { key: "custom", params, limit: 200 })); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false); };
  const save = async () => { try { await post("/reports/saved", { name, source, config: params, shared }); toast({ tone: "ok", text: "Report saved" }); onSaved(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  const toggleCol = (k: string) => setP({ ...p, columns: p.columns?.includes(k) ? p.columns.filter((x) => x !== k) : [...(p.columns ?? []), k] });
  return (
    <div className="grid gap-5 lg:grid-cols-[22rem_1fr]">
      <div className="card space-y-4 p-4">
        <Field label="Data source"><Select value={source} onChange={(e) => setSource(e.target.value)}>{lib.sources.map((s) => <option key={s.key} value={s.key}>{SOURCE_LABEL[s.key] ?? s.key}</option>)}</Select></Field>
        <div>
          <div className="mb-1 text-xs font-semibold">Columns (in order)</div>
          <div className="max-h-56 space-y-0.5 overflow-auto rounded-lg border p-2">
            {cols.map((c) => <label key={c.key} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!p.columns?.includes(c.key)} onChange={() => toggleCol(c.key)} />{c.label}{c.sensitivity && <Lock className="size-3 muted" />}</label>)}
          </div>
          <p className="mt-1 text-[11px] muted">Only columns you are allowed to see are listed.</p>
        </div>
        <Field label="Group by"><Select value={p.groupBy ?? ""} onChange={(e) => setP({ ...p, groupBy: e.target.value || null })}><option value="">No grouping</option>{cols.filter((c) => c.type === "text").map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</Select></Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Sort by"><Select value={p.sort?.[0]?.key ?? ""} onChange={(e) => setP({ ...p, sort: e.target.value ? [{ key: e.target.value, dir: p.sort?.[0]?.dir ?? "desc" }] : [] })}><option value="">Default</option>{cols.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</Select></Field>
          <Field label="Direction"><Select value={p.sort?.[0]?.dir ?? "desc"} onChange={(e) => p.sort?.[0] && setP({ ...p, sort: [{ key: p.sort[0].key, dir: e.target.value as "asc" | "desc" }] })}><option value="desc">Descending</option><option value="asc">Ascending</option></Select></Field>
        </div>
        <div>
          <div className="mb-1 flex items-center justify-between text-xs font-semibold">Calculated fields<Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setCalc([...calc, { key: `calc${calc.length + 1}`, label: "", formula: "" }])}>Add</Button></div>
          {calc.map((c, i) => (
            <div key={i} className="mb-2 grid grid-cols-[1fr_auto] gap-1">
              <Input placeholder="Label" value={c.label} onChange={(e) => setCalc(calc.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
              <Button size="sm" variant="ghost" aria-label="Remove" icon={<X className="size-4" />} onClick={() => setCalc(calc.filter((_, j) => j !== i))} />
              <Input className="col-span-2 font-mono text-xs" placeholder="e.g. awardedValue / quotedValue * 100" value={c.formula} onChange={(e) => setCalc(calc.map((x, j) => (j === i ? { ...x, formula: e.target.value } : x)))} />
            </div>
          ))}
          <p className="text-[11px] muted">Formulas use + − × ÷, brackets and functions like round(), min(), max(), if(). Column names are the field keys.</p>
        </div>
        <Button variant="primary" icon={<Wand2 className="size-4" />} loading={busy} onClick={preview} className="w-full">Preview</Button>
      </div>
      <div className="space-y-4">
        <div className="card p-4"><Filters lib={lib} p={p} set={setP} source={source} /></div>
        {!res ? <Empty icon={<BarChart3 className="size-6" />} title="Choose columns and preview" text="Your report runs on live data with your permissions." /> : (
          <>
            <GroupChart res={res} />
            <ResultTable res={res} />
            <div className="card flex flex-wrap items-end gap-3 p-4">
              <Field required label="Report name" className="min-w-60 flex-1"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Monthly pipeline by owner" /></Field>
              {lib.canFull && <ToggleRow checked={shared} onChange={setShared} label="Share with my organisation" />}
              <Button variant="primary" icon={<Save className="size-4" />} disabled={name.trim().length < 2} onClick={save}>Save report</Button>
            </div>
            <div className="card p-4"><ExportMenu target="custom" params={params} source={source} onDone={() => toast({ tone: "info", text: "See the Exports tab" })} /></div>
          </>
        )}
      </div>
    </div>
  );
}

function Schedules({ lib }: { lib: Library }) {
  const toast = useToast();
  const { data, mutate } = useApi<Sched[]>("/reports/schedules");
  const { data: people } = useApi<{ id: string; name: string; email: string }[]>("/reports/recipients");
  const [open, setOpen] = useState(false);
  const blank = { name: "", reportKey: lib.reports.find((r) => r.available)?.key ?? "", format: "xlsx", frequency: "WEEKLY", weekday: 1, monthDay: 1, time: "09:00", timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, recipientIds: [] as string[], delivery: "LINK", period: "last_week" };
  const [f, setF] = useState<typeof blank & { bi?: Record<string, string> }>(blank); const isPage = f.reportKey.startsWith("bi:"); const page = (k: string) => k.startsWith("bi:") || lib.saved.some((x) => `saved:${x.id}` === k && x.source === "analytics"); const pageName = (k: string) => lib.pages.find((p) => `bi:${p.key}` === k)?.name ?? lib.saved.find((s) => `saved:${s.id}` === k)?.name;
  // "Schedule" on an Analytics page arrives here with its dates and filters.
  useEffect(() => { const u = new URLSearchParams(window.location.search), page = u.get("page"); if (!page || !lib.pages.some((p) => p.key === page)) return; const bi = Object.fromEntries(new URLSearchParams(u.get("bi") ?? "")); setF((x) => ({ ...x, name: lib.pages.find((p) => p.key === page)!.name, reportKey: `bi:${page}`, format: "pdf", period: bi.period && bi.period !== "custom" ? bi.period : "last_month", bi })); setOpen(true); window.history.replaceState(null, "", `${window.location.pathname}?tab=schedules`); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async () => { try { const r = await post<Sched>("/reports/schedules", { name: f.name, reportKey: f.reportKey, params: isPage ? { bi: Object.fromEntries(Object.entries({ ...f.bi, period: f.period }).filter(([k]) => k !== "from" && k !== "to")) } : f.reportKey.startsWith("saved:") ? {} : { period: f.period }, format: f.format, frequency: f.frequency, weekday: f.frequency === "WEEKLY" ? f.weekday : null, monthDay: ["MONTHLY", "QUARTERLY"].includes(f.frequency) ? f.monthDay : null, time: f.time, timezone: f.timezone, recipientIds: f.recipientIds, delivery: f.delivery }); toast({ tone: "ok", text: r.status === "PENDING_APPROVAL" ? "Saved. It starts once approved." : "Schedule created" }); setOpen(false); setF(blank); mutate(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  const act = async (s: Sched, action: string) => { try { await patch(`/reports/schedules/${s.id}`, { action }); toast({ tone: "ok", text: action === "run_now" ? "Report generated and delivered" : "Updated" }); mutate(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  const name = (id: string) => people?.find((p) => p.id === id)?.name ?? "Someone outside your scope";
  const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between"><p className="text-sm muted">Each recipient receives a copy built with their own access level, so nobody receives values they cannot see. E-mail delivery needs a connected SMTP server; otherwise an in-app link is sent.</p><Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>New schedule</Button></div>
      {!data ? <Skeleton className="h-40" /> : data.length === 0 ? <Empty icon={<CalendarClock className="size-6" />} title="No scheduled reports" /> : (
        <div className="space-y-2">
          {data.map((s) => (
            <div key={s.id} className="card flex flex-wrap items-center gap-3 p-4">
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{s.name} <Badge tone={s.status === "ACTIVE" ? "ok" : s.status === "PENDING_APPROVAL" ? "warn" : "neutral"}>{human(s.status.toLowerCase())}</Badge></div>
                <div className="text-xs muted">{lib.reports.find((r) => r.key === s.reportKey)?.name ?? pageName(s.reportKey) ?? s.reportKey} · {s.format.toUpperCase()} · {human(s.frequency.toLowerCase())}{s.weekday != null && s.frequency === "WEEKLY" ? ` on ${DAYS[s.weekday]}` : ""}{s.monthDay ? ` on day ${s.monthDay}` : ""} at {s.time} {s.timezone} · {s.delivery === "EMAIL" ? "e-mail attachment" : "secure link"} · {s.recipientIds.length ? s.recipientIds.map(name).join(", ") : "only me"}</div>
                <div className="text-xs muted">{s.nextRunAt ? `Next run ${fmtDateTime(s.nextRunAt)}` : "Not scheduled"}{s.lastRunAt && ` · last run ${fmtDateTime(s.lastRunAt)} (${s.lastStatus})`}</div>
                {s.lastError && <div className="text-[11px] muted">{s.lastError}</div>}
              </div>
              {s.status === "PENDING_APPROVAL" && lib.canFull && <Button size="sm" variant="primary" onClick={() => act(s, "approve")}>Approve</Button>}
              {s.status === "ACTIVE" && <Button size="sm" variant="ghost" icon={<Pause className="size-4" />} onClick={() => act(s, "pause")}>Pause</Button>}
              {s.status === "PAUSED" && <Button size="sm" variant="ghost" icon={<Play className="size-4" />} onClick={() => act(s, "resume")}>Resume</Button>}
              {s.status !== "PENDING_APPROVAL" && <Button size="sm" onClick={() => act(s, "run_now")}>Run now</Button>}
              <Button size="sm" variant="ghost" aria-label="Delete" icon={<Trash2 className="size-4" />} onClick={async () => { await del(`/reports/schedules/${s.id}`); mutate(); }} />
            </div>
          ))}
        </div>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="Schedule a report" footer={<><Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button variant="primary" disabled={f.name.length < 2 || !f.reportKey} onClick={save}>Save schedule</Button></>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field required label="Name" className="sm:col-span-2"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Weekly pipeline for management" /></Field>
          <Field required label="Report"><Select value={f.reportKey} onChange={(e) => setF({ ...f, reportKey: e.target.value, bi: undefined, format: page(e.target.value) && !PAGE_FORMATS.has(f.format) ? "pdf" : f.format })}>{lib.canExportPages && lib.pages.length > 0 && <optgroup label="Analytics pages">{lib.pages.map((x) => <option key={x.key} value={`bi:${x.key}`}>{x.name}</option>)}</optgroup>}{lib.saved.length > 0 && <optgroup label="Saved reports">{lib.saved.filter((x) => lib.canExportPages || x.source !== "analytics").map((x) => <option key={x.id} value={`saved:${x.id}`}>{x.name}</option>)}</optgroup>}<optgroup label="Report library">{lib.reports.filter((x) => x.available).map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}</optgroup></Select></Field>
          {!f.reportKey.startsWith("saved:") && <Field label="Data period"><Select value={f.period} onChange={(e) => setF({ ...f, period: e.target.value })}>{(isPage ? BI_PERIODS.map(([key, label]) => ({ key, label })) : lib.periods.filter((p) => p.key !== "custom")).map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}</Select></Field>}
          <Field label="Frequency"><Select value={f.frequency} onChange={(e) => setF({ ...f, frequency: e.target.value })}><option value="DAILY">Daily</option><option value="WEEKLY">Weekly</option><option value="MONTHLY">Monthly</option><option value="QUARTERLY">Quarterly</option></Select></Field>
          {f.frequency === "WEEKLY" && <Field label="Day"><Select value={f.weekday} onChange={(e) => setF({ ...f, weekday: Number(e.target.value) })}>{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</Select></Field>}
          {["MONTHLY", "QUARTERLY"].includes(f.frequency) && <Field label="Day of month"><Input type="number" min={1} max={28} value={f.monthDay} onChange={(e) => setF({ ...f, monthDay: Number(e.target.value) })} /></Field>}
          <Field label="Time"><Input type="time" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} /></Field>
          <Field label="Time zone"><MasterOne list="timeZones" label="Time zone" value={f.timezone} onChange={(v) => setF({ ...f, timezone: v })} /></Field>
          <Field label="Format"><Select value={f.format} onChange={(e) => setF({ ...f, format: e.target.value })}>{EXPORTS.filter(([k]) => !page(f.reportKey) || PAGE_FORMATS.has(k)).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          <Field label="Delivery"><Select value={f.delivery} onChange={(e) => setF({ ...f, delivery: e.target.value })}><option value="LINK">Secure link (expires in 7 days)</option><option value="EMAIL">E-mail attachment</option></Select></Field>
          <Field label="Recipients (people in your scope)" className="sm:col-span-2">
            <div className="max-h-40 overflow-auto rounded-lg border p-2">{people?.map((p) => <label key={p.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.recipientIds.includes(p.id)} onChange={() => setF({ ...f, recipientIds: f.recipientIds.includes(p.id) ? f.recipientIds.filter((x) => x !== p.id) : [...f.recipientIds, p.id] })} />{p.name} <span className="muted text-xs">{p.email}</span></label>)}</div>
          </Field>
          {!lib.canFull && f.recipientIds.length > 0 && <p className="text-xs text-amber-600 sm:col-span-2">Sending to others needs approval from someone with full report access.</p>}
        </div>
      </Modal>
    </div>
  );
}

function Exports() {
  const { data, mutate } = useApi<Exp[]>("/reports/exports");
  const busy = data?.some((e) => ["QUEUED", "RUNNING"].includes(e.status));
  useEffect(() => { if (!busy) return; const t = setInterval(() => mutate(), 1500); return () => clearInterval(t); }, [busy, mutate]);
  if (!data) return <Skeleton className="h-40" />;
  if (!data.length) return <Empty icon={<Download className="size-6" />} title="No exports yet" text="Run a report and choose Export." />;
  return (
    <div className="card divide-y">
      {data.map((e) => (
        <div key={e.id} className="flex flex-wrap items-center gap-3 p-3">
          <span className="grid size-9 place-items-center rounded-lg bg-(--accent)/12 text-[10px] font-bold uppercase text-(--accent)">{e.format}</span>
          <div className="min-w-0 flex-1">
            <div className="font-medium">{e.name}{e.scheduleId && <Badge tone="info" className="ms-2">Scheduled</Badge>}</div>
            <div className="text-xs muted">{fmtDateTime(e.createdAt)}{e.rows != null && ` · ${e.rows} rows`}{e.expiresAt && e.status === "DONE" && ` · expires ${fmtDateTime(e.expiresAt)}`}{e.downloads ? ` · downloaded ${e.downloads}×` : ""}</div>
            {["QUEUED", "RUNNING"].includes(e.status) && <div className="mt-1 h-1.5 w-48 overflow-hidden rounded-full bg-(--accent)/10"><motion.div className="h-full bg-(--accent)" animate={{ width: `${Math.max(5, e.progress)}%` }} /></div>}
            {e.error && <div className="text-xs text-red-600">{e.error}</div>}
          </div>
          <Badge tone={e.status === "DONE" ? "ok" : e.status === "FAILED" ? "bad" : "info"}>{human(e.status.toLowerCase())}</Badge>
          {e.status === "DONE" && (!e.expiresAt || new Date(e.expiresAt) > new Date()) && <a className="btn-soft inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-sm font-medium text-(--accent) hover:bg-(--accent)/10" href={`/api/reports/exports/${e.id}/download`}><Download className="size-4" />Download</a>}
        </div>
      ))}
    </div>
  );
}
