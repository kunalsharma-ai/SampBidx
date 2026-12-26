"use client";
import { CompanyForm, type CompanyContact } from "./CompanyForm";
import Link from "next/link";
import { ClientDocuments } from "./ClientDocuments";
import { useSearchParams } from "next/navigation";
import { ClientRfqLink } from "./Portal";
import { useState } from "react";
import { Archive, Building2, History, Pencil, Plus, Search, Truck } from "lucide-react";
import { Badge, Button, Empty, Modal, PageHeader, Skeleton, StatusBadge, Tabs, errorText, useToast } from "@/components/ui";
import { SampConnectButton } from "@/components/features/SampConnect";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { post } from "@/lib/api";
import { APP } from "@/lib/routing";
import { fmtDate, fmtMoney } from "@/lib/format";
import { countryByCode } from "@sampbidx/core";
import { LogoUpload } from "./quote/LogoUpload";

type Company = { id: string; code: string; type: string; name: string; website: string | null; industry: string | null; country: string | null; currency: string; clientGroup: string | null; countriesCovered: string[]; qualityScore: number | null; contactCount: number; bidCount: number };
type Detail = Company & { entityType: string | null; companySize: string | null; clientCategory: string | null; state: string | null; city: string | null; timeZone: string | null; logoUrl: string | null; contacts: CompanyContact[]; registeredAddress: string | null; billingAddress: string | null; taxId: string | null; paymentTerms: string | null; notes: string | null; clientGroup: string | null; riskLevel: string | null; deliveryScore: number | null;
  bids: { id: string; ref: string; title: string; status: string; currency: string; quotedValue: string | null; createdAt: string }[]; rfqs: { id: string; ref: string; title: string; status: string; createdAt: string }[] };

export function CompaniesPanel({ base, only }: { base: string; only?: "clients" | "vendors" }) {
  const { data: me } = useMe();
  const canClients = only !== "vendors" && canUse(me, "clients"), canVendors = only !== "clients" && canUse(me, "vendors");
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

function CompanyDetail({ id, base, onClose, onChanged }: { id: string; base: string; onClose: () => void; onChanged: () => void }) {
  const { data: me } = useMe();
  const { data: c, mutate: reload } = useApi<Detail>(`/companies/${id}`);
  const toast = useToast(); const [edit, setEdit] = useState<{ contact?: string } | null>(null);
  const mayEdit = !!c && ((c.type !== "VENDOR" && canUse(me, "clients", "edit")) || (["VENDOR", "BOTH"].includes(c.type) && canUse(me, "vendors", "edit")));
  if (edit && c) return <CompanyForm kind={c.type === "VENDOR" ? "vendors" : "clients"} company={c} contact={edit.contact} onClose={() => setEdit(null)} onSaved={async () => { await reload(); onChanged(); setEdit(null); }} />;
  return (
    <Modal open onClose={onClose} wide title={c ? <span className="flex items-center gap-2">{c.name}<Badge>{c.code}</Badge></span> : "Loading"}
      footer={c && <>{c.type !== "VENDOR" && <SampConnectButton type="client" id={id} />}{canUse(me, c.type === "VENDOR" ? "vendors" : "clients", "full") && <Button variant="ghost" icon={<Archive className="size-4" />} onClick={async () => { try { await post(`/companies/${id}/archive`, { archived: true }); toast({ tone: "ok", text: "Archived" }); onChanged(); onClose(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } }}>Archive</Button>}{mayEdit && <Button icon={<Pencil className="size-4" />} onClick={() => setEdit({})}>Edit details</Button>}</>}>
      {!c ? <Skeleton className="h-60" /> : (
        <div className="grid gap-6 md:grid-cols-2">
          <div className="space-y-3 text-sm">
            <LogoUpload label={c.type === "VENDOR" ? "Logo" : "Logo, shown on the right of your quotations"} name={c.name} value={c.logoUrl} path={`/companies/${id}/logo`} canEdit={canUse(me, c.type === "VENDOR" ? "vendors" : "clients", "edit")} onSaved={() => { reload(); onChanged(); }} />
            {[["Website", c.website], ["Industry", c.industry], ["Business category", c.clientCategory], ["Company type", c.entityType], ["Company size", c.companySize], ["Country", c.country ? countryByCode(c.country)?.name : null], ["State or province", c.state], ["City", c.city], ["Time zone", c.timeZone], ["Currency", c.currency], ["Tax ID", c.taxId], ["Payment terms", c.paymentTerms], ["Registered address", c.registeredAddress], ["Billing address", c.billingAddress], ["Notes", c.notes]].map(([l, v]) => <div key={l} className="flex gap-3"><span className="w-32 shrink-0 muted">{l}</span><span>{v || "—"}</span></div>)}
            {c.type !== "VENDOR" && canUse(me, "client_history") && <Link href={`${APP}/clients/${id}`} className="inline-flex items-center gap-1.5 font-semibold text-(--accent)"><History className="size-4" />Bids, past prices and results</Link>}
            {c.type !== "CLIENT" && canUse(me, "vendor_rate_history") && <Link href={`${APP}/vendors/rates?vendor=${encodeURIComponent(c.name)}`} className="flex items-center gap-1.5 font-semibold text-(--accent)"><History className="size-4" />Rate history</Link>}
            <div className="flex items-center justify-between gap-2 pt-2"><span className="font-bold">Contacts</span>{mayEdit && <Button size="sm" variant="soft" icon={<Plus className="size-3.5" />} onClick={() => setEdit({ contact: "new" })}>Add contact</Button>}</div>
            {!c.contacts.length && <p className="muted">No contacts yet.</p>}
            {c.contacts.map((ct) => <div key={ct.id} className="flex items-center gap-2 rounded-xl border px-3 py-2"><div className="min-w-0 flex-1"><div className="font-semibold"><span data-no-translate>{ct.name}</span> {ct.isPrimary && <Badge tone="accent">Primary</Badge>}</div><div className="text-xs break-words muted" data-no-translate>{[ct.designation, ct.department, ct.email, ct.phone].filter(Boolean).join(" · ")}</div></div>{mayEdit && <Button size="sm" variant="ghost" aria-label="Edit contact" title="Edit contact" icon={<Pencil className="size-3.5" />} onClick={() => setEdit({ contact: ct.id })} />}</div>)}
          </div>
          <div className="space-y-4 text-sm">
            {c.type !== "VENDOR" && <ClientDocuments companyId={id} canEdit={canUse(me, "clients", "edit")} />}
            {c.type !== "VENDOR" && <ClientRfqLink clientId={id} />}
            <div><div className="mb-2 font-bold">Bids</div>{!c.bids.length ? <p className="muted">No bids yet.</p> : c.bids.map((b) => <a key={b.id} href={`${base}/bids/${b.id}`} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-(--surface-2)"><span className="font-mono text-xs muted">{b.ref}</span><span className="flex-1 truncate">{b.title}</span>{b.quotedValue && <span className="text-xs">{fmtMoney(b.quotedValue, b.currency)}</span>}<StatusBadge status={b.status} /></a>)}</div>
            <div><div className="mb-2 font-bold">New requests</div>{!c.rfqs.length ? <p className="muted">No open requests.</p> : c.rfqs.map((r) => <a key={r.id} href={`${base}/rfqs/${r.id}`} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-(--surface-2)"><span className="font-mono text-xs muted">{r.ref}</span><span className="flex-1 truncate">{r.title}</span><span className="text-xs muted">{fmtDate(r.createdAt)}</span></a>)}</div>
          </div>
        </div>
      )}
    </Modal>
  );
}
