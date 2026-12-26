"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { motion } from "motion/react";
import { BellRing, Building2, ChevronRight, Gauge, ReceiptText, Search, Settings2, TriangleAlert, Wallet } from "lucide-react";
import { limitDef, usageLevel, type AccountStatus, type Meter, type UsageThresholds } from "@sampbidx/core";
import { Button, Empty, Field, Input, Modal, PageHeader, Skeleton, Textarea } from "@/components/ui";
import { put } from "@/lib/api";
import { cx, fmtDay, fmtMoneyMap } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { useAct } from "@/components/features/ops/bits";
import { Card, Dial, FillBar, LEVEL_TONE, Num, StatusChip, TONE, amountOf } from "@/components/features/company/kit";

interface Row { id: string; name: string; plan: string | null; category: string; status: AccountStatus; endsAt: string | null; setup: number; meters: Meter[]; top: number; due: number; overdue: number }
interface All { companies: Row[]; thresholds: UsageThresholds; seller: { name: string; address: string; taxId: string }; open: Record<string, string> }

/** All companies with what they use of their limits, open invoices and setup progress. */
export default function Companies() {
  const { data: d, mutate } = useApi<All>("/console/companies"); const [q, setQ] = useState(""); const [only, setOnly] = useState<"" | "near" | "due" | "setup">(""); const [rules, setRules] = useState(false);
  const rows = useMemo(() => (d?.companies ?? []).filter((c) => (!q || c.name.toLowerCase().includes(q.trim().toLowerCase())) && (only !== "near" || c.top >= (d?.thresholds.info ?? 70)) && (only !== "due" || c.due > 0) && (only !== "setup" || c.setup < 100)), [d, q, only]);
  if (!d) return <div className="space-y-4"><Skeleton className="h-16" /><Skeleton className="h-40" /><Skeleton className="h-96" /></div>;
  const near = d.companies.filter((c) => c.top >= d.thresholds.info).length, due = d.companies.reduce((n, c) => n + c.due, 0), over = d.companies.reduce((n, c) => n + c.overdue, 0);
  const tiles = [["Companies", d.companies.length, Building2, TONE.royal, ""], ["Close to a limit", near, Gauge, TONE.warn, "near"], ["Open invoices", due, ReceiptText, TONE.electric, "due"], ["Setup not finished", d.companies.filter((c) => c.setup < 100).length, Settings2, TONE.violet, "setup"]] as const;
  return (
    <div className="co">
      <PageHeader title="Company usage and billing" subtitle="What every company uses of its limits, open invoices and setup progress. Only counts, never bids or prices of a company." actions={<Button variant="soft" icon={<Settings2 className="size-4" />} onClick={() => setRules(true)}>Warnings and invoice sender</Button>} />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">{tiles.map(([l, n, Icon, tone, key]) => <button key={l} type="button" aria-pressed={only === key} onClick={() => setOnly(only === key ? "" : key)} className={cx("co-card co-tint flex items-center gap-3 p-4 text-start", only === key && key && "ring-2 ring-(--tone)")} style={{ "--tone": tone } as React.CSSProperties}><span className="co-ic"><Icon className="size-5" /></span><span><span className="block text-2xl font-black"><Num value={n} /></span><span className="block text-xs muted">{l}</span></span></button>)}</div>
      {due > 0 && <div className="co-card co-tint mb-5 flex flex-wrap items-center gap-3 p-4 text-sm" style={{ "--tone": over ? TONE.bad : TONE.electric } as React.CSSProperties}><Wallet className="size-5" /><span>Open amount</span> <b data-no-translate>{fmtMoneyMap(d.open)}</b>{over > 0 && <span className="inline-flex items-center gap-1 font-semibold text-(--bad)"><TriangleAlert className="size-4" /><span data-no-translate>{over}</span> <span>overdue</span></span>}</div>}
      <div className="relative mb-4 max-w-sm"><Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 muted" /><Input aria-label="Search companies" placeholder="Search companies" className="ps-9!" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      {!rows.length ? <Empty icon={<Building2 className="size-7" />} title="No company found" /> : <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">{rows.map((c, i) => { const tight = c.meters.filter((m) => m.limit !== null).sort((a, b) => (b.percent ?? 0) - (a.percent ?? 0)).slice(0, 3); const tone = LEVEL_TONE[usageLevel(c.top, 100, d.thresholds)]; return (
        <motion.div key={c.id} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 9) * 0.04 }}><Link href={`/console/clients/${c.id}?tab=company`} className="co-card co-tint block h-full p-5" style={{ "--tone": tone } as React.CSSProperties}>
          <div className="flex items-start gap-4"><Dial percent={c.top} size={72} width={8} tone={tone}><b className="text-sm" data-no-translate>{Math.round(c.top)}%</b></Dial><div className="min-w-0 flex-1"><div className="font-extrabold break-words" data-no-translate>{c.name}</div><div className="text-xs muted" data-no-translate>{[c.plan, c.endsAt && fmtDay(c.endsAt)].filter(Boolean).join(" · ")}</div><div className="mt-2 flex flex-wrap gap-1.5"><StatusChip status={c.status} />{c.due > 0 && <span className="co-chip" style={{ "--tone": c.overdue ? TONE.bad : TONE.electric } as React.CSSProperties}><ReceiptText className="size-3" /><span data-no-translate>{c.due}</span></span>}</div></div><ChevronRight className="size-4 shrink-0 muted rtl:rotate-180" /></div>
          <div className="mt-4 space-y-2.5">{tight.map((m) => <div key={m.key}><div className="mb-1 flex gap-2 text-xs"><span className="min-w-0 flex-1">{limitDef(m.key)!.label}</span><b data-no-translate data-n>{amountOf(m.key, m.used)} / {amountOf(m.key, m.limit!)}</b></div><FillBar percent={m.percent ?? 0} tone={LEVEL_TONE[m.level]} /></div>)}</div>
          <div className="mt-3 text-xs muted"><span>Company setup</span>: <span data-no-translate>{c.setup}%</span></div></Link></motion.div>); })}</div>}
      {rules && <Rules d={d} onClose={() => setRules(false)} onSaved={async () => { await mutate(); setRules(false); }} />}
    </div>
  );
}
function Rules({ d, onClose, onSaved }: { d: All; onClose: () => void; onSaved: () => Promise<void> }) {
  const [t, setT] = useState(d.thresholds); const [s, setS] = useState(d.seller); const { act, busy } = useAct(); const ok = t.info < t.warning && t.warning < t.critical;
  return <Modal open wide icon={BellRing} title="Warnings and invoice sender" text="For all companies" onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={!ok} loading={!!busy} onClick={() => void act("rules", async () => { await put("/console/companies/rules", { thresholds: t, seller: s }); await onSaved(); }, "Saved")}>Save</Button></>}>
    <div className="space-y-5"><Card title="Warn companies at" icon={Gauge} tone={TONE.warn}><div className="grid gap-4 sm:grid-cols-3">{([["info", "Information"], ["warning", "Warning"], ["critical", "Critical"]] as const).map(([k, l]) => <Field key={k} label={`${l} (%)`} icon={null}><Input type="number" min={1} max={99} value={t[k]} onChange={(e) => setT({ ...t, [k]: Number(e.target.value) })} /></Field>)}</div>{!ok && <p role="alert" className="mt-2 text-xs font-semibold text-(--bad)">Each level must be higher than the one before.</p>}<p className="mt-3 text-xs muted">At 100% a company always gets a notice, and nothing more can be added.</p></Card>
      <Card title="Sender on invoices" icon={ReceiptText} tone={TONE.ok}><div className="grid gap-4 sm:grid-cols-2"><Field label="Company name"><Input maxLength={160} value={s.name} onChange={(e) => setS({ ...s, name: e.target.value })} /></Field><Field label="Tax number"><Input maxLength={60} value={s.taxId} onChange={(e) => setS({ ...s, taxId: e.target.value })} /></Field><Field label="Address" className="sm:col-span-2"><Textarea className="min-h-20!" maxLength={400} value={s.address} onChange={(e) => setS({ ...s, address: e.target.value })} /></Field></div></Card></div></Modal>;
}
