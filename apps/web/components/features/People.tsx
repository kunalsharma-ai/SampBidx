"use client";
import { useState } from "react";
import { KeyRound, LogOut, Search, ShieldCheck, Unlock, UserPlus, Users } from "lucide-react";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Skeleton, StatusBadge, errorText, useToast } from "@/components/ui";
import { CredentialsCard } from "./Credentials";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { patch, post } from "@/lib/api";
import { timeAgo } from "@/lib/format";

type Person = { id: string; name: string; email: string; title: string | null; tenantRole: string; workspace: { id: string; name: string; type: string } | null; status: string; mustChangePassword: boolean; mfaEnabled: boolean; locked: boolean; lastLoginAt: string | null };
type Ws = { id: string; name: string; type: string; archived: boolean };
type Creds = { username: string; temporaryPassword: string; loginUrl?: string; expiresInHours?: number };

export function PeoplePanel({ title = "People", subtitle }: { title?: string; subtitle?: string }) {
  const { data: me } = useMe();
  const [q, setQ] = useState("");
  const { data, mutate, isLoading } = useApi<Person[]>(`/workspace/users${q ? `?q=${encodeURIComponent(q)}` : ""}`);
  const { data: ws } = useApi<Ws[]>("/workspace/workspaces");
  const [adding, setAdding] = useState(false);
  const [creds, setCreds] = useState<Creds | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const toast = useToast();
  const canEdit = canUse(me, "users", "edit");
  const isSuper = me?.level === "super";
  const act = async (id: string, fn: () => Promise<unknown>, ok: string) => { setBusy(id); try { await fn(); mutate(); toast({ tone: "ok", text: ok }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(null); };

  return (
    <div>
      <PageHeader title={title} subtitle={subtitle ?? "Everyone who can sign in, the workspace they work in, and their sign-in state."} actions={canEdit && <Button icon={<UserPlus className="size-4" />} onClick={() => setAdding(true)}>Add person</Button>} />
      <div className="card overflow-hidden">
        <div className="flex items-center gap-2 border-b px-4 py-3"><Search className="size-4 muted" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or email" className="flex-1 bg-transparent text-sm outline-none" aria-label="Search people" /></div>
        {isLoading && !data ? <div className="space-y-2 p-4">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-12" />)}</div> : !data?.length ? (
          <Empty icon={<Users className="size-7" />} title="No people yet" text="Add people and SampBidX gives you a temporary password to share with each of them." />
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl text-sm">
              <thead><tr><th>Person</th><th>Workspace</th><th>State</th><th>Security</th><th>Last sign-in</th>{canEdit && <th />}</tr></thead>
              <tbody>{data.map((p) => (
                <tr key={p.id}>
                  <td><div className="font-semibold">{p.name}</div><div className="text-xs muted">{p.email}{p.title ? ` · ${p.title}` : ""}</div></td>
                  <td>{p.tenantRole === "SUPER_ADMIN" ? <Badge tone="accent">Super Workspace admin</Badge> : p.workspace ? <span className="flex items-center gap-1.5"><Badge tone={p.workspace.type === "MANAGER" ? "warn" : "info"}>{p.workspace.type === "MANAGER" ? "Manager" : "Executive"}</Badge>{p.workspace.name}</span> : "—"}</td>
                  <td>{p.locked ? <Badge tone="bad">Locked out</Badge> : p.mustChangePassword ? <Badge tone="warn">Must set password</Badge> : <StatusBadge status={p.status} />}</td>
                  <td>{p.mfaEnabled ? <span className="flex items-center gap-1 text-xs text-(--ok)"><ShieldCheck className="size-3.5" />Two-step on</span> : <span className="text-xs muted">Password only</span>}</td>
                  <td className="text-xs">{p.lastLoginAt ? timeAgo(p.lastLoginAt) : "Never"}</td>
                  {canEdit && <td className="whitespace-nowrap text-right">{p.id !== me?.id && (p.tenantRole !== "SUPER_ADMIN" || isSuper) && <div className="flex justify-end gap-1">
                    {p.locked && <Button size="sm" variant="ghost" icon={<Unlock className="size-3.5" />} loading={busy === p.id + "u"} onClick={() => act(p.id + "u", () => post(`/workspace/users/${p.id}/unlock`), "Unlocked")}>Unlock</Button>}
                    <Button size="sm" variant="ghost" icon={<KeyRound className="size-3.5" />} loading={busy === p.id + "r"} onClick={async () => { setBusy(p.id + "r"); try { setCreds(await post<Creds>(`/workspace/users/${p.id}/reset-password`)); mutate(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(null); }}>Reset password</Button>
                    <Button size="sm" variant="ghost" icon={<LogOut className="size-3.5" />} loading={busy === p.id + "s"} onClick={() => act(p.id + "s", () => post(`/workspace/users/${p.id}/revoke-sessions`), "Signed out everywhere")}>Sign out</Button>
                    <Button size="sm" variant={p.status === "ACTIVE" ? "outline" : "soft"} loading={busy === p.id + "t"} onClick={() => act(p.id + "t", () => patch(`/workspace/users/${p.id}`, { status: p.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE" }), p.status === "ACTIVE" ? "Suspended and signed out" : "Reactivated")}>{p.status === "ACTIVE" ? "Suspend" : "Reactivate"}</Button>
                  </div>}</td>}
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </div>
      <AddPerson open={adding} onClose={() => setAdding(false)} workspaces={(ws ?? []).filter((w) => !w.archived)} canSuper={isSuper} onCreated={(c) => { setAdding(false); setCreds(c); mutate(); }} />
      <Modal open={!!creds} onClose={() => setCreds(null)} title="Share these sign-in details" footer={<Button onClick={() => setCreds(null)}>Done</Button>}>{creds && <CredentialsCard {...creds} />}</Modal>
    </div>
  );
}

function AddPerson({ open, onClose, workspaces, canSuper, onCreated }: { open: boolean; onClose: () => void; workspaces: Ws[]; canSuper: boolean; onCreated: (c: Creds) => void }) {
  const [f, setF] = useState({ name: "", email: "", title: "", workspaceId: "", superAdmin: false });
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  return (
    <Modal open={open} onClose={onClose} title="Add person" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={async () => {
      setBusy(true);
      try { const r = await post<Creds>("/workspace/users", { name: f.name, email: f.email, title: f.title || undefined, superAdmin: f.superAdmin, workspaceId: f.superAdmin ? null : f.workspaceId || null }); setF({ name: "", email: "", title: "", workspaceId: "", superAdmin: false }); onCreated(r); }
      catch (e) { toast({ tone: "bad", text: errorText(e) }); }
      setBusy(false);
    }}>Create and get password</Button></>}>
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2"><Field label="Full name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field><Field label="Email (username)"><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field></div>
        <Field label="Job title"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Bid Executive, Pricing Analyst…" /></Field>
        {canSuper && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.superAdmin} onChange={(e) => setF({ ...f, superAdmin: e.target.checked })} /> Make this person a Super Workspace administrator</label>}
        {!f.superAdmin && <Field label="Workspace" hint="The person gets exactly the features that workspace has."><Select value={f.workspaceId} onChange={(e) => setF({ ...f, workspaceId: e.target.value })}><option value="">Choose a workspace</option>{workspaces.map((w) => <option key={w.id} value={w.id}>{w.type === "MANAGER" ? "Bid Manager" : "Bid Executive"} · {w.name}</option>)}</Select></Field>}
      </div>
    </Modal>
  );
}
