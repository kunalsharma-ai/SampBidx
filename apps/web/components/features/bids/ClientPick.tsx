"use client";
import { PhoneInput } from "../PhoneInput";
import { useRef, useState } from "react";
import { ImagePlus, Pencil, Plus, Trash2, Building2, Globe2, UserRound } from "lucide-react";
import { Button, Field, Input, Modal, errorText, useToast, FormSection } from "@/components/ui";
import { canDo, canUse, useApi, useMe } from "@/lib/hooks";
import { cx } from "@/lib/format";
import { api, post, put } from "@/lib/api";
import { COUNTRY_OPTIONS, One } from "../ops/bits";
import { MasterOne, PlaceOne, newCountry, CurrencyOne } from "../MasterPick";
import { CompanyForm, type EditableCompany } from "../CompanyForm";
import { ContactDialog } from "../contacts/ContactDialog";
import { LogoUpload, smallLogo } from "../quote/LogoUpload";

export type Contact = { id: string; name: string; designation: string | null; department?: string | null; email: string | null; phone: string | null; isPrimary: boolean; altEmail?: string | null; category?: string; status?: string; defaultTo?: boolean; defaultCc?: boolean };
export type Client = { id: string;  country: string | null; name: string; currency: string; industry: string | null; logoUrl?: string | null; relationshipOwnerId?: string | null; contacts: Contact[] };
export type ClientValue = { clientId: string; contactId: string; contactName: string; contactEmail: string; contactPhone: string };
export type NewClientStart = { name?: string; person?: string; email?: string; phone?: string };
const mainContact = (c: Client) => { const now = c.contacts.filter((x) => x.status !== "INACTIVE"); return now.find((x) => x.isPrimary) ?? now[0]; };
export const fromContact = (x?: Contact) => ({ contactId: x?.id ?? "", contactName: x?.name ?? "", contactEmail: x?.email ?? "", contactPhone: x?.phone ?? "" });

/** Company, contact person, e-mail and phone. Choosing the first two fills the rest; "+" adds what is missing without leaving the form. */
export function ClientPick({ narrow, value, onChange, start, onClient, disabled, mailError }: { /** Why the address in the form cannot be used */ mailError?: string; value: ClientValue; onChange: (v: ClientValue) => void; start?: NewClientStart; onClient?: (c: Client) => void; disabled?: boolean; narrow?: boolean }) {
  const { data: me } = useMe(); const [dlg, setDlg] = useState<"client" | "contact" | null>(null); const toast = useToast();
  const { data: all, mutate: again } = useApi<{ id: string; name: string; code: string }[]>("/companies?kind=clients");
  const { data: c, mutate } = useApi<Client>(value.clientId ? `/bid-form/clients/${value.clientId}` : null, { keepPreviousData: false });
  const add = canDo(me, "bids", "create") && canUse(me, "clients") && !disabled; const addPerson = add && canDo(me, "client_contacts", "create");
  const take = (x: Client) => { onChange({ clientId: x.id, ...fromContact(mainContact(x)) }); onClient?.(x); };
  const choose = async (id: string) => {
    if (!id) { onChange({ clientId: "", ...fromContact() }); return; }
    onChange({ clientId: id, ...fromContact() });
    try { take(await api<Client>(`/bid-form/clients/${id}`)); } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
  };
  const [edit, setEdit] = useState<EditableCompany | null>(null); const mayEdit = add && canDo(me, "clients", "edit") && !!value.clientId;
  const openEdit = async () => { try { setEdit(await api<EditableCompany>(`/companies/${value.clientId}`)); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  /** The person on the bid keeps their place; new e-mail and phone come along. Somebody who was removed is replaced by the main contact. */
  const edited = async () => { const x = await api<Client>(`/bid-form/clients/${value.clientId}`); void mutate(x, { revalidate: false }); void again(); const was = value.contactId || c?.contacts.find((y) => y.name === value.contactName)?.id; onChange({ clientId: x.id, ...fromContact(x.contacts.find((y) => y.id === was) ?? mainContact(x)) }); setEdit(null); };
  const plus = (label: string, on: () => void, off = false, may = add) => may && <Button type="button" variant="soft" className="shrink-0 px-3!" aria-label={label} title={label} disabled={off} icon={<Plus className="size-4" />} onClick={(e) => { e.preventDefault(); on(); }} />;
  return (
    <>
      <div className={cx("grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2", !narrow && "xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1.25fr)]")}>
        <Field required label="Company name"><div className="flex gap-1.5"><One className="min-w-0 flex-1" label="Company name" disabled={disabled} placeholder="Choose a client" options={(all ?? []).map((x) => ({ value: x.id, label: x.name, hint: x.code }))} value={value.clientId} onChange={(v) => void choose(v)} />{mayEdit && <Button type="button" variant="soft" className="shrink-0 px-3!" aria-label="Edit client and contacts" title="Edit client and contacts" icon={<Pencil className="size-4" />} onClick={(e) => { e.preventDefault(); void openEdit(); }} />}{plus("Add a new client", () => setDlg("client"))}</div></Field>
        <Field label="Contact person"><div className="flex gap-1.5"><One className="min-w-0 flex-1" label="Contact person" disabled={disabled || !value.clientId} placeholder={value.clientId ? value.contactName || "Choose a contact" : "Choose the company first"} options={(c?.contacts ?? []).map((x) => ({ value: x.id, label: x.name, hint: x.status === "INACTIVE" ? "Inactive" : x.designation ?? undefined }))} value={value.contactId || (c?.contacts ?? []).find((x) => !!x.email && x.email.toLowerCase() === value.contactEmail.toLowerCase() && x.name === value.contactName)?.id || ""} onChange={(id) => onChange({ ...value, ...fromContact(c?.contacts.find((x) => x.id === id)) })} />{plus("Add a new contact person", () => setDlg("contact"), !value.clientId, addPerson)}</div></Field>
        <Field label="E-mail" error={mailError}><Input type="email" invalid={!!mailError} disabled={disabled} value={value.contactEmail} onChange={(e) => onChange({ ...value, contactEmail: e.target.value })} placeholder="Filled in from the contact" /></Field>
        <Field label="Phone"><PhoneInput country={c?.country} disabled={disabled} value={value.contactPhone} onChange={(contactPhone) => onChange({ ...value, contactPhone })} placeholder="Filled in from the contact" /></Field>
      </div>
      {c && value.clientId === c.id && (add || c.logoUrl) && <div className="mt-4"><LogoUpload row label="Client logo, shown on the right of the quotation" name={c.name} value={c.logoUrl} company={c.id} path={`/bid-form/clients/${c.id}/logo`} canEdit={add && (!c.logoUrl || canDo(me, "clients", "edit"))} onSaved={(logoUrl) => void mutate({ ...c, logoUrl: logoUrl || null }, { revalidate: false })} /></div>}
      {edit && <CompanyForm kind="clients" company={edit} onClose={() => setEdit(null)} onSaved={edited} />}
      {dlg === "client" && <AddClient start={start} people={addPerson} onClose={() => setDlg(null)} onDone={(x) => { setDlg(null); void again(); take(x); }} />}
      {dlg === "contact" && c && <ContactDialog client={c} people={c.contacts} mayManage={canDo(me, "client_contacts", "manage")} onClose={() => setDlg(null)}
        start={start?.email && c.contacts.some((x) => x.email?.toLowerCase() === start.email?.toLowerCase()) ? undefined : { name: start?.person, email: start?.email, phone: start?.phone }}
        onSave={async (b) => { const r = await post<{ contactId: string; client: Client }>(`/bid-form/clients/${c.id}/contacts`, b); setDlg(null); void mutate(r.client, { revalidate: false }); toast({ tone: "ok", text: "Contact person added" }); onChange({ ...value, ...fromContact(r.client.contacts.find((y) => y.id === r.contactId)) }); }}
        onBidOnly={(b) => { setDlg(null); onChange({ ...value, contactId: "", contactName: b.name, contactEmail: b.email ?? "", contactPhone: b.phone ?? "" }); }}
        onExisting={(x) => { setDlg(null); onChange({ ...value, ...fromContact(c.contacts.find((y) => y.id === x.id)) }); }} />}
    </>
  );
}

const useContactFields = (start?: NewClientStart, country?: string | null, industry?: string | null) => {
  const [f, setF] = useState({ name: start?.person ?? "", designation: "", department: "", email: start?.email ?? "", phone: start?.phone ?? "" });
  const body = () => ({ ...f, designation: f.designation || null, department: f.department || null, email: f.email || null, phone: f.phone || null });
  const view = () => <><Field label="Contact person"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field><Field label="Department"><MasterOne list="departments" label="Department" industry={industry ?? ""} value={f.department} onChange={(v) => setF({ ...f, department: v, ...(v !== f.department && { designation: "" }) })} /></Field><Field label="Designation"><MasterOne list="designations" label="Designation" department={f.department} value={f.designation} onChange={(v) => setF({ ...f, designation: v })} /></Field><Field label="E-mail"><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field><Field label="Phone"><PhoneInput country={country} value={f.phone} onChange={(phone) => setF({ ...f, phone })} /></Field></>;
  return { f, body, view };
};

function AddClient({ start, people, onClose, onDone }: { start?: NewClientStart; /** This person may add contacts */ people: boolean; onClose: () => void; onDone: (c: Client) => void }) {
  const toast = useToast(); const [f, setF] = useState({ name: start?.name ?? "", website: "", industry: "", clientCategory: "", entityType: "", companySize: "", state: "", city: "", timeZone: "", country: "", currency: "USD" }); const p = useContactFields(start, f.country, f.industry); const [logo, setLogo] = useState(""); const file = useRef<HTMLInputElement>(null); const [busy, setBusy] = useState(false); const [dups, setDups] = useState<{ code: string; name: string }[] | null>(null);
  const save = async (confirmDuplicate = false) => {
    setBusy(true);
    try { const made = await post<Client>("/bid-form/clients", { name: f.name, website: f.website.trim() || null, industry: f.industry || null, clientCategory: f.clientCategory || null, entityType: f.entityType || null, companySize: f.companySize || null, state: f.state || null, city: f.city || null, timeZone: f.timeZone || null, country: f.country || null, currency: f.currency, contact: people && p.f.name.trim() ? p.body() : null, confirmDuplicate });
      // The client is saved by now, so a logo that fails must not bring the form back.
      if (logo) try { made.logoUrl = (await put<{ logoUrl: string | null }>(`/bid-form/clients/${made.id}/logo`, { dataBase64: logo })).logoUrl; } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
      toast({ tone: "ok", text: "Client added" }); onDone(made); }
    catch (e) { const d = (e as { body?: { duplicates?: { code: string; name: string }[] } }).body?.duplicates; if (d) setDups(d); else toast({ tone: "bad", text: errorText(e) }); setBusy(false); }
  };
  return (
    <Modal open wide onClose={onClose} icon={Building2} title="New client" text="Saved in your Clients list, so it is there for the next bid too." footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={f.name.trim().length < 2} loading={busy} onClick={() => save(!!dups)}>{dups ? "It is different, save anyway" : "Add client"}</Button></>}>
      <div className="space-y-4">
        {dups && <div role="alert" className="rounded-xl border border-(--warn) p-3 text-sm"><span>This client may already exist:</span> <b data-no-translate>{dups.map((d) => `${d.name} (${d.code})`).join(", ")}</b></div>}
        <FormSection title="Company" icon={Building2} tone="company">
        <Field required label="Company name" className="sm:col-span-2 lg:col-span-1"><Input autoFocus value={f.name} onChange={(e) => { setDups(null); setF({ ...f, name: e.target.value }); }} /></Field>
          <Field label="Website"><Input value={f.website} inputMode="url" placeholder="example.com" onChange={(e) => setF({ ...f, website: e.target.value })} /></Field>
          <Field label="Industry"><MasterOne list="industries" label="Industry" value={f.industry} onChange={(v) => setF({ ...f, industry: v })} /></Field>
          <Field label="Business category"><MasterOne list="businessCategories" label="Business category" value={f.clientCategory} onChange={(v) => setF({ ...f, clientCategory: v })} /></Field>
          <Field label="Company type"><MasterOne list="companyTypes" label="Company type" value={f.entityType} onChange={(v) => setF({ ...f, entityType: v })} /></Field>
          <Field label="Company size"><MasterOne list="companySizes" label="Company size" value={f.companySize} onChange={(v) => setF({ ...f, companySize: v })} /></Field>
          <Field label="Currency"><CurrencyOne value={f.currency} onChange={(v) => setF({ ...f, currency: v })} /></Field></FormSection>
        <FormSection title="Location" text="Choose the city first if you like. The rest follows." icon={Globe2} tone="place" cols={2}>
          <Field label="Country"><One label="Country" options={COUNTRY_OPTIONS} value={f.country} onChange={(v) => setF({ ...f, ...newCountry(v) })} /></Field>
          <Field label="State or province"><PlaceOne list="states" label="State or province" country={f.country} value={f.state} onChange={(v) => setF({ ...f, ...v })} /></Field>
          <Field label="City"><PlaceOne list="cities" label="City" country={f.country} state={f.state} value={f.city} onChange={(v) => setF({ ...f, ...v })} /></Field>
          <Field label="Time zone"><MasterOne list="timeZones" label="Time zone" country={f.country} value={f.timeZone} onChange={(v) => setF({ ...f, timeZone: v })} /></Field></FormSection>
        {people && <FormSection title="Contact person" text="Optional. You can add more people later." icon={UserRound} tone="people">{p.view()}</FormSection>}
        <div className="flex items-center gap-3 rounded-xl border p-3"><div className="grid h-14 w-32 shrink-0 place-items-center rounded-lg bg-white px-2 ring-1 ring-slate-200">{logo ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={`data:image/png;base64,${logo}`} alt="" className="max-h-10 max-w-full object-contain" /> : <ImagePlus className="size-5 text-slate-400" />}</div>
          <div className="min-w-0 flex-1"><div className="text-[0.8rem] font-semibold">Client logo</div><p className="text-xs muted">Taken from the website by itself. Upload one only if you want another.</p></div>
          <Button size="sm" variant="soft" onClick={() => file.current?.click()}>{logo ? "Change logo" : "Upload logo"}</Button>{logo && <Button size="sm" variant="ghost" aria-label="Remove logo" icon={<Trash2 className="size-3.5" />} onClick={() => setLogo("")} />}
          <input ref={file} hidden type="file" aria-label="Client logo" accept="image/png,image/jpeg,image/svg+xml,image/webp" onChange={async (e) => { const x = e.target.files?.[0]; e.target.value = ""; if (!x) return; try { setLogo(await smallLogo(x)); } catch (er) { toast({ tone: "bad", text: errorText(er) }); } }} /></div>
      </div>
    </Modal>
  );
}
