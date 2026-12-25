"use client";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { Download, FileUp, Globe2, Pencil, Plus, Search, Trash2, Upload } from "lucide-react";
import { bandLabel, countryByCode, marketOf, priceSegment, SCOPE_LABEL, segmentFeasibility, segmentId, type RateMarket, type RateSegment } from "@sampbidx/core";
import { Badge, Button, Empty, Field, Input, Modal, Select, Tabs, errorText, useToast } from "@/components/ui";
import { post } from "@/lib/api";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { cx, fmtMoney, timeAgo } from "@/lib/format";
import { COUNTRY_OPTIONS, One, Picker, opts, useAct } from "../ops/bits";
import { CURRENCIES } from "../bids/ClientPick";

type Kind = "CLIENT" | "VENDOR";
type Parsed = { segments: RateSegment[]; markets: RateMarket[]; errors: { row: number; message: string }[]; source: string };
type CardLike = { id: string; kind: Kind; currency: string; status: string; segments: RateSegment[]; markets: RateMarket[]; canEdit: boolean };
const range = (f: [number, number]) => (f[0] === f[1] ? `up to ${f[1].toLocaleString("en-US")}` : `${f[0].toLocaleString("en-US")} to ${f[1].toLocaleString("en-US")}`);
const readFile = (f: File) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] ?? ""); r.onerror = () => no(r.error); r.readAsDataURL(f); });

function FileReaderBox({ kind, target, onRead }: { kind: Kind; target?: { panel: string; name: string }; onRead: (p: Parsed) => void }) {
  const ref = useRef<HTMLInputElement>(null); const { act, busy } = useAct(); const [name, setName] = useState("");
  return (
    <div className="rounded-xl border border-dashed p-5 text-center"><input ref={ref} hidden type="file" accept=".html,.htm,.xlsx,.csv" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void act("read", async () => { onRead(await post<Parsed>("/rate-cards/import-segments", { kind, name: f.name, dataBase64: await readFile(f), ...(target ? { target } : {}) })); setName(f.name); }); }} />
      <Button variant="soft" loading={!!busy} icon={<FileUp className="size-4" />} onClick={() => ref.current?.click()}>{name ? "Choose another file" : "Choose a file"}</Button>
      <p className="mt-2 text-xs muted">{name ? <span data-no-translate>{name}</span> : "HTML rate card, Excel (.xlsx) or CSV"}</p></div>
  );
}
function Summary({ p }: { p: Parsed }) {
  const panels = [...new Set(p.segments.map((s) => s.panel))];
  return (
    <div className="space-y-3 text-sm"><div className="flex flex-wrap gap-2"><Badge tone={p.segments.length ? "ok" : "bad"}><span>Segments</span> {p.segments.length}</Badge>{p.markets.length > 0 && <Badge tone="ok"><span>Countries</span> {p.markets.length}</Badge>}{p.errors.length > 0 && <Badge tone="bad">{p.errors.length} rows need fixing</Badge>}</div>
      {panels.length > 0 && <ul className="scroll-thin max-h-48 space-y-1.5 overflow-y-auto rounded-xl border p-3">{panels.map((x) => <li key={x} data-no-translate><b>{x}</b> <span className="text-xs muted">{p.segments.filter((s) => s.panel === x).map((s) => s.name).join(", ")}</span></li>)}</ul>}
      {p.errors.length > 0 && <div className="max-h-32 overflow-auto rounded-xl border border-(--bad) p-3 text-xs">{p.errors.map((e, i) => <div key={i}>Row {e.row}: {e.message}</div>)}</div>}</div>
  );
}

/** A whole segment-wise card from one file, as a new draft. */
export function UploadCardModal({ kind, base, onClose }: { kind: Kind; base: string; onClose: () => void }) {
  const router = useRouter(); const toast = useToast(); const [p, setP] = useState<Parsed | null>(null); const [busy, setBusy] = useState(""); const { data: me } = useMe(); const approves = canUse(me, "rate_cards", "full");
  const [f, setF] = useState({ name: "", scope: kind === "CLIENT" ? "MASTER" : "INDIVIDUAL", companyId: "", currency: "USD", validFrom: "", validTo: "" });
  const { data: companies } = useApi<{ id: string; name: string; code: string }[]>(`/companies?kind=${kind === "VENDOR" ? "vendors" : "clients"}`); const one = f.scope === "INDIVIDUAL";
  const ready = !!p?.segments.length && f.name.trim().length >= 2 && !(one && !f.companyId);
  const save = async (approve: boolean) => {
    setBusy(approve ? "approve" : "draft");
    let id = "";
    try {
      id = (await post<{ id: string }>("/rate-cards", { kind, ...f, companyId: one ? f.companyId : null, validFrom: f.validFrom || null, validTo: f.validTo || null, segments: p!.segments.map((s) => ({ ...s, source: p!.source })), markets: p!.markets })).id;
      if (approve) await post(`/rate-cards/${id}/approve`, {});
      toast({ tone: "ok", text: approve ? "Rate card approved. Bids use its prices now." : "Rate card saved as a draft. Approve it to use it in bids." });
    } catch (e) { toast({ tone: "bad", text: errorText(e) }); if (!id) { setBusy(""); return; } }
    router.push(`${base}/rate-cards/${id}`);
  };
  return (
    <Modal open wide onClose={onClose} title={kind === "CLIENT" ? "Upload a rate card" : "Upload a vendor rate card"} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant={approves ? "outline" : "primary"} disabled={!ready || !!busy} loading={busy === "draft"} onClick={() => save(false)}>Save as draft</Button>{approves && <Button disabled={!ready || !!busy} loading={busy === "approve"} onClick={() => save(true)}>Save and approve</Button>}</>}>
      <div className="space-y-4">
        <p className="text-sm muted">Each segment has its own table: interview length in the rows, incidence in the columns. In Excel, use the columns Panel, Segment, LOI and one column per incidence band.</p>
        <FileReaderBox kind={kind} onRead={(x) => { setP(x); setF((o) => ({ ...o, name: o.name || x.source.replace(/\.\w+$/, "").replace(/\s*\(\d+\)$/, "").replace(/_+/g, " ").trim().slice(0, 120) })); }} />
        {p && <><Summary p={p} /><div className="grid gap-4 sm:grid-cols-2"><Field label="Name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          {kind === "CLIENT" ? <Field label="Who gets these prices"><Select value={f.scope} onChange={(e) => setF({ ...f, scope: e.target.value })}>{(["MASTER", "INDIVIDUAL", "SHARED", "GROUP"] as const).map((s) => <option key={s} value={s}>{SCOPE_LABEL[s]}</option>)}</Select></Field> : null}
          {one && <Field label={kind === "VENDOR" ? "Vendor" : "Client"}><One label={kind === "VENDOR" ? "Vendor" : "Client"} options={(companies ?? []).map((c) => ({ value: c.id, label: c.name, hint: c.code }))} value={f.companyId} onChange={(v) => setF({ ...f, companyId: v })} /></Field>}
          <Field label="Currency"><One label="Currency" clearable={false} options={opts(CURRENCIES)} value={f.currency} onChange={(v) => setF({ ...f, currency: v })} /></Field><Field label="Valid from"><Input type="date" value={f.validFrom} onChange={(e) => setF({ ...f, validFrom: e.target.value })} /></Field><Field label="Valid to"><Input type="date" value={f.validTo} onChange={(e) => setF({ ...f, validTo: e.target.value })} /></Field></div></>}
      </div>
    </Modal>
  );
}

function UploadInto({ c, target, onClose, onDone }: { c: CardLike; target?: { panel: string; name: string }; onClose: () => void; onDone: (id?: string) => void }) {
  const [p, setP] = useState<Parsed | null>(null); const { act, busy } = useAct(); const known = p?.segments.filter((s) => c.segments.some((x) => x.id === s.id)).length ?? 0;
  return (
    <Modal open onClose={onClose} title={target ? `Upload ${target.name}` : "Upload segments"} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={!p?.segments.length} loading={!!busy} onClick={() => act("s", async () => { await post(`/rate-cards/${c.id}/segments`, { segments: p!.segments, ...(p!.markets.length ? { markets: p!.markets } : {}), source: p!.source }); onDone(p!.segments[0]?.id); }, "Segments saved")}>Save segments</Button></>}>
      <div className="space-y-4"><p className="text-sm muted">{target ? "Only this segment is replaced. All others stay as they are." : "Segments in the file are added or replaced. All others stay as they are."}</p><FileReaderBox kind={c.kind} target={target} onRead={setP} />{p && <><Summary p={p} />{known > 0 && <p className="text-xs muted"><span>Existing segments that will be replaced:</span> {known}</p>}</>}</div>
    </Modal>
  );
}

const DEFAULT_LOI: [number, number][] = [[1, 5], [6, 10], [11, 15], [16, 20], [21, 25], [26, 30]]; const DEFAULT_IR: [number, number][] = [[75, 100], [50, 74], [30, 49], [20, 29], [10, 19], [5, 9], [1, 4]];
function AddSegment({ c, onClose, onDone }: { c: CardLike; onClose: () => void; onDone: (id: string) => void }) {
  const panels = [...new Set(c.segments.map((s) => s.panel))]; const [f, setF] = useState({ panel: panels[0] ?? "", name: "", copy: c.segments[0]?.id ?? "" }); const { act, busy } = useAct(); const id = segmentId(f.panel, f.name); const exists = c.segments.some((s) => s.id === id);
  return (
    <Modal open onClose={onClose} title="New segment" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={!f.panel.trim() || !f.name.trim() || exists} loading={!!busy} onClick={() => act("a", async () => { const src = c.segments.find((s) => s.id === f.copy); await post(`/rate-cards/${c.id}/segments`, { segments: [src ? { ...src, panel: f.panel, name: f.name } : { panel: f.panel, name: f.name, loi: DEFAULT_LOI, ir: DEFAULT_IR, rates: DEFAULT_LOI.map(() => DEFAULT_IR.map(() => null)) }] }); onDone(id); }, "Segment added")}>Add segment</Button></>}>
      <div className="space-y-4"><Field label="Panel"><Picker label="Panel" options={opts([...new Set([...panels, ...(f.panel ? [f.panel] : [])])])} value={f.panel ? [f.panel] : []} onChange={(v) => setF({ ...f, panel: v[0] ?? "" })} onAdd={async (t) => t} /></Field><Field label="Segment name" error={exists ? "This segment already exists" : undefined}><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Start with the prices of"><One label="Start with the prices of" placeholder="An empty table" options={c.segments.map((s) => ({ value: s.id, label: s.name, hint: s.panel }))} value={f.copy} onChange={(v) => setF({ ...f, copy: v })} /></Field></div>
    </Modal>
  );
}

/** Panel, segment, country, then the price table with a calculator. */
export function SegmentsPanel({ c, onSaved }: { c: CardLike; onSaved: () => void }) {
  const panels = useMemo(() => [...new Set(c.segments.map((s) => s.panel))], [c.segments]);
  const [panel, setPanel] = useState(""); const [id, setId] = useState(""); const [find, setFind] = useState(""); const [market, setMarket] = useState(""); const [calc, setCalc] = useState({ loi: "15", ir: "30", n: "200" });
  const [draft, setDraft] = useState<string[][] | null>(null); const [dlg, setDlg] = useState<"all" | "one" | "add" | null>(null); const { act, busy } = useAct();
  const chosen = c.segments.find((s) => s.id === id); const curPanel = chosen?.panel ?? (panels.includes(panel) ? panel : panels[0]);
  const list = c.segments.filter((s) => (find ? `${s.panel} ${s.name}`.toLowerCase().includes(find.toLowerCase()) : s.panel === curPanel)); const seg = chosen ?? list[0];
  const dialogs = <>{dlg === "all" && <UploadInto c={c} onClose={() => setDlg(null)} onDone={(x) => { setDlg(null); if (x) setId(x); onSaved(); }} />}{dlg === "one" && seg && <UploadInto c={c} target={{ panel: seg.panel, name: seg.name }} onClose={() => setDlg(null)} onDone={() => { setDlg(null); onSaved(); }} />}{dlg === "add" && <AddSegment c={c} onClose={() => setDlg(null)} onDone={(x) => { setDlg(null); setId(x); onSaved(); }} />}</>;
  const tools = c.canEdit && <><Button size="sm" variant="soft" icon={<Upload className="size-3.5" />} onClick={() => setDlg("all")}>Upload segments</Button><Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setDlg("add")}>New segment</Button></>;
  if (!seg) return <div className="card"><Empty title="No segments yet" text="Upload your rate card, or add a segment and type its prices." action={<div className="flex gap-2">{tools}</div>} />{dialogs}</div>;
  const m = marketOf(c.markets, market); const mult = m?.cpi ?? 1; const vals = seg.rates.flat().filter((v): v is number => v !== null); const lo = Math.log(Math.min(...vals) + 1), hi = Math.log(Math.max(...vals) + 1);
  const heat = (v: number) => (hi > lo ? Math.round(((Math.log(v + 1) - lo) / (hi - lo)) * 34) + 4 : 8);
  const num = (v: string) => Number(v) || 0; const p = num(calc.loi) > 0 && num(calc.ir) > 0 ? priceSegment(c, { segment: `${seg.panel} / ${seg.name}`, country: market || null, loi: num(calc.loi), ir: num(calc.ir) }) : null;
  const pick = (x: RateSegment) => { setId(x.id); setDraft(null); };
  const bad = draft?.some((r) => r.some((v) => v !== "" && !/^\d+(\.\d+)?$/.test(v)));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2"><Tabs value={curPanel} onChange={(x) => { setPanel(x); setId(""); setFind(""); setDraft(null); }} tabs={panels.map((x) => ({ key: x, label: <span data-no-translate>{x} <span className="text-xs muted">{c.segments.filter((s) => s.panel === x).length}</span></span> }))} /><div className="ms-auto flex gap-2">{tools}</div></div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[250px_minmax(0,1fr)]">
        <div className="card h-fit overflow-hidden"><div className="flex items-center gap-2 border-b px-3 py-2"><Search className="size-4 muted" /><input aria-label="Search segments" placeholder="Search segments" className="min-w-0 flex-1 bg-transparent text-sm outline-none" value={find} onChange={(e) => { setFind(e.target.value); setId(""); }} /></div>
          <ul className="scroll-thin max-h-48 overflow-y-auto p-1 lg:max-h-[620px]">{list.map((s) => <li key={s.id}><button aria-current={s.id === seg.id} className={cx("block w-full rounded-lg px-3 py-1.5 text-start text-sm", s.id === seg.id ? "bg-(--surface-2) font-bold text-(--accent)" : "hover:bg-(--surface-2)")} onClick={() => pick(s)} data-no-translate>{s.name}{find && <span className="block text-xs font-normal muted">{s.panel}</span>}</button></li>)}</ul></div>
        <div className="space-y-4">
          <div className="card p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><div className="text-xs muted" data-no-translate>{seg.panel}</div><h2 className="text-xl font-extrabold" data-no-translate>{seg.name}</h2>{seg.updatedAt && <p className="text-xs muted">Updated {timeAgo(seg.updatedAt)}{seg.source && <span data-no-translate> · {seg.source}</span>}</p>}</div>
            <div className="flex flex-wrap gap-2"><a href={`/api/rate-cards/${c.id}/segments.xlsx?segment=${encodeURIComponent(seg.id)}`} download><Button size="sm" variant="ghost" icon={<Download className="size-3.5" />}>Download</Button></a>{c.canEdit && <><Button size="sm" variant="soft" icon={<Upload className="size-3.5" />} onClick={() => setDlg("one")}>Upload this segment</Button><Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} disabled={!!draft} onClick={() => { setMarket(""); setDraft(seg.rates.map((r) => r.map((v) => (v === null ? "" : String(v))))); }}>Edit prices</Button><Button size="sm" variant="ghost" aria-label="Remove segment" title="Remove segment" loading={busy === "rm"} icon={<Trash2 className="size-3.5" />} onClick={() => act("rm", async () => { await post(`/rate-cards/${c.id}/segments`, { remove: [seg.id] }); setId(""); onSaved(); }, "Segment removed from this draft. The approved version still has it.")} /></>}</div></div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-[1.4fr_repeat(3,1fr)]"><Field label="Country"><One label="Country" disabled={!!draft} placeholder="Base price" options={c.markets.map((x) => ({ value: x.country, label: countryByCode(x.country)?.name ?? x.country, hint: `× ${x.cpi}` })).sort((a, b) => a.label.localeCompare(b.label))} value={market} onChange={setMarket} /></Field>
              {([["loi", "LOI (min)"], ["ir", "IR (%)"], ["n", "Sample (N)"]] as const).map(([k, l]) => <Field key={k} label={l}><Input inputMode="numeric" value={calc[k]} onChange={(e) => setCalc({ ...calc, [k]: e.target.value.replace(/[^\d.]/g, "") })} /></Field>)}</div>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">{[["CPI", p ? fmtMoney(p.cpi, c.currency) : "No price", p && !p.exact ? "Nearest band" : p && mult !== 1 ? `${fmtMoney(p.base, c.currency)} × ${mult}` : ""], ["Project total", p && num(calc.n) ? fmtMoney(p.cpi * num(calc.n), c.currency) : "–", ""], ["Feasibility", p?.feasibility ? range(p.feasibility) : "Not given", p?.feasibility && num(calc.n) > p.feasibility[1] ? "Sample is higher" : ""]].map(([l, v, sub]) => <div key={l} className="rounded-xl bg-(--surface-2) px-4 py-3"><div className="text-xs muted">{l}</div><div className="text-xl font-extrabold tabular-nums">{v}</div>{sub && <div className="text-xs muted">{sub}</div>}</div>)}</div></div>
          <div className="card overflow-hidden"><div className="overflow-x-auto"><table className="w-full border-separate border-spacing-0.5 p-2 text-sm"><thead><tr><th className="px-3 py-2 text-start text-xs">LOI \ IR</th>{seg.ir.map((b) => <th key={b.join()} className="whitespace-nowrap px-2 py-2 text-xs">{bandLabel(b)}%</th>)}</tr></thead><tbody>
            {seg.feasibility && <tr><th className="whitespace-nowrap px-3 py-2 text-start text-xs muted">Feasibility (N)</th>{seg.ir.map((b, j) => { const f = segmentFeasibility(seg, 0, j, m?.feasibility ?? 1); return <td key={b.join()} className="whitespace-nowrap px-2 py-2 text-center text-xs muted">{f ? range(f).replace("up to ", "") : ""}</td>; })}</tr>}
            {seg.rates.map((r, i) => <tr key={i}><th className="whitespace-nowrap px-3 py-2 text-start text-xs">{bandLabel(seg.loi[i])} min</th>{r.map((v, j) => <td key={j} className={cx("rounded-md text-center tabular-nums", p && p.row === i && p.col === j && "outline-2 outline-(--accent)")} style={v === null ? undefined : { background: `color-mix(in oklab, var(--accent) ${heat(v)}%, transparent)` }}>{draft ? <input aria-label={`${bandLabel(seg.loi[i])} min, ${bandLabel(seg.ir[j])}%`} inputMode="decimal" className="w-full min-w-14 rounded-md border bg-(--surface-solid) px-1.5 py-1.5 text-center" value={draft[i][j]} onChange={(e) => setDraft(draft.map((x, a) => (a === i ? x.map((y, b) => (b === j ? e.target.value.trim() : y)) : x)))} /> : <span className="block px-2 py-2">{v === null ? "–" : (Math.round((v * mult + Number.EPSILON) * 100) / 100).toFixed(2)}</span>}</td>)}</tr>)}</tbody></table></div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3 text-xs muted"><span>{draft ? "You are editing the base prices, before country multipliers." : `Price per complete in ${c.currency}${mult !== 1 ? `, with the multiplier ${mult}` : ""}`}</span>{draft && <span className="flex gap-2"><Button size="sm" variant="ghost" onClick={() => setDraft(null)}>Cancel</Button><Button size="sm" disabled={bad} loading={busy === "save"} onClick={() => act("save", async () => { await post(`/rate-cards/${c.id}/segments`, { segments: [{ ...seg, rates: draft.map((r) => r.map((v) => (v === "" ? null : Number(v)))) }] }); setDraft(null); onSaved(); }, "Prices saved")}>Save prices</Button></span>}</div></div>
        </div>
      </div>
      {dialogs}
    </div>
  );
}

export function MarketsPanel({ c, onSaved }: { c: CardLike; onSaved: () => void }) {
  const [draft, setDraft] = useState<{ country: string; cpi: string; feasibility: string }[] | null>(null); const [find, setFind] = useState(""); const { act, busy } = useAct();
  const name = (x: string) => countryByCode(x)?.name ?? x; const rows = draft ?? c.markets.map((m) => ({ country: m.country, cpi: String(m.cpi), feasibility: String(m.feasibility) }));
  const set = (code: string, k: "cpi" | "feasibility", v: string) => setDraft(rows.map((r) => (r.country === code ? { ...r, [k]: v.replace(/[^\d.]/g, "") } : r))); const bad = rows.some((r) => !(Number(r.cpi) > 0) || Number.isNaN(Number(r.feasibility)));
  return (
    <div className="card overflow-hidden"><div className="flex flex-wrap items-center gap-3 border-b p-4"><p className="min-w-60 flex-1 text-sm muted">The segment price is multiplied by the country&apos;s number. Countries that are not listed use the base price.</p><Input aria-label="Search countries" placeholder="Search countries" className="w-48" value={find} onChange={(e) => setFind(e.target.value)} />{c.canEdit && <One className="w-52" label="Add a country" placeholder="Add a country" options={COUNTRY_OPTIONS.filter((o) => !rows.some((r) => r.country === o.value))} value="" onChange={(v) => v && setDraft([...rows, { country: v, cpi: "1", feasibility: "1" }])} />}</div>
      {!rows.length ? <Empty icon={<Globe2 className="size-7" />} title="No countries yet" text="Without countries, every country gets the base price." /> : <div className="scroll-thin max-h-[60vh] overflow-auto"><table className="tbl text-sm"><thead><tr><th>Country</th><th>CPI multiplier</th><th>Feasibility factor</th>{c.canEdit && <th />}</tr></thead><tbody>{rows.filter((r) => name(r.country).toLowerCase().includes(find.toLowerCase())).sort((a, b) => name(a.country).localeCompare(name(b.country))).map((r) => <tr key={r.country}><td className="font-semibold">{name(r.country)}</td>{(["cpi", "feasibility"] as const).map((k) => <td key={k}><input aria-label={`${name(r.country)} ${k === "cpi" ? "CPI multiplier" : "Feasibility factor"}`} disabled={!c.canEdit} inputMode="decimal" className="inp w-24! px-2! py-1! text-sm! tabular-nums" value={r[k]} onChange={(e) => set(r.country, k, e.target.value)} /></td>)}{c.canEdit && <td><button aria-label={`Remove ${name(r.country)}`} className="muted hover:text-(--bad)" onClick={() => setDraft(rows.filter((x) => x.country !== r.country))}><Trash2 className="size-4" /></button></td>}</tr>)}</tbody></table></div>}
      {draft && <div className="flex justify-end gap-2 border-t p-3"><Button size="sm" variant="ghost" onClick={() => setDraft(null)}>Discard changes</Button><Button size="sm" disabled={bad} loading={!!busy} onClick={() => act("m", async () => { await post(`/rate-cards/${c.id}/segments`, { markets: draft.map((r) => ({ country: r.country, cpi: Number(r.cpi), feasibility: Number(r.feasibility) })) }); setDraft(null); onSaved(); }, "Countries saved")}>Save countries</Button></div>}
    </div>
  );
}
