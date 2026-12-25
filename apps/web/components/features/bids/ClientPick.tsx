"use client";
import { useState } from "react";
import { Plus } from "lucide-react";
import { Button, Field, Input, Modal, errorText, useToast } from "@/components/ui";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { cx } from "@/lib/format";
import { api, post } from "@/lib/api";
import { COUNTRY_OPTIONS, One, opts } from "../ops/bits";
import { MasterOne } from "../MasterPick";

export const CURRENCIES = ["USD", "EUR", "GBP", "INR", "AED", "AUD", "BRL", "CAD", "CHF", "CNY", "DKK", "HKD", "IDR", "JPY", "KRW", "MXN", "MYR", "NOK", "NZD", "PHP", "PLN", "SAR", "SEK", "SGD", "THB", "TRY", "VND", "ZAR"];
export type Contact = { id: string; name: string; designation: string | null; email: string | null; phone: string | null; isPrimary: boolean };
export type Client = { id: string; name: string; currency: string; industry: string | null; contacts: Contact[] };
export type ClientValue = { clientId: string; contactId: string; contactName: string; contactEmail: string; contactPhone: string };
export type NewClientStart = { name?: string; person?: string; email?: string; phone?: string };
const mainContact = (c: Client) => c.contacts.find((x) => x.isPrimary) ?? c.contacts[0];
export const fromContact = (x?: Contact) => ({ contactId: x?.id ?? "", contactName: x?.name ?? "", contactEmail: x?.email ?? "", contactPhone: x?.phone ?? "" });

/** Company, contact person, e-mail and phone. Choosing the first two fills the rest; "+" adds what is missing without leaving the form. */
export function ClientPick({ narrow, value, onChange, start, onClient, disabled }: { value: ClientValue; onChange: (v: ClientValue) => void; start?: NewClientStart; onClient?: (c: Client) => void; disabled?: boolean; narrow?: boolean }) {
  const { data: me } = useMe(); const [dlg, setDlg] = useState<"client" | "contact" | null>(null); const toast = useToast();
  const { data: all, mutate: again } = useApi<{ id: string; name: string; code: string }[]>("/companies?kind=clients");
  const { data: c, mutate } = useApi<Client>(value.clientId ? `/bid-form/clients/${value.clientId}` : null, { keepPreviousData: false });
  const add = canUse(me, "bids", "edit") && canUse(me, "clients") && !disabled;
  const take = (x: Client) => { onChange({ clientId: x.id, ...fromContact(mainContact(x)) }); onClient?.(x); };
  const choose = async (id: string) => {
    if (!id) { onChange({ clientId: "", ...fromContact() }); return; }
    onChange({ clientId: id, ...fromContact() });
    try { take(await api<Client>(`/bid-form/clients/${id}`)); } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
  };
  const plus = (label: string, on: () => void, off = false) => add && <Button type="button" variant="soft" className="shrink-0 px-3!" aria-label={label} title={label} disabled={off} icon={<Plus className="size-4" />} onClick={(e) => { e.preventDefault(); on(); }} />;
  return (
    <>
      <div className={cx("grid gap-4 sm:grid-cols-2", !narrow && "xl:grid-cols-4")}>
        <Field label="Company name"><div className="flex gap-1.5"><One className="min-w-0 flex-1" label="Company name" disabled={disabled} placeholder="Choose a client" options={(all ?? []).map((x) => ({ value: x.id, label: x.name, hint: x.code }))} value={value.clientId} onChange={(v) => void choose(v)} />{plus("Add a new client", () => setDlg("client"))}</div></Field>
        <Field label="Contact person"><div className="flex gap-1.5"><One className="min-w-0 flex-1" label="Contact person" disabled={disabled || !value.clientId} placeholder={value.clientId ? value.contactName || "Choose a contact" : "Choose the company first"} options={(c?.contacts ?? []).map((x) => ({ value: x.id, label: x.name, hint: x.designation ?? undefined }))} value={value.contactId || (c?.contacts ?? []).find((x) => !!x.email && x.email.toLowerCase() === value.contactEmail.toLowerCase() && x.name === value.contactName)?.id || ""} onChange={(id) => onChange({ ...value, ...fromContact(c?.contacts.find((x) => x.id === id)) })} />{plus("Add a new contact person", () => setDlg("contact"), !value.clientId)}</div></Field>
        <Field label="E-mail"><Input type="email" disabled={disabled} value={value.contactEmail} onChange={(e) => onChange({ ...value, contactEmail: e.target.value })} placeholder="Filled in from the contact" /></Field>
        <Field label="Phone"><Input type="tel" disabled={disabled} value={value.contactPhone} onChange={(e) => onChange({ ...value, contactPhone: e.target.value })} placeholder="Filled in from the contact" /></Field>
      </div>
      {dlg === "client" && <AddClient start={start} onClose={() => setDlg(null)} onDone={(x) => { setDlg(null); void again(); take(x); }} />}
      {dlg === "contact" && c && <AddContact client={c} start={start} onClose={() => setDlg(null)} onDone={(x, id) => { setDlg(null); void mutate(x, { revalidate: false }); onChange({ ...value, ...fromContact(x.contacts.find((y) => y.id === id)) }); }} />}
    </>
  );
}

const useContactFields = (start?: NewClientStart) => {
  const [f, setF] = useState({ name: start?.person ?? "", designation: "", email: start?.email ?? "", phone: start?.phone ?? "" });
  const body = () => ({ ...f, designation: f.designation || null, email: f.email || null, phone: f.phone || null });
  const view = <><Field label="Contact person"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field><Field label="Designation"><MasterOne list="designations" label="Designation" value={f.designation} onChange={(v) => setF({ ...f, designation: v })} /></Field><Field label="E-mail"><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field><Field label="Phone"><Input type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field></>;
  return { f, body, view };
};

function AddClient({ start, onClose, onDone }: { start?: NewClientStart; onClose: () => void; onDone: (c: Client) => void }) {
  const toast = useToast(); const p = useContactFields(start); const [f, setF] = useState({ name: start?.name ?? "", industry: "", country: "", currency: "USD" }); const [busy, setBusy] = useState(false); const [dups, setDups] = useState<{ code: string; name: string }[] | null>(null);
  const save = async (confirmDuplicate = false) => {
    setBusy(true);
    try { onDone(await post<Client>("/bid-form/clients", { name: f.name, industry: f.industry || null, country: f.country || null, currency: f.currency, contact: p.f.name.trim() ? p.body() : null, confirmDuplicate })); toast({ tone: "ok", text: "Client added" }); }
    catch (e) { const d = (e as { body?: { duplicates?: { code: string; name: string }[] } }).body?.duplicates; if (d) setDups(d); else toast({ tone: "bad", text: errorText(e) }); setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title="New client" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={f.name.trim().length < 2} loading={busy} onClick={() => save(!!dups)}>{dups ? "It is different, save anyway" : "Add client"}</Button></>}>
      <div className="space-y-4">
        {dups && <div role="alert" className="rounded-xl border border-(--warn) p-3 text-sm"><span>This client may already exist:</span> <b data-no-translate>{dups.map((d) => `${d.name} (${d.code})`).join(", ")}</b></div>}
        <Field label="Company name"><Input autoFocus value={f.name} onChange={(e) => { setDups(null); setF({ ...f, name: e.target.value }); }} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">{p.view}
          <Field label="Industry"><MasterOne list="industries" label="Industry" value={f.industry} onChange={(v) => setF({ ...f, industry: v })} /></Field>
          <Field label="Country"><One label="Country" options={COUNTRY_OPTIONS} value={f.country} onChange={(v) => setF({ ...f, country: v })} /></Field>
          <Field label="Currency"><One label="Currency" clearable={false} options={opts(CURRENCIES)} value={f.currency} onChange={(v) => setF({ ...f, currency: v })} /></Field></div>
        <p className="text-xs muted">The client is saved in your Clients list, so it is there for the next bid too.</p>
      </div>
    </Modal>
  );
}

function AddContact({ client, start, onClose, onDone }: { client: Client; start?: NewClientStart; onClose: () => void; onDone: (c: Client, id: string) => void }) {
  const toast = useToast(); const known = client.contacts.some((x) => x.email && x.email === start?.email); const p = useContactFields(known ? undefined : start); const [busy, setBusy] = useState(false);
  return (
    <Modal open onClose={onClose} title="New contact person" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={!p.f.name.trim()} loading={busy} onClick={async () => { setBusy(true); try { const r = await post<{ contactId: string; client: Client }>(`/bid-form/clients/${client.id}/contacts`, p.body()); toast({ tone: "ok", text: "Contact person added" }); onDone(r.client, r.contactId); } catch (e) { toast({ tone: "bad", text: errorText(e) }); setBusy(false); } }}>Add contact person</Button></>}>
      <p className="mb-4 text-sm font-semibold" data-no-translate>{client.name}</p><div className="grid gap-4 sm:grid-cols-2">{p.view}</div>
    </Modal>
  );
}
