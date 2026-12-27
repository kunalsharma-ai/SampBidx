"use client";
import { useMemo, useState } from "react";
import { Crown, Lock, LockOpen, ShieldCheck, Star, Truck, LifeBuoy } from "lucide-react";
import { VENDOR_AVAILABILITY, VENDOR_PRIORITIES, VENDOR_RESPONSES, formatMinutes, type VendorResponse, type VendorStats } from "@sampbidx/core";
import { Badge, Button, Field, Input, Modal, Toggle } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import { post } from "@/lib/api";
import { cx } from "@/lib/format";
import { useWide } from "../logos/Mark";
import { One, useAct, useLookups, type Option } from "../ops/bits";

export type VendorItem = { id: string; code: string; name: string; logoUrl: string | null; website: string | null; status: string; priority: number | null; locked: boolean; country: string | null; city: string | null; countriesCovered: string[]; methodologies: string[]; specializations: string[]; audiences: string[]; panelSize: number | null; preferredChannel: string | null; paymentTerms: string | null; currency: string; availability: string; qualityScore: number | null; deliveryScore: number | null; riskLevel: string | null; createdAt: string; contact: { name: string; email: string | null; phone: string | null } | null; stats: (VendorStats & { lastAt: string | null }) | null; score: number | null; responseRate: number | null };

export const PRIORITY_COLOR: Record<number, string> = { 1: "var(--v4)", 2: "var(--v3)", 3: "var(--v1)", 4: "var(--v0)", 0: "var(--v0)" };
const ICON: Record<number, typeof Crown> = { 1: Crown, 2: Star, 3: Truck, 4: LifeBuoy };
export const VENDOR_PRIORITY_OPTIONS: Option[] = [1, 2, 3, 4].map((p) => ({ value: String(p), label: `${p} ${VENDOR_PRIORITIES[p].name}`, hint: VENDOR_PRIORITIES[p].text }));
export function VendorPriority({ p, locked }: { p: number | null; locked?: boolean }) {
  if (!p) return <span className="text-xs muted">Not set</span>;
  const I = ICON[p];
  return <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-bold" style={{ borderColor: `color-mix(in oklab, ${PRIORITY_COLOR[p]} 55%, transparent)`, background: `color-mix(in oklab, ${PRIORITY_COLOR[p]} ${p === 1 ? 20 : 9}%, transparent)` }}><I className="size-3.5" style={{ color: PRIORITY_COLOR[p] }} />{p} <span>{VENDOR_PRIORITIES[p].name}</span>{locked && <Lock className="size-3 muted" aria-label="Locked" />}</span>;
}
export function VendorLogo({ name, url, size = 40 }: { name: string; url?: string | null; size?: number }) {
  const wide = useWide();
  // eslint-disable-next-line @next/next/no-img-element
  if (url) return <img ref={wide.ref} onLoad={wide.onLoad} src={url} alt="" className="shrink-0 rounded-xl border bg-white object-contain p-1" style={{ width: size, height: size, ...wide.style }} />;
  return <span aria-hidden className="grid shrink-0 place-items-center rounded-xl font-extrabold text-white" style={{ width: size, height: size, fontSize: size * 0.36, background: "linear-gradient(135deg, #0f766e, #134e4a)" }}>{name.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("")}</span>;
}

const TONE: Record<VendorResponse, "neutral" | "info" | "warn" | "ok" | "bad" | "accent"> = { PREPARED: "neutral", SENT: "info", DELIVERED: "info", ACKNOWLEDGED: "info", UNDER_REVIEW: "info", COSTING_RECEIVED: "accent", CLARIFICATION: "warn", NEGOTIATION: "warn", APPROVED: "ok", REJECTED: "bad", DECLINED: "bad", NO_RESPONSE: "warn", EXPIRED: "neutral" };
export const ResponseBadge = ({ r }: { r: VendorResponse }) => <Badge tone={TONE[r]}>{VENDOR_RESPONSES[r]}</Badge>;
export const Availability = ({ a }: { a: string }) => <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-semibold"><span className="size-2 rounded-full" style={{ background: a === "AVAILABLE" ? "var(--tat-ok)" : a === "LIMITED" ? "var(--tat-warn)" : "var(--tat-bad)" }} />{VENDOR_AVAILABILITY[a as keyof typeof VENDOR_AVAILABILITY] ?? a}</span>;
export function Score({ v, size = 44 }: { v: number | null; size?: number }) {
  const r = size / 2 - 4, len = 2 * Math.PI * r;
  return <span role="img" aria-label={v === null ? "Insufficient data for a performance score" : `Performance score ${v} of 100`} title={v === null ? "Insufficient data for a performance score" : "Performance score"} className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }}><svg viewBox={`0 0 ${size} ${size}`} className="absolute inset-0 -rotate-90"><circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--border)" strokeWidth="4" />{v !== null && v > 0 && <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--d1)" strokeWidth="4" strokeLinecap="round" strokeDasharray={`${(v / 100) * len} ${len}`} />}</svg><b className="relative text-xs tabular-nums">{v ?? "–"}</b></span>;
}
export const percent = (v: number | null | undefined) => (v === null || v === undefined ? "–" : `${v}%`);
export const duration = (v: number | null | undefined) => (v === null || v === undefined ? "–" : formatMinutes(v));

/** Bids a request can be made for, or that have requests. */
export function BidPick({ value, onChange, open: onlyOpen }: { value: string; onChange: (id: string) => void; open?: boolean }) {
  const { data } = useApi<{ id: string; ref: string; title: string; status: string }[]>("/bids"); const list = useMemo(() => (data ?? []).filter((b) => !onlyOpen || !["won", "partially_won", "converted_to_project", "lost", "cancelled", "no_bid", "archived"].includes(b.status)).map((b) => ({ value: b.id, label: `${b.ref} · ${b.title}` })), [data, onlyOpen]);
  return <One label="Bid" options={list} value={value} onChange={onChange} placeholder={data ? "Choose a bid" : "Loading…"} />;
}
export function PersonPick({ value, onChange, label = "Assigned employee" }: { value: string; onChange: (v: string) => void; label?: string }) { const { data: l } = useLookups(); return <One label={label} options={(l?.people ?? []).map((p) => ({ value: p.id, label: p.name, hint: p.workspace }))} value={value} onChange={onChange} placeholder="Choose a person" />; }

export function PriorityDialog({ v, onClose, onDone }: { v: { id: string; name: string; priority: number | null; locked: boolean }; onClose: () => void; onDone: () => unknown }) {
  const [p, setP] = useState(v.priority ?? 3); const [lock, setLock] = useState(true); const [reason, setReason] = useState(""); const { act, busy } = useAct();
  return <Modal open onClose={onClose} title={<>Priority of <span data-no-translate>{v.name}</span></>} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy === "p"} onClick={() => act("p", async () => { await post(`/desk/vendors/${v.id}/priority`, { priority: p, locked: lock, ...(reason ? { reason } : {}) }); await onDone(); onClose(); }, "Priority saved")}>Save</Button></>}><div className="space-y-4">
    <div role="radiogroup" className="grid gap-2 sm:grid-cols-2">{[1, 2, 3, 4].map((n) => { const I = ICON[n]; return <button key={n} type="button" role="radio" aria-checked={p === n} onClick={() => setP(n)} className={cx("flex gap-3 rounded-2xl border p-3 text-start transition", p === n && "ring-2")} style={{ ["--tw-ring-color" as string]: PRIORITY_COLOR[n] }}><I className="mt-0.5 size-5 shrink-0" style={{ color: PRIORITY_COLOR[n] }} /><span><b className="block">{n} {VENDOR_PRIORITIES[n].name}</b><span className="text-xs muted">{VENDOR_PRIORITIES[n].text}</span></span></button>; })}</div>
    <label className="flex items-center gap-3 text-sm"><Toggle checked={lock} onChange={setLock} label="Lock this priority" />{lock ? <Lock className="size-4" /> : <LockOpen className="size-4" />}<span>{lock ? "Locked: the automatic ranking never changes it" : "Not locked: the automatic ranking may change it"}</span></label>
    <Field label="Reason" hint="Optional, shown in the vendor's history"><Input value={reason} onChange={(e) => setReason(e.target.value)} /></Field></div></Modal>;
}
export const Confidential = ({ children }: { children: React.ReactNode }) => <div className="flex items-start gap-2 rounded-xl border p-3 text-sm" style={{ borderColor: "color-mix(in oklab, var(--tat-ok) 40%, transparent)", background: "color-mix(in oklab, var(--tat-ok) 7%, transparent)" }}><ShieldCheck className="mt-0.5 size-4 shrink-0 text-(--tat-ok)" /><div>{children}</div></div>;
