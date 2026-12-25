"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { motion } from "motion/react";
import { AlertTriangle, ArrowLeft, BellRing, CheckCircle2, ChevronDown, FileStack, Lock, Mail, MessagesSquare, Plus, Search, Send, Trash2, UserCheck, Users } from "lucide-react";
import { useOpenContextChat } from "@/components/features/Chat";
import { AnimatedNumber, Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Skeleton, StatusBadge, Tabs, Textarea, errorText, useToast } from "@/components/ui";
import { SampConnectButton } from "@/components/features/SampConnect";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { post, put } from "@/lib/api";
import { cx, fmtDate, fmtDateTime, fmtMoney, timeAgo } from "@/lib/format";
import { BID_STATUSES, BID_STATUS_LABELS, BID_CATEGORIES, canTransition, countryByCode, formatLineLabel, formatOf, formatPeople, formatQuantity, isPassed, priceKey, specParts, type BidStatus, type QuoteResult } from "@sampbidx/core";
import { FeasibilityBadge, QuoteTotals, type Totals } from "./bids/totals";
import { FeasibilityPanel } from "./Feasibility";
import { useMaster } from "./MasterPick";
import { TargetGroups, useGroups } from "./bids/TargetGroups";
import { useCardPrices, type OwnPrices, type Spec } from "./bids/SpecTable";
import { AssignDialog, Discussion, RequestDetails, RequestReview, Reviews, Team, Trail, type RequestRow, type RequestSpace } from "./ops/RfqDetail";
import { BidPortalPanel, ChangeOrdersPanel } from "./Portal";
import { ClientNegotiation, NewRequestModal } from "./Procurement";
import { RateSuggestModal } from "./RateCards";
import { DocumentsPanel, SmartMailer } from "./Mailer";
import { BidRemarks } from "./FollowUps";
import { InsightsPanel, OutcomeCard, OutcomeModal } from "./Outcome";
import type { AwardLine } from "@sampbidx/core";
import { Countdown, LockBanner, One, PriorityBadge, ReasonModal, useAct, useLock, usePopover, useQuery } from "./ops/bits";
import { CostingPanel, QuoteDetailsPanel, SubmissionPanel, VendorPanel } from "./ops/Commercial";
import { FollowUpTasks } from "./ops/Work";

type BidRow = { id: string; ref: string; title: string; status: string; category: string; currency: string; client: { id: string; name: string }; countryCount: number; quotedValue: string | null; dueAt: string | null; validUntil: string | null; updatedAt: string; owner: string | null; revision: number };
type Country = { id: string; country: string; values: Record<string, unknown>; overridden: string[]; locked: boolean };
type Line = { id?: string; label: string; component?: string; country?: string; group?: string; quantity: string; unitCost?: string | null; method: string; value: string; estimated?: boolean; rateSource?: string; fromCard?: boolean; costFromCard?: boolean; ownPrice?: string; cardFeasibility?: string };
type PricingInput = { lines: Line[]; discounts: { label: string; type: string; value: string }[]; minimumCharge?: string | null; minimumPer?: "project" | "country"; countryMinimums?: Record<string, string>; advance?: { type: string; value: string } | null; charges: { label: string; amount: string; taxable?: boolean }[]; taxes: { label: string; rate: string }[] };
type Result = QuoteResult & { hidden?: boolean; message?: string };
type ChargeDefaults = { country: string | null; countryName: string | null; taxes: { label: string; rate: string }[]; pmf: { amount: string; per: "project" | "country" } | null; setupFee: { label: string; amount: string; taxable?: boolean } | null; advance: { type: string; value: string } | null; missingRates: string[] };
type Bid = BidRow & {
  industry: string | null; masterSpec: Record<string, unknown>; countries: Country[]; approvedSnapshot: { hash: string } | null; rfqId: string | null; owner: string; canChange: boolean; pricingInput: PricingInput | null; pricingResult: Result | null; pricingLocked: boolean; categoryLabel: string; awardedValue: string | null; outcomeReason: string | null; outcome: { primary: string | null; secondary: string[]; custom: string | null; notDisclosed: boolean; clientCommunication: string | null; internalAnalysis: string | null; competitor: string | null } | null; awardLines: AwardLine[] | null;
  history: { id: string; from: string | null; to: string; by: string; note: string | null; at: string }[];
  approvals: { id: string; status: string; level: string; reason: string | null; requestedBy: string; decidedBy: string | null; comment: string | null; createdAt: string; decidedAt: string | null }[];
};

const OPEN = ["draft", "under_analysis", "procurement_pending", "quotation_prepared", "approval_pending", "approved", "scheduled", "revised"];

export function BidList({ base, title = "Bids and quotations", mine }: { base: string; title?: string; mine?: boolean }) {
  const { data: me } = useMe();
  const [view, setView] = useState<"open" | "sent" | "closed" | "all">("open");
  const [q, setQ] = useState("");
  const status = view === "open" ? OPEN.join(",") : view === "sent" ? "quotation_sent,awaiting_response,negotiation" : view === "closed" ? "won,partially_won,lost,cancelled,no_bid,expired,converted_to_project,on_hold" : "";
  const { data, isLoading } = useApi<BidRow[]>(`/bids?${new URLSearchParams({ ...(status ? { status } : {}), ...(q ? { q } : {}), ...(mine ? { mine: "true" } : {}) })}`);
  return (
    <div>
      <PageHeader title={title} subtitle="Every bid in your scope with its stage, value and deadline." actions={canUse(me, "bids", "edit") && <Link href={`${base}/bids/new`}><Button icon={<Plus className="size-4" />}>New bid</Button></Link>} />
      <div className="mb-4 flex flex-wrap items-center gap-3"><Tabs value={view} onChange={setView} tabs={[{ key: "open", label: "In progress" }, { key: "sent", label: "With client" }, { key: "closed", label: "Closed" }, { key: "all", label: "All" }]} />
        <div className="card ml-auto flex min-w-60 items-center gap-2 px-3 py-1.5"><Search className="size-4 muted" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search bids" className="flex-1 bg-transparent text-sm outline-none" aria-label="Search bids" /></div></div>
      {isLoading && !data ? <Skeleton className="h-72" /> : !data?.length ? <div className="card"><Empty icon={<FileStack className="size-7" />} title="No bids here" text="Start a new bid, or paste a client's e-mail to fill it in." action={canUse(me, "bids", "edit") && <Link href={`${base}/bids/new`}><Button>New bid</Button></Link>} /></div> : (
        <div className="card overflow-x-auto">
          <table className="tbl text-sm"><thead><tr><th>Bid</th><th>Client</th><th>Category</th><th>Countries</th><th>Value</th><th>Owner</th><th>Stage</th></tr></thead>
            <tbody>{data.map((b) => (
              <tr key={b.id} className="cursor-pointer" onClick={() => (window.location.href = `${base}/bids/${b.id}`)}>
                <td><Link href={`${base}/bids/${b.id}`} className="font-semibold hover:text-(--accent)">{b.title}</Link><div className="text-xs muted"><span className="font-mono">{b.ref}</span>{b.revision > 0 ? ` · rev ${b.revision}` : ""} · updated {timeAgo(b.updatedAt)}</div></td>
                <td>{b.client.name}</td><td className="text-xs">{BID_CATEGORIES[b.category as keyof typeof BID_CATEGORIES]?.split(" ")[0]}</td><td>{b.countryCount}</td>
                <td className="font-semibold tabular-nums">{b.quotedValue ? fmtMoney(b.quotedValue, b.currency) : <span className="muted">—</span>}</td><td className="text-xs">{b.owner}</td><td><StatusBadge status={b.status} label={BID_STATUS_LABELS[b.status as BidStatus]} /></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

type BidTab = "details" | "review" | "discussion" | "reviews" | "team" | "countries" | "feasibility" | "pricing" | "quotation" | "costing" | "submission" | "followups" | "portal" | "changes" | "vendors" | "negotiation" | "remarks" | "history" | "insights";
export function BidView({ base, id }: { base: string; id: string }) {
  const { data: me } = useMe();
  const { data: bid, mutate } = useApi<Bid>(`/bids/${id}`);
  const { q, set } = useQuery();
  // The client's request is part of the bid: same number, same page.
  const rfq = bid?.rfqId && canUse(me, "rfqs") ? bid.rfqId : null;
  const { data: r, mutate: againR } = useApi<RequestRow>(rfq ? `/rfqs/${rfq}` : null, { refreshInterval: 60_000 });
  const { data: w, mutate: againW } = useApi<RequestSpace>(rfq ? `/ops/rfqs/${rfq}/workspace` : null, { refreshInterval: 60_000 });
  const { act, busy } = useAct(); const [assign, setAssign] = useState(false);
  const tab = (q.tab === "overview" ? "details" : q.tab ?? (bid && !rfq ? "countries" : "details")) as BidTab;
  const setTab = (t: BidTab) => set({ tab: t }, true);
  const [escalate, setEscalate] = useState(false);
  const own = !!bid?.canChange && canUse(me, "bids", "edit");
  const lock = useLock("bids", id, own);
  const [statusTo, setStatusTo] = useState<BidStatus | null>(null);
  const [approve, setApprove] = useState(false);
  const [emailing, setEmailing] = useState(false);
  const toast = useToast();
  const openChat = useOpenContextChat(base);
  if (!bid) return <div className="space-y-4"><Skeleton className="h-16" /><Skeleton className="h-96" /></div>;
  const blocked = lock.other;
  const canEdit = own && !blocked;
  const pending = bid.approvals.find((a) => a.status === "PENDING");
  const decides = pending && (pending.level !== "SUPER" || me?.level === "super");
  const next = BID_STATUSES.filter((s) => canTransition(bid.status as BidStatus, s) && !["approved", "approval_pending"].includes(s));
  const seeSelling = canUse(me, "view_selling");
  const reload = async () => { await Promise.all([mutate(), againR(), againW()]); };
  const running = !["won", "partially_won", "converted_to_project", "lost", "cancelled", "no_bid"].includes(bid.status);
  const questions = w?.notes.filter((n) => n.kind === "CLARIFICATION" && !n.resolvedAt).length ?? 0;
  const main: { key: BidTab; label: React.ReactNode }[] = [...(rfq ? [{ key: "details" as const, label: "Details" }] : []), { key: "countries", label: "Countries and sample" }, ...(seeSelling ? [{ key: "pricing" as const, label: "Pricing" }, { key: "quotation" as const, label: "Quotation" }] : []), ...(seeSelling && canUse(me, "submissions") ? [{ key: "submission" as const, label: "Submission" }] : []), ...(rfq ? [{ key: "discussion" as const, label: <>Discussion{questions > 0 && <Badge tone="warn" className="ms-1.5">{questions}</Badge>}</> }] : [])];
  const more: { key: BidTab; label: string }[] = [
    ...(rfq ? [{ key: "review" as const, label: "Requirement review" }] : []), ...(canUse(me, "feasibility") ? [{ key: "feasibility" as const, label: "Feasibility" }] : []), ...(canUse(me, "costing") ? [{ key: "costing" as const, label: "Costing" }] : []),
    ...(w?.rights.vendors || canUse(me, "procurement") ? [{ key: "vendors" as const, label: "Vendors" }] : []), ...(canUse(me, "follow_up_tasks") ? [{ key: "followups" as const, label: "Follow-ups" }] : []), ...(rfq ? [{ key: "reviews" as const, label: "Internal reviews" }, { key: "team" as const, label: "Team" }] : []),
    ...(seeSelling ? [{ key: "negotiation" as const, label: "Client negotiation" }] : []), ...(seeSelling && canUse(me, "client_portal") ? [{ key: "portal" as const, label: "Client portal" }] : []), ...(seeSelling && canUse(me, "change_orders") && ["won", "partially_won", "converted_to_project"].includes(bid.status) ? [{ key: "changes" as const, label: "Change orders" }] : []),
    { key: "remarks", label: "Remarks and e-mail follow-ups" }, { key: "insights", label: "Estimates" }, { key: "history", label: "History and approvals" },
  ];
  const industry = (bid.masterSpec as { industryConfig?: { values?: Record<string, unknown> } }).industryConfig?.values;
  return (
    <div onInputCapture={lock.onInputCapture}>
      <Link href={`${base}/bids`} className="mb-4 inline-flex items-center gap-1.5 text-sm muted hover:text-(--text)"><ArrowLeft className="size-4" />Bids</Link>
      <PageHeader title={<span className="flex flex-wrap items-center gap-2"><span data-no-translate>{bid.title}</span><StatusBadge status={bid.status} label={BID_STATUS_LABELS[bid.status as BidStatus]} />{r && r.priority !== "NORMAL" && <PriorityBadge p={r.priority} />}</span>}
        subtitle={<><span className="font-mono">{bid.ref}</span>{bid.revision > 0 ? ` rev ${bid.revision}` : ""} · {bid.client.name} · {bid.categoryLabel} · owner {bid.owner} · valid until {fmtDate(bid.validUntil)}</>}
        actions={<>
          {canUse(me, "workspace_chat", "edit") && <Button variant="ghost" icon={<MessagesSquare className="size-4" />} onClick={() => openChat("BID", id)}>Discuss</Button>}
          <SampConnectButton type="bid" id={id} />
          {w?.rights.claim && running && <Button icon={<UserCheck className="size-4" />} loading={busy === "claim"} onClick={() => act("claim", async () => { await post(`/ops/rfqs/${rfq}/claim`); await reload(); }, "This bid is yours now")}>Take this bid</Button>}
          {w?.rights.assign && running && r?.assigneeId && r.assigneeId !== me?.id && <Button variant="ghost" icon={<BellRing className="size-4" />} loading={busy === "remind"} onClick={() => act("remind", () => post(`/ops/remind/${rfq}`), "Reminder sent")}>Remind</Button>}
          {w?.rights.assign && running && r && <Button variant="outline" icon={<Users className="size-4" />} onClick={() => setAssign(true)}>{r.assigneeId ? "Reassign" : "Assign"}</Button>}
          {canUse(me, "mailer", "edit") && seeSelling && ["approved", "scheduled", "quotation_sent", "awaiting_response", "negotiation"].includes(bid.status) && <Button variant="ghost" icon={<Mail className="size-4" />} onClick={() => setEmailing(true)}>Email quotation</Button>}
          {canEdit && bid.status === "quotation_prepared" && <Button icon={<Send className="size-4" />} onClick={async () => { try { await post(`/bids/${id}/submit`, {}); mutate(); toast({ tone: "ok", text: "Sent for approval" }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } }}>Submit for approval</Button>}
          {bid.status === "approval_pending" && decides && canUse(me, "approvals", "edit") && <Button icon={<CheckCircle2 className="size-4" />} onClick={() => setApprove(true)}>Review approval</Button>}
          {pending && pending.level !== "SUPER" && me?.level === "admin" && canUse(me, "approvals", "edit") && <Button variant="ghost" onClick={() => setEscalate(true)}>Escalate</Button>}
          {canEdit && next.length > 0 && <Select aria-label="Move to stage" className="h-10! w-48" value="" onChange={(e) => setStatusTo(e.target.value as BidStatus)}><option value="">Move to stage…</option>{next.map((s) => <option key={s} value={s}>{BID_STATUS_LABELS[s]}</option>)}</Select>}
        </>} />
      <EmailQuoteModal open={emailing} onClose={() => setEmailing(false)} bid={bid} onSent={mutate} />
      {!["won", "partially_won", "converted_to_project", "lost", "cancelled", "no_bid"].includes(bid.status) && <LockBanner lock={lock} canEdit={own} canOverride={canUse(me, "rfq_override", "full")} />}
      {!bid.canChange && canUse(me, "bids", "edit") && <div className="mb-4 rounded-xl border bg-(--surface-2) px-4 py-2.5 text-sm">You can read this bid. Only its owner, people added to it and Admins can change it.</div>}
      {pending?.level === "SUPER" && me?.level !== "super" && <div className="mb-4 rounded-xl border bg-(--surface-2) px-4 py-2.5 text-sm">This quotation waits for a Super Admin. {pending.reason}</div>}
      {w?.duplicateOf && <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-(--warn) px-4 py-2.5 text-sm"><AlertTriangle className="size-4 text-(--warn)" /><span>This may be a duplicate of</span> <Link href={`${base}/rfqs/${w.duplicateOf.id}`} className="font-semibold text-(--accent)">{w.duplicateOf.ref} <span data-no-translate>{w.duplicateOf.title}</span></Link></div>}
      {r?.instructions && <div className="mb-4 rounded-xl border-s-4 border-(--accent) bg-(--surface-2) px-4 py-3 text-sm"><b>Instructions from the Admin</b><p className="mt-1 whitespace-pre-wrap" data-no-translate>{r.instructions}</p></div>}
      {bid.pricingLocked && <div className="mb-4 flex items-center gap-2 rounded-xl border bg-(--surface-2) px-4 py-2.5 text-sm"><Lock className="size-4 text-(--accent)" />This quotation is approved or with the client, so its pricing is locked. Move it to “Revised” to change it.</div>}
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className="card p-4"><div className="text-xs muted">Submission deadline</div><div className="mt-1.5"><Countdown at={bid.dueAt} done={!running || ["quotation_sent", "awaiting_response", "negotiation"].includes(bid.status)} /></div></div>
        <div className="card p-4"><div className="text-xs muted">Countries</div><div className="text-2xl font-extrabold"><AnimatedNumber value={bid.countries.length} /></div></div>
        <div className="card p-4"><div className="text-xs muted">Total sample</div><div className="text-2xl font-extrabold"><AnimatedNumber value={bid.countries.flatMap((c) => specParts(c.country, c.values, bid.category)).reduce((a, p) => a + (isPassed(p.values.feasibility) ? 0 : formatPeople(p.values, p.part) ?? 0), 0)} /></div></div>
        <div className="card p-4"><div className="text-xs muted">Quotation total</div><div className="text-2xl font-extrabold">{seeSelling ? (bid.pricingResult && !bid.pricingResult.hidden ? fmtMoney(bid.pricingResult.grandTotal, bid.currency) : "Not priced") : "Hidden"}</div></div>
        <div className="card p-4"><div className="text-xs muted">Margin</div><div className="text-2xl font-extrabold">{bid.pricingResult?.internal?.grossMarginPercent ? `${Number(bid.pricingResult.internal.grossMarginPercent).toFixed(1)}%` : canUse(me, "view_margins") ? "—" : "Hidden"}</div></div>
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-2"><Tabs value={tab} onChange={setTab} tabs={main} /><MoreTabs items={more} value={tab} onChange={setTab} /></div>
      <OutcomeCard status={bid.status} currency={bid.currency} outcome={bid.outcome} reason={bid.outcomeReason} lines={bid.awardLines} />
      {tab === "insights" && <InsightsPanel bidId={id} currency={bid.currency} />}
      {tab === "countries" && <CountriesPanel bid={bid} editable={canEdit && !bid.pricingLocked} onChange={mutate} />}
      {tab === "details" && (r && w ? <><RequestDetails r={r} w={w} base={base} bidId={id} edit={w.rights.edit && !blocked && running} reload={reload} />
        {industry && Object.keys(industry).length > 0 && <div className="card mt-5 p-5"><h3 className="mb-2 font-bold">Industry fields</h3><p className="mb-3 text-xs muted">Saved earlier on this bid. They stay readable here.</p><dl className="grid gap-2 text-sm sm:grid-cols-3">{Object.entries(industry).map(([k, v]) => <div key={k}><dt className="text-xs muted" data-no-translate>{k.replace(/_/g, " ")}</dt><dd className="font-semibold" data-no-translate>{String(v)}</dd></div>)}</dl></div>}</> : <Skeleton className="h-96" />)}
      {tab === "review" && r && w && <RequestReview r={r} edit={w.rights.edit && !blocked && running} reload={reload} />}
      {tab === "discussion" && r && w && <Discussion id={r.id} w={w} reload={reload} assigneeId={r.assigneeId} />}
      {tab === "reviews" && r && w && <Reviews id={r.id} w={w} canAsk={w.rights.edit && running} reload={reload} base={base} decide={canUse(me, "approvals", "edit")} />}
      {tab === "team" && r && w && <Team id={r.id} w={w} reload={reload} open={running} />}
      {tab === "feasibility" && <FeasibilityPanel bidId={id} />}
      {tab === "portal" && <BidPortalPanel bidId={id} canEdit={canUse(me, "client_portal", "edit")} />}
      {tab === "changes" && <ChangeOrdersPanel bidId={id} bidStatus={bid.status} currency={bid.currency} />}
      {tab === "pricing" && <PricingPanel bid={bid} editable={canEdit && !bid.pricingLocked} onSaved={mutate} />}
      {tab === "costing" && <CostingPanel bidId={id} currency={bid.currency} blocked={blocked} onSaved={() => void mutate()} />}
      {tab === "submission" && <SubmissionPanel bidId={id} blocked={blocked} onSaved={() => void mutate()} />}
      {tab === "followups" && <FollowUpTasks base={base} bidId={id} rfqId={bid.rfqId ?? undefined} embedded />}
      {tab === "quotation" && <><QuotationPanel id={id} /><div className="mt-5"><QuoteDetailsPanel bidId={id} blocked={blocked} onSaved={() => void mutate()} /></div>{canUse(me, "pdf_documents") && <DocumentsPanel bidId={id} client={bid.client} approved={!!bid.approvedSnapshot} canEdit={canUse(me, "pdf_documents", "edit")} />}</>}
      {tab === "vendors" && w?.rights.vendors && rfq && <div className="mb-5"><VendorPanel rfqId={rfq} canEdit={w.rights.editVendors && !blocked} onChange={() => void reload()} /></div>}
      {tab === "vendors" && canUse(me, "procurement") && <BidVendorRequests base={base} bidId={id} canCreate={canUse(me, "procurement", "edit")} />}
      {tab === "negotiation" && <ClientNegotiation bidId={id} editable={canEdit} />}
      {tab === "remarks" && <BidRemarks bidId={id} bidStatus={bid.status} canEdit={canEdit} base={base} />}
      {tab === "history" && (
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="card p-5"><div className="mb-3 font-bold">Stage history</div><ol className="space-y-3 border-l-2 border-(--border) pl-4">{bid.history.map((h) => <li key={h.id} className="relative text-sm"><span className="absolute -left-[22px] top-1 size-3 rounded-full border-2 border-(--surface-solid) bg-(--accent)" /><div className="font-semibold">{BID_STATUS_LABELS[h.to as BidStatus] ?? h.to}</div><div className="text-xs muted">{h.by} · {fmtDateTime(h.at)}</div>{h.note && <div className="mt-0.5 text-xs">{h.note}</div>}</li>)}</ol></div>
          <div className="card p-5"><div className="mb-3 font-bold">Approvals</div>{!bid.approvals.length ? <p className="text-sm muted">Not submitted for approval yet.</p> : bid.approvals.map((a) => <div key={a.id} className="mb-2 rounded-xl border p-3 text-sm"><div className="flex items-center justify-between"><StatusBadge status={a.status === "APPROVED" ? "approved" : a.status === "PENDING" ? "approval_pending" : a.status === "INVALIDATED" ? "expired" : "lost"} label={a.status.toLowerCase()} /><span className="text-xs muted">{fmtDateTime(a.createdAt)}</span></div><div className="mt-1 text-xs muted">Requested by {a.requestedBy}{a.decidedBy ? ` · decided by ${a.decidedBy}` : ""}</div>{a.comment && <div className="mt-1">{a.comment}</div>}</div>)}</div>
        </div>
      )}
      {tab === "history" && r && w && <div className="mt-5"><Trail id={r.id} w={w} /></div>}
      {assign && r && <AssignDialog rfq={{ id: r.id, title: r.title, priority: r.priority, assigneeId: r.assigneeId, internalDeadline: r.internalDeadline, instructions: r.instructions }} onClose={() => setAssign(false)} onDone={async () => { setAssign(false); await reload(); }} />}
      {statusTo && ["won", "partially_won", "lost"].includes(statusTo) && <OutcomeModal bid={bid} to={statusTo} onClose={() => setStatusTo(null)} onDone={() => { setStatusTo(null); mutate(); }} />}
      {statusTo && !["won", "partially_won", "lost"].includes(statusTo) && <StatusModal bid={bid} to={statusTo} onClose={() => setStatusTo(null)} onDone={() => { setStatusTo(null); mutate(); }} />}
      {escalate && <ReasonModal title={`Escalate ${bid.ref} to a Super Admin`} confirm="Escalate" onClose={() => setEscalate(false)} onSave={async (comment) => { await post(`/ops/bids/${id}/escalate`, { comment }); setEscalate(false); await mutate(); }} />}
      {approve && <ApproveModal bid={bid} canApprove={canUse(me, "approvals", "full")} onClose={() => setApprove(false)} onDone={() => { setApprove(false); mutate(); }} />}
    </div>
  );
}

/** The tabs people need now and then, so that the daily steps stay in one short row. */
function MoreTabs({ items, value, onChange }: { items: { key: BidTab; label: string }[]; value: BidTab; onChange: (k: BidTab) => void }) {
  const [open, setOpen] = useState(false); const { anchor, show } = usePopover(open, () => setOpen(false), 260); const on = items.find((i) => i.key === value);
  return (
    <div ref={anchor}><Button variant={on ? "soft" : "outline"} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>{on?.label ?? "More"}<ChevronDown className="size-4" /></Button>
      {show(<div role="menu" className="scroll-thin max-h-80 overflow-y-auto p-1">{items.map((i) => <button key={i.key} role="menuitem" className={cx("block w-full rounded-lg px-3 py-2 text-start text-sm hover:bg-(--surface-2)", i.key === value && "font-semibold text-(--accent)")} onClick={() => { onChange(i.key); setOpen(false); }}>{i.label}</button>)}</div>)}</div>
  );
}

function StatusModal({ bid, to, onClose, onDone }: { bid: Bid; to: BidStatus; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState(""); const [reason, setReason] = useState(""); const [awarded, setAwarded] = useState(""); const [busy, setBusy] = useState(false);
  const toast = useToast();
  const needReason = ["lost", "no_bid", "cancelled"].includes(to); const needAward = ["won", "partially_won"].includes(to);
  return (
    <Modal open onClose={onClose} title={`Move to ${BID_STATUS_LABELS[to]}`} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={async () => { setBusy(true); try { await post(`/bids/${bid.id}/status`, { to, note: note || undefined, reason: reason || undefined, awardedValue: awarded || undefined }); toast({ tone: "ok", text: `Moved to ${BID_STATUS_LABELS[to]}` }); onDone(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false); }}>Confirm</Button></>}>
      <div className="space-y-4">
        {needReason && <Field label="Reason"><Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Price, timeline, feasibility…" /></Field>}
        {needAward && <Field label={`Awarded value (${bid.currency})`}><Input inputMode="decimal" value={awarded} onChange={(e) => setAwarded(e.target.value)} /></Field>}
        <Field label="Note"><Textarea className="min-h-16" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

function ApproveModal({ bid, canApprove, onClose, onDone }: { bid: Bid; canApprove: boolean; onClose: () => void; onDone: () => void }) {
  const [comment, setComment] = useState(""); const [ack, setAck] = useState(false); const [busy, setBusy] = useState<string | null>(null);
  const toast = useToast();
  const warnings = bid.pricingResult?.warnings ?? [];
  const exceptions = warnings.filter((w) => w.requiresApproval);
  const go = async (kind: "approve" | "return" | "reject") => {
    setBusy(kind);
    try { if (kind === "approve") await post(`/bids/${bid.id}/approve`, { comment: comment || undefined, acknowledgeWarnings: ack }); else await post(`/bids/${bid.id}/return`, { comment, reject: kind === "reject" }); toast({ tone: "ok", text: kind === "approve" ? "Approved. The quotation is now locked." : "Sent back to the team" }); onDone(); }
    catch (e) { toast({ tone: "bad", text: errorText(e) }); }
    setBusy(null);
  };
  return (
    <Modal open onClose={onClose} title={`Approve ${bid.ref}?`} footer={<><Button variant="ghost" loading={busy === "return"} disabled={comment.length < 3} onClick={() => go("return")}>Return for changes</Button><Button variant="danger" loading={busy === "reject"} disabled={comment.length < 3} onClick={() => go("reject")}>Reject</Button>{canApprove && <Button loading={busy === "approve"} disabled={exceptions.length > 0 && !ack} onClick={() => go("approve")}>Approve</Button>}</>}>
      <div className="space-y-4 text-sm">
        <div className="flex items-center justify-between rounded-xl border p-3"><span className="muted">Quotation total</span><b className="text-lg">{bid.pricingResult && !bid.pricingResult.hidden ? fmtMoney(bid.pricingResult.grandTotal, bid.currency) : "Hidden"}</b></div>
        {warnings.length > 0 && <div className="space-y-1.5">{warnings.map((w, i) => <div key={i} className={cx("flex items-start gap-2 rounded-lg px-3 py-2", w.requiresApproval ? "bg-[color-mix(in_oklab,var(--bad)_10%,transparent)]" : "bg-(--surface-2)")}><AlertTriangle className={cx("mt-0.5 size-4 shrink-0", w.requiresApproval ? "text-(--bad)" : "text-(--warn)")} />{w.message}</div>)}</div>}
        {exceptions.length > 0 && canApprove && <label className="flex items-center gap-2"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />I have reviewed these exceptions and approve them</label>}
        {!canApprove && <p className="muted">You can return or reject this quotation. Approving needs full approval access.</p>}
        <Field label="Comment" hint="Required to return or reject"><Textarea className="min-h-16" value={comment} onChange={(e) => setComment(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

function CountriesPanel({ bid, editable, onChange }: { bid: Bid; editable: boolean; onChange: () => void }) {
  const saved = useMemo<Spec[]>(() => bid.countries.map(({ country, values, overridden, locked }) => ({ country, values, overridden, locked })), [bid.countries]);
  const [draft, setDraft] = useState<Spec[] | null>(null); const { act, busy } = useAct(); const rows = draft ?? saved;
  const { data: me } = useMe(); const [typed, setTyped] = useState<OwnPrices>({});
  // What each country costs now when it is not the card price: entered here, or changed on the Pricing tab.
  const now = useMemo<OwnPrices>(() => Object.fromEntries((bid.pricingInput?.lines ?? []).filter((l) => l.country && l.component !== "other" && (l.ownPrice || !l.fromCard) && !l.id?.startsWith("pass-")).map((l) => [priceKey(l.country as string, l.group), l.ownPrice ?? bid.pricingResult?.lines?.find((x) => x.id === l.id && Number(x.unitPrice))?.unitPrice ?? null])), [bid.pricingInput, bid.pricingResult]);
  const own = { ...now, ...typed }; const dirty = !!draft || Object.keys(typed).length > 0;
  const setOwn = (v: OwnPrices) => setTyped(Object.fromEntries(Object.entries(v).filter(([c, p]) => (p ?? null) !== (now[c] ?? null))));
  const prices = useCardPrices(rows, { clientId: bid.client.id, currency: bid.currency, category: bid.category });
  const groups = useGroups(rows, setDraft, bid.category); const parts = rows.flatMap((r) => specParts(r.country, r.values, bid.category));
  const defaults = Object.fromEntries(Object.entries(bid.masterSpec).filter(([k]) => ["segment", "loi", "ir", "audience", "methodology", "age", "gender"].includes(k)));
  return (
    <div className="card overflow-hidden">
      <TargetGroups rows={rows} setRows={setDraft} category={bid.category} state={groups} editable={editable} clientId={bid.client.id} currency={bid.currency} prices={prices} own={own} setOwn={canUse(me, "view_selling") ? setOwn : undefined} defaults={defaults} />
      {editable && <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3"><p className="text-xs muted">Saving also updates the price lines of the quotation. A price you enter stays until you choose the card price again.</p><div className="flex gap-2">{dirty && <Button variant="ghost" onClick={() => { setDraft(null); setTyped({}); groups.reset(); }}>Discard changes</Button>}<Button disabled={!dirty} loading={busy === "save"} onClick={() => act("save", async () => { const changed = Object.entries(typed).filter(([c, v]) => v !== "" && parts.some((p) => p.key === c)); await put(`/bids/${bid.id}/countries`, { countries: rows.map((r) => ({ ...r, values: Object.fromEntries(Object.entries(r.values).filter(([, v]) => v !== "" && v !== null)) })), ...(changed.length ? { prices: Object.fromEntries(changed) } : {}) }); setDraft(null); setTyped({}); groups.reset(); onChange(); }, "Countries saved")}>Save changes</Button></div></div>}
    </div>
  );
}

function emptyInput(bid: Bid): PricingInput {
  const parts = bid.countries.flatMap((c) => specParts(c.country, c.values, bid.category));
  return { lines: parts.length ? parts.map((p) => { const x = formatOf(p.values, p.part); const name = countryByCode(p.country)?.name ?? p.country; return { id: `l-${p.key}`, label: x.card && !p.values.groupName ? `${name} completes` : formatLineLabel(name, p.values, p.part), component: p.part === "qualitative" ? "qualitative" : "quantitative", country: p.country, ...(p.group ? { group: p.group } : {}), quantity: String(formatQuantity(p.values, p.part) ?? 0), unitCost: p.values.cpi !== undefined ? String(p.values.cpi) : null, method: "markup", value: "40" }; }) : [{ id: "l-1", label: "Completes", component: "quantitative", quantity: "0", unitCost: null, method: "markup", value: "40" }], discounts: [], charges: [], taxes: [], minimumCharge: null };
}

function PricingPanel({ bid, editable, onSaved }: { bid: Bid; editable: boolean; onSaved: () => void }) {
  const { data: me } = useMe();
  const seeCosts = canUse(me, "view_costs");
  const toast = useToast();
  const master = useMaster();
  const [input, setInput] = useState<PricingInput>(() => {
    const blank = emptyInput(bid); if (!bid.pricingInput) return blank;
    // Until pricing is saved, countries without a card price get an empty line, so that none is forgotten.
    const open = ["draft", "under_analysis", "procurement_pending"].includes(bid.status);
    return open ? { ...bid.pricingInput, lines: [...bid.pricingInput.lines, ...blank.lines.filter((l) => l.country && !bid.pricingInput!.lines.some((x) => x.country === l.country && (x.group ?? "") === (l.group ?? "")))] } : bid.pricingInput;
  });
  const [preview, setPreview] = useState<Result | null>(bid.pricingResult);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [suggest, setSuggest] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const body = useMemo(() => ({ ...input, lines: input.lines.map((l) => ({ ...l, unitCost: !seeCosts ? undefined : l.unitCost === "" ? null : l.unitCost })), minimumCharge: input.minimumCharge || null }), [input, seeCosts]);
  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => { try { setPreview(await post<Result>(`/bids/${bid.id}/pricing/preview`, body)); setErr(null); } catch (e) { setErr(errorText(e)); } }, 350);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [body, bid.id]);
  const setLine = (i: number, patch: Partial<Line>) => setInput({ ...input, lines: input.lines.map((l, j) => (j === i ? { ...l, ...patch, ...("unitCost" in patch ? { costFromCard: false } : l.fromCard && "value" in patch && l.method === "manual" ? { ownPrice: patch.value, estimated: false } : { fromCard: false, ownPrice: undefined }) } : l)) });
  const products = (master.list("products")?.items ?? []).filter((x) => x.active);
  const addLine = (label: string, price?: string) => setInput({ ...input, lines: [...input.lines, { id: `l-${Date.now()}`, label, component: "other", quantity: "1", unitCost: null, method: "manual", value: price || "0" }] });
  const { data: rules } = useApi<ChargeDefaults>(`/bids/${bid.id}/charge-defaults`);
  // Pricing that nobody has saved yet starts with the tax, fees and advance payment of the bidding rules.
  const [fresh, setFresh] = useState(!bid.pricingInput);
  if (fresh && rules) { setFresh(false); setInput((x) => ({ ...x, taxes: x.taxes.length ? x.taxes : rules.taxes, charges: x.charges.length || !rules.setupFee ? x.charges : [rules.setupFee], minimumCharge: x.minimumCharge || (rules.pmf?.amount ?? null), minimumPer: x.minimumCharge ? x.minimumPer : rules.pmf?.per, advance: x.advance ?? rules.advance })); }
  const cur = bid.currency;
  const lineRes = (id?: string) => preview?.lines?.find((l) => l.id === id);
  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_360px]">
      <div className="card overflow-hidden">
        <div className="flex items-center justify-between border-b px-4 py-3"><div className="font-bold">Price lines</div><div className="flex gap-2">{editable && canUse(me, "rate_cards") && <Button size="sm" variant="ghost" onClick={() => setSuggest(true)}>Fill from rate cards</Button>}{editable && <One small className="w-48" label="Add a product or service" placeholder="Add a product or service" options={products.map((x) => ({ value: x.id, label: x.value, hint: x.data.price && (x.data.currency ?? cur) === cur ? fmtMoney(x.data.price, cur) : undefined }))} value="" onChange={(v) => { const x = products.find((y) => y.id === v); if (x) addLine(x.value, (x.data.currency ?? cur) === cur ? x.data.price : undefined); }} onAdd={async (t) => { const v = await master.add("products", t); if (v) addLine(v); return null; }} />}{editable && <Button size="sm" variant="soft" icon={<Plus className="size-3.5" />} onClick={() => addLine("New line")}>Add line</Button>}</div></div>
        {suggest && <RateSuggestModal bidId={bid.id} onClose={() => setSuggest(false)} onApply={(rows) => { setInput({ ...input, lines: input.lines.map((l) => { const r = rows.find((x) => x.country === l.country && (x.group ?? "") === (l.group ?? "")); if (!r) return l; return { ...l, ...(r.cost && seeCosts ? { unitCost: r.cost } : {}), ...(r.selling ? { method: "manual", value: r.selling, fromCard: true, ownPrice: undefined } : {}) }; }) }); setSuggest(false); toast({ tone: "info", text: "Rates filled in. Review and save pricing." }); }} />}
        <div className="overflow-x-auto">
          <table className="tbl text-sm"><thead><tr><th>Line</th><th>Qty</th>{seeCosts && <th>Unit cost</th>}<th>Method</th><th>Value</th><th className="text-right">Total</th><th /></tr></thead>
            <tbody>{input.lines.map((l, i) => { const r = lineRes(l.id); return (
              <tr key={l.id ?? i}>
                <td><textarea aria-label="Line label" rows={Math.min(4, Math.max(1, Math.ceil(l.label.length / 15)))} disabled={!editable} className="w-full min-w-36 resize-none rounded-md border bg-transparent px-2 py-1 leading-snug outline-none focus:border-(--accent)" value={l.label} title={l.label} onChange={(e) => setLine(i, { label: e.target.value.replace(/\n/g, " ") })} />{l.fromCard && <div className="mt-1 flex items-center gap-1.5 text-[0.7rem] muted" title={l.rateSource}><Badge tone={l.ownPrice || l.estimated ? "warn" : "ok"}>{l.ownPrice ? "Own price" : l.estimated ? "Rate card, estimated" : "Rate card"}</Badge></div>}{r?.feasibility && <div className="mt-1"><FeasibilityBadge value={r.feasibility} /></div>}</td>
                <td><input aria-label="Quantity" disabled={!editable} className="w-16 rounded-md border bg-transparent px-2 py-1 outline-none focus:border-(--accent)" inputMode="decimal" value={l.quantity} onChange={(e) => setLine(i, { quantity: e.target.value })} /></td>
                {seeCosts && <td><input aria-label="Unit cost" disabled={!editable} className="w-16 rounded-md border bg-transparent px-2 py-1 outline-none focus:border-(--accent)" inputMode="decimal" value={l.unitCost ?? ""} onChange={(e) => setLine(i, { unitCost: e.target.value })} /></td>}
                <td><select aria-label="Pricing method" disabled={!editable} className="rounded-md border bg-transparent px-1.5 py-1" value={l.method} onChange={(e) => setLine(i, { method: e.target.value })}><option value="markup">Markup %</option><option value="margin">Margin %</option><option value="fixed_profit">Profit/unit</option><option value="manual">Manual</option></select></td>
                <td><input aria-label="Method value" disabled={!editable} className="w-16 rounded-md border bg-transparent px-2 py-1 outline-none focus:border-(--accent)" inputMode="decimal" value={l.value} onChange={(e) => setLine(i, { value: e.target.value })} /></td>
                <td className="whitespace-nowrap text-right tabular-nums"><div className="font-semibold">{r ? fmtMoney(r.lineTotal, cur) : "—"}</div>{r && <div className="text-[0.7rem] muted">{fmtMoney(r.unitPrice, cur)} each</div>}</td>
                <td>{editable && input.lines.length > 1 && <button aria-label="Remove line" className="muted hover:text-(--bad)" onClick={() => setInput({ ...input, lines: input.lines.filter((_, j) => j !== i) })}><Trash2 className="size-4" /></button>}</td>
              </tr>
            ); })}</tbody>
          </table>
        </div>
        <div className="grid gap-5 border-t p-4 lg:grid-cols-2">
          <div><div className="mb-2 flex items-center justify-between text-sm font-bold">Discounts{editable && <button className="text-xs text-(--accent)" onClick={() => setInput({ ...input, discounts: [...input.discounts, { label: "Volume discount", type: "percent", value: "5" }] })}>Add</button>}</div>
            {input.discounts.map((d, i) => <div key={i} className="mb-1.5 flex gap-1.5"><input aria-label="Discount label" className="inp h-8! min-w-0 flex-1 text-xs" value={d.label} disabled={!editable} onChange={(e) => setInput({ ...input, discounts: input.discounts.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} /><select aria-label="Discount type" className="inp h-8! w-16 px-1! text-xs" value={d.type} disabled={!editable} onChange={(e) => setInput({ ...input, discounts: input.discounts.map((x, j) => (j === i ? { ...x, type: e.target.value } : x)) })}><option value="percent">%</option><option value="fixed">{cur}</option></select><input aria-label="Discount value" className="inp h-8! w-16 text-xs" value={d.value} disabled={!editable} onChange={(e) => setInput({ ...input, discounts: input.discounts.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)) })} /><button aria-label="Remove discount" disabled={!editable} onClick={() => setInput({ ...input, discounts: input.discounts.filter((_, j) => j !== i) })}><Trash2 className="size-3.5 muted" /></button></div>)}</div>
          <ChargesForm input={input} setInput={setInput} editable={editable} currency={cur} countries={bid.countries} rules={rules} />
        </div>
      </div>
      <motion.div layout className="card sticky top-24 h-fit space-y-3 p-5">
        <div className="font-bold">Live total</div>
        {err && <p className="rounded-lg bg-[color-mix(in_oklab,var(--bad)_10%,transparent)] p-2 text-xs text-(--bad)">{err}</p>}
        {preview && !preview.hidden && <>
          <QuoteTotals q={{ ...preview, currency: cur }} />
          {preview.internal?.grossMarginPercent && <div className="grid grid-cols-2 gap-2 text-xs"><div className="rounded-lg bg-(--surface-2) p-2"><div className="muted">Cost</div><b>{fmtMoney(preview.internal.totalCost, cur)}</b></div><div className="rounded-lg bg-(--surface-2) p-2"><div className="muted">Margin</div><b>{Number(preview.internal.grossMarginPercent).toFixed(1)}%</b></div></div>}
          {preview.warnings?.map((w, i) => <div key={i} className={cx("flex items-start gap-2 rounded-lg px-2.5 py-2 text-xs", w.requiresApproval ? "bg-[color-mix(in_oklab,var(--bad)_10%,transparent)]" : "bg-(--surface-2)")}><AlertTriangle className={cx("mt-0.5 size-3.5 shrink-0", w.requiresApproval ? "text-(--bad)" : "text-(--warn)")} />{w.message}</div>)}
        </>}
        {!seeCosts && <p className="text-xs muted">Purchase costs are hidden for you. Any costs already entered are kept when you save.</p>}
        {editable && <Button className="w-full" loading={busy} onClick={async () => { setBusy(true); try { await put(`/bids/${bid.id}/pricing`, body); toast({ tone: "ok", text: "Pricing saved" }); onSaved(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false); }}>Save pricing</Button>}
      </motion.div>
    </div>
  );
}

/** Project minimum fee, setup fee and other charges, tax and advance payment of one bid. */
function ChargesForm({ input, setInput, editable, currency: cur, countries, rules }: { input: PricingInput; setInput: (v: PricingInput) => void; editable: boolean; currency: string; countries: Country[]; rules?: ChargeDefaults }) {
  const { data: me } = useMe();
  const [own, setOwn] = useState(Object.keys(input.countryMinimums ?? {}).length > 0);
  const head = (title: string, action?: React.ReactNode) => <div className="mb-2 flex items-center justify-between gap-3 text-sm font-bold">{title}{editable && action && <span className="flex gap-3">{action}</span>}</div>;
  const add = (label: string, onClick: () => void) => <button type="button" className="text-xs text-(--accent)" onClick={onClick}>{label}</button>;
  const charge = (i: number, p: Partial<PricingInput["charges"][number]>) => setInput({ ...input, charges: input.charges.map((x, j) => (j === i ? { ...x, ...p } : x)) });
  const tax = (i: number, p: Partial<PricingInput["taxes"][number]>) => setInput({ ...input, taxes: input.taxes.map((x, j) => (j === i ? { ...x, ...p } : x)) });
  const per = input.minimumPer ?? "project";
  const quoted = countries.filter((c) => !isPassed(c.values.feasibility));
  const hasSetup = input.charges.some((c) => c.label === "Project setup fee");
  const sameTax = !!rules && JSON.stringify(rules.taxes.map((t) => [t.label, Number(t.rate)])) === JSON.stringify(input.taxes.map((t) => [t.label, Number(t.rate)]));
  return (
    <>
      <div>{head("Project minimum fee (PMF)")}
        <div className="flex gap-1.5"><input aria-label="Project minimum fee" placeholder="No minimum" inputMode="decimal" className="inp h-8! min-w-0 flex-1 text-xs" value={input.minimumCharge ?? ""} disabled={!editable} onChange={(e) => setInput({ ...input, minimumCharge: e.target.value.replace(/[^\d.]/g, "") })} /><span className="self-center text-xs muted">{cur}</span>
          <select aria-label="Apply the minimum fee to" className="h-8 shrink-0 rounded-md border bg-transparent px-1.5 text-xs" value={per} disabled={!editable} onChange={(e) => { const v = e.target.value as "project" | "country"; setInput({ ...input, minimumPer: v, ...(v === "project" ? { countryMinimums: {} } : {}) }); if (v === "project") setOwn(false); }}><option value="project">Full project</option><option value="country">Per country</option></select></div>
        <p className="mt-1.5 text-xs muted">{per === "project" ? "If the price after discounts is lower, the whole project is raised to this fee." : "Each quoted country whose price after discounts is lower is raised to this fee."}</p>
        {per === "country" && !own && editable && quoted.length > 0 && <button type="button" className="mt-1 text-xs font-semibold text-(--accent)" onClick={() => setOwn(true)}>Set a different fee for some countries</button>}
        {per === "country" && own && <div className="scroll-thin mt-2 max-h-48 space-y-1.5 overflow-y-auto">{quoted.map((c) => { const name = countryByCode(c.country)?.name ?? c.country; return <div key={c.country} className="flex items-center gap-1.5 text-xs"><span className="min-w-0 flex-1 truncate">{name}</span><input aria-label={`Minimum fee for ${name}`} inputMode="decimal" className="inp h-8! w-24! text-xs" placeholder={input.minimumCharge || "—"} value={input.countryMinimums?.[c.country] ?? ""} disabled={!editable} onChange={(e) => { const { [c.country]: _old, ...rest } = input.countryMinimums ?? {}; const v = e.target.value.replace(/[^\d.]/g, ""); setInput({ ...input, countryMinimums: v ? { ...rest, [c.country]: v } : rest }); }} /></div>; })}</div>}
      </div>
      <div>{head("Setup fee and other charges", <>{!hasSetup && add("Project setup fee", () => setInput({ ...input, charges: [...input.charges, rules?.setupFee ?? { label: "Project setup fee", amount: "0", taxable: true }] }))}{add("Other charge", () => setInput({ ...input, charges: [...input.charges, { label: "Extra charge", amount: "0", taxable: true }] }))}</>)}
        {!input.charges.length && <p className="text-xs muted">No charges.</p>}
        {input.charges.map((c, i) => <div key={i} className="mb-1.5 flex items-center gap-1.5"><input aria-label="Charge label" className="inp h-8! min-w-0 flex-1 text-xs" value={c.label} disabled={!editable} onChange={(e) => charge(i, { label: e.target.value })} /><input aria-label="Charge amount" inputMode="decimal" className="inp h-8! w-20 text-xs" value={c.amount} disabled={!editable} onChange={(e) => charge(i, { amount: e.target.value })} /><label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={c.taxable !== false} disabled={!editable} onChange={(e) => charge(i, { taxable: e.target.checked })} />Taxed</label><button aria-label="Remove charge" disabled={!editable} onClick={() => setInput({ ...input, charges: input.charges.filter((_, j) => j !== i) })}><Trash2 className="size-3.5 muted" /></button></div>)}
      </div>
      <div>{head("Taxes", add("Add tax", () => setInput({ ...input, taxes: [...input.taxes, { label: "Tax", rate: "0" }] })))}
        {input.taxes.map((t, i) => <div key={i} className="mb-1.5 flex gap-1.5"><input aria-label="Tax label" className="inp h-8! min-w-0 flex-1 text-xs" value={t.label} disabled={!editable} onChange={(e) => tax(i, { label: e.target.value })} /><input aria-label="Tax rate" inputMode="decimal" className="inp h-8! w-16 text-xs" value={t.rate} disabled={!editable} onChange={(e) => tax(i, { rate: e.target.value })} /><span className="self-center text-xs muted">%</span><button aria-label="Remove tax" disabled={!editable} onClick={() => setInput({ ...input, taxes: input.taxes.filter((_, j) => j !== i) })}><Trash2 className="size-3.5 muted" /></button></div>)}
        {rules && editable && (rules.taxes.length && !sameTax
          ? <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-(--surface-2) p-2 text-xs"><span><span>Tax in the client’s country</span> <b>{rules.countryName}</b>: <b data-no-translate>{rules.taxes.map((t) => `${t.label} ${t.rate}%`).join(" + ")}</b></span><button type="button" className="font-semibold text-(--accent)" onClick={() => setInput({ ...input, taxes: rules.taxes })}>Use this tax</button></div>
          : !rules.taxes.length && <p className="mt-1 text-xs muted">{rules.country ? <><span>No tax rate is saved for</span> <b>{rules.countryName}</b>. {me?.level === "super" && <Link href="/app/settings/bidding" className="font-semibold text-(--accent)">Add it in Bidding rules</Link>}</> : <span>The client has no country yet, so tax cannot be filled in by itself.</span>}</p>)}
      </div>
      <div>{head("Advance payment")}
        <div className="flex gap-1.5"><input aria-label="Advance payment" placeholder="No advance" inputMode="decimal" className="inp h-8! min-w-0 flex-1 text-xs" value={input.advance?.value ?? ""} disabled={!editable} onChange={(e) => { const v = e.target.value.replace(/[^\d.]/g, ""); setInput({ ...input, advance: v ? { type: input.advance?.type ?? "percent", value: v } : null }); }} />
          <select aria-label="Advance payment type" className="h-8 shrink-0 rounded-md border bg-transparent px-1.5 text-xs" value={input.advance?.type ?? "percent"} disabled={!editable || !input.advance} onChange={(e) => setInput({ ...input, advance: { value: input.advance?.value ?? "0", type: e.target.value } })}><option value="percent">% of the grand total</option><option value="fixed">{cur}</option></select></div>
        <p className="mt-1.5 text-xs muted">Paid before the work starts. The balance is shown to the client too.</p>
        {!!rules?.missingRates.length && <p className="mt-1.5 text-xs text-(--warn)"><span>Fees from the bidding rules were left out, because an exchange rate is missing for</span> {rules.missingRates.join(", ")}.</p>}
      </div>
    </>
  );
}

function QuotationPanel({ id }: { id: string }) {
  const { data, error } = useApi<{ ref: string; title: string; client: { name: string }; approved: boolean; approvedAt: string | null; hash: string | null; validUntil: string | null; quote: Totals & { lines: { label: string; quantity: string; unitPrice: string; lineTotal: string; feasibility?: string }[] } }>(`/bids/${id}/quotation`);
  if (error) return <div className="card p-6 text-sm muted">{(error as Error).message}</div>;
  if (!data) return <Skeleton className="h-72" />;
  const q = data.quote;
  return (
    <div className="card mx-auto max-w-3xl p-8">
      <div className="flex items-start justify-between"><div><div className="text-xs uppercase tracking-widest muted">Quotation</div><div className="text-2xl font-extrabold">{data.title}</div><div className="text-sm muted">{data.ref} · for {data.client.name} · valid until {fmtDate(data.validUntil)}</div></div>{data.approved ? <Badge tone="ok">Approved {fmtDate(data.approvedAt)}</Badge> : <Badge tone="warn">Draft, not approved</Badge>}</div>
      <table className="tbl mt-6 text-sm"><thead><tr><th>Item</th><th className="text-right">Qty</th><th className="text-right">Unit price</th><th className="text-right">Amount</th></tr></thead>
        <tbody>{q.lines.map((l, i) => <tr key={i}><td>{l.label} <FeasibilityBadge value={l.feasibility} /></td><td className="text-right tabular-nums">{l.quantity}</td><td className="text-right tabular-nums">{fmtMoney(l.unitPrice, q.currency)}</td><td className="text-right tabular-nums">{fmtMoney(l.lineTotal, q.currency)}</td></tr>)}</tbody></table>
      <QuoteTotals q={q} className="ms-auto mt-4 w-80 max-w-full" />
      <p className="mt-6 text-xs muted">This is exactly what the client sees: no costs or margins. {data.hash ? `Approval fingerprint ${data.hash.slice(0, 12)}.` : ""}</p>
    </div>
  );
}


function EmailQuoteModal({ open, onClose, bid, onSent }: { open: boolean; onClose: () => void; bid: Bid; onSent: () => void }) {
  if (!open) return null;
  return <SmartMailer bid={bid} onClose={onClose} onSent={onSent} />;
}

type VReq = { id: string; ref: string; title: string; status: string; deadline: string; invited: number; quoted: number };
function BidVendorRequests({ base, bidId, canCreate }: { base: string; bidId: string; canCreate: boolean }) {
  const { data } = useApi<VReq[]>(`/procurement/rfqs?bidId=${bidId}`);
  const [creating, setCreating] = useState(false);
  return (
    <div className="space-y-3">
      {canCreate && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>Request vendor quotations</Button>}
      {data?.length === 0 && <Empty title="No vendor requests for this bid" text="Ask vendors for feasibility and costs. The client's identity is removed automatically." />}
      {!!data?.length && <div className="card overflow-x-auto"><table className="tbl text-sm"><thead><tr><th>Reference</th><th>Request</th><th>Deadline</th><th>Quotes</th><th>Status</th></tr></thead><tbody>{data.map((r) => <tr key={r.id}><td className="font-mono"><Link className="text-(--accent)" href={`${base}/procurement/${r.id}`}>{r.ref}</Link></td><td>{r.title}</td><td>{fmtDate(r.deadline)}</td><td>{r.quoted}/{r.invited}</td><td><StatusBadge status={r.status.toLowerCase()} label={r.status.charAt(0) + r.status.slice(1).toLowerCase()} /></td></tr>)}</tbody></table></div>}
      {creating && <NewRequestModal base={base} bidId={bidId} onClose={() => setCreating(false)} />}
    </div>
  );
}
