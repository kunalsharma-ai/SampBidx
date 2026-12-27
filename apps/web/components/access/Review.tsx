"use client";
import { useEffect, useState, type ReactNode } from "react";
import { motion } from "motion/react";
import { ArrowRight, Ban, CheckCircle2, CornerDownRight, TriangleAlert } from "lucide-react";
import { Button, Field, Modal, Skeleton, Textarea, errorText, useToast } from "@/components/ui";
import { post } from "@/lib/api";
import { ROLE_LABEL, type Role } from "@/lib/people";
import { Avatar, ChangeList, RolePill, STATUS_WORD, mix, useDesk, type Change, type Grants, type Status } from "./kit";

export type Op =
  | { kind: "access"; access: Record<string, Grants[string] | null>; replace?: boolean }
  | { kind: "template"; template: string; until?: string }
  | ({ kind: "role" } & Record<string, unknown>)
  | { kind: "status"; status: Status }
  | { kind: "signout" };
interface Planned { id: string; name: string; email: string; role: Role; status: Status; ok: boolean; problem?: string; toRole?: Role; toStatus?: Status; changes: Change[]; notes: string[] }
interface Plan { people: Planned[]; below: { id: string; name: string; role: Role; through: string; changes: Change[] }[]; totals: { people: number; ready: number; blocked: number; gained: number; lost: number; below: number }; seats: number }
export interface Job { ids: string[]; op: Op; title: string; text?: ReactNode; confirm: string; danger?: boolean; done?: string }

/** The step before every change: who is affected and what exactly they gain or lose. Nothing is saved until it is confirmed. */
export function Review({ job, onClose, onDone }: { job: Job; onClose: () => void; onDone: () => void }) {
  const { at } = useDesk(); const toast = useToast(); const [plan, setPlan] = useState<Plan | null>(null); const [error, setError] = useState(""); const [reason, setReason] = useState(""); const [busy, setBusy] = useState(false); const [ids, setIds] = useState(job.ids);
  useEffect(() => { let live = true; setPlan(null); setError(""); post<Plan>(at("plan"), { userIds: ids, op: job.op }).then((p) => live && setPlan(p), (e) => live && setError(errorText(e))); return () => { live = false; }; }, [ids]); // eslint-disable-line react-hooks/exhaustive-deps
  const go = async () => { setBusy(true); try { await post(at("apply"), { userIds: ids, op: job.op, reason: reason.trim() || undefined }); toast({ tone: "ok", text: job.done ?? "Saved. It applies at once." }); onDone(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); setBusy(false); } };
  const access = job.op.kind === "access" || job.op.kind === "template" || job.op.kind === "role"; const blocked = plan?.people.filter((p) => !p.ok) ?? []; const one = plan?.people.length === 1;
  const nothing = !!plan && access && job.op.kind !== "role" && !plan.totals.gained && !plan.totals.lost && !blocked.length;
  return (
    <Modal open wide onClose={onClose} title={job.title} footer={<><Button variant="ghost" onClick={onClose}>Back</Button>{blocked.length > 0 && blocked.length < ids.length && <Button variant="soft" onClick={() => setIds(plan!.people.filter((p) => p.ok).map((p) => p.id))}>Leave out blocked people</Button>}<Button variant={job.danger ? "danger" : "primary"} loading={busy} disabled={!plan || blocked.length > 0} onClick={go}>{job.confirm}</Button></>}>
      {job.text && <div className="mb-4 text-sm muted">{job.text}</div>}
      {error ? <p className="rounded-xl p-3 text-sm font-semibold text-(--bad)" style={{ background: mix("var(--bad)", 10) }}>{error}</p> : !plan ? <div className="space-y-2"><Skeleton className="h-16" /><Skeleton className="h-28" /></div> : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Fact n={plan.totals.ready} label="People changed" tone="var(--accent)" />
            {access ? <><Fact n={plan.totals.gained} label="Permissions given" tone="var(--ok)" /><Fact n={plan.totals.lost} label="Permissions taken" tone="var(--bad)" /></> : plan.seats > 0 && <Fact n={plan.seats} label="Places used" tone="var(--accent-3)" />}
            {access && <Fact n={plan.totals.below} label="Affected below them" tone="var(--warn)" />}
          </div>
          {nothing && <p className="rounded-xl border p-3 text-sm muted">Nothing changes for these people today. The setting is still recorded.</p>}
          {plan.people.map((p) => (
            <section key={p.id} className="rounded-2xl border p-3.5" style={p.ok ? undefined : { borderColor: mix("var(--bad)", 50) }}>
              <div className="flex flex-wrap items-center gap-3"><Avatar id={p.id} name={p.name} role={p.role} status={p.status} size={38} /><div className="min-w-0 flex-1"><b className="block truncate" data-no-translate>{p.name}</b><span className="block truncate text-xs muted" data-no-translate>{p.email}</span></div>
                {p.toRole && p.toRole !== p.role ? <span className="flex items-center gap-2"><RolePill role={p.role} /><ArrowRight className="size-4 muted rtl:rotate-180" /><RolePill role={p.toRole} /></span> : p.toStatus ? <span className="flex items-center gap-2 text-sm font-bold"><span className="muted">{STATUS_WORD[p.status]}</span><ArrowRight className="size-4 muted rtl:rotate-180" /><span>{STATUS_WORD[p.toStatus]}</span></span> : <RolePill role={p.role} />}
                {p.ok ? <CheckCircle2 className="size-5 text-(--ok)" /> : <Ban className="size-5 text-(--bad)" />}</div>
              {p.problem && <p className="mt-2 text-sm font-semibold text-(--bad)">{p.problem}</p>}
              {p.notes.map((n) => <p key={n} className="mt-2 flex items-start gap-1.5 text-xs muted"><TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-(--warn)" />{n}</p>)}
              {p.changes.length > 0 && <div className="mt-3">{one ? <ChangeList changes={p.changes} /> : <details><summary className="cursor-pointer text-sm font-semibold text-(--accent)"><span className="tabular-nums">{p.changes.length}</span> <span>changes</span></summary><div className="mt-2"><ChangeList changes={p.changes} /></div></details>}</div>}
            </section>))}
          {plan.below.length > 0 && <Below rows={plan.below} />}
          <Field label="Note for the history" hint="Only administrators see it, for example why this was decided."><Textarea className="min-h-20" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        </div>)}
    </Modal>
  );
}
export function Below({ rows, title = "People below them change as well" }: { rows: { id: string; name: string; role: Role; through?: string; changes: Change[] }[]; title?: string }) {
  return (
    <section className="rounded-2xl p-3.5" style={{ background: mix("var(--warn)", 9) }}>
      <div className="flex items-center gap-2 text-sm font-bold"><CornerDownRight className="size-4 text-(--warn)" />{title}</div>
      <p className="mb-2 text-xs muted">Nobody can have more than the administrator above them, so this reaches them in the same moment.</p>
      <div className="space-y-1.5">{rows.slice(0, 50).map((b) => <details key={b.id} className="rounded-xl bg-(--surface-solid) px-3 py-2 text-sm"><summary className="cursor-pointer"><b data-no-translate>{b.name}</b> <span className="muted">{ROLE_LABEL[b.role]}</span> · <span className="tabular-nums">{b.changes.length}</span> <span>changes</span></summary><div className="mt-2"><ChangeList changes={b.changes} /></div></details>)}{rows.length > 50 && <p className="text-xs muted">+{rows.length - 50}</p>}</div>
    </section>
  );
}
export function Fact({ n, label, tone }: { n: number; label: string; tone: string }) {
  return <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="rounded-xl px-3 py-2" style={{ background: mix(tone, 10) }}><div className="text-xl font-extrabold tabular-nums" style={{ color: `color-mix(in oklab, ${tone} 70%, var(--text))` }}>{n}</div><div className="text-xs muted">{label}</div></motion.div>;
}
