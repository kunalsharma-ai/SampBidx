"use client";
import Link from "next/link";
import { Check, Minus } from "lucide-react";
import { PROCESS_ROLE, type OrgRole } from "@sampbidx/core";
import { Skeleton, Tabs } from "@/components/ui";
import { cx } from "@/lib/format";
import { APP } from "@/lib/routing";
import { Failed } from "../ops/Work";
import { useQuery } from "../ops/bits";
import { Hero, Panel, ROLE_TONE, ROLES, StageIcon, useLive, type Guide } from "./kit";
import { DutyList } from "./People";

const ABOUT: Record<OrgRole, string> = { SUPER_ADMIN: "Leads the organisation in SampBidx: people, access, rules and every bid. Decides about quotations above the limit of the Bid Managers.", ADMIN: "Runs one or more teams: gives bids to people, watches deadlines, and approves quotations before the client sees them.", MEMBER: "Prepares bids: reviews the requirement, asks vendors, works out the price, sends the approved quotation and follows it up." };
/** Who carries what, straight from the workflow. */
export function RolesPage() {
  const { data: g, error } = useLive<Guide>("/process/guide", 60_000); const { q, set } = useQuery(); if (!g) return <div className="gd space-y-6">{error ? <Failed e={error} /> : <><Skeleton className="h-44" /><Skeleton className="h-96" /></>}</div>;
  const f = g.workflows.find((w) => w.isDefault) ?? g.workflows[0]; const role = ROLES.includes(q.role as OrgRole) ? (q.role as OrgRole) : g.mine; const duties = f.stages.map((s) => ({ key: s.key, name: s.name, icon: s.icon, tone: s.tone, lead: s.roles.includes(role), activities: s.activities.filter((a) => (a.roles.length ? a.roles : s.roles).includes(role)).map((a) => a.label) })).filter((d) => d.lead || d.activities.length);
  return <div className="gd space-y-6"><Hero title="Roles and responsibilities" text="What each role does in every stage. It follows the workflow, so a change there shows here at once." />
    <div><Tabs tabs={ROLES.map((r) => ({ key: r, label: r === g.mine ? <span><span>{PROCESS_ROLE[r]}</span> <span>(you)</span></span> : PROCESS_ROLE[r] }))} value={role} onChange={(r) => set({ role: r })} /></div>
    <section className="gd-panel p-5" style={{ borderTop: `5px solid ${ROLE_TONE[role]}` }}><div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0 flex-1"><h2 className="text-xl font-extrabold">{PROCESS_ROLE[role]}</h2><p className="mt-1 max-w-2xl text-sm muted">{ABOUT[role]}</p></div><span className="text-sm"><b className="text-xl tabular-nums">{g.people[role] ?? 0}</b> <span className="muted">active people</span></span></div><div className="mt-5"><DutyList duties={duties} /></div></section>
    <Panel title="All roles side by side" action={<Link href={`${APP}/guide/coordination`} className="text-sm font-bold text-(--d1) hover:underline">Who works with whom</Link>}><div className="scroll-thin overflow-x-auto"><table className="tbl text-sm"><thead><tr><th>Activity</th>{ROLES.map((r) => <th key={r} className="text-center!">{PROCESS_ROLE[r]}</th>)}</tr></thead>{f.stages.map((s) => <tbody key={s.key}><tr className="bg-(--surface-2)"><td colSpan={4} className="py-2!"><span className="flex items-center gap-2 font-extrabold"><StageIcon icon={s.icon} className="size-4 text-(--d1)" /><span>{s.name}</span></span></td></tr>{s.activities.map((a) => <tr key={a.key}><td className="min-w-52">{a.label}</td>{ROLES.map((r) => { const on = (a.roles.length ? a.roles : s.roles).includes(r); return <td key={r} className={cx("text-center!", r === g.mine && "bg-[color-mix(in_oklab,var(--d1)_6%,transparent)]")}>{on ? <Check aria-label="Yes" className="inline size-5 text-(--ok)" /> : <Minus aria-label="No" className="inline size-4 opacity-30" />}</td>; })}</tr>)}</tbody>)}</table></div></Panel>
  </div>;
}
