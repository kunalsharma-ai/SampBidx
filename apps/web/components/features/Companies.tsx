"use client";
import { ExtraDetails } from "./ExtraFields";
import { AppMark } from "@/components/brand/AppBrand";
import { CompanyForm, type CompanyContact } from "./CompanyForm";
import { useRouter, useSearchParams } from "next/navigation";
import { SourceBadge, relationLabel } from "./clients/bits";
import Link from "next/link";
import { ClientDocuments } from "./ClientDocuments";
import { ClientRfqLink } from "./Portal";
import { useState } from "react";
import { Cloud, History, Pencil, Plus, Search, Send, Truck, Users } from "lucide-react";
import { Badge, Button, Empty, Modal, PageHeader, Skeleton, StatusBadge, errorText, useToast } from "@/components/ui";
import { SampConnectButton } from "@/components/features/SampConnect";
import { canDo, canUse, useApi, useMe } from "@/lib/hooks";
import { patch, post } from "@/lib/api";
import { APP } from "@/lib/routing";
import { fmtDate, fmtMoney } from "@/lib/format";
import { countryByCode } from "@sampbidx/core";
import { LogoUpload } from "./quote/LogoUpload";
import { RecordActions, WithArchive } from "./records";
import { ClassBadge } from "./partners/look";

type Company = { id: string; code: string; type: string; name: string; website: string | null; industry: string | null; country: string | null; currency: string; clientGroup: string | null; countriesCovered: string[]; qualityScore: number | null; contactCount: number; bidCount: number };
type FromSampforce = { archived: boolean; owner: { name?: string; email?: string } | null; differences: { field: string; label: string; value: string }[]; extra?: { label: string; value: string }[] };
type Detail = Company & { sources: string[]; archivedAt: string | null; registrationNo: string | null; fromSampforce: FromSampforce | null; entityType: string | null; companySize: string | null; clientCategory: string | null; state: string | null; city: string | null; timeZone: string | null; logoUrl: string | null; contacts: CompanyContact[]; registeredAddress: string | null; billingAddress: string | null; taxId: string | null; paymentTerms: string | null; notes: string | null; clientGroup: string | null; riskLevel: string | null; deliveryScore: number | null;
  bids: { id: string; ref: string; title: string; status: string; currency: string; quotedValue: string | null; createdAt: string }[]; rfqs: { id: string; ref: string; title: string; status: string; createdAt: string }[] };

/** The vendor list. Clients have their own page in clients/ClientsHub.tsx. */
export function CompaniesPanel({ base }: { base: string }) {
  const { data: me } = useMe();
  const [q, setQ] = useState("");
  const { data, mutate, isLoading } = useApi<Company[]>(`/companies?kind=vendors${q ? `&q=${encodeURIComponent(q)}` : ""}`);
  const [creating, setCreating] = useState(false);
  // The Onboarding Hub links to a company with ?open=<id>
  const [open, setOpen] = useState<string | null>(useSearchParams().get("open"));
  const canEdit = canDo(me, "vendors", "edit");
  return (
    <div>
      <PageHeader title="Vendors" subtitle="Shared directory for your whole organisation, with duplicate checks." actions={<>{canUse(me, "clients") && <Link href={`${APP}/clients`}><Button variant="ghost">Go to clients</Button></Link>}{canEdit && <Button icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>New vendor</Button>}</>} />
      <WithArchive kind="vendor" onChanged={() => mutate()} onOpen={(r) => setOpen(r.id)}>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="card flex flex-1 items-center gap-2 px-3 py-2"><Search className="size-4 muted" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, code or website" className="flex-1 bg-transparent text-sm outline-none" aria-label="Search companies" /></div>
      </div>
      {isLoading && !data ? <div className="grid gap-4 md:grid-cols-3">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-32" />)}</div> : !data?.length ? (
        <div className="card"><Empty icon={<Truck className="size-7" />} title="No vendors yet" text="Add the companies you buy sample from." action={canEdit && <Button onClick={() => setCreating(true)}>Add the first one</Button>} /></div>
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
      </WithArchive>
      {creating && <CompanyForm kind="vendors" onClose={() => setCreating(false)} onSaved={() => { setCreating(false); mutate(); }} />}
      {open && <CompanyDetail id={open} base={base} onClose={() => setOpen(null)} onChanged={() => mutate()} />}
    </div>
  );
}

export function CompanyDetail({ id, base, onClose, onChanged }: { id: string; base: string; onClose: () => void; onChanged: () => void }) {
  const { data: me } = useMe();
  const { data: c, mutate: reload } = useApi<Detail>(`/companies/${id}`);
  const router = useRouter(); const toast = useToast(); const [vendorEdit, setVendorEdit] = useState<{ contact?: string } | null>(null); const [busy, setBusy] = useState<string | null>(null);
  // Clients open in the large form; vendors keep the short one.
  const edit = vendorEdit, setEdit = (e: { contact?: string } | null) => { if (e && c && c.type !== "VENDOR") router.push(`${APP}/clients/new?edit=${id}${e.contact ? `&contact=${e.contact}` : ""}`); else setVendorEdit(e); };
  const act = async (key: string, fn: () => Promise<string>) => { setBusy(key); try { const text = await fn(); await reload(); onChanged(); toast({ tone: "ok", text }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(null); };
  const { data: sf } = useApi<{ sampforce: { status: string } | null }>(c && c.type !== "VENDOR" && canUse(me, "clients") ? "/clients/overview" : null);
  const mayEdit = !!c && ((c.type !== "VENDOR" && canDo(me, "clients", "edit")) || (["VENDOR", "BOTH"].includes(c.type) && canDo(me, "vendors", "edit")));
  if (edit && c) return <CompanyForm kind="vendors" company={c} contact={edit.contact} onClose={() => setEdit(null)} onSaved={async () => { await reload(); onChanged(); setEdit(null); }} />;
  return (
    <Modal open onClose={onClose} wide title={c ? <span className="flex flex-wrap items-center gap-2"><span data-no-translate>{c.name}</span><Badge>{c.code}</Badge>{c.type !== "VENDOR" && c.type !== "CLIENT" && <Badge tone="accent">{relationLabel(c.type)}</Badge>}{c.archivedAt && <Badge tone="warn">Archived</Badge>}</span> : "Loading"}
      footer={c && <>{c.type !== "VENDOR" && <SampConnectButton type="client" id={id} />}<RecordActions kind={c.type === "VENDOR" ? "vendor" : "client"} id={id} archived={!!c.archivedAt} onDone={async () => { await reload(); onChanged(); }} onGone={() => { onChanged(); onClose(); }} />{c.type !== "VENDOR" && canUse(me, "sampforce", "edit") && sf?.sampforce?.status === "CONNECTED" && <Button variant="soft" loading={busy === "push"} icon={<AppMark app="sampforce" size={20} />} onClick={() => act("push", async () => { await post("/integrations/sampforce/push", { kind: "client", id }); return "Sent to SampForce"; })}>Send to SampForce</Button>}{mayEdit && <Button icon={<Pencil className="size-4" />} onClick={() => setEdit({})}>Edit details</Button>}</>}>
      {!c ? <Skeleton className="h-60" /> : (
        <>
        <div className="mb-4 empty:hidden"><ClassBadge side={c.type === "VENDOR" ? "vendors" : "clients"} id={id} /></div>
        {c.type !== "VENDOR" && !!c.sources.length && <div className="mb-5 flex flex-wrap items-center gap-2 text-xs"><span className="muted">Came from</span>{c.sources.map((s) => <SourceBadge key={s} source={s} />)}</div>}
        {c.fromSampforce && (c.fromSampforce.archived || !!c.fromSampforce.differences.length || c.fromSampforce.owner || !!c.fromSampforce.extra?.length) && <div className="mb-5 rounded-2xl border bg-(--surface-2) p-4 text-sm">
          <div className="flex flex-wrap items-center gap-2 font-bold"><AppMark app="sampforce" size={26} />SampForce{c.fromSampforce.archived && <Badge tone="warn">Archived in SampForce</Badge>}{c.fromSampforce.owner && <span className="font-normal muted"><span>Owner there:</span> <span data-no-translate>{c.fromSampforce.owner.name ?? c.fromSampforce.owner.email}</span></span>}</div>
          {!!c.fromSampforce.differences.length && <><p className="mt-1 text-xs muted">Your team wrote other values here, so they were kept.</p><ul className="mt-2 space-y-1.5">{c.fromSampforce.differences.map((d) => <li key={d.field} className="flex flex-wrap items-center gap-2"><span className="w-32 shrink-0 muted">{d.label}</span><span className="min-w-0 flex-1 break-words" data-no-translate>{d.value}</span>{mayEdit && <Button size="sm" variant="ghost" loading={busy === d.field} onClick={() => act(d.field, async () => { await patch(`/companies/${id}`, { [d.field]: d.value }); return "Changed to the SampForce value"; })}>Use this value</Button>}</li>)}</ul></>}
          {!!c.fromSampforce.extra?.length && <dl className="mt-3 grid gap-x-6 gap-y-2 border-t pt-3 sm:grid-cols-2">{c.fromSampforce.extra.map((x) => <div key={x.label} className="min-w-0"><dt className="text-xs muted" data-no-translate>{x.label}</dt><dd className="break-words" data-no-translate>{x.value}</dd></div>)}</dl>}
        </div>}
        <div className="grid gap-6 md:grid-cols-2">
          <div className="space-y-3 text-sm">
            <LogoUpload label={c.type === "VENDOR" ? "Logo" : "Logo, shown on the right of your quotations"} name={c.name} value={c.logoUrl} company={id} path={`/companies/${id}/logo`} canEdit={canUse(me, c.type === "VENDOR" ? "vendors" : "clients", "edit")} onSaved={() => { reload(); onChanged(); }} />
            {[["Website", c.website], ["Industry", c.industry], ["Business category", c.clientCategory], ["Company type", c.entityType], ["Company size", c.companySize], ["Country", c.country ? countryByCode(c.country)?.name : null], ["State or province", c.state], ["City", c.city], ["Time zone", c.timeZone], ["Currency", c.currency], ["Tax ID", c.taxId], ["Registration number", c.registrationNo], ["Payment terms", c.paymentTerms], ["Registered address", c.registeredAddress], ["Billing address", c.billingAddress], ["Notes", c.notes]].map(([l, v]) => <div key={l} className="flex gap-3"><span className="w-32 shrink-0 muted">{l}</span><span>{v || "—"}</span></div>)}
            <ExtraDetails record={c.type === "VENDOR" ? "vendor" : "client"} id={id} />
            {c.type !== "VENDOR" && <Link href={`${APP}/clients/${id}`} className="inline-flex items-center gap-1.5 font-semibold text-(--accent)"><History className="size-4" />Open the client profile</Link>}
            {c.type !== "CLIENT" && canUse(me, "vendor_rate_history") && <Link href={`${APP}/vendors/rates?vendor=${encodeURIComponent(c.name)}`} className="flex items-center gap-1.5 font-semibold text-(--accent)"><History className="size-4" />Rate history</Link>}
            <div className="flex items-center justify-between gap-2 pt-2"><span className="font-bold">Contacts</span>{c.type !== "VENDOR" && canUse(me, "client_contacts") ? <Link href={`${APP}/clients/${id}/contacts`} className="inline-flex items-center gap-1.5 font-semibold text-(--accent)"><Users className="size-4" />Contact Directory</Link> : mayEdit && <Button size="sm" variant="soft" icon={<Plus className="size-3.5" />} onClick={() => setEdit({ contact: "new" })}>Add contact</Button>}</div>
            {!c.contacts.length && <p className="muted">No contacts yet.</p>}
            {c.contacts.filter((ct) => ct.status !== "INACTIVE").slice(0, c.type === "VENDOR" ? undefined : 6).map((ct) => <div key={ct.id} className="flex items-center gap-2 rounded-xl border px-3 py-2"><div className="min-w-0 flex-1"><div className="font-semibold"><span data-no-translate>{ct.name}</span> {ct.isPrimary && <Badge tone="accent">Primary</Badge>}{!ct.isPrimary && ct.category === "CC" && <Badge tone="info">CC</Badge>}</div><div className="text-xs break-words muted" data-no-translate>{[ct.designation, ct.department, ct.email, ct.phone].filter(Boolean).join(" · ")}</div></div>{mayEdit && <Button size="sm" variant="ghost" aria-label="Edit contact" title="Edit contact" icon={<Pencil className="size-3.5" />} onClick={() => setEdit({ contact: ct.id })} />}</div>)}
          </div>
          <div className="space-y-4 text-sm">
            {c.type !== "VENDOR" && <ClientDocuments companyId={id} canEdit={canDo(me, "clients", "edit")} />}
            {c.type !== "VENDOR" && <ClientRfqLink clientId={id} />}
            <div><div className="mb-2 font-bold">Bids</div>{!c.bids.length ? <p className="muted">No bids yet.</p> : c.bids.map((b) => <a key={b.id} href={`${base}/bids/${b.id}`} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-(--surface-2)"><span className="font-mono text-xs muted">{b.ref}</span><span className="flex-1 truncate">{b.title}</span>{b.quotedValue && <span className="text-xs">{fmtMoney(b.quotedValue, b.currency)}</span>}<StatusBadge status={b.status} /></a>)}</div>
            <div><div className="mb-2 font-bold">New requests</div>{!c.rfqs.length ? <p className="muted">No open requests.</p> : c.rfqs.map((r) => <a key={r.id} href={`${base}/rfqs/${r.id}`} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-(--surface-2)"><span className="font-mono text-xs muted">{r.ref}</span><span className="flex-1 truncate">{r.title}</span><span className="text-xs muted">{fmtDate(r.createdAt)}</span></a>)}</div>
          </div>
        </div></>
      )}
    </Modal>
  );
}
