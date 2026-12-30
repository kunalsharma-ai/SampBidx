"use client";
import { ExtraSection, useExtraFields } from "./ExtraFields";
import { PhoneInput } from "./PhoneInput";
import { useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Banknote, Building2, Globe2, Plus, Store, Trash2, Users } from "lucide-react";
import { Button, Field, FormSection, Input, Modal, Select, Textarea, errorText, useToast } from "@/components/ui";
import { patch, post } from "@/lib/api";
import { cx } from "@/lib/format";
import { MasterOne, PlaceOne, newCountry, CurrencyOne } from "./MasterPick";
import { COUNTRY_OPTIONS, One, Picker } from "./ops/bits";

export type CompanyContact = { id?: string; name: string; designation?: string | null; department?: string | null; email?: string | null; phone?: string | null; altEmail?: string | null; altPhone?: string | null; whatsapp?: string | null; location?: string | null; notes?: string | null; category?: string; status?: string; kind: string; isPrimary: boolean; defaultTo: boolean; defaultCc: boolean };
export type EditableCompany = { id: string; type: string; name: string; website: string | null; industry: string | null; entityType: string | null; companySize: string | null; state: string | null; city: string | null; timeZone: string | null; clientCategory: string | null; country: string | null; currency: string; clientGroup: string | null; countriesCovered: string[]; registeredAddress: string | null; billingAddress: string | null; taxId: string | null; paymentTerms: string | null; notes: string | null; contacts: CompanyContact[] };

/** People who left are kept in the Contact Directory and never shown in a form. */
export const activePeople = (c?: { contacts: CompanyContact[] }) => (c?.contacts ?? []).filter((x) => x.status !== "INACTIVE");

/** Adds a client or vendor, or changes one with its contacts when `company` is given. `contact` is the person to start with: an id, or "new". */
export function CompanyForm({ kind, company, contact, onClose, onSaved }: { kind: "clients" | "vendors"; company?: EditableCompany; contact?: string; onClose: () => void; onSaved: () => unknown }) {
  const toast = useToast(); const extra = useExtraFields(kind === "clients" ? "client" : "vendor", company?.id);
  const c0 = company; const blank = (first: boolean): CompanyContact => ({ name: "", email: "", designation: "", department: "", phone: "", kind: "GENERAL", isPrimary: first, defaultTo: first, defaultCc: false });
  const [f, setF] = useState({ type: c0?.type ?? (kind === "clients" ? "CLIENT" : "VENDOR"), name: c0?.name ?? "", website: c0?.website ?? "", industry: c0?.industry ?? "", entityType: c0?.entityType ?? "", companySize: c0?.companySize ?? "", clientCategory: c0?.clientCategory ?? "", state: c0?.state ?? "", city: c0?.city ?? "", timeZone: c0?.timeZone ?? "", country: c0?.country ?? "", currency: c0?.currency ?? "USD", taxId: c0?.taxId ?? "", paymentTerms: c0?.paymentTerms ?? "", registeredAddress: c0?.registeredAddress ?? "", billingAddress: c0?.billingAddress ?? "", notes: c0?.notes ?? "", clientGroup: c0?.clientGroup ?? "", countriesCovered: (c0?.countriesCovered ?? []).join(",") });
  const [contacts, setContacts] = useState<CompanyContact[]>(() => (c0 ? [...activePeople(c0), ...(contact === "new" || !activePeople(c0).length ? [blank(!activePeople(c0).length)] : [])] : [blank(true)]));
  const start = contact === "new" ? contacts.length - 1 : contacts.findIndex((x) => x.id === contact); const [first] = useState(start);
  const set = (i: number, p: Partial<CompanyContact>) => setContacts(contacts.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const [dups, setDups] = useState<{ code: string; name: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const s = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  async function save(confirmDuplicate = false) {
    setBusy(true);
    try {
      const people = contacts.filter((c) => c.name.trim()).map((c) => ({ ...c, email: c.email || null, phone: c.phone || null, designation: c.designation || null, department: c.department || null }));
      if (people.length && !people.some((c) => c.isPrimary)) people[0].isPrimary = true;
      const body = {
        ...f, country: f.country || null, website: f.website || null, industry: f.industry || null, entityType: f.entityType || null, companySize: f.companySize || null, clientCategory: f.clientCategory || null, state: f.state || null, city: f.city || null, timeZone: f.timeZone || null, taxId: f.taxId || null, paymentTerms: f.paymentTerms || null, registeredAddress: f.registeredAddress || null, billingAddress: f.billingAddress || null, notes: f.notes || null, clientGroup: f.clientGroup || null,
        countriesCovered: f.countriesCovered.split(/[,\s]+/).filter(Boolean).map((x) => x.toUpperCase()), contacts: people, confirmDuplicate, ...extra.body,
      };
      // Only people taken off here are removed, so that somebody a colleague added in the meantime stays.
      if (c0) await patch(`/companies/${c0.id}`, { ...body, removedContactIds: activePeople(c0).filter((x) => !people.some((y) => y.id === x.id)).map((x) => x.id) }); else await post("/companies", body);
      toast({ tone: "ok", text: c0 ? "Changes saved" : `${f.name} added` }); await onSaved();
    } catch (e) {
      const body = (e as { body?: { duplicates?: { code: string; name: string }[] } }).body;
      if (body?.duplicates) setDups(body.duplicates); else toast({ tone: "bad", text: errorText(e) });
    }
    setBusy(false);
  }
  const shown = useRef(false); const nameless = contacts.some((x) => !x.name.trim() && (x.id || x.email || x.phone || x.designation || x.department));
  return (
    <Modal open onClose={onClose} wide icon={kind === "clients" ? Building2 : Store} text="Fields with a star are needed. Everything else can follow later." title={c0 ? (kind === "clients" ? "Edit client" : "Edit vendor") : kind === "clients" ? "New client" : "New vendor"} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button>{dups ? <Button variant="danger" loading={busy} onClick={() => save(true)}>It is different, save anyway</Button> : <Button loading={busy} disabled={f.name.trim().length < 2 || nameless} onClick={() => save()}>{c0 ? "Save changes" : "Save"}</Button>}</>}>
      {dups && <div className="mb-4 rounded-xl border border-(--warn) bg-[color-mix(in_oklab,var(--warn)_10%,transparent)] p-3 text-sm">This may already exist: {dups.map((d) => `${d.code} ${d.name}`).join(", ")}. Check before you save a second copy.</div>}
      <div className="space-y-5">
      <FormSection title="Company" text="Who they are and what they do" icon={Building2} tone="company">
        <Field required label="Company name" className="sm:col-span-2"><Input value={f.name} maxLength={200} placeholder="Example Insights Ltd" onChange={(e) => { setDups(null); setF({ ...f, name: e.target.value }); }} /></Field>
        <Field label="Relationship"><Select value={f.type} onChange={s("type")}>{kind === "clients" ? <><option value="CLIENT">Client</option><option value="PROSPECT">Prospect</option><option value="PARTNER">Partner</option><option value="BOTH">Client and vendor</option></> : <><option value="VENDOR">Vendor</option><option value="BOTH">Client and vendor</option></>}</Select></Field>
        <Field label="Website"><Input value={f.website} inputMode="url" onChange={s("website")} placeholder="example.com" /></Field>
        <Field label="Industry"><MasterOne list="industries" label="Industry" value={f.industry} onChange={(v) => setF({ ...f, industry: v })} /></Field>
        <Field label="Business category"><MasterOne list="businessCategories" label="Business category" value={f.clientCategory} onChange={(v) => setF({ ...f, clientCategory: v })} /></Field>
        <Field label="Company type"><MasterOne list="companyTypes" label="Company type" value={f.entityType} onChange={(v) => setF({ ...f, entityType: v })} /></Field>
        <Field label="Company size"><MasterOne list="companySizes" label="Company size" value={f.companySize} onChange={(v) => setF({ ...f, companySize: v })} /></Field>
      </FormSection>
      <FormSection title="Place" text="Choose the city first if you like. The rest follows." icon={Globe2} tone="place">
        <Field label="Country"><One label="Country" options={COUNTRY_OPTIONS} value={f.country} onChange={(v) => setF({ ...f, ...newCountry(v) })} /></Field>
        <Field label="State or province"><PlaceOne list="states" label="State or province" country={f.country} value={f.state} onChange={(v) => setF({ ...f, ...v })} /></Field>
        <Field label="City"><PlaceOne list="cities" label="City" country={f.country} state={f.state} value={f.city} onChange={(v) => setF({ ...f, ...v })} /></Field>
        <Field label="Time zone"><MasterOne list="timeZones" label="Time zone" country={f.country} value={f.timeZone} onChange={(v) => setF({ ...f, timeZone: v })} /></Field>
        {kind === "vendors" && <Field label="Countries covered" className="sm:col-span-2"><Picker multiple label="Countries covered" options={COUNTRY_OPTIONS} value={f.countriesCovered.split(/[,\s]+/).filter(Boolean)} onChange={(v) => setF({ ...f, countriesCovered: v.join(",") })} /></Field>}
        <Field label="Registered address" className="sm:col-span-full"><Textarea className="min-h-16" value={f.registeredAddress} onChange={s("registeredAddress")} /></Field>
        <Field label="Billing address" className="sm:col-span-full"><Textarea className="min-h-16" value={f.billingAddress} onChange={s("billingAddress")} /></Field>
      </FormSection>
      <FormSection title="Commercial" text="Used in quotations and orders" icon={Banknote} tone="money">
        <Field label="Currency"><CurrencyOne value={f.currency} onChange={(v) => setF({ ...f, currency: v })} /></Field>
        <Field label="Payment terms"><MasterOne list="paymentTerms" label="Payment terms" value={f.paymentTerms} onChange={(v) => setF({ ...f, paymentTerms: v })} /></Field>
        <Field label="Tax ID"><Input value={f.taxId} onChange={s("taxId")} /></Field>
        <Field label="Notes" hint="Only for your team." className="sm:col-span-full"><Textarea className="min-h-16" value={f.notes} onChange={s("notes")} /></Field>
      </FormSection>
      <ExtraSection x={extra} />
      <FormSection title="Contacts" text="The primary contact receives quotations first" icon={Users} tone="people" cols={1} aside={<Button size="sm" variant="outline" icon={<Plus className="size-3.5" />} onClick={() => setContacts([...contacts, blank(!contacts.length)])}>Add contact</Button>}>
        <AnimatePresence initial={false}>{contacts.map((c, i) => (
          <motion.div layout="position" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 24 }} transition={{ duration: 0.18 }} key={c.id ?? `new-${i}`} ref={i === first ? (el) => { if (el && !shown.current) { shown.current = true; setTimeout(() => { el.scrollIntoView({ block: "center" }); el.querySelector("input")?.focus({ preventScroll: true }); }, 60); } } : undefined} className={cx("rounded-2xl border bg-(--surface-2) p-3 sm:p-4", i === first && "border-(--accent)")}>
            <div className="mb-3 flex items-center justify-between gap-2"><label className="flex cursor-pointer items-center gap-2 text-sm font-semibold"><input type="radio" checked={c.isPrimary} onChange={() => setContacts(contacts.map((x, j) => ({ ...x, isPrimary: j === i })))} />Primary contact</label><button type="button" aria-label="Remove contact" title="Remove contact" className="rounded-lg p-1.5 muted hover:bg-(--surface) hover:text-(--bad)" onClick={() => setContacts(contacts.filter((_, j) => j !== i))}><Trash2 className="size-4" /></button></div>
            <div className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Field required label="Name" error={!c.name.trim() && (c.id || c.email || c.phone || c.designation || c.department) ? "Enter a name" : undefined}><Input value={c.name} onChange={(e) => set(i, { name: e.target.value })} /></Field>
            <Field label="Email"><Input type="email" value={c.email ?? ""} onChange={(e) => set(i, { email: e.target.value })} /></Field>
            <Field label="Phone"><PhoneInput country={f.country} value={c.phone ?? ""} onChange={(phone) => set(i, { phone })} /></Field>
            <Field label="Department"><MasterOne list="departments" label="Department" industry={f.industry} value={c.department ?? ""} onChange={(v) => set(i, { department: v, ...(v !== (c.department ?? "") && { designation: "" }) })} /></Field>
            <Field label="Designation"><MasterOne list="designations" label="Designation" department={c.department ?? ""} value={c.designation ?? ""} onChange={(v) => set(i, { designation: v })} /></Field>
            </div></motion.div>
        ))}</AnimatePresence>
        {!contacts.length && <p className="text-sm muted">Nobody yet. Add the person you talk to.</p>}
        {nameless && <p className="mt-2 text-xs text-(--warn)">Enter a name for every contact, or remove the empty one.</p>}
      </FormSection>
      </div>
    </Modal>
  );
}
