"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ReactNode, useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowLeft, CheckCircle2, ClipboardPaste, Plus, Upload } from "lucide-react";
import { BID_CATEGORIES, isPassed } from "@sampbidx/core";
import { Badge, Button, Field, Input, Modal, PageHeader, Select, Skeleton, Textarea, errorText, useToast } from "@/components/ui";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { api, post } from "@/lib/api";
import { fmtMoney } from "@/lib/format";
import { FileList, FileMeta, One, PRIORITY_OPTIONS, UploadButton, fromLocal, opts, toLocal } from "../ops/bits";
import { DupList, type Dup } from "../ops/RfqForm";
import { MasterOne } from "../MasterPick";
import { CURRENCIES, ClientPick, fromContact, type Client, type ClientValue, type NewClientStart } from "./ClientPick";
import { SpecTable, quotedSample, specNumber, totalAt, useCardPrices, type OwnPrices, type Spec } from "./SpecTable";

type Read = {
  subject?: string; senderName?: string; senderEmail?: string; receivedAt?: string; body: string; attachments: FileMeta[]; skipped: string[]; client: { id: string; name: string } | null; contactId: string | null; contactPhone: string | null; countries: string[]; sampleSize: number | null; loi: number | null; ir: number | null; audience: string | null; age: string | null;
  category: string | null; industry: string | null; languages: string[]; methodology: string | null; gender: string | null; segment: string | null; countrySamples: Record<string, number>; dueDate: string | null; budget: string | null; currency: string | null; duration: string | null; conflicts: string[]; missing: string[];
};
const EMPTY = { title: "", category: "quantitative", projectCategory: "", industry: "", currency: "USD", dueAt: "", priority: "NORMAL", receivedAt: "", projectStartAt: "", projectDuration: "", timeline: "", budget: "", targetCompletes: "", description: "", notes: "" };
type Form = typeof EMPTY;
const FREE_MAIL = /^(gmail|outlook|hotmail|yahoo|icloud|live|proton|protonmail|aol|gmx|web|rediffmail)\./i;
/** "dana@orbit-foods.com" suggests "Orbit Foods"; the person can change it before saving. */
const companyFrom = (mail?: string | null) => { const d = mail?.split("@")[1]; return !d || FREE_MAIL.test(d) ? "" : d.split(".")[0].replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()); };
const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));

function Step({ n, title, hint, children, done }: { n: number; title: string; hint?: string; children: ReactNode; done?: boolean }) {
  return <section className="card p-5"><div className="mb-4 flex items-start gap-3"><span className="grid size-8 shrink-0 place-items-center rounded-full bg-[linear-gradient(135deg,var(--accent),var(--accent-2))] text-sm font-extrabold text-(--accent-ink)">{done ? <CheckCircle2 className="size-4" /> : n}</span><div><h2 className="font-bold leading-8">{title}</h2>{hint && <p className="text-xs muted">{hint}</p>}</div></div>{children}</section>;
}

/** The one form for a new bid: number, client, project, countries with live card prices. A request that came in from outside opens here filled in (?from=). */
export function NewBid({ base }: { base: string }) {
  const from = useSearchParams().get("from"); const router = useRouter(); const toast = useToast(); const { data: me } = useMe();
  const { data: next } = useApi<{ ref: string }>(from ? null : "/bid-form/next", { refreshInterval: 60_000 });
  const { data: rq, error } = useApi<Record<string, unknown> & { id: string; ref: string; bids: { id: string; ref: string }[] }>(from ? `/rfqs/${from}` : null);
  const [f, setF] = useState<Form>(EMPTY); const [client, setClient] = useState<ClientValue>({ clientId: "", ...fromContact() }); const [rows, setRows] = useState<Spec[]>([]); const [files, setFiles] = useState<FileMeta[]>([]);
  const [paste, setPaste] = useState(""); const [read, setRead] = useState<Read | null>(null); const [open, setOpen] = useState(!from); const [busy, setBusy] = useState(""); const [dups, setDups] = useState<Dup[] | null>(null); const [second, setSecond] = useState<{ id: string; ref: string } | null>(null);
  const eml = useRef<HTMLInputElement>(null); const loaded = useRef(false);
  const [own, setOwn] = useState<OwnPrices>({});
  const prices = useCardPrices(rows, { clientId: client.clientId || null, currency: f.currency, category: f.category });
  const set = (k: keyof Form) => (e: { target: { value: string } }) => setF((o) => ({ ...o, [k]: e.target.value })); const put = (k: keyof Form) => (v: string) => setF((o) => ({ ...o, [k]: v }));

  useEffect(() => {
    if (!rq || loaded.current) return; loaded.current = true;
    const sp = (rq.spec ?? {}) as Record<string, unknown>; const ex = (rq.extracted ?? {}) as { category?: { value: string } };
    /* eslint-disable react-hooks/set-state-in-effect */
    setF({ title: s(rq.title), category: ex.category?.value ?? "quantitative", projectCategory: s(rq.projectCategory), industry: s(rq.industry), currency: s(rq.currency) || s((rq.client as { currency?: string } | null)?.currency) || "USD", dueAt: toLocal(rq.dueAt as string), priority: s(rq.priority) || "NORMAL", receivedAt: toLocal(rq.receivedAt as string), projectStartAt: s(rq.projectStartAt).slice(0, 10), projectDuration: s(rq.projectDuration), timeline: s(sp.timeline), budget: s(rq.budget), targetCompletes: s(sp.targetCompletes), description: s(rq.description), notes: s(sp.notes) });
    setClient({ clientId: s(rq.clientId), contactId: "", contactName: s(rq.contactName), contactEmail: s(rq.contactEmail), contactPhone: s(rq.contactPhone) });
    const v = Object.fromEntries(["loi", "ir", "audience", "methodology", "languages"].filter((k) => s(sp[k]) !== "").map((k) => [k, sp[k]])); const codes = (rq.countries as string[]) ?? [];
    setRows(codes.map((c) => ({ country: c, values: { ...v, ...(codes.length === 1 && sp.sampleSize ? { sampleSize: sp.sampleSize } : {}) }, overridden: [], locked: false })));
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [rq]);

  const take = async (body: object, text: string) => {
    setBusy("read");
    try {
      const r = await post<Read>("/bid-form/read", body); setRead(r); if (text) setPaste(text); else setPaste(r.body); setFiles((x) => [...x, ...r.attachments]);
      const or = (v: unknown, old: string) => s(v) || old;
      setF((o) => ({ ...o, title: o.title || (r.subject ?? "").replace(/^((re|fw|fwd)\s*:\s*)+/i, "").slice(0, 200), category: or(r.category, o.category), industry: or(r.industry, o.industry), currency: or(r.currency, o.currency), dueAt: r.dueDate ? `${r.dueDate}T18:00` : o.dueAt, budget: or(r.budget, o.budget), projectDuration: or(r.duration, o.projectDuration), receivedAt: r.receivedAt ? toLocal(r.receivedAt) : o.receivedAt, description: o.description || r.body }));
      const common = Object.fromEntries(Object.entries({ segment: r.segment, loi: r.loi, ir: r.ir, audience: r.audience, age: r.age, gender: r.gender, methodology: r.methodology, languages: r.languages.length === 1 ? r.languages[0] : null }).filter(([, v]) => s(v) !== ""));
      setRows((o) => [...new Set([...o.map((x) => x.country), ...r.countries])].map((c) => { const old = o.find((x) => x.country === c); const n = r.countrySamples[c] ?? (r.countries.length === 1 ? r.sampleSize : null); return { country: c, values: { ...(old?.values ?? {}), ...common, ...(n ? { sampleSize: n } : {}) }, overridden: old?.overridden ?? [], locked: old?.locked ?? false }; }));
      if (r.client) { const c = await api<Client>(`/bid-form/clients/${r.client.id}`); setClient({ clientId: c.id, ...fromContact(c.contacts.find((x) => x.id === r.contactId) ?? c.contacts[0]) }); }
      toast({ tone: r.skipped.length ? "info" : "ok", text: r.skipped.length ? `Read, but not every attachment could be stored: ${r.skipped.join("; ")}` : "Specifications filled in. Check them before you save." });
    } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
    setBusy("");
  };
  const same = (k: string) => { const v = [...new Set(rows.map((r) => s(r.values[k])))]; return v.length === 1 && v[0] ? v[0] : ""; };
  const list = (k: string) => [...new Set(rows.flatMap((r) => s(r.values[k]).split(/\s*,\s*/)).filter(Boolean))].join(", ");
  const save = async (o: { confirmDuplicate?: boolean; confirmSecondBid?: boolean } = {}) => {
    setBusy("save"); setDups(null); setSecond(null);
    const typed = Object.entries(own).filter(([c, v]) => Number(v) > 0 && rows.some((r) => r.country === c));
    try {
      const b = await post<{ id: string; ref: string }>("/bids", {
        title: f.title, clientId: client.clientId, category: f.category, industry: f.industry || undefined, currency: f.currency, dueAt: fromLocal(f.dueAt) ?? undefined, rfqId: from ?? undefined,
        specs: rows.map(({ country, values, overridden, locked }) => ({ country, overridden, locked, values: Object.fromEntries(Object.entries(values).filter(([, v]) => v !== "" && v !== null)) })),
        ...(typed.length ? { prices: Object.fromEntries(typed) } : {}),
        request: {
          ...(from ? {} : { source: read ? "PASTE" : "MANUAL", sourceText: paste || null, emailSubject: read?.subject ?? null, senderName: read?.senderName ?? null, senderEmail: read?.senderEmail ?? null }),
          contactName: client.contactName || null, contactEmail: client.contactEmail || null, contactPhone: client.contactPhone || null, projectCategory: f.projectCategory || null, priority: f.priority, receivedAt: fromLocal(f.receivedAt) ?? undefined, projectStartAt: f.projectStartAt || null, projectDuration: f.projectDuration || null, budget: f.budget || null, description: f.description || null, attachmentIds: files.map((x) => x.id),
          spec: { sampleSize: rows.reduce((a, r) => a + quotedSample(r), 0) || null, loi: specNumber(same("loi")), ir: specNumber(same("ir")), audience: list("audience").slice(0, 2000), methodology: list("methodology").slice(0, 500), languages: list("languages").slice(0, 300), timeline: f.timeline, targetCompletes: f.targetCompletes, notes: f.notes },
        }, ...o,
      });
      toast({ tone: "ok", text: `${b.ref} created` }); router.push(`${base}/bids/${b.id}`);
    } catch (e) { const x = (e as { body?: { duplicates?: Dup[]; existingBid?: { id: string; ref: string } } }).body; if (x?.duplicates) setDups(x.duplicates); else if (x?.existingBid) setSecond(x.existingBid); else toast({ tone: "bad", text: errorText(e) }); setBusy(""); }
  };
  if (from && error) return <div className="card p-6 text-sm">{errorText(error)}</div>;
  if (from && !rq) return <div className="space-y-4"><Skeleton className="h-16" /><Skeleton className="h-96" /></div>;
  const total = totalAt(rows, prices.q, own);
  const missing = [!client.clientId && "Choose the company", f.title.trim().length < 3 && "Enter a title"].filter(Boolean) as string[]; const ready = !missing.length;
  const start: NewClientStart = { name: s(rq?.clientCompany) || companyFrom(read?.senderEmail ?? s(rq?.contactEmail)), person: read?.senderName ?? s(rq?.contactName), email: read?.senderEmail ?? s(rq?.contactEmail), phone: read?.contactPhone ?? s(rq?.contactPhone) };
  const ref = rq?.ref?.startsWith("BID-") || !rq ? rq?.ref ?? next?.ref : null;
  const button = <Button size="lg" icon={<CheckCircle2 className="size-4" />} disabled={!ready} loading={busy === "save"} onClick={() => save()}>Create bid</Button>;
  return (
    <div className="pb-24">
      <Link href={`${base}/bids`} className="mb-4 inline-flex items-center gap-1.5 text-sm muted hover:text-(--text)"><ArrowLeft className="size-4" />Bids</Link>
      <PageHeader title="New bid" subtitle="Choose the client, set the countries, and the prices come from your rate card." actions={<div className="card flex items-center gap-3 px-4 py-2.5"><span className="text-xs muted">Bid ID</span><b className="whitespace-nowrap font-mono text-lg text-(--accent)" data-testid="bid-ref">{ref ?? rq?.ref ?? "…"}</b></div>} />
      <div className="space-y-5">
        <details className="card overflow-hidden" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
          <summary className="flex cursor-pointer select-none items-center gap-3 p-5"><ClipboardPaste className="size-5 text-(--accent)" /><span><b>Paste the client&apos;s e-mail or specifications</b><span className="block text-xs muted">Countries, sample, LOI, IR, audience, language, deadline and more are filled in by themselves.</span></span></summary>
          <div className="grid gap-4 border-t p-5 lg:grid-cols-[minmax(0,1fr)_minmax(260px,360px)]">
            <Textarea aria-label="E-mail or specifications" className="min-h-40 text-sm" value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={"Online survey, US 500 and Germany 300, LOI 15 min, IR 30%, females 25-54, English and German, deadline 15 January…"} />
            <div className="space-y-3"><div className="flex flex-wrap gap-2"><Button disabled={paste.trim().length < 5} loading={busy === "read"} onClick={() => take({ text: paste }, paste)}>Fill the form</Button>
              <input ref={eml} hidden type="file" accept=".eml,message/rfc822" onChange={async (e) => { const x = e.target.files?.[0]; e.target.value = ""; if (!x) return; const b = await new Promise<string>((r) => { const rd = new FileReader(); rd.onload = () => r(String(rd.result).split(",")[1] ?? ""); rd.readAsDataURL(x); }); await take({ emlBase64: b }, ""); }} /><Button variant="soft" icon={<Upload className="size-4" />} onClick={() => eml.current?.click()}>Open an .eml file</Button></div>
              {!read ? <p className="text-xs muted">Values are read by fixed rules inside SampBidX. Anything not in the text stays empty.</p> : <div className="space-y-2 text-xs">
                {read.senderEmail && <p><b data-no-translate>{read.senderName} {read.senderEmail}</b> {read.client ? <Badge tone="ok">Known client</Badge> : <Badge tone="warn">New client: use + below</Badge>}</p>}
                {read.languages.length > 1 && <p><span className="muted">Languages found:</span> <b>{read.languages.join(", ")}</b>. <span>Choose one for each country.</span></p>}
                {read.sampleSize && read.countries.length > 1 && !Object.keys(read.countrySamples).length && <p><span className="muted">Sample found:</span> <b>{read.sampleSize.toLocaleString("en-US")}</b>. <span>Split it across the countries below.</span></p>}
                {read.conflicts.map((c) => <p key={c} className="flex gap-1.5 text-(--warn)"><AlertTriangle className="size-3.5 shrink-0" />{c}</p>)}
                {read.missing.length > 0 && <p className="muted">Not in the text: {read.missing.join(", ")}</p>}</div>}
            </div>
          </div>
        </details>
        <Step n={1} title="Client" done={!!client.clientId} hint="Choose the company and the contact person. E-mail and phone fill in by themselves.">
          <ClientPick value={client} onChange={setClient} start={start} onClient={(c) => setF((o) => ({ ...o, currency: read?.currency || c.currency, industry: o.industry || c.industry || "" }))} />
          {!client.clientId && start.name && <p className="mt-3 text-sm"><span className="muted">Not in your list yet:</span> <b data-no-translate>{start.name}</b>. <span className="muted">Press + to add it with the details found.</span></p>}
        </Step>
        <Step n={2} title="Project" done={f.title.trim().length > 2}>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Field label="Bid title" className="sm:col-span-2"><Input value={f.title} onChange={set("title")} placeholder="Snack usage study, US and Germany" /></Field>
            <Field label="Study type"><Select value={f.category} onChange={set("category")}>{Object.entries(BID_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
            <Field label="Project category"><MasterOne list="projectCategories" label="Project category" value={f.projectCategory} onChange={put("projectCategory")} /></Field>
            <Field label="Industry"><MasterOne list="industries" label="Industry" value={f.industry} onChange={put("industry")} /></Field>
            <Field label="Currency"><One label="Currency" clearable={false} options={opts([...new Set([...CURRENCIES, f.currency])])} value={f.currency} onChange={put("currency")} /></Field>
            <Field label="Submission deadline"><Input type="datetime-local" value={f.dueAt} onChange={set("dueAt")} /></Field>
            <Field label="Priority"><Select value={f.priority} disabled={!!from && me?.level === "member"} onChange={set("priority")}>{PRIORITY_OPTIONS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</Select></Field>
          </div>
          <details className="mt-4 rounded-xl border p-4"><summary className="cursor-pointer select-none text-sm font-semibold">More details (optional)</summary><div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Field label="Received"><Input type="datetime-local" value={f.receivedAt} onChange={set("receivedAt")} /></Field><Field label="Project start"><Input type="date" value={f.projectStartAt} onChange={set("projectStartAt")} /></Field>
            <Field label="Project duration"><MasterOne list="durations" label="Project duration" value={f.projectDuration} onChange={put("projectDuration")} /></Field><Field label="Fieldwork timeline"><MasterOne list="timelines" label="Fieldwork timeline" value={f.timeline} onChange={put("timeline")} /></Field>
            <Field label="Client's budget"><Input inputMode="decimal" value={f.budget} onChange={(e) => put("budget")(e.target.value.replace(/[^\d.]/g, ""))} /></Field><Field label="Target completes per group" className="sm:col-span-2 xl:col-span-3"><Input value={f.targetCompletes} onChange={set("targetCompletes")} /></Field>
            <Field label="Project description" className="sm:col-span-2"><Textarea value={f.description} onChange={set("description")} /></Field><Field label="Other requirements" className="sm:col-span-2"><Textarea value={f.notes} onChange={set("notes")} /></Field></div></details>
        </Step>
        <Step n={3} title="Countries and sample" done={rows.length > 0 && rows.every((r) => specNumber(r.values.sampleSize) || isPassed(r.values.feasibility))} hint="Use “Apply to…” under a column name to set one value for all or for selected countries.">
          <div className="-mx-5 -mb-5 border-t"><SpecTable rows={rows} setRows={setRows} editable clientId={client.clientId || null} currency={f.currency} prices={prices} own={own} setOwn={canUse(me, "view_selling") ? setOwn : undefined} /></div>
        </Step>
        {canUse(me, "rfqs", "edit") && !from && <Step n={4} title="Attachments (optional)"><div className="flex flex-wrap items-center gap-3"><UploadButton scope="rfq" onDone={(x) => setFiles((o) => [...o, ...x])} />{!files.length && <span className="text-xs muted">PDF, Word, Excel, PowerPoint, images and more, up to 8 MB each.</span>}</div>{files.length > 0 && <div className="mt-3"><FileList files={files} onRemove={(id) => setFiles(files.filter((x) => x.id !== id))} /></div>}</Step>}
      </div>
      <div className="card sticky bottom-20 z-20 md:bottom-4 mt-5 flex items-center justify-between gap-3 bg-(--surface-solid)! px-5 py-3 shadow-lg">
        <div className="text-sm">{missing.length > 0 ? <span className="text-(--warn)">{missing.map((m, i) => <span key={m}>{i > 0 && ", "}{m}</span>)}</span> : total > 0 ? <><span className="muted">Total of the countries</span> <b className="text-lg tabular-nums">{fmtMoney(total, f.currency)}</b></> : <span className="muted">Ready to create</span>}</div>{button}
      </div>
      <Modal open={!!dups} onClose={() => setDups(null)} title="This may be a duplicate" footer={<><Button variant="ghost" onClick={() => setDups(null)}>Go back</Button><Button icon={<Plus className="size-4" />} onClick={() => save({ confirmDuplicate: true })}>Create a separate bid</Button></>}><div className="space-y-3"><p className="text-sm">Save it only if it is a different request. It will be marked as a possible duplicate.</p><DupList dups={dups ?? []} base={base} /></div></Modal>
      <Modal open={!!second} onClose={() => setSecond(null)} title="This request already has a bid" footer={<><Button variant="ghost" onClick={() => setSecond(null)}>Go back</Button><Button onClick={() => save({ confirmSecondBid: true, confirmDuplicate: true })}>Create a second bid</Button></>}><p className="text-sm"><span>Open</span> {second && <Link className="font-semibold text-(--accent)" href={`${base}/bids/${second.id}`}>{second.ref}</Link>}<span>, or create a second one for a separate offer.</span></p></Modal>
    </div>
  );
}
