"use client";
import { useState } from "react";
import { RotateCcw, Save } from "lucide-react";
import { Button, Field, Modal, Skeleton, Tabs, Textarea, errorText, useToast } from "@/components/ui";
import { post, put } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import type { Role } from "@/lib/people";
import { AccessEditor, changedKeys } from "./Editor";
import { Below } from "./Review";
import type { Change, Grants } from "./kit";

type Staff = "admin" | "member"; type RoleAccess = Record<Staff, { access: Grants; builtIn: Grants; changed: string[] }>;
type Affected = { id: string; name: string; role: Role; changes: Change[] }[];

/** What everyone with the role Admin or Member starts with. Single people can differ. */
export function RoleDefaults() {
  const { data, mutate } = useApi<RoleAccess>("/org/role-access"); const [role, setRole] = useState<Staff>("admin"); const [draft, setDraft] = useState<Partial<Record<Staff, Grants>>>({}); const [plan, setPlan] = useState<Affected | null>(null); const [reason, setReason] = useState(""); const [busy, setBusy] = useState(false); const toast = useToast();
  if (!data) return <Skeleton className="h-96" />;
  const value = draft[role] ?? data[role].access; const dirty = changedKeys(data[role].access, value);
  const look = async () => { setBusy(true); try { setPlan((await post<{ people: Affected }>(`/org/role-access/${role}/plan`, { access: value })).people); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false); };
  const save = async () => { setBusy(true); try { await put(`/org/role-access/${role}`, { access: value, reason: reason || undefined }); await mutate(); setDraft({ ...draft, [role]: undefined }); setPlan(null); setReason(""); toast({ tone: "ok", text: "Saved. It applies to everyone with the role at once." }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false); };
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3"><Tabs value={role} onChange={setRole} tabs={[{ key: "admin", label: "Admin" }, { key: "member", label: "Member" }]} /><p className="min-w-52 flex-1 text-sm muted">Everyone with this role starts here. A person with a setting of their own keeps it.</p><Button variant="ghost" icon={<RotateCcw className="size-4" />} onClick={() => setDraft({ ...draft, [role]: data[role].builtIn })}>Recommended settings</Button><Button icon={<Save className="size-4" />} loading={busy && !plan} disabled={!dirty.length} onClick={look}>Review and save</Button></div>
      <AccessEditor key={role} value={value} onChange={(v) => setDraft({ ...draft, [role]: v })} role={role} lockable />
      <Modal open={!!plan} wide onClose={() => setPlan(null)} title="Check before saving" footer={<><Button variant="ghost" onClick={() => setPlan(null)}>Back</Button><Button loading={busy} onClick={save}>Save for everyone with this role</Button></>}>{plan && <div className="space-y-4">{plan.length ? <Below rows={plan} title="People who gain or lose something" /> : <p className="text-sm muted">Nobody gains or loses anything today. New people start with it.</p>}<Field label="Note for the history"><Textarea className="min-h-20" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field></div>}</Modal>
    </div>
  );
}
