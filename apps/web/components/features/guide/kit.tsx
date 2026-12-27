"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode } from "react";
import { motion } from "motion/react";
import { Calculator, CircleHelp, Clock3, FileText, Flag, FlaskConical, Globe, Inbox, ChartColumn, MessagesSquare, Phone, Scale, Search, Send, ShieldCheck, Stamp, Trophy, Truck, UserCheck, Wallet, type LucideIcon } from "lucide-react";
import { PROCESS_ROLE, STAGE_STATE, type OrgRole, type StageState } from "@sampbidx/core";
import { AnimatedNumber, PageInfo } from "@/components/ui";
import { Avatar } from "@/components/ui/Avatar";
import { useControls } from "@/lib/controls";
import { cx, fmtDateTime } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { APP } from "@/lib/routing";

export const ICONS: Record<string, LucideIcon> = { inbox: Inbox, search: Search, "user-check": UserCheck, truck: Truck, calculator: Calculator, shield: ShieldCheck, send: Send, messages: MessagesSquare, trophy: Trophy, chart: ChartColumn, file: FileText, phone: Phone, flask: FlaskConical, globe: Globe, scale: Scale, stamp: Stamp, wallet: Wallet, flag: Flag };
export const StageIcon = ({ icon, className }: { icon: string; className?: string }) => { const I = ICONS[icon] ?? Flag; return <I aria-hidden className={className} />; };
export const ROLES: OrgRole[] = ["SUPER_ADMIN", "ADMIN", "MEMBER"];
export const ROLE_TONE: Record<OrgRole, string> = { SUPER_ADMIN: "#b45309", ADMIN: "#7c3aed", MEMBER: "#0f766e" };

export interface Mini { id: string | null; name: string; role?: OrgRole; photo?: string | null }
export interface Work { open: number; overdue: number; approvals: number; percent: number; band: string }
export interface Person { id: string; name: string; title: string | null; role: OrgRole; department: string | null; team: { id: string; name: string } | null; photo: string | null; me: boolean; reportsTo: { to: string | null; basis: "recorded" | "team" | "organisation" | "top" }; work: Work | null }
export interface PeopleMap { primaryId: string | null; notActive: number | null; showsLoad: boolean; teams: { id: string; name: string; parentId: string | null; description: string | null; people: number }[]; people: Person[] }
export interface Duty { key: string; name: string; icon: string; tone: string; lead: boolean; activities: string[] }
export interface GuideStage { key: string; name: string; description: string; icon: string; tone: string; row: number; roles: OrgRole[]; asks: string[]; places: { label: string; path: string | null }[]; next: { key: string; name: string }[]; after: string[]; optional: boolean; approval: string | null; slaHours: number | null; escalateHours: number | null; escalateTo: string; gate: boolean; onDelay: string; onReject: string; activities: { key: string; label: string; roles: OrgRole[]; needed: boolean; proof: string | null }[]; now?: number; late?: number; waiting?: number }
export interface GuideFlow { id: string | null; name: string; description: string | null; isDefault: boolean; version: number; since: string | null; scope: { industries: string[]; services: string[]; categories: string[] }; open: number; stages: GuideStage[] }
export interface Guide { people: Partial<Record<OrgRole, number>>; mine: OrgRole; workflows: GuideFlow[] }
export interface Act { stage: string; stageName: string; action: string; outside: "CLIENT" | "VENDOR" | null; people: Mini[]; since: string | null; dueAt: string | null; late: boolean }
export interface BidRow { id: string; bidId: string | null; ref: string; title: string; client: string | null; priority: string; receivedAt: string; deadline: string | null; closed: boolean; status: string; result: string | null; round: number; workflow: string; percent: number; delayed: boolean; owner: Mini | null; stages: { key: string; name: string; icon: string; tone: string; state: StageState }[]; next: Act[]; mine?: Act[] }
export interface BidStage extends Omit<GuideStage, "activities"> { state: StageState; stateLabel: string; startedAt: string | null; doneAt: string | null; doneBy: Mini | null; note: string | null; dueAt: string | null; hours: number | null; round: number; byHand: boolean; missing: string[]; responsible: Mini[]; waitsFor: { action: string; outside: "CLIENT" | "VENDOR" | null; people: Mini[] }[]; can: string[]; problem: string | null; activities: (GuideStage["activities"][number] & { done: boolean; at: string | null; times: number; person: Mini | null })[] }
export interface Step { key: string; title: string; text: string; where: string; path: string; icon: string; proof: string | null; doneAt: string | null; how: "RECORD" | "CONFIRMED" | null }
export interface Steps { items: Step[]; done: number; total: number; suggest: boolean }

/** Asked again every 20 seconds while the page is in front, so that it follows the work without a reload. */
export const useLive = <T,>(path: string | null, every = 20_000) => useApi<T>(path, { refreshInterval: every, keepPreviousData: true, revalidateOnFocus: true });
export const OUTSIDE = { CLIENT: "The client", VENDOR: "The vendor" } as const;
export const hoursText = (h: number | null | undefined) => (h === null || h === undefined ? "–" : h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${Math.round(h * 10) / 10} h` : `${Math.round((h / 24) * 10) / 10} d`);
export const bidPath = (id: string) => `${APP}/guide/bids/${id}`;

/** Two lines of a map run through the head of every page. */
const Rails = () => <svg className="gd-rails" viewBox="0 0 1200 260" preserveAspectRatio="xMidYMid slice" aria-hidden><g fill="none" strokeLinecap="round" strokeWidth="5"><path d="M620 300 V190 Q620 160 650 160 H830 Q860 160 860 130 V-20" stroke="#2fc3a8" strokeOpacity=".55" /><path d="M700 300 V230 Q700 200 730 200 H980 Q1010 200 1010 170 V90 Q1010 60 1040 60 H1240" stroke="#ffcf3f" strokeOpacity=".55" /><path className="gd-flow" d="M700 300 V230 Q700 200 730 200 H980 Q1010 200 1010 170 V90 Q1010 60 1040 60 H1240" /></g>{[[740, 160], [860, 90], [860, 200], [1010, 130], [1110, 60]].map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="8" fill="#06403c" stroke="#fff" strokeOpacity=".8" strokeWidth="4" />)}</svg>;
export function Hero({ title, text, aside, children }: { title: ReactNode; text?: string; aside?: ReactNode; children?: ReactNode }) {
  const path = usePathname() ?? "", own = useControls()?.pages[path.replace(/^\/app(?=\/|$)/, "") || "/"]?.label;
  return <header className="gd-hero px-5 py-6 sm:px-8 sm:py-7"><Rails /><div className="flex flex-wrap items-start justify-between gap-4"><div className="min-w-0 max-w-2xl"><h1 className="text-2xl font-extrabold leading-tight tracking-tight text-balance md:text-[2.1rem]"><span className="inline-flex max-w-full items-center gap-2.5">{own ? <span className="min-w-0" data-no-translate>{own}</span> : <span className="min-w-0">{title}</span>}<PageInfo /></span></h1>{text && <p className="mt-2 max-w-xl text-sm leading-relaxed text-white/85">{text}</p>}</div>{aside && <div className="flex flex-wrap items-center gap-2">{aside}</div>}</div>{children}</header>;
}
export const HeroLink = ({ href, icon: I, children }: { href: string; icon: LucideIcon; children: ReactNode }) => <Link href={href} className="gd-glass inline-flex items-center gap-2 px-3.5 py-2 text-sm font-bold"><I aria-hidden className="size-4 text-[#ffcf3f]" /><span>{children}</span></Link>;
export function HeroFigure({ value, label, href, suffix }: { value: number; label: string; href?: string; suffix?: string }) {
  const body = <><AnimatedNumber value={value} suffix={suffix} className="block text-2xl font-extrabold leading-none sm:text-3xl" /><span className="mt-1.5 block hyphens-auto text-xs font-semibold leading-tight text-white/85">{label}</span></>;
  return href ? <Link href={href} className="gd-glass block min-w-0 px-4 py-3">{body}</Link> : <div className="gd-glass min-w-0 px-4 py-3">{body}</div>;
}
export const Panel = ({ title, text, action, children, className }: { title: string; text?: string; action?: ReactNode; children: ReactNode; className?: string }) => <section className={cx("gd-panel p-5", className)}><div className="mb-4 flex flex-wrap items-start justify-between gap-3"><div className="min-w-0 flex-1"><h2 className="text-lg font-extrabold leading-tight">{title}</h2>{text && <p className="mt-1 text-sm muted">{text}</p>}</div>{action}</div>{children}</section>;

/** The state in words, with a sign of its own, so that the colour is never needed. */
const SIGN: Record<StageState, string> = { done: "✓", active: "●", waiting: "◔", delayed: "!", blocked: "■", rejected: "↩", skipped: "»", pending: "○" };
export function StatePill({ state, small, label }: { state: StageState; small?: boolean; label?: string }) {
  const s = STAGE_STATE[state]; return <span className={cx("inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full font-bold", small ? "px-2 py-0.5 text-[0.7rem]" : "px-2.5 py-1 text-xs")} style={{ background: `color-mix(in oklab, ${s.color} 14%, var(--surface-solid))`, color: `color-mix(in oklab, ${s.color} 62%, var(--text))` }}><span aria-hidden>{SIGN[state]}</span><span>{label ?? s.label}</span></span>;
}
export const RoleTag = ({ role, n }: { role: OrgRole; n?: number }) => <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-[0.7rem] font-bold" style={{ borderColor: `color-mix(in oklab, ${ROLE_TONE[role]} 40%, var(--border))`, color: `color-mix(in oklab, ${ROLE_TONE[role]} 68%, var(--text))` }}><span aria-hidden className="size-1.5 rounded-full" style={{ background: ROLE_TONE[role] }} /><span>{PROCESS_ROLE[role]}</span>{n !== undefined && <span className="tabular-nums">{n}</span>}</span>;

/** Up to a few pictures, then how many more. */
export function Faces({ people, max = 3, size = 26, names }: { people: Mini[]; max?: number; size?: number; names?: boolean }) {
  if (!people.length) return null; const shown = people.slice(0, max);
  return <span className="inline-flex min-w-0 max-w-full items-center gap-2"><span className="flex shrink-0 -space-x-1.5 rtl:space-x-reverse">{shown.map((p, i) => <span key={p.id ?? i} title={p.name} className="rounded-full ring-2 ring-(--surface-solid)"><Avatar id={p.id} name={p.name} photo={p.photo} size={size} hideStatus /></span>)}{people.length > max && <span className="grid place-items-center rounded-full bg-(--surface-2) text-[0.65rem] font-bold ring-2 ring-(--surface-solid)" style={{ width: size, height: size }}>+{people.length - max}</span>}</span>{names && <span className="min-w-0 truncate text-sm font-semibold" data-no-translate>{people.slice(0, 2).map((p) => p.name).join(", ")}{people.length > 2 && ` +${people.length - 2}`}</span>}</span>;
}
export const ActLine = ({ a, me }: { a: Act; me?: string }) => <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm"><span className="min-w-0 font-semibold">{a.action}</span>{a.outside ? <span className="inline-flex items-center gap-1 rounded-full bg-(--surface-2) px-2 py-0.5 text-xs font-bold"><Globe aria-hidden className="size-3" /><span>{OUTSIDE[a.outside]}</span></span> : a.people.some((p) => p.id === me) ? <span className="rounded-full px-2 py-0.5 text-xs font-extrabold text-[#2b1d00]" style={{ background: "#ffcf3f" }}>You</span> : a.people.length ? <Faces people={a.people} size={22} names /> : <span className="text-xs muted">Nobody assigned</span>}{a.late && <StatePill state="delayed" small />}</div>;

/** How far a bid is, as a short row of its own stations. */
export const Track = ({ stages }: { stages: BidRow["stages"] }) => <ol className="flex w-full items-center gap-1" aria-label={stages.map((s) => `${s.name}: ${STAGE_STATE[s.state].label}`).join(", ")}>{stages.map((s) => { const c = STAGE_STATE[s.state].color, off = s.state === "pending" || s.state === "skipped"; return <li key={s.key} title={`${s.name}: ${STAGE_STATE[s.state].label}`} className="h-2 min-w-0 flex-1 rounded-full" style={off ? { border: "1.5px solid var(--gd-line)", borderStyle: s.state === "skipped" ? "dotted" : "solid" } : { background: s.state === "done" ? "var(--gd-go)" : c }} />; })}</ol>;
export function BidCard({ b, me, i = 0 }: { b: BidRow; me?: string; i?: number }) {
  const late = b.delayed; return <motion.article initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(0.3, i * 0.03), duration: 0.3 }} className="gd-panel gd-person flex flex-col gap-3 p-4">
    <div className="flex items-start justify-between gap-3"><div className="min-w-0"><Link href={bidPath(b.id)} className="block text-base font-extrabold leading-snug hover:underline" data-no-translate>{b.title}</Link><div className="mt-0.5 text-xs muted"><span className="font-mono font-semibold" data-no-translate>{b.ref}</span>{b.client && <> · <span data-no-translate>{b.client}</span></>}</div></div><span className="shrink-0 text-xl font-extrabold tabular-nums">{b.percent}%</span></div>
    <Track stages={b.stages} />
    <div className="flex-1 space-y-2">{b.closed ? <div className="text-sm"><span className="muted">Result</span> <b>{b.status}</b></div> : (b.mine?.length ? b.mine : b.next).slice(0, 3).map((a) => <div key={a.stage}><div className="text-[0.7rem] font-bold uppercase tracking-wide muted">{a.stageName}</div><ActLine a={a} me={me} /></div>)}</div>
    <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-xs">{b.owner ? <Faces people={[b.owner]} size={22} names /> : <span className="font-semibold text-(--warn)">Not assigned yet</span>}{b.deadline && <span className={cx("inline-flex items-center gap-1 whitespace-nowrap", late && "font-bold text-(--bad)")}><Clock3 aria-hidden className="size-3.5" /><span>{fmtDateTime(b.deadline)}</span></span>}</div>
  </motion.article>;
}
export const Ask = ({ q, children }: { q: string; children: ReactNode }) => <div className="min-w-0"><dt className="flex items-center gap-1.5 text-xs font-bold muted"><CircleHelp aria-hidden className="size-3.5 shrink-0 text-(--d1)" /><span>{q}</span></dt><dd className="mt-1 text-sm">{children}</dd></div>;
