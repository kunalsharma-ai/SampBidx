"use client";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { motion } from "motion/react";
import { ArrowDownRight, ArrowLeft, ArrowRight, ArrowUpRight, Award, BadgeCheck, Ban, Banknote, BriefcaseBusiness, Building2, CalendarClock, CircleGauge, ClipboardCheck, FileInput, FolderKanban, GitCompareArrows, Hand, History, Info, Mail, MapPin, PackageCheck, PackageX, Phone, Send, ShieldCheck, SlidersHorizontal, Sparkles, Star, Target, Undo2, UserRoundCheck, Users, type LucideIcon } from "lucide-react";
import { SCORE_PARTS, metricDef } from "@sampbidx/core";
import { Button, Empty, Skeleton, Tabs } from "@/components/ui";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { put } from "@/lib/api";
import { APP } from "@/lib/routing";
import { cx, fmtDate, fmtMoney, timeAgo } from "@/lib/format";
import { countryNames, useAct } from "../ops/bits";
import { Failed } from "../ops/Work";
import { ChartCard, Columns, Lines } from "../desk/charts";
import { AdjustDialog, ClassDialog, EvaluateDialog, OwnerDialog, refreshPartners } from "./dialogs";
import { EvaluationList, type Evaluation } from "./Evaluations";
import { ClassBadge, Halo, MoveUp, Reasons, ScoreRing, figure, pointLabel, shortMoney, sideOf, toneColor, useClasses, type PartnerItem, type Point, type ScoreDetail, type Side } from "./look";

type Grain = "month" | "quarter" | "year";
interface HistoryItem { id: string; kind: string; from: string | null; to: string | null; moved: string | null; score: number | null; by: string | null; reason: string | null; at: string; details: { rules?: boolean; from?: string | number | null; to?: string | number | null; verified?: boolean } }
interface Step { at: string; kind: string; ref: string; title: string; href: string | null; amount: string | null; currency: string | null }
export interface One extends PartnerItem {
  currency: string; money: boolean; missing: string[]; activityMonths: number; firstAt: string | null; verifiedBy: string | null; paymentTerms: string | null; series: Point[]; grain: Grain; override: { key: string; reason: string | null; by: string | null; at: string } | null; scoreDetail: ScoreDetail | null; history: HistoryItem[]; timeline: Step[];
  rights: { class: boolean; owner: boolean; adjust: boolean; evaluate: boolean; verify: boolean };
}

/** Class, figures and changes of a client, inside its own page. */
export function ClientIntel({ id }: { id: string }) {
  const { data: me } = useMe(); const sees = canUse(me, "clients") && canUse(me, "client_intelligence"); const [grain, setGrain] = useState<Grain>("month"); const { data: v, error, mutate } = useApi<One>(sees ? `/partners/clients/${id}?grain=${grain}` : null, { keepPreviousData: true }); const [dlg, setDlg] = useState<"" | "class" | "owner">(""); const close = () => setDlg("");
  if (!sees) return null; if (error && !v) return <Failed e={error} />; if (!v) return <Skeleton className="h-96" />;
  return (
    <div className="space-y-5">
      <Missing list={v.missing} />
      <div className="flex flex-wrap items-center gap-2"><Owner v={v} onChange={v.rights.owner ? () => setDlg("owner") : undefined} /><Link href={`${APP}/clients/intelligence?view=compare&compare=${id}`}><Button tabIndex={-1} variant="outline" icon={<GitCompareArrows className="size-4" />}>Compare</Button></Link></div>
      <FigureStrip side="clients" v={v} groups={[["Requests and bids", ["requests", "opportunities", "submitted", "won", "lost", "winRate"]], ["Business", ["potentialValue", "awardedValue", "confirmedRevenue", "invoicedValue", "collectedValue", "pendingValue"]], ["Relationship", ["requestsPerQuarter", "winsPerQuarter", "contribution", "averageValue", "growth", "relationshipDays"]]]} />
      <div className="grid grid-cols-1 items-start gap-5 *:min-w-0 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"><div className="space-y-5"><ClassCard side="clients" v={v} onChange={v.rights.class ? () => setDlg("class") : undefined} /><Changes side="clients" list={v.history} /></div><Trends side="clients" v={v} grain={grain} onGrain={setGrain} /></div>
      {v.figures.requests === 0 && <p className="text-center text-sm muted">The figures fill by themselves with the first request of this client.</p>}
      {dlg === "class" && <ClassDialog side="clients" id={id} name={v.name} now={v.classKey} auto={v.autoKey} byHand={v.byHand} onClose={close} onDone={() => mutate()} />}{dlg === "owner" && <OwnerDialog ids={[id]} now={v.owner?.id} onClose={close} onDone={() => mutate()} />}
    </div>
  );
}
const Missing = ({ list }: { list: string[] }) => (list.length ? <p className="rounded-xl border border-(--warn) p-3 text-sm"><span>Amounts in these currencies are left out, because no exchange rate is set:</span> <b data-no-translate>{list.join(", ")}</b></p> : null);

function Owner({ v, onChange }: { v: One; onChange?: () => void }) {
  return <div className="flex items-center gap-3 rounded-2xl border bg-(--surface-solid) p-3 pe-4"><span className="grid size-10 place-items-center rounded-xl bg-(--surface-2) text-(--d1)"><UserRoundCheck className="size-5" /></span><div className="text-sm"><div className="text-xs muted">Relationship Owner</div><b data-no-translate={!!v.owner || undefined}>{v.owner?.name ?? "Nobody yet"}</b></div>{onChange && <Button size="sm" variant="ghost" onClick={onChange}>Change</Button>}</div>;
}
/** The class, why it applies, and what is missing for the next one. */
function ClassCard({ side, v, onChange }: { side: Side; v: One; onChange?: () => void }) {
  const cl = useClasses(side), c = cl.of(v.classKey), next = cl.of(v.next?.key); const soon = v.pending ? cl.of(v.pending.key) : null;
  return <section className="desk-panel p-5"><div className="mb-3 flex items-center justify-between gap-2"><h2 className="flex items-center gap-2 font-extrabold"><Award className="size-4 text-(--d1)" />Classification</h2>{onChange && <Button size="sm" variant="ghost" icon={<Hand className="size-3.5" />} onClick={onChange}>Change</Button>}</div>
    <ClassBadge side={side} of={v} currency={v.currency} size="lg" /><p className="mt-3 text-sm muted">{c?.description ?? "There is not enough recorded history for a class yet."}</p><p className="mt-1 text-xs muted"><span>Since</span> <b>{fmtDate(v.since)}</b></p>
    {v.override && <div className="mt-4 rounded-xl border border-dashed p-3 text-sm"><b>Set by a person, not by the rules.</b><p className="mt-1 break-words muted" data-no-translate>{[v.override.by, fmtDate(v.override.at)].filter(Boolean).join(", ")}{v.override.reason ? `: ${v.override.reason}` : ""}</p><p className="mt-2 flex flex-wrap items-center gap-2 text-xs"><span>The rules lead to:</span><ClassBadge side={side} of={{ classKey: v.autoKey, byHand: false }} size="sm" /></p></div>}
    {!v.override && !!v.reasons.length && <div className="mt-4 border-t pt-4"><div className="mb-2 text-sm font-semibold muted">Why this class</div><Reasons list={v.reasons} side={side} currency={v.currency} /></div>}
    {v.pending && <p className="mt-4 rounded-xl bg-(--surface-2) p-3 text-sm"><span>The records point to another class:</span> <b>{soon?.label ?? "Insufficient data"}</b>. <span>If this lasts, it changes on</span> <b>{fmtDate(v.pending.on)}</b>.</p>}
    {v.next && next && !v.override && <div className="mt-4 rounded-2xl border p-4" style={{ borderColor: `color-mix(in oklab, ${toneColor(next.tone)} 45%, var(--border))` }}><div className="mb-2.5 flex flex-wrap items-center gap-2 text-sm font-bold"><Target className="size-4" /><span>Still missing for</span><ClassBadge side={side} of={{ classKey: next.key, byHand: false }} size="sm" /></div>{v.next.history !== null && <p className="mb-2 text-sm"><span>Recorded history needed:</span> <b>{v.next.history}</b></p>}<Reasons tight list={v.next.missing} side={side} currency={v.currency} /></div>}</section>;
}
function FigureStrip({ side, v, groups }: { side: Side; v: One; groups: [string, string[]][] }) {
  return <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">{groups.map(([t, keys]) => { const l = keys.filter((k) => k in v.figures); if (!l.length) return null; return <section key={t} className="desk-panel overflow-hidden"><h2 className="px-4 pt-4 text-sm font-semibold muted">{t}</h2><dl className="grid grid-cols-[repeat(auto-fill,minmax(7.75rem,1fr))]">{l.map((k) => { const m = metricDef(sideOf(side), k)!; const x = v.figures[k]; return <div key={k} title={m.text} className="min-w-0 p-4"><dd className={cx("truncate text-lg font-extrabold tabular-nums", (x === null || x === undefined) && "muted")}>{m.unit === "money" && x !== null && x !== undefined ? shortMoney(x, v.currency) : figure(x, m.unit, v.currency)}</dd><dt className="text-xs leading-tight muted">{m.label}</dt></div>; })}</dl></section>; })}</div>;
}
function Trends({ side, v, grain, onGrain }: { side: Side; v: One; grain: Grain; onGrain: (g: Grain) => void }) {
  const s = v.series, labels = s.map((p) => pointLabel(p.key)); const pickGrain = <div role="group" aria-label="Period" className="inline-flex max-w-full flex-wrap rounded-xl border p-1 text-xs font-semibold">{([["month", "Months"], ["quarter", "Quarters"], ["year", "Years"]] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={grain === k} onClick={() => onGrain(k)} className={cx("rounded-lg px-3 py-1", grain === k ? "bg-(--d1) text-(--surface-solid)" : "muted")}>{l}</button>)}</div>;
  const lines = side === "clients" ? ([["requests", "Requests", "var(--v1)"], ["submitted", "Quotations", "var(--v7)"], ["won", "Awarded", "var(--v3)"]] as const) : ([["requests", "Requests", "var(--v1)"], ["quotes", "Quotations", "var(--v7)"], ["completed", "Completed", "var(--v3)"]] as const); const cash = side === "clients" ? "awarded" as const : "value" as const;
  return <div className="space-y-5"><ChartCard title={side === "clients" ? "Business over time" : "Work over time"} action={pickGrain} table={{ head: ["Period", ...lines.map(([, l]) => l)], rows: s.map((p) => [p.key, ...lines.map(([k]) => p[k] ?? null)]) }}><Lines height={230} labels={labels} series={lines.map(([k, name, color]) => ({ name, color, values: s.map((p) => p[k] ?? 0) }))} /></ChartCard>
    {side === "vendors" && <ChartCard title="Performance score over time" note="Periods without enough data stay empty" table={{ head: ["Period", "Score"], rows: s.map((p) => [p.key, p.score ?? null]) }}><Lines height={200} max={100} labels={labels} series={[{ name: "Score", color: "var(--v3)", values: s.map((p) => p.score ?? null) }]} /></ChartCard>}
    {v.money && <ChartCard title={side === "clients" ? "Awarded value" : "Business value"} note={v.currency} table={{ head: ["Period", "Value"], rows: s.map((p) => [p.key, fmtMoney(p[cash] ?? 0, v.currency)]) }}><Columns height={200} color="var(--v3)" fmt={(x) => shortMoney(x, v.currency)} data={s.map((p) => ({ key: p.key, label: pointLabel(p.key), title: p.key, value: p[cash] ?? 0 }))} /></ChartCard>}</div>;
}
function Changes({ side, list }: { side: Side; list: HistoryItem[] }) {
  const cls = (k: string | null) => <ClassBadge side={side} of={{ classKey: k, byHand: false }} size="sm" />;
  return <section className="desk-panel p-5"><h2 className="mb-4 flex items-center gap-2 font-extrabold"><Award className="size-4 text-(--d1)" />{side === "clients" ? "Class and owner" : "Class, score and verification"}</h2>{!list.length ? <Empty icon={<Award className="size-7" />} title="No changes yet" /> : <ul className="space-y-4">{list.map((e) => { const d = e.details ?? {}; const I = e.kind === "OWNER" ? UserRoundCheck : e.kind === "ADJUST" ? SlidersHorizontal : e.kind === "VERIFY" ? ShieldCheck : e.kind === "RELEASE" ? Undo2 : e.kind === "OVERRIDE" ? Hand : e.moved === "DOWN" ? ArrowDownRight : ArrowUpRight; return <li key={e.id} className="flex gap-3 text-sm"><span className={cx("grid size-9 shrink-0 place-items-center rounded-xl bg-(--surface-2)", e.moved === "UP" ? "text-(--tat-ok)" : e.moved === "DOWN" ? "text-(--tat-warn)" : "muted")}><I className="size-4" /></span><div className="min-w-0 flex-1">
    <b>{e.kind === "OWNER" ? "Relationship Owner" : e.kind === "ADJUST" ? "Score adjusted" : e.kind === "VERIFY" ? (d.verified ? "Vendor approved" : "Approval removed") : e.kind === "OVERRIDE" ? "Class set by a person" : e.kind === "RELEASE" ? "Returned to automatic" : e.from === null ? "First class" : e.moved === "UP" ? "Moved up" : e.moved === "DOWN" ? "Moved down" : "Class changed"}</b>
    {["CLASS", "OVERRIDE", "RELEASE"].includes(e.kind) ? <div className="mt-1.5 flex flex-wrap items-center gap-1.5">{e.from !== null && <>{cls(e.from)}<ArrowRight className="size-3.5 muted rtl:rotate-180" /></>}{cls(e.to)}</div> : ["OWNER", "ADJUST"].includes(e.kind) && <div className="mt-0.5" data-no-translate>{d.from ?? "–"} → <b>{d.to ?? "–"}</b></div>}
    {e.reason && <p className="mt-1 break-words" data-no-translate>{e.reason}</p>}<p className="mt-1 text-xs muted"><span data-no-translate>{fmtDate(e.at)}{e.by ? `, ${e.by}` : ""}</span>{!e.by && <span>, automatic</span>}{d.rules && <span>, after a change of the rules</span>}</p></div></li>; })}</ul>}</section>;
}

/** Class, score, figures and history of a vendor, inside its own page. */
export function VendorIntel({ id, name }: { id: string; name: string }) {
  const { data: me } = useMe(); const sees = canUse(me, "vendors") && canUse(me, "vendor_performance"); const [grain, setGrain] = useState<Grain>("month"); const { data: v, error, mutate } = useApi<One>(sees ? `/partners/vendors/${id}?grain=${grain}` : null, { keepPreviousData: true }); const { data: ev, mutate: again } = useApi<{ canDecide: boolean; items: Evaluation[] }>(sees ? `/partners/evaluations?status=ALL&vendorId=${id}` : null); const [dlg, setDlg] = useState<"" | "class" | "adjust" | "evaluate">(""); const { act, busy } = useAct(); const close = () => setDlg("");
  if (!sees) return null; if (error && !v) return <Failed e={error} />; if (!v) return <Skeleton className="h-96" />;
  const s = v.scoreDetail!;
  return (
    <div className="space-y-5">
      <Missing list={v.missing} />
      <div className="flex flex-wrap gap-2">{v.rights.evaluate && <Button variant="soft" icon={<Star className="size-4" />} onClick={() => setDlg("evaluate")}>Evaluate the work</Button>}{v.rights.verify && <Button variant="outline" loading={busy === "ok"} icon={<BadgeCheck className="size-4" />} onClick={() => act("ok", async () => { await put(`/partners/vendors/${id}/verify`, { verified: !v.verifiedAt }); await mutate(); await refreshPartners(); }, v.verifiedAt ? "Approval removed" : "Vendor approved")}>{v.verifiedAt ? "Remove the approval" : "Details checked, approve"}</Button>}<Link href={`${APP}/vendors/intelligence?view=compare&compare=${id}`}><Button tabIndex={-1} variant="outline" icon={<GitCompareArrows className="size-4" />}>Compare</Button></Link></div>
      <div className="grid grid-cols-1 items-start gap-5 *:min-w-0 lg:grid-cols-2">
        <section className="desk-panel p-5"><div className="mb-4 flex items-center justify-between gap-2"><h2 className="flex items-center gap-2 font-extrabold"><CircleGauge className="size-4 text-(--d1)" />Performance score</h2>{v.rights.adjust && s.base !== null && <Button size="sm" variant="ghost" icon={<SlidersHorizontal className="size-3.5" />} onClick={() => setDlg("adjust")}>Adjust</Button>}</div>
          <div className="flex items-center gap-5"><ScoreRing v={v.score} size={96} /><div className="min-w-0 text-sm">{v.score === null ? <><b className="text-base">Insufficient data</b><p className="mt-1 muted">{s.missing === "records" ? <><span>A score needs at least this many requests and orders:</span> <b>{s.minRecords}</b></> : <><span>Too few parts of the score have recorded data. Needed share of the weights:</span> <b>{s.minCoverage}%</b></>}</p></> : <><b className="text-base">{v.score >= 75 ? "Performs very well" : v.score >= 50 ? "Performs acceptably" : "Performs below what you need"}</b><p className="mt-1 muted"><span>Share of the weights with recorded data:</span> <b className="text-(--text)">{s.coverage}%</b></p></>}{s.adjust !== 0 && <p className="mt-2 rounded-lg bg-(--surface-2) px-2.5 py-1.5 text-xs"><b>{s.adjust > 0 ? "+" : ""}{s.adjust}</b> <span>points by a person</span><span className="block break-words muted" data-no-translate>{[s.adjustBy, s.adjustAt && fmtDate(s.adjustAt)].filter(Boolean).join(", ")}{s.adjustReason ? `: ${s.adjustReason}` : ""}</span></p>}</div></div>
          <ul className="mt-5 space-y-3">{s.parts.map((p, i) => <li key={p.key}><div className="flex items-baseline justify-between gap-2 text-sm"><span><b className="font-semibold">{SCORE_PARTS[p.key]}</b> <span className="text-xs tabular-nums muted">{p.weight}%</span></span>{p.value === null ? <span className="text-xs muted">Insufficient data</span> : <b className="tabular-nums">{Math.round(p.value)}</b>}</div><div className={cx("mt-1 h-2 overflow-hidden rounded-full", p.value === null ? "border border-dashed" : "bg-(--surface-2)")}>{p.value !== null && <motion.div className="h-full rounded-full" style={{ background: p.value >= 75 ? "var(--tat-ok)" : p.value >= 50 ? "var(--tat-warn)" : "var(--tat-bad)" }} initial={{ width: 0 }} animate={{ width: `${p.value}%` }} transition={{ duration: 0.7, delay: i * 0.05 }} />}</div></li>)}</ul></section>
        <ClassCard side="vendors" v={v} onChange={v.rights.class ? () => setDlg("class") : undefined} />
      </div>
      <FigureStrip side="vendors" v={v} groups={[["Requests and answers", ["requests", "quotes", "responseRate", "responseHours", "revisions", "selected"]], ["Projects", ["orders", "completed", "cancelled", "delivery", "completion", "recentOrders"]], ["Quality and business", ["quality", "communication", "compliance", "feedback", "businessValue", "contribution"]]]} />
      <div className="grid grid-cols-1 items-start gap-5 *:min-w-0 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"><Trends side="vendors" v={v} grain={grain} onGrain={setGrain} /><div className="space-y-5"><section className="desk-panel p-5"><h2 className="mb-4 flex items-center gap-2 font-extrabold"><Star className="size-4 text-(--d2)" />Evaluations</h2>{!ev ? <Skeleton className="h-24" /> : !ev.items.length ? <p className="text-sm muted">Nobody has evaluated this vendor yet. Quality stays empty until somebody does.</p> : <EvaluationList plain items={ev.items.slice(0, 8)} canDecide={ev.canDecide} onDone={async () => { await again(); await mutate(); }} />}</section><Changes side="vendors" list={v.history} /></div></div>
      {dlg === "class" && <ClassDialog side="vendors" id={id} name={name} now={v.classKey} auto={v.autoKey} byHand={v.byHand} onClose={close} onDone={() => mutate()} />}{dlg === "adjust" && s.base !== null && <AdjustDialog id={id} name={name} base={s.base} now={s.adjust} onClose={close} onDone={() => mutate()} />}{dlg === "evaluate" && <EvaluateDialog id={id} name={name} onClose={close} onDone={async () => { await again(); await mutate(); }} />}
    </div>
  );
}
