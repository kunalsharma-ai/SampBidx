"use client";
import { useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowRight, Banknote, Building2, CalendarDays, CheckCheck, CheckCircle2, Columns3, Copy, Database, Download, FileCheck2, FileSpreadsheet, FileText, Globe2, History, ListChecks, Loader2, Microscope, ShieldCheck, TriangleAlert, UploadCloud, UserRound, Wand2, type LucideIcon } from "lucide-react";
import { IMPORTS, MAX_IMPORT_BYTES, importFields, type ImportKind } from "@sampbidx/core";
import { Button, DropZone, FormSection, Toggle, errorText, useToast, type SectionTone } from "@/components/ui";
import { post } from "@/lib/api";
import { cx, fmtDateTime, numLocale } from "@/lib/format";
import { One } from "../ops/bits";
import { useMaster } from "../MasterPick";
import { CheckRows } from "./CheckRows";
import { RunView } from "./RunView";
import { KIND_LOOK, count, grad, homeOf, readFile, type CheckResult, type Choices } from "./bits";

const STEPS = [["Upload", UploadCloud], ["Match columns", Columns3], ["Check rows", ListChecks], ["Confirm", FileCheck2], ["Result", CheckCircle2]] as const;
type Picked = { name: string; dataBase64: string; size: number };

/**
 * One wizard for every import. Give it a `kind`; it brings its own upload, column matching, preview, corrections,
 * confirmation, progress and result. `onDone` runs after records were saved, `onRun` when an import starts.
 */
export function ImportWizard({ kind, list: given, onDone, onRun, onList }: { kind: ImportKind; /** Master Data list to fill */ list?: string; onDone?: () => unknown; onRun?: (id: string | null) => void; onList?: (list: string) => void }) {
  const def = IMPORTS[kind], look = KIND_LOOK[kind], toast = useToast(); const master = kind === "master-data"; const m = useMaster(master); const list = master ? given ?? "" : undefined;
  const blank: Choices = { existing: def.modes[0], rules: def.rules.map((r) => r.key), decisions: {}, edits: {} };
  const [step, setStep] = useState(0); const [file, setFile] = useState<Picked | null>(null); const [r, setR] = useState<CheckResult | null>(null); const [sheet, setSheet] = useState(""); const [mapping, setMapping] = useState<Record<string, number>>({});
  const [c, setC] = useState<Choices>(blank); const [addValues, setAddValues] = useState(true); const [again, setAgain] = useState(false); const [busy, setBusy] = useState<string | null>(null); const [run, setRun] = useState<string | null>(null); const [bad, setBad] = useState("");
  const turn = useRef(0); const wait = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const base = (f = file, s = sheet) => ({ name: f!.name, dataBase64: f!.dataBase64, ...(s ? { sheet: s } : {}), ...(list ? { list } : {}) });
  /** Only the newest answer counts, so quick decisions never flicker back. */
  const check = async (key: string, body: object) => { const n = ++turn.current; clearTimeout(wait.current); setBusy(key); try { const x = await post<CheckResult>(`/imports/${kind}/check`, body); return n === turn.current ? x : null; } catch (e) { if (n === turn.current) { if (key === "read") setBad(errorText(e)); else toast({ tone: "bad", text: errorText(e) }); } return null; } finally { if (n === turn.current) setBusy(null); } };
  const take = async (x?: File) => {
    if (!x || busy) return; setBad("");
    if (master && !list) return setBad("Choose the list first");
    if (!/\.(xlsx|csv|txt)$/i.test(x.name)) return setBad(/\.xls$/i.test(x.name) ? "Old .xls files cannot be read. Open the file in Excel and save it as .xlsx." : "Choose an Excel (.xlsx) or CSV file");
    if (x.size > MAX_IMPORT_BYTES) return setBad("The file is larger than 8 MB. Split it into smaller files."); if (!x.size) return setBad("The file is empty");
    setBusy("read"); let f: Picked; try { f = { name: x.name, size: x.size, dataBase64: await readFile(x) }; } catch (e) { setBad(errorText(e)); setBusy(null); return; }
    const a = await check("read", base(f, "")); if (!a) return; setFile(f); setR(a); setSheet(a.sheet); setMapping(a.mapping); setC(blank); setAgain(false); setStep(1);
  };
  const otherSheet = async (s: string) => { const a = await check("sheet", base(file, s)); if (a) { setSheet(a.sheet); setR(a); setMapping(a.mapping); setC(blank); } };
  const recheck = async (next: Choices, key = "check", map = mapping) => { const a = await check(key, { ...base(), mapping: map, ...next }); if (a) setR(a); return a; };
  /** Shows a choice at once and asks the server a moment later, so ten quick clicks are one question. */
  const change = (p: Partial<Choices>, now = false) => { const next = { ...c, ...p }; setC(next); clearTimeout(wait.current); if (now) void recheck(next); else { turn.current++; setBusy("check"); wait.current = setTimeout(() => void recheck(next), 500); } };
  const start = async () => { setBusy("start"); try { const x = await post<{ id: string }>(`/imports/${kind}/run`, { ...base(), mapping, ...c, addValues: addValues && !!r?.canAddValues && !!r.newValues.length, again }); setRun(x.id); setStep(4); onRun?.(x.id); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(null); };
  const reset = () => { turn.current++; clearTimeout(wait.current); setStep(0); setFile(null); setR(null); setC(blank); setRun(null); setBad(""); setBusy(null); setSheet(""); onRun?.(null); };
  const s = r?.summary; const work = (s?.added ?? 0) + (s?.updated ?? 0); const left = s ? s.same + s.check + s.skipped + s.failed : 0;

  return (
    <div style={{ "--pick": look.tone } as React.CSSProperties}>
      <ol className="card mb-5 grid grid-cols-5 gap-1 p-3 sm:p-4">{STEPS.map(([t, Icon], i) => { const past = i < step || (i === 4 && step === 4); return (
        <li key={t} aria-current={i === step ? "step" : undefined} className="relative flex flex-col items-center gap-1.5 text-center">
          {i > 0 && <span aria-hidden className="absolute end-1/2 top-5 h-1 w-full -translate-y-1/2 overflow-hidden rounded-full bg-(--surface-2)"><motion.span className="block h-full rounded-full" style={grad(kind)} initial={false} animate={{ width: i <= step ? "100%" : "0%" }} transition={{ duration: 0.35 }} /></span>}
          <span style={i <= step ? grad(kind) : undefined} className={cx("relative z-10 grid size-10 place-items-center rounded-2xl transition", i <= step ? "text-white shadow-lg" : "border bg-(--surface-solid) muted", i === step && "scale-110")}>{past && i !== step ? <CheckCheck className="size-5" /> : <Icon className="size-5" />}</span>
          <span className={cx("text-[0.7rem] font-bold leading-tight sm:text-sm", i !== step && "muted max-sm:sr-only")}>{t}</span>
        </li>); })}</ol>
      <AnimatePresence mode="wait"><motion.div key={step} initial={{ opacity: 0, x: 18 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -18 }} transition={{ duration: 0.18 }}>
        {step === 0 && <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(17rem,1fr)]">
          <div className="card space-y-4 p-4 sm:p-6">
            {master && <div className="fld" style={{ "--pick": look.tone } as React.CSSProperties}><div className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold"><span className="fld-ic"><Database className="size-3" /></span>Which list do you want to fill?</div><One label="List" placeholder="Choose a list" clearable={false} options={(m.data?.lists ?? []).filter((l) => !l.fixed).map((l) => ({ value: l.key, label: l.label, hint: l.total.toLocaleString(numLocale()) }))} value={list ?? ""} onChange={(v) => { setBad(""); onList?.(v); }} /></div>}
            <DropZone tone={look.tone} icon={FileSpreadsheet} busy={!!busy} disabled={master && !list} accept=".xlsx,.csv,.txt" label={`${def.label}: choose a file`} title={master && !list ? "Choose the list first" : "Drop your Excel or CSV file here"} text={`or click to choose. Up to ${def.maxRows.toLocaleString(numLocale())} rows and 8 MB.`} onFiles={(f) => take(f[0])} />
            <AnimatePresence>{bad && <motion.div role="alert" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden"><p className="flex items-start gap-2 rounded-2xl border border-(--bad) bg-[color-mix(in_oklab,var(--bad)_9%,transparent)] p-3 text-sm font-medium"><TriangleAlert className="mt-0.5 size-4 shrink-0 text-(--bad)" /><span>{bad}</span></p></motion.div>}</AnimatePresence>
            <div className="flex flex-wrap items-center gap-2 text-sm"><span className="font-semibold">Start with a template:</span>{(["xlsx", "csv"] as const).map((f) => <a key={f} href={master && !list ? undefined : `/api/imports/${kind}/template?format=${f}${list ? `&list=${list}` : ""}`} download aria-disabled={master && !list} className={cx("pick-tile inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 font-bold transition hover:-translate-y-px", master && !list && "pointer-events-none opacity-50")}><Download className="size-4" />{f === "xlsx" ? "Excel" : "CSV"}</a>)}</div>
          </div>
          <div className="card p-5 sm:p-6"><h2 className="font-extrabold">What happens with your file</h2><ul className="mt-4 space-y-3.5 text-sm">{([[Columns3, "Your headings are recognised. You can correct every match."], [Copy, kind === "bids" ? "Similar bids are found. You decide about each of them." : "Records you have already are found, so nothing is added twice."], [Wand2, "Rows with a mistake are marked and explained. Correct them here or in your file."], [ShieldCheck, "Nothing is saved before you confirm. If something goes wrong, nothing is saved at all."]] as const).map(([Icon, t]) => <li key={t} className="flex gap-3"><span className="pick-tile grid size-8 shrink-0 place-items-center rounded-xl"><Icon className="size-4" /></span><span className="pt-1">{t}</span></li>)}</ul></div>
        </div>}
        {step === 1 && r && <Match kind={kind} list={list} r={r} file={file!} mapping={mapping} setMapping={setMapping} busy={busy} onSheet={otherSheet} onBack={reset} onNext={async () => { const next = { ...c, edits: {}, decisions: {} }; setC(next); const a = await recheck(next, "next"); if (a?.summary) setStep(2); }} />}
        {step === 2 && r?.summary && <CheckRows kind={kind} list={list} r={r} c={c} busy={busy} onChange={change} body={() => ({ ...base(), mapping, ...c })} fileName={file!.name} onBack={() => setStep(1)} onNext={() => setStep(3)} />}
        {step === 3 && r && s && <div className="card overflow-hidden">
          <div className="relative overflow-hidden px-6 py-8 text-center text-white" style={grad(kind)}><span aria-hidden className="desk-gleam" /><div className="text-sm font-semibold opacity-90">Ready to import from</div><div className="mt-1 text-xl font-extrabold break-words" data-no-translate>{file!.name}</div>
            <div className="mx-auto mt-6 grid max-w-2xl grid-cols-2 gap-3 sm:grid-cols-4">{([["Will be added", s.added], ["Will be changed", s.updated], ["Contacts added", s.contacts], ["Left out", left]] as const).filter(([l]) => l !== "Contacts added" || kind === "clients" || kind === "vendors").map(([l, n]) => <div key={l} className="rounded-2xl bg-white/15 p-3"><div className="text-3xl font-extrabold tabular-nums">{n.toLocaleString(numLocale())}</div><div className="text-xs font-semibold">{l}</div></div>)}</div></div>
          <div className="space-y-4 p-5 sm:p-6">
            {r.before && <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-(--warn) bg-[color-mix(in_oklab,var(--warn)_11%,transparent)] p-4 text-sm"><input type="checkbox" className="mt-0.5" checked={again} onChange={(e) => setAgain(e.target.checked)} /><span><b className="flex items-center gap-1.5"><History className="size-4" />This file was imported before</b><span className="mt-1 block"><span data-no-translate>{fmtDateTime(r.before.at)}{r.before.by ? ` · ${r.before.by}` : ""}</span></span><span className="mt-1 block font-semibold">Yes, import it again</span></span></label>}
            {r.newValues.length > 0 && <div className="rounded-2xl border p-4"><div className="flex items-start gap-3"><span className="pick-solid grid size-9 shrink-0 place-items-center rounded-xl"><Database className="size-4" /></span><div className="min-w-0 flex-1"><b>New options for Master Data</b><p className="text-sm muted">{r.canAddValues ? "These values are not in your lists yet. Added there, every form can offer them." : "These values are not in your lists yet. They are kept on the records. An Admin can add them to Master Data."}</p></div>{r.canAddValues && <Toggle label="Add new options to Master Data" checked={addValues} onChange={setAddValues} />}</div>
              <div className="mt-3 space-y-2">{r.newValues.map((v) => <div key={v.list} className="flex flex-wrap items-center gap-1.5 text-sm"><span className="me-1 font-semibold">{v.label}</span>{v.values.slice(0, 12).map((x) => <span key={x} className="pick-chip rounded-lg px-2 py-0.5 text-xs font-semibold" data-no-translate>{x}</span>)}{v.values.length > 12 && <span className="text-xs muted">+{v.values.length - 12}</span>}</div>)}</div></div>}
            {left > 0 && <p className="flex items-start gap-2 text-sm"><TriangleAlert className="mt-0.5 size-4 shrink-0 text-(--warn)" /><span><b className="tabular-nums">{left.toLocaleString(numLocale())}</b> <span>{left === 1 ? "row is left out. You can download it with the reason, correct it and upload it again." : "rows are left out. You can download them with the reason, correct them and upload them again."}</span></span></p>}
            <div className="flex flex-wrap justify-between gap-3 border-t pt-4"><Button variant="ghost" onClick={() => setStep(2)}>Back to the rows</Button><Button size="lg" loading={busy === "start"} disabled={!work || !!busy || (!!r.before && !again)} icon={<UploadCloud className="size-5" />} onClick={start}><span>Import</span><span className="tabular-nums">{work.toLocaleString(numLocale())}</span><span>{count(work, kind)}</span></Button></div>
          </div></div>}
        {step === 4 && run && <RunView id={run} onDone={onDone} onAgain={reset} home={homeOf(kind, list)} />}
      </motion.div></AnimatePresence>
    </div>
  );
}

const GROUP_LOOK: Record<string, [LucideIcon, SectionTone]> = { Company: [Building2, "company"], Client: [Building2, "company"], Contact: [UserRound, "people"], Place: [Globe2, "place"], Capabilities: [Microscope, "skills"], Study: [Microscope, "skills"], Commercial: [Banknote, "money"], "Dates and budget": [CalendarDays, "time"], Bid: [FileText, "company"], Entry: [Database, "text"] };
function Match({ kind, list, r, file, mapping, setMapping, busy, onSheet, onBack, onNext }: { kind: ImportKind; list?: string; r: CheckResult; file: Picked; mapping: Record<string, number>; setMapping: (m: Record<string, number>) => void; busy: string | null; onSheet: (s: string) => void; onBack: () => void; onNext: () => void }) {
  const fields = useMemo(() => importFields(kind, list), [kind, list]); const groups = [...new Set(fields.map((f) => f.group))]; const [all, setAll] = useState(false);
  const used = new Set(Object.values(mapping)); const free = r.headers.map((h, i) => [h, i] as const).filter(([h, i]) => h && !used.has(i)); const missing = fields.filter((f) => f.required && mapping[f.key] === undefined);
  const cols = r.headers.map((h, i) => ({ value: String(i), label: h || `Column ${i + 1}`, hint: r.sample.map((x) => x[i]).find(Boolean)?.slice(0, 30) }));
  // One column of the file belongs to one field, so choosing it here takes it away elsewhere.
  const set = (k: string, v: string) => { const m = { ...mapping }; for (const x of Object.keys(m)) if (String(m[x]) === v) delete m[x]; if (v) m[k] = Number(v); else delete m[k]; setMapping(m); };
  const same = JSON.stringify(mapping) === JSON.stringify(r.mapping);
  return (
    <div className="space-y-5">
      <div className="card flex flex-wrap items-center gap-4 p-5"><span className="grid size-12 shrink-0 place-items-center rounded-2xl text-white shadow-lg" style={grad(kind)}><FileSpreadsheet className="size-6" /></span>
        <div className="min-w-0 flex-1 basis-52"><b className="block break-words" data-no-translate>{file.name}</b><span className="text-sm muted"><b className="tabular-nums">{r.rows.toLocaleString(numLocale())}</b> <span>rows</span> · <b className="tabular-nums">{Object.keys(mapping).length}</b> <span>columns matched</span></span></div>
        {r.sheets.length > 1 && <div className="w-full sm:w-60"><One label="Sheet" clearable={false} disabled={!!busy} options={r.sheets.map((s) => ({ value: s, label: s }))} value={r.sheet} onChange={onSheet} /></div>}
        <div className="flex flex-wrap gap-2">{!same && <Button variant="soft" icon={<Wand2 className="size-4" />} onClick={() => setMapping(r.mapping)}>Match automatically</Button>}<Button variant="outline" onClick={() => setAll(!all)}>{all ? "Matched fields only" : "Show every field"}</Button></div></div>
      {missing.length > 0 && <p role="alert" className="flex items-start gap-2 rounded-2xl border border-(--bad) bg-[color-mix(in_oklab,var(--bad)_8%,transparent)] p-4 text-sm font-semibold"><TriangleAlert className="mt-0.5 size-4 shrink-0 text-(--bad)" /><span><span>Choose the column for:</span> {missing.map((f) => f.label).join(", ")}</span></p>}
      <div className="grid items-start gap-5 lg:grid-cols-2">{groups.map((g) => { const [Icon, tone] = GROUP_LOOK[g] ?? [Columns3, "text"]; const shown = fields.filter((f) => f.group === g && (all || f.required || mapping[f.key] !== undefined)); if (!shown.length) return null; return (
        <FormSection key={g} title={g} icon={Icon} tone={tone} cols={1} aside={<span className="pick-tile rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums">{shown.filter((f) => mapping[f.key] !== undefined).length}/{fields.filter((f) => f.group === g).length}</span>}>
          {shown.map((f) => { const at = mapping[f.key], ex = at === undefined ? "" : r.sample.map((x) => x[at]).filter(Boolean).slice(0, 2).join(" / "); return (
            <div key={f.key} className="grid items-center gap-x-3 gap-y-1 sm:grid-cols-[10rem_minmax(0,1fr)]"><div className="min-w-0 text-sm font-semibold"><span>{f.label}</span>{f.required && <span className="fld-must"> *</span>}{f.hint && <span className="block text-[0.7rem] font-normal leading-tight muted">{f.hint}</span>}</div>
              <div className="min-w-0"><One label={f.label} placeholder="Not in the file" options={cols} value={at === undefined ? "" : String(at)} onChange={(v) => set(f.key, v)} />{ex && <div className="mt-1 truncate px-1 text-xs muted" data-no-translate>{ex}</div>}</div></div>); })}
        </FormSection>); })}</div>
      {free.length > 0 && <div className="rounded-2xl border border-dashed p-4 text-sm"><span className="font-semibold">Columns that are not used:</span> <span className="muted" data-no-translate>{free.map(([h]) => h).join(", ")}</span></div>}
      <div className="dock-aware card sticky bottom-20 z-10 md:bottom-3 flex flex-wrap justify-between gap-3 bg-(--surface-solid)! p-4"><Button variant="ghost" onClick={onBack}>Another file</Button><Button size="lg" loading={busy === "next"} disabled={missing.length > 0 || !!busy} onClick={onNext}><span>Check the rows</span><ArrowRight className="size-4 rtl:rotate-180" /></Button></div>
      {busy === "sheet" && <p className="flex items-center gap-2 text-sm muted"><Loader2 className="size-4 animate-spin" />Reading the sheet</p>}
    </div>
  );
}
