"use client";
import { PhoneInput } from "@/components/features/PhoneInput";
import { use, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ClientCatalogue } from "@/components/console/catalogue/ClientCatalogue";
import { ClientCompany } from "@/components/console/ClientCompany";
import { Archive, ArchiveRestore, ArrowLeft, Ban, CalendarPlus, KeyRound, Play, Power, Trash2 } from "lucide-react";
import { Badge, Button, Field, Input, Modal, PageHeader, Select, Skeleton, StatusBadge, Tabs, Textarea, errorText, useToast } from "@/components/ui";
import { InvitationBadge, InvitationPanel, MailOutcome, type InvitationState } from "@/components/features/Invitation";
import { SeatsLine } from "@/components/features/SeatsLine";
import { FeaturePicker } from "@/components/console/FeaturePicker";
import { useApi, useMe } from "@/lib/hooks";
import type { Seats } from "@/lib/people";
import { patch, post } from "@/lib/api";
import { daysUntil, fmtDate, fmtDateTime, timeAgo, numLocale } from "@/lib/format";

type Limits = { users: number; storageGb: number };
type Client = {
  id: string; name: string; slug: string; status: string; planId: string | null; contactName: string | null; contactEmail: string | null; phone: string | null; country: string | null; address: string | null;
  subscriptionStart: string | null; validUntil: string | null; trialEndsAt: string | null; createdAt: string; extraFeatures: string[]; removedFeatures: string[]; limitOverrides: Partial<Limits>;
  plan: { id: string; name: string; price: string; currency: string; billingCycle: string; features: string[]; limits: Limits } | null;
  limits: Limits; allocation: string[]; usage: Seats;
  primaryAdmin: { id: string; name: string; email: string; status: string; activatedAt: string | null; lastLoginAt: string | null; createdAt: string; invitation: InvitationState | null } | null;
  archivedAt: string | null; archivedBy: string | null; archiveReason: string | null; restoredAt: string | null; restoredBy: string | null;
  loginsLast30d: number; activity: { id: string; action: string; actorEmail: string | null; at: string; details: Record<string, unknown> }[];
};
type Plan = { id: string; name: string; status: string; price: string; currency: string; billingCycle: string; features: string[]; limits: Limits; forTenantId: string | null };
type TabKey = "catalogue" | "company" | "subscription" | "capacity" | "features" | "owner" | "activity";

export default function ClientDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: c, mutate } = useApi<Client>(`/console/clients/${id}`);
  const asked = useSearchParams().get("tab");
  const [tab, setTab] = useState<TabKey>((["company", "catalogue"] as const).find((k) => k === asked) ?? "subscription");
  const [statusTo, setStatusTo] = useState<string | null>(null);
  const [ask, setAsk] = useState<"archive" | "delete" | null>(null);
  const [restoring, setRestoring] = useState(false);
  const toast = useToast();
  if (!c) return <div className="space-y-4"><Skeleton className="h-16" /><Skeleton className="h-40" /><Skeleton className="h-72" /></div>;
  const left = daysUntil(c.status === "TRIAL" ? c.trialEndsAt : c.validUntil);
  return (
    <div>
      <Link href="/console/clients" className="mb-4 inline-flex items-center gap-1.5 text-sm muted hover:text-white"><ArrowLeft className="size-4" />All clients</Link>
      <PageHeader
        title={<>{c.name} <StatusBadge status={c.status} /></>}
        subtitle={<>Sign-in address <span className="font-mono">/w/{c.slug}</span> · client since {fmtDate(c.createdAt)}</>}
        actions={c.status === "ARCHIVED" ? <>
          <Button icon={<ArchiveRestore className="size-4" />} loading={restoring} onClick={async () => { setRestoring(true); try { await post(`/console/clients/${id}/restore`); mutate(); toast({ tone: "ok", text: "Client restored" }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setRestoring(false); }}>Restore</Button>
          <Button variant="danger" icon={<Trash2 className="size-4" />} onClick={() => setAsk("delete")}>Delete permanently</Button>
        </> : <>
          {c.status !== "ACTIVE" && <Button variant="soft" icon={<Play className="size-4" />} onClick={() => setStatusTo("ACTIVE")}>Activate</Button>}
          {c.status !== "SUSPENDED" && <Button variant="soft" icon={<Ban className="size-4" />} onClick={() => setStatusTo("SUSPENDED")}>Suspend</Button>}
          {c.status !== "INACTIVE" && <Button variant="ghost" icon={<Power className="size-4" />} onClick={() => setStatusTo("INACTIVE")}>Deactivate</Button>}
          <Button variant="ghost" icon={<Archive className="size-4" />} onClick={() => setAsk("archive")}>Archive</Button>
        </>}
      />
      {c.status === "ARCHIVED" ? <div className="card mb-6 p-4 text-sm"><b>In the archive since {fmtDate(c.archivedAt)}</b><p className="muted">{c.archivedBy && <><span>Archived by</span> {c.archivedBy}. </>}{c.archiveReason && <><span>Reason</span>: <span data-no-translate>{c.archiveReason}</span></>}</p></div>
        : c.restoredAt && <p className="mb-4 text-xs muted"><span>Last restored</span> {fmtDateTime(c.restoredAt)}{c.restoredBy ? ` · ${c.restoredBy}` : ""}</p>}
      <div className="mb-6 grid gap-4 lg:grid-cols-[1.6fr_1fr_1fr]">
        <SeatsLine seats={c.usage} />
        <div className="card p-4"><div className="text-xs muted">Plan</div><div className="text-lg font-bold">{c.plan?.name ?? "None"}</div><div className="text-xs muted">{c.allocation.length} features allocated</div></div>
        <div className="card p-4"><div className="text-xs muted">{c.status === "TRIAL" ? "Trial ends" : "Valid until"}</div><div className="text-lg font-bold">{fmtDate(c.status === "TRIAL" ? c.trialEndsAt : c.validUntil)}</div><div className={`text-xs ${left !== null && left < 15 ? "text-(--accent-3)" : "muted"}`}>{left === null ? "No end date" : left < 0 ? `Expired ${-left} days ago` : `${left} days left`} · {c.loginsLast30d} sign-ins in 30 days</div></div>
      </div>
      <div className="mb-5"><Tabs<TabKey> value={tab} onChange={setTab} tabs={[{ key: "subscription", label: "Subscription" }, { key: "capacity", label: "Capacity" }, { key: "features", label: "Feature allocation" }, { key: "catalogue", label: "Industries and services" }, { key: "company", label: "Company, billing and usage" }, { key: "owner", label: "Primary Super Admin" }, { key: "activity", label: "Activity" }]} /></div>
      {tab === "subscription" && <Subscription c={c} onSaved={mutate} />}
      {tab === "capacity" && <Capacity c={c} onSaved={mutate} />}
      {tab === "features" && <Allocation c={c} onSaved={mutate} />}
      {tab === "catalogue" && <ClientCatalogue id={id} />}
      {tab === "company" && <ClientCompany id={id} onSaved={mutate} />}
      {tab === "owner" && <Owner c={c} onSaved={mutate} />}
      {tab === "activity" && (
        <div className="card divide-y divide-white/5">
          {!c.activity.length && <p className="p-6 text-sm muted">No console changes recorded for this client yet.</p>}
          {c.activity.map((a) => <div key={a.id} className="flex items-center gap-3 px-4 py-3 text-sm"><span className="size-2 rounded-full bg-(--accent-3)" /><span className="font-semibold">{a.action.replace("platform.", "").replace(/_/g, " ")}</span><span className="muted">{a.actorEmail}</span><span className="ml-auto text-xs muted" title={fmtDateTime(a.at)}>{timeAgo(a.at)}</span></div>)}
        </div>
      )}
      <ArchiveModal c={c} open={ask === "archive"} onClose={() => setAsk(null)} onDone={() => { setAsk(null); mutate(); }} />
      <DeleteModal c={c} open={ask === "delete"} onClose={() => setAsk(null)} />
      <StatusModal c={c} to={statusTo} onClose={() => setStatusTo(null)} onDone={() => { setStatusTo(null); mutate(); toast({ tone: "ok", text: "Client status updated" }); }} />
    </div>
  );
}

function StatusModal({ c, to, onClose, onDone }: { c: Client; to: string | null; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const text: Record<string, string> = {
    ACTIVE: "Everyone in this client can sign in and work again.",
    SUSPENDED: "Everyone in this client is signed out now and cannot sign in until you activate it. No data is deleted.",
    INACTIVE: "The client is deactivated. Everyone is signed out and cannot sign in. No data is deleted.",
  };
  return (
    <Modal open={!!to} onClose={onClose} title={to === "ACTIVE" ? `Activate ${c.name}?` : to === "SUSPENDED" ? `Suspend ${c.name}?` : `Deactivate ${c.name}?`}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant={to === "ACTIVE" ? "primary" : "danger"} loading={busy} onClick={async () => { setBusy(true); try { await patch(`/console/clients/${c.id}`, { status: to, reason: reason || undefined }); onDone(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false); }}>Confirm</Button></>}>
      <p className="mb-4 text-sm muted">{to && text[to]}</p>
      <Field label="Reason (saved in the audit log)"><Textarea value={reason} onChange={(e) => setReason(e.target.value)} className="min-h-20" /></Field>
    </Modal>
  );
}

const dateInput = (d: string | null) => (d ? d.slice(0, 10) : "");

function Subscription({ c, onSaved }: { c: Client; onSaved: () => void }) {
  const { data: plans } = useApi<Plan[]>("/console/plans");
  const toast = useToast();
  const [f, setF] = useState({ planId: c.planId ?? "", validUntil: dateInput(c.validUntil), trialEndsAt: dateInput(c.trialEndsAt), contactName: c.contactName ?? "", contactEmail: c.contactEmail ?? "", phone: c.phone ?? "", address: c.address ?? "" });
  const [busy, setBusy] = useState(false);
  const extend = (days: number) => { const base = f.validUntil ? new Date(f.validUntil) : new Date(); base.setDate(base.getDate() + days); setF({ ...f, validUntil: base.toISOString().slice(0, 10) }); };
  const usable = (plans ?? []).filter((p) => p.status !== "ARCHIVED" && (!p.forTenantId || p.forTenantId === c.id));
  async function save() {
    setBusy(true);
    try {
      await patch(`/console/clients/${c.id}`, { planId: f.planId || undefined, validUntil: f.validUntil || null, trialEndsAt: f.trialEndsAt || null, contactName: f.contactName, contactEmail: f.contactEmail, phone: f.phone, address: f.address });
      toast({ tone: "ok", text: "Subscription saved" }); onSaved();
    } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
    setBusy(false);
  }
  return (
    <div className="grid gap-5 lg:grid-cols-[1.3fr_1fr]">
      <div className="card space-y-5 p-6">
        <h3 className="font-bold">Plan and validity</h3>
        <Field label="Subscription plan" hint="Changing the plan changes allocated features and limits at once. Client-specific additions and removals are kept.">
          <Select value={f.planId} onChange={(e) => setF({ ...f, planId: e.target.value })}>{usable.map((p) => <option key={p.id} value={p.id}>{p.name} · {Number(p.price).toLocaleString(numLocale(), { style: "currency", currency: p.currency })} / {p.billingCycle.toLowerCase()}{p.status !== "ACTIVE" ? " (inactive)" : ""}</option>)}</Select>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Valid until"><Input type="date" value={f.validUntil} onChange={(e) => setF({ ...f, validUntil: e.target.value })} /></Field>
          <Field label="Trial ends"><Input type="date" value={f.trialEndsAt} onChange={(e) => setF({ ...f, trialEndsAt: e.target.value })} /></Field>
        </div>
        <div className="flex flex-wrap gap-2">{[30, 90, 365].map((d) => <Button key={d} size="sm" variant="outline" icon={<CalendarPlus className="size-3.5" />} onClick={() => extend(d)}>Extend {d === 365 ? "1 year" : `${d} days`}</Button>)}</div>
        <Button loading={busy} onClick={save}>Save subscription</Button>
      </div>
      <div className="card space-y-4 p-6">
        <h3 className="font-bold">Billing contact</h3>
        <Field label="Contact name"><Input value={f.contactName} onChange={(e) => setF({ ...f, contactName: e.target.value })} /></Field>
        <Field label="Contact email"><Input type="email" value={f.contactEmail} onChange={(e) => setF({ ...f, contactEmail: e.target.value })} /></Field>
        <Field label="Phone"><PhoneInput country={c.country} value={f.phone} onChange={(phone) => setF({ ...f, phone })} /></Field>
        <Field label="Address"><Textarea className="min-h-20" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></Field>
      </div>
    </div>
  );
}

function Capacity({ c, onSaved }: { c: Client; onSaved: () => void }) {
  const toast = useToast();
  const keys: { k: keyof Limits; label: string }[] = [{ k: "users", label: "Total active users" }, { k: "storageGb", label: "Storage (GB)" }];
  const [o, setO] = useState<Record<string, string>>(() => Object.fromEntries(keys.map(({ k }) => [k, c.limitOverrides?.[k] !== undefined ? String(c.limitOverrides[k]) : ""])));
  const [busy, setBusy] = useState(false);
  return (
    <div className="card p-6">
      <p className="mb-5 text-sm muted">Leave a field blank to use the plan limit. This is one number for the whole organisation; the client decides how many are Super Admins, Admins and Members. Lowering it never removes anyone: the client just cannot add people until it is under the limit.</p>
      <div className="grid gap-5 sm:grid-cols-2">
        {keys.map(({ k, label }) => (
          <Field key={k} label={label} hint={`Plan: ${c.plan?.limits?.[k] ?? "—"} · In effect: ${c.limits[k]}`}>
            <Input type="number" min={0} value={o[k]} placeholder={String(c.plan?.limits?.[k] ?? "")} onChange={(e) => setO({ ...o, [k]: e.target.value })} />
          </Field>
        ))}
      </div>
      <Button className="mt-6" loading={busy} onClick={async () => {
        setBusy(true);
        try {
          const lo: Record<string, number> = {};
          for (const [k, v] of Object.entries(o)) if (v !== "") lo[k] = Number(v);
          await patch(`/console/clients/${c.id}`, { limitOverrides: lo }); toast({ tone: "ok", text: "Capacity limits saved" }); onSaved();
        } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
        setBusy(false);
      }}>Save limits</Button>
    </div>
  );
}

function Allocation({ c, onSaved }: { c: Client; onSaved: () => void }) {
  const toast = useToast();
  const [sel, setSel] = useState<string[]>(c.allocation);
  const [busy, setBusy] = useState(false);
  useEffect(() => setSel(c.allocation), [c.allocation]);
  const planF = new Set(c.plan?.features ?? []);
  const s = new Set(sel);
  const extra = sel.filter((k) => !planF.has(k));
  const removed = [...planF].filter((k) => !s.has(k));
  const marks: Record<string, "added" | "removed"> = {};
  extra.forEach((k) => (marks[k] = "added")); removed.forEach((k) => (marks[k] = "removed"));
  return (
    <div className="card p-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm muted">Features this client can use. A Super Admin can pass these on to its teams, never more. Removing a feature here takes it away from every workspace of this client immediately.</p>
        <div className="flex items-center gap-2"><Badge tone="ok">{extra.length} added</Badge><Badge tone="bad">{removed.length} removed</Badge>
          <Button loading={busy} onClick={async () => { setBusy(true); try { await patch(`/console/clients/${c.id}`, { extraFeatures: extra, removedFeatures: removed }); toast({ tone: "ok", text: "Feature allocation saved" }); onSaved(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false); }}>Save allocation</Button>
        </div>
      </div>
      <FeaturePicker value={sel} onChange={setSel} marks={marks} />
    </div>
  );
}

function Owner({ c, onSaved }: { c: Client; onSaved: () => void }) {
  const toast = useToast();
  const a = c.primaryAdmin;
  const [ask, setAsk] = useState(false);
  const [sent, setSent] = useState<InvitationState | null>(null);
  const [busy, setBusy] = useState(false);
  const base = `/console/clients/${c.id}/primary-admin`;
  if (!a) return <div className="card p-6 text-sm muted">This client has no primary Super Admin.</div>;
  return (
    <div className="space-y-4">
      <div className="card space-y-4 p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0"><div className="flex flex-wrap items-center gap-2 text-lg font-bold"><span data-no-translate>{a.name}</span><Badge tone="accent">Primary Super Admin</Badge>{a.activatedAt ? <StatusBadge status={a.status} /> : <InvitationBadge i={a.invitation} />}</div><div className="break-all text-sm muted" data-no-translate>{a.email}</div></div>
          {a.activatedAt && c.status !== "ARCHIVED" && <Button size="sm" variant="outline" icon={<KeyRound className="size-3.5" />} onClick={() => setAsk(true)}>Reset password</Button>}
        </div>
        <p className="text-sm muted">{a.activatedAt ? <><span>Last sign-in</span>: {a.lastLoginAt ? timeAgo(a.lastLoginAt) : <span>Never</span>}</> : null}</p>
        {!a.activatedAt && c.status !== "ARCHIVED" && <InvitationPanel i={a.invitation} email={a.email} resendUrl={`${base}/resend-invitation`} onChanged={onSaved} />}
      </div>
      <p className="text-xs muted">Everyone else in this organisation is managed by its Super Admins. The Console only sees the total number of users.</p>
      <Modal open={ask} onClose={() => setAsk(false)} title="Reset this password?" footer={<><Button variant="ghost" onClick={() => setAsk(false)}>Cancel</Button><Button loading={busy} onClick={async () => { setBusy(true); try { const r = await post<{ link: InvitationState }>(`${base}/reset-password`); setAsk(false); setSent(r.link); onSaved(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false); }}>Reset and send link</Button></>}>
        <p className="text-sm muted">The present password stops working at once and the person is signed out everywhere. They get an e-mail with a link, valid for 24 hours, to choose a new password.</p>
      </Modal>
      <Modal open={!!sent} onClose={() => setSent(null)} title="Password reset" footer={<Button onClick={() => setSent(null)}>Done</Button>}>{sent && <MailOutcome i={sent} email={a.email} kind="password" />}</Modal>
    </div>
  );
}

function ArchiveModal({ c, open, onClose, onDone }: { c: Client; open: boolean; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal open={open} onClose={onClose} title={`Archive ${c.name}?`} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="danger" loading={busy} disabled={reason.trim().length < 3} onClick={async () => { setBusy(true); try { await post(`/console/clients/${c.id}/archive`, { reason }); toast({ tone: "ok", text: "Client archived" }); onDone(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false); }}>Archive client</Button></>}>
      <p className="mb-4 text-sm muted">Everyone is signed out and nobody can sign in. People, bids, files and settings are all kept, and you can restore the client at any time.</p>
      <Field required label="Reason (saved in the audit log)"><Textarea value={reason} onChange={(e) => setReason(e.target.value)} className="min-h-20" /></Field>
    </Modal>
  );
}

/** Permanent deletion: only from the archive, with the Console password, the typed address and a reason. */
function DeleteModal({ c, open, onClose }: { c: Client; open: boolean; onClose: () => void }) {
  const toast = useToast();
  const router = useRouter();
  const { data: me } = useMe();
  const [f, setF] = useState({ slug: "", password: "", code: "", reason: "" });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal open={open} onClose={onClose} title={`Delete ${c.name} permanently?`} footer={<><Button variant="ghost" onClick={onClose}>Keep in archive</Button><Button variant="danger" loading={busy} disabled={f.slug !== c.slug || !f.password || f.reason.trim().length < 3} onClick={async () => { setBusy(true); try { await post(`/console/clients/${c.id}/delete-permanently`, { ...f, code: f.code || undefined }); toast({ tone: "ok", text: "Client deleted permanently" }); router.push("/console/clients"); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false); }}>Delete permanently</Button></>}>
      <div className="space-y-4">
        <p className="rounded-xl border border-(--bad)/40 bg-(--bad)/10 p-3 text-sm">This removes all people, bids, prices, files and history of this client. It cannot be undone. Take a backup first if you may need the data.</p>
        <Field label={`Type ${c.slug} to confirm`}><Input value={f.slug} onChange={set("slug")} autoComplete="off" data-no-translate /></Field>
        <Field required label="Your Console password"><Input type="password" value={f.password} onChange={set("password")} autoComplete="current-password" /></Field>
        {me?.mfaEnabled && <Field label="Code from your authenticator app"><Input inputMode="numeric" value={f.code} onChange={set("code")} /></Field>}
        <Field required label="Reason (saved in the audit log)"><Textarea value={f.reason} onChange={set("reason")} className="min-h-20" /></Field>
      </div>
    </Modal>
  );
}
