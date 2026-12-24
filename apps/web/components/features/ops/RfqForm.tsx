"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { AlertTriangle, ArrowLeft, ClipboardPaste, MailOpen, Save, Upload } from "lucide-react";
import { Badge, Button, Field, Input, Modal, PageHeader, Select, Textarea, errorText, useToast } from "@/components/ui";
import { useMe } from "@/lib/hooks";
import { post } from "@/lib/api";
import { COUNTRY_OPTIONS, FileList, FileMeta, One, Picker, PRIORITY_OPTIONS, UploadButton, fromLocal, opts, toLocal, useLookups } from "./bits";

export interface RfqForm {
  title: string; clientId: string; clientCompany: string; contactName: string; contactEmail: string; contactPhone: string; countries: string[]; industry: string; projectCategory: string; priority: string; receivedAt: string; dueAt: string; projectStartAt: string; projectDuration: string; description: string; budget: string; currency: string;
  sampleSize: string; audience: string; methodology: string; ir: string; loi: string; targetCompletes: string; languages: string; timeline: string; notes: string;
}
export const EMPTY_RFQ: RfqForm = { title: "", clientId: "", clientCompany: "", contactName: "", contactEmail: "", contactPhone: "", countries: [], industry: "", projectCategory: "", priority: "NORMAL", receivedAt: "", dueAt: "", projectStartAt: "", projectDuration: "", description: "", budget: "", currency: "USD", sampleSize: "", audience: "", methodology: "", ir: "", loi: "", targetCompletes: "", languages: "", timeline: "", notes: "" };
type Rec = Record<string, unknown> & { spec?: Record<string, unknown> };
export function rfqToForm(r: Rec): RfqForm {
  const s = (v: unknown) => (v === null || v === undefined ? "" : String(v)); const spec = r.spec ?? {};
  return { title: s(r.title), clientId: s(r.clientId), clientCompany: s(r.clientCompany), contactName: s(r.contactName), contactEmail: s(r.contactEmail), contactPhone: s(r.contactPhone), countries: (r.countries as string[]) ?? [], industry: s(r.industry), projectCategory: s(r.projectCategory), priority: s(r.priority) || "NORMAL", receivedAt: toLocal(r.receivedAt as string), dueAt: toLocal(r.dueAt as string), projectStartAt: s(r.projectStartAt).slice(0, 10), projectDuration: s(r.projectDuration), description: s(r.description), budget: s(r.budget), currency: s(r.currency) || "USD", sampleSize: s(spec.sampleSize), audience: s(spec.audience), methodology: s(spec.methodology), ir: s(spec.ir), loi: s(spec.loi), targetCompletes: s(spec.targetCompletes), languages: s(spec.languages), timeline: s(spec.timeline), notes: s(spec.notes) };
}
const num = (v: string) => (v.trim() === "" ? null : Number(v.replace(/[, ]/g, "")));
export function formToRfq(f: RfqForm) {
  const { sampleSize, audience, methodology, ir, loi, targetCompletes, languages, timeline, notes, ...r } = f;
  return { ...r, clientId: r.clientId || null, budget: r.budget.replace(/[, ]/g, "") || null, currency: r.currency || null, receivedAt: fromLocal(r.receivedAt) ?? undefined, dueAt: fromLocal(r.dueAt), projectStartAt: r.projectStartAt || null, spec: { sampleSize: num(sampleSize), ir: num(ir), loi: num(loi), audience, methodology, targetCompletes, languages, timeline, notes } };
}

export function RfqFields({ f, setF, disabled, priority = true }: { f: RfqForm; setF: (f: RfqForm) => void; disabled?: boolean; priority?: boolean }) {
  const { data: l } = useLookups();
  const s = (k: keyof RfqForm) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const inp = (k: keyof RfqForm, label: string, p: React.InputHTMLAttributes<HTMLInputElement> = {}, cls?: string) => <Field label={label} className={cls}><Input value={f[k] as string} onChange={s(k)} disabled={disabled} {...p} /></Field>;
  const box = (title: string, body: React.ReactNode, open = true) => <details open={open} className="rounded-2xl border p-4"><summary className="cursor-pointer select-none font-bold">{title}</summary><div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{body}</div></details>;
  return (
    <div className="space-y-4">
      {box("Request", <>
        {inp("title", "RFQ title", { placeholder: "Snack usage study, US and Germany" }, "sm:col-span-2 lg:col-span-3")}
        <Field label="Project category"><One label="Project category" disabled={disabled} options={opts(l?.projectCategories ?? [])} value={f.projectCategory} onChange={(v) => setF({ ...f, projectCategory: v })} /></Field>
        {inp("industry", "Industry", { placeholder: "FMCG, healthcare…", list: "rfq-industries" })}
        <Field label="Countries"><Picker multiple label="Countries" disabled={disabled} options={COUNTRY_OPTIONS} value={f.countries} onChange={(v) => setF({ ...f, countries: v })} /></Field>
        <datalist id="rfq-industries">{l?.industries.map((i) => <option key={i} value={i} />)}</datalist>
        {inp("receivedAt", "Received", { type: "datetime-local" })}{inp("dueAt", "Submission deadline", { type: "datetime-local" })}
        <Field label="Priority" hint={priority ? undefined : "Set by a Bid Manager"}><Select value={f.priority} disabled={disabled || !priority} onChange={s("priority")}>{PRIORITY_OPTIONS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</Select></Field>
        <Field label="Project description" className="sm:col-span-2 lg:col-span-3"><Textarea value={f.description} disabled={disabled} onChange={s("description")} /></Field>
      </>)}
      {box("Client", <>
        {l && l.clients.length > 0 && <Field label="Client in your directory"><One label="Client" disabled={disabled} options={l.clients.map((c) => ({ value: c.id, label: c.name }))} value={f.clientId} onChange={(v) => setF({ ...f, clientId: v, clientCompany: v ? l.clients.find((c) => c.id === v)?.name ?? f.clientCompany : f.clientCompany })} placeholder="Not in the directory yet" /></Field>}
        {inp("clientCompany", "Client company")}{inp("contactName", "Client name")}{inp("contactEmail", "Client e-mail", { type: "email" })}{inp("contactPhone", "Contact number", { type: "tel" })}
      </>)}
      {box("Project and budget", <>{inp("projectStartAt", "Project start", { type: "date" })}{inp("projectDuration", "Project duration", { placeholder: "4 weeks" })}{inp("timeline", "Timeline", { placeholder: "Fieldwork 10 days, data 3 days" })}{inp("budget", "Estimated budget", { inputMode: "decimal" })}{inp("currency", "Currency", { maxLength: 3, placeholder: "USD" })}</>)}
      {box("Research specification", <>
        {inp("sampleSize", "Sample size", { inputMode: "numeric" })}{inp("ir", "Incidence rate (%)", { inputMode: "decimal" })}{inp("loi", "Length of interview (minutes)", { inputMode: "numeric" })}{inp("methodology", "Methodology", { placeholder: "Online survey, IDI, CATI…" })}{inp("languages", "Languages")}{inp("targetCompletes", "Target completes per group")}
        <Field label="Target audience" className="sm:col-span-2 lg:col-span-3"><Textarea className="min-h-16" value={f.audience} disabled={disabled} onChange={s("audience")} /></Field><Field label="Other requirements" className="sm:col-span-2 lg:col-span-3"><Textarea className="min-h-16" value={f.notes} disabled={disabled} onChange={s("notes")} /></Field>
      </>)}
    </div>
  );
}

type Parsed = { subject?: string; senderName?: string; senderEmail?: string; receivedAt?: string; body: string; attachments: FileMeta[]; skipped: string[]; client: { id: string; name: string } | null; contactPhone: string | null; countries: string[]; sampleSize: number | null; loi: number | null; ir: number | null; audience: string | null };
export type Dup = { id: string | null; ref: string; title: string | null; score: number; reasons: string[]; owner: string | null; stage: string };
export function DupList({ dups, base }: { dups: Dup[]; base: string }) {
  return <ul className="space-y-2 text-sm">{dups.map((d) => <li key={d.ref} className="rounded-xl border p-3"><div className="flex flex-wrap items-center gap-2"><b className="font-mono">{d.id ? <Link href={`${base}/rfqs/${d.id}`} target="_blank" className="text-(--accent)">{d.ref}</Link> : d.ref}</b>{d.title && <span data-no-translate>{d.title}</span>}<Badge tone={d.score >= 80 ? "bad" : "warn"}>{d.score}% match</Badge></div><div className="mt-1 text-xs muted">{d.reasons.join(", ")}. {d.owner ? `Handled by ${d.owner}.` : "Not assigned yet."}</div></li>)}</ul>;
}

/** New RFQ: typed in, or taken over from a pasted e-mail or a saved .eml file by fixed rules. */
export function RfqCreate({ base }: { base: string }) {
  const { data: me } = useMe(); const router = useRouter(); const toast = useToast(); const eml = useRef<HTMLInputElement>(null);
  const [f, setF] = useState<RfqForm>({ ...EMPTY_RFQ, receivedAt: toLocal(new Date().toISOString()) }); const [text, setText] = useState(""); const [head, setHead] = useState<Partial<Parsed>>({}); const [files, setFiles] = useState<FileMeta[]>([]); const [busy, setBusy] = useState(""); const [dups, setDups] = useState<Dup[]>([]); const [ask, setAsk] = useState(false);
  const take = (p: Parsed) => {
    setHead(p); setText((t) => t || p.body); setFiles((x) => [...x, ...p.attachments]);
    const s = (v: unknown, old: string) => (v === null || v === undefined || v === "" ? old : String(v));
    setF((o) => ({ ...o, title: o.title || (p.subject ?? "").replace(/^((re|fw|fwd)\s*:\s*)+/i, "").slice(0, 200), clientId: p.client?.id ?? o.clientId, clientCompany: p.client?.name ?? o.clientCompany, contactName: s(p.senderName, o.contactName), contactEmail: s(p.senderEmail, o.contactEmail), contactPhone: s(p.contactPhone, o.contactPhone), receivedAt: p.receivedAt ? toLocal(p.receivedAt) : o.receivedAt, countries: p.countries.length ? p.countries : o.countries, sampleSize: s(p.sampleSize, o.sampleSize), loi: s(p.loi, o.loi), ir: s(p.ir, o.ir), audience: s(p.audience, o.audience), description: o.description || p.body }));
    toast({ tone: p.skipped.length ? "info" : "ok", text: p.skipped.length ? `Read, but not every attachment could be stored: ${p.skipped.join("; ")}` : "E-mail read. Check every field before you save." });
  };
  const parse = async (body: object) => { setBusy("read"); try { take(await post<Parsed>("/ops/rfqs/parse-email", body)); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(""); };
  const payload = () => ({ ...formToRfq(f), source: text ? "PASTE" : "MANUAL", sourceText: text || null, emailSubject: head.subject ?? null, senderName: head.senderName ?? null, senderEmail: head.senderEmail ?? null, attachmentIds: files.map((x) => x.id) });
  const check = async () => { if (f.title.trim().length < 3) return; try { const { source: _s, ...b } = payload(); setDups((await post<{ duplicates: Dup[] }>("/ops/rfqs/check-duplicates", b)).duplicates); } catch { /* checked again on save */ } };
  const save = async (confirmDuplicate = false) => { setBusy("save"); try { const r = await post<{ id: string; ref: string }>("/rfqs", { ...payload(), confirmDuplicate }); toast({ tone: "ok", text: `${r.ref} registered` }); router.push(`${base}/rfqs/${r.id}`); } catch (e) { const d = (e as { body?: { duplicates?: Dup[] } }).body?.duplicates; if (d) { setDups(d); setAsk(true); } else toast({ tone: "bad", text: errorText(e) }); setBusy(""); } };
  return (
    <div>
      <Link href={`${base}/rfqs`} className="mb-4 inline-flex items-center gap-1.5 text-sm muted hover:text-(--text)"><ArrowLeft className="size-4" />RFQs</Link>
      <PageHeader title="New RFQ" subtitle="Paste the client's e-mail and transfer it in one click, or fill in the form yourself." actions={<Button icon={<Save className="size-4" />} disabled={f.title.trim().length < 3} loading={busy === "save"} onClick={() => save()}>Save RFQ</Button>} />
      <div className="grid gap-5 xl:grid-cols-[minmax(320px,2fr)_3fr]">
        <div className="space-y-4">
          <div className="card space-y-3 p-5"><h2 className="flex items-center gap-2 font-bold"><ClipboardPaste className="size-4 text-(--accent)" />Transfer from an e-mail</h2>
            <p className="text-xs muted">Paste the full e-mail with its From, Sent and Subject lines. The original text is kept with the RFQ. Values are read by fixed rules inside SampBidX; anything not found stays empty.</p>
            <Textarea aria-label="Full e-mail" className="min-h-72 font-mono text-[0.8rem]" value={text} onChange={(e) => setText(e.target.value)} placeholder={"From: Dana Cole <dana@client.com>\nSent: Monday, 4 January 2027 10:12\nSubject: RFQ snack study\n\nHi team, please quote n=1000 in the US and Germany…"} />
            <div className="flex flex-wrap gap-2"><Button icon={<MailOpen className="size-4" />} disabled={text.trim().length < 5} loading={busy === "read"} onClick={() => parse({ text })}>Transfer to the form</Button>
              <input ref={eml} hidden type="file" accept=".eml,message/rfc822" onChange={async (e) => { const x = e.target.files?.[0]; e.target.value = ""; if (!x) return; const b = await new Promise<string>((r) => { const rd = new FileReader(); rd.onload = () => r(String(rd.result).split(",")[1] ?? ""); rd.readAsDataURL(x); }); setText(""); await parse({ emlBase64: b }); }} /><Button variant="soft" icon={<Upload className="size-4" />} onClick={() => eml.current?.click()}>Open an .eml file</Button></div>
            {head.senderEmail && <p className="text-xs"><span className="muted">Read from </span><b data-no-translate>{head.senderName} {head.senderEmail}</b>{head.client ? <Badge tone="ok" className="ms-2">Known client</Badge> : <Badge tone="warn" className="ms-2">New sender</Badge>}</p>}
          </div>
          <div className="card space-y-3 p-5"><div className="flex items-center justify-between"><h2 className="font-bold">Attachments</h2><UploadButton scope="rfq" onDone={(x) => setFiles((o) => [...o, ...x])} /></div>{files.length ? <FileList files={files} onRemove={(id) => setFiles(files.filter((x) => x.id !== id))} /> : <p className="text-xs muted">PDF, Word, Excel, PowerPoint, images and more, up to 8 MB each.</p>}</div>
        </div>
        <div className="space-y-4" onBlur={check}>
          {dups.length > 0 && !ask && <div role="alert" className="card border-(--warn) p-4"><div className="mb-2 flex items-center gap-2 font-bold"><AlertTriangle className="size-4 text-(--warn)" />This request may already exist</div><DupList dups={dups} base={base} /></div>}
          <RfqFields f={f} setF={setF} priority />
          <div className="flex justify-end"><Button icon={<Save className="size-4" />} disabled={f.title.trim().length < 3} loading={busy === "save"} onClick={() => save()}>Save RFQ</Button></div>
          {me && <p className="text-end text-xs muted">Recorded as submitted by <span data-no-translate>{me.name}</span>.</p>}
        </div>
      </div>
      <Modal open={ask} onClose={() => setAsk(false)} title="This may be a duplicate" footer={<><Button variant="ghost" onClick={() => setAsk(false)}>Go back</Button><Button onClick={() => { setAsk(false); void save(true); }}>Save as a separate RFQ</Button></>}><div className="space-y-3"><p className="text-sm">Save it only if it is a different request. It will be marked as a possible duplicate.</p><DupList dups={dups} base={base} /></div></Modal>
    </div>
  );
}
