"use client";
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { motion } from "motion/react";
import { CalendarClock, ChevronRight, Crown, Hourglass, KeyRound, LogIn, PauseCircle, ShieldAlert, ShieldMinus, UserPlus, Users, Wifi } from "lucide-react";
import { AnimatedNumber, Button, Empty, PageHeader, Skeleton } from "@/components/ui";
import { FeatureIcon } from "@/lib/icons";
import { cx, fmtDateTime } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { Role } from "@/lib/people";
import { HistoryRow, type HistoryItem } from "./History";
import { PersonPanel } from "./Person";
import { Avatar, ROLE_COLOR, mix, useDesk, type Status } from "./kit";

interface Node { id: string; name: string; title: string | null; role: Role | null; primary: boolean; status: Status; pending: boolean; managerId: string | null; features: { on: number; of: number }; less: number }
export interface OverviewData {
  counts: { all: number; superAdmins: number; admins: number; members: number; active: number; invited: number; suspended: number; inactive: number; archived: number; online: number };
  seats: { capacity: number; active: number; available: number }; requests: number; temporary: { id: string; person: string; feature: string; name: string; until: string }[]; changes: HistoryItem[]; failedSignIns: number;
  attention: Record<"noTwoStep" | "idle" | "lockedOut", { id: string; name: string }[]>; tree: Node[]; modules: { key: string; name: string; icon: string; features: number; people: number; of: number }[];
}

/** The state of users and access at a glance: who stands under whom, who has which module, and what needs attention. */
export function AccessOverview({ embedded, go }: { embedded?: boolean; go?: (tab: string) => void }) {
  const desk = useDesk(); const { data: d, mutate } = useApi<OverviewData>(desk.at("overview")); const [open, setOpen] = useState<string | null>(null);
  if (!d) return <div className="space-y-4"><Skeleton className="h-24" /><Skeleton className="h-80" /></div>;
  const c = d.counts; const to = (path: string, tab: string) => (go ? { onClick: () => go(tab) } : { href: `/app${path}` });
  const top: [string, number, ReactNode, string, { href?: string; onClick?: () => void }][] = [
    ["Super Admins", c.superAdmins, <Crown key="i" />, ROLE_COLOR.SUPER_ADMIN, to("/people/super-admins", "users")], ["Admins", c.admins, <KeyRound key="i" />, ROLE_COLOR.ADMIN, to("/people/admins", "users")], ["Members", c.members, <Users key="i" />, ROLE_COLOR.MEMBER, to("/people/members", "users")],
    ["Working now", c.online, <Wifi key="i" />, "#10b981", to("/access/sign-ins", "signins")], ["Invited", c.invited, <Hourglass key="i" />, "#f59e0b", to("/people?view=invited", "users")], ["Suspended or deactivated", c.suspended + c.inactive, <PauseCircle key="i" />, "#ef4444", to("/people/suspended", "closed")],
  ];
  const watch: [string, { id: string; name: string }[], ReactNode][] = [["Administrators without two-step sign-in", d.attention.noTwoStep, <ShieldAlert key="i" />], ["Not signed in for 60 days", d.attention.idle, <Hourglass key="i" />], ["Locked out after wrong passwords", d.attention.lockedOut, <LogIn key="i" />]];
  return (
    <div className="space-y-6">
      {!embedded && <PageHeader title="User & access overview" subtitle="Who works here, who stands under whom, and what each person may use." actions={desk.may("create") && <Link href="/app/people?new=1"><Button icon={<UserPlus className="size-4" />}>Add person</Button></Link>} />}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">{top.map(([l, n, icon, tone, link], i) => { const body = <><span className="absolute -end-5 -top-5 size-20 rounded-full transition-transform group-hover:scale-125" style={{ background: mix(tone, 13) }} /><span className="grid size-9 place-items-center rounded-xl text-white [&>svg]:size-4" style={{ background: `linear-gradient(140deg, ${tone}, color-mix(in oklab, ${tone} 60%, #1e1b4b))` }}>{icon}</span><AnimatedNumber value={n} className="mt-3 block text-2xl font-extrabold" /><span className="text-xs muted">{l}</span></>; const cls = "card group relative block w-full overflow-hidden p-4 text-start"; return <motion.div key={l} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}>{link.href ? <Link href={link.href} className={cls}>{body}</Link> : <button type="button" onClick={link.onClick} className={cls}>{body}</button>}</motion.div>; })}</div>
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.7fr)_minmax(300px,1fr)]">
        <section className="card p-5"><h2 className="font-bold">Hierarchy</h2><p className="mb-4 text-xs muted">Access flows from top to bottom. Nobody has more than the person above. Click someone to open them.</p><Tree nodes={d.tree} open={setOpen} /></section>
        <div className="space-y-6">
          <section className="card p-5"><h2 className="mb-3 font-bold">Needs attention</h2>
            <div className="space-y-2 text-sm">
              {d.requests > 0 && !desk.client && <Row {...to("/access/requests", "requests")} icon={<KeyRound />} tone="var(--accent)" n={d.requests} label="Requests for more access" />}
              {d.failedSignIns > 0 && <Row {...to("/access/sign-ins", "signins")} icon={<ShieldAlert />} tone="var(--warn)" n={d.failedSignIns} label="Failed sign-ins in 7 days" />}
              {watch.filter(([, p]) => p.length).map(([l, p, icon]) => <details key={l} className="rounded-xl border px-3 py-2"><summary className="flex cursor-pointer items-center gap-2"><span className="text-(--warn) [&>svg]:size-4">{icon}</span><span className="flex-1">{l}</span><b className="tabular-nums">{p.length}</b></summary><div className="mt-2 flex flex-wrap gap-1.5">{p.slice(0, 30).map((x) => <button key={x.id} type="button" onClick={() => setOpen(x.id)} className="rounded-full border px-2.5 py-1 text-xs font-semibold hover:border-(--accent)" data-no-translate>{x.name}</button>)}</div></details>)}
              {!d.requests && !d.failedSignIns && watch.every(([, p]) => !p.length) && <p className="muted">Everything is in order.</p>}
            </div></section>
          {d.temporary.length > 0 && <section className="card p-5"><h2 className="mb-3 font-bold">Temporary access</h2><ul className="space-y-2 text-sm">{d.temporary.map((t) => <li key={`${t.id}${t.feature}`}><button type="button" onClick={() => setOpen(t.id)} className="flex w-full items-center gap-2 text-start hover:text-(--accent)"><CalendarClock className="size-4 shrink-0 text-(--warn)" /><span className="min-w-0 flex-1"><b className="block truncate" data-no-translate>{t.person}</b><span className="text-xs muted">{t.name}</span></span><span className="whitespace-nowrap text-xs muted">{fmtDateTime(t.until)}</span></button></li>)}</ul></section>}
        </div>
      </div>
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <section className="card p-5"><h2 className="font-bold">Who uses which module</h2><p className="mb-4 text-xs muted">Active people with access to at least one feature of the module.</p><ul className="space-y-3">{d.modules.map((m, i) => <li key={m.key} className="flex items-center gap-3 text-sm"><FeatureIcon name={m.icon} className="size-4 shrink-0 text-(--accent)" /><span className="w-40 truncate font-semibold">{m.name}</span><span className="h-2.5 flex-1 overflow-hidden rounded-full bg-(--surface-2)"><motion.span className="block h-full rounded-full bg-[linear-gradient(90deg,var(--accent),var(--accent-2))]" initial={{ width: 0 }} animate={{ width: `${m.of ? (m.people / m.of) * 100 : 0}%` }} transition={{ duration: 0.7, delay: i * 0.03 }} /></span><span className="w-14 text-end text-xs tabular-nums muted">{m.people} / {m.of}</span></li>)}</ul></section>
        <section className="card p-5"><h2 className="mb-4 font-bold">Latest changes</h2>{d.changes.length ? <ul>{d.changes.map((h, i) => <HistoryRow key={h.id} h={h} i={i} short />)}</ul> : <Empty title="Nothing recorded yet" />}</section>
      </div>
      {open && <PersonPanel id={open} onClose={() => setOpen(null)} onChanged={() => void mutate()} onMail={() => {}} onOpen={setOpen} />}
    </div>
  );
}
function Row({ icon, tone, n, label, href, onClick }: { icon: ReactNode; tone: string; n: number; label: string; href?: string; onClick?: () => void }) {
  const body = <><span className="[&>svg]:size-4" style={{ color: tone }}>{icon}</span><span className="flex-1 text-start">{label}</span><b className="tabular-nums">{n}</b><ChevronRight className="size-4 muted rtl:rotate-180" /></>; const cls = "flex w-full items-center gap-2 rounded-xl border px-3 py-2 hover:border-(--accent)";
  return href ? <Link href={href} className={cls}>{body}</Link> : <button type="button" onClick={onClick} className={cls}>{body}</button>;
}

/** The chain as a tree. Long branches start closed so the picture stays readable. */
function Tree({ nodes, open }: { nodes: Node[]; open: (id: string) => void }) {
  const ids = new Set(nodes.map((n) => n.id)); const kids = (id: string | null) => nodes.filter((n) => (id === null ? !n.managerId || !ids.has(n.managerId) : n.managerId === id)).sort((a, b) => Number(b.primary) - Number(a.primary) || rank(b) - rank(a) || a.name.localeCompare(b.name));
  return <div><div className="mb-1 inline-flex items-center gap-2 rounded-xl bg-(--navy) px-3 py-2 text-xs font-bold text-white"><span className="size-2 rounded-full bg-amber-300" />SampBidX Console</div><Branch items={kids(null)} kids={kids} open={open} depth={0} /></div>;
}
const rank = (n: Node) => (n.role === "SUPER_ADMIN" ? 3 : n.role === "ADMIN" ? 2 : 1);
function Branch({ items, kids, open, depth }: { items: Node[]; kids: (id: string) => Node[]; open: (id: string) => void; depth: number }) {
  const [all, setAll] = useState(false); const list = all ? items : items.slice(0, 12);
  return <ul className="ms-4 border-s-2 ps-4 sm:ms-5 sm:ps-5" style={{ borderColor: mix("var(--accent)", 25) }}>{list.map((n, i) => <TreeNode key={n.id} n={n} i={i} kids={kids} open={open} depth={depth} />)}{items.length > 12 && !all && <li><button type="button" className="mt-2 text-xs font-bold text-(--accent)" onClick={() => setAll(true)}><span>Show all</span> <span className="tabular-nums">{items.length}</span></button></li>}</ul>;
}
function TreeNode({ n, i, kids, open, depth }: { n: Node; i: number; kids: (id: string) => Node[]; open: (id: string) => void; depth: number }) {
  const below = kids(n.id); const [on, setOn] = useState(depth < 2); const c = ROLE_COLOR[n.primary ? "PRIMARY" : n.role ?? "MEMBER"];
  return (
    <motion.li initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: Math.min(i, 10) * 0.03 + depth * 0.06 }} className="relative pt-2">
      <span aria-hidden className="absolute -start-4 top-8 h-0.5 w-4 sm:-start-5 sm:w-5" style={{ background: mix("var(--accent)", 25) }} />
      <div className="flex items-center gap-2"><button type="button" onClick={() => open(n.id)} className="flex min-w-0 max-w-lg flex-1 items-center gap-3 rounded-2xl border bg-(--surface-solid) px-3 py-2 text-start transition hover:-translate-y-px hover:shadow-md" style={{ borderInlineStart: `4px solid ${c}` }}><Avatar id={n.id} name={n.name} role={n.role} primary={n.primary} status={n.status} pending={n.pending} size={34} /><span className="min-w-0 flex-1"><b className="block truncate text-sm" data-no-translate>{n.name}</b><span className="block truncate text-xs muted">{n.primary ? "Primary Super Admin" : n.role === "SUPER_ADMIN" ? "Super Admin" : n.role === "ADMIN" ? "Admin" : "Member"}</span></span>{n.less > 0 && <span title="Limited features" className="inline-flex items-center gap-1 text-xs font-bold text-(--warn)"><ShieldMinus className="size-3.5" />{n.less}</span>}<span className="text-xs tabular-nums muted">{n.features.on}/{n.features.of}</span></button>
        {below.length > 0 && <button type="button" aria-expanded={on} aria-label="Show people below" onClick={() => setOn(!on)} className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-bold"><ChevronRight className={cx("size-3.5 transition-transform", on ? "rotate-90" : "rtl:rotate-180")} /><span className="tabular-nums">{below.length}</span></button>}</div>
      {on && below.length > 0 && <Branch items={below} kids={kids} open={open} depth={depth + 1} />}
    </motion.li>
  );
}
