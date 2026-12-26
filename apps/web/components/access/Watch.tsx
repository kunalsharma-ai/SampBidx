"use client";
import { useState } from "react";
import { motion } from "motion/react";
import { ArrowRight, Check, ChevronLeft, ChevronRight, Inbox, LogOut, MonitorSmartphone, Search, ShieldCheck, Undo2, X } from "lucide-react";
import { actionInfo, type AccessAction } from "@sampbidx/core";
import { Badge, Button, Empty, Field, Modal, PageHeader, Select, Skeleton, Tabs, Textarea, errorText, useToast } from "@/components/ui";
import { post } from "@/lib/api";
import { fmtDateTime, timeAgo } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { Role } from "@/lib/people";
import { Until } from "./Editor";
import { RestoreDialog } from "./History";
import { PersonPanel, device } from "./Person";
import { AccessPill, Avatar, RolePill, mix, useDesk, type State, type Status } from "./kit";

interface Limited { id: string; name: string; email: string; role: Role; status: Status; manager: string | null; items: { feature: string; name: string; module: string; usual: State; now: State; why: "own" | "above" | "locked"; by: string | null; at: string | null; reason: string | null; changeId: string | null }[] }
const WHY = { own: ["Set for this person", "accent"], above: ["Because of the level above", "warn"], locked: ["Locked", "bad"] } as const;

/** Where people have less than their role normally gives, why, and the way back. */
export function Restrictions({ embedded }: { embedded?: boolean }) {
  const desk = useDesk(); const { data, mutate } = useApi<Limited[]>(desk.at("restrictions")); const [q, setQ] = useState(""); const [why, setWhy] = useState(""); const [open, setOpen] = useState<string | null>(null); const [back, setBack] = useState<{ id: string; subject: string; names: string[] } | null>(null);
  const list = (data ?? []).map((p) => ({ ...p, items: p.items.filter((i) => (!why || i.why === why) && (!q || `${p.name} ${i.name} ${i.module}`.toLowerCase().includes(q.toLowerCase()))) })).filter((p) => p.items.length);
  return (
    <div>
      {!embedded && <PageHeader title="Restrictions & revocation" subtitle="Everyone who has less than their role normally gives, who decided it and why. Revoked access can be put back from here." />}
      <div className="mb-4 flex flex-wrap gap-2"><label className="flex min-w-52 flex-1 items-center gap-2 rounded-xl border bg-(--surface-solid) px-3 py-2"><Search className="size-4 muted" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Person, module or feature" aria-label="Person, module or feature" className="w-full bg-transparent text-sm outline-none" /></label><Select aria-label="Why" className="h-10! w-56 py-0! text-sm" value={why} onChange={(e) => setWhy(e.target.value)}><option value="">Every reason</option>{Object.entries(WHY).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</Select></div>
      {!data ? <Skeleton className="h-80" /> : !list.length ? <div className="card"><Empty icon={<ShieldCheck className="size-7" />} title="No restrictions" text={q || why ? "Nothing matches." : "Everybody has what their role normally gives."} /></div> : (
        <div className="grid items-start gap-4 xl:grid-cols-2">{list.map((p, n) => (
          <motion.section key={p.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(n, 10) * 0.03 }} className="card p-4">
            <button type="button" onClick={() => setOpen(p.id)} className="mb-3 flex w-full items-center gap-3 text-start"><Avatar id={p.id} name={p.name} role={p.role} status={p.status} size={38} /><span className="min-w-0 flex-1"><b className="block truncate hover:text-(--accent)" data-no-translate>{p.name}</b>{p.manager && <span className="text-xs muted"><span>Access comes from</span> <span data-no-translate>{p.manager}</span></span>}</span><RolePill role={p.role} /></button>
            <ul className="scroll-thin max-h-96 space-y-1.5 overflow-y-auto">{p.items.map((i) => <li key={i.feature} className="rounded-xl border px-3 py-2 text-sm"><div className="flex flex-wrap items-center gap-2"><span className="min-w-32 flex-1"><b>{i.name}</b> <span className="text-xs muted">{i.module}</span></span><AccessPill feature={i.feature} s={i.usual} className="opacity-60" /><ArrowRight className="size-3.5 muted rtl:rotate-180" /><AccessPill feature={i.feature} s={i.now} /></div><div className="mt-1 flex flex-wrap items-center gap-2 text-xs muted"><Badge tone={WHY[i.why][1]}>{WHY[i.why][0]}</Badge>{i.by && <span><span data-no-translate>{i.by}</span> · {timeAgo(i.at)}</span>}{i.reason && <span className="font-semibold text-(--text)" data-no-translate>{i.reason}</span>}{i.changeId && i.why === "own" && desk.may("manage") && <button type="button" onClick={() => setBack({ id: i.changeId!, subject: p.name, names: [i.name] })} className="ms-auto inline-flex items-center gap-1 font-bold text-(--accent)"><Undo2 className="size-3.5" />Restore</button>}</div></li>)}</ul>
          </motion.section>))}</div>)}
      {open && <PersonPanel id={open} onClose={() => setOpen(null)} onChanged={() => void mutate()} onMail={() => {}} onOpen={setOpen} />}
      {back && <RestoreDialog h={back} onClose={() => setBack(null)} onDone={() => { setBack(null); void mutate(); }} />}
    </div>
  );
}

interface Request { id: string; userId: string; feature: string; featureName: string; level: string; actions: AccessAction[]; reason: string; until: string | null; status: "PENDING" | "APPROVED" | "DECLINED" | "CANCELLED"; decidedBy: string | null; decidedAt: string | null; decisionNote: string | null; createdAt: string; person: { id: string; name: string; role: Role; title: string | null }; mine: boolean; canDecide: boolean }
export const REQUEST_STATE: Record<Request["status"], [string, "warn" | "ok" | "bad" | "neutral"]> = { PENDING: ["Waiting", "warn"], APPROVED: ["Approved", "ok"], DECLINED: ["Declined", "bad"], CANCELLED: ["Withdrawn", "neutral"] };

/** Requests for more access, decided by the administrator above. */
export function Requests() {
  const desk = useDesk(); const [tab, setTab] = useState<"PENDING" | "ALL">("PENDING"); const { data, mutate } = useApi<Request[]>(desk.at(`requests${tab === "PENDING" ? "?status=PENDING" : ""}`), { keepPreviousData: false }); const [on, setOn] = useState<{ r: Request; approve: boolean } | null>(null); const [open, setOpen] = useState<string | null>(null);
  return (
    <div>
      <PageHeader title="Access requests" subtitle="People ask for a feature they need. Approve it, for good or for a time, or decline it with a note." />
      <div className="mb-4"><Tabs value={tab} onChange={setTab} tabs={[{ key: "PENDING", label: "Waiting" }, { key: "ALL", label: "All" }]} /></div>
      {!data ? <Skeleton className="h-60" /> : !data.length ? <div className="card"><Empty icon={<Inbox className="size-7" />} title="No requests" text="When somebody asks for access, it appears here and you are notified." /></div> : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{data.map((r, i) => (
          <motion.article key={r.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 10) * 0.03 }} className="card flex flex-col p-4">
            <div className="flex items-center gap-3"><Avatar id={r.userId} name={r.person.name} role={r.person.role} size={40} /><button type="button" onClick={() => setOpen(r.userId)} className="min-w-0 flex-1 text-start"><b className="block truncate hover:text-(--accent)" data-no-translate>{r.person.name}</b><span className="text-xs muted">{timeAgo(r.createdAt)}</span></button><Badge tone={REQUEST_STATE[r.status][1]}>{REQUEST_STATE[r.status][0]}</Badge></div>
            <div className="mt-3 rounded-xl p-3 text-sm" style={{ background: mix("var(--accent)", 7) }}><b>{r.featureName}</b><div className="mt-1 text-xs muted">{r.actions.map((a) => actionInfo(r.feature, a).name).join(", ")}</div>{r.until && <div className="mt-1 text-xs"><span className="muted">Until</span> <b>{fmtDateTime(r.until)}</b></div>}</div>
            <p className="mt-3 flex-1 text-sm" data-no-translate>{r.reason}</p>
            {r.decidedBy && <p className="mt-2 text-xs muted"><span data-no-translate>{r.decidedBy}</span> · {fmtDateTime(r.decidedAt)}{r.decisionNote && <> · <span data-no-translate>{r.decisionNote}</span></>}</p>}
            {r.canDecide && <div className="mt-4 flex gap-2">{desk.may("manage") && <><Button size="sm" icon={<Check className="size-3.5" />} disabled={!r.mine} title={r.mine ? undefined : "You do not have this yourself"} onClick={() => setOn({ r, approve: true })}>Approve</Button><Button size="sm" variant="ghost" icon={<X className="size-3.5" />} onClick={() => setOn({ r, approve: false })}>Decline</Button></>}</div>}
            {r.canDecide && !r.mine && <p className="mt-2 text-xs muted">You do not have this feature yourself, so somebody above you has to decide.</p>}
          </motion.article>))}</div>)}
      {on && <Decide r={on.r} approve={on.approve} onClose={() => setOn(null)} onDone={() => { setOn(null); void mutate(); }} />}
      {open && <PersonPanel id={open} onClose={() => setOpen(null)} onChanged={() => void mutate()} onMail={() => {}} onOpen={setOpen} />}
    </div>
  );
}
function Decide({ r, approve, onClose, onDone }: { r: Request; approve: boolean; onClose: () => void; onDone: () => void }) {
  const desk = useDesk(); const toast = useToast(); const [note, setNote] = useState(""); const [until, setUntil] = useState<string | undefined>(r.until ?? undefined); const [timed, setTimed] = useState(!!r.until); const [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); try { await post(desk.at(`requests/${r.id}/decide`), { approve, note: note || undefined, ...(approve ? { until: timed ? until : null } : {}) }); toast({ tone: "ok", text: approve ? "Approved. It applies at once." : "Declined. The person is told." }); onDone(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); setBusy(false); } };
  return (
    <Modal open onClose={onClose} title={approve ? "Give this access?" : "Decline this request?"} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant={approve ? "primary" : "danger"} loading={busy} disabled={approve && timed && !until} onClick={go}>{approve ? "Approve" : "Decline"}</Button></>}>
      <p className="mb-4 text-sm"><b data-no-translate>{r.person.name}</b> · <b>{r.featureName}</b> · <span className="muted">{r.actions.map((a) => actionInfo(r.feature, a).name).join(", ")}</span></p>
      {approve && <><label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" className="size-4 accent-(--accent)" checked={timed} onChange={(e) => setTimed(e.target.checked)} />Only for a limited time</label>{timed && <Until value={until} onChange={setUntil} />}</>}
      <div className="mt-4"><Field label="Note for the person"><Textarea className="min-h-20" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field></div>
    </Modal>
  );
}

interface SignIn { id: string; userId: string | null; name: string; role: Role | null; success: boolean; reason: string | null; ip: string | null; userAgent: string | null; at: string }
interface Session { id: string; userId: string; name: string; role: Role; ip: string | null; userAgent: string | null; method: string | null; createdAt: string; lastSeenAt: string; current: boolean }
/** Who is signed in now, on which device, and every sign-in with its result. */
export function SignIns({ embedded }: { embedded?: boolean }) {
  const desk = useDesk(); const toast = useToast(); const [q, setQ] = useState(""); const [result, setResult] = useState(""); const [page, setPage] = useState(1); const [open, setOpen] = useState<string | null>(null);
  const { data, mutate } = useApi<{ total: number; pageSize: number; items: SignIn[]; sessions: Session[] }>(desk.at(`sign-ins?${new URLSearchParams({ page: String(page), ...(q.trim() ? { q: q.trim() } : {}), ...(result ? { result } : {}) })}`)); const pages = Math.max(1, Math.ceil((data?.total ?? 0) / (data?.pageSize ?? 40)));
  const end = async (s: Session) => { try { await post(desk.at(`sessions/${s.id}/end`)); await mutate(); toast({ tone: "ok", text: "Session ended" }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  return (
    <div>
      {!embedded && <PageHeader title="Sign-in & activity" subtitle="Open sessions with their device, and every successful and failed sign-in." />}
      <div className="mb-4 flex flex-wrap gap-2"><label className="flex min-w-52 flex-1 items-center gap-2 rounded-xl border bg-(--surface-solid) px-3 py-2"><Search className="size-4 muted" /><input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Find a person" aria-label="Find a person" className="w-full bg-transparent text-sm outline-none" /></label><Select aria-label="Result" className="h-10! w-44 py-0! text-sm" value={result} onChange={(e) => { setResult(e.target.value); setPage(1); }}><option value="">Any result</option><option value="ok">Signed in</option><option value="failed">Failed</option></Select></div>
      {!data ? <Skeleton className="h-80" /> : <div className="grid items-start gap-5 xl:grid-cols-2">
        <section className="card p-4"><h2 className="mb-3 flex items-center gap-2 font-bold"><span>Open sessions</span><Badge tone="ok"><span className="access-live size-1.5 rounded-full bg-(--ok)" />{data.sessions.length}</Badge></h2>{!data.sessions.length ? <p className="text-sm muted">Nobody is signed in.</p> : <ul className="scroll-thin max-h-[60vh] divide-y overflow-y-auto">{data.sessions.map((s) => <li key={s.id} className="flex flex-wrap items-center gap-3 py-2.5 text-sm"><Avatar id={s.id} name={s.name} role={s.role} size={34} /><button type="button" onClick={() => setOpen(s.userId)} className="min-w-32 flex-1 text-start"><b className="block hover:text-(--accent)" data-no-translate>{s.name}</b><span className="inline-flex items-center gap-1 text-xs muted"><MonitorSmartphone className="size-3" />{device(s.userAgent)} · {s.ip}</span></button><span className="text-xs muted">{timeAgo(s.lastSeenAt)}</span>{s.current ? <Badge tone="accent">This device</Badge> : desk.may("edit") && <Button size="sm" variant="ghost" icon={<LogOut className="size-3.5" />} onClick={() => end(s)}>End</Button>}</li>)}</ul>}</section>
        <section className="card p-4"><h2 className="mb-3 font-bold">Sign-ins</h2>{!data.items.length ? <p className="text-sm muted">Nothing recorded yet.</p> : <ul className="divide-y">{data.items.map((l) => <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm"><Badge tone={l.success ? "ok" : "bad"}>{l.success ? "Signed in" : "Failed"}</Badge><b className="min-w-28 flex-1" data-no-translate>{l.name}</b><span className="text-xs muted">{l.reason ? l.reason.replace(/_/g, " ").toLowerCase() : device(l.userAgent)}</span><span className="text-xs muted">{l.ip}</span><span className="whitespace-nowrap text-xs muted">{fmtDateTime(l.at)}</span></li>)}</ul>}
          {pages > 1 && <div className="mt-3 flex items-center justify-end gap-3 text-sm"><span className="muted tabular-nums">{page} / {pages}</span><Button size="sm" variant="soft" aria-label="Previous page" disabled={page === 1} onClick={() => setPage(page - 1)}><ChevronLeft className="size-4" /></Button><Button size="sm" variant="soft" aria-label="Next page" disabled={page >= pages} onClick={() => setPage(page + 1)}><ChevronRight className="size-4" /></Button></div>}</section>
      </div>}
      {open && <PersonPanel id={open} onClose={() => setOpen(null)} onChanged={() => void mutate()} onMail={() => {}} onOpen={setOpen} />}
    </div>
  );
}
