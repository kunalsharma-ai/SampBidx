"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { motion } from "motion/react";
import { ArrowLeft, Building2, ChevronLeft, ChevronRight, Crown, Gauge, Save, Search, SlidersHorizontal, Users } from "lucide-react";
import { MailOutcome } from "@/components/features/Invitation";
import { AnimatedNumber, Badge, Button, Empty, Field, Modal, PageHeader, Select, Skeleton, Tabs, Textarea, errorText, useToast } from "@/components/ui";
import { post, put } from "@/lib/api";
import { cx, timeAgo } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { Role } from "@/lib/people";
import { Allocation } from "./Allocation";
import { Directory, type Outcome } from "./Directory";
import { AccessEditor, changedKeys } from "./Editor";
import { HistoryList } from "./History";
import { AccessOverview } from "./Overview";
import { PersonPanel } from "./Person";
import { Below } from "./Review";
import { Restrictions, SignIns } from "./Watch";
import { Avatar, ConsoleDesk, RolePill, STATUS_WORD, mix, type Capabilities, type Change, type Feature, type Grants, type Level, type Module, type Status } from "./kit";

interface Item { id: string; name: string; email: string; title: string | null; role: Role; primary: boolean; status: Status; pending: boolean; mfaEnabled: boolean; lastLoginAt: string | null; client: { id: string; name: string; status: string } }
interface Platform { total: number; page: number; pageSize: number; counts: Record<"all" | "active" | "invited" | "suspended" | "inactive" | "archived" | "owners", number>; items: Item[]; clients: { id: string; name: string; status: string; users: number; limits: number; owner: { id: string; name: string; status: Status } | null }[] }
type Tab = "overview" | "users" | "limits" | "modules" | "restrictions" | "signins" | "history" | "closed";
const TABS: [Tab, string][] = [["overview", "Overview"], ["users", "People"], ["limits", "Modules & limits"], ["modules", "Module allocation"], ["restrictions", "Restrictions"], ["signins", "Sign-ins"], ["history", "Permission history"], ["closed", "Suspended"]];

/** The Console Admin's view of every user of the platform, and of the users and access of one client. */
export function ConsoleAccess() {
  const params = useSearchParams(); const router = useRouter(); const client = params.get("client"); const tab = (params.get("tab") as Tab) ?? "overview"; const { data } = useApi<Platform>("/console/access/users?pageSize=1");
  const go = (c: string | null, t: Tab = "overview") => router.push(c ? `/console/users?client=${c}&tab=${t}` : "/console/users"); const now = data?.clients.find((c) => c.id === client);
  if (!client) return <PlatformUsers go={go} />;
  return (
    <ConsoleDesk client={client} key={client}>
      <PageHeader title={<span data-no-translate>{now?.name ?? "…"}</span>} subtitle="Users and access of this client. Bids, prices and clients of the organisation are not shown here." actions={<><Button variant="ghost" icon={<ArrowLeft className="size-4 rtl:rotate-180" />} onClick={() => go(null)}>All users</Button><Select aria-label="Client" className="h-10! w-56 py-0! text-sm" value={client} onChange={(e) => go(e.target.value, tab)}>{data?.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></>} />
      <div className="scroll-none mb-6 overflow-x-auto"><Tabs<Tab> value={tab} onChange={(t) => go(client, t)} tabs={TABS.map(([key, label]) => ({ key, label }))} /></div>
      {tab === "overview" && <AccessOverview embedded go={(t) => go(client, t as Tab)} />}{tab === "users" && <Directory embedded />}{tab === "closed" && <Directory embedded group="closed" />}{tab === "limits" && <Limits client={client} />}
      {tab === "modules" && <Allocation embedded />}{tab === "restrictions" && <Restrictions embedded />}{tab === "signins" && <SignIns embedded />}{tab === "history" && <HistoryList />}
    </ConsoleDesk>
  );
}

function PlatformUsers({ go }: { go: (c: string, t?: Tab) => void }) {
  const [text, setText] = useState(""); const [q, setQ] = useState(""); const [role, setRole] = useState(""); const [status, setStatus] = useState(""); const [client, setClient] = useState(""); const [page, setPage] = useState(1); const [open, setOpen] = useState<Item | null>(null); const [outcome, setOutcome] = useState<Outcome | null>(null);
  useEffect(() => { const t = setTimeout(() => { setQ(text.trim()); setPage(1); }, 250); return () => clearTimeout(t); }, [text]);
  const { data, mutate } = useApi<Platform>(`/console/access/users?${new URLSearchParams({ page: String(page), pageSize: "30", ...Object.fromEntries(Object.entries({ q, role, status, client }).filter(([, v]) => v)) })}`); const pages = Math.max(1, Math.ceil((data?.total ?? 0) / 30));
  const facts: [string, number, string, string][] = data ? [["All users", data.counts.all, "", "var(--accent-3)"], ["Active", data.counts.active, "ACTIVE", "var(--ok)"], ["Invited", data.counts.invited, "INVITED", "var(--warn)"], ["Suspended", data.counts.suspended, "SUSPENDED", "var(--bad)"], ["Deactivated", data.counts.inactive, "INACTIVE", "var(--muted)"], ["Archived", data.counts.archived, "ARCHIVED", "var(--muted)"]] : [];
  const filter = (f: (v: string) => void) => (e: { target: { value: string } }) => { f(e.target.value); setPage(1); };
  return (
    <div className="space-y-6">
      <PageHeader title="Users & access" subtitle="Every user of the platform. Choose a client to manage its primary Super Admin, its people and how far its modules go." />
      {!data ? <Skeleton className="h-96" /> : <>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">{facts.map(([l, n, s, tone], i) => <motion.button key={l} type="button" aria-pressed={status === s} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }} onClick={() => { setStatus(s); setPage(1); }} className={cx("card p-4 text-start", status === s && "ring-2 ring-(--accent)")}><AnimatedNumber value={n} className="text-2xl font-extrabold" /><span className="mt-0.5 flex items-center gap-1.5 text-xs muted"><span className="size-2 rounded-full" style={{ background: tone }} />{l}</span></motion.button>)}</div>
        <section><h2 className="mb-3 font-bold">Clients and their primary Super Admin</h2><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{data.clients.map((c, i) => <motion.article key={c.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 9) * 0.03 }} className="card p-4">
          <div className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-xl text-(--accent)" style={{ background: mix("var(--accent)", 14) }}><Building2 className="size-5" /></span><div className="min-w-0 flex-1"><b className="block truncate" data-no-translate>{c.name}</b><span className="text-xs muted"><span className="tabular-nums">{c.users}</span> <span>{c.users === 1 ? "person" : "people"}</span></span></div>{c.limits > 0 && <Badge tone="warn">{c.limits} limited</Badge>}</div>
          <div className="mt-3 flex items-center gap-2 border-t pt-3 text-sm">{c.owner ? <><Crown className="size-4 text-(--accent)" /><span className="min-w-0 flex-1 truncate" data-no-translate>{c.owner.name}</span>{c.owner.status !== "ACTIVE" && <Badge tone="bad">{STATUS_WORD[c.owner.status]}</Badge>}</> : <span className="muted">No primary Super Admin</span>}</div>
          <div className="mt-3 flex flex-wrap gap-2"><Button size="sm" icon={<Users className="size-3.5" />} onClick={() => go(c.id)}>Manage users</Button><Button size="sm" variant="outline" icon={<Gauge className="size-3.5" />} onClick={() => go(c.id, "limits")}>Modules & limits</Button></div></motion.article>)}</div></section>
        <section className="card overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 border-b p-3"><label className="flex min-w-52 flex-1 items-center gap-2 rounded-xl border px-3 py-2"><Search className="size-4 muted" /><input value={text} onChange={(e) => setText(e.target.value)} placeholder="Name, e-mail or client" aria-label="Search people" className="w-full bg-transparent text-sm outline-none" /></label>
            <Select aria-label="Client" className="h-10! w-44 py-0! text-sm" value={client} onChange={filter(setClient)}><option value="">All clients</option>{data.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
            <Select aria-label="Role" className="h-10! w-48 py-0! text-sm" value={role} onChange={filter(setRole)}><option value="">Every role</option><option value="PRIMARY">Primary Super Admin</option><option value="SUPER_ADMIN">Super Admin</option><option value="ADMIN">Admin</option><option value="MEMBER">Member</option></Select></div>
          {!data.items.length ? <Empty icon={<Users className="size-7" />} title="Nobody here" text="No one matches this search." /> : <div className="overflow-x-auto"><table className="tbl text-sm"><thead><tr>{["Person", "Client", "Role", "Status", "Two-step", "Last sign-in"].map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{data.items.map((p) => <tr key={p.id} className="cursor-pointer" onClick={() => setOpen(p)}><td><span className="flex items-center gap-3"><Avatar id={p.id} name={p.name} role={p.role} primary={p.primary} status={p.status} pending={p.pending} size={34} /><span><button type="button" className="text-start font-semibold hover:text-(--accent)" data-no-translate>{p.name}</button><span className="block text-xs muted" data-no-translate>{p.email}</span></span></span></td><td data-no-translate>{p.client.name}</td><td><RolePill role={p.role} primary={p.primary} /></td><td><Badge tone={p.status !== "ACTIVE" ? (p.status === "SUSPENDED" ? "bad" : "neutral") : p.pending ? "warn" : "ok"}>{p.status === "ACTIVE" && p.pending ? "Invited" : STATUS_WORD[p.status]}</Badge></td><td>{p.mfaEnabled ? <Badge tone="ok">On</Badge> : <span className="muted">Off</span>}</td><td className="whitespace-nowrap text-xs">{p.lastLoginAt ? timeAgo(p.lastLoginAt) : "Never"}</td></tr>)}</tbody></table></div>}
          {pages > 1 && <div className="flex items-center justify-end gap-3 border-t px-4 py-2.5 text-sm"><span className="muted tabular-nums">{page} / {pages}</span><Button size="sm" variant="ghost" aria-label="Previous page" disabled={page === 1} onClick={() => setPage(page - 1)}><ChevronLeft className="size-4" /></Button><Button size="sm" variant="ghost" aria-label="Next page" disabled={page >= pages} onClick={() => setPage(page + 1)}><ChevronRight className="size-4" /></Button></div>}
        </section></>}
      {open && <ConsoleDesk client={open.client.id}><PersonPanel id={open.id} onClose={() => setOpen(null)} onChanged={() => void mutate()} onMail={setOutcome} onOpen={(id) => setOpen({ ...open, id })} /></ConsoleDesk>}
      <Modal open={!!outcome} onClose={() => setOutcome(null)} title="Password reset" footer={<Button onClick={() => setOutcome(null)}>Done</Button>}>{outcome && <MailOutcome i={outcome.mail} email={outcome.email} kind={outcome.kind} />}</Modal>
    </div>
  );
}

interface LimitData { client: { id: string; name: string; plan: string | null }; limits: Record<string, { level: Level; actions?: Grants[string]["actions"] }>; modules: Module[]; features: (Omit<Feature, "state" | "implemented" | "mine" | "mineActions"> & { inPlan: boolean; fixed: boolean })[] }
type Affected = { id: string; name: string; role: Role; changes: Change[] }[];
/** How far each module goes for this client. The primary Super Admin has exactly this, and can hand on no more. */
function Limits({ client }: { client: string }) {
  const url = `/console/access/${client}/limits`; const { data, mutate } = useApi<LimitData>(url); const [draft, setDraft] = useState<Grants | null>(null); const [plan, setPlan] = useState<Affected | null>(null); const [reason, setReason] = useState(""); const [busy, setBusy] = useState(false); const toast = useToast();
  const [caps, base] = useMemo(() => { const fs = (data?.features ?? []).filter((f) => f.inPlan); return [{ modules: data?.modules ?? [], features: fs.map((f) => ({ ...f, state: f.fixed ? "locked" : "active", implemented: true, mine: f.maxLevel, mineActions: f.actions })) } as Capabilities, Object.fromEntries(fs.map((f) => [f.key, { level: f.maxLevel, visibility: "visible" }])) as Grants]; }, [data]);
  if (!data) return <Skeleton className="h-96" />;
  const saved = Object.fromEntries(Object.entries(data.limits).map(([k, l]) => [k, { ...l, visibility: l.level === "none" ? "hidden" : "visible" }])) as Grants; const value = draft ?? saved; const keys = changedKeys(saved, value); const out = data.features.filter((f) => !f.inPlan).length;
  const body = () => ({ limits: Object.fromEntries(keys.map((k) => [k, value[k] ? { level: value[k].level, ...(value[k].actions ? { actions: value[k].actions } : {}) } : null])), reason: reason || undefined });
  const look = async () => { setBusy(true); try { setPlan((await post<{ people: Affected }>(`${url}/plan`, body())).people); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false); };
  const save = async () => { setBusy(true); try { await put(url, body()); await mutate(); setDraft(null); setPlan(null); setReason(""); toast({ tone: "ok", text: "Saved. It applies at once." }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false); };
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3"><p className="min-w-60 flex-1 text-sm muted">The primary Super Admin has exactly what is open here, and nobody in the organisation can have more. A change reaches everyone below at once.</p><Button icon={<Save className="size-4" />} disabled={!keys.length} loading={busy && !plan} onClick={look}>Review and save</Button></div>
      {out > 0 && <p className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border p-3 text-sm"><SlidersHorizontal className="size-4 text-(--accent)" /><b className="tabular-nums">{out}</b> <span>features are not part of the plan of this client.</span> <Link href="/console/permissions" className="font-bold text-(--accent)">Change what the plan includes</Link></p>}
      <AccessEditor caps={caps} value={value} onChange={setDraft} base={base} baseWord="No limit" role="super" />
      <Modal open={!!plan} wide onClose={() => setPlan(null)} title="Check before saving" footer={<><Button variant="ghost" onClick={() => setPlan(null)}>Back</Button><Button loading={busy} onClick={save}>Save limits</Button></>}>{plan && <div className="space-y-4">{plan.length ? <Below rows={plan} title="People who gain or lose something" /> : <p className="text-sm muted">Nobody gains or loses anything today.</p>}<Field label="Note for the history"><Textarea className="min-h-20" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field></div>}</Modal>
    </div>
  );
}
