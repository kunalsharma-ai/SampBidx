"use client";
import { Avatar } from "@/components/ui/Avatar";
import { MasterOne } from "@/components/features/MasterPick";
import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, Pencil, Save, Scale, UserPlus, Users } from "lucide-react";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Skeleton, StatusBadge, Textarea, errorText, useToast } from "@/components/ui";
import { HBars } from "@/components/charts";
import { Panel } from "@/components/features/DashboardBits";
import { patch, post } from "@/lib/api";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { fmtDateTime, timeAgo } from "@/lib/format";
import { Bar, Countdown, LOAD_TONE, Metric, One, PeriodPicker, Picker, PriorityBadge, StageBadge, hours, opts, useAct, useLookups, useQuery } from "./bits";
import type { Perf } from "./Dashboards";
import { AssignDialog } from "./RfqDetail";
import { Failed, SearchBox } from "./Work";

const BAND: Record<string, string> = { over: "Overloaded", busy: "Busy", balanced: "Balanced", light: "Has room" };
type Load = { points: number; percent: number; band: string };
type Row = Load & { id: string; name: string; department: string | null; capacity: number; categories: string[]; open: number; urgent: number; overdue: number; dueSoon: number };
type Un = { id: string; ref: string; title: string; priority: string; dueAt: string | null; projectCategory: string | null; suggestion: { userId: string; name: string; reasons: string[] } | null };

export function Workload({ base }: { base: string }) {
  const { data: d, error, mutate } = useApi<{ people: Row[]; unassigned: Un[]; canAssign: boolean }>("/ops/workload", { refreshInterval: 60_000 });
  const [pick, setPick] = useState<Record<string, string>>({}); const [off, setOff] = useState<string[]>([]); const [one, setOne] = useState<Un | null>(null); const { act, busy } = useAct(); const toast = useToast();
  if (error && !d) return <Failed e={error} />;
  if (!d) return <Skeleton className="h-96" />;
  const plan = d.unassigned.filter((u) => !off.includes(u.id) && (pick[u.id] ?? u.suggestion?.userId));
  const assignAll = () => act("all", async () => {
    const by = new Map<string, string[]>(); for (const u of plan) { const w = pick[u.id] ?? u.suggestion!.userId; by.set(w, [...(by.get(w) ?? []), u.id]); }
    let ok = 0; const bad: string[] = [];
    for (const [assigneeId, ids] of by) { const r = await post<{ results: { ok: boolean; ref?: string; message?: string }[] }>("/ops/rfqs/bulk", { ids, action: "assign", assigneeId }); ok += r.results.filter((x) => x.ok).length; bad.push(...r.results.filter((x) => !x.ok).map((x) => `${x.ref}: ${x.message}`)); }
    setPick({}); setOff([]); await mutate(); toast(bad.length ? { tone: "bad", text: `${ok} assigned. Not assigned: ${bad.slice(0, 3).join("; ")}` } : { tone: "ok", text: `${ok} bids assigned. Each person was notified.` });
  });
  return (
    <div>
      <PageHeader title="Workload balancing" subtitle="Open work counted by priority and deadline against what each person can carry. Suggestions use fixed rules, and you decide." />
      <div className="grid gap-5 xl:grid-cols-2">
        <Panel title="Team load">{!d.people.length ? <Empty icon={<Users className="size-6" />} title="No active people in this team" /> : <ul className="space-y-4">{d.people.map((p) => <li key={p.id}><div className="mb-1.5 flex flex-wrap items-center gap-2 text-sm"><Avatar id={p.id} name={p.name} size={28} /><Link href={`${base}/rfqs?executiveId=${p.id}&metric=assigned`} className="font-bold hover:text-(--accent)" data-no-translate>{p.name}</Link><Badge tone={p.band === "over" ? "bad" : p.band === "busy" ? "warn" : p.band === "balanced" ? "ok" : "info"}>{BAND[p.band]}</Badge><span className="ms-auto font-bold tabular-nums">{p.percent}%</span></div><Bar percent={p.percent} tone={LOAD_TONE[p.band]} /><div className="mt-1.5 flex flex-wrap gap-x-4 text-xs muted"><span>{p.open} open</span><span>{p.urgent} critical or high</span><span className={p.overdue ? "font-semibold text-(--bad)" : ""}>{p.overdue} overdue</span><span>{p.dueSoon} due in 48 hours</span><span>{p.points} of {p.capacity} points</span></div></li>)}</ul>}
          <p className="mt-4 border-t pt-3 text-xs muted">Critical, high and near-deadline bids count for more points. Change what one person can carry on their profile.</p></Panel>
        <Panel title={`Unassigned bids (${d.unassigned.length})`} action={d.canAssign && plan.length > 0 && <Button size="sm" icon={<Scale className="size-3.5" />} loading={busy === "all"} onClick={assignAll}>Assign {plan.length} as shown</Button>}>
          {!d.unassigned.length ? <Empty icon={<Scale className="size-6" />} title="Every open bid has an owner" /> : <ul className="divide-y">{d.unassigned.map((u) => <li key={u.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">{d.canAssign && <input type="checkbox" className="size-4 accent-(--accent)" aria-label={`Include ${u.ref}`} checked={!off.includes(u.id)} onChange={(e) => setOff(e.target.checked ? off.filter((x) => x !== u.id) : [...off, u.id])} />}<div className="min-w-48 flex-1"><Link href={`${base}/rfqs/${u.id}`} className="font-semibold hover:text-(--accent)" data-no-translate>{u.title}</Link><div className="flex flex-wrap items-center gap-2 text-xs muted"><span className="whitespace-nowrap font-mono">{u.ref}</span>{u.projectCategory}<PriorityBadge p={u.priority} /><Countdown at={u.dueAt} compact /></div></div>
            {d.canAssign && <div className="w-56"><One label={`Person for ${u.ref}`} clearable={false} options={d.people.map((p) => ({ value: p.id, label: p.name, hint: `${p.percent}%` }))} value={pick[u.id] ?? u.suggestion?.userId ?? ""} onChange={(v) => setPick({ ...pick, [u.id]: v })} />{u.suggestion && (pick[u.id] ?? u.suggestion.userId) === u.suggestion.userId && <div className="mt-1 text-[0.7rem] muted">{u.suggestion.reasons.join(", ")}</div>}</div>}{d.canAssign && <Button size="sm" variant="ghost" onClick={() => setOne(u)}>Details</Button>}</li>)}</ul>}</Panel>
      </div>
      {one && <AssignDialog rfq={one} onClose={() => setOne(null)} onDone={async () => { setOne(null); await mutate(); }} />}
    </div>
  );
}

type Member = { id: string; name: string; email: string; title: string | null; department: string | null; employeeCode: string | null; status: string; phone: string | null; projectCategories: string[]; responsibilities: string | null; capacity: number | null; workspace: { id: string; name: string } | null; manager: string | null; lastLoginAt: string | null; performance: Perf | null; load: Load | null };
type Rights = { users: boolean; profile: boolean };

export function TeamPage({ base }: { base: string }) {
  const { q, set } = useQuery(); const period = q.period ?? "this_month"; const qs = new URLSearchParams({ period, ...(q.from ? { from: q.from } : {}), ...(q.to ? { to: q.to } : {}) }).toString();
  const { data: d, error } = useApi<{ people: Member[]; rights: Rights }>(`/ops/team?${qs}`); const { data: me } = useMe(); const [find, setFind] = useState(""); const [dep, setDep] = useState("");
  if (error && !d) return <Failed e={error} />;
  const deps = [...new Set((d?.people ?? []).map((p) => p.department).filter(Boolean))] as string[]; const rows = (d?.people ?? []).filter((p) => (!dep || p.department === dep) && `${p.name} ${p.email} ${p.employeeCode ?? ""} ${p.title ?? ""}`.toLowerCase().includes(find.toLowerCase()));
  return (
    <div>
      <PageHeader title="Team performance" subtitle="Calculated from the bids each person owns. No estimates." actions={<>{canUse(me, "workload") && <Link href={`${base}/workload`}><Button variant="outline" icon={<Scale className="size-4" />}>Workload</Button></Link>}{d?.rights.users && <Link href={`${base}/people`}><Button icon={<UserPlus className="size-4" />}>Add or manage people</Button></Link>}</>} />
      <div className="mb-4 flex flex-wrap items-center gap-2"><PeriodPicker q={q} set={set} fallback="this_month" /><div className="w-64"><SearchBox value={find} onChange={setFind} placeholder="Name, e-mail or employee ID" /></div>{deps.length > 0 && <Select aria-label="Department" className="h-10! w-44" value={dep} onChange={(e) => setDep(e.target.value)}><option value="">All departments</option>{deps.map((x) => <option key={x}>{x}</option>)}</Select>}</div>
      {!d ? <Skeleton className="h-96" /> : !d.people.length ? <div className="card"><Empty icon={<Users className="size-7" />} title="Nobody to show yet" text="People appear here once they are in one of your teams." /></div> : <>
        <div className="card overflow-x-auto"><table className="tbl text-sm"><thead><tr><th>Person</th><th>Department</th><th>Status</th><th>Load now</th><th>Active</th><th>Assigned</th><th>Submitted</th><th>Won</th><th>Lost</th><th>Win rate</th><th>Overdue</th><th>Follow-ups open</th></tr></thead><tbody>{rows.map((p) => { const x = p.performance; const n = (v: number | undefined, metric: string, list: string) => v ? <Link className="font-semibold hover:underline" href={`${base}/${list}?${qs}&executiveId=${p.id}&metric=${metric}`}>{v}</Link> : <span className="muted">0</span>; return <tr key={p.id}><td><span className="flex items-center gap-2.5"><Avatar id={p.id} name={p.name} size={30} /><Link href={`${base}/team/${p.id}`} className="font-bold hover:text-(--accent)" data-no-translate>{p.name}</Link></span><div className="text-xs muted">{[p.employeeCode, p.title].filter(Boolean).join(" · ") || p.email}</div></td><td>{p.department ?? <span className="muted">Not set</span>}</td><td><StatusBadge status={p.status} /></td><td className="w-36">{p.load ? <><Bar percent={p.load.percent} tone={LOAD_TONE[p.load.band]} /><span className="text-xs tabular-nums muted">{p.load.percent}%</span></> : <span className="muted">–</span>}</td><td>{n(x?.active, "assigned", "rfqs")}</td><td>{x?.assigned ?? 0}</td><td>{n(x?.submitted, "submitted", "submissions")}</td><td>{n(x?.won, "won", "submissions")}</td><td>{n(x?.lost, "lost", "submissions")}</td><td>{x?.winRate === null || !x ? "–" : `${x.winRate}%`}</td><td>{n(x?.overdue, "overdue", "rfqs")}</td><td>{n(x?.followUpsPending, "followups_pending", "follow-up-tasks")}</td></tr>; })}</tbody></table>{!rows.length && <p className="p-6 text-sm muted">Nobody matches this search.</p>}</div>
        <div className="mt-5 grid gap-5 lg:grid-cols-2"><Panel title="Bids won by person"><HBars data={rows.map((p) => ({ label: p.name, value: p.performance?.won ?? 0, sub: p.title ?? "" }))} color="#16a34a" /></Panel><Panel title="Bids submitted by person"><HBars data={rows.map((p) => ({ label: p.name, value: p.performance?.submitted ?? 0, sub: p.title ?? "" }))} color="#0ea5e9" /></Panel></div>
      </>}
    </div>
  );
}

type Profile = { person: Member; rights: Rights; open: { id: string; ref: string; title: string; stage: string; stageLabel: string; priority: string; dueAt: string | null; internalDeadline: string | null; client: string | null }[]; assignments: { id: string; rfq: { id: string; ref: string; title: string; updatedAt: string }; stageLabel: string; role: string; assignedBy: string | null; assignedAt: string; deadline: string | null; priority: string | null; endedAt: string | null; endReason: string | null }[]; followUps: { id: string; nextAction: string; dueAt: string; rfq: { id: string; ref: string } | null }[] };
export function PersonProfile({ base, id }: { base: string; id: string }) {
  const { q, set } = useQuery(); const period = q.period ?? "all"; const qs = new URLSearchParams({ period, ...(q.from ? { from: q.from } : {}), ...(q.to ? { to: q.to } : {}) }).toString();
  const { data: d, error, mutate } = useApi<Profile>(`/ops/team/${id}?${qs}`); const [edit, setEdit] = useState(false); const { act, busy } = useAct();
  if (error && !d) return <Failed e={error} />;
  if (!d) return <Skeleton className="h-96" />;
  const p = d.person, x = p.performance; const go = (list: string, metric: string) => `${base}/${list}?${qs}&executiveId=${id}&metric=${metric}`;
  const info: [string, React.ReactNode][] = [["Employee ID", p.employeeCode], ["E-mail", p.email], ["Phone", p.phone], ["Department", p.department], ["Designation", p.title], ["Team", p.workspace?.name], ["Admin", p.manager], ["Project categories", p.projectCategories.join(", ")], ["Responsibilities", p.responsibilities], ["Last sign-in", p.lastLoginAt ? timeAgo(p.lastLoginAt) : "Never"]];
  return (
    <div>
      <Link href={`${base}/team`} className="mb-4 inline-flex items-center gap-1.5 text-sm muted hover:text-(--text)"><ArrowLeft className="size-4" />Team</Link>
      <PageHeader title={<span className="flex min-w-0 flex-wrap items-center gap-2.5"><Avatar id={p.id} name={p.name} size={40} /><span className="wrap-break-word" data-no-translate>{p.name}</span><StatusBadge status={p.status} /></span>} subtitle={[p.title, p.department].filter(Boolean).join(" · ") || p.email} actions={<><PeriodPicker q={q} set={set} />{d.rights.profile && <Button variant="outline" icon={<Pencil className="size-4" />} onClick={() => setEdit(true)}>Edit profile</Button>}{d.rights.users && <Button variant={p.status === "ACTIVE" ? "ghost" : "primary"} loading={busy === "st"} onClick={() => act("st", async () => { await post(`/org/users/${id}/status`, { active: p.status !== "ACTIVE" }); await mutate(); }, p.status === "ACTIVE" ? "Deactivated and signed out" : "Activated")}>{p.status === "ACTIVE" ? "Deactivate" : "Activate"}</Button>}</>} />
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-5"><Metric label="Active bids" value={x?.active ?? 0} href={go("rfqs", "assigned")} /><Metric label="Assigned" value={x?.assigned ?? 0} href={go("rfqs", "received")} tone="#6366f1" /><Metric label="Completed" value={x?.completed ?? 0} href={go("rfqs", "completed")} tone="#10b981" /><Metric label="Overdue bids" value={x?.overdue ?? 0} href={go("rfqs", "overdue")} tone="#b91c1c" /><Metric label="Follow-ups pending" value={x?.followUpsPending ?? 0} href={go("follow-up-tasks", "followups_pending")} tone="#db2777" /><Metric label="Bids submitted" value={x?.submitted ?? 0} href={go("submissions", "submitted")} tone="#2563eb" /><Metric label="Won bids" value={x?.won ?? 0} href={go("submissions", "won")} tone="#16a34a" /><Metric label="Lost bids" value={x?.lost ?? 0} href={go("submissions", "lost")} tone="#dc2626" /><Metric label="Win rate" text={x?.winRate == null ? "–" : `${x.winRate}%`} sub={x?.winRate == null ? "No decisions yet" : undefined} tone="#0d9488" /><Metric label="Average time to submit" text={x?.submissionHours == null ? "–" : hours(x.submissionHours)} tone="#7c3aed" /></div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 xl:grid-cols-[320px_minmax(0,1fr)]">
        <div className="card h-fit p-5"><h3 className="mb-3 font-bold">Profile</h3><dl className="space-y-2.5 text-sm">{info.map(([l, v]) => <div key={l}><dt className="text-xs muted">{l}</dt><dd className="font-semibold break-words" data-no-translate>{v || <span className="font-normal muted">Not set</span>}</dd></div>)}</dl>{p.load && <div className="mt-4 border-t pt-4"><div className="mb-1.5 flex justify-between text-sm"><span>{BAND[p.load.band]}</span><b>{p.load.percent}%</b></div><Bar percent={p.load.percent} tone={LOAD_TONE[p.load.band]} /></div>}</div>
        <div className="space-y-5">
          <Panel title="Open bids">{!d.open.length ? <p className="text-sm muted">No open bids.</p> : <ul className="divide-y">{d.open.map((r) => <li key={r.id} className="flex flex-wrap items-center gap-2 py-2 text-sm"><Link href={`${base}/rfqs/${r.id}`} className="min-w-40 flex-1 font-semibold hover:text-(--accent)"><span data-no-translate>{r.title}</span><span className="block text-xs font-normal muted">{r.ref} · {r.client}</span></Link><StageBadge stage={r.stage} label={r.stageLabel} /><PriorityBadge p={r.priority} /><Countdown at={r.internalDeadline ?? r.dueAt} /></li>)}</ul>}</Panel>
          {d.followUps.length > 0 && <Panel title="Pending follow-ups"><ul className="divide-y">{d.followUps.map((x) => <li key={x.id} className="flex flex-wrap items-center gap-2 py-2 text-sm"><span className="min-w-40 flex-1" data-no-translate>{x.nextAction}</span>{x.rfq && <Link href={`${base}/rfqs/${x.rfq.id}?tab=followups`} className="text-xs font-semibold text-(--accent)">{x.rfq.ref}</Link>}<Countdown at={x.dueAt} /></li>)}</ul></Panel>}
          <div className="card overflow-x-auto"><h3 className="p-5 pb-2 font-bold">Assignment history</h3><table className="tbl text-sm"><thead><tr><th>Bid</th><th>Role</th><th>Assigned by</th><th>Assigned</th><th>Internal deadline</th><th>Priority</th><th>Status</th><th>Last updated</th></tr></thead><tbody>{d.assignments.map((a) => <tr key={a.id}><td><Link href={`${base}/rfqs/${a.rfq.id}`} className="font-semibold hover:text-(--accent)">{a.rfq.ref}</Link><div className="max-w-56 truncate text-xs muted" data-no-translate>{a.rfq.title}</div></td><td>{a.role.toLowerCase()}</td><td data-no-translate>{a.assignedBy ?? "–"}</td><td className="whitespace-nowrap text-xs">{fmtDateTime(a.assignedAt)}</td><td className="whitespace-nowrap text-xs">{a.deadline ? fmtDateTime(a.deadline) : "–"}</td><td>{a.priority && <PriorityBadge p={a.priority} />}</td><td>{a.stageLabel}{a.endedAt && <div className="text-xs muted">Handed over</div>}</td><td className="text-xs">{timeAgo(a.rfq.updatedAt)}</td></tr>)}</tbody></table>{!d.assignments.length && <p className="p-5 text-sm muted">Nothing assigned yet.</p>}</div>
        </div>
      </div>
      {edit && <EditProfile p={p} onClose={() => setEdit(false)} onDone={async () => { setEdit(false); await mutate(); }} />}
    </div>
  );
}
function EditProfile({ p, onClose, onDone }: { p: Member; onClose: () => void; onDone: () => Promise<void> }) {
  const { data: l } = useLookups(); const [f, setF] = useState({ employeeCode: p.employeeCode ?? "", title: p.title ?? "", department: p.department ?? "", projectCategories: p.projectCategories, responsibilities: p.responsibilities ?? "", capacity: p.capacity ? String(p.capacity) : "" }); const [busy, setBusy] = useState(false); const toast = useToast();
  return (
    <Modal open wide onClose={onClose} title="Edit profile" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button icon={<Save className="size-4" />} loading={busy} onClick={async () => { setBusy(true); try { await patch(`/ops/team/${p.id}`, { ...f, capacity: f.capacity ? Number(f.capacity) : null }); toast({ tone: "ok", text: "Profile saved" }); await onDone(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); setBusy(false); } }}>Save</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2"><Field label="Employee ID"><Input value={f.employeeCode} onChange={(e) => setF({ ...f, employeeCode: e.target.value })} /></Field><Field label="Department"><MasterOne list="departments" label="Department" value={f.department} onChange={(v) => setF({ ...f, department: v, ...(v !== f.department && { title: "" }) })} /></Field><Field label="Designation"><MasterOne list="designations" label="Designation" department={f.department} value={f.title} onChange={(v) => setF({ ...f, title: v })} /></Field><Field label="Capacity (points)" hint="Empty uses the organisation default"><Input type="number" min={1} max={200} value={f.capacity} onChange={(e) => setF({ ...f, capacity: e.target.value })} /></Field><Field label="Project categories" className="sm:col-span-2"><Picker multiple options={opts(l?.projectCategories ?? [])} value={f.projectCategories} onChange={(v) => setF({ ...f, projectCategories: v })} /></Field><Field label="Responsibilities" className="sm:col-span-2"><Textarea value={f.responsibilities} onChange={(e) => setF({ ...f, responsibilities: e.target.value })} /></Field></div>
    </Modal>
  );
}
