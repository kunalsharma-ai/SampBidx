"use client";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, ArrowRight, Check, CheckCircle2, CloudUpload, FileText, Plus, Save, Send, Trash2 } from "lucide-react";
import { answerProblems, answerTotals, countryByCode, DOCUMENT_KINDS, PRICE_WAYS, QUOTE_FIELDS, QUOTE_FILES, QUOTE_SECTIONS, type DocumentKind, type PriceWay, type QuoteAnswer, type QuoteField, type QuoteSection } from "@sampbidx/core";
import { Notice } from "./Notice";
import { CurrencyOne } from "@/components/features/MasterPick";
import { newKey } from "@/components/features/mail/common";
import { CountryFlag } from "@/components/ui/CountryFlag";
import { COUNTRY_OPTIONS, One, type Option } from "@/components/features/ops/bits";
import { Button, DropZone, Field, Input, Select, Textarea, ToggleRow, errorText, useToast } from "@/components/ui";
import { ApiError, post, put } from "@/lib/api";
import { fmtDate, fmtDateTime, fmtMoney, fmtNumber } from "@/lib/format";
import { uploadFiles, type UploadedFile } from "@/lib/upload";
import { firstAnswer, type Need, type Profile, type VendorView } from "./answer";
import { ActionBar } from "@/components/ui/ActionBar";

export const cname = (c: string) => countryByCode(c)?.name ?? c;
export const Facts = ({ rows }: { rows: [string, ReactNode][] }) => <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">{rows.filter(([, v]) => v !== null && v !== undefined && v !== "").map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-xs muted">{k}</dt><dd className="mt-0.5 whitespace-pre-line break-words font-semibold">{v}</dd></div>)}</dl>;
const decimal = (v: string) => v.replace(",", ".").replace(/[^\d.]/g, ""); const whole = (v: string) => v.replace(/\D/g, "");

/** What is asked for: every fact the buyer entered for vendors, and nothing else. */
export function RequestFacts({ d, base }: { d: VendorView; base: string }) {
  const r = d.rfq; const words: [string, string | null][] = [["What the project is about", r.brief], ["Methodology", r.methodology], ["Please quote", r.requestedCosting], ["Deliverables", r.deliverables], ["Project timeline", r.timeline]];
  return (
    <div className="space-y-6">
      <div className="grid gap-5 md:grid-cols-2">{words.filter(([, v]) => v).map(([k, v], i) => <section key={k} className={i === 0 ? "md:col-span-2" : undefined}><h3 className="text-sm font-extrabold">{k}</h3><p className="mt-1 whitespace-pre-line break-words text-sm leading-relaxed" data-no-translate>{v}</p></section>)}</div>
      {r.requirements.length > 0 && <section><h3 className="mb-2 text-sm font-extrabold">What is needed in each country</h3><ul className="grid gap-3 sm:grid-cols-2">{r.requirements.map((n) => <li key={n.country} className="rounded-2xl border bg-(--surface-2) p-4 text-sm"><div className="flex flex-wrap items-baseline justify-between gap-2"><b className="text-base">{cname(n.country)}</b><span className="font-extrabold text-(--accent)"><span>{fmtNumber(n.sampleSize)}</span> <span>completes</span></span></div>{(n.loi != null || n.ir != null) && <p className="mt-1.5 flex flex-wrap gap-x-4 muted">{n.loi != null && <span>Interview <b className="text-(--text)">{n.loi} min</b></span>}{n.ir != null && <span>Incidence <b className="text-(--text)">{n.ir}%</b></span>}</p>}{n.audience && <p className="mt-1.5 break-words" data-no-translate>{n.audience}</p>}{n.notes && <p className="mt-1 whitespace-pre-line break-words text-xs muted" data-no-translate>{n.notes}</p>}</li>)}</ul></section>}
      {r.attachments.length > 0 && <section><h3 className="mb-2 text-sm font-extrabold">Documents</h3><ul className="grid gap-2 sm:grid-cols-2">{r.attachments.map((f) => <li key={f.id}><a href={`/api${base}/files/${f.id}`} download className="flex items-center gap-2.5 rounded-2xl border p-3 text-sm font-semibold hover:border-(--accent)"><FileText className="size-4 shrink-0 text-(--accent)" /><span className="min-w-0 flex-1 truncate" data-no-translate>{f.name}</span><span className="text-xs text-(--accent)">Download</span></a></li>)}</ul></section>}
    </div>
  );
}

/** One question of the form. */
function Question({ f, a, set, required, error }: { f: QuoteField; a: QuoteAnswer; set: (k: string, v: string) => void; required: boolean; error?: string }) {
  const v = a.fields[f.key] ?? ""; const unit = { money: a.currency, percent: "%", days: "days" }[f.kind as string]; const wide = f.kind === "long";
  return (
    <Field label={f.label} hint={f.hint} required={required} error={error} className={wide || f.kind === "choice" ? "sm:col-span-2" : undefined}>
      {f.kind === "choice" ? <span role="radiogroup" aria-label={f.label} className="grid gap-2 sm:grid-cols-3">{f.options!.map((o) => <button key={o.value} type="button" role="radio" aria-label={o.label} aria-checked={v === o.value} onClick={(e) => { e.preventDefault(); set(f.key, o.value); }} className="vq-way !items-center text-sm font-bold"><span className={`grid size-5 shrink-0 place-items-center rounded-full border-2 ${v === o.value ? "border-(--accent) bg-(--accent) text-white" : ""}`}>{v === o.value && <Check className="size-3" />}</span>{o.label}</button>)}</span>
        : wide ? <Textarea rows={3} className="!min-h-20" maxLength={4000} value={v} onChange={(e) => set(f.key, e.target.value)} />
        : f.kind === "date" ? <Input type="date" value={v} onChange={(e) => set(f.key, e.target.value)} />
        : <span className="relative block"><Input inputMode={f.kind === "text" ? undefined : f.kind === "days" || f.kind === "int" ? "numeric" : "decimal"} className={unit ? "!pe-14" : undefined} maxLength={f.kind === "text" ? 300 : 20} value={v} onChange={(e) => set(f.key, f.kind === "text" ? e.target.value : f.kind === "days" || f.kind === "int" ? whole(e.target.value) : decimal(e.target.value))} />{unit && <span aria-hidden className="pointer-events-none absolute inset-y-0 end-3.5 grid place-items-center text-xs font-bold muted">{unit}</span>}</span>}
    </Field>
  );
}

function Prices({ a, change, needs, ways, bad }: { a: QuoteAnswer; change: (p: Partial<QuoteAnswer>) => void; needs: Need[]; ways: PriceWay[]; bad: (p: string) => string | undefined }) {
  const line = (i: number, p: Partial<QuoteAnswer["lines"][number]>) => change({ lines: a.lines.map((l, j) => (j === i ? { ...l, ...p } : l)) }); const item = (i: number, p: Partial<QuoteAnswer["items"][number]>) => change({ items: a.items.map((l, j) => (j === i ? { ...l, ...p } : l)) }); const add = () => change({ items: [...a.items, { id: newKey().slice(0, 40), service: "", country: null, quantity: "1", unitRate: "" }] });
  const places: Option[] = needs.length ? needs.map((n) => ({ value: n.country, label: cname(n.country), mark: <CountryFlag code={n.country} /> })) : COUNTRY_OPTIONS; const hint: Record<PriceWay, string> = { COUNTRY: "A price per complete, and set-up costs where you have them", LINES: "List what you charge for, one line at a time", TOTAL: "A single amount for everything" };
  const money = (path: string, v: string | null | undefined, on: (v: string) => void, label: string, required?: boolean) => <Field label={label} icon={null} error={bad(path)} required={required}><Input inputMode="decimal" maxLength={20} value={v ?? ""} onChange={(e) => on(decimal(e.target.value))} /></Field>;
  return (
    <div className="space-y-5">
      <div className="grid items-start gap-4 lg:grid-cols-[14rem_1fr]">
        <Field label="Your currency" required error={bad("currency")}><CurrencyOne plain value={a.currency} onChange={(v) => change({ currency: v })} /></Field>
        {ways.length > 1 && <div><p className="mb-1.5 text-[0.8rem] font-semibold">How do you want to give your price?</p><div role="radiogroup" aria-label="How do you want to give your price?" className="grid gap-2 sm:grid-cols-3">{ways.map((w) => <button key={w} type="button" role="radio" aria-checked={a.way === w} className="vq-way" onClick={() => { change({ way: w }); if (w === "LINES" && !a.items.length) change({ way: w, items: [{ id: newKey().slice(0, 40), service: "", country: null, quantity: "1", unitRate: "" }] }); }}><span className="min-w-0"><b className="block text-sm">{PRICE_WAYS[w]}</b><span className="mt-0.5 block text-xs muted">{hint[w]}</span></span></button>)}</div></div>}
      </div>
      {bad("prices") && <Notice>{bad("prices")}</Notice>}
      {a.way === "COUNTRY" && <ul className="space-y-3">{a.lines.map((l, i) => { const n = needs[i]; return <li key={l.country} className="rounded-2xl border p-4"><div className="mb-3 flex flex-wrap items-baseline justify-between gap-2"><b>{cname(l.country)}</b>{n && <span className="text-sm muted"><b className="text-(--text)">{fmtNumber(n.sampleSize)}</b> <span>completes needed</span></span>}</div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{money(`lines.${i}.cpi`, l.cpi, (v) => line(i, { cpi: v }), "Price per complete", true)}{money(`lines.${i}.setupFee`, l.setupFee, (v) => line(i, { setupFee: v }), "Set-up costs")}<Field label="You can deliver" icon={null} error={bad(`lines.${i}.feasible`)}><Input inputMode="numeric" maxLength={8} value={l.feasible ?? ""} onChange={(e) => { const v = whole(e.target.value); line(i, { feasible: v === "" ? null : Number(v) }); }} /></Field><Field label="Note" icon={null}><Input maxLength={500} value={l.note ?? ""} onChange={(e) => line(i, { note: e.target.value })} /></Field></div></li>; })}</ul>}
      {a.way === "LINES" && <div className="space-y-3"><AnimatePresence initial={false}>{a.items.map((l, i) => <motion.div key={l.id} layout initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="grid grid-cols-2 items-start gap-3 rounded-2xl border p-4 lg:grid-cols-[2fr_1.3fr_0.8fr_1fr_auto]">
        <Field label="Service or methodology" icon={null} required className="col-span-2 lg:col-span-1" error={bad(`items.${i}.service`)}><Input maxLength={160} value={l.service} onChange={(e) => item(i, { service: e.target.value })} /></Field><Field label="Country" icon={null} className="col-span-2 lg:col-span-1"><One label="Country" options={places} value={l.country ?? ""} onChange={(v) => item(i, { country: v || null })} placeholder="All countries" /></Field><Field label="Quantity" icon={null} required error={bad(`items.${i}.quantity`)}><Input inputMode="decimal" maxLength={12} value={l.quantity} onChange={(e) => item(i, { quantity: decimal(e.target.value) })} /></Field>{money(`items.${i}.unitRate`, l.unitRate, (v) => item(i, { unitRate: v }), "Unit price", true)}
        <Button variant="ghost" className="col-span-2 lg:col-span-1 lg:mt-6" aria-label={`Remove line ${i + 1}`} title="Remove" icon={<Trash2 className="size-4 text-(--bad)" />} onClick={() => change({ items: a.items.filter((x) => x.id !== l.id) })}><span className="lg:sr-only">Remove line</span></Button></motion.div>)}</AnimatePresence><Button variant="outline" icon={<Plus className="size-4" />} onClick={add}>Add another line</Button></div>}
      {a.way === "TOTAL" && <div className="max-w-xs">{money("total", a.total, (v) => change({ total: v }), "Price for the whole project", true)}</div>}
    </div>
  );
}

function Details({ d, value, set, bad }: { d: VendorView; value: Profile; set: (p: Partial<Profile>) => void; bad: Record<string, string> }) {
  const f = (k: keyof Profile, label: string, o: { required?: boolean; type?: string } = {}) => <Field label={label} required={o.required} error={bad[k]}><Input type={o.type} autoComplete="off" maxLength={200} value={value[k]} onChange={(e) => set({ [k]: e.target.value })} /></Field>;
  return (
    <div className="space-y-4">
      <p className="text-sm muted">These are the details we have. Correct them here if needed. Your changes belong to this quotation, and the buyer decides whether to update your record.</p>
      <div className="grid gap-4 sm:grid-cols-2">{f("company", "Company name", { required: true })}{f("contact", "Contact person", { required: true })}{f("email", "E-mail", { required: true, type: "email" })}{f("phone", "Phone", { type: "tel" })}{f("designation", "Job title")}{f("website", "Website")}<Field label="Country" error={bad.country}><One label="Country" options={COUNTRY_OPTIONS} value={value.country} onChange={(v) => set({ country: v })} /></Field>{f("city", "City")}</div>
      {d.vendorCode && <p className="text-xs muted">Your vendor number with {d.organisation}: <b className="text-(--text)" data-no-translate>{d.vendorCode}</b></p>}
    </div>
  );
}

export function Totals({ a, needs, form }: { a: QuoteAnswer; needs: Need[]; form: VendorView["form"] }) {
  const t = answerTotals(a, needs, form); const row = (k: string, v: string, minus?: boolean) => Number(v) > 0 && <div className="flex justify-between gap-3"><dt className="muted">{k}</dt><dd className="font-semibold">{minus ? "− " : ""}{fmtMoney(v, a.currency)}</dd></div>;
  return <dl className="space-y-2 text-sm">{row("Prices", t.base)}{row("Further charges", t.charges)}{row("Discount", t.discount, true)}{row("Tax", t.tax)}<div className="flex items-baseline justify-between gap-3 border-t pt-2.5"><dt className="font-extrabold">Total</dt><dd className="text-xl font-extrabold text-(--accent)" data-no-translate>{fmtMoney(t.total, a.currency)}</dd></div>{a.taxIncluded && <p className="text-xs muted">Your prices include tax.</p>}</dl>;
}
/** Everything that was typed, to read once more before sending or later. */
export function AnswerSheet({ a, needs, form, files }: { a: QuoteAnswer; needs: Need[]; form: VendorView["form"]; files: UploadedFile[] }) {
  const show = (f: QuoteField, v: string) => (f.kind === "money" ? fmtMoney(v, a.currency) : f.kind === "percent" ? `${v}%` : f.kind === "days" ? `${v} days` : f.kind === "date" ? fmtDate(v) : f.kind === "choice" ? f.options!.find((o) => o.value === v)?.label ?? v : v);
  return (
    <div className="space-y-6">
      <section><h3 className="mb-2.5 text-sm font-extrabold">{PRICE_WAYS[a.way]}</h3>
        {a.way === "COUNTRY" && <ul className="divide-y rounded-2xl border">{a.lines.filter((l) => l.cpi || l.feasible != null).map((l) => <li key={l.country} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-2.5 text-sm"><b>{cname(l.country)}</b><span className="flex flex-wrap gap-x-4 muted">{l.cpi && <span><b className="text-(--text)">{fmtMoney(l.cpi, a.currency)}</b> <span>per complete</span></span>}{l.setupFee && Number(l.setupFee) > 0 && <span>Set-up <b className="text-(--text)">{fmtMoney(l.setupFee, a.currency)}</b></span>}{l.feasible != null && <span><b className="text-(--text)">{fmtNumber(l.feasible)}</b> <span>completes possible</span></span>}</span>{l.note && <span className="w-full break-words text-xs muted">{l.note}</span>}</li>)}</ul>}
        {a.way === "LINES" && <ul className="divide-y rounded-2xl border">{a.items.map((l) => <li key={l.id} className="flex flex-wrap items-baseline justify-between gap-x-4 px-4 py-2.5 text-sm"><b className="min-w-0 break-words">{l.service}{l.country ? `, ${cname(l.country)}` : ""}</b><span className="muted"><span>{l.quantity}</span> × <b className="text-(--text)">{fmtMoney(l.unitRate || 0, a.currency)}</b></span></li>)}</ul>}
        <div className="mt-4 max-w-sm"><Totals a={a} needs={needs} form={form} /></div></section>
      {(Object.keys(QUOTE_SECTIONS) as QuoteSection[]).map((s) => { const rows = QUOTE_FIELDS.filter((f) => f.section === s && form.fields[f.key] !== "off" && a.fields[f.key]); return rows.length ? <section key={s}><h3 className="mb-2.5 text-sm font-extrabold">{QUOTE_SECTIONS[s]}</h3><Facts rows={rows.map((f) => [f.label, show(f, a.fields[f.key])])} /></section> : null; })}
      {a.files.length > 0 && <section><h3 className="mb-2 text-sm font-extrabold">Documents</h3><ul className="space-y-1.5 text-sm">{a.files.map((f) => <li key={f.id} className="flex min-w-0 items-center gap-2"><FileText className="size-4 shrink-0 text-(--accent)" /><span className="min-w-0 truncate" data-no-translate>{files.find((x) => x.id === f.id)?.name ?? "Document"}</span><span className="shrink-0 text-xs muted">{DOCUMENT_KINDS[f.kind]}</span></li>)}</ul></section>}
    </div>
  );
}

type Step = "request" | "details" | "prices" | "project" | "terms" | "review";
const STEP_NAME: Record<Step, string> = { request: "The request", details: "Your details", prices: "Prices", project: "Timeline and capabilities", terms: "Terms and documents", review: "Check and send" };

/**
 * The quotation form, step by step. `base` is where its API lives, e.g. /public/vendor/<token> or an address of the
 * vendor workspace: GET base, and base + /seen, /confirm, /draft (PUT), /submit, /files.
 */
export function QuotationForm({ d, base, onSent, aside }: { d: VendorView; base: string; onSent: (r: { code: string; version: number; at: string }) => void; aside?: ReactNode }) {
  const toast = useToast(); const form = d.form; const needs = d.rfq.requirements; const [a, setA] = useState<QuoteAnswer>(() => firstAnswer(d)); const [who, setWho] = useState<Profile>(() => ({ ...d.profile, ...(d.confirmed ?? {}) })); const [files, setFiles] = useState<UploadedFile[]>(() => [...d.draftFiles, ...d.quotes.flatMap((q) => q.attachments)]);
  const asked = (s: QuoteSection) => QUOTE_FIELDS.filter((f) => f.section === s && form.fields[f.key] !== "off"); const steps = useMemo(() => (["request", "details", "prices", "project", "terms", "review"] as Step[]).filter((s) => (s === "project" ? asked("timeline").length + asked("capability").length > 0 : s === "terms" ? asked("terms").length > 0 || form.documents !== "off" : true)), [form]); // eslint-disable-line react-hooks/exhaustive-deps
  const [step, setStep] = useState<Step>(() => (d.revision ? "prices" : d.confirmedAt ? (d.draft ? "prices" : "request") : "request")); const [confirmed, setConfirmed] = useState(!!d.confirmedAt); const [shown, setShown] = useState(false); const [server, setServer] = useState<Record<string, string>>({}); const [whoBad, setWhoBad] = useState<Record<string, string>>({}); const [busy, setBusy] = useState(""); const [saved, setSaved] = useState<string | null>(d.draftAt); const [dirty, setDirty] = useState(false); const [failed, setFailed] = useState(false); const [sure, setSure] = useState(false);
  const key = useRef(""); const latest = useRef(a); latest.current = a; const queue = useRef<Promise<unknown>>(Promise.resolve()); const top = useRef<HTMLDivElement>(null);
  const change = (p: Partial<QuoteAnswer>) => { setA((x) => ({ ...x, ...p })); setDirty(true); setServer({}); key.current = ""; }; const field = (k: string, v: string) => { setA((x) => ({ ...x, fields: { ...x.fields, [k]: v } })); setDirty(true); setServer((s) => { const { [`fields.${k}`]: _gone, ...rest } = s; return rest; }); key.current = ""; };
  const problems = useMemo(() => answerProblems(a, form, needs), [a, form, needs]); const bad = (p: string) => server[p] ?? (shown ? problems.find((x) => x.path === p)?.message : undefined);
  const save = (quiet?: boolean) => { const now = latest.current; return (queue.current = queue.current.then(async () => { try { const r = await put<{ at: string }>(`${base}/draft`, { answer: now }); setSaved(r.at); if (latest.current === now) setDirty(false); setFailed(false); if (!quiet) toast({ tone: "ok", text: "Draft saved. You can come back later." }); } catch (e) { setFailed(true); if (!quiet) toast({ tone: "bad", text: errorText(e) }); } })); };
  useEffect(() => { if (!dirty || busy === "send") return; const t = setTimeout(() => void save(true), 1500); return () => clearTimeout(t); }, [a, dirty]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void post(`${base}/seen`).catch(() => undefined); }, [base]);
  const go = (s: Step) => { setStep(s); setTimeout(() => top.current?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }), 30); }; const at = steps.indexOf(step);
  const of = (x: { path: string; section: string }): Step => (/^(currency|lines|items|total|prices)/.test(x.path) || x.section === "commercial" ? "prices" : x.section === "timeline" || x.section === "capability" ? "project" : "terms");
  const next = async () => {
    if (step === "details") { setBusy("next"); try { await post(`${base}/confirm`, who); setConfirmed(true); setWhoBad({}); } catch (e) { setBusy(""); setWhoBad(Object.fromEntries(e instanceof ApiError ? e.fields.map((f) => [f.path, f.message]) : [])); return toast({ tone: "bad", text: errorText(e) }); } setBusy(""); }
    if (["prices", "project", "terms"].includes(step) && problems.some((p) => of(p) === step)) { setShown(true); return toast({ tone: "bad", text: "Please check the marked fields" }); } setShown(false); go(steps[at + 1]);
  };
  const send = async () => {
    if (problems.length) { setShown(true); go(of(problems[0])); return toast({ tone: "bad", text: "Please check the marked fields" }); } if (!confirmed) return go("details"); setBusy("send"); key.current ||= newKey();
    try { await queue.current; const r = await post<{ code: string; version: number; at: string }>(`${base}/submit`, { answer: a, key: key.current }); setDirty(false); onSent(r); }
    catch (e) { const f = e instanceof ApiError ? e.fields : []; if (f.length) { setServer(Object.fromEntries(f.map((x) => [x.path, x.message]))); const p = problems.find((x) => x.path === f[0].path); const s = QUOTE_FIELDS.find((x) => `fields.${x.key}` === f[0].path)?.section; go(of(p ?? { path: f[0].path, section: s ?? "documents" })); } toast({ tone: "bad", text: errorText(e) }); } setBusy("");
  };
  const upload = async (l: File[]) => { const wrong = l.find((f) => !QUOTE_FILES.types.test(f.name)); if (wrong) return toast({ tone: "bad", text: `${wrong.name} cannot be sent. Use PDF, Word, Excel, PowerPoint, CSV, text or pictures.` }); if (a.files.length + l.length > QUOTE_FILES.count) return toast({ tone: "bad", text: `You can add up to ${QUOTE_FILES.count} documents` }); setBusy("file"); try { const n = await uploadFiles(l, "vendor", `${base}/files`); setFiles((x) => [...x, ...n]); setA((x) => ({ ...x, files: [...x.files, ...n.map((f) => ({ id: f.id, kind: "PROPOSAL" as DocumentKind }))] })); setDirty(true); key.current = ""; } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(""); };
  const questions = (s: QuoteSection, title?: boolean) => { const l = asked(s); return l.length ? <section key={s}>{title && <h3 className="mb-3 text-base font-extrabold">{QUOTE_SECTIONS[s]}</h3>}<div className="grid gap-4 sm:grid-cols-2">{l.map((f) => <Question key={f.key} f={f} a={a} set={field} required={form.fields[f.key] === "required"} error={bad(`fields.${f.key}`)} />)}</div></section> : null; }; const total = answerTotals(a, needs, form).total;
  return (
    <div ref={top} className="scroll-mt-4 space-y-5">
      <nav aria-label="Steps" className="vq-panel p-4 shadow-(--shadow) sm:p-5"><div className="vq-steps">{steps.map((s, i) => { const state = i < at ? "done" : i === at ? "now" : "next"; return <button key={s} type="button" disabled={i > at} aria-current={i === at ? "step" : undefined} data-state={state} className="vq-step" onClick={() => go(s)}><span className="hidden items-center gap-1 lg:flex">{state === "done" && <Check className="size-3.5 shrink-0 text-(--ok)" />}<span className="min-w-0">{STEP_NAME[s]}</span></span><span className="sr-only lg:hidden">{STEP_NAME[s]}</span></button>; })}</div><p className="mt-3 text-sm font-extrabold lg:hidden"><span className="text-(--accent)">Step {at + 1} of {steps.length}</span> <span>{STEP_NAME[step]}</span></p></nav>
      {d.revision && <Notice tone="info">The buyer asks you for a revised quotation{d.revision.until ? ` until ${fmtDateTime(d.revision.until)}` : ""}. Your last version is filled in. It stays on record.</Notice>}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="vq-panel min-w-0 p-5 sm:p-7">
          <AnimatePresence mode="wait" initial={false}><motion.div key={step} initial={{ opacity: 0, x: 22 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -14 }} transition={{ duration: 0.22 }}>
            <h2 className="mb-5 text-2xl font-extrabold">{STEP_NAME[step]}</h2>
            {step === "request" && <RequestFacts d={d} base={base} />}
            {step === "details" && <Details d={d} value={who} set={(p) => { setWho({ ...who, ...p }); setWhoBad({}); }} bad={whoBad} />}
            {step === "prices" && <div className="space-y-7"><Prices a={a} change={change} needs={needs} ways={form.ways} bad={bad} />{questions("commercial", true)}<div className="grid items-end gap-4 sm:grid-cols-2"><ToggleRow label="My prices already include tax" checked={a.taxIncluded} onChange={(v) => change({ taxIncluded: v })} /><Field label="Your own reference" optional><Input maxLength={120} value={a.reference} onChange={(e) => change({ reference: e.target.value })} /></Field></div></div>}
            {step === "project" && <div className="space-y-7">{questions("timeline", true)}{questions("capability", true)}</div>}
            {step === "terms" && <div className="space-y-7">{questions("terms")}{form.documents !== "off" && <section><h3 className="mb-3 text-base font-extrabold">Documents {form.documents === "required" && <span className="fld-must">*</span>}</h3>{bad("files") && <div className="mb-3"><Notice>{bad("files")}</Notice></div>}<DropZone small multiple busy={busy === "file"} icon={CloudUpload} accept={QUOTE_FILES.accept} label="Documents" title="Drop your documents here, or click to choose" text="PDF, Word, Excel, PowerPoint, CSV, text or pictures, up to 8 MB each" onFiles={upload} /><ul className="mt-3 space-y-2">{a.files.map((f) => <li key={f.id} className="flex flex-wrap items-center gap-2 rounded-2xl border p-2.5 text-sm"><FileText className="size-4 shrink-0 text-(--accent)" /><span className="min-w-0 flex-1 basis-40 truncate font-semibold" data-no-translate>{files.find((x) => x.id === f.id)?.name ?? "Document"}</span><Select aria-label="Kind of document" className="!w-52" value={f.kind} onChange={(e) => change({ files: a.files.map((x) => (x.id === f.id ? { ...x, kind: e.target.value as DocumentKind } : x)) })}>{Object.entries(DOCUMENT_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select><Button size="sm" variant="ghost" aria-label="Remove document" title="Remove" icon={<Trash2 className="size-4 text-(--bad)" />} onClick={() => change({ files: a.files.filter((x) => x.id !== f.id) })} /></li>)}</ul></section>}</div>}
            {step === "review" && <div className="space-y-6"><section className="rounded-2xl border bg-(--surface-2) p-4"><div className="mb-3 flex items-center justify-between gap-3"><h3 className="text-sm font-extrabold">Your details</h3><button type="button" className="text-sm font-bold text-(--accent)" onClick={() => go("details")}>Change</button></div><Facts rows={[["Company", who.company], ["Contact person", who.contact], ["E-mail", who.email], ["Phone", who.phone]]} /></section><AnswerSheet a={a} needs={needs} form={form} files={files} />{problems.length > 0 && <Notice>{problems.length === 1 ? "One answer is missing or needs a correction." : `${problems.length} answers are missing or need a correction.`} <button type="button" className="font-bold underline" onClick={() => { setShown(true); go(of(problems[0])); }}>Show me</button></Notice>}<label className="flex cursor-pointer items-start gap-3 rounded-2xl border p-4 text-sm"><input type="checkbox" className="mt-0.5 size-4 accent-(--accent)" checked={sure} onChange={(e) => setSure(e.target.checked)} /><span>I checked the prices and the details. After sending, the quotation is locked, and the buyer can open it again for changes.</span></label></div>}
          </motion.div></AnimatePresence>
        </div>
        <aside className="space-y-4 lg:sticky lg:top-4">
          {at >= steps.indexOf("prices") && <div className="vq-panel hidden p-5 lg:block"><h2 className="mb-3 font-extrabold">Your quotation</h2><Totals a={a} needs={needs} form={form} /></div>}{aside}
        </aside>
      </div>
      <ActionBar>
        {at > 0 && <Button variant="ghost" icon={<ArrowLeft className="size-4 rtl:rotate-180" />} onClick={() => go(steps[at - 1])}>Back</Button>}
        {at >= steps.indexOf("prices") && <div className="flex items-center gap-3 max-sm:order-first max-sm:w-full max-sm:justify-between"><span className="text-sm lg:hidden"><span className="muted">Total</span> <b data-no-translate>{fmtMoney(total, a.currency)}</b></span><Button variant="ghost" icon={<Save className="size-4" />} onClick={() => void save()}>Save draft</Button><span role="status" className="hidden text-xs muted md:inline">{failed ? "Not saved yet. Check your connection." : dirty ? "Saving…" : saved ? `Saved ${fmtDateTime(saved)}` : ""}</span></div>}
        <span className="flex-1" />
        {step === "review" ? <Button size="lg" loading={busy === "send"} disabled={!sure || !!busy} icon={<Send className="size-4" />} onClick={send}>Submit quotation</Button> : <Button size="lg" loading={busy === "next"} onClick={next} icon={step === "details" ? <CheckCircle2 className="size-4" /> : null}>{step === "request" ? "Start your quotation" : step === "details" ? "Confirm details" : "Continue"}<ArrowRight className="size-4 rtl:rotate-180" /></Button>}
      </ActionBar>
    </div>
  );
}
