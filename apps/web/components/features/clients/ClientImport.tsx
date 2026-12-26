"use client";
import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, ArrowRight, CheckCircle2, CircleSlash, Columns3, Copy, Download, FileSpreadsheet, HelpCircle, History, ListChecks, Loader2, Lock, Plus, TriangleAlert, UploadCloud, UserPlus, Wand2 } from "lucide-react";
import { CLIENT_COLUMNS } from "@sampbidx/core";
import { AnimatedNumber, Badge, Button, Empty, PageHeader, Skeleton, errorText, useToast } from "@/components/ui";
import { api, post } from "@/lib/api";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { APP } from "@/lib/routing";
import { cx, fmtDateTime } from "@/lib/format";
import { One } from "../ops/bits";
import { Confetti, tint } from "./bits";

type State = "new" | "fill" | "person" | "same" | "check" | "skip" | "error"; type Choice = "new" | "fill" | "skip";
type Result = { row: number; name: string; contact: string; state: State; notes: string[]; match?: { id: string; code: string; name: string; reason: string }; sameAsRow?: number };
type Summary = { rows: number; added: number; filled: number; contacts: number; same: number; check: number; skipped: number; problems: number };
type Run = { sheets: string[]; sheet: string; headers: string[]; mapping: Record<string, number>; sample: string[][]; rows: number; results: Result[]; summary: Summary | null; importId: string | null };
type Past = { id: string; fileName: string; rows: number; added: number; filled: number; contacts: number; skipped: number; problems: number; createdAt: string; by: string | null };

const LOOK: Record<State, { label: string; tone: string; Icon: typeof Plus }> = {
  new: { label: "New client", tone: "#15803d", Icon: Plus }, fill: { label: "Completes a client", tone: "#4f46e5", Icon: Wand2 }, person: { label: "Another contact", tone: "#0284c7", Icon: UserPlus }, check: { label: "You decide", tone: "#d97706", Icon: HelpCircle },
  same: { label: "Already there", tone: "#64748b", Icon: Copy }, skip: { label: "Left out", tone: "#64748b", Icon: CircleSlash }, error: { label: "Cannot be used", tone: "#dc2626", Icon: TriangleAlert },
};
const ORDER: State[] = ["check", "error", "new", "fill", "person", "same", "skip"];
const STEPS = [["Choose a file", UploadCloud], ["Match the columns", Columns3], ["Check the rows", ListChecks], ["Done", CheckCircle2]] as const;
const base64 = (f: File) => new Promise<string>((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] ?? ""); r.onerror = () => bad(new Error("The file could not be read")); r.readAsDataURL(f); });

/** The rows that need work as a file, with the original cells, so it can be corrected and uploaded again. */
async function downloadReport(id: string) {
  const r = await api<{ fileName: string; headers: string[]; rows: (Result & { cells: string[] })[] }>(`/clients/imports/${id}`);
  // A cell that starts like a formula is shown as text, so that opening the file runs nothing.
  const cell = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;
  const text = [["Row", "Result", "Reason", ...r.headers], ...r.rows.map((x) => [String(x.row), LOOK[x.state].label, [x.match ? `${x.match.reason}: ${x.match.name} (${x.match.code})` : "", ...x.notes].filter(Boolean).join("; "), ...r.headers.map((_, i) => x.cells[i] ?? "")])].map((l) => l.map(cell).join(",")).join("\r\n");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff", text], { type: "text/csv;charset=utf-8" })); a.download = `${r.fileName.replace(/\.\w+$/, "")}-report.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export function ClientImport() {
  const { data: me } = useMe(); const toast = useToast(); const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ name: string; data: string } | null>(null); const [run, setRun] = useState<Run | null>(null); const [step, setStep] = useState(0); const [busy, setBusy] = useState<string | null>(null); const [over, setOver] = useState(false);
  const [mapping, setMapping] = useState<Record<string, number>>({}); const [existing, setExisting] = useState<"fill" | "skip">("fill"); const [decisions, setDecisions] = useState<Record<string, Choice>>({});
  const past = useApi<Past[]>("/clients/imports");
  const call = async (key: string, o: object, f = file) => { setBusy(key); try { return await post<Run>("/clients/import", { name: f!.name, dataBase64: f!.data, ...o }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); return null; } finally { setBusy(null); } };
  const choose = async (x?: File | null) => {
    if (!x || busy) return; if (x.size > 8 * 1024 * 1024) { toast({ tone: "bad", text: "The file is larger than 8 MB. Split it into smaller files." }); return; }
    setBusy("read"); let f: { name: string; data: string }; try { f = { name: x.name, data: await base64(x) }; } catch (e) { toast({ tone: "bad", text: errorText(e) }); setBusy(null); return; }
    const r = await call("read", {}, f); if (!r) return; setFile(f); setRun(r); setMapping(r.mapping); setDecisions({}); setStep(1);
  };
  const sheet = async (s: string) => { const r = await call("sheet", { sheet: s }); if (r) { setRun(r); setMapping(r.mapping); setDecisions({}); } };
  const check = async (o: { existing?: "fill" | "skip"; decisions?: Record<string, Choice> } = {}) => { const r = await call("check", { sheet: run!.sheet, mapping, existing, decisions, ...o }); if (r) { setRun(r); setStep(2); } return r; };
  const save = async () => { const r = await call("save", { sheet: run!.sheet, mapping, existing, decisions, dryRun: false }); if (r) { setRun(r); setStep(3); void past.mutate(); } };
  const again = () => { setFile(null); setRun(null); setStep(0); setDecisions({}); };
  if (me && !canUse(me, "clients", "edit")) return <Empty icon={<Lock className="size-6" />} title="Not available" text="You can read clients, but not import them." />;
  return (
    <div>
      <PageHeader title="Import clients" subtitle="Excel or CSV, in your own layout. Nothing is saved before you have seen the result." actions={<Link href={`${APP}/clients`}><Button variant="ghost" icon={<ArrowLeft className="size-4 rtl:rotate-180" />}>Back to clients</Button></Link>} />
      <ol className="mb-6 grid grid-cols-4 gap-2 sm:gap-3">{STEPS.map(([t, Icon], i) => <li key={t} aria-current={i === step ? "step" : undefined} className={cx("flex flex-col items-center gap-1.5 text-center sm:flex-row sm:gap-3 sm:text-start", i > step && "opacity-50")}><span className={cx("grid size-10 shrink-0 place-items-center rounded-2xl", i <= step ? "bg-[linear-gradient(135deg,var(--accent),var(--accent-2))] text-(--accent-ink) shadow-md" : "bg-(--surface-2)")}>{i < step ? <CheckCircle2 className="size-5" /> : <Icon className="size-5" />}</span><span className="text-xs font-bold sm:text-sm">{t}</span></li>)}</ol>
      <AnimatePresence mode="wait"><motion.div key={step} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
        {step === 0 && <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <button type="button" disabled={!!busy} onClick={() => input.current?.click()} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void choose(e.dataTransfer.files[0]); }} className={cx("card flex min-h-80 flex-col items-center justify-center gap-4 border-2! border-dashed! p-8 text-center transition", over ? "scale-[1.01] border-(--accent)! bg-[color-mix(in_oklab,var(--accent)_8%,var(--surface))]!" : "hover:border-(--accent)!")}>
            <span className="floaty grid size-20 place-items-center rounded-3xl bg-[linear-gradient(135deg,#15803d,#0d9488)] text-white shadow-xl">{busy ? <Loader2 className="size-9 animate-spin" /> : <FileSpreadsheet className="size-9" />}</span>
            <span className="text-xl font-extrabold">{busy ? "Reading your file" : over ? "Let go to read it" : "Drop your client list here"}</span><span className="text-sm muted">or click to choose an .xlsx or .csv file, up to 5,000 rows</span>
          </button>
          <input ref={input} hidden type="file" accept=".xlsx,.csv,.txt" aria-label="Client list" onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ""; void choose(x); }} />
          <div className="card flex flex-col gap-4 p-6"><h2 className="font-extrabold">What happens with your file</h2>
            <ul className="space-y-3 text-sm">{[[Columns3, "Your headings are recognised. You can correct every match."], [Copy, "Clients you have already are found by website, tax ID, registration number and name."], [Wand2, "Empty fields are completed. What your team wrote is never replaced."], [ListChecks, "You see every row before anything is saved."]].map(([Icon, t]) => { const I = Icon as typeof Copy; return <li key={t as string} className="flex gap-3"><span className="grid size-8 shrink-0 place-items-center rounded-xl bg-(--surface-2) text-(--accent)"><I className="size-4" /></span><span>{t as string}</span></li>; })}</ul>
            <a href="/api/clients/import/template" download className="mt-auto"><Button variant="outline" className="w-full" icon={<Download className="size-4" />}>Download the template</Button></a></div>
        </div>}
        {step === 1 && run && <Match run={run} name={file?.name ?? ""} mapping={mapping} setMapping={setMapping} busy={busy} onSheet={sheet} onBack={again} onNext={() => check()} />}
        {step === 2 && run?.summary && <Check run={run} summary={run.summary} existing={existing} decisions={decisions} busy={busy} onBack={() => setStep(1)} onSave={save}
          onExisting={async (v) => { if (await check({ existing: v })) setExisting(v); }} onDecide={async (d) => { if (await check({ decisions: d })) setDecisions(d); }} />}
        {step === 3 && run?.summary && <div className="card relative overflow-hidden px-6 py-12 text-center"><Confetti />
          <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 240, damping: 14 }} className="mx-auto grid size-20 place-items-center rounded-full bg-[linear-gradient(135deg,#15803d,#0d9488)] text-white shadow-xl"><CheckCircle2 className="size-10" /></motion.span>
          <h2 className="mt-5 text-2xl font-extrabold">Your clients are in the list</h2>
          <div className="mx-auto mt-6 grid max-w-2xl grid-cols-2 gap-3 sm:grid-cols-4">{([["Clients added", run.summary.added], ["Clients completed", run.summary.filled], ["Contacts added", run.summary.contacts], ["Rows left out", run.summary.same + run.summary.check + run.summary.skipped + run.summary.problems]] as const).map(([l, n]) => <div key={l} className="rounded-2xl bg-(--surface-2) p-4"><AnimatedNumber value={n} className="text-3xl font-extrabold" /><div className="text-xs font-semibold muted">{l}</div></div>)}</div>
          <div className="mt-8 flex flex-wrap justify-center gap-3"><Link href={`${APP}/clients`}><Button size="lg">See your clients</Button></Link>{run.summary.problems + run.summary.check + run.summary.same + run.summary.skipped > 0 && run.importId && <Report id={run.importId} size="lg" />}<Button size="lg" variant="ghost" onClick={again}>Import another file</Button></div></div>}
      </motion.div></AnimatePresence>
      {(step === 0 || step === 3) && <Past list={past.data} />}
    </div>
  );
}

function Report({ id, size }: { id: string; size?: "sm" | "lg" }) {
  const toast = useToast(); const [busy, setBusy] = useState(false);
  return <Button size={size} variant="outline" loading={busy} icon={<Download className="size-4" />} onClick={async () => { setBusy(true); try { await downloadReport(id); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false); }}>Download the report</Button>;
}

const GROUPS = [["Company", "#4f46e5"], ["Place", "#0284c7"], ["Commercial", "#15803d"], ["Contact", "#db2777"]] as const;
function Match({ run, name, mapping, setMapping, busy, onSheet, onBack, onNext }: { run: Run; name: string; mapping: Record<string, number>; setMapping: (m: Record<string, number>) => void; busy: string | null; onSheet: (s: string) => void; onBack: () => void; onNext: () => void }) {
  const used = new Set(Object.values(mapping)); const free = run.headers.map((h, i) => [h, i] as const).filter(([h, i]) => h && !used.has(i)); const [all, setAll] = useState(false);
  const cols = run.headers.map((h, i) => ({ value: String(i), label: h || `Column ${i + 1}`, hint: run.sample.map((r) => r[i]).find(Boolean)?.slice(0, 30) }));
  // One column of the file belongs to one field, so choosing it here takes it away elsewhere.
  const set = (k: string, v: string) => { const m = { ...mapping }; for (const x of Object.keys(m)) if (String(m[x]) === v) delete m[x]; if (v) m[k] = Number(v); else delete m[k]; setMapping(m); };
  return (
    <div className="space-y-5">
      <div className="card flex flex-wrap items-center gap-4 p-5"><span className="grid size-11 place-items-center rounded-2xl bg-[linear-gradient(135deg,#15803d,#0d9488)] text-white"><FileSpreadsheet className="size-5" /></span><div className="min-w-0 flex-1"><b className="block break-words" data-no-translate>{name}</b><span className="text-sm muted"><b className="tabular-nums">{run.rows.toLocaleString("en-US")}</b> <span>rows</span> · <b className="tabular-nums">{Object.keys(mapping).length}</b> <span>fields matched</span></span></div>{run.sheets.length > 1 && <div className="w-56"><One label="Sheet" clearable={false} options={run.sheets.map((s) => ({ value: s, label: s }))} value={run.sheet} onChange={onSheet} /></div>}</div>
      <div className="grid gap-5 lg:grid-cols-2">{GROUPS.map(([g, tone]) => { const list = CLIENT_COLUMNS.filter((c) => c.group === g && (all || c.required || mapping[c.key] !== undefined)); return (
        <section key={g} className="card p-5" style={tint(tone)}><h2 className="mb-3 flex items-center gap-2 font-extrabold"><span className="size-3 rounded-full bg-(--pick)" />{g}</h2>
          {!list.length && <p className="text-sm muted">Nothing in your file for this part.</p>}
          <div className="space-y-2.5">{list.map((c) => <div key={c.key} className="grid items-center gap-x-3 gap-y-1 sm:grid-cols-[9.5rem_1fr]"><span className="text-sm font-semibold">{c.label}{c.required && " *"}</span><One label={c.label} placeholder="Not in the file" options={cols} value={mapping[c.key] === undefined ? "" : String(mapping[c.key])} onChange={(v) => set(c.key, v)} /></div>)}</div></section>); })}</div>
      <button type="button" onClick={() => setAll(!all)} className="text-sm font-semibold text-(--accent) hover:underline">{all ? "Show matched fields only" : "Show every field"}</button>
      {!!free.length && <div className="rounded-2xl border border-dashed p-4 text-sm"><span className="font-semibold">Columns that are not used:</span> <span className="muted" data-no-translate>{free.map(([h]) => h).join(", ")}</span></div>}
      <div className="flex flex-wrap justify-between gap-3"><Button variant="ghost" onClick={onBack}>Another file</Button><Button size="lg" loading={busy === "check"} disabled={mapping.name === undefined || !!busy} onClick={onNext}>Check the rows<ArrowRight className="size-4 rtl:rotate-180" /></Button></div>
      {mapping.name === undefined && <p role="alert" className="text-end text-sm text-(--bad)">Choose the column with the company name</p>}
    </div>
  );
}

function Check({ run, summary: s, existing, decisions, busy, onExisting, onDecide, onBack, onSave }: { run: Run; summary: Summary; existing: "fill" | "skip"; decisions: Record<string, Choice>; busy: string | null; onExisting: (v: "fill" | "skip") => void; onDecide: (d: Record<string, Choice>) => void; onBack: () => void; onSave: () => void }) {
  const [only, setOnly] = useState<State | "">(run.results.some((r) => r.state === "check") ? "check" : ""); const [shown, setShown] = useState(50);
  const counts = useMemo(() => Object.fromEntries(ORDER.map((k) => [k, run.results.filter((r) => r.state === k).length])) as Record<State, number>, [run]);
  // A row somebody decided stays in view with its choice, instead of jumping to another group.
  const list = run.results.filter((r) => !only || r.state === only || (only === "check" && !!decisions[r.row])); const work = s.added + s.filled;
  const decide = (row: number, c: Choice) => { const d = { ...decisions }; if (d[row] === c) delete d[row]; else d[row] = c; onDecide(d); };
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{ORDER.filter((k) => counts[k]).map((k) => { const l = LOOK[k]; return <button key={k} type="button" aria-pressed={only === k} onClick={() => { setOnly(only === k ? "" : k); setShown(50); }} style={tint(l.tone)} className={cx("card flex items-center gap-3 p-4 text-start transition hover:-translate-y-0.5", only === k && "border-(--pick)! ring-2 ring-(--pick)")}><span className="pick-solid grid size-10 shrink-0 place-items-center rounded-xl"><l.Icon className="size-5" /></span><span><AnimatedNumber value={counts[k]} className="block text-2xl font-extrabold leading-none" /><span className="text-xs font-semibold muted">{l.label}</span></span></button>; })}</div>
      <div className="card flex flex-wrap items-center gap-3 p-4 text-sm"><span className="font-semibold">Clients you have already</span><div role="radiogroup" className="flex flex-wrap gap-2">{([["fill", "Complete empty fields"], ["skip", "Leave them as they are"]] as const).map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={existing === k} disabled={!!busy} onClick={() => onExisting(k)} className={cx("rounded-full border px-4 py-1.5 font-semibold transition", existing === k ? "border-transparent! bg-(--accent) text-(--accent-ink)" : "bg-(--surface-solid)")}>{l}</button>)}</div>{busy === "check" && <Loader2 className="size-4 animate-spin muted" />}</div>
      <div className="card overflow-hidden"><div className="scroll-thin overflow-x-auto"><table className="tbl text-sm"><thead><tr><th>Row</th><th>Company</th><th>Contact</th><th>Result</th><th>What happens</th></tr></thead><tbody>
        {list.slice(0, shown).map((r) => { const l = LOOK[r.state]; const ask = r.state === "check" || !!decisions[r.row]; return <tr key={r.row}><td className="tabular-nums muted">{r.row}</td><td className="min-w-44 font-semibold" data-no-translate>{r.name || "—"}</td><td data-no-translate>{r.contact || "—"}</td><td><span style={tint(l.tone)} className="pick-tile inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold"><l.Icon className="size-3.5" />{l.label}</span></td>
          <td className="min-w-72">{r.match && <div><span>{r.match.reason}</span>: <Link target="_blank" href={`${APP}/clients?open=${r.match.id}`} className="font-semibold text-(--accent) hover:underline" data-no-translate>{r.match.name}</Link> <span className="text-xs muted" data-no-translate>{r.match.code}</span></div>}{r.sameAsRow && <div><span>Same company as row</span> <b>{r.sameAsRow}</b></div>}{r.notes.map((n) => <div key={n} className="text-xs muted">{n}</div>)}
            {ask && <div className="mt-2 flex flex-wrap gap-1.5">{([["new", "Add as new"], ["fill", "Same company"], ["skip", "Leave out"]] as const).map(([k, t]) => <button key={k} type="button" aria-pressed={decisions[r.row] === k} disabled={!!busy} onClick={() => decide(r.row, k)} className={cx("rounded-full border px-3 py-1 text-xs font-bold transition", decisions[r.row] === k ? "border-transparent! bg-(--accent) text-(--accent-ink)" : "bg-(--surface-solid) hover:border-(--accent)!")}>{t}</button>)}</div>}</td></tr>; })}
      </tbody></table></div>{list.length > shown && <button type="button" onClick={() => setShown(shown + 200)} className="w-full border-t py-3 text-sm font-bold text-(--accent) hover:bg-(--surface-2)">Show more rows</button>}</div>
      <div className="dock-aware card sticky bottom-3 z-10 flex flex-wrap items-center gap-3 bg-(--surface-solid)! p-4"><Button variant="ghost" icon={<ArrowLeft className="size-4 rtl:rotate-180" />} onClick={onBack}>Columns</Button><span className="min-w-0 flex-1 text-sm">{s.check > 0 && <span className="text-(--warn)"><span>Rows without a decision, left out:</span> <b>{s.check}</b> </span>}{s.problems > 0 && <span className="muted"><span>Rows that cannot be used, listed in the report:</span> <b>{s.problems}</b></span>}</span>
        <Button size="lg" loading={busy === "save"} disabled={!work || !!busy} icon={<CheckCircle2 className="size-5" />} onClick={onSave}>{work ? <><span>Save</span><span className="tabular-nums">{work.toLocaleString("en-US")}</span><span>{work === 1 ? "client" : "clients"}</span></> : "Nothing to save"}</Button></div>
    </div>
  );
}

function Past({ list }: { list?: Past[] }) {
  if (!list) return <Skeleton className="mt-6 h-24" />; if (!list.length) return null;
  return (
    <section className="card mt-6 overflow-hidden"><h2 className="flex items-center gap-2 border-b px-5 py-4 font-extrabold"><History className="size-4 text-(--accent)" />Earlier imports</h2>
      <ul className="divide-y">{list.map((x) => <li key={x.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 px-5 py-3 text-sm"><div className="min-w-48 flex-1"><b className="block break-words" data-no-translate>{x.fileName}</b><span className="text-xs muted" data-no-translate>{fmtDateTime(x.createdAt)}{x.by ? ` · ${x.by}` : ""}</span></div><span className="flex flex-wrap gap-1.5"><Badge tone="ok"><b>{x.added}</b><span>added</span></Badge>{!!x.filled && <Badge tone="info"><b>{x.filled}</b><span>completed</span></Badge>}{!!(x.skipped + x.problems) && <Badge tone="warn"><b>{x.skipped + x.problems}</b><span>left out</span></Badge>}</span><Report id={x.id} size="sm" /></li>)}</ul></section>
  );
}
