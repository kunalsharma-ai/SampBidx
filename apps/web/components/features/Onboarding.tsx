"use client";
import { PhoneInput } from "./PhoneInput";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AlertTriangle, Copy, Eye, KeyRound, Lock, Paperclip, Plus, RotateCcw, Upload, X } from "lucide-react";
import { COUNTRIES, CLIENT_DOCS, CLIENT_FORM, VENDOR_DOCS, VENDOR_FORM, validateOnboarding, type OnboardingField, type OnboardingKind, type OnboardingSection, type OnboardingDocType } from "@sampbidx/core";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Skeleton, Textarea, Toggle, errorText, useToast } from "@/components/ui";
import { post, put } from "@/lib/api";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { uploadFiles, fmtSize, type UploadedFile } from "@/lib/upload";
import { cx } from "@/lib/format";
import { MasterMany, MasterOne, PlaceOne, newCountry, type PlaceFields } from "./MasterPick";
import { COUNTRY_OPTIONS, One, opts } from "./ops/bits";

type Docs = Record<string, UploadedFile[]>;
const featureOf = (k: OnboardingKind) => (k === "CLIENT" ? "client_onboarding" : "vendor_onboarding");

// --------------------------------------------------------------- form

const CURRENCY_LIST = [...new Set(["USD", "EUR", "GBP", "INR", "AED", "SGD", "AUD", "CAD", "JPY", ...COUNTRIES.map((c) => c.currency)])];
function FieldInput({ f, value, onChange, invalid, all, onPlace }: { onPlace: (v: PlaceFields) => void; f: OnboardingField; value: string; onChange: (v: string) => void; invalid?: boolean; all: Record<string, string> }) {
  if (f.list === "states" || f.list === "cities") return <PlaceOne list={f.list} label={f.label} country={all.country} state={all.state} value={value} onChange={onPlace} className={cx(invalid && "rounded-(--radius-sm) ring-1 ring-(--bad)")} />;
  if (f.list) { const p = { list: f.list, country: all.country, also: f.also, label: f.label, value, onChange, industry: f.list === "departments" ? all.industry : undefined, department: f.list === "designations" ? all.department : undefined, className: cx(invalid && "rounded-(--radius-sm) ring-1 ring-(--bad)") }; return f.many ? <MasterMany {...p} /> : <MasterOne {...p} />; }
  if (f.type === "country") return <One label={f.label} options={COUNTRY_OPTIONS} value={value} onChange={(v) => onPlace(newCountry(v))} />;
  if (f.type === "currency") return <One label={f.label} options={opts(CURRENCY_LIST)} value={value} onChange={onChange} />;
  if (f.type === "select") return <Select value={value} onChange={(e) => onChange(e.target.value)}><option value="">Choose…</option>{f.options?.map((o) => <option key={o}>{o}</option>)}</Select>;
  if (f.type === "textarea") return <Textarea rows={3} value={value} onChange={(e) => onChange(e.target.value)} />;
  if (f.type === "tel") return <PhoneInput invalid={invalid} value={value} onChange={onChange} />;
  const type = f.type === "email" ? "email" : f.type === "url" ? "url" : f.type === "number" || f.type === "year" ? "number" : "text";
  return <Input invalid={invalid} type={type} value={value} maxLength={f.max} placeholder={f.patternHint} autoComplete={f.sensitive ? "off" : undefined} onChange={(e) => onChange(f.key === "gstin" || f.key === "pan" || f.key === "cin" || f.key === "ifsc" ? e.target.value.toUpperCase() : e.target.value)} />;
}

export interface FormProps {
  kind: OnboardingKind; initial?: Record<string, string>; initialDocs?: Docs; submitLabel?: string; allowDraft?: boolean;
  onSave: (payload: { data: Record<string, string>; documents: Record<string, string[]>; submit: boolean }) => Promise<void>;
  uploadEndpoint?: string; sensitiveNote?: string;
}

/** One renderer for internal, edit and public forms; validation mirrors the server. */
export function OnboardingForm({ kind, initial = {}, initialDocs = {}, submitLabel = "Submit", allowDraft = true, onSave, uploadEndpoint, sensitiveNote }: FormProps) {
  const toast = useToast();
  const sections: OnboardingSection[] = kind === "CLIENT" ? CLIENT_FORM : VENDOR_FORM;
  const docTypes: OnboardingDocType[] = kind === "CLIENT" ? CLIENT_DOCS : VENDOR_DOCS;
  const [d, setD] = useState<Record<string, string>>(initial);
  const [docs, setDocs] = useState<Docs>(initialDocs);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<"draft" | "submit" | null>(null);
  const [uploading, setUploading] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const all = [...sections.map((s) => s.title), "Documents"];
  const go = async (submit: boolean) => {
    const check = validateOnboarding(kind, d, submit ? "submit" : "draft");
    const docErr = submit ? docTypes.filter((t) => t.required && !docs[t.key]?.length).map((t) => ({ path: `doc:${t.key}`, message: "Required" })) : [];
    const errs = Object.fromEntries([...check.errors, ...docErr].map((e) => [e.path, e.message]));
    setErrors(errs);
    if (Object.keys(errs).length) {
      const idx = sections.findIndex((s) => s.fields.some((f) => errs[f.key]));
      setStep(idx >= 0 ? idx : sections.length);
      toast({ tone: "bad", text: `Please fix ${Object.keys(errs).length} field(s)` });
      return;
    }
    setBusy(submit ? "submit" : "draft");
    try { await onSave({ data: d, documents: Object.fromEntries(Object.entries(docs).map(([k, v]) => [k, v.map((x) => x.id)])), submit }); }
    catch (e) {
      const fields = (e as { fields?: { path: string; message: string }[] }).fields ?? [];
      if (fields.length) setErrors(Object.fromEntries(fields.map((x) => [x.path, x.message])));
      toast({ tone: "bad", text: errorText(e) });
    } finally { setBusy(null); }
  };
  const upload = async (key: string, files: FileList | null) => {
    if (!files?.length) return;
    setUploading(key);
    try { const up = await uploadFiles(files, "onboarding", uploadEndpoint); setDocs({ ...docs, [key]: [...(docs[key] ?? []), ...up] }); }
    catch (e) { toast({ tone: "bad", text: errorText(e) }); } finally { setUploading(null); }
  };
  return (
    <div className="grid gap-5 lg:grid-cols-[220px_1fr]">
      <nav className="card h-fit p-2 lg:sticky lg:top-20">
        {all.map((t, i) => {
          const bad = i < sections.length ? sections[i].fields.some((f) => errors[f.key]) : docTypes.some((x) => errors[`doc:${x.key}`]);
          return <button key={t} type="button" onClick={() => setStep(i)} className={cx("flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-sm", step === i ? "bg-[var(--accent)] text-[var(--accent-ink,white)]" : "hover:bg-black/5")}><span className="grid size-5 place-items-center rounded-full border text-[10px]">{i + 1}</span>{t}{bad && <AlertTriangle className="ms-auto size-4 text-red-500" />}</button>;
        })}
      </nav>
      <div className="card space-y-5 p-5">
        {step < sections.length ? (
          <>
            <h3 className="text-lg font-semibold">{sections[step].title}</h3>
            {sections[step].fields.some((f) => f.sensitive) && <p className="flex items-center gap-2 rounded-lg bg-emerald-500/10 p-2 text-xs"><Lock className="size-4 text-emerald-600" />{sensitiveNote ?? "Fields marked with a lock are encrypted and shown only to authorised reviewers."}</p>}
            <div className="grid gap-4 md:grid-cols-2">
              {sections[step].fields.map((f) => (
                <Field key={f.key} label={`${f.label}${f.required ? " *" : ""}`} error={errors[f.key]} className={f.type === "textarea" ? "md:col-span-2" : undefined}
                  info={f.sensitive ? <Lock className="size-3.5" /> : undefined}>
                  <FieldInput f={f} all={d} onPlace={(v) => setD({ ...d, ...v })} value={d[f.key] ?? ""} invalid={!!errors[f.key]} onChange={(v) => setD({ ...d, [f.key]: v })} />
                </Field>
              ))}
            </div>
          </>
        ) : (
          <>
            <h3 className="text-lg font-semibold">Documents</h3>
            <p className="text-sm text-[var(--muted)]">PDF, Word, Excel or images up to 8 MB each.</p>
            <div className="space-y-3">
              {docTypes.map((t) => (
                <div key={t.key} className={cx("rounded-lg border p-3", errors[`doc:${t.key}`] ? "border-red-500" : "border-[var(--line)]")}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium">{t.label}{t.required && " *"}</span>
                    <label className={cx("inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[var(--line)] px-3 py-1.5 text-xs hover:bg-black/5", uploading === t.key && "opacity-60")}>
                      <Upload className="size-3.5" />{uploading === t.key ? "Uploading…" : "Upload"}
                      <input type="file" multiple className="hidden" onChange={(e) => { upload(t.key, e.target.files); e.target.value = ""; }} />
                    </label>
                  </div>
                  {!!docs[t.key]?.length && <ul className="mt-2 space-y-1">{docs[t.key].map((f) => <li key={f.id} className="flex items-center gap-2 text-xs"><Paperclip className="size-3.5" />{f.name}<span className="text-[var(--muted)]">{fmtSize(f.size)}</span><button type="button" aria-label="Remove" onClick={() => setDocs({ ...docs, [t.key]: docs[t.key].filter((x) => x.id !== f.id) })}><X className="size-3.5" /></button></li>)}</ul>}
                </div>
              ))}
            </div>
          </>
        )}
        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--line)] pt-4">
          <Button type="button" disabled={step === 0} onClick={() => setStep(step - 1)}>Back</Button>
          {step < all.length - 1 && <Button type="button" onClick={() => setStep(step + 1)}>Next</Button>}
          <span className="flex-1" />
          {allowDraft && <Button type="button" loading={busy === "draft"} onClick={() => go(false)}>Save draft</Button>}
          <Button type="button" variant="primary" loading={busy === "submit"} onClick={() => go(true)}>{submitLabel}</Button>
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
      <PageHeader title={kind === "CLIENT" ? "New client onboarding" : "New vendor onboarding"} subtitle="Save a draft at any time. Submitting runs validation and duplicate checks, then sends the record for review." info={<Link className="text-sm underline" href={`${base}/onboarding`}>All records</Link>} />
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
      <div><h2 className="text-lg font-bold">SampBidX form</h2><p className="text-sm text-[var(--muted)]">No form of your own? Share this one. What people send arrives in New submissions.</p></div>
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
      <details className="rounded-lg border border-[var(--line)] p-3">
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

