"use client";
import { PhoneInput } from "./PhoneInput";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowLeft, ArrowRight, Check, Copy, Eye, KeyRound, Lock, Paperclip, Pencil, Plus, RotateCcw, Send, Upload, X } from "lucide-react";
import { COUNTRIES, CLIENT_DOCS, CLIENT_FORM, VENDOR_DOCS, VENDOR_FORM, validateOnboarding, type OnboardingField, type OnboardingKind, type OnboardingDocType } from "@sampbidx/core";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Skeleton, Textarea, Toggle, errorText, useToast, CardTitle } from "@/components/ui";
import { post, put } from "@/lib/api";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { uploadFiles, fmtSize, type UploadedFile } from "@/lib/upload";
import { cx } from "@/lib/format";
import { MasterMany, MasterOne, PlaceOne, newCountry, type PlaceFields } from "./MasterPick";
import { COUNTRY_OPTIONS, One, opts } from "./ops/bits";
import { Ring, StepRail, tint, type Step } from "./clients/bits";
import { DOCUMENTS, REVIEW, formSteps, type FormStep } from "./OnboardingLook";

type Docs = Record<string, UploadedFile[]>;
const featureOf = (k: OnboardingKind) => (k === "CLIENT" ? "client_onboarding" : "vendor_onboarding");

// --------------------------------------------------------------- form

const CURRENCY_LIST = [...new Set(["USD", "EUR", "GBP", "INR", "AED", "SGD", "AUD", "CAD", "JPY", ...COUNTRIES.map((c) => c.currency)])];
function FieldInput({ f, value, onChange, invalid, all, onPlace }: { onPlace: (v: PlaceFields) => void; f: OnboardingField; value: string; onChange: (v: string) => void; invalid?: boolean; all: Record<string, string> }) {
  if (f.list === "states" || f.list === "cities") return <PlaceOne list={f.list} label={f.label} country={all.country} state={all.state} value={value} onChange={onPlace} className={cx(invalid && "rounded-(--radius-sm) ring-1 ring-(--bad)")} />;
  if (f.list) { const p = { list: f.list, country: all.country, also: f.also, label: f.label, value, onChange, industry: f.list === "departments" ? all.industry : undefined, department: f.list === "designations" ? all.department ?? "" : undefined, className: cx(invalid && "rounded-(--radius-sm) ring-1 ring-(--bad)") }; return f.many ? <MasterMany {...p} /> : <MasterOne {...p} />; }
  if (f.type === "country") return <One label={f.label} options={COUNTRY_OPTIONS} value={value} onChange={(v) => onPlace(newCountry(v))} />;
  if (f.type === "currency") return <One label={f.label} options={opts(CURRENCY_LIST)} value={value} onChange={onChange} />;
  if (f.type === "select") return <Select value={value} onChange={(e) => onChange(e.target.value)}><option value="">Choose…</option>{f.options?.map((o) => <option key={o}>{o}</option>)}</Select>;
  if (f.type === "textarea") return <Textarea rows={3} value={value} onChange={(e) => onChange(e.target.value)} />;
  if (f.type === "tel") return <PhoneInput invalid={invalid} country={all.country} value={value} onChange={onChange} />;
  const type = f.type === "email" ? "email" : f.type === "url" ? "url" : f.type === "number" || f.type === "year" ? "number" : "text";
  return <Input invalid={invalid} type={type} value={value} maxLength={f.max} placeholder={f.type === "url" ? "example.com" : f.patternHint} autoComplete={f.sensitive ? "off" : undefined}
    onBlur={f.type === "url" ? (e) => { const v = e.target.value.trim(); if (/^[^\s:/]+\.[^\s:/]{2,}(\/\S*)?$/.test(v)) onChange(`https://${v}`); } : undefined} onChange={(e) => onChange(f.key === "gstin" || f.key === "pan" || f.key === "cin" || f.key === "ifsc" ? e.target.value.toUpperCase() : e.target.value)} />;
}

export interface FormProps {
  kind: OnboardingKind; initial?: Record<string, string>; initialDocs?: Docs; submitLabel?: string; allowDraft?: boolean;
  onSave: (payload: { data: Record<string, string>; documents: Record<string, string[]>; submit: boolean }) => Promise<void>;
  uploadEndpoint?: string; sensitiveNote?: string;
  /** Name under which this browser tab keeps what was typed, without the encrypted fields */
  keepAs?: string;
}

/** One renderer for internal, edit and public forms; validation mirrors the server. */
export function OnboardingForm({ kind, initial = {}, initialDocs = {}, submitLabel = "Submit", allowDraft = true, onSave, uploadEndpoint, sensitiveNote, keepAs }: FormProps) {
  const toast = useToast(); const calm = useReducedMotion(); const top = useRef<HTMLDivElement>(null);
  const parts = useMemo(() => formSteps(kind), [kind]);
  const docTypes: OnboardingDocType[] = kind === "CLIENT" ? CLIENT_DOCS : VENDOR_DOCS;
  const [d, setD] = useState<Record<string, string>>(initial);
  const [docs, setDocs] = useState<Docs>(initialDocs);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<"draft" | "submit" | null>(null);
  const [uploading, setUploading] = useState<string | null>(null);
  const [step, setStep] = useState(0); const [dir, setDir] = useState(1);
  const DOCS = parts.length, REV = parts.length + 1, fields = useMemo(() => parts.flatMap((p) => p.fields), [parts]);

  // What was typed survives a reload of this tab. Bank and tax details are never kept in the browser.
  useEffect(() => { if (!keepAs) return; try { const v = JSON.parse(sessionStorage.getItem(keepAs) ?? "null"); if (v && typeof v === "object") setD((x) => ({ ...v, ...x })); } catch { /* private window */ } }, [keepAs]);
  useEffect(() => { if (!keepAs || !Object.keys(d).length) return; const t = setTimeout(() => { try { sessionStorage.setItem(keepAs, JSON.stringify(Object.fromEntries(fields.filter((f) => !f.sensitive && d[f.key]).map((f) => [f.key, d[f.key]])))); } catch { /* private window */ } }, 400); return () => clearTimeout(t); }, [d, fields, keepAs]);

  const change = (v: Record<string, string | undefined>) => { setD({ ...d, ...(v as Record<string, string>) }); if (Object.keys(v).some((k) => errors[k])) setErrors(Object.fromEntries(Object.entries(errors).filter(([k]) => !(k in v)))); };
  const go = (i: number) => { setDir(i > step ? 1 : -1); setStep(i); requestAnimationFrame(() => top.current?.scrollIntoView({ block: "start", behavior: calm ? "auto" : "smooth" })); };
  const stepOf = (errs: Record<string, string>) => { const i = parts.findIndex((p) => p.fields.some((f) => errs[f.key])); return i >= 0 ? i : DOCS; };
  const check = (submit: boolean) => Object.fromEntries([...validateOnboarding(kind, d, submit ? "submit" : "draft").errors, ...(submit ? docTypes.filter((t) => t.required && !docs[t.key]?.length).map((t) => ({ path: `doc:${t.key}`, message: "Required" })) : [])].map((e) => [e.path, e.message]));
  const next = () => {
    // Only this step is checked, so a mistake is shown where it was made.
    const errs = check(true), mine = step < DOCS ? parts[step].fields.map((f) => f.key) : step === DOCS ? docTypes.map((t) => `doc:${t.key}`) : [];
    const here = Object.fromEntries(Object.entries(errs).filter(([k]) => mine.includes(k)));
    setErrors({ ...Object.fromEntries(Object.entries(errors).filter(([k]) => !mine.includes(k))), ...here });
    if (Object.keys(here).length) toast({ tone: "bad", text: "Some fields on this page need a look" }); else go(step + 1);
  };
  const save = async (submit: boolean) => {
    const errs = check(submit); setErrors(errs);
    if (Object.keys(errs).length) { go(stepOf(errs)); toast({ tone: "bad", text: "Some fields on this page need a look" }); return; }
    setBusy(submit ? "submit" : "draft");
    try { await onSave({ data: d, documents: Object.fromEntries(Object.entries(docs).map(([k, v]) => [k, v.map((x) => x.id)])), submit }); if (keepAs && submit) try { sessionStorage.removeItem(keepAs); } catch { /* private window */ } }
    catch (e) {
      const bad = (e as { fields?: { path: string; message: string }[] }).fields ?? [];
      if (bad.length) { const errs = Object.fromEntries(bad.map((x) => [x.path, x.message])); setErrors(errs); if (fields.some((f) => errs[f.key])) go(stepOf(errs)); }
      toast({ tone: "bad", text: errorText(e) });
    } finally { setBusy(null); }
  };
  const upload = async (key: string, files: FileList | null) => {
    if (!files?.length) return;
    setUploading(key);
    try { const up = await uploadFiles(files, "onboarding", uploadEndpoint); setDocs((x) => ({ ...x, [key]: [...(x[key] ?? []), ...up] })); if (errors[`doc:${key}`]) setErrors({ ...errors, [`doc:${key}`]: "" }); }
    catch (e) { toast({ tone: "bad", text: errorText(e) }); } finally { setUploading(null); }
  };

  const has = (f: OnboardingField) => !!d[f.key]?.trim(); const need = fields.filter((f) => f.required), needDocs = docTypes.filter((t) => t.required);
  const ready = Math.round(((need.filter(has).length + needDocs.filter((t) => docs[t.key]?.length).length) / Math.max(1, need.length + needDocs.length)) * 100);
  const nDocs = Object.values(docs).reduce((a, x) => a + x.length, 0);
  // A step is full once everything required in it is there; without required fields, once something is.
  const done = (p: FormStep) => { const r = p.fields.filter((f) => f.required); return r.length ? Math.round((r.filter(has).length / r.length) * 100) : p.fields.some(has) ? 100 : 0; };
  const rail: Step[] = [...parts.map((p) => ({ key: p.key, title: p.title, Icon: p.Icon, tone: p.tone, done: done(p), bad: p.fields.some((f) => errors[f.key]) })),
    { key: "documents", ...DOCUMENTS, done: needDocs.length ? Math.round((needDocs.filter((t) => docs[t.key]?.length).length / needDocs.length) * 100) : nDocs ? 100 : 0, bad: docTypes.some((t) => errors[`doc:${t.key}`]) }, { key: "review", ...REVIEW, done: ready === 100 ? 100 : 0 }];
  const look = step < DOCS ? parts[step] : step === DOCS ? DOCUMENTS : REVIEW;
  const shown = (f: OnboardingField) => (f.type === "country" ? COUNTRIES.find((c) => c.code === d[f.key])?.name ?? d[f.key] : d[f.key]);
  return (
    <div ref={top} className="scroll-mt-20">
      <StepRail steps={rail} at={step} onGo={go} />
      <div className="card mt-3 overflow-hidden">
        <div className="flex items-center gap-4 border-b px-5 py-5 sm:px-8" style={tint(look.tone)}>
          <span key={look.title} className="pick-solid floaty grid size-12 shrink-0 place-items-center rounded-2xl shadow-lg"><look.Icon className="size-6" /></span>
          <div className="min-w-0 flex-1"><h2 className="text-xl font-extrabold tracking-tight sm:text-2xl">{look.head}</h2><p className="text-sm muted">{look.text}</p></div>
          <span className="flex flex-col items-center gap-0.5 max-sm:hidden"><Ring percent={ready} /><span className="text-[0.68rem] font-semibold muted">required fields</span></span>
        </div>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={step} initial={calm ? false : { opacity: 0, x: 28 * dir }} animate={{ opacity: 1, x: 0 }} exit={calm ? undefined : { opacity: 0, x: -28 * dir }} transition={{ duration: 0.18 }} className="px-5 py-6 sm:px-8">
            {step < DOCS && <>
              {parts[step].fields.some((f) => f.sensitive) && <p className="mb-5 flex items-center gap-2.5 rounded-2xl bg-[color-mix(in_oklab,var(--ok)_12%,transparent)] px-4 py-3 text-sm"><Lock className="size-4 shrink-0 text-(--ok)" /><span>{sensitiveNote ?? "Fields marked with a lock are encrypted and shown only to authorised reviewers."}</span></p>}
              <div className="grid gap-x-5 gap-y-5 md:grid-cols-2">
                {parts[step].fields.map((f) => (
                  <Field key={f.key} label={`${f.label}${f.required ? " *" : ""}`} error={errors[f.key] || undefined} className={f.type === "textarea" || f.key === "companyName" || f.many ? "md:col-span-2" : undefined} info={f.sensitive ? <Lock className="size-3.5" /> : undefined}>
                    <FieldInput f={f} all={d} onPlace={(v) => change(v as Record<string, string>)} value={d[f.key] ?? ""} invalid={!!errors[f.key]} onChange={(v) => change({ [f.key]: v, ...(f.list === "departments" && v !== (d[f.key] ?? "") && { designation: "" }) })} />
                  </Field>
                ))}
              </div></>}
            {step === DOCS && <div className="grid gap-3 md:grid-cols-2">{docTypes.map((t) => { const mine = docs[t.key] ?? []; return (
              <div key={t.key} className={cx("rounded-2xl border-2 p-4 transition", errors[`doc:${t.key}`] ? "border-(--bad)!" : mine.length ? "border-(--ok)!" : "border-dashed")} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void upload(t.key, e.dataTransfer.files); }}>
                <div className="flex items-center gap-3"><span className={cx("grid size-9 shrink-0 place-items-center rounded-xl", mine.length ? "bg-(--ok) text-white" : "bg-(--surface-2) muted")}>{mine.length ? <Check className="size-4" /> : <Paperclip className="size-4" />}</span><span className="min-w-0 flex-1 text-sm font-semibold">{t.label}{t.required && " *"}</span>
                  <label className={cx("inline-flex cursor-pointer items-center gap-1.5 rounded-xl border bg-(--surface-solid) px-3 py-2 text-xs font-bold transition focus-within:border-(--accent)! hover:border-(--accent)!", uploading === t.key && "pointer-events-none opacity-60")}><Upload className="size-3.5" /><span>{uploading === t.key ? "Uploading…" : "Upload"}</span><input type="file" multiple aria-label={t.label} className="sr-only" onChange={(e) => { void upload(t.key, e.target.files); e.target.value = ""; }} /></label></div>
                {!!mine.length && <ul className="mt-3 space-y-1.5">{mine.map((f) => <li key={f.id} className="flex items-center gap-2 text-xs"><span className="min-w-0 flex-1 truncate" data-no-translate>{f.name}</span><span className="muted">{fmtSize(f.size)}</span><button type="button" aria-label="Remove" className="muted hover:text-(--bad)" onClick={() => setDocs({ ...docs, [t.key]: mine.filter((x) => x.id !== f.id) })}><X className="size-3.5" /></button></li>)}</ul>}
              </div>); })}</div>}
            {step === REV && <div className="grid gap-4 md:grid-cols-2">{parts.map((p, i) => { const list = p.fields.filter((f) => f.required || has(f)); return (
              <button key={p.key} type="button" onClick={() => go(i)} style={tint(p.tone)} className="group flex flex-col items-stretch rounded-2xl border-2 p-4 text-start transition hover:-translate-y-0.5 hover:border-(--pick)!">
                <span className="mb-3 flex items-center gap-2.5"><span className="pick-tile grid size-8 place-items-center rounded-lg"><p.Icon className="size-4" /></span><b className="flex-1">{p.title}</b><Pencil className="size-4 opacity-0 transition group-hover:opacity-60 group-focus-visible:opacity-60" /></span>
                {list.length ? list.map((f) => <span key={f.key} className="flex gap-3 py-1 text-sm"><span className="w-2/5 shrink-0 muted">{f.label}</span>{has(f) ? <span className="min-w-0 flex-1 break-words font-medium" data-no-translate>{f.sensitive ? "••••••" : shown(f)}</span> : <span className="font-semibold text-(--bad)">Still missing</span>}</span>) : <span className="text-sm muted">Nothing entered</span>}
              </button>); })}
              <button type="button" onClick={() => go(DOCS)} style={tint(DOCUMENTS.tone)} className="flex items-center gap-2.5 rounded-2xl border-2 p-4 text-start transition hover:border-(--pick)!"><span className="pick-tile grid size-8 place-items-center rounded-lg"><DOCUMENTS.Icon className="size-4" /></span><b className="flex-1">Documents</b><span className="text-sm font-semibold tabular-nums">{nDocs}</span></button></div>}
          </motion.div>
        </AnimatePresence>
        <div className="flex flex-wrap items-center gap-2 border-t bg-(--surface-2) px-5 py-4 sm:px-8">
          {step > 0 && <Button type="button" variant="ghost" icon={<ArrowLeft className="size-4 rtl:rotate-180" />} onClick={() => go(step - 1)}>Back</Button>}
          <span className="flex-1" />
          {allowDraft && <Button type="button" variant="soft" loading={busy === "draft"} disabled={!!busy || !!uploading} onClick={() => save(false)}>Save draft</Button>}
          {step < REV ? <Button type="button" size="lg" disabled={!!uploading} onClick={next}>Continue<ArrowRight className="size-4 rtl:rotate-180" /></Button>
            : <Button type="button" size="lg" loading={busy === "submit"} disabled={!!busy || !!uploading} icon={<Send className="size-4" />} onClick={() => save(true)}>{submitLabel}</Button>}
        </div>
      </div>
    </div>
  );
}

export function NewOnboarding({ base, kind }: { base: string; kind: OnboardingKind }) {
  const router = useRouter();
  const toast = useToast();
  const { data: me } = useMe();
  if (me && !canUse(me, featureOf(kind), "edit")) return <Empty icon={<Lock className="size-6" />} title="Not available" text="You cannot create onboarding records." />;
  return (
    <div className="space-y-5">
      <PageHeader title={kind === "CLIENT" ? "New client onboarding" : "New vendor onboarding"} subtitle="Save a draft at any time. Submitting runs validation and duplicate checks, then sends the record for review." info={<Link className="whitespace-nowrap text-sm underline" href={`${base}/onboarding`}>All records</Link>} />
      <OnboardingForm kind={kind} onSave={async ({ data, documents, submit }) => {
        const r = await post<{ id: string; ref: string; duplicates: { companies: { name: string }[] } }>("/onboarding/submissions", { kind, data, documents, submit });
        toast({ tone: r.duplicates.companies.length ? "bad" : "ok", text: r.duplicates.companies.length ? `${r.ref} saved. Possible duplicate of ${r.duplicates.companies[0].name}.` : `${r.ref} ${submit ? "submitted for review" : "saved as draft"}` });
        router.push(`${base}/onboarding/${kind === "CLIENT" ? "clients" : "vendors"}/${r.id}`);
      }} />
    </div>
  );
}

// --------------------------------------------------------------- drafts

interface Draft { id: string; ref: string; kind: OnboardingKind; name: string; data: Record<string, string>; sensitive: Record<string, string>; documents: Docs; canEdit: boolean }
/** A draft of SampBidX's own form. Once submitted it becomes a normal record in the Hub. */
export function EditDraft({ id, onDone }: { id: string; onDone: () => void }) {
  const toast = useToast();
  const { data: s, error } = useApi<Draft>(`/onboarding/submissions/${id}`);
  if (error) return <Empty title="Record not available" text={errorText(error)} />;
  if (!s) return <Skeleton className="h-64" />;
  if (!s.canEdit) return <Empty icon={<Lock className="size-6" />} title="This is a draft" text="It appears here once it is submitted." />;
  return (
    <div className="space-y-4">
      <h2 className="flex items-center gap-2 text-xl font-bold"><span data-no-translate>{s.name || s.ref}</span><Badge>Draft</Badge></h2>
      <OnboardingForm kind={s.kind} initial={{ ...s.data, ...s.sensitive }} initialDocs={s.documents} sensitiveNote="Masked values stay unchanged unless you type a new value."
        onSave={async ({ data, documents, submit }) => { await put(`/onboarding/submissions/${id}`, { data, documents, submit }); toast({ tone: "ok", text: submit ? "Submitted for review" : "Saved" }); if (submit) onDone(); }} />
    </div>
  );
}

// --------------------------------------------------------------- Super Admin: shareable link, embed and its own API

interface FormCfg { kind: OnboardingKind; enabled: boolean; url: string; embed: string; apiUrl: string; hasSecret: boolean; mapping: Record<string, string> }
export function OwnFormCard({ kind }: { kind: OnboardingKind }) {
  const toast = useToast();
  const { data, mutate } = useApi<FormCfg[]>("/onboarding/forms");
  const [secret, setSecret] = useState<string | null>(null);
  const copy = (s: string) => { navigator.clipboard?.writeText(s); toast({ tone: "ok", text: "Copied" }); };
  const act = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); mutate(); toast({ tone: "ok", text: ok }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  const f = data?.find((x) => x.kind === kind);
  return (
    <section className="space-y-3">
      <div><CardTitle>SampBidX form</CardTitle><p className="text-sm text-[var(--muted)]">No form of your own? Share this one. What people send arrives in New submissions.</p></div>
      {f ? <FormCard key={f.kind} f={f} copy={copy} act={act} setSecret={setSecret} /> : <Skeleton className="h-40" />}
      <Modal open={!!secret} onClose={() => setSecret(null)} title="API signing secret" footer={<Button variant="primary" onClick={() => setSecret(null)}>I have stored it</Button>}>
        <p className="text-sm">Shown once. The sending system signs each request with HMAC-SHA256 over "timestamp.body" and sends X-Samp-Timestamp and X-Samp-Signature headers.</p>
        <div className="mt-3 flex gap-2"><Input readOnly value={secret ?? ""} /><Button icon={<Copy className="size-4" />} onClick={() => copy(secret ?? "")} aria-label="Copy" /></div>
      </Modal>
    </section>
  );
}

function FormCard({ f, copy, act, setSecret }: { f: FormCfg; copy: (s: string) => void; act: (fn: () => Promise<unknown>, ok: string) => Promise<void>; setSecret: (s: string) => void }) {
  const keys = (f.kind === "CLIENT" ? CLIENT_FORM : VENDOR_FORM).flatMap((s) => s.fields);
  const [map, setMap] = useState<[string, string][]>(Object.entries(f.mapping ?? {}));
  const kindName = f.kind === "CLIENT" ? "Client" : "Vendor";
  return (
    <div className="card space-y-4 p-5">
      <div className="flex items-center justify-between"><h3 className="font-semibold">{kindName} onboarding</h3><Toggle checked={f.enabled} label={f.enabled ? "Accepting" : "Closed"} onChange={(v) => act(() => put(`/onboarding/forms/${f.kind}`, { enabled: v, mapping: f.mapping }), v ? "Link opened" : "Link closed")} /></div>
      <Field label="Shareable link"><div className="flex gap-2"><Input readOnly value={f.url} /><Button icon={<Copy className="size-4" />} onClick={() => copy(f.url)} aria-label="Copy" /></div></Field>
      <Field label="Embed code"><div className="flex gap-2"><Textarea readOnly rows={2} value={f.embed} className="font-mono text-xs" /><Button icon={<Copy className="size-4" />} onClick={() => copy(f.embed)} aria-label="Copy" /></div></Field>
      <div className="flex flex-wrap gap-2">
        <a href={f.url} target="_blank" rel="noreferrer"><Button size="sm" icon={<Eye className="size-3.5" />}>Open form</Button></a>
        <Button size="sm" icon={<RotateCcw className="size-3.5" />} onClick={() => act(() => post(`/onboarding/forms/${f.kind}/rotate-link`), "New link created. The old link no longer works.")}>New link</Button>
      </div>
      <details className="rounded-lg border border-[var(--border)] p-3">
        <summary className="cursor-pointer text-sm font-medium">API and webhook intake</summary>
        <div className="mt-3 space-y-3">
          <Field label="Endpoint (POST, JSON)"><div className="flex gap-2"><Input readOnly value={f.apiUrl} /><Button icon={<Copy className="size-4" />} onClick={() => copy(f.apiUrl)} aria-label="Copy" /></div></Field>
          <div className="flex items-center gap-2 text-sm">Signing secret: {f.hasSecret ? <Badge tone="ok">Set</Badge> : <Badge tone="warn">Not created</Badge>}<Button size="sm" icon={<KeyRound className="size-3.5" />} onClick={async () => { try { const r = await post<{ secret: string }>(`/onboarding/forms/${f.kind}/secret`); setSecret(r.secret); } catch (e) { void act(() => Promise.reject(e), ""); } }}>{f.hasSecret ? "Rotate" : "Create"}</Button></div>
          <div className="text-sm font-medium">Field mapping</div>
          <p className="text-xs text-[var(--muted)]">Map the sender's field names to SampBidX fields. Unmapped names are matched directly.</p>
          {map.map(([from, to], i) => (
            <div key={i} className="flex gap-2">
              <Input placeholder="Incoming field" value={from} onChange={(e) => setMap(map.map((m, j) => (j === i ? [e.target.value, m[1]] : m)))} />
              <Select value={to} onChange={(e) => setMap(map.map((m, j) => (j === i ? [m[0], e.target.value] : m)))}><option value="">SampBidX field…</option>{keys.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}</Select>
              <Button size="sm" aria-label="Remove" icon={<X className="size-3.5" />} onClick={() => setMap(map.filter((_, j) => j !== i))} />
            </div>
          ))}
          <div className="flex gap-2"><Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => setMap([...map, ["", ""]])}>Add mapping</Button><Button size="sm" variant="primary" onClick={() => act(() => put(`/onboarding/forms/${f.kind}`, { enabled: f.enabled, mapping: Object.fromEntries(map.filter(([a, b]) => a && b)) }), "Mapping saved")}>Save mapping</Button></div>
        </div>
      </details>
    </div>
  );
}

