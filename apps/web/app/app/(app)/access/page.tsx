"use client";
import { useState } from "react";
import { KeyRound, RotateCcw, Save } from "lucide-react";
import { AccessMatrix, sameGrant, useCapabilities, type Grants } from "@/components/features/AccessMatrix";
import { Button, Empty, PageHeader, Skeleton, errorText, useToast } from "@/components/ui";
import { put } from "@/lib/api";
import { useApi, useMe } from "@/lib/hooks";

type RoleAccess = Record<"admin" | "member", { access: Grants; builtIn: Grants; changed: string[] }>;

/** What everyone with the role Admin or Member starts with. Single people can differ, on their own page under People. */
export default function RoleAccessPage() {
  const { data: me } = useMe();
  const isSuper = me?.level === "super";
  const { data: caps } = useCapabilities();
  const { data, mutate } = useApi<RoleAccess>(isSuper ? "/org/role-access" : null);
  const [draft, setDraft] = useState<Partial<Record<"admin" | "member", Grants>>>({});
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  if (me && !isSuper) return <div className="card"><Empty icon={<KeyRound className="size-7" />} title="Only Super Admins decide what each role may do" /></div>;
  if (!caps || !data) return <Skeleton className="h-96" />;
  const value = (r: "admin" | "member") => draft[r] ?? data[r].access;
  const differs = (a: Grants, b: Grants) => caps.features.some((f) => !sameGrant(a[f.key], b[f.key]));
  const dirty = (["admin", "member"] as const).filter((r) => draft[r] && differs(draft[r]!, data[r].access));
  const save = async () => {
    setBusy(true);
    try { for (const r of dirty) await put(`/org/role-access/${r}`, { access: draft[r] }); await mutate(); setDraft({}); toast({ tone: "ok", text: "Saved. It applies to everyone with the role at once." }); }
    catch (e) { toast({ tone: "bad", text: errorText(e) }); }
    setBusy(false);
  };
  return (
    <div>
      <PageHeader title="Roles and access" subtitle="Super Admins have everything your plan includes. Decide here what Admins and Members start with, and adjust single people under People." actions={<>
        <Button variant="ghost" icon={<RotateCcw className="size-4" />} onClick={() => setDraft({ admin: data.admin.builtIn, member: data.member.builtIn })}>Recommended settings</Button>
        <Button icon={<Save className="size-4" />} disabled={!dirty.length} loading={busy} onClick={save}>Save changes</Button>
      </>} />
      <div className="card overflow-hidden">
        <AccessMatrix caps={caps} columns={(["admin", "member"] as const).map((r) => ({ id: r, role: r, title: r === "admin" ? "Admin" : "Member", value: value(r), onChange: (v) => setDraft({ ...draft, [r]: v }) }))} />
        <p className="border-t px-4 py-3 text-xs muted">You can give only what your plan includes, up to the level the SampBidX Console allows. People with their own setting for a feature keep it. Every change is recorded under Activity.</p>
      </div>
    </div>
  );
}
