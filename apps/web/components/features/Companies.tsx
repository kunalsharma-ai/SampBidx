"use client";
import { MasterOne } from "./MasterPick";
import { CURRENCIES } from "./bids/ClientPick";
import { COUNTRY_OPTIONS, One, Picker, opts } from "./ops/bits";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ClientRfqLink } from "./Portal";
import { useState } from "react";
import { Archive, Building2, Plus, Search, Trash2, Truck, History } from "lucide-react";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Skeleton, StatusBadge, Tabs, Textarea, errorText, useToast } from "@/components/ui";
import { SampConnectButton } from "@/components/features/SampConnect";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { post } from "@/lib/api";
import { APP } from "@/lib/routing";
import { fmtDate, fmtMoney } from "@/lib/format";
import { COUNTRIES, countryByCode } from "@sampbidx/core";
import { LogoUpload } from "./quote/LogoUpload";

type Company = { id: string; code: string; type: string; name: string; website: string | null; industry: string | null; country: string | null; currency: string; clientGroup: string | null; countriesCovered: string[]; qualityScore: number | null; contactCount: number; bidCount: number };
type Contact = { id?: string; name: string; designation?: string | null; email?: string | null; phone?: string | null; kind: string; isPrimary: boolean; defaultTo: boolean; defaultCc: boolean };
type Detail = Company & { logoUrl: string | null; contacts: Contact[]; registeredAddress: string | null; billingAddress: string | null; taxId: string | null; paymentTerms: string | null; notes: string | null; riskLevel: string | null; deliveryScore: number | null;
  bids: { id: string; ref: string; title: string; status: string; currency: string; quotedValue: string | null; createdAt: string }[]; rfqs: { id: string; ref: string; title: string; status: string; createdAt: string }[] };

export function CompaniesPanel({ base }: { base: string }) {
  const { data: me } = useMe();
  const canClients = canUse(me, "clients"), canVendors = canUse(me, "vendors");
  const [kind, setKind] = useState<"clients" | "vendors">(canClients ? "clients" : "vendors");
  const [q, setQ] = useState("");
  const { data, mutate, isLoading } = useApi<Company[]>(`/companies?kind=${kind}${q ? `&q=${encodeURIComponent(q)}` : ""}`);
  const [creating, setCreating] = useState(false);
  // The Onboarding Hub links to a company with ?open=<id>
  const [open, setOpen] = useState<string | null>(useSearchParams().get("open"));
  const canEdit = canUse(me, kind, "edit");
  return (
    <div>
      <PageHeader title={canClients && canVendors ? "Clients and vendors" : canClients ? "Clients" : "Vendors"} subtitle="Shared directory for your whole organisation, with duplicate checks." actions={canEdit && <Button icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>{kind === "clients" ? "New client" : "New vendor"}</Button>} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        {canClients && canVendors && <Tabs value={kind} onChange={setKind} tabs={[{ key: "clients", label: "Clients" }, { key: "vendors", label: "Vendors" }]} />}
        <div className="card flex flex-1 items-center gap-2 px-3 py-2"><Search className="size-4 muted" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, code or website" className="flex-1 bg-transparent text-sm outline-none" aria-label="Search companies" /></div>
      </div>
      {isLoading && !data ? <div className="grid gap-4 md:grid-cols-3">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-32" />)}</div> : !data?.length ? (
        <div className="card"><Empty icon={kind === "clients" ? <Building2 className="size-7" /> : <Truck className="size-7" />} title={kind === "clients" ? "No clients yet" : "No vendors yet"} text="Add the companies you send quotations to or buy sample from." action={canEdit && <Button onClick={() => setCreating(true)}>Add the first one</Button>} /></div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {data.map((c) => (
            <button key={c.id} onClick={() => setOpen(c.id)} className="card group p-5 text-left transition hover:-translate-y-0.5">
              <div className="flex items-start gap-3">
                <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-[linear-gradient(135deg,var(--accent),var(--accent-2))] text-lg font-extrabold text-(--accent-ink)">{c.name[0]}</div>
                <div className="min-w-0 flex-1"><div className="truncate font-bold">{c.name}</div><div className="text-xs muted">{c.code} · {c.country ? countryByCode(c.country)?.name ?? c.country : "No country"}{c.industry ? ` · ${c.industry}` : ""}</div></div>
                {c.type !== "CLIENT" && c.type !== "VENDOR" && <Badge>{c.type.toLowerCase()}</Badge>}
              </div>
              <div className="mt-4 flex gap-4 text-xs muted"><span><b className="text-(--text)">{c.contactCount}</b> contacts</span><span><b className="text-(--text)">{c.bidCount}</b> bids</span><span>{c.currency}</span>{c.countriesCovered.length > 0 && <span>{c.countriesCovered.length} countries</span>}</div>
            </button>
          ))}
        </div>
      )}
      {creating && <CompanyForm kind={kind} onClose={() => setCreating(false)} onSaved={() => { setCreating(false); mutate(); }} />}
      {open && <CompanyDetail id={open} base={base} onClose={() => setOpen(null)} onChanged={() => mutate()} />}
    </div>
  );
}

function CompanyForm({ kind, onClose, onSaved }: { kind: "clients" | "vendors"; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ type: kind === "clients" ? "CLIENT" : "VENDOR", name: "", website: "", industry: "", country: "", currency: "USD", taxId: "", paymentTerms: "", billingAddress: "", notes: "", clientGroup: "", countriesCovered: "" });
  const [contacts, setContacts] = useState<Contact[]>([{ name: "", email: "", designation: "", phone: "", kind: "GENERAL", isPrimary: true, defaultTo: true, defaultCc: false }]);
  const [dups, setDups] = useState<{ code: string; name: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const s = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  async function save(confirmDuplicate = false) {
    setBusy(true);
    try {
      await post("/companies", {
        ...f, country: f.country || null, website: f.website || null, industry: f.industry || null, taxId: f.taxId || null, paymentTerms: f.paymentTerms || null, billingAddress: f.billingAddress || null, notes: f.notes || null, clientGroup: f.clientGroup || null,
        countriesCovered: f.countriesCovered.split(/[,\s]+/).filter(Boolean).map((x) => x.toUpperCase()),
        contacts: contacts.filter((c) => c.name.trim()).map((c) => ({ ...c, email: c.email || null })), confirmDuplicate,
      });
      toast({ tone: "ok", text: `${f.name} added` }); onSaved();
    } catch (e) {
      const body = (e as { body?: { duplicates?: { code: string; name: string }[] } }).body;
      if (body?.duplicates) setDups(body.duplicates); else toast({ tone: "bad", text: errorText(e) });
    }
    setBusy(false);
  }
  return (
    <Modal open onClose={onClose} wide title={kind === "clients" ? "New client" : "New vendor"} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button>{dups ? <Button variant="danger" loading={busy} onClick={() => save(true)}>It is different, save anyway</Button> : <Button loading={busy} onClick={() => save()}>Save</Button>}</>}>
      {dups && <div className="mb-4 rounded-xl border border-(--warn) bg-[color-mix(in_oklab,var(--warn)_10%,transparent)] p-3 text-sm">This may already exist: {dups.map((d) => `${d.code} ${d.name}`).join(", ")}. Check before you save a second copy.</div>}
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Company name" className="sm:col-span-2"><Input value={f.name} onChange={(e) => { setDups(null); setF({ ...f, name: e.target.value }); }} /></Field>
        <Field label="Type"><Select value={f.type} onChange={s("type")}>{kind === "clients" ? <><option value="CLIENT">Client</option><option value="PROSPECT">Prospect</option><option value="PARTNER">Partner</option><option value="BOTH">Client and vendor</option></> : <><option value="VENDOR">Vendor</option><option value="BOTH">Client and vendor</option></>}</Select></Field>
        <Field label="Website"><Input value={f.website} onChange={s("website")} placeholder="example.com" /></Field>
        <Field label="Industry"><MasterOne list="industries" label="Industry" value={f.industry} onChange={(v) => setF({ ...f, industry: v })} /></Field>
        <Field label="Country"><Select value={f.country} onChange={s("country")}><option value="">Not set</option>{COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</Select></Field>
        <Field label="Currency"><One label="Currency" clearable={false} options={opts(CURRENCIES)} value={f.currency} onChange={(v) => setF({ ...f, currency: v })} /></Field>
        <Field label="Tax ID"><Input value={f.taxId} onChange={s("taxId")} /></Field>
        <Field label="Payment terms"><Input value={f.paymentTerms} onChange={s("paymentTerms")} placeholder="Net 30" /></Field>
        {kind === "vendors" && <Field label="Countries covered" className="sm:col-span-3"><Picker multiple label="Countries covered" options={COUNTRY_OPTIONS} value={f.countriesCovered.split(/[,\s]+/).filter(Boolean)} onChange={(v) => setF({ ...f, countriesCovered: v.join(",") })} /></Field>}
        <Field label="Billing address" className="sm:col-span-3"><Textarea className="min-h-16" value={f.billingAddress} onChange={s("billingAddress")} /></Field>
      </div>
      <div className="mt-6">
        <div className="mb-2 flex items-center justify-between"><span className="text-sm font-bold">Contacts</span><Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setContacts([...contacts, { name: "", email: "", kind: "GENERAL", isPrimary: false, defaultTo: false, defaultCc: false }])}>Add contact</Button></div>
        <div className="space-y-2">{contacts.map((c, i) => (
          <div key={i} className="grid items-end gap-2 rounded-xl border p-3 sm:grid-cols-[1fr_1fr_1fr_1fr_auto_auto]">
            <Field label="Name"><Input value={c.name} onChange={(e) => setContacts(contacts.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} /></Field>
            <Field label="Email"><Input type="email" value={c.email ?? ""} onChange={(e) => setContacts(contacts.map((x, j) => (j === i ? { ...x, email: e.target.value } : x)))} /></Field>
            <Field label="Phone"><Input type="tel" value={c.phone ?? ""} onChange={(e) => setContacts(contacts.map((x, j) => (j === i ? { ...x, phone: e.target.value } : x)))} /></Field>
            <Field label="Designation"><MasterOne list="designations" label="Designation" value={c.designation ?? ""} onChange={(v) => setContacts(contacts.map((x, j) => (j === i ? { ...x, designation: v } : x)))} /></Field>
            <label className="flex items-center gap-1.5 pb-2.5 text-xs"><input type="radio" checked={c.isPrimary} onChange={() => setContacts(contacts.map((x, j) => ({ ...x, isPrimary: j === i })))} />Primary</label>
            <button aria-label="Remove contact" className="pb-2.5 muted hover:text-(--bad)" onClick={() => setContacts(contacts.filter((_, j) => j !== i))}><Trash2 className="size-4" /></button>
          </div>
        ))}</div>
      </div>
    </Modal>
  );
}

function CompanyDetail({ id, base, onClose, onChanged }: { id: string; base: string; onClose: () => void; onChanged: () => void }) {
  const { data: me } = useMe();
  const { data: c, mutate: reload } = useApi<Detail>(`/companies/${id}`);
  const toast = useToast();
  return (
    <Modal open onClose={onClose} wide title={c ? <span className="flex items-center gap-2">{c.name}<Badge>{c.code}</Badge></span> : "Loading"}
      footer={c && <>{c.type !== "VENDOR" && <SampConnectButton type="client" id={id} />}{canUse(me, c.type === "VENDOR" ? "vendors" : "clients", "full") && <Button variant="ghost" icon={<Archive className="size-4" />} onClick={async () => { try { await post(`/companies/${id}/archive`, { archived: true }); toast({ tone: "ok", text: "Archived" }); onChanged(); onClose(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } }}>Archive</Button>}</>}>
      {!c ? <Skeleton className="h-60" /> : (
        <div className="grid gap-6 md:grid-cols-2">
          <div className="space-y-3 text-sm">
            <LogoUpload label={c.type === "VENDOR" ? "Logo" : "Logo, shown on the right of your quotations"} name={c.name} value={c.logoUrl} path={`/companies/${id}/logo`} canEdit={canUse(me, c.type === "VENDOR" ? "vendors" : "clients", "edit")} onSaved={() => { reload(); onChanged(); }} />
            {[["Website", c.website], ["Industry", c.industry], ["Country", c.country ? countryByCode(c.country)?.name : null], ["Currency", c.currency], ["Tax ID", c.taxId], ["Payment terms", c.paymentTerms], ["Registered address", c.registeredAddress], ["Billing address", c.billingAddress]].map(([l, v]) => <div key={l} className="flex gap-3"><span className="w-32 shrink-0 muted">{l}</span><span>{v || "—"}</span></div>)}
            {c.type !== "VENDOR" && canUse(me, "client_history") && <Link href={`${APP}/clients/${id}`} className="inline-flex items-center gap-1.5 font-semibold text-(--accent)"><History className="size-4" />Bids, past prices and results</Link>}
            {c.type !== "CLIENT" && canUse(me, "vendor_rate_history") && <Link href={`${APP}/vendor-rates?vendor=${encodeURIComponent(c.name)}`} className="flex items-center gap-1.5 font-semibold text-(--accent)"><History className="size-4" />Rate history</Link>}
            <div className="pt-2 font-bold">Contacts</div>
            {!c.contacts.length && <p className="muted">No contacts yet.</p>}
            {c.contacts.map((ct) => <div key={ct.id} className="rounded-xl border px-3 py-2"><div className="font-semibold">{ct.name} {ct.isPrimary && <Badge tone="accent">Primary</Badge>}</div><div className="text-xs muted">{[ct.designation, ct.email, ct.phone].filter(Boolean).join(" · ")}</div></div>)}
          </div>
          <div className="space-y-4 text-sm">
            {c.type !== "VENDOR" && <ClientRfqLink clientId={id} />}
            <div><div className="mb-2 font-bold">Bids</div>{!c.bids.length ? <p className="muted">No bids yet.</p> : c.bids.map((b) => <a key={b.id} href={`${base}/bids/${b.id}`} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-(--surface-2)"><span className="font-mono text-xs muted">{b.ref}</span><span className="flex-1 truncate">{b.title}</span>{b.quotedValue && <span className="text-xs">{fmtMoney(b.quotedValue, b.currency)}</span>}<StatusBadge status={b.status} /></a>)}</div>
            <div><div className="mb-2 font-bold">New requests</div>{!c.rfqs.length ? <p className="muted">No open requests.</p> : c.rfqs.map((r) => <a key={r.id} href={`${base}/rfqs/${r.id}`} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-(--surface-2)"><span className="font-mono text-xs muted">{r.ref}</span><span className="flex-1 truncate">{r.title}</span><span className="text-xs muted">{fmtDate(r.createdAt)}</span></a>)}</div>
          </div>
        </div>
      )}
    </Modal>
  );
}
