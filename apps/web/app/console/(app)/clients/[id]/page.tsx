"use client";
import { use, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Ban, CalendarPlus, KeyRound, Play, Power, UserPlus } from "lucide-react";
import { Badge, Button, Field, Input, Modal, PageHeader, Select, Skeleton, StatusBadge, Tabs, Textarea, errorText, useToast } from "@/components/ui";
import { Ring } from "@/components/charts";
import { CredentialsCard } from "@/components/features/Credentials";
import { FeaturePicker } from "@/components/console/FeaturePicker";
import { useApi } from "@/lib/hooks";
import { patch, post } from "@/lib/api";
import { daysUntil, fmtDate, fmtDateTime, timeAgo } from "@/lib/format";

type Limits = { managerWorkspaces: number; executiveWorkspaces: number; users: number; storageGb: number };
type Client = {
  id: string; name: string; slug: string; status: string; planId: string | null; contactName: string | null; contactEmail: string | null; phone: string | null; country: string | null; address: string | null;
  subscriptionStart: string | null; validUntil: string | null; trialEndsAt: string | null; createdAt: string; extraFeatures: string[]; removedFeatures: string[]; limitOverrides: Partial<Limits>;
  plan: { id: string; name: string; price: string; currency: string; billingCycle: string; features: string[]; limits: Limits } | null;
  limits: Limits; allocation: string[]; usage: { managerWorkspaces: number; executiveWorkspaces: number; users: number };
  admins: { id: string; name: string; email: string; status: string; mustChangePassword: boolean; lastLoginAt: string | null; createdAt: string }[];
  workspaces: { id: string; name: string; type: string; archived: boolean; users: number }[];
  loginsLast30d: number; activity: { id: string; action: string; actorEmail: string | null; at: string; details: Record<string, unknown> }[];
};
type Plan = { id: string; name: string; status: string; price: string; currency: string; billingCycle: string; features: string[]; limits: Limits; forTenantId: string | null };
type Creds = { username: string; temporaryPassword: string; loginUrl: string; expiresInHours: number };
type TabKey = "subscription" | "capacity" | "features" | "admins" | "workspaces" | "activity";

export default function ClientDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: c, mutate } = useApi<Client>(`/console/clients/${id}`);
  const [tab, setTab] = useState<TabKey>("subscription");
  const [statusTo, setStatusTo] = useState<string | null>(null);
  const toast = useToast();
  if (!c) return <div className="space-y-4"><Skeleton className="h-16" /><Skeleton className="h-40" /><Skeleton className="h-72" /></div>;
  const left = daysUntil(c.status === "TRIAL" ? c.trialEndsAt : c.validUntil);
  return (
    <div>
      <Link href="/console/clients" className="mb-4 inline-flex items-center gap-1.5 text-sm muted hover:text-white"><ArrowLeft className="size-4" />All clients</Link>
      <PageHeader
        title={<>{c.name} <StatusBadge status={c.status} /></>}
        subtitle={<>Super Workspace at <span className="font-mono">/w/{c.slug}</span> · client since {fmtDate(c.createdAt)}</>}
        actions={<>
          {c.status !== "ACTIVE" && <Button variant="soft" icon={<Play className="size-4" />} onClick={() => setStatusTo("ACTIVE")}>Activate</Button>}
          {c.status !== "SUSPENDED" && <Button variant="soft" icon={<Ban className="size-4" />} onClick={() => setStatusTo("SUSPENDED")}>Suspend</Button>}
          {c.status !== "INACTIVE" && <Button variant="ghost" icon={<Power className="size-4" />} onClick={() => setStatusTo("INACTIVE")}>Deactivate</Button>}
        </>}
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <div className="card flex items-center gap-4 p-4"><Ring value={c.usage.managerWorkspaces} max={c.limits.managerWorkspaces} size={74} thickness={8} label={<b className="text-sm">{c.usage.managerWorkspaces}/{c.limits.managerWorkspaces}</b>} color="#fbbf24" /><div className="text-sm"><div className="font-bold">Bid Managers</div><div className="text-xs muted">workspaces in use</div></div></div>
        <div className="card flex items-center gap-4 p-4"><Ring value={c.usage.executiveWorkspaces} max={c.limits.executiveWorkspaces} size={74} thickness={8} label={<b className="text-sm">{c.usage.executiveWorkspaces}/{c.limits.executiveWorkspaces}</b>} color="#f97316" /><div className="text-sm"><div className="font-bold">Bid Executives</div><div className="text-xs muted">workspaces in use</div></div></div>
        <div className="card flex items-center gap-4 p-4"><Ring value={c.usage.users} max={c.limits.users} size={74} thickness={8} label={<b className="text-sm">{c.usage.users}/{c.limits.users}</b>} color="#22d3ee" /><div className="text-sm"><div className="font-bold">Users</div><div className="text-xs muted">accounts</div></div></div>
        <div className="card p-4"><div className="text-xs muted">Plan</div><div className="text-lg font-bold">{c.plan?.name ?? "None"}</div><div className="text-xs muted">{c.allocation.length} features allocated</div></div>
        <div className="card p-4"><div className="text-xs muted">{c.status === "TRIAL" ? "Trial ends" : "Valid until"}</div><div className="text-lg font-bold">{fmtDate(c.status === "TRIAL" ? c.trialEndsAt : c.validUntil)}</div><div className={`text-xs ${left !== null && left < 15 ? "text-amber-300" : "muted"}`}>{left === null ? "No end date" : left < 0 ? `Expired ${-left} days ago` : `${left} days left`} · {c.loginsLast30d} sign-ins in 30 days</div></div>
      </div>
      <div className="mb-5"><Tabs<TabKey> value={tab} onChange={setTab} tabs={[{ key: "subscription", label: "Subscription" }, { key: "capacity", label: "Capacity limits" }, { key: "features", label: "Feature allocation" }, { key: "admins", label: "Administrators" }, { key: "workspaces", label: "Workspaces" }, { key: "activity", label: "Activity" }]} /></div>
      {tab === "subscription" && <Subscription c={c} onSaved={mutate} />}
      {tab === "capacity" && <Capacity c={c} onSaved={mutate} />}
      {tab === "features" && <Allocation c={c} onSaved={mutate} />}
      {tab === "admins" && <Admins c={c} onSaved={mutate} />}
      {tab === "workspaces" && (
        <div className="card overflow-x-auto">
          <table className="tbl text-sm"><thead><tr><th>Workspace</th><th>Level</th><th>People</th><th>State</th></tr></thead>
            <tbody>
              <tr><td className="font-semibold">{c.name} Super Workspace</td><td><Badge tone="accent">Super</Badge></td><td>{c.admins.length} admins</td><td><StatusBadge status={c.status} /></td></tr>
              {c.workspaces.map((w) => <tr key={w.id}><td>{w.name}</td><td><Badge tone={w.type === "MANAGER" ? "warn" : "info"}>{w.type === "MANAGER" ? "Bid Manager" : "Bid Executive"}</Badge></td><td>{w.users}</td><td>{w.archived ? <Badge>Archived</Badge> : <Badge tone="ok">Active</Badge>}</td></tr>)}
            </tbody>
          </table>
          <p className="border-t px-4 py-3 text-xs muted">The Console sees workspace structure and usage only. Client RFQs, bids and prices stay private to the client.</p>
        </div>
      )}
      {tab === "activity" && (
        <div className="card divide-y divide-white/5">
          {!c.activity.length && <p className="p-6 text-sm muted">No console changes recorded for this client yet.</p>}
          {c.activity.map((a) => <div key={a.id} className="flex items-center gap-3 px-4 py-3 text-sm"><span className="size-2 rounded-full bg-amber-400" /><span className="font-semibold">{a.action.replace("platform.", "").replace(/_/g, " ")}</span><span className="muted">{a.actorEmail}</span><span className="ml-auto text-xs muted" title={fmtDateTime(a.at)}>{timeAgo(a.at)}</span></div>)}
        </div>
      )}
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
          <Select value={f.planId} onChange={(e) => setF({ ...f, planId: e.target.value })}>{usable.map((p) => <option key={p.id} value={p.id}>{p.name} · {Number(p.price).toLocaleString(undefined, { style: "currency", currency: p.currency })} / {p.billingCycle.toLowerCase()}{p.status !== "ACTIVE" ? " (inactive)" : ""}</option>)}</Select>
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
        <Field label="Phone"><Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <Field label="Address"><Textarea className="min-h-20" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></Field>
      </div>
    </div>
  );
}

function Capacity({ c, onSaved }: { c: Client; onSaved: () => void }) {
  const toast = useToast();
  const keys: { k: keyof Limits; label: string }[] = [{ k: "managerWorkspaces", label: "Bid Manager workspaces" }, { k: "executiveWorkspaces", label: "Bid Executive workspaces" }, { k: "users", label: "Users" }, { k: "storageGb", label: "Storage (GB)" }];
  const [o, setO] = useState<Record<string, string>>(() => Object.fromEntries(keys.map(({ k }) => [k, c.limitOverrides?.[k] !== undefined ? String(c.limitOverrides[k]) : ""])));
  const [busy, setBusy] = useState(false);
  return (
    <div className="card p-6">
      <p className="mb-5 text-sm muted">Leave a field blank to use the plan limit. Lowering a limit never deletes workspaces or users; the client just cannot add more until it is under the limit.</p>
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {keys.map(({ k, label }) => (
          <Field key={k} label={label} hint={`Plan: ${c.plan?.limits?.[k] ?? "—"} · In effect: ${c.limits[k]}${k === "storageGb" ? " (usage not metered yet)" : ""}`}>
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
        <p className="max-w-2xl text-sm muted">Features this client can use. The Super Workspace can pass these on to its Bid Manager and Bid Executive workspaces, never more. Removing a feature here takes it away from every workspace of this client immediately.</p>
        <div className="flex items-center gap-2"><Badge tone="ok">{extra.length} added</Badge><Badge tone="bad">{removed.length} removed</Badge>
          <Button loading={busy} onClick={async () => { setBusy(true); try { await patch(`/console/clients/${c.id}`, { extraFeatures: extra, removedFeatures: removed }); toast({ tone: "ok", text: "Feature allocation saved" }); onSaved(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false); }}>Save allocation</Button>
        </div>
      </div>
      <FeaturePicker value={sel} onChange={setSel} marks={marks} />
    </div>
  );
}

function Admins({ c, onSaved }: { c: Client; onSaved: () => void }) {
  const toast = useToast();
  const [creds, setCreds] = useState<Creds | null>(null);
  const [adding, setAdding] = useState(false);
  const [n, setN] = useState({ name: "", email: "" });
  const [busy, setBusy] = useState<string | null>(null);
  return (
    <div className="card overflow-hidden">
      <div className="flex items-center justify-between border-b px-4 py-3"><h3 className="font-bold">Super Workspace administrators</h3><Button size="sm" icon={<UserPlus className="size-4" />} onClick={() => setAdding(true)}>Add administrator</Button></div>
      <div className="overflow-x-auto">
        <table className="tbl text-sm"><thead><tr><th>Name</th><th>Username</th><th>State</th><th>Last sign-in</th><th /></tr></thead>
          <tbody>{c.admins.map((a) => (
            <tr key={a.id}><td className="font-semibold">{a.name}</td><td className="font-mono text-xs">{a.email}</td><td>{a.mustChangePassword ? <Badge tone="warn">Waiting for first sign-in</Badge> : <StatusBadge status={a.status} />}</td><td className="text-xs">{a.lastLoginAt ? timeAgo(a.lastLoginAt) : "Never"}</td>
              <td className="text-right"><Button size="sm" variant="outline" loading={busy === a.id} icon={<KeyRound className="size-3.5" />} onClick={async () => { setBusy(a.id); try { setCreds(await post<Creds>(`/console/clients/${c.id}/admins/${a.id}/reset-password`)); onSaved(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(null); }}>Reset password</Button></td></tr>
          ))}</tbody>
        </table>
      </div>
      <Modal open={adding} onClose={() => { setAdding(false); setCreds(null); }} title="Add administrator"
        footer={<><Button variant="ghost" onClick={() => setAdding(false)}>Cancel</Button><Button loading={busy === "new"} onClick={async () => { setBusy("new"); try { setCreds(await post<Creds>(`/console/clients/${c.id}/admins`, n)); setAdding(false); setN({ name: "", email: "" }); onSaved(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(null); }}>Create and get password</Button></>}>
        <div className="space-y-4"><Field label="Name"><Input value={n.name} onChange={(e) => setN({ ...n, name: e.target.value })} /></Field><Field label="Email (username)"><Input type="email" value={n.email} onChange={(e) => setN({ ...n, email: e.target.value })} /></Field></div>
      </Modal>
      <Modal open={!!creds && !adding} onClose={() => setCreds(null)} title="New temporary password" footer={<Button onClick={() => setCreds(null)}>Done</Button>}>{creds && <CredentialsCard {...creds} />}</Modal>
    </div>
  );
}
