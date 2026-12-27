"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { AtSign, Building2, CalendarDays, Clock3, FileText, Globe2, Hash, ImagePlus, Landmark, Languages, MapPin, MonitorCog, Palette, Pencil, Plus, Share2, Trash2, UserRound } from "lucide-react";
import { COMPANY_FILE_KINDS, DATE_FORMATS, DIAL_CODES, LANGUAGES, NUMBER_FORMATS, OFFICE_KINDS, countryByCode, formatDateIn, formatTimeIn, isTimeZone, regionalSuggestion, zoneOffset, type DateFormat, type NumberFormat } from "@sampbidx/core";
import { Button, Field, Input, Modal, Select, Skeleton, Textarea, ToggleRow, errorText, useToast } from "@/components/ui";
import { DropZone, FormSection } from "@/components/ui/form";
import { ApiError, patch, post, put } from "@/lib/api";
import { cx, dayOf, fmtDate } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { fileUrl, fmtSize, toBase64 } from "@/lib/upload";
import { useSWRConfig } from "swr";
import { CurrencyOne, MasterOne, PlaceOne } from "../MasterPick";
import { DialPicker, Flag, PhoneInput } from "../PhoneInput";
import { COUNTRY_OPTIONS, Picker, useAct } from "../ops/bits";
import { smallLogo } from "../quote/LogoUpload";
import { ColorField } from "@/components/studio/shared";
import { SocialRows } from "@/components/studio/Inspector";
import { CompanyLogo, type Office, type Profile, type Regional } from "./kit";

/** Values of a form over what the server has. Only changed fields are sent; the server's messages appear at their field. */
export function useDraft<T extends object>(saved: T | undefined, path: string, whole = false) {
  const [own, setOwn] = useState<Partial<T>>({}); const [errors, setErrors] = useState<Record<string, string>>({}); const [busy, setBusy] = useState(false); const toast = useToast(); const { mutate } = useSWRConfig();
  const value = useMemo(() => ({ ...saved, ...own }) as T, [saved, own]); const dirty = Object.keys(own).some((k) => JSON.stringify(own[k as keyof T]) !== JSON.stringify(saved?.[k as keyof T]));
  useEffect(() => { if (!dirty) return; const f = (e: BeforeUnloadEvent) => e.preventDefault(); window.addEventListener("beforeunload", f); return () => window.removeEventListener("beforeunload", f); }, [dirty]);
  const set = <K extends keyof T>(k: K, v: T[K]) => { setOwn((o) => ({ ...o, [k]: v })); setErrors((e) => { const { [k as string]: _gone, ...rest } = e; return rest; }); };
  /** `quiet` skips the message and an unchanged form; `force` sends the values even when nobody changed them. */
  const save = async (quiet = false, force = false) => {
    if (!dirty && quiet && !force) return true;
    setBusy(true); setErrors({});
    try { await put(path, whole ? value : own); await mutate((k) => typeof k === "string" && (k.startsWith("/company") || k === "/auth/me")); setOwn({}); if (!quiet) toast({ tone: "ok", text: "Saved" }); setBusy(false); return true; }
    catch (e) { const f = e instanceof ApiError ? e.fields : []; setErrors(Object.fromEntries(f.map((x) => [x.path.split(".")[0], x.message]))); toast({ tone: "bad", text: errorText(e) }); setBusy(false); return false; }
  };
  return { value, set, save, dirty, busy, errors, reset: () => { setOwn({}); setErrors({}); } };
}
export type Draft<T extends object> = ReturnType<typeof useDraft<T>>;

/** Stays at the bottom while something is not saved. */
export function SaveBar({ f, disabled, confirm }: { f: { dirty: boolean; busy: boolean; save: (quiet?: boolean, force?: boolean) => Promise<boolean>; reset: () => void }; disabled?: boolean; /** Values nobody saved yet, to be confirmed as they are */ confirm?: boolean }) {
  if ((!f.dirty && !confirm) || disabled) return null;
  return <div className="dock-aware sticky bottom-20 z-20 mx-auto flex w-full max-w-2xl flex-wrap items-center gap-3 rounded-2xl border bg-(--surface-solid) p-3 ps-5 shadow-2xl md:bottom-4" role="status"><span className="min-w-0 flex-1 text-sm font-semibold">{f.dirty ? "You have changes that are not saved." : "Check these settings and save them once."}</span>{f.dirty && <Button variant="ghost" disabled={f.busy} onClick={f.reset}>Discard</Button>}<Button loading={f.busy} onClick={() => void f.save(false, confirm)}>Save changes</Button></div>;
}

// ------------------------------------------------------------------ company profile
type PF = Draft<Profile>;
/** Fields the server accepts from the profile form. */
export const PROFILE_KEYS = ["name", "displayName", "tagline", "website", "email", "phone", "altPhone", "taxId", "registrationNo", "country", "industry", "description", "established", "companySize", "employees", "contactName", "contactTitle", "contactEmail", "contactPhone", "repName", "repTitle", "repEmail", "repPhone", "social", "accent", "secondary"] as const;
const num = (v: string) => { const n = v.replace(/\D/g, ""); return n ? Number(n) : null; };

export function ProfileFields({ f, canEdit, short }: { f: PF; canEdit: boolean; /** Only what the setup asks for; the rest is folded */ short?: boolean }) {
  const p = f.value; const off = !canEdit;
  const inp = (k: keyof Profile, label: string, o: { required?: boolean; type?: string; hint?: string; max?: number; placeholder?: string } = {}) => <Field label={label} required={o.required} hint={o.hint} error={f.errors[k]}><Input disabled={off} type={o.type} maxLength={o.max ?? 160} placeholder={o.placeholder} value={String(p[k] ?? "")} onChange={(e) => f.set(k, e.target.value as never)} /></Field>;
  const tel = (k: "phone" | "altPhone" | "contactPhone" | "repPhone", label: string) => <Field label={label} error={f.errors[k]}><PhoneInput disabled={off} value={p[k]} country={p.country} onChange={(v) => f.set(k, v)} /></Field>;
  return (
    <div className="space-y-5">
      <FormSection title="Company" text="How your company is called and what it does" icon={Building2} tone="company">
        {inp("name", "Company name", { required: true })}
        {inp("displayName", "Workspace name", { hint: "Shown in the menu, on the sign-in page and in e-mails. Empty: the company name.", max: 120 })}
        {inp("tagline", "Tagline", { placeholder: "One line about you" })}
        <Field label="Industry" error={f.errors.industry}><MasterOne list="industries" label="Industry" disabled={off} value={p.industry} onChange={(v) => f.set("industry", v)} /></Field>
        <Field label="Year established" error={f.errors.established}><Input disabled={off} inputMode="numeric" maxLength={4} placeholder="1998" value={p.established ?? ""} onChange={(e) => f.set("established", num(e.target.value))} /></Field>
        <Field label="Company size" error={f.errors.companySize}><MasterOne list="companySizes" label="Company size" disabled={off} value={p.companySize} onChange={(v) => f.set("companySize", v)} /></Field>
        <Field label="Number of employees" hint="Of the whole company, not the users of SampBidx" error={f.errors.employees}><Input disabled={off} inputMode="numeric" maxLength={9} value={p.employees ?? ""} onChange={(e) => f.set("employees", num(e.target.value))} /></Field>
        <Field label="Description" className="sm:col-span-2" error={f.errors.description}><Textarea disabled={off} maxLength={2000} value={p.description} onChange={(e) => f.set("description", e.target.value)} /></Field>
      </FormSection>
      <FormSection title="Contact" text="Printed on quotations and used by your clients" icon={AtSign} tone="place">
        {inp("email", "Business e-mail", { required: true, type: "email", max: 200 })}
        {tel("phone", "Contact number")}{tel("altPhone", "Alternative number")}
        {inp("website", "Website", { placeholder: "example.com", max: 200 })}
        <Field label="Country" required error={f.errors.country}><Picker options={COUNTRY_OPTIONS} label="Country" disabled={off} value={p.country ? [p.country] : []} onChange={(v) => f.set("country", v[0] ?? "")} /></Field>
      </FormSection>
      <FormSection title="Registration and tax" text="Used on quotations and invoices" icon={Landmark} tone="money" cols={2} fold={short} start={!short}>
        {inp("registrationNo", "Registration number", { max: 60 })}{inp("taxId", "GST, VAT or tax number", { max: 60 })}
      </FormSection>
      <FormSection title="People we can reach" text="The primary contact is the person the SampBidx team writes to" icon={UserRound} tone="people" cols={4}>
        {inp("contactName", "Primary contact", { required: true, max: 120 })}{inp("contactTitle", "Role of the contact", { max: 120 })}{inp("contactEmail", "E-mail of the contact", { type: "email", max: 200 })}{tel("contactPhone", "Phone of the contact")}
        {inp("repName", "Authorized representative", { max: 120, hint: "Signs for the company" })}{inp("repTitle", "Role of the representative", { max: 120 })}{inp("repEmail", "E-mail of the representative", { type: "email", max: 200 })}{tel("repPhone", "Phone of the representative")}
      </FormSection>
      <FormSection title="Social profiles" text="Offered in the e-mail signature and in templates" icon={Share2} tone="skills" cols={1} fold start={!short && p.social.length > 0}>
        <div>{canEdit ? <SocialRows items={p.social} onChange={(v) => f.set("social", v)} /> : p.social.map((s) => <a key={s.url} href={s.url} target="_blank" rel="noreferrer" className="block text-sm underline" data-no-translate>{s.url}</a>)}{f.errors.social && <p role="alert" className="mt-2 text-xs font-medium text-(--bad)">{f.errors.social}</p>}</div>
      </FormSection>
    </div>
  );
}

// ------------------------------------------------------------------ branding
/** A wide banner as a light JPEG: at most 1600 x 500 and under 300 KB. */
async function smallCover(file: File) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); await new Promise<void>((ok, bad) => { img.onload = () => ok(); img.onerror = () => bad(new Error("This picture could not be read. Use PNG, JPG or WebP.")); img.src = url; });
    const W = 1600, H = 500, k = Math.max(W / img.naturalWidth, H / img.naturalHeight); const c = document.createElement("canvas"); c.width = W; c.height = H;
    const g = c.getContext("2d")!; g.imageSmoothingQuality = "high"; g.fillStyle = "#fff"; g.fillRect(0, 0, W, H); const w = img.naturalWidth * k, h = img.naturalHeight * k; g.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
    for (const q of [0.86, 0.74, 0.6, 0.45, 0.3]) { const d = c.toDataURL("image/jpeg", q).split(",")[1]; if (d.length < 395_000) return d; }
    throw new Error("This picture has too much detail for a banner. Choose a calmer one.");
  } finally { URL.revokeObjectURL(url); }
}
function PictureBox({ label, hint, value, wide, canEdit, onFile, onRemove, busy }: { label: string; hint: string; value: string; wide?: boolean; canEdit: boolean; onFile: (f: File) => void; onRemove: () => void; busy: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="min-w-0">
      <div className="mb-1.5 text-[0.8rem] font-semibold">{label}</div>
      <button type="button" disabled={!canEdit || busy} aria-label={value ? `Change ${label.toLowerCase()}` : `Upload ${label.toLowerCase()}`} onClick={() => input.current?.click()} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const x = e.dataTransfer.files[0]; if (x && canEdit) onFile(x); }} className={cx("group relative grid h-36 w-full place-items-center overflow-hidden rounded-2xl border-2 border-dashed bg-[#fff] transition hover:border-(--accent)", busy && "animate-pulse")}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {value ? <img src={value} alt="" className={wide ? "size-full object-cover" : "max-h-24 max-w-[80%] object-contain"} /> : <span className="flex flex-col items-center gap-2 text-sm font-semibold text-slate-500"><ImagePlus className="size-7 text-[#2f5bff]" /><span>Click or drop a picture</span></span>}
      </button>
      <div className="mt-1.5 flex items-start gap-2 text-xs muted"><span className="flex-1">{hint}</span>{value && canEdit && <button type="button" disabled={busy} onClick={onRemove} className="inline-flex shrink-0 items-center gap-1 font-semibold text-(--bad)"><Trash2 className="size-3.5" /><span>Remove</span></button>}</div>
      <input ref={input} type="file" hidden aria-label={label} accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ""; if (x) onFile(x); }} />
    </div>
  );
}
export function BrandingFields({ f, canEdit, canLogo }: { f: PF; canEdit: boolean; canLogo: boolean }) {
  const p = f.value; const { busy, act } = useAct(); const { mutate } = useSWRConfig(); const again = () => mutate((k) => typeof k === "string" && (k.startsWith("/company") || k === "/auth/me"));
  const send = (path: string, data: () => Promise<string | null>, ok: string) => act(path, async () => { await put(path, { dataBase64: await data() }); await again(); }, ok);
  return (
    <FormSection title="Logo, banner and colours" text="The logo appears in the menu, on the sign-in page, in e-mails, quotations and reports" icon={Palette} tone="text" cols={2}>
      <PictureBox label="Company logo" hint="PNG, JPG, SVG or WebP. Best on a transparent or white background." value={p.logoUrl} canEdit={canLogo} busy={busy === "/org/logo"} onFile={(x) => void send("/org/logo", () => smallLogo(x), "Logo saved")} onRemove={() => void send("/org/logo", async () => null, "Logo removed")} />
      <PictureBox wide label="Banner" hint="A wide picture behind the head of Company Setup. Best 1600 x 500." value={p.coverUrl} canEdit={canEdit} busy={busy === "/company/cover"} onFile={(x) => void send("/company/cover", () => smallCover(x), "Banner saved")} onRemove={() => void send("/company/cover", async () => null, "Banner removed")} />
      <div className="rounded-2xl border px-3 py-2"><ColorField label="Primary colour" hint="Buttons, links and quotations" disabled={!canEdit} value={p.accent || undefined} onChange={(v) => f.set("accent", v)} /></div>
      <div className="rounded-2xl border px-3 py-2"><ColorField label="Secondary colour" hint="Accents in e-mails and documents" disabled={!canEdit} value={p.secondary || undefined} onChange={(v) => f.set("secondary", v)} onClear={() => f.set("secondary", "")} /></div>
    </FormSection>
  );
}
/** How the company looks with what is typed now, before it is saved. */
export function BrandPreview({ p }: { p: Profile }) {
  const a = p.accent || "#2f5bff", b = p.secondary || "#22c8e6"; const name = p.displayName || p.name;
  return (
    <div className="overflow-hidden rounded-2xl border bg-white text-slate-900 shadow-lg" aria-label="Preview">
      <div className="h-24 bg-cover bg-center" style={{ background: p.coverUrl ? `url("${p.coverUrl}") center/cover` : `linear-gradient(120deg, ${a}, ${b})` }} />
      <div className="-mt-9 px-5 pb-5"><CompanyLogo p={p} size={72} /><div className="mt-3 text-lg font-extrabold leading-tight break-words" data-no-translate>{name}</div>{p.tagline && <div className="text-sm text-slate-500 break-words" data-no-translate>{p.tagline}</div>}
        <div className="mt-3 space-y-0.5 text-xs text-slate-600 break-words" data-no-translate>{[p.address, p.email, p.phone, p.website, p.taxId].filter(Boolean).map((x) => <div key={x}>{x}</div>)}</div>
        <div className="mt-4 flex flex-wrap gap-2"><span className="rounded-lg px-3 py-1.5 text-xs font-bold text-white" style={{ background: a }}>Quotation</span><span className="rounded-lg border-2 px-3 py-1 text-xs font-bold" style={{ borderColor: b }}>Reply</span></div></div>
    </div>
  );
}

// ------------------------------------------------------------------ offices
const EMPTY: Omit<Office, "id"> = { kind: "REGISTERED", name: "", address: "", country: null, state: null, city: null, postal: null, phone: null, timeZone: null };
export function Offices({ list, country, canEdit }: { list: Office[]; country: string; canEdit: boolean }) {
  const [edit, setEdit] = useState<Partial<Office> | null>(null); const [gone, setGone] = useState<Office | null>(null); const { act, busy } = useAct(); const { mutate } = useSWRConfig(); const again = () => mutate((k) => typeof k === "string" && k.startsWith("/company"));
  const has = (k: string) => list.some((o) => o.kind === k); const next = !has("REGISTERED") ? "REGISTERED" : !has("OPERATIONAL") ? "OPERATIONAL" : "BRANCH";
  return (
    <FormSection title="Offices" text="Registered office, operational office and branches" icon={MapPin} tone="place" cols={1} aside={canEdit && <Button size="sm" variant="soft" icon={<Plus className="size-4" />} onClick={() => setEdit({ ...EMPTY, kind: next, name: OFFICE_KINDS[next], country: country || null })}>Add office</Button>}>
      {!list.length ? <p className="text-sm muted">No office yet. The registered office is printed on quotations.</p> :
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{list.map((o) => <article key={o.id} className="co-card p-4"><div className="flex items-start gap-3"><div className="min-w-0 flex-1"><div className="text-xs font-bold text-(--accent)">{OFFICE_KINDS[o.kind]}</div><h3 className="font-bold break-words" data-no-translate>{o.name}</h3></div>{o.country && <Flag code={o.country} className="mt-1" />}</div>
          <p className="mt-2 text-sm break-words whitespace-pre-line" data-no-translate>{[o.address, [o.postal, o.city].filter(Boolean).join(" "), o.state].filter(Boolean).join("\n")}</p><p className="text-sm">{countryByCode(o.country ?? "")?.name}</p>
          <p className="mt-1 text-xs muted" data-no-translate>{[o.phone, o.timeZone?.replace(/_/g, " ")].filter(Boolean).join(" · ")}</p>
          {canEdit && <div className="mt-3 flex gap-2"><Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} onClick={() => setEdit(o)}>Edit</Button><Button size="sm" variant="ghost" icon={<Trash2 className="size-3.5" />} onClick={() => setGone(o)}>Remove</Button></div>}</article>)}</div>}
      {edit && <OfficeForm o={edit} taken={list.some((x) => x.kind === "REGISTERED" && x.id !== edit.id)} onClose={() => setEdit(null)} onDone={async () => { await again(); setEdit(null); }} />}
      <Modal open={!!gone} onClose={() => setGone(null)} title="Remove this office?" footer={<><Button variant="ghost" onClick={() => setGone(null)}>Cancel</Button><Button variant="danger" loading={busy === "gone"} onClick={() => void act("gone", async () => { await post(`/company/offices/${gone!.id}/remove`); await again(); setGone(null); }, "Office removed")}>Remove</Button></>}><p className="text-sm"><b data-no-translate>{gone?.name}</b> <span>is taken off your company profile. Quotations already sent stay as they are.</span></p></Modal>
    </FormSection>
  );
}
function OfficeForm({ o, taken, onClose, onDone }: { o: Partial<Office>; taken: boolean; onClose: () => void; onDone: () => Promise<void> }) {
  const [f, setF] = useState({ ...EMPTY, ...o }); const [bad, setBad] = useState<Record<string, string>>({}); const [busy, setBusy] = useState(false); const toast = useToast();
  const set = (x: Partial<Office>) => setF((v) => ({ ...v, ...x }));
  const save = async () => {
    setBusy(true); setBad({}); const { kind, name, address, country, state, city, postal, phone, timeZone } = f; const b = { kind, name, address, country: country || null, state: state || null, city: city || null, postal: postal || null, phone: phone || null, timeZone: timeZone || null };
    try { await (o.id ? patch(`/company/offices/${o.id}`, b) : post("/company/offices", b)); await onDone(); toast({ tone: "ok", text: "Office saved" }); } catch (e) { setBad(Object.fromEntries((e instanceof ApiError ? e.fields : []).map((x) => [x.path, x.message]))); toast({ tone: "bad", text: errorText(e) }); setBusy(false); }
  };
  return (
    <Modal open wide icon={MapPin} onClose={onClose} title={o.id ? "Change office" : "Add office"} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={save}>Save</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Kind of office" error={bad.kind}><Select value={f.kind} onChange={(e) => set({ kind: e.target.value as Office["kind"] })}>{Object.entries(OFFICE_KINDS).filter(([k]) => k !== "REGISTERED" || !taken).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="Name" required error={bad.name}><Input maxLength={120} value={f.name} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="Address" required className="sm:col-span-2" error={bad.address}><Textarea className="min-h-20!" maxLength={400} value={f.address} onChange={(e) => set({ address: e.target.value })} /></Field>
        <Field label="Country" error={bad.country}><Picker options={COUNTRY_OPTIONS} label="Country" value={f.country ? [f.country] : []} onChange={(v) => set({ country: v[0] ?? null, state: null, city: null })} /></Field>
        <Field label="State"><PlaceOne list="states" label="State" country={f.country ?? undefined} value={f.state ?? ""} onChange={(v) => set(v as Partial<Office>)} /></Field>
        <Field label="City"><PlaceOne list="cities" label="City" country={f.country ?? undefined} state={f.state ?? undefined} value={f.city ?? ""} onChange={(v) => set(v as Partial<Office>)} /></Field>
        <Field label="Postal code" error={bad.postal}><Input maxLength={20} value={f.postal ?? ""} onChange={(e) => set({ postal: e.target.value })} /></Field>
        <Field label="Phone" error={bad.phone}><PhoneInput value={f.phone ?? ""} country={f.country} onChange={(v) => set({ phone: v })} /></Field>
        <Field label="Time zone" error={bad.timeZone}><MasterOne list="timeZones" label="Time zone" country={f.country ?? undefined} value={f.timeZone ?? ""} onChange={(v) => set({ timeZone: v })} /></Field>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ papers
interface Paper { id: string; kind: string; title: string; note: string | null; expiresAt: string | null; createdAt: string; by: string | null; file: { id: string; name: string; size: number } | null }
export function Papers({ canEdit }: { canEdit: boolean }) {
  const { data, mutate } = useApi<Paper[]>("/company/files"); const [add, setAdd] = useState<File | null>(null); const [gone, setGone] = useState<Paper | null>(null); const { act, busy } = useAct();
  return (
    <FormSection title="Company documents" text="Certificates, tax papers, insurance and agreements. Only people with access to Company Setup see them." icon={FileText} tone="rules" cols={1}>
      {canEdit && <DropZone small tone="#2f5bff" title="Add a document" text="PDF, picture or Office file, up to 8 MB" label="Add a company document" onFiles={(x) => setAdd(x[0])} />}
      {!data ? <Skeleton className="h-16" /> : !data.length ? <p className="text-sm muted">No documents yet.</p> : <ul className="grid gap-2 lg:grid-cols-2">{data.map((r) => { const over = !!r.expiresAt && r.expiresAt.slice(0, 10) < dayOf(new Date()); return (
        <li key={r.id} className="co-card flex items-center gap-3 p-3"><span className="co-ic"><FileText className="size-5" /></span><div className="min-w-0 flex-1"><div className="font-semibold break-words" data-no-translate>{r.title}</div><div className="text-xs muted"><span>{r.kind}</span>{r.file && <span data-no-translate> · {fmtSize(r.file.size)}</span>}{r.by && <span data-no-translate> · {r.by}</span>}</div>{r.expiresAt && <div className={cx("text-xs font-semibold", over ? "text-(--bad)" : "muted")}><span>{over ? "Expired on" : "Valid until"}</span> <span data-no-translate>{fmtDate(r.expiresAt)}</span></div>}</div>
          {r.file && <a href={fileUrl(r.file.id)} className="rounded-lg border px-2.5 py-1.5 text-xs font-bold hover:border-(--accent)">Download</a>}{canEdit && <button type="button" aria-label={`Remove ${r.title}`} onClick={() => setGone(r)} className="rounded-lg p-2 text-(--bad) hover:bg-(--surface-2)"><Trash2 className="size-4" /></button>}</li>); })}</ul>}
      {add && <PaperForm file={add} onClose={() => setAdd(null)} onDone={async () => { await mutate(); setAdd(null); }} />}
      <Modal open={!!gone} onClose={() => setGone(null)} title="Remove this document?" footer={<><Button variant="ghost" onClick={() => setGone(null)}>Cancel</Button><Button variant="danger" loading={busy === "gone"} onClick={() => void act("gone", async () => { await post(`/company/files/${gone!.id}/remove`); await mutate(); setGone(null); }, "Document removed")}>Remove</Button></>}><p className="text-sm"><b data-no-translate>{gone?.title}</b> <span>is deleted for good and frees its storage. The history keeps its name.</span></p></Modal>
    </FormSection>
  );
}
function PaperForm({ file, onClose, onDone }: { file: File; onClose: () => void; onDone: () => Promise<void> }) {
  const [f, setF] = useState({ kind: COMPANY_FILE_KINDS[0] as string, title: file.name.replace(/\.[^.]+$/, ""), note: "", expiresAt: "" }); const { act, busy } = useAct();
  return <Modal open icon={FileText} onClose={onClose} title="Add a document" text={`${file.name} · ${fmtSize(file.size)}`} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={!!busy} disabled={f.title.trim().length < 2} onClick={() => void act("add", async () => { if (file.size > 8 * 1048576) throw new Error("The file is larger than 8 MB"); await post("/company/files", { ...f, expiresAt: f.expiresAt || null, name: file.name, mime: file.type || "application/octet-stream", dataBase64: await toBase64(file) }); await onDone(); }, "Document added")}>Add</Button></>}>
    <div className="grid gap-4 sm:grid-cols-2"><Field label="Kind of document"><Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{COMPANY_FILE_KINDS.map((k) => <option key={k}>{k}</option>)}</Select></Field><Field label="Valid until" optional><Input type="date" value={f.expiresAt} onChange={(e) => setF({ ...f, expiresAt: e.target.value })} /></Field><Field label="Title" required className="sm:col-span-2"><Input maxLength={160} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field><Field label="Note" optional className="sm:col-span-2"><Input maxLength={500} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field></div></Modal>;
}

// ------------------------------------------------------------------ regional settings
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]; const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const REGIONAL_KEYS = ["country", "timeZone", "currency", "dateFormat", "timeFormat", "numberFormat", "weekStart", "dialCode", "language", "financialYearStart", "workingDays", "start", "end", "holidays"] as const;
export const forServer = <T extends object, K extends keyof T>(o: T, keys: readonly K[]) => Object.fromEntries(keys.map((k) => [k, o[k]])) as Pick<T, K>;
export type RegionalDraft = Pick<Regional, (typeof REGIONAL_KEYS)[number]>;
/** Server values without the read-only ones; before the first save the usual choices of the country are offered. */
export function regionalStart(r: Regional): RegionalDraft {
  const v = forServer(r, REGIONAL_KEYS); if (r.configured) return v;
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone.replace("Calcutta", "Kolkata"); if (!v.timeZone) v.timeZone = here; if (!r.country) return v;
  const s = regionalSuggestion(r.country); return s ? { ...v, dateFormat: s.dateFormat, timeFormat: s.timeFormat, numberFormat: s.numberFormat, weekStart: s.weekStart, dialCode: s.dialCode } : v;
}
export function RegionalFields({ f, canEdit, taxes }: { f: Draft<RegionalDraft>; canEdit: boolean; taxes: Regional["taxes"] }) {
  const v = f.value; const off = !canEdit; const [now, setNow] = useState(() => new Date()); const [day, setDay] = useState(""); useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t); }, []);
  const s = v.country ? regionalSuggestion(v.country) : null; const fits = s && (["currency", "dateFormat", "timeFormat", "numberFormat", "weekStart", "dialCode", "workingDays", "financialYearStart"] as const).every((k) => JSON.stringify(s[k]) === JSON.stringify(v[k]));
  const zone = isTimeZone(v.timeZone) ? v.timeZone : "UTC"; const fmt = { timeZone: zone, dateFormat: v.dateFormat as DateFormat, timeFormat: v.timeFormat }; const money = (() => { try { return new Intl.NumberFormat(v.numberFormat as NumberFormat, { style: "currency", currency: v.currency }).format(1234567.89); } catch { return ""; } })();
  return (
    <div className="space-y-5">
      <div className="co-hero grid items-center gap-4 p-5 sm:grid-cols-4"><div className="sm:col-span-2"><div className="text-xs muted">Now in your workspace</div><div className="mt-1 text-3xl font-black tabular-nums" data-no-translate>{formatTimeIn(now, fmt)}</div><div className="text-sm muted" data-no-translate>{zone.replace(/_/g, " ")} · {zoneOffset(zone, now)}</div></div><div><div className="text-xs muted">Dates look like</div><div className="mt-1 text-lg font-bold" data-no-translate>{formatDateIn(now, fmt)}</div></div><div><div className="text-xs muted">Amounts look like</div><div className="mt-1 text-lg font-bold break-words" data-no-translate>{money}</div></div></div>
      <FormSection title="Place and money" text="Where your workspace is at home" icon={Globe2} tone="place">
        <Field label="Country" required error={f.errors.country}><Picker options={COUNTRY_OPTIONS} label="Country" clearable={false} disabled={off} value={v.country ? [v.country] : []} onChange={(x) => f.set("country", x[0] ?? "")} /></Field>
        <Field label="Time zone" required error={f.errors.timeZone} hint="Deadlines, dashboards, notices, logs and reports are shown in it"><MasterOne list="timeZones" label="Time zone" disabled={off} country={v.country || undefined} value={v.timeZone} onChange={(x) => f.set("timeZone", x)} /></Field>
        <Field label="Currency" required error={f.errors.currency} hint="New bids start with it. Existing amounts keep their currency and are never converted."><CurrencyOne disabled={off} value={v.currency} onChange={(x) => f.set("currency", x)} /></Field>
        <Field label="Country calling code" error={f.errors.dialCode}><DialPicker disabled={off} code={s?.dialCode === v.dialCode ? v.country : DIAL_CODES.find((c) => c.dial === v.dialCode)?.code ?? null} onChange={(c) => f.set("dialCode", DIAL_CODES.find((x) => x.code === c)?.dial ?? "")} /></Field>
        <Field label="Default language" error={f.errors.language} hint="For people who did not choose their own"><Select disabled={off} value={v.language} onChange={(e) => f.set("language", e.target.value)}><option value="">English</option>{LANGUAGES.filter((l) => l.code !== "en").map((l) => <option key={l.code} value={l.code}>{l.native}</option>)}</Select></Field>
        {canEdit && s && !fits && <div className="co-tint flex flex-col items-start gap-2 rounded-2xl border p-3 text-sm" style={{ "--tone": "#2f5bff" } as React.CSSProperties}><span>We know the usual formats, week and financial year of this country.</span><Button size="sm" variant="soft" onClick={() => (Object.keys(s) as (keyof typeof s)[]).forEach((k) => f.set(k, s[k] as never))}>Use the usual settings</Button></div>}
      </FormSection>
      <FormSection title="Dates and numbers" icon={Hash} tone="skills" cols={4}>
        <Field label="Date format"><Select disabled={off} value={v.dateFormat} onChange={(e) => f.set("dateFormat", e.target.value)}>{DATE_FORMATS.map((d) => <option key={d} value={d}>{`${formatDateIn(now, { timeZone: zone, dateFormat: d })}  (${d})`}</option>)}</Select></Field>
        <Field label="Time format"><Select disabled={off} value={v.timeFormat} onChange={(e) => f.set("timeFormat", e.target.value as "12" | "24")}><option value="24">24 hours (15:30)</option><option value="12">12 hours (3:30 PM)</option></Select></Field>
        <Field label="Number format"><Select disabled={off} value={v.numberFormat} onChange={(e) => f.set("numberFormat", e.target.value)}>{NUMBER_FORMATS.map((n) => <option key={n.key} value={n.key}>{n.sample}</option>)}</Select></Field>
        <Field label="First day of the week"><Select disabled={off} value={String(v.weekStart)} onChange={(e) => f.set("weekStart", Number(e.target.value))}>{DAY_NAMES.map((d, i) => <option key={d} value={i}>{d}</option>)}</Select></Field>
      </FormSection>
      <FormSection title="Working time" text="Used for turnaround times, scheduled e-mails and deadlines" icon={Clock3} tone="time" cols={3}>
        <Field label="Working days" error={f.errors.workingDays} className="sm:col-span-2 lg:col-span-3"><div className="flex flex-wrap gap-1.5">{DAY_NAMES.map((d, i) => ({ d, i })).sort((a, b) => ((a.i - v.weekStart + 7) % 7) - ((b.i - v.weekStart + 7) % 7)).map(({ d, i }) => { const on = v.workingDays.includes(i); return <button key={d} type="button" disabled={off} aria-pressed={on} onClick={(e) => { e.preventDefault(); f.set("workingDays", on ? v.workingDays.filter((x) => x !== i) : [...v.workingDays, i].sort()); }} className="co-tab">{d}</button>; })}</div></Field>
        <Field label="Work starts" error={f.errors.start}><Input disabled={off} type="time" value={v.start} onChange={(e) => f.set("start", e.target.value)} /></Field>
        <Field label="Work ends" error={f.errors.end}><Input disabled={off} type="time" value={v.end} onChange={(e) => f.set("end", e.target.value)} /></Field>
        <Field label="Financial year starts in" hint="Used by analytics and reports"><Select disabled={off} value={String(v.financialYearStart)} onChange={(e) => f.set("financialYearStart", Number(e.target.value))}>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</Select></Field>
        <div className="sm:col-span-2 lg:col-span-3"><Field label="Holidays" error={f.errors.holidays}><div className="flex flex-wrap items-center gap-2">{v.holidays.map((h) => <span key={h} className="co-chip" style={{ "--tone": "#ea580c" } as React.CSSProperties}><CalendarDays className="size-3" /><span data-no-translate>{formatDateIn(new Date(h), { ...fmt, timeZone: "UTC" })}</span>{canEdit && <button type="button" aria-label={`Remove ${h}`} onClick={(e) => { e.preventDefault(); f.set("holidays", v.holidays.filter((x) => x !== h)); }}><Trash2 className="size-3" /></button>}</span>)}{!v.holidays.length && <span className="text-sm muted">None yet</span>}</div></Field>
          {canEdit && <div className="mt-2 flex max-w-xs gap-2"><Input type="date" aria-label="New holiday" value={day} onChange={(e) => setDay(e.target.value)} /><Button variant="soft" disabled={!day || v.holidays.includes(day)} onClick={() => { f.set("holidays", [...v.holidays, day].sort()); setDay(""); }}>Add</Button></div>}</div>
      </FormSection>
      <FormSection title="Taxes" text="Shown on quotations" icon={Landmark} tone="money" cols={1}><div className="flex flex-wrap items-center gap-2 text-sm">{taxes.length ? taxes.map((t, i) => <span key={i} className="co-chip" style={{ "--tone": "#15803d" } as React.CSSProperties} data-no-translate>{[t.name, t.percent !== undefined ? `${t.percent}%` : ""].filter(Boolean).join(" ")}</span>) : <span className="muted">No standard tax set.</span>}<a href="/app/settings/bidding" className="font-bold text-(--accent)">Change in Bidding rules</a></div></FormSection>
    </div>
  );
}

// ------------------------------------------------------------------ workspace preferences
export interface Prefs { startPage: { super: string; admin: string; member: string }; uploads: { maxMb: number; kinds: string[] }; companyNotices: { email: boolean; admins: boolean }; now: { displayName: string; accent: string | null; secondary: string | null; theme: string; retentionDays: number | null; quoteValidityDays: number | null; minMarginPercent: number | null; maxDiscountPercent: number | null; mailbox: boolean } }
export type PrefsDraft = Omit<Prefs, "now">;
const START: [string, string][] = [["home", "Main dashboard"], ["company", "Company Setup"], ["bid-dashboard", "Bid Dashboard"], ["vendor-dashboard", "Vendor Dashboard"], ["pm-dashboard", "PM Dashboard"], ["bids", "All bids"], ["analytics", "Analytics"], ["my-work", "My tasks"]];
const KINDS: [string, string][] = [["documents", "PDF and text documents"], ["sheets", "Excel and CSV"], ["images", "Pictures"], ["archives", "ZIP archives"], ["other", "Other files"]];
export function PreferenceFields({ f, canEdit }: { f: Draft<PrefsDraft>; canEdit: boolean }) {
  const v = f.value; const off = !canEdit;
  return (
    <div className="space-y-5">
      <FormSection title="First page after signing in" text="Someone without access to the page starts on the main dashboard" icon={MonitorCog} tone="company">
        {([["super", "Super Admins"], ["admin", "Admins"], ["member", "Members"]] as const).map(([k, l]) => <Field key={k} label={l}><Select disabled={off} value={v.startPage[k]} onChange={(e) => f.set("startPage", { ...v.startPage, [k]: e.target.value })}>{START.map(([x, t]) => <option key={x} value={x}>{t}</option>)}</Select></Field>)}
      </FormSection>
      <FormSection title="Uploads" text="For files that people attach to bids, requests, vendors and tasks" icon={FileText} tone="skills" cols={2}>
        <Field label="Largest file" hint="SampBidx takes files up to 8 MB"><div className="flex items-center gap-3"><input type="range" min={1} max={8} disabled={off} aria-label="Largest file in MB" value={v.uploads.maxMb} onChange={(e) => f.set("uploads", { ...v.uploads, maxMb: Number(e.target.value) })} className="w-full accent-(--accent)" /><b className="w-14 shrink-0 tabular-nums" data-no-translate>{v.uploads.maxMb} MB</b></div></Field>
        <Field label="Allowed files" error={f.errors.uploads}><div className="space-y-2">{KINDS.map(([k, l]) => <ToggleRow key={k} label={l} disabled={off} checked={v.uploads.kinds.includes(k)} onChange={(on) => f.set("uploads", { ...v.uploads, kinds: on ? [...v.uploads.kinds, k] : v.uploads.kinds.filter((x) => x !== k) })} />)}</div></Field>
      </FormSection>
      <FormSection title="Notices about the company account" text="Plan, limits, payments and settings" icon={Languages} tone="people" cols={2}>
        <ToggleRow label="Send important ones by e-mail too" disabled={off} checked={v.companyNotices.email} onChange={(email) => f.set("companyNotices", { ...v.companyNotices, email })} />
        <ToggleRow label="Admins receive them as well" disabled={off} checked={v.companyNotices.admins} onChange={(admins) => f.set("companyNotices", { ...v.companyNotices, admins })} />
      </FormSection>
    </div>
  );
}
