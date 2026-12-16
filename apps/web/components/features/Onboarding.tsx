"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { AlertTriangle, Building2, CheckCircle2, Copy, Eye, FileText, KeyRound, Link2, Lock, Paperclip, Plus, RotateCcw, Search, Truck, Upload, X } from "lucide-react";
import { COUNTRIES, CLIENT_DOCS, CLIENT_FORM, VENDOR_DOCS, VENDOR_FORM, validateOnboarding, type OnboardingField, type OnboardingKind, type OnboardingSection, type OnboardingDocType } from "@sampbidx/core";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Skeleton, Tabs, Textarea, Toggle, errorText, useToast } from "@/components/ui";
import { post, put } from "@/lib/api";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { uploadFiles, fileUrl, fmtSize, type UploadedFile } from "@/lib/upload";
import { cx, fmtDate, fmtDateTime, timeAgo } from "@/lib/format";

type Docs = Record<string, UploadedFile[]>;
interface Row { id: string; ref: string; kind: OnboardingKind; name: string; status: string; source: string; duplicateOfCompanyId: string | null; companyId: string | null; contact: string | null; email: string | null; country: string | null; submittedAt: string | null; updatedAt: string }
interface Detail {
  id: string; ref: string; kind: OnboardingKind; name: string; status: string; source: string; data: Record<string, string>; sensitive: Record<string, string>; sensitiveRevealed: boolean;
  canReveal: boolean; canReview: boolean; canEdit: boolean; documents: Docs; duplicate: { id: string; code: string; name: string } | null; company: { id: string; code: string; name: string } | null;
  history: { at: string; by: string; action: string; note?: string }[]; reviewNote?: string | null; submittedAt: string | null; reviewedAt: string | null; createdAt: string;
}

export const STATUS_TONE: Record<string, "neutral" | "info" | "warn" | "ok" | "bad"> = { DRAFT: "neutral", SUBMITTED: "info", UNDER_REVIEW: "warn", APPROVED: "ok", REJECTED: "bad" };
const STATUS_LABEL: Record<string, string> = { DRAFT: "Draft", SUBMITTED: "Submitted", UNDER_REVIEW: "Under review", APPROVED: "Approved", REJECTED: "Rejected" };
const featureOf = (k: OnboardingKind) => (k === "CLIENT" ? "client_onboarding" : "vendor_onboarding");

/** Client and vendor onboarding records. */
export function OnboardingList({ base }: { base: string }) {
  const { data: me } = useMe();
  const [kind, setKind] = useState<"" | OnboardingKind>("");
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const qs = new URLSearchParams({ ...(kind ? { kind } : {}), ...(status ? { status } : {}), ...(q ? { q } : {}) }).toString();
  const { data, isLoading } = useApi<{ items: Row[]; counts: { kind: string; status: string; count: number }[] }>(`/onboarding/submissions${qs ? `?${qs}` : ""}`);
  const canClient = canUse(me, "client_onboarding", "edit");
  const canVendor = canUse(me, "vendor_onboarding", "edit");
  const count = (k: string, s?: string) => (data?.counts ?? []).filter((c) => c.kind === k && (!s || c.status === s)).reduce((a, c) => a + c.count, 0);
  return (
    <div className="space-y-5">
      <PageHeader title="Client and vendor onboarding" subtitle="New clients and vendors are captured, checked for duplicates, reviewed and approved before they become records."
        actions={<div className="flex flex-wrap gap-2">
          {me?.level === "super" && <Link href={`${base}/onboarding/settings`}><Button icon={<Link2 className="size-4" />}>Links and API</Button></Link>}
          {canClient && <Link href={`${base}/onboarding/new-client`}><Button variant="primary" icon={<Building2 className="size-4" />}>New client</Button></Link>}
          {canVendor && <Link href={`${base}/onboarding/new-vendor`}><Button variant="primary" icon={<Truck className="size-4" />}>New vendor</Button></Link>}
        </div>} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {(["CLIENT", "VENDOR"] as const).map((k) => (
          <div key={k} className="card p-4"><div className="text-xs text-[var(--muted)]">{k === "CLIENT" ? "Client" : "Vendor"} records</div><div className="mt-1 text-2xl font-semibold">{count(k)}</div><div className="text-xs text-[var(--muted)]">{count(k, "SUBMITTED") + count(k, "UNDER_REVIEW")} awaiting review</div></div>
        ))}
        <div className="card p-4"><div className="text-xs text-[var(--muted)]">Approved</div><div className="mt-1 text-2xl font-semibold">{count("CLIENT", "APPROVED") + count("VENDOR", "APPROVED")}</div></div>
        <div className="card p-4"><div className="text-xs text-[var(--muted)]">Drafts</div><div className="mt-1 text-2xl font-semibold">{count("CLIENT", "DRAFT") + count("VENDOR", "DRAFT")}</div></div>
      </div>
      <div className="card flex flex-wrap gap-3 p-3">
        <div className="relative min-w-60 flex-1"><Search className="absolute start-3 top-2.5 size-4 text-[var(--muted)]" /><Input className="ps-9" placeholder="Name or reference" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <Select className="w-40" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}><option value="">Clients and vendors</option><option value="CLIENT">Clients</option><option value="VENDOR">Vendors</option></Select>
        <Select className="w-40" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Any status</option>{Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
      </div>
      {isLoading && <Skeleton className="h-40" />}
      {data?.items.length === 0 && <Empty icon={<FileText className="size-6" />} title="No onboarding records" text="Start a new client or vendor, or share the onboarding link." />}
      {!!data?.items.length && (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-[var(--muted)]"><tr>{["Reference", "Name", "Type", "Contact", "Source", "Status", "Updated"].map((h) => <th key={h} className="p-3 text-start font-medium">{h}</th>)}</tr></thead>
            <tbody>{data.items.map((r) => (
              <tr key={r.id} className="border-t border-[var(--line)] hover:bg-black/[0.03]">
                <td className="p-3"><Link className="font-medium hover:underline" href={`${base}/onboarding/${r.id}`}>{r.ref}</Link></td>
                <td className="p-3">{r.name || "Untitled draft"}{r.duplicateOfCompanyId && <Badge tone="warn" className="ms-2">Possible duplicate</Badge>}</td>
                <td className="p-3">{r.kind === "CLIENT" ? "Client" : "Vendor"}</td>
                <td className="p-3">{r.contact ?? "—"}<div className="text-xs text-[var(--muted)]">{r.email}</div></td>
                <td className="p-3 text-xs">{r.source === "LINK" ? "Shared link" : r.source === "API" ? "API" : "Internal"}</td>
                <td className="p-3"><Badge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge></td>
                <td className="p-3 text-xs text-[var(--muted)]">{timeAgo(r.updatedAt)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// --------------------------------------------------------------- form

const CURRENCY_LIST = [...new Set(["USD", "EUR", "GBP", "INR", "AED", "SGD", "AUD", "CAD", "JPY", ...COUNTRIES.map((c) => c.currency)])];
function FieldInput({ f, value, onChange, invalid }: { f: OnboardingField; value: string; onChange: (v: string) => void; invalid?: boolean }) {
  if (f.type === "country") return <Select value={value} onChange={(e) => onChange(e.target.value)}><option value="">Choose…</option>{[...COUNTRIES].sort((a, b) => a.name.localeCompare(b.name)).map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</Select>;
  if (f.type === "currency") return <Select value={value} onChange={(e) => onChange(e.target.value)}><option value="">Choose…</option>{CURRENCY_LIST.map((c) => <option key={c}>{c}</option>)}</Select>;
  if (f.type === "select") return <Select value={value} onChange={(e) => onChange(e.target.value)}><option value="">Choose…</option>{f.options?.map((o) => <option key={o}>{o}</option>)}</Select>;
  if (f.type === "textarea") return <Textarea rows={3} value={value} onChange={(e) => onChange(e.target.value)} />;
  const type = f.type === "email" ? "email" : f.type === "tel" ? "tel" : f.type === "url" ? "url" : f.type === "number" || f.type === "year" ? "number" : "text";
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
                  <FieldInput f={f} value={d[f.key] ?? ""} invalid={!!errors[f.key]} onChange={(v) => setD({ ...d, [f.key]: v })} />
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
  if (me && !canUse(me, featureOf(kind), "edit")) return <Empty icon={<Lock className="size-6" />} title="Not available" text="Your workspace cannot create onboarding records." />;
  return (
    <div className="space-y-5">
      <PageHeader title={kind === "CLIENT" ? "New client onboarding" : "New vendor onboarding"} subtitle="Save a draft at any time. Submitting runs validation and duplicate checks, then sends the record for review." info={<Link className="text-sm underline" href={`${base}/onboarding`}>All records</Link>} />
      <OnboardingForm kind={kind} onSave={async ({ data, documents, submit }) => {
        const r = await post<{ id: string; ref: string; duplicates: { companies: { name: string }[] } }>("/onboarding/submissions", { kind, data, documents, submit });
        toast({ tone: r.duplicates.companies.length ? "bad" : "ok", text: r.duplicates.companies.length ? `${r.ref} saved. Possible duplicate of ${r.duplicates.companies[0].name}.` : `${r.ref} ${submit ? "submitted for review" : "saved as draft"}` });
        router.push(`${base}/onboarding/${r.id}`);
      }} />
    </div>
  );
}

// --------------------------------------------------------------- detail

export function OnboardingDetail({ base, id }: { base: string; id: string }) {
  const toast = useToast();
  const [reveal, setReveal] = useState(false);
  const { data: s, mutate, error } = useApi<Detail>(`/onboarding/submissions/${id}${reveal ? "?reveal=1" : ""}`);
  const [editing, setEditing] = useState(false);
  const [review, setReview] = useState<null | "APPROVE" | "REJECT">(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const sections = useMemo(() => (s?.kind === "VENDOR" ? VENDOR_FORM : CLIENT_FORM), [s?.kind]);
  if (error) return <Empty title="Record not available" text={errorText(error)} />;
  if (!s) return <Skeleton className="h-64" />;
  const decide = async (decision: "UNDER_REVIEW" | "APPROVE" | "REJECT") => {
    setBusy(true);
    try { await post(`/onboarding/submissions/${id}/review`, { decision, note: note || undefined }); setReview(null); setNote(""); mutate(); toast({ tone: "ok", text: decision === "APPROVE" ? `Approved. ${s.kind === "CLIENT" ? "Client" : "Vendor"} record created.` : decision === "REJECT" ? "Rejected" : "Marked under review" }); }
    catch (e) { toast({ tone: "bad", text: errorText(e) }); } finally { setBusy(false); }
  };
  if (editing) return (
    <div className="space-y-5">
      <PageHeader title={`Edit ${s.ref}`} subtitle={s.name} />
      <OnboardingForm kind={s.kind} initial={{ ...s.data, ...s.sensitive }} initialDocs={s.documents} allowDraft={s.status === "DRAFT"} submitLabel={s.status === "DRAFT" ? "Submit" : "Save changes"} sensitiveNote="Masked values stay unchanged unless you type a new value."
        onSave={async ({ data, documents, submit }) => { await put(`/onboarding/submissions/${id}`, { data, documents, submit: submit && s.status === "DRAFT" }); setEditing(false); mutate(); toast({ tone: "ok", text: "Saved" }); }} />
    </div>
  );
  const val = (k: string) => { const v = s.data[k] ?? s.sensitive[k]; return k === "country" ? COUNTRIES.find((c) => c.code === v)?.name ?? v : v; };
  return (
    <div className="space-y-5">
      <PageHeader title={<span className="flex items-center gap-3">{s.name || "Untitled draft"}<Badge tone={STATUS_TONE[s.status]}>{STATUS_LABEL[s.status]}</Badge></span>} subtitle={`${s.ref} · ${s.kind === "CLIENT" ? "Client" : "Vendor"} · ${s.source === "LINK" ? "Shared link" : s.source === "API" ? "API" : "Internal"}`}
        info={<Link className="text-sm underline" href={`${base}/onboarding`}>All records</Link>}
        actions={<div className="flex flex-wrap gap-2">
          {s.canEdit && !["APPROVED", "REJECTED"].includes(s.status) && <Button onClick={() => setEditing(true)}>Edit</Button>}
          {s.canReview && s.status === "SUBMITTED" && <Button loading={busy} onClick={() => decide("UNDER_REVIEW")}>Start review</Button>}
          {s.canReview && ["SUBMITTED", "UNDER_REVIEW"].includes(s.status) && <><Button variant="danger" onClick={() => setReview("REJECT")}>Reject</Button><Button variant="primary" icon={<CheckCircle2 className="size-4" />} onClick={() => setReview("APPROVE")}>Approve</Button></>}
        </div>} />
      {s.duplicate && <div className="card flex items-start gap-3 border-amber-500/50 p-4 text-sm"><AlertTriangle className="size-5 shrink-0 text-amber-500" /><div>Possible duplicate of existing record <b>{s.duplicate.code} {s.duplicate.name}</b> (same name, website or tax ID). Approving will update that record instead of creating a new one.</div></div>}
      {s.company && <div className="card flex items-center gap-3 p-4 text-sm"><CheckCircle2 className="size-5 text-emerald-500" />Created as <Link className="font-medium underline" href={`${base}/clients`}>{s.company.code} {s.company.name}</Link></div>}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          {sections.map((sec) => (
            <div key={sec.key} className="card p-5">
              <div className="mb-3 flex items-center justify-between"><h3 className="font-semibold">{sec.title}</h3>
                {sec.fields.some((f) => f.sensitive) && s.canReveal && Object.keys(s.sensitive).length > 0 && !s.sensitiveRevealed && <Button size="sm" icon={<Eye className="size-3.5" />} onClick={() => setReveal(true)}>Show protected values</Button>}
              </div>
              <dl className="grid gap-x-6 gap-y-2 text-sm md:grid-cols-2">
                {sec.fields.map((f) => <div key={f.key}><dt className="flex items-center gap-1 text-xs text-[var(--muted)]">{f.label}{f.sensitive && <Lock className="size-3" />}</dt><dd className="break-words">{val(f.key) || "—"}</dd></div>)}
              </dl>
            </div>
          ))}
        </div>
        <div className="space-y-4">
          <div className="card p-5"><h3 className="mb-3 font-semibold">Documents</h3>
            {Object.values(s.documents).flat().length === 0 && <p className="text-sm text-[var(--muted)]">No documents uploaded.</p>}
            {Object.entries(s.documents).map(([k, files]) => files.length ? <div key={k} className="mb-3"><div className="text-xs text-[var(--muted)]">{[...CLIENT_DOCS, ...VENDOR_DOCS].find((x) => x.key === k)?.label ?? k}</div>{files.map((f) => <a key={f.id} href={fileUrl(f.id)} className="flex items-center gap-2 text-sm underline" target="_blank" rel="noreferrer"><Paperclip className="size-3.5" />{f.name}</a>)}</div> : null)}
          </div>
          <div className="card p-5"><h3 className="mb-3 font-semibold">History</h3>
            <ol className="space-y-3">{[...(s.history ?? [])].reverse().map((h, i) => <li key={i} className="border-s-2 border-[var(--line)] ps-3 text-sm"><div className="font-medium">{h.action.replace(/_/g, " ")}</div><div className="text-xs text-[var(--muted)]">{fmtDateTime(h.at)}</div>{h.note && <div className="text-xs">{h.note}</div>}</li>)}</ol>
          </div>
        </div>
      </div>
      <Modal open={!!review} onClose={() => setReview(null)} title={review === "APPROVE" ? `Approve ${s.ref}?` : `Reject ${s.ref}?`} footer={<><Button onClick={() => setReview(null)}>Cancel</Button><Button variant={review === "APPROVE" ? "primary" : "danger"} loading={busy} onClick={() => decide(review!)}>{review === "APPROVE" ? "Approve" : "Reject"}</Button></>}>
        {review === "APPROVE" && <p className="mb-3 text-sm">{s.duplicate ? `The existing record ${s.duplicate.code} will be updated.` : `A new ${s.kind === "CLIENT" ? "client" : "vendor"} record is created with an automatic ID.`}</p>}
        <Field label={review === "REJECT" ? "Reason (required)" : "Note (optional)"}><Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </Modal>
    </div>
  );
}

// --------------------------------------------------------------- Super: links, embed, API

interface FormCfg { kind: OnboardingKind; enabled: boolean; url: string; embed: string; apiUrl: string; hasSecret: boolean; mapping: Record<string, string> }
export function OnboardingSettings() {
  const toast = useToast();
  const { data, mutate } = useApi<FormCfg[]>("/onboarding/forms");
  const { data: log } = useApi<{ id: string; action: string; status: string; message: string | null; createdAt: string }[]>("/onboarding/intake-log");
  const [secret, setSecret] = useState<string | null>(null);
  const copy = (s: string) => { navigator.clipboard?.writeText(s); toast({ tone: "ok", text: "Copied" }); };
  const act = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); mutate(); toast({ tone: "ok", text: ok }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  return (
    <div className="space-y-5">
      <PageHeader title="Onboarding links and API" subtitle="Share a form link, embed it on a website, or receive records from another system with a signed API call." />
      {!data && <Skeleton className="h-40" />}
      <div className="grid gap-4 lg:grid-cols-2">
        {data?.map((f) => <FormCard key={f.kind} f={f} copy={copy} act={act} setSecret={setSecret} />)}
      </div>
      <div className="card overflow-hidden">
        <div className="border-b border-[var(--line)] p-3 text-sm font-medium">Intake log (link and API)</div>
        {log?.length === 0 && <Empty title="Nothing received yet" />}
        <table className="w-full text-sm"><tbody>{log?.map((l) => <tr key={l.id} className="border-b border-[var(--line)] last:border-0"><td className="p-3 text-xs text-[var(--muted)]">{fmtDateTime(l.createdAt)}</td><td className="p-3">{l.action}</td><td className="p-3"><Badge tone={l.status === "SUCCESS" ? "ok" : l.status === "FAILED" ? "bad" : "neutral"}>{l.status.toLowerCase()}</Badge></td><td className="p-3 text-xs">{l.message}</td></tr>)}</tbody></table>
      </div>
      <Modal open={!!secret} onClose={() => setSecret(null)} title="API signing secret" footer={<Button variant="primary" onClick={() => setSecret(null)}>I have stored it</Button>}>
        <p className="text-sm">Shown once. The sending system signs each request with HMAC-SHA256 over "timestamp.body" and sends X-Samp-Timestamp and X-Samp-Signature headers.</p>
        <div className="mt-3 flex gap-2"><Input readOnly value={secret ?? ""} /><Button icon={<Copy className="size-4" />} onClick={() => copy(secret ?? "")} aria-label="Copy" /></div>
      </Modal>
    </div>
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
          <div className="flex items-center gap-2 text-sm">Signing secret: {f.hasSecret ? <Badge tone="ok">Set</Badge> : <Badge tone="warn">Not created</Badge>}<Button size="sm" icon={<KeyRound className="size-3.5" />} onClick={async () => { try { const r = await post<{ secret: string }>(`/onboarding/forms/${f.kind}/secret`); setSecret(r.secret); } catch { /* toast via act not needed */ } }}>{f.hasSecret ? "Rotate" : "Create"}</Button></div>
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

export { fmtDate };
