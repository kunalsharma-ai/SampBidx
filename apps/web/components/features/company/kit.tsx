"use client";
import { ReactNode, useState } from "react";
import Link from "next/link";
import { motion } from "motion/react";
import { AlertTriangle, ArrowRight, Building2, Check, CircleSlash2, ClockArrowUp, Crown, Download, FileUp, FolderInput, Gauge, HardDrive, Hourglass, LifeBuoy, LockKeyhole, PlusCircle, ShieldCheck, Sparkles, Truck, Users, UsersRound, type LucideIcon } from "lucide-react";
import { ACCOUNT_STATUS_LABEL, ENTITLEMENT_LABEL, isTimeZone, limitDef, type AccountStatus, type Entitlement, type EntitlementState, type LimitKey, type LimitValues, type Meter, type SetupProgress, type UsageLevel, type UsageThresholds } from "@sampbidx/core";
import { AnimatedNumber, Button, Field, Modal, Textarea, errorText, useToast } from "@/components/ui";
import { ApiError, post } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { cx, fmtNumber } from "@/lib/format";

// ------------------------------------------------------------------ what the server sends
export interface Office { id: string; kind: "REGISTERED" | "OPERATIONAL" | "BRANCH"; name: string; address: string; country: string | null; state: string | null; city: string | null; postal: string | null; phone: string | null; timeZone: string | null }
export interface Profile {
  name: string; slug: string; displayName: string; tagline: string; logoUrl: string; coverUrl: string; accent: string; secondary: string; social: { network: string; url: string }[]; website: string; email: string; phone: string; altPhone: string; taxId: string; registrationNo: string; country: string;
  industry: string; description: string; established: number | null; companySize: string; employees: number | null; contactName: string; contactTitle: string; contactEmail: string; contactPhone: string; repName: string; repTitle: string; repEmail: string; repPhone: string; address: string; offices: Office[]; updatedAt: string | null; completeness: { percent: number; missing: string[] };
}
export interface Price { amount: string; currency: string; own: boolean }
export interface Payment { id: string; number: string; planName: string; description: string; periodFrom: string | null; periodTo: string | null; amount: string; taxLabel: string; taxAmount: string; total: string; currency: string; status: "DUE" | "PAID" | "VOID" | "REFUNDED"; issuedAt: string; dueAt: string | null; paidAt: string | null; method: string | null; reference: string | null }
export interface Offer { id: string; name: string; category: string; description: string; billingCycle: string; customCycleDays: number | null; price?: string; currency?: string; limits: LimitValues; gains: string[]; loses: string[] }
export interface PlanInfo {
  name: string | null; category: string; description: string; billingCycle: string | null; customCycleDays: number | null; status: AccountStatus; phase: string; trial: boolean; purchasedAt: string; activatedAt: string; endsAt: string | null; renewsAt: string | null; durationDays: number | null; locksAt: string | null;
  benefits: string[]; extra: string[]; limits: LimitValues; price?: Price | null; listPrice?: { amount: string; currency: string; discountPercent: string } | null; agreement?: string; payments?: Payment[]; offers: Offer[]; money?: boolean; requests?: { id: string; number: number; subject: string; createdAt: string }[]; serverNow?: string;
}
interface Count { active: number; pending: number; suspended: number; deactivated: number; archived: number; inactive: number; seats: number; total: number }
export interface People extends Count { roles: { superAdmins: Count; admins: Count; members: Count }; codes: number; teams: number; limits: { users: number; superAdmins: number | null; admins: number | null }; free: { users: number; superAdmins: number; admins: number } }
export interface Regional { configured: boolean; country: string; timeZone: string; currency: string; dateFormat: string; timeFormat: "12" | "24"; numberFormat: string; weekStart: number; dialCode: string; language: string; financialYearStart: number; workingDays: number[]; start: string; end: string; holidays: string[]; taxes: { name?: string; percent?: number | string }[] }
export type Progress = SetupProgress & { hidden: boolean; finishedAt: string | null };
export interface CompanyOverview { profile: Profile; plan: PlanInfo; people: People; meters: Meter[]; features: Record<EntitlementState | "near", number>; regional: Regional; progress: Progress; files: number; unread: number; canEdit: boolean; canConfigure: boolean; serverNow: string }
export interface Features { modules: { key: string; name: string; icon: string }[]; items: Entitlement[] }
export interface Usage { meters: Meter[]; trend: ({ month: string } & Partial<Record<LimitKey, number>>)[]; thresholds: UsageThresholds }

/** The zone of the workspace; the one of this device until somebody chose it. */
export const zoneOf = (r: Pick<Regional, "timeZone">) => (isTimeZone(r.timeZone) ? r.timeZone : Intl.DateTimeFormat().resolvedOptions().timeZone);
export const zoneName = (r: Pick<Regional, "timeZone">) => zoneOf(r).replace(/_/g, " ");
export const useCompany = () => useApi<CompanyOverview>("/company");

// ------------------------------------------------------------------ words and colours
export const TONE = { royal: "#2f5bff", electric: "#1d9bf0", violet: "#7c4dff", cyan: "#0ea5b7", ok: "#10b981", warn: "#f59e0b", bad: "#ef4444", soft: "#64748b" } as const;
export const STATUS_TONE: Record<AccountStatus, string> = { active: TONE.ok, trial: TONE.violet, expiring: TONE.warn, expired: TONE.bad, suspended: TONE.bad, cancelled: TONE.soft, inactive: TONE.soft };
export const LEVEL_TONE: Record<UsageLevel, string> = { ok: TONE.electric, info: TONE.cyan, warning: TONE.warn, critical: "#ea580c", reached: TONE.bad };
export const LEVEL_WORD: Record<UsageLevel, string> = { ok: "Enough room", info: "Filling up", warning: "Nearly used up", critical: "Almost full", reached: "Limit reached" };
export const STATE_LOOK: Record<EntitlementState, { tone: string; Icon: LucideIcon }> = { included: { tone: TONE.ok, Icon: Check }, additional: { tone: TONE.violet, Icon: PlusCircle }, restricted: { tone: TONE.warn, Icon: LockKeyhole }, disabled: { tone: TONE.soft, Icon: CircleSlash2 }, upgrade: { tone: TONE.royal, Icon: ClockArrowUp }, soon: { tone: "#94a3b8", Icon: Hourglass } };
export const METER_ICON: Record<LimitKey, LucideIcon> = { users: Users, superAdmins: Crown, admins: ShieldCheck, storageGb: HardDrive, rfqsPerMonth: FolderInput, clients: Building2, vendors: Truck, uploadsPerMonth: FileUp, reportsPerMonth: Gauge, exportsPerMonth: Download };
export const CYCLE: Record<string, string> = { MONTHLY: "Monthly", QUARTERLY: "Every 3 months", ANNUAL: "Yearly", CUSTOM: "Own period" };
export const ROLES = [{ key: "superAdmins", label: "Super Admins", one: "Super Admin", tone: "#8b5cf6", Icon: Crown, href: "/app/people/super-admins", does: "Run the company account, people and settings" }, { key: "admins", label: "Admins", one: "Admin", tone: "#0ea5e9", Icon: ShieldCheck, href: "/app/people/admins", does: "Lead teams, bids and approvals" }, { key: "members", label: "Members", one: "Member", tone: "#10b981", Icon: UsersRound, href: "/app/people/members", does: "Prepare bids and work with clients and vendors" }] as const;
/** Storage in a unit that suits its size. */
export const amountOf = (key: LimitKey, n: number) => (key !== "storageGb" ? fmtNumber(n) : n >= 1 ? `${fmtNumber(Math.round(n * 10) / 10)} GB` : n * 1024 >= 1 ? `${fmtNumber(Math.round(n * 1024))} MB` : n > 0 ? "< 1 MB" : "0 MB");
export const days = (to: string | null | undefined, now?: string) => (to ? Math.ceil((+new Date(to) - +(now ? new Date(now) : new Date())) / 86400_000) : null);

export const StatusChip = ({ status, live }: { status: AccountStatus; live?: boolean }) => <span className={cx("co-chip", live && "live")} style={{ "--tone": STATUS_TONE[status] } as React.CSSProperties}><i /><span>{ACCOUNT_STATUS_LABEL[status]}</span></span>;
export function StateChip({ state }: { state: EntitlementState }) { const { tone, Icon } = STATE_LOOK[state]; return <span className="co-chip shrink-0" style={{ "--tone": tone } as React.CSSProperties}><Icon className="size-3" /><span>{ENTITLEMENT_LABEL[state]}</span></span>; }
export const Tone = ({ tone, className, children }: { tone: string; className?: string; children: ReactNode }) => <div className={className} style={{ "--tone": tone } as React.CSSProperties}>{children}</div>;

// ------------------------------------------------------------------ building blocks
/** Page of the section: the frame and the wide head. */
export function CoPage({ icon: Icon, title, text, actions, children }: { icon: LucideIcon; title: string; text: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <div className="co space-y-5">
      <header className="co-hero px-5 py-6 sm:px-8 sm:py-7">
        <span className="co-orb -end-10 -top-16 size-56 bg-[#22c8e6]" /><span className="co-orb end-52 top-20 size-40 bg-[#7c4dff]" style={{ animationDelay: "-6s" }} />
        <div className="flex flex-wrap items-center gap-x-5 gap-y-4">
          <motion.span initial={{ scale: 0.6, rotate: -12, opacity: 0 }} animate={{ scale: 1, rotate: 0, opacity: 1 }} transition={{ type: "spring", stiffness: 220, damping: 16 }} className="co-glass grid size-14 shrink-0 place-items-center"><Icon className="size-7" /></motion.span>
          <div className="min-w-0 flex-1 basis-48"><h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{title}</h1><p className="mt-1 max-w-3xl text-sm muted">{text}</p></div>
          {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        </div>
      </header>
      {children}
    </div>
  );
}
export const HeroButton = ({ href, onClick, icon: Icon, children, solid }: { href?: string; onClick?: () => void; icon?: LucideIcon; children: string; solid?: boolean }) => {
  const c = cx("inline-flex min-h-10 items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition", solid ? "bg-[#fff] text-[#122a86] shadow-lg hover:bg-[#e8eeff]" : "co-glass rounded-xl! text-white hover:bg-white/20"); const inner = <>{Icon && <Icon className="size-4 shrink-0" />}<span>{children}</span></>;
  return href ? <Link href={href} className={c}>{inner}</Link> : <button type="button" onClick={onClick} className={c}>{inner}</button>;
};
export function Card({ title, icon: Icon, tone = TONE.royal, href, link = "View", aside, children, className, plain }: { title?: string; icon?: LucideIcon; tone?: string; href?: string; link?: string; aside?: ReactNode; children: ReactNode; className?: string; plain?: boolean }) {
  return (
    <section className={cx("co-card p-5", !plain && "co-tint", className)} style={{ "--tone": tone } as React.CSSProperties}>
      {title && <div className="mb-4 flex flex-wrap items-center gap-3">{Icon && <span className="co-ic"><Icon className="size-5" /></span>}<h2 className="min-w-0 flex-1 font-bold leading-tight">{title}</h2>{aside}{href && <Link href={href} className="inline-flex shrink-0 items-center gap-1 text-xs font-bold text-(--accent)"><span>{link}</span><ArrowRight className="size-3.5 rtl:rotate-180" /></Link>}</div>}
      {children}
    </section>
  );
}

/** A ring that fills up. The middle holds a figure and a word. */
export function Dial({ percent, size = 128, width = 11, tone = TONE.royal, to = "#22c8e6", track = "color-mix(in srgb, var(--text) 9%, transparent)", children }: { percent: number; size?: number; width?: number; tone?: string; to?: string; track?: string; children?: ReactNode }) {
  const r = (size - width) / 2, c = 2 * Math.PI * r, p = Math.max(0, Math.min(100, percent)); const id = `co-d${tone.slice(1)}${to.slice(1)}`;
  return (
    <div className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="absolute inset-0 -rotate-90" aria-hidden><defs><linearGradient id={id} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={to} /><stop offset="1" stopColor={tone} /></linearGradient></defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={width} />
        <motion.circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={`url(#${id})`} strokeWidth={width} strokeLinecap="round" strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - p / 100), opacity: p ? 1 : 0 }} transition={{ duration: 1.1, ease: [0.22, 1, 0.36, 1] }} /></svg>
      <div className="relative px-3 text-center leading-tight">{children}</div>
    </div>
  );
}
export function FillBar({ percent, tone }: { percent: number; tone: string }) {
  return <div className="co-bar" style={{ "--tone": tone } as React.CSSProperties} role="img" aria-label={`${Math.round(percent)}%`}><motion.span initial={{ width: 0 }} animate={{ width: `${Math.max(percent > 0 ? 3 : 0, Math.min(100, percent))}%` }} transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }} /></div>;
}
export function MeterRow({ m }: { m: Meter }) {
  const d = limitDef(m.key)!; const Icon = METER_ICON[m.key]; const tone = LEVEL_TONE[m.level];
  return (
    <div>
      <div className="mb-1.5 flex items-baseline gap-2 text-sm"><Icon className="size-4 shrink-0 self-center" style={{ color: tone }} /><span className="min-w-0 flex-1 font-semibold">{d.label}</span><span className="shrink-0 tabular-nums" data-no-translate data-n><b>{amountOf(m.key, m.used)}</b>{m.limit !== null && <span className="muted"> / {amountOf(m.key, m.limit)}</span>}</span></div>
      {m.limit !== null ? <FillBar percent={m.percent ?? 0} tone={tone} /> : <div className="text-xs muted">No separate limit</div>}
    </div>
  );
}
export const Fact = ({ label, children, className }: { label: string; children: ReactNode; className?: string }) => <div className={cx("min-w-0", className)}><dt className="text-xs muted">{label}</dt><dd className="mt-0.5 text-sm font-semibold break-words">{children}</dd></div>;
export const None = ({ children = "Not filled in" }: { children?: string }) => <span className="font-normal muted">{children}</span>;
export const Num = ({ value, className }: { value: number; className?: string }) => <AnimatedNumber value={value} className={cx("tabular-nums", className)} />;
export const Note = ({ tone = TONE.warn, icon: Icon = AlertTriangle, children, action }: { tone?: string; icon?: LucideIcon; children: ReactNode; action?: ReactNode }) => <div className="co-card co-tint co-edge flex flex-wrap items-center gap-3 py-3 pe-4 ps-5 text-sm" style={{ "--tone": tone } as React.CSSProperties}><Icon className="size-5 shrink-0" style={{ color: tone }} /><div className="min-w-0 flex-1 basis-56">{children}</div>{action}</div>;

/** The logo on a white plate, or the first letters of the name. */
export function CompanyLogo({ p, size = 84 }: { p: Pick<Profile, "logoUrl" | "name" | "displayName">; size?: number }) {
  const name = p.displayName || p.name;
  // eslint-disable-next-line @next/next/no-img-element
  return <span className="grid shrink-0 place-items-center overflow-hidden rounded-2xl bg-[#fff] p-2 shadow-xl ring-1 ring-white/40" style={{ width: size, height: size }}>{p.logoUrl ? <img src={p.logoUrl} alt={name} className="max-h-full max-w-full object-contain" /> : <span className="bg-[linear-gradient(135deg,#2f5bff,#7c4dff)] bg-clip-text font-black text-transparent" style={{ fontSize: size * 0.36 }} data-no-translate>{name.split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase()}</span>}</span>;
}
/** A small town whose windows light up. Decoration only. */
export function Skyline({ className }: { className?: string }) {
  const T: [number, number, number, string][] = [[8, 74, 34, "#4c74ff"], [48, 46, 40, "#7c4dff"], [94, 18, 46, "#2f9bff"], [146, 58, 36, "#5a5cff"], [188, 34, 42, "#22b8dc"], [236, 80, 30, "#7c4dff"]];
  return <svg viewBox="0 0 280 170" className={className} aria-hidden>{T.map(([x, y, w, c], i) => <g key={x} className="co-tower"><rect x={x} y={y} width={w} height={160 - y} rx="5" fill={c} opacity=".85" /><rect x={x} y={y} width={w * 0.32} height={160 - y} rx="5" fill="#fff" opacity=".12" />{Array.from({ length: Math.floor((150 - y) / 17) }, (_, r) => Array.from({ length: Math.floor((w - 8) / 11) }, (_, k) => <rect key={`${r}-${k}`} className={(r * 3 + k + i) % 4 === 0 ? "co-win" : undefined} style={{ animationDelay: `${-((r * 7 + k * 5 + i * 3) % 6)}s` }} x={x + 6 + k * 11} y={y + 9 + r * 17} width="6" height="8" rx="1.5" fill={(r + k + i) % 3 ? "#dbe8ff" : "#ffe9a8"} opacity=".85" />))}</g>)}<path className="co-flow" d="M8 164H272" stroke="#8fd4ff" strokeWidth="2.5" strokeLinecap="round" /></svg>;
}

// ------------------------------------------------------------------ writing to the SampBidx team
export type AskKind = "UPGRADE" | "LIMIT" | "FEATURE" | "QUESTION";
const ASK: Record<AskKind, { title: string; hint: string; start: string }> = {
  UPGRADE: { title: "Ask for this plan", hint: "The SampBidx team answers with the next steps. Nothing changes and nothing is charged until then.", start: "We would like to change to this plan." }, LIMIT: { title: "Ask for a higher limit", hint: "Say how much you need and from when.", start: "We need a higher limit." },
  FEATURE: { title: "Ask for this feature", hint: "The SampBidx team tells you what it costs and when it can start.", start: "We would like to use this feature." }, QUESTION: { title: "Write to the SampBidx team", hint: "Questions about your plan, your invoices or your account.", start: "" },
};
export function AskTeam({ kind, about, name, onClose, onSent }: { kind: AskKind; about?: string; name?: string; onClose: () => void; onSent?: () => void }) {
  const [text, setText] = useState(ASK[kind].start); const [busy, setBusy] = useState(false); const [bad, setBad] = useState(""); const toast = useToast();
  const send = async () => {
    setBusy(true); setBad("");
    try { await post("/company/request", { kind, about, text }); toast({ tone: "ok", text: "Sent to the SampBidx team" }); onSent?.(); onClose(); } catch (e) { const f = e instanceof ApiError ? e.fields[0]?.message : undefined; if (f) setBad(f); else toast({ tone: "bad", text: errorText(e) }); setBusy(false); }
  };
  return <Modal open onClose={onClose} icon={LifeBuoy} title={ASK[kind].title} text={ASK[kind].hint} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={text.trim().length < 3} onClick={send}>Send</Button></>}>{name && <div className="mb-4 flex items-center gap-2 rounded-xl border p-3 text-sm font-bold"><Sparkles className="size-4 text-(--accent)" /><span>{name}</span></div>}<Field label="Your message" error={bad}><Textarea value={text} maxLength={1500} onChange={(e) => setText(e.target.value)} /></Field></Modal>;
}

