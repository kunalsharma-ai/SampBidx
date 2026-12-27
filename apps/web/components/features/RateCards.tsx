"use client";
import { CurrencyOne, MasterOne } from "@/components/features/MasterPick";
import { One } from "./ops/bits";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AlertTriangle, ArrowLeft, CheckCircle2, Copy, Download, FileSpreadsheet, GitCompareArrows, History, Plus, Power, Send, Trash2, Upload, Users } from "lucide-react";
import { countryCode, formatByKey, listColumns, SCOPE_LABEL, type CardBasis, type CardMatch, type CardRule, type RateLine, type RateMarket, type RateSegment, readRateKey } from "@sampbidx/core";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Skeleton, Tabs, Textarea, errorText, useToast } from "@/components/ui";
import { FileReaderBox, keepOriginal, MarketsPanel, SegmentsPanel, Summary, UploadCardModal, type Parsed } from "./ratecards/Segments";
import { CompareVersions, RulesPanel } from "./ratecards/Rules";
import { isSurveyService, serviceOptions, ReplaceList, ServicePanel, useServiceList, type Service } from "./ratecards/Services";
import { post, put } from "@/lib/api";
import { canDo, canUse, useApi, useMe } from "@/lib/hooks";
import { fmtDate, fmtDateTime, timeAgo } from "@/lib/format";
import { RecordActions, WithArchive } from "./records";
import { CompanyName } from "@/components/features/logos/Mark";

type Kind = "CLIENT" | "VENDOR";
type Row = { service: string | null; id: string; kind: Kind; name: string; scope: keyof typeof SCOPE_LABEL; company: string | null; currency: string; version: number; status: string; validFrom: string | null; validTo: string | null; lineCount: number; segmentCount: number; marketCount: number; panels: string[]; assigned: number; versionsCount: number; conflicts: number; active: boolean; updatedAt: string };
type Card = {
  archivedAt: string | null;
  service: string | null;
  id: string; kind: Kind; name: string; scope: keyof typeof SCOPE_LABEL; companyId: string | null; company: { id: string; name: string; code: string } | null; bidId: string | null; currency: string; version: number; status: string;
  validFrom: string | null; validTo: string | null; minimumCharge: string | null; terms: string | null; lines: RateLine[]; segments: RateSegment[]; markets: RateMarket[]; missingRule: string; syncMode: string; versions: { version: number; lines: RateLine[]; segments?: RateSegment[]; approvedAt: string; note: string | null; sourceFileId?: string | null }[];
  assignments: { id: string; clientId: string | null; clientGroup: string | null; client: { name: string; code: string } | null; overrides: Record<string, string> }[]; conflicts: { a: string; b: string; reason: string }[];
  canEdit: boolean; canApprove: boolean; updatedAt: string; active: boolean; basis: CardBasis; match: CardMatch; rules: CardRule[]; priority: number; sourceFileId: string | null; files: { id: string; name: string }[];
};
const STATUS_TONE: Record<string, "neutral" | "info" | "ok" | "warn" | "bad"> = { DRAFT: "neutral", PENDING: "info", APPROVED: "ok", EXPIRED: "warn" };
const RULES: Record<string, string> = { exact: "Exact match only", nearest: "Nearest slab (marked estimated)", round_up: "Round up to next slab", round_down: "Round down to previous slab", interpolate: "Interpolate between slabs", manual: "Ask for a manual rate" };
type RateCol = { k: keyof RateLine; label: string; w: string; num?: boolean };
const GENERAL_COLS: RateCol[] = [
  { k: "country", label: "Country", w: "w-16" }, { k: "audience", label: "Audience", w: "w-32" }, { k: "component", label: "Component", w: "w-28" },
  { k: "loiMin", label: "LOI from", w: "w-16", num: true }, { k: "loiMax", label: "LOI to", w: "w-16", num: true }, { k: "irMin", label: "IR from", w: "w-16", num: true }, { k: "irMax", label: "IR to", w: "w-16", num: true },
  { k: "minQty", label: "Qty from", w: "w-16", num: true }, { k: "maxQty", label: "Qty to", w: "w-16", num: true }, { k: "rate", label: "Rate", w: "w-20" },
];
const serviceName = (list: Service[], key: string | null) => (key ? list.find((x) => x.key === key)?.name ?? formatByKey(key)?.name ?? key.replace(/^own:/, "").replace(/^./, (c) => c.toUpperCase()) : "All surveys");
const human = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, " ");

export function RateCardList({ base }: { base: string }) {
  const { data: me } = useMe();
  const vendorOk = canUse(me, "view_costs");
  const sellOk = canUse(me, "view_selling");
  const [kind, setKind] = useState<Kind>(sellOk || !vendorOk ? "CLIENT" : "VENDOR");
  const [q, setQ] = useState("");
  const { data, isLoading, error } = useApi<Row[]>(`/rate-cards?kind=${kind}${q ? `&q=${encodeURIComponent(q)}` : ""}`);
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [uploading, setUploading] = useState<{ service: Service | null } | null>(null);
  const canEdit = canDo(me, "rate_cards", "edit"); const services = useServiceList();
  return (
    <div className="space-y-5">
      <PageHeader title="Rate cards" subtitle="Prices for every service. Approved cards price your bids; edits need approval."
        actions={canEdit && <><Button variant="ghost" onClick={() => setImporting(true)}>Import a price list</Button><Button variant="outline" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>New rate card</Button><Button variant="primary" icon={<Upload className="size-4" />} onClick={() => setUploading({ service: null })}>Upload rate card</Button></>} />
      <WithArchive kind="rate_card">
      <div className="flex flex-wrap items-center gap-3">
        <Tabs value={kind} onChange={setKind} tabs={[...(sellOk ? [{ key: "CLIENT" as Kind, label: "Client rate cards" }] : []), ...(vendorOk ? [{ key: "VENDOR" as Kind, label: "Vendor rate cards" }] : [])]} />
        <Input className="ms-auto w-64" placeholder="Search by name" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {isLoading && <Skeleton className="h-40" />}
      {error && <Empty title="Not available" text={errorText(error)} />}
      {data && !q && <ServicePanel cards={data} base={base} canEdit={canEdit} onUpload={(service) => setUploading({ service })} />}
      {data?.length === 0 && <Empty icon={<FileSpreadsheet className="size-6" />} title="No rate cards yet" text="Upload a rate card for a service above as HTML, Word, Excel or CSV, or build one here. Bids use its prices once it is approved." action={canEdit && <Button icon={<Upload className="size-4" />} onClick={() => setUploading({ service: null })}>Upload rate card</Button>} />}
      {!!data?.length && (
        <div className="card overflow-x-auto"><table className="tbl text-sm"><thead><tr><th>Name</th><th>Service</th><th>Applies to</th><th>Rates</th><th>Valid</th><th>Version</th><th>Status</th></tr></thead>
          <tbody>{data.map((r) => (
            <tr key={r.id}><td><Link className="font-semibold text-(--accent) hover:underline" href={`${base}/rate-cards/${r.id}`}>{r.name}</Link><div className="text-xs muted">{SCOPE_LABEL[r.scope]}</div></td><td>{serviceName(services, r.service)}</td>
              <td>{r.company ?? (r.assigned ? `${r.assigned} assignment(s)` : "—")}</td><td>{r.segmentCount > 0 ? <><b>{r.segmentCount}</b> segments{r.marketCount > 0 && <>, <b>{r.marketCount}</b> countries</>}<div className="max-w-72 truncate text-xs muted" data-no-translate>{r.panels.join(", ")}</div>{r.lineCount > 0 && <div className="text-xs muted">{r.lineCount} more rates</div>}</> : r.lineCount} {r.conflicts > 0 && <Badge tone="warn">{r.conflicts} conflicts</Badge>}</td>
              <td className="text-xs">{r.validFrom || r.validTo ? `${fmtDate(r.validFrom)} – ${fmtDate(r.validTo)}` : "Open-ended"}</td><td>v{r.version}</td><td><Badge tone={STATUS_TONE[r.status]}>{human(r.status)}</Badge>{!r.active && <> <Badge tone="warn">Switched off</Badge></>}</td></tr>
          ))}</tbody></table></div>
      )}
      </WithArchive>
      {creating && <CardModal kind={kind} base={base} onClose={() => setCreating(false)} />}
      {uploading && <UploadCardModal kind={kind} base={base} service={uploading.service} onClose={() => setUploading(null)} />}
      {importing && <ImportModal kind={kind} base={base} onClose={() => setImporting(false)} />}
    </div>
  );
}

function CompanyPicker({ kind, value, onChange }: { kind: "clients" | "vendors"; value: string; onChange: (v: string) => void }) {
  const { data } = useApi<{ id: string; name: string; code: string }[]>(`/companies?kind=${kind}`);
  return <Select value={value} onChange={(e) => onChange(e.target.value)}><option value="">Choose…</option>{(data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name} ({c.code})</option>)}</Select>;
}

function CardModal({ kind, base, onClose, lines = [], from = null }: { kind: Kind; base: string; onClose: () => void; lines?: RateLine[]; from?: Parsed | null }) {
  const router = useRouter();
  const toast = useToast();
  const [f, setF] = useState({ service: "", name: "", scope: "INDIVIDUAL", companyId: "", currency: "USD", missingRule: "nearest", validFrom: "", validTo: "" });
  const [busy, setBusy] = useState(false); const services = useServiceList();
  return (
    <Modal open onClose={onClose} title={kind === "CLIENT" ? "New client rate card" : "New vendor rate card"} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={async () => {
      setBusy(true);
      try { const c = await post<{ id: string }>("/rate-cards", { kind, ...f, service: f.service || null, companyId: f.companyId || null, validFrom: f.validFrom || null, validTo: f.validTo || null, lines, sourceFileId: await keepOriginal(from) }); router.push(`${base}/rate-cards/${c.id}`); } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
      setBusy(false);
    }}>Create</Button></>}>
      <div className="space-y-3">
        <Field required label="Name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder={kind === "CLIENT" ? "e.g. Standard panel rates 2027" : "e.g. Vendor B2C rates"} /></Field>
        <Field label="Service"><One label="Service" options={serviceOptions(services)} placeholder="All surveys (price per complete)" value={f.service} onChange={(v) => setF({ ...f, service: v })} /></Field>
        {kind === "CLIENT" && <Field label="Type"><Select value={f.scope} onChange={(e) => setF({ ...f, scope: e.target.value })}>{(["INDIVIDUAL", "SHARED", "GROUP", "MASTER"] as const).map((s) => <option key={s} value={s}>{SCOPE_LABEL[s]}</option>)}</Select></Field>}
        {(kind === "VENDOR" || f.scope === "INDIVIDUAL") && <Field label={kind === "VENDOR" ? "Vendor" : "Client"}><CompanyPicker kind={kind === "VENDOR" ? "vendors" : "clients"} value={f.companyId} onChange={(v) => setF({ ...f, companyId: v })} /></Field>}
        <div className="grid gap-3 sm:grid-cols-3"><Field label="Currency"><CurrencyOne value={f.currency} onChange={(v) => setF({ ...f, currency: v })} /></Field><Field label="Valid from"><Input type="date" value={f.validFrom} onChange={(e) => setF({ ...f, validFrom: e.target.value })} /></Field><Field label="Valid to"><Input type="date" value={f.validTo} onChange={(e) => setF({ ...f, validTo: e.target.value })} /></Field></div>
        <Field label="When a combination is missing"><Select value={f.missingRule} onChange={(e) => setF({ ...f, missingRule: e.target.value })}>{Object.entries(RULES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        {lines.length > 0 && <div className="text-sm muted">{lines.length} imported rates will be added as a draft.</div>}
      </div>
    </Modal>
  );
}

function ImportModal({ kind, base, onClose }: { kind: Kind; base: string; onClose: () => void }) {
  const [p, setP] = useState<Parsed | null>(null); const [create, setCreate] = useState(false); const lines = p?.lines ?? [];
  if (create && p) return <CardModal kind={kind} base={base} lines={lines} from={p} onClose={onClose} />;
  return (
    <Modal open onClose={onClose} wide title="Import rates" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!lines.length} onClick={() => setCreate(true)}>Use {lines.length} valid rates</Button></>}>
      <div className="space-y-3">
        <p className="text-sm muted">Upload a list with one price in each row and columns such as Country, Audience, LOI, IR, Quantity and Rate. You see what was read before anything is saved.</p>
        <FileReaderBox list kind={kind} onRead={setP} />
        {p && <Summary p={p} />}
        {lines.length > 0 && <div className="max-h-64 overflow-auto rounded-lg border"><table className="tbl text-xs"><thead><tr>{GENERAL_COLS.map((c) => <th key={c.k}>{c.label}</th>)}</tr></thead><tbody>{lines.slice(0, 200).map((l) => <tr key={l.id}>{GENERAL_COLS.map((c) => <td key={c.k} data-no-translate>{String(l[c.k] ?? "")}</td>)}</tr>)}</tbody></table></div>}
      </div>
    </Modal>
  );
}

export function RateCardDetail({ base, id }: { base: string; id: string }) {
  const router = useRouter();
  const toast = useToast();
  const { data: c, mutate } = useApi<Card>(`/rate-cards/${id}`);
  const [chosen, setTab] = useState<"segments" | "markets" | "rates" | "rules" | "assign" | "versions" | "terms" | null>(null); const [compare, setCompare] = useState<number | null>(null);
  const [lines, setLines] = useState<RateLine[] | null>(null);
  const [busy, setBusy] = useState(""); const services = useServiceList(); const [again, setAgain] = useState(false);
  if (!c) return <Skeleton className="h-96" />;
  const survey = isSurveyService(c.service); const tab = chosen ?? (!survey || (c.lines.length && !c.segments.length) ? "rates" : "segments");
  const COLS: RateCol[] = c.service ? listColumns(c.service).map((x) => ({ ...x, w: x.k === "note" || x.k === "audience" ? "w-40" : "w-24" })) : GENERAL_COLS;
  const rows = lines ?? c.lines;
  const dirty = lines !== null;
  const conflictIds = new Set(c.conflicts.flatMap((x) => [x.a, x.b]));
  const set = (i: number, k: keyof RateLine, v: string) => setLines(rows.map((l, j) => (j === i ? { ...l, [k]: COLS.find((x) => x.k === k)?.num ? (v === "" ? null : Number(v)) : v } : l)));
  // Countries may be typed by name; prices are found by code.
  const named = (l: RateLine): RateLine => { const t = (l.country ?? "").trim(); if (!t || /^(all|all countries)$/i.test(t)) return { ...l, country: null }; const code = countryCode(t); if (!code) throw new Error(`Unknown country "${t}"`); return { ...l, country: code }; };
  const act = async (key: string, fn: () => Promise<unknown>, ok: string) => { setBusy(key); try { await fn(); toast({ tone: "ok", text: ok }); setLines(null); mutate(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(""); };
  const approve = () => act("approve", () => post(`/rate-cards/${id}/approve`, { acknowledgeConflicts: c.conflicts.length > 0 && window.confirm(`${c.conflicts.length} conflicting slabs. Approve anyway?`) }), "Approved");
  const fileOf = (x?: string | null) => { const f = c.files.find((y) => y.id === x); return f && <> · <a className="font-semibold text-(--accent) hover:underline" href={`/api/files/${f.id}`} download data-no-translate>{f.name}</a></>; };
  return (
    <div className="space-y-5">
      <Link href={`${base}/rate-cards`} className="inline-flex items-center gap-1.5 text-sm muted hover:text-(--text)"><ArrowLeft className="size-4" />Rate cards</Link>
      <PageHeader title={<>{c.name} <Badge tone={STATUS_TONE[c.status]}>{human(c.status)}</Badge> <span className="text-base font-normal muted">v{c.version}</span></>}
        subtitle={<>{serviceName(services, c.service)} · {c.kind === "VENDOR" ? "Purchase rates" : c.basis === "COST" ? "Own cost" : "Selling rates"} · {SCOPE_LABEL[c.scope]}{c.company ? ` · ${c.company.name}` : ""} · {c.currency} · {RULES[c.missingRule]}{fileOf(c.sourceFileId)}</>}
        actions={<>
          <a href={`/api/rate-cards/${id}/${c.segments.length ? "segments" : "export"}.xlsx`} download><Button variant="ghost" icon={<Download className="size-4" />}>Excel</Button></a>
          {c.canEdit && <Button variant="ghost" icon={<Copy className="size-4" />} onClick={() => act("dup", async () => { const d = await post<{ id: string }>(`/rate-cards/${id}/duplicate`); router.push(`${base}/rate-cards/${d.id}`); }, "Duplicated")}>Duplicate</Button>}
          {c.canEdit && !c.canApprove && c.status === "DRAFT" && !dirty && <Button icon={<Send className="size-4" />} loading={busy === "submit"} onClick={() => act("submit", () => post(`/rate-cards/${id}/submit`), "Sent for approval")}>Submit for approval</Button>}
          {c.canApprove && c.status === "PENDING" && !dirty && <Button variant="primary" icon={<CheckCircle2 className="size-4" />} loading={busy === "approve"} onClick={approve}>Approve</Button>}
          {c.canApprove && c.status === "PENDING" && <Button variant="ghost" onClick={() => act("reject", () => post(`/rate-cards/${id}/approve`, { reject: true }), "Returned to draft")}>Return</Button>}
          {c.canApprove && <Button variant="ghost" icon={<Power className="size-4" />} loading={busy === "power"} onClick={() => act("power", () => post(`/rate-cards/${id}/active`, { active: !c.active }), c.active ? "Switched off. New bids do not use this card." : "Switched on")}>{c.active ? "Switch off" : "Switch on"}</Button>}
          {c.canEdit && <RecordActions kind="rate_card" id={id} archived={!!c.archivedAt} onDone={() => router.push(`${base}/rate-cards`)} />}
        </>} />
      {c.status === "DRAFT" && !dirty && (c.versions.length > 0 || c.canApprove) && <div className="card flex flex-wrap items-center gap-2 p-3 text-sm"><History className="size-4 text-(--accent)" /><span className="min-w-0 flex-1">{c.versions.length > 0 ? <>Version {c.versions.at(-1)?.version} stays in use for pricing until this draft is approved.</> : "Bids use this card once it is approved."}</span>{c.canApprove && (c.segments.length > 0 || c.lines.length > 0) && <Button size="sm" loading={busy === "approve"} onClick={approve}>Approve and use in bids</Button>}</div>}
      {!c.active && <div className="card flex items-center gap-2 p-3 text-sm"><Power className="size-4 text-(--warn)" /><span>This card is switched off. It prices no new bids. Bids that already use it keep their prices.</span></div>}
      {c.conflicts.length > 0 && <div className="card flex items-start gap-2 border-amber-500/40 p-3 text-sm"><AlertTriangle className="mt-0.5 size-4 text-amber-600" /><div><b>{c.conflicts.length} conflicting or duplicate slabs</b>{c.conflicts.slice(0, 5).map((x, i) => <div key={i} className="muted">{x.reason}</div>)}</div></div>}
      <Tabs value={tab} onChange={setTab} tabs={[...(survey ? [{ key: "segments" as const, label: `Segments (${c.segments.length})` }, { key: "markets" as const, label: `Countries (${c.markets.length})` }] : []), { key: "rates", label: `${survey ? "Other rates" : "Price list"} (${rows.length})` }, ...(c.kind === "CLIENT" && ["SHARED", "GROUP"].includes(c.scope) ? [{ key: "assign" as const, label: `Assigned clients (${c.assignments.length})` }] : []), { key: "rules" as const, label: "Conditions and charges" }, { key: "versions", label: `Versions (${c.versions.length})` }, { key: "terms", label: "Terms and validity" }]} />
      {tab === "segments" && <SegmentsPanel c={c} onSaved={() => void mutate()} />}
      {tab === "markets" && <MarketsPanel c={c} onSaved={() => void mutate()} />}
      {tab === "rates" && (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto"><table className="tbl text-sm"><thead><tr>{COLS.map((x) => <th key={x.k}>{x.label}</th>)}<th /></tr></thead>
            <tbody>{rows.map((l, i) => (
              <tr key={l.id} className={conflictIds.has(l.id) ? "bg-amber-500/10" : ""}>{COLS.map((x) => <td key={x.k}>{readRateKey(c.service) && x.k === "unit" ? <div className="w-36"><MasterOne small list="units" label="Unit" disabled={!c.canEdit} value={l.unit ?? ""} onChange={(v) => set(i, "unit", v)} /></div> : <input aria-label={x.label} disabled={!c.canEdit} className={`${x.w} rounded-md border bg-transparent px-1.5 py-1`} value={l[x.k] == null ? "" : String(l[x.k])} onChange={(e) => set(i, x.k, e.target.value)} />}</td>)}
                <td>{c.canEdit && <button aria-label="Remove rate" className="muted hover:text-red-600" onClick={() => setLines(rows.filter((_, j) => j !== i))}><Trash2 className="size-4" /></button>}</td></tr>
            ))}</tbody></table></div>
          {c.canEdit && <div className="flex flex-wrap items-center justify-between gap-2 border-t p-3">
            <Button size="sm" variant="soft" icon={<Plus className="size-3.5" />} onClick={() => setLines([...rows, { id: `r${Date.now()}`, country: "", rate: "0" }])}>Add rate</Button>{c.service && !survey && <Button size="sm" variant="ghost" className="me-auto" icon={<Upload className="size-3.5" />} onClick={() => setAgain(true)}>Upload a new price list</Button>}
            <div className="flex items-center gap-2">{dirty && <span className="text-xs muted">{c.status === "APPROVED" ? "Saving creates a new draft version." : "Unsaved changes"}</span>}<Button size="sm" variant="ghost" disabled={!dirty} onClick={() => setLines(null)}>Discard</Button><Button size="sm" variant="primary" disabled={!dirty} loading={busy === "save"} onClick={() => act("save", () => put(`/rate-cards/${id}`, { lines: rows.map(named) }), "Saved")}>Save rates</Button></div>
          </div>}
        </div>
      )}
      {again && c.service && <ReplaceList c={{ id: c.id, kind: c.kind, service: c.service, name: c.name }} onClose={() => setAgain(false)} onDone={() => { setAgain(false); setLines(null); void mutate(); }} />}
      {tab === "rules" && <RulesPanel key={`${c.version}-${c.updatedAt}`} c={c} onSaved={() => void mutate()} />}
      {compare !== null && <CompareVersions id={c.id} from={compare} versions={c.versions.map((v) => v.version)} current={c.status === "APPROVED" ? null : c.version} currency={c.currency} onClose={() => setCompare(null)} />}
      {tab === "assign" && <AssignPanel c={c} onChange={mutate} />}
      {tab === "versions" && (
        <div className="card p-4">{!c.versions.length && <div className="text-sm muted">No approved versions yet.</div>}
          {[...c.versions].reverse().map((v) => <div key={v.version} className="flex flex-wrap items-center justify-between gap-2 border-b py-2 text-sm last:border-0"><div><b>v{v.version}</b> · {v.segments?.length ? `${v.segments.length} segments` : `${v.lines.length} rates`} · approved {fmtDateTime(v.approvedAt)}{v.note ? ` · ${v.note}` : ""}{fileOf(v.sourceFileId)}</div><div className="flex gap-1">{(c.versions.length > 1 || c.status !== "APPROVED") && <Button size="sm" variant="ghost" icon={<GitCompareArrows className="size-3.5" />} onClick={() => setCompare(v.version)}>Compare</Button>}{c.canApprove && v.version !== c.version && <Button size="sm" variant="ghost" onClick={() => act("rb", () => post(`/rate-cards/${id}/rollback`, { version: v.version }), `Rolled back to v${v.version}`)}>Roll back to this</Button>}</div></div>)}
        </div>
      )}
      {tab === "terms" && <TermsPanel c={c} onSaved={mutate} />}
    </div>
  );
}

function TermsPanel({ c, onSaved }: { c: Card; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ name: c.name, currency: c.currency, terms: c.terms ?? "", minimumCharge: c.minimumCharge ?? "", validFrom: c.validFrom?.slice(0, 10) ?? "", validTo: c.validTo?.slice(0, 10) ?? "", missingRule: c.missingRule });
  return (
    <div className="card max-w-2xl space-y-3 p-5">
      <div className="grid grid-cols-[1fr_7rem] gap-3"><Field label="Name"><Input disabled={!c.canEdit} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field><Field label="Currency"><CurrencyOne disabled={!c.canEdit} value={f.currency} onChange={(v) => setF({ ...f, currency: v })} /></Field></div>
      <div className="grid grid-cols-2 gap-3"><Field label="Valid from"><Input type="date" disabled={!c.canEdit} value={f.validFrom} onChange={(e) => setF({ ...f, validFrom: e.target.value })} /></Field><Field label="Valid to" hint="You are notified 14 days before expiry."><Input type="date" disabled={!c.canEdit} value={f.validTo} onChange={(e) => setF({ ...f, validTo: e.target.value })} /></Field></div>
      <div className="grid grid-cols-2 gap-3"><Field label={`Minimum charge (${c.currency})`}><Input disabled={!c.canEdit} inputMode="decimal" value={f.minimumCharge} onChange={(e) => setF({ ...f, minimumCharge: e.target.value })} /></Field><Field label="Missing combinations"><Select disabled={!c.canEdit} value={f.missingRule} onChange={(e) => setF({ ...f, missingRule: e.target.value })}>{Object.entries(RULES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field></div>
      <Field label="Terms"><Textarea disabled={!c.canEdit} rows={5} value={f.terms} onChange={(e) => setF({ ...f, terms: e.target.value })} /></Field>
      {c.canEdit && <Button variant="primary" onClick={async () => { try { await put(`/rate-cards/${c.id}`, { name: f.name, currency: f.currency, terms: f.terms || null, minimumCharge: f.minimumCharge || null, validFrom: f.validFrom || null, validTo: f.validTo || null, missingRule: f.missingRule }); toast({ tone: "ok", text: "Saved" }); onSaved(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } }}>Save</Button>}
    </div>
  );
}

function AssignPanel({ c, onChange }: { c: Card; onChange: () => void }) {
  const toast = useToast();
  const { data: clients } = useApi<{ id: string; name: string; code: string }[]>("/companies?kind=clients");
  const [sel, setSel] = useState<string[]>([]);
  const [mode, setMode] = useState(c.syncMode);
  const [preview, setPreview] = useState<{ clients: number; openBidsAffected: number; note: string } | null>(null);
  const assigned = new Set(c.assignments.map((a) => a.clientId));
  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_380px]">
      <div className="card p-4">
        <div className="mb-2 font-bold">Assigned clients</div>
        {!c.assignments.length && <div className="text-sm muted">Not assigned to any client yet.</div>}
        {c.assignments.map((a) => <div key={a.id} className="flex items-center justify-between border-b py-2 text-sm last:border-0"><div>{a.client ? <CompanyName id={a.clientId} name={a.client.name} /> : `Group: ${a.clientGroup}`} {Object.keys(a.overrides ?? {}).length > 0 && <Badge tone="info">{Object.keys(a.overrides).length} overrides</Badge>}</div>{c.canEdit && a.clientId && <Button size="sm" variant="ghost" onClick={async () => { try { await post(`/rate-cards/${c.id}/assign`, { clientIds: [a.clientId], remove: true }); onChange(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } }}>Remove</Button>}</div>)}
      </div>
      {c.canEdit && (
        <div className="card space-y-3 p-4">
          <div className="font-bold">Assign to clients</div>
          <div className="max-h-56 space-y-1 overflow-auto rounded-lg border p-2 text-sm">{(clients ?? []).filter((x) => !assigned.has(x.id)).map((x) => <label key={x.id} className="flex items-center gap-2"><input type="checkbox" checked={sel.includes(x.id)} onChange={(e) => setSel(e.target.checked ? [...sel, x.id] : sel.filter((y) => y !== x.id))} />{x.name}</label>)}</div>
          <Field label="How changes flow to clients"><Select value={mode} onChange={(e) => setMode(e.target.value)}><option value="LOCKED">Locked: clients always follow this card</option><option value="LINKED">Linked: follow this card except client overrides</option><option value="COPY">Copy: each client gets an independent card</option></Select></Field>
          {preview && <div className="rounded-lg bg-(--surface-2) p-3 text-sm"><Users className="me-1 inline size-4" />{preview.clients} clients, {preview.openBidsAffected} open bids would use these rates. {preview.note}</div>}
          <div className="flex gap-2"><Button disabled={!sel.length} onClick={async () => setPreview(await post(`/rate-cards/${c.id}/assign`, { clientIds: sel, preview: true }))}>Preview impact</Button>
            <Button variant="primary" disabled={!sel.length} onClick={async () => { try { await post(`/rate-cards/${c.id}/assign`, { clientIds: sel, syncMode: mode }); setSel([]); setPreview(null); onChange(); toast({ tone: "ok", text: "Assigned" }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } }}>Assign</Button></div>
        </div>
      )}
    </div>
  );
}

/** "Fill from rate cards" for bid pricing: shows the suggestion per country with its source before applying. */
export function RateSuggestModal({ bidId, onClose, onApply }: { bidId: string; onClose: () => void; onApply: (rows: { country: string; group?: string | null; selling: string | null; cost: string | null }[]) => void }) {
  const [mode, setMode] = useState("");
  const { data, isLoading } = useApi<{ mode: string; currency: string; clientCards: { name: string; scope: string; version: number }[]; countries: { country: string; group: string | null; groupName: string | null; unit: string; sampleSize: number; selling: { rate: string; currency: string; source: string; estimated: boolean; explanation: string } | null; cost: { rate: string; currency: string; vendor: string; estimated: boolean; explanation: string } | null }[] }>(`/rate-cards/suggest/${bidId}${mode ? `?mode=${mode}` : ""}`);
  return (
    <Modal open onClose={onClose} wide title="Fill from rate cards" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!data} onClick={() => data && onApply(data.countries.map((c) => ({ country: c.country, group: c.group, selling: c.selling && c.selling.currency === data.currency ? c.selling.rate : null, cost: c.cost && c.cost.currency === data.currency ? c.cost.rate : null })))}>Apply to price lines</Button></>}>
      {isLoading && <Skeleton className="h-40" />}
      {data && <div className="space-y-3 text-sm">
        <div className="flex flex-wrap items-center gap-3"><span>Pricing mode</span><Select className="w-56" value={mode || data.mode} onChange={(e) => setMode(e.target.value)}><option value="strict">Strict: approved card rates only</option><option value="hybrid">Hybrid: cards first, estimates marked</option><option value="judgment">Judgment: suggestions only</option></Select><span className="muted">{data.clientCards.length ? `Using ${data.clientCards.map((c) => `${c.name} v${c.version}`).join(", ")}` : "No approved client rate card applies to this client."}</span></div>
        <div className="scroll-thin overflow-x-auto"><table className="tbl"><thead><tr><th>Country</th><th>Sample</th><th>Selling rate</th><th>Best vendor cost</th></tr></thead>
          <tbody>{data.countries.map((c) => (
            <tr key={`${c.country}${c.group ?? ""}`}><td>{c.country}{c.groupName && <div className="text-xs muted" data-no-translate>{c.groupName}</div>}</td><td>{c.sampleSize}{c.unit !== "completes" && <span className="muted"> {c.unit}</span>}</td>
              <td>{c.selling ? <><b>{c.selling.rate} {c.selling.currency}</b> {c.selling.estimated && <Badge tone="warn">Estimated</Badge>}<div className="text-xs muted">{c.selling.explanation}</div></> : <span className="muted">No rate</span>}</td>
              <td>{c.cost ? <><b>{c.cost.rate} {c.cost.currency}</b> · {c.cost.vendor} {c.cost.estimated && <Badge tone="warn">Estimated</Badge>}<div className="text-xs muted">{c.cost.explanation}</div></> : <span className="muted">—</span>}</td></tr>
          ))}</tbody></table></div>
        <div className="text-xs muted">Rates in a currency other than {data.currency} are not applied. Nothing is saved until you save pricing.</div>
      </div>}
    </Modal>
  );
}
