"use client";
import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { ArrowRight, Ban, ChevronLeft, ChevronRight, Clock4, Crown, FileStack, GitBranch, Gauge, History, KeyRound, LogOut, Search, ShieldCheck, SlidersHorizontal, Undo2, UserCog, UserPlus, Workflow, type LucideIcon } from "lucide-react";
import { Button, Empty, Field, Input, Modal, Select, Skeleton, Textarea, errorText, useToast } from "@/components/ui";
import { post } from "@/lib/api";
import { fmtDateTime } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { ROLE_LABEL, type Role } from "@/lib/people";
import { grantState } from "./Editor";
import { AccessPill, STATUS_WORD, mix, useCapabilities, useDesk, type Grant, type State, type Status } from "./kit";

type Rec = Record<string, unknown>;
export interface HistoryItem { id: string; userId: string | null; subject: string; kind: string; before: Rec; after: Rec; features: string[]; featureNames: string[]; reason: string | null; result: "APPLIED" | "REFUSED"; byName: string; byRole: string; at: string; restorable: boolean }
export interface HistoryPage { total: number; page: number; pageSize: number; items: HistoryItem[] }
const KIND: Record<string, [string, LucideIcon, string]> = {
  ACCESS: ["Access changed", SlidersHorizontal, "var(--accent)"], CASCADE: ["Changed with the level above", GitBranch, "var(--warn)"], ROLE: ["Role changed", UserCog, "#8b5cf6"], REACH: ["Rights of an administrator changed", UserCog, "#8b5cf6"], MANAGER: ["Access comes from somebody else", Workflow, "#0ea5e9"], STATUS: ["Account status changed", ShieldCheck, "var(--bad)"], SESSIONS: ["Signed out", LogOut, "var(--warn)"], PASSWORD: ["Password reset", KeyRound, "var(--warn)"],
  TEMPLATE: ["Template used or changed", FileStack, "#14b8a6"], ROLE_ACCESS: ["Access of a role changed", ShieldCheck, "#0ea5e9"], LIMITS: ["Limits of the Console changed", Gauge, "#f59e0b"], REQUEST: ["Request decided", KeyRound, "var(--ok)"], EXPIRED: ["Temporary access ended", Clock4, "var(--muted)"], OWNER: ["Ownership handed over", Crown, "#f59e0b"], CREATED: ["Account created", UserPlus, "var(--ok)"], RESTORED: ["Access restored", Undo2, "var(--ok)"],
};
export const BY_ROLE: Record<string, string> = { console: "Console Admin", primary: "Primary Super Admin", super: "Super Admin", admin: "Admin", member: "Member", system: "Automatic" };
/** What applied to the feature; for a setting that only repeats the role, the setting itself. */
const side = (r: Rec, k: string) => { const v = ((r.access as Rec | undefined)?.[k] ?? r[k]) as (State & Partial<Grant> & { own?: State & Partial<Grant> }) | null | undefined; return v?.own && !v.level ? v.own : v; };
const state = (k: string, v: (State & Partial<Grant>) | null | undefined): State | null => (!v ? null : Array.isArray(v.actions) && !v.visibility ? v : v.visibility || v.level ? grantState(k, { level: v.level, visibility: v.visibility ?? "visible", actions: v.actions, until: v.until }) : null);

/** Plain words for changes that are not about single features. */
function facts(h: HistoryItem): [string, string][] {
  const w = (r: Rec) => [r.role && ROLE_LABEL[r.role as Role], r.status && STATUS_WORD[r.status as Status], "manager" in r && ((r.manager as string) ?? "Organisation"), r.owner as string, h.kind === "TEMPLATE" && (r.name as string), r.template as string, r.decision === "DECLINED" && "Declined", r.removed && "Deleted", r.attempted as string].filter(Boolean).join(" · ");
  const [a, b] = [w(h.before), w(h.after)]; return a === b || (!a && !b) ? [] : [[a || "–", b || "–"]];
}

export function HistoryRow({ h, i = 0, short, onRestore }: { h: HistoryItem; i?: number; short?: boolean; onRestore?: (h: HistoryItem) => void }) {
  const [name, Icon, tone] = KIND[h.kind] ?? [h.kind, History, "var(--accent)"]; const no = h.result === "REFUSED"; const c = no ? "var(--bad)" : tone; const words = facts(h);
  const lines = h.features.map((k, n) => ({ k, n: h.featureNames[n], from: state(k, side(h.before, k)), to: state(k, side(h.after, k)) }));
  const show = (k: string, s: State | null) => (s ? <AccessPill feature={k} s={s} /> : <span className="text-xs muted">As the role</span>);
  return (
    <motion.li initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 12) * 0.02 }} className="relative ps-12 pb-4">
      <span className="absolute start-[17px] top-9 bottom-0 w-px bg-(--border)" aria-hidden /><span className="absolute start-0 top-0 grid size-9 place-items-center rounded-xl" style={{ background: mix(c, 14), color: c }}>{no ? <Ban className="size-4" /> : <Icon className="size-4" />}</span>
      <div className="flex flex-wrap items-baseline gap-x-2 text-sm"><b>{no ? "Refused attempt" : name}</b><span className="font-semibold" data-no-translate>{h.subject}</span><span className="ms-auto whitespace-nowrap text-xs muted">{fmtDateTime(h.at)}</span></div>
      <div className="text-xs muted"><span data-no-translate>{h.byName}</span>{h.byRole !== "system" && <> · <span>{BY_ROLE[h.byRole] ?? h.byRole}</span></>}{h.reason && <> · <span className="font-semibold text-(--text)" data-no-translate>{h.reason}</span></>}</div>
      {words.map(([a, b]) => <div key={b} className="mt-1 flex flex-wrap items-center gap-2 text-xs font-semibold" data-no-translate><span className="muted">{a}</span><ArrowRight className="size-3 muted rtl:rotate-180" /><span>{b}</span></div>)}
      {lines.length > 0 && (short || lines.length > 4 ? <details className="mt-1.5 text-sm"><summary className="cursor-pointer text-xs font-semibold text-(--accent)">{h.featureNames.slice(0, 3).join(", ")}{lines.length > 3 && ` +${lines.length - 3}`}</summary><Lines rows={lines} show={show} /></details> : <Lines rows={lines} show={show} />)}
      {h.restorable && onRestore && <Button size="sm" variant="ghost" className="mt-1.5" icon={<Undo2 className="size-3.5" />} onClick={() => onRestore(h)}>Put back what was before</Button>}
    </motion.li>
  );
}
const Lines = ({ rows, show }: { rows: { k: string; n: string; from: State | null; to: State | null }[]; show: (k: string, s: State | null) => React.ReactNode }) => <ul className="mt-1.5 grid gap-1 xl:grid-cols-2">{rows.map((l) => <li key={l.k} className="flex flex-wrap items-center gap-2 rounded-lg bg-(--surface-2) px-2.5 py-1.5 text-xs"><span className="min-w-28 flex-1 font-semibold">{l.n}</span>{show(l.k, l.from)}<ArrowRight className="size-3 muted rtl:rotate-180" />{show(l.k, l.to)}</li>)}</ul>;

export function RestoreDialog({ h, onClose, onDone }: { h: { id: string; subject: string; names: string[] }; onClose: () => void; onDone: () => void }) {
  const desk = useDesk(); const toast = useToast(); const [reason, setReason] = useState(""); const [busy, setBusy] = useState(false);
  return (
    <Modal open onClose={onClose} title="Put back the earlier access?" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} icon={<Undo2 className="size-4" />} onClick={async () => { setBusy(true); try { await post(desk.at(`history/${h.id}/restore`), { reason: reason || undefined }); toast({ tone: "ok", text: "Restored. It applies at once." }); onDone(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); setBusy(false); } }}>Restore</Button></>}>
      <p className="mb-2 text-sm"><b data-no-translate>{h.subject}</b></p><p className="mb-4 text-sm muted">{h.names.join(", ")}</p><Field label="Note for the history"><Textarea className="min-h-20" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
    </Modal>
  );
}

/** The complete record of who changed what for whom. It can be filtered, and nobody can change or remove a line. */
export function HistoryList({ userId, onChanged }: { userId?: string; onChanged?: () => void }) {
  const desk = useDesk(); const { data: caps } = useCapabilities(); const [f, setF] = useState({ kind: "", feature: "", result: "", from: "", to: "" }); const [text, setText] = useState(""); const [q, setQ] = useState(""); const [page, setPage] = useState(1); const [back, setBack] = useState<HistoryItem | null>(null);
  useEffect(() => { const t = setTimeout(() => { setQ(text.trim()); setPage(1); }, 250); return () => clearTimeout(t); }, [text]);
  const query = new URLSearchParams({ page: String(page), pageSize: "30", ...Object.fromEntries(Object.entries({ ...f, q, userId }).filter(([, v]) => v)) as Record<string, string> }); const { data, mutate } = useApi<HistoryPage>(desk.at(`history?${query}`));
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => { setF({ ...f, [k]: e.target.value }); setPage(1); }; const pages = Math.max(1, Math.ceil((data?.total ?? 0) / 30));
  return (
    <div>
      <div className="mb-5 flex flex-wrap gap-2">
        {!userId && <label className="flex min-w-52 flex-1 items-center gap-2 rounded-xl border bg-(--surface-solid) px-3 py-2"><Search className="size-4 muted" /><input value={text} onChange={(e) => setText(e.target.value)} placeholder="Person, administrator or note" aria-label="Search the history" className="w-full bg-transparent text-sm outline-none" /></label>}
        <Select aria-label="Kind of change" className="h-10! w-48 py-0! text-sm" value={f.kind} onChange={set("kind")}><option value="">Every kind of change</option>{Object.entries(KIND).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</Select>
        <Select aria-label="Feature" className="h-10! w-48 py-0! text-sm" value={f.feature} onChange={set("feature")}><option value="">Every feature</option>{caps?.features.map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}</Select>
        <Select aria-label="Result" className="h-10! w-36 py-0! text-sm" value={f.result} onChange={set("result")}><option value="">Any result</option><option value="APPLIED">Carried out</option><option value="REFUSED">Refused</option></Select>
        <label className="flex items-center gap-1.5 text-xs muted"><span>From</span><Input type="date" className="h-10! w-38 text-sm" value={f.from} onChange={set("from")} /></label><label className="flex items-center gap-1.5 text-xs muted"><span>To</span><Input type="date" className="h-10! w-38 text-sm" value={f.to} onChange={set("to")} /></label>
      </div>
      {!data ? <Skeleton className="h-80" /> : !data.items.length ? <Empty icon={<History className="size-7" />} title="Nothing recorded yet" text="Every change of a role, permission or account appears here with the person, the time and the note." /> : <ul>{data.items.map((h, i) => <HistoryRow key={h.id} h={h} i={i} onRestore={desk.may("manage") ? setBack : undefined} />)}</ul>}
      {data && data.total > 30 && <div className="mt-2 flex items-center justify-end gap-3 text-sm"><span className="muted tabular-nums">{page} / {pages}</span><Button size="sm" variant="soft" aria-label="Previous page" disabled={page === 1} onClick={() => setPage(page - 1)}><ChevronLeft className="size-4" /></Button><Button size="sm" variant="soft" aria-label="Next page" disabled={page >= pages} onClick={() => setPage(page + 1)}><ChevronRight className="size-4" /></Button></div>}
      {back && <RestoreDialog h={{ id: back.id, subject: back.subject, names: back.featureNames }} onClose={() => setBack(null)} onDone={() => { setBack(null); void mutate(); onChanged?.(); }} />}
    </div>
  );
}
