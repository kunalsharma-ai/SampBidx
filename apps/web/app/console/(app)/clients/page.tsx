"use client";
import { PhoneInput } from "@/components/features/PhoneInput";
import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Archive, Building2, ChevronRight, Plus, Search } from "lucide-react";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Skeleton, StatusBadge, Tabs, errorText, useToast } from "@/components/ui";
import { InfoTip } from "@/components/ui/InfoTip";
import { MailOutcome, type InvitationState } from "@/components/features/Invitation";
import { useApi } from "@/lib/hooks";
import { post } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import type { Seats } from "@/lib/people";
import { COUNTRIES } from "@sampbidx/core";

type Client = { id: string; name: string; slug: string; status: string; plan: { id: string; name: string } | null; contactEmail: string | null; validUntil: string | null; trialEndsAt: string | null; createdAt: string; archivedAt: string | null; limits: Record<string, number>; usage: Seats; featureCount: number };
type Plan = { id: string; name: string; status: string; price: string; currency: string; billingCycle: string; trialDays: number; limits: Record<string, number>; features: string[]; forTenantId: string | null };

function Usage({ used, max }: { used: number; max: number }) {
  const pct = max ? Math.min(100, (used / max) * 100) : 0;
  return (
    <div className="w-24">
      <div className="text-xs tabular-nums">{used}/{max}</div>
      <div className="mt-1 h-1.5 rounded-full bg-white/10"><div className="h-full rounded-full bg-[linear-gradient(90deg,var(--accent-2),var(--accent))]" style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

function ClientsPage() {
  const params = useSearchParams();
  const [q, setQ] = useState("");
  const [view, setView] = useState<"current" | "archived">("current");
  const { data, mutate, isLoading } = useApi<Client[]>(`/console/clients?${new URLSearchParams({ ...(q ? { q } : {}), ...(view === "archived" ? { status: "ARCHIVED" } : {}) })}`);
  const [open, setOpen] = useState(false);
  useEffect(() => { if (params.get("new")) setOpen(true); }, [params]);
  return (
    <div>
      <PageHeader title="Clients" info={<InfoTip id="console.tenants" />} subtitle="Every client is a separate organisation. You set its plan, features and total number of users; its Super Admins decide the rest." actions={<Button icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>New client</Button>} />
      <div className="mb-4"><Tabs value={view} onChange={setView} tabs={[{ key: "current", label: "Clients" }, { key: "archived", label: "Archive" }]} /></div>
      <div className="card overflow-hidden">
        <div className="flex items-center gap-2 border-b px-4 py-3"><Search className="size-4 muted" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search clients" className="flex-1 bg-transparent text-sm outline-none" aria-label="Search clients" /></div>
        {isLoading && !data ? <div className="space-y-2 p-4">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-12" />)}</div> : !data?.length ? view === "archived" ? (
          <Empty icon={<Archive className="size-7" />} title="The archive is empty" text="Archived clients keep all their data. You can restore them here." />
        ) : q ? <Empty icon={<Search className="size-7" />} title="No client matches" text="Try another name or address." /> : (
          <Empty icon={<Building2 className="size-7" />} title="No clients yet" text="Create the first client. Its primary Super Admin gets an invitation by e-mail." action={<Button onClick={() => setOpen(true)}>Create client</Button>} />
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl text-sm">
              <thead><tr><th>Client</th><th>Status</th><th>Plan</th><th>Active users</th><th>{view === "archived" ? "Archived" : "Valid until"}</th><th /></tr></thead>
              <tbody>
                {data.map((c) => (
                  <tr key={c.id}>
                    <td><Link href={`/console/clients/${c.id}`} className="font-semibold hover:text-(--accent-3)">{c.name}</Link><div className="text-xs muted">/w/{c.slug}</div></td>
                    <td><StatusBadge status={c.status} /></td>
                    <td>{c.plan?.name ?? <Badge>None</Badge>}</td>
                    <td><Usage used={c.usage.active} max={c.usage.capacity} /></td>
                    <td className="text-xs">{fmtDate(view === "archived" ? c.archivedAt : c.status === "TRIAL" ? c.trialEndsAt : c.validUntil)}</td>
                    <td><Link href={`/console/clients/${c.id}`} aria-label={`Open ${c.name}`}><ChevronRight className="size-4 muted" /></Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <NewClient open={open} onClose={() => setOpen(false)} onCreated={() => mutate()} />
    </div>
  );
}

function NewClient({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: () => void }) {
  const { data: plans } = useApi<Plan[]>(open ? "/console/plans" : null);
  const toast = useToast();
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ email: string; invitation: InvitationState } | null>(null);
  const [f, setF] = useState({ name: "", slug: "", contactName: "", contactEmail: "", phone: "", country: "IN", website: "", taxId: "", address: "", planId: "", trial: false, validUntil: "", adminName: "", adminEmail: "", users: "" });
  const set = (k: keyof typeof f, v: string | boolean) => setF((s) => ({ ...s, [k]: v }));
  const activePlans = plans?.filter((p) => p.status === "ACTIVE") ?? [];
  const plan = activePlans.find((p) => p.id === f.planId);
  const reset = () => { setStep(0); setMade(null); setF((s) => ({ ...s, name: "", slug: "", adminEmail: "", adminName: "", contactEmail: "", contactName: "" })); };

  async function create() {
    setBusy(true);
    try {
      const r = await post<{ admin: { username: string }; invitation: InvitationState }>("/console/clients", {
        name: f.name, slug: f.slug, planId: f.planId, trial: f.trial, validUntil: f.validUntil || undefined,
        contactName: f.contactName || undefined, contactEmail: f.contactEmail || undefined, phone: f.phone || undefined, country: f.country || undefined, website: f.website || undefined, taxId: f.taxId || undefined, address: f.address || undefined,
        limitOverrides: f.users !== "" ? { users: Number(f.users) } : {}, admin: { name: f.adminName, email: f.adminEmail },
      });
      setMade({ email: r.admin.username, invitation: r.invitation });
      onCreated();
    } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
    setBusy(false);
  }
  const steps = ["Company", "Subscription", "Primary Super Admin"];
  const canNext = step === 0 ? f.name.length > 1 && /^[a-z0-9-]{2,40}$/.test(f.slug) : step === 1 ? !!f.planId : f.adminName.length > 1 && /\S+@\S+\.\S+/.test(f.adminEmail);
  return (
    <Modal open={open} onClose={() => { onClose(); reset(); }} title={made ? "Client created" : "New client"} wide
      footer={made ? <Button onClick={() => { onClose(); reset(); }}>Done</Button> : <>
        {step > 0 && <Button variant="ghost" onClick={() => setStep(step - 1)}>Back</Button>}
        {step < 2 ? <Button disabled={!canNext} onClick={() => setStep(step + 1)}>Continue</Button> : <Button loading={busy} disabled={!canNext} onClick={create}>Create client and send invitation</Button>}
      </>}>
      {made ? <MailOutcome i={made.invitation} email={made.email} /> : (
        <>
          <ol className="mb-6 flex items-center gap-2 text-xs font-semibold">
            {steps.map((s, i) => <li key={s} className="flex flex-1 items-center gap-2"><span className={`grid size-6 place-items-center rounded-full ${i <= step ? "bg-[linear-gradient(135deg,var(--accent),var(--accent-2))] text-(--accent-ink)" : "bg-white/10"}`}>{i + 1}</span><span className={i === step ? "" : "muted"}>{s}</span>{i < 2 && <span className="h-px flex-1 bg-white/10" />}</li>)}
          </ol>
          {step === 0 && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Company name"><Input value={f.name} onChange={(e) => { set("name", e.target.value); if (!f.slug || f.slug === f.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")) set("slug", e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40)); }} /></Field>
              <Field label="Sign-in address" hint={`Login link: /w/${f.slug || "company"}`}><Input value={f.slug} onChange={(e) => set("slug", e.target.value.toLowerCase())} /></Field>
              <Field label="Contact name"><Input value={f.contactName} onChange={(e) => set("contactName", e.target.value)} /></Field>
              <Field label="Contact email"><Input type="email" value={f.contactEmail} onChange={(e) => set("contactEmail", e.target.value)} /></Field>
              <Field label="Phone"><PhoneInput country={f.country} value={f.phone} onChange={(v) => set("phone", v)} /></Field>
              <Field label="Country"><Select value={f.country} onChange={(e) => set("country", e.target.value)}>{COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</Select></Field>
              <Field label="Website"><Input value={f.website} onChange={(e) => set("website", e.target.value)} /></Field>
              <Field label="Tax ID (GSTIN / VAT)"><Input value={f.taxId} onChange={(e) => set("taxId", e.target.value)} /></Field>
            </div>
          )}
          {step === 1 && (
            <div className="space-y-5">
              {!activePlans.length && <p className="rounded-xl border border-(--accent-3)/50 bg-(--accent-3)/10 p-3 text-sm">Create an active plan first in <Link href="/console/plans" className="underline">Plans and Pricing</Link>.</p>}
              <div className="grid gap-3 sm:grid-cols-2">
                {activePlans.map((p) => (
                  <button key={p.id} type="button" onClick={() => set("planId", p.id)} className={`rounded-2xl border p-4 text-left transition ${f.planId === p.id ? "border-(--accent-3)/50 bg-(--accent-3)/10 shadow-[0_0_0_4px_rgba(251,191,36,0.15)]" : "hover:border-white/30"}`}>
                    <div className="flex items-center justify-between"><span className="font-bold">{p.name}</span>{p.forTenantId && <Badge>Custom</Badge>}</div>
                    <div className="mt-1 text-2xl font-bold">{Number(p.price).toLocaleString(undefined, { style: "currency", currency: p.currency })}<span className="text-xs font-normal muted"> / {p.billingCycle.toLowerCase()}</span></div>
                    <div className="mt-2 text-xs muted">{p.limits.users} users · {p.limits.storageGb} GB · {p.features.length} features</div>
                  </button>
                ))}
              </div>
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Subscription valid until"><Input type="date" value={f.validUntil} onChange={(e) => set("validUntil", e.target.value)} /></Field>
                <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" checked={f.trial} onChange={(e) => set("trial", e.target.checked)} /> Start as free trial{plan ? ` (${Math.max(plan.trialDays, 1)} days)` : ""}</label>
              </div>
              <div>
                <div className="mb-2 text-sm font-semibold">Different number of users <span className="font-normal muted">(leave blank to use the plan)</span></div>
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field label="Total active users" hint="The client decides who is Super Admin, Admin or Member"><Input type="number" min={1} placeholder={String(plan?.limits.users ?? "")} value={f.users} onChange={(e) => set("users", e.target.value)} /></Field>
                </div>
              </div>
            </div>
          )}
          {step === 2 && (
            <div className="space-y-4">
              <p className="text-sm muted">This person owns the organisation as its primary Super Admin. SampBidX sends an invitation by e-mail with a personal link; they choose their own password.</p>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Super Admin name"><Input value={f.adminName} onChange={(e) => set("adminName", e.target.value)} /></Field>
                <Field label="Super Admin email (used to sign in)"><Input type="email" value={f.adminEmail} onChange={(e) => set("adminEmail", e.target.value)} /></Field>
              </div>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}

export default function Page() {
  return <Suspense><ClientsPage /></Suspense>;
}
