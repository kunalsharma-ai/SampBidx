"use client";
import { GetPricingButton } from "./quotes/GetPricing";
import { ScopeCard } from "./catalogue/ScopeCard";
import { AddNote } from "@/components/features/notes/AddNote";
import { ServiceLines, isServiceBid } from "./catalogue/ServiceLines";
import { useCatalogue } from "./catalogue/look";
import { BidTerms } from "./terms/BidTerms";
import { Communication } from "./mail/Chain";
import { AppMark } from "@/components/brand/AppBrand";
import { Who } from "@/components/ui/Avatar";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useSWRConfig } from "swr";
import Link from "next/link";
import { motion } from "motion/react";
import { AlertTriangle, ArrowLeft, BellRing, CheckCircle2, ChevronDown, FileStack, Lock, Mail, Plus, Search, Send, Trash2, UserCheck, Users } from "lucide-react";
import { openConnect, useConnect } from "@/lib/connect";
import { AnimatedNumber, Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Skeleton, StatusBadge, Tabs, Textarea, errorText, useToast } from "@/components/ui";
import { SampConnectButton } from "@/components/features/SampConnect";
import { canDo, canUse, useApi, useMe } from "@/lib/hooks";
import { post, put } from "@/lib/api";
import { cx, fmtDate, fmtDateTime, fmtMoney, fmtRate, timeAgo } from "@/lib/format";
import { BID_STATUSES, BID_STATUS_LABELS, BID_CATEGORIES, canTransition, countryByCode, formatLineLabel, formatOf, formatPeople, formatQuantity, isPassed, priceKey, specParts, type BidStatus, type QuoteResult, RESEARCH, type BidScope } from "@sampbidx/core";
import { FeasibilityBadge, QuoteTotals, type Totals } from "./bids/totals";
import { FeasibilityPanel } from "./Feasibility";
import { useMaster } from "./MasterPick";
import { BidDrafts, Restored, useKept } from "./bids/Drafts";
import { PriceStep } from "./bids/costing/PriceStep";
import { NextStep, type Bar } from "./bids/Steps";
import { BidRelease } from "./external/BidRelease";
import { Banner, Bid360View, use360, type Can } from "./bids/overview";
import { TargetGroups, useGroups } from "./bids/TargetGroups";
import { useCardPrices, type OwnPrices, type Spec } from "./bids/SpecTable";
import { TatPanel } from "./desk/TatPanel";
import { BidSource } from "./integrations/Requests";
import { AssignDialog, Discussion, RequestDetails, RequestReview, Reviews, Team, Trail, type RequestRow, type RequestSpace } from "./ops/RfqDetail";
import { BidPortalPanel, ChangeOrdersPanel } from "./Portal";
import { ClientNegotiation, NewRequestModal } from "./Procurement";
import { RateSuggestModal } from "./RateCards";
import { DocumentsPanel, SmartMailer } from "./Mailer";
import { BidRemarks } from "./FollowUps";
import { InsightsPanel, OutcomeCard, OutcomeModal } from "./Outcome";
import type { AwardLine } from "@sampbidx/core";
import { Countdown, LockBanner, PriorityBadge, ReasonModal, useAct, useLock, usePopover, useQuery } from "./ops/bits";
import { CostingPanel, QuoteDetailsPanel, SubmissionPanel, VendorPanel } from "./ops/Commercial";
import { FollowUpTasks } from "./ops/Work";
import { ArchivedBanner, RecordActions } from "./records";
import { ClassBadge } from "./partners/look";
import { CompanyMark, CompanyName } from "@/components/features/logos/Mark";

type BidRow = { id: string; ref: string; title: string; status: string; category: string; industryKey?: string; bidIndustry?: string | null; currency: string; client: { id: string; name: string }; countryCount: number; quotedValue: string | null; dueAt: string | null; validUntil: string | null; updatedAt: string; owner: string | null; revision: number };
export type Country = { id: string; country: string; values: Record<string, unknown>; overridden: string[]; locked: boolean };
export type Line = { id?: string; label: string; component?: string; country?: string; group?: string; quantity: string; unitCost?: string | null; method: string; value: string; estimated?: boolean; rateSource?: string; fromCard?: boolean; costFromCard?: boolean; ownPrice?: string; cardFeasibility?: string; /** Comes from the costing of the bid: its price is changed there */ fromCosting?: boolean };
export type PricingInput = { lines: Line[]; discounts: { label: string; type: string; value: string }[]; minimumCharge?: string | null; minimumPer?: "project" | "country"; countryMinimums?: Record<string, string>; advance?: { type: string; value: string } | null; charges: { label: string; amount: string; taxable?: boolean }[]; taxes: { label: string; rate: string }[]; costing?: { number: number; method: "MANUAL" | "VENDOR" } | null };
export type Result = QuoteResult & { hidden?: boolean; message?: string };
export type ChargeDefaults = { country: string | null; countryName: string | null; taxes: { label: string; rate: string }[]; pmf: { amount: string; per: "project" | "country" } | null; setupFee: { label: string; amount: string; taxable?: boolean } | null; advance: { type: string; value: string } | null; missingRates: string[] };
export type Bid = BidRow & { archivedAt: string | null;
  /** This person may confirm their own quotation without a second one. */
  approvesOwn: boolean;
  scope: BidScope | null; industry: string | null; masterSpec: Record<string, unknown>; countries: Country[]; approvedSnapshot: { hash: string } | null; rfqId: string | null; owner: string; ownerId?: string; canChange: boolean; pricingInput: PricingInput | null; pricingResult: Result | null; pricingLocked: boolean; categoryLabel: string; awardedValue: string | null; outcomeReason: string | null; outcome: { primary: string | null; secondary: string[]; custom: string | null; notDisclosed: boolean; clientCommunication: string | null; internalAnalysis: string | null; competitor: string | null } | null; awardLines: AwardLine[] | null;
  history: { id: string; from: string | null; to: string; by: string; note: string | null; at: string }[];
  approvals: { id: string; status: string; level: string; reason: string | null; requestedById: string; requestedBy: string; decidedBy: string | null; comment: string | null; createdAt: string; decidedAt: string | null }[];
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
      <PageHeader title={title} subtitle="Every bid in your scope with its stage, value and deadline." actions={canDo(me, "bids", "create") && <Link href={`${base}/bids/new`}><Button icon={<Plus className="size-4" />}>New bid</Button></Link>} />
      {canDo(me, "bids", "create") && <BidDrafts base={base} />}
      <div className="mb-4 flex flex-wrap items-center gap-3"><Tabs value={view} onChange={setView} tabs={[{ key: "open", label: "In progress" }, { key: "sent", label: "With client" }, { key: "closed", label: "Closed" }, { key: "all", label: "All" }]} />
        <div className="card ml-auto flex min-w-60 items-center gap-2 px-3 py-1.5"><Search className="size-4 muted" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search bids" className="flex-1 bg-transparent text-sm outline-none" aria-label="Search bids" /></div></div>
      {isLoading && !data ? <Skeleton className="h-72" /> : !data?.length ? <div className="card"><Empty icon={<FileStack className="size-7" />} title="No bids here" text="Start a new bid, or paste a client's e-mail to fill it in." action={canDo(me, "bids", "create") && <Link href={`${base}/bids/new`}><Button>New bid</Button></Link>} /></div> : (
        <div className="card overflow-x-auto">
          <table className="tbl text-sm"><thead><tr><th>Bid</th><th>Client</th><th>Category</th><th>Countries</th><th>Value</th><th>Owner</th><th>Stage</th></tr></thead>
            <tbody>{data.map((b) => (
              <tr key={b.id} className="cursor-pointer" onClick={() => (window.location.href = `${base}/bids/${b.id}`)}>
                <td><Link href={`${base}/bids/${b.id}`} className="font-semibold hover:text-(--accent)">{b.title}</Link><div className="text-xs muted"><span className="font-mono">{b.ref}</span>{b.revision > 0 ? ` · rev ${b.revision}` : ""} · updated {timeAgo(b.updatedAt)}</div></td>
                <td className="min-w-44"><CompanyName id={b.client.id} name={b.client.name} /><span className="mt-1 block empty:hidden"><ClassBadge side="clients" id={b.client.id} size="sm" quiet /></span></td><td className="text-xs">{b.industryKey && b.industryKey !== RESEARCH ? b.bidIndustry : BID_CATEGORIES[b.category as keyof typeof BID_CATEGORIES]?.split(" ")[0]}</td><td>{b.countryCount}</td>
                <td className="font-semibold tabular-nums">{b.quotedValue ? fmtMoney(b.quotedValue, b.currency) : <span className="muted">—</span>}</td><td className="text-xs"><Who name={b.owner} size={22} /></td><td><StatusBadge status={b.status} label={BID_STATUS_LABELS[b.status as BidStatus]} /></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

type BidTab = "overview" | "details" | "review" | "discussion" | "reviews" | "team" | "countries" | "feasibility" | "pricing" | "quotation" | "terms" | "costing" | "submission" | "followups" | "emails" | "portal" | "changes" | "vendors" | "negotiation" | "remarks" | "history" | "insights";
export function BidView({ base, id }: { base: string; id: string }) {
  const { data: me } = useMe();
  const { data: bid, mutate: again } = useApi<Bid>(`/bids/${id}`);
  // The dashboard of the bid. Without that right the page starts with the details, as it always did.
  const dash = canUse(me, "bid_360"); const { data: got, error: noAll, mutate: againAll } = use360(id, dash); const all = got?.head.id === id ? got : undefined; const { mutate: cache } = useSWRConfig();
  const mutate = async () => { await Promise.all([again(), ...(dash ? [againAll(), cache((k) => typeof k === "string" && k.startsWith(`/bids/${id}/360/`))] : [])]); };
  const { q, set } = useQuery();
  // The client's request is part of the bid: same number, same page.
  const rfq = bid?.rfqId && canUse(me, "rfqs") ? bid.rfqId : null;
  const { data: r, mutate: againR } = useApi<RequestRow>(rfq ? `/rfqs/${rfq}` : null, { refreshInterval: 60_000 });
  const { data: w, mutate: againW } = useApi<RequestSpace>(rfq ? `/ops/rfqs/${rfq}/workspace` : null, { refreshInterval: 60_000 });
  const router = useRouter(); const { act, busy } = useAct(); const [assign, setAssign] = useState(false);
  const first: BidTab = dash ? "overview" : bid && !rfq ? "countries" : "details"; const tab = (!q.tab || q.tab === "overview" ? first : q.tab) as BidTab; const over = tab === "overview";
  const setTab = (t: BidTab) => set({ tab: t }, true);
  const [escalate, setEscalate] = useState(false);
  const own = !!bid?.canChange && !bid.archivedAt && canDo(me, "bids", "edit");
  const lock = useLock("bids", id, own);
  const [statusTo, setStatusTo] = useState<BidStatus | null>(null);
  const [approve, setApprove] = useState(false);
  const [emailing, setEmailing] = useState(false);
  const toast = useToast();
  const { on: chatOn } = useConnect();
  if (!bid || !me) return <div className="space-y-4"><Skeleton className="h-16" /><Skeleton className="h-96" /></div>;
  const blocked = lock.other;
  const canEdit = own && !blocked;
  const pending = bid.approvals.find((a) => a.status === "PENDING");
  const decides = pending && (pending.level !== "SUPER" || me?.level === "super");
  const next = bid.archivedAt ? [] : BID_STATUSES.filter((s) => canTransition(bid.status as BidStatus, s) && !["approved", "approval_pending"].includes(s));
  const seeSelling = canUse(me, "view_selling");
  const reload = async () => { await Promise.all([mutate(), againR(), againW()]); };
  const running = !bid.archivedAt && !["won", "partially_won", "converted_to_project", "lost", "cancelled", "no_bid"].includes(bid.status);
  const questions = w?.notes.filter((n) => n.kind === "CLARIFICATION" && !n.resolvedAt).length ?? 0;
  const main: { key: BidTab; label: React.ReactNode }[] = [...(dash ? [{ key: "overview" as const, label: "Dashboard" }] : []), ...(rfq ? [{ key: "details" as const, label: "Details" }] : []), { key: "countries", label: isServiceBid(bid) ? "Services and quantities" : "Countries and sample" }, ...(seeSelling ? [{ key: "pricing" as const, label: "Pricing" }, { key: "quotation" as const, label: "Quotation" }] : []), ...(canUse(me, "terms") ? [{ key: "terms" as const, label: "Terms" }] : []), ...(seeSelling && canUse(me, "submissions") ? [{ key: "submission" as const, label: "Submission" }] : []), ...(rfq ? [{ key: "discussion" as const, label: <>Discussion{questions > 0 && <Badge tone="warn" className="ms-1.5">{questions}</Badge>}</> }] : [])];
  const more: { key: BidTab; label: string }[] = [
    ...(rfq ? [{ key: "review" as const, label: "Requirement review" }] : []), ...(canUse(me, "feasibility") ? [{ key: "feasibility" as const, label: "Feasibility" }] : []), ...(canUse(me, "costing") ? [{ key: "costing" as const, label: "Costing" }] : []),
    ...(w?.rights.vendors || canUse(me, "procurement") ? [{ key: "vendors" as const, label: "Vendors" }] : []), ...(canUse(me, "follow_up_tasks") ? [{ key: "followups" as const, label: "Follow-ups" }] : []), ...(rfq ? [{ key: "reviews" as const, label: "Internal reviews" }, { key: "team" as const, label: "Team" }] : []),
    ...(seeSelling ? [{ key: "negotiation" as const, label: "Client negotiation" }] : []), ...(seeSelling && canUse(me, "client_portal") ? [{ key: "portal" as const, label: "Client portal" }] : []), ...(seeSelling && canUse(me, "change_orders") && ["won", "partially_won", "converted_to_project"].includes(bid.status) ? [{ key: "changes" as const, label: "Change orders" }] : []),
    { key: "emails", label: "E-mails" }, { key: "remarks", label: "Remarks and e-mail follow-ups" }, { key: "insights", label: "Estimates" }, { key: "history", label: "History and approvals" },
  ];
  const industry = (bid.masterSpec as { industryConfig?: { values?: Record<string, unknown> } }).industryConfig?.values;
  // The steps of the bid, and what people do beside them. The dashboard shows the steps as quick actions.
  const flow = <>
    {w?.rights.assign && running && r && <Button variant="outline" icon={<Users className="size-4" />} onClick={() => setAssign(true)}>{r.assigneeId ? "Reassign" : "Assign"}</Button>}
    {canUse(me, "mailer", "edit") && seeSelling && ["scheduled", "quotation_sent", "awaiting_response", "negotiation"].includes(bid.status) && <Button variant="ghost" icon={<Mail className="size-4" />} onClick={() => setEmailing(true)}>Email quotation</Button>}
    {bid.status === "approval_pending" && decides && canUse(me, "approvals", "edit") && <Button icon={<CheckCircle2 className="size-4" />} onClick={() => setApprove(true)}>Review approval</Button>}
    {canEdit && next.length > 0 && <Select aria-label="Move to stage" className="h-10! w-48" value="" onChange={(e) => setStatusTo(e.target.value as BidStatus)}><option value="">Move to stage…</option>{next.map((s) => <option key={s} value={s}>{BID_STATUS_LABELS[s]}</option>)}</Select>}
  </>;
  const side = <>
    {running && <GetPricingButton bidId={id} onChanged={() => void reload()} />}
    {chatOn && <Button variant="ghost" icon={<AppMark app="sampconnect" size={20} />} title="Opens SampConnect" onClick={() => openConnect(bid.ownerId && bid.ownerId !== me?.id ? { withUserId: bid.ownerId } : {})}>Discuss</Button>}
    <SampConnectButton type="bid" id={id} />
    <AddNote kind="bid" id={id} name={bid.ref ?? bid.title ?? ""} />
    {w?.rights.claim && running && <Button icon={<UserCheck className="size-4" />} loading={busy === "claim"} onClick={() => act("claim", async () => { await post(`/ops/rfqs/${rfq}/claim`); await reload(); }, "This bid is yours now")}>Take this bid</Button>}
    {w?.rights.assign && running && r?.assigneeId && r.assigneeId !== me?.id && <Button variant="ghost" icon={<BellRing className="size-4" />} loading={busy === "remind"} onClick={() => act("remind", () => post(`/ops/remind/${rfq}`), "Reminder sent")}>Remind</Button>}
    {canEdit && !seeSelling && bid.status === "quotation_prepared" && <Button icon={<Send className="size-4" />} onClick={async () => { try { await post(`/bids/${id}/submit`, {}); mutate(); toast({ tone: "ok", text: "Sent for approval" }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } }}>Submit for approval</Button>}
    {pending && pending.level !== "SUPER" && me?.level === "admin" && canUse(me, "approvals", "edit") && <Button variant="ghost" onClick={() => setEscalate(true)}>Escalate</Button>}
    {bid.rfqId && !bid.archivedAt && bid.canChange && <RecordActions kind="bid" id={bid.rfqId} archived={false} onDone={() => router.push(`${base}/bids`)} />}
  </>;
  const canSend = canUse(me, "mailer", "edit") && seeSelling && !bid.archivedAt; const works = !!w?.rights.edit && !blocked && running;
  const can: Can = {
    edit: works, note: !!w, upload: works, reply: canEdit && !["draft", "under_analysis", "procurement_pending"].includes(bid.status), assign: w?.rights.assign && running && r ? () => setAssign(true) : undefined,
    status: canEdit ? next.map((s) => ({ key: s, label: BID_STATUS_LABELS[s], go: () => setStatusTo(s) })) : [], prepare: canEdit && seeSelling && !bid.pricingLocked && running, revise: canEdit && seeSelling && bid.pricingLocked && next.includes("revised") ? () => setStatusTo("revised") : undefined,
    approve: bid.status === "approval_pending" && decides && canUse(me, "approvals", "edit") ? () => setApprove(true) : undefined, send: canSend && ["approved", "scheduled", "quotation_sent", "awaiting_response", "negotiation"].includes(bid.status) ? () => setEmailing(true) : undefined,
  };
  return (
    <div onInputCapture={lock.onInputCapture}>
      <Link href={`${base}/bids`} className="mb-4 inline-flex items-center gap-1.5 text-sm muted hover:text-(--text)"><ArrowLeft className="size-4" />Bids</Link>
      {!dash ? <PageHeader title={<span className="flex flex-wrap items-center gap-2"><CompanyMark id={bid.client.id} name={bid.client.name} className="size-10 text-sm" /><span data-no-translate>{bid.title}</span><StatusBadge status={bid.status} label={BID_STATUS_LABELS[bid.status as BidStatus]} />{r && r.priority !== "NORMAL" && <PriorityBadge p={r.priority} />}<ClassBadge side="clients" id={bid.client.id} size="sm" quiet /></span>}
        subtitle={<><span className="font-mono">{bid.ref}</span>{bid.revision > 0 ? ` rev ${bid.revision}` : ""} · {bid.client.name} · {isServiceBid(bid) ? bid.scope?.industry.name : bid.categoryLabel} · owner {bid.owner} · valid until {fmtDate(bid.validUntil)}</>}
        actions={<>{flow}{side}</>} /> : all ? <Banner h={all.head} percent={all.progress?.percent} small={!over} /> : noAll ? <PageHeader title={<span data-no-translate>{bid.title}</span>} subtitle={`${bid.ref} · ${bid.client.name}`} /> : <Skeleton className="mb-5 h-72" />}
      {dash && !over && <div className="mb-4 flex flex-wrap items-center gap-2">{flow}{side}</div>}
      {bid.archivedAt && bid.rfqId && <ArchivedBanner kind="bid" id={bid.rfqId} onDone={reload} onGone={() => router.push(`${base}/bids`)} />}
      <EmailQuoteModal open={emailing} onClose={() => setEmailing(false)} bid={bid} onSent={mutate} />
      {(!over || lock.other) && !["won", "partially_won", "converted_to_project", "lost", "cancelled", "no_bid"].includes(bid.status) && <LockBanner lock={lock} canEdit={own} canOverride={canDo(me, "rfq_override", "manage")} />}
      {!bid.canChange && !bid.archivedAt && canDo(me, "bids", "edit") && <div className="mb-4 rounded-xl border bg-(--surface-2) px-4 py-2.5 text-sm">You can read this bid. Only its owner, people added to it and Admins can change it.</div>}
      {pending?.level === "SUPER" && me?.level !== "super" && <div className="mb-4 rounded-xl border bg-(--surface-2) px-4 py-2.5 text-sm">This quotation waits for a Super Admin. {pending.reason}</div>}
      {w?.duplicateOf && <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-(--warn) px-4 py-2.5 text-sm"><AlertTriangle className="size-4 text-(--warn)" /><span>This may be a duplicate of</span> <Link href={`${base}/rfqs/${w.duplicateOf.id}`} className="font-semibold text-(--accent)">{w.duplicateOf.ref} <span data-no-translate>{w.duplicateOf.title}</span></Link></div>}
      {r?.instructions && <div className="mb-4 rounded-xl border-s-4 border-(--accent) bg-(--surface-2) px-4 py-3 text-sm"><b>Instructions from the Admin</b><p className="mt-1 whitespace-pre-wrap" data-no-translate>{r.instructions}</p></div>}
      {!over && bid.pricingLocked && <div className="mb-4 flex items-center gap-2 rounded-xl border bg-(--surface-2) px-4 py-2.5 text-sm"><Lock className="size-4 text-(--accent)" />This quotation is approved or with the client, so its pricing is locked. Move it to “Revised” to change it.</div>}
      {canEdit && seeSelling && <NextStep base={base} bid={bid} />}
      {!dash && <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className="card p-4"><div className="text-xs muted">Submission deadline</div><div className="mt-1.5"><Countdown at={bid.dueAt} done={!running || ["quotation_sent", "awaiting_response", "negotiation"].includes(bid.status)} /></div></div>
        <div className="card p-4"><div className="text-xs muted">Countries</div><div className="text-2xl font-extrabold"><AnimatedNumber value={bid.countries.length} /></div></div>
        <div className="card p-4"><div className="text-xs muted">{isServiceBid(bid) ? "Services" : "Total sample"}</div><div className="text-2xl font-extrabold">{isServiceBid(bid) ? <AnimatedNumber value={bid.scope?.services.length ?? 0} /> : <AnimatedNumber value={bid.countries.flatMap((c) => specParts(c.country, c.values, bid.category)).reduce((a, p) => a + (isPassed(p.values.feasibility) ? 0 : formatPeople(p.values, p.part) ?? 0), 0)} />}</div></div>
        <div className="card p-4"><div className="text-xs muted">Quotation total</div><div className="text-2xl font-extrabold">{seeSelling ? (bid.pricingResult && !bid.pricingResult.hidden ? fmtMoney(bid.pricingResult.grandTotal, bid.currency) : "Not priced") : "Hidden"}</div></div>
        <div className="card p-4"><div className="text-xs muted">Margin</div><div className="text-2xl font-extrabold">{bid.pricingResult?.internal?.grossMarginPercent ? `${Number(bid.pricingResult.internal.grossMarginPercent).toFixed(1)}%` : canUse(me, "view_margins") ? "—" : "Hidden"}</div></div>
      </div>}
      {!over && rfq && !bid.archivedAt && canUse(me, "tat") && <TatPanel id={rfq} base={base} />}
      <div className="mb-4 flex flex-wrap items-center gap-2"><Tabs value={tab} onChange={setTab} tabs={main} /><MoreTabs items={more} value={tab} onChange={setTab} /></div>
      {over && bid.scope && <div className="mb-5"><ScopeCard bid={bid} editable={canEdit && !bid.pricingLocked && running && !blocked} onChange={reload} /></div>}
      {over && !bid.archivedAt && <BidRelease bidId={id} stamp={`${bid.status}${bid.revision}`} reload={reload} />}
      {over && <Bid360View o={all} error={noAll} base={base} go={(t) => setTab(t as BidTab)} can={can} reload={reload} extra={side} />}
      {!over && <OutcomeCard status={bid.status} currency={bid.currency} outcome={bid.outcome} reason={bid.outcomeReason} lines={bid.awardLines} />}
      {tab === "insights" && <InsightsPanel bidId={id} currency={bid.currency} />}
      {tab === "countries" && <CountriesPanel bid={bid} editable={canEdit && !bid.pricingLocked} onChange={mutate} />}
      {tab === "details" && (r && w ? <><div className="mb-4 empty:hidden"><BidSource rfqId={r.id} /></div>{bid.scope && <div className="mb-5"><ScopeCard bid={bid} editable={canEdit && !bid.pricingLocked && running} onChange={reload} /></div>}<RequestDetails r={r} w={w} base={base} bidId={id} edit={w.rights.edit && !blocked && running} reload={reload} />
        {industry && Object.keys(industry).length > 0 && <div className="card mt-5 p-5"><h3 className="mb-2 font-bold">Industry fields</h3><p className="mb-3 text-xs muted">Saved earlier on this bid. They stay readable here.</p><dl className="grid gap-2 text-sm sm:grid-cols-3">{Object.entries(industry).map(([k, v]) => <div key={k}><dt className="text-xs muted" data-no-translate>{k.replace(/_/g, " ")}</dt><dd className="font-semibold" data-no-translate>{String(v)}</dd></div>)}</dl></div>}</> : <Skeleton className="h-96" />)}
      {tab === "review" && r && w && <RequestReview r={r} edit={w.rights.edit && !blocked && running} reload={reload} />}
      {tab === "discussion" && r && w && <Discussion id={r.id} w={w} reload={reload} assigneeId={r.assigneeId} />}
      {tab === "reviews" && r && w && <Reviews id={r.id} w={w} canAsk={w.rights.edit && running} reload={reload} base={base} decide={canUse(me, "approvals", "edit")} />}
      {tab === "team" && r && w && <Team id={r.id} w={w} reload={reload} open={running} />}
      {tab === "feasibility" && <FeasibilityPanel bidId={id} />}
      {tab === "portal" && <BidPortalPanel bidId={id} canEdit={canUse(me, "client_portal", "edit")} />}
      {tab === "changes" && <ChangeOrdersPanel bidId={id} bidStatus={bid.status} currency={bid.currency} />}
      {tab === "pricing" && <PriceStep bid={bid} editable={canEdit && !bid.pricingLocked} onSaved={() => void mutate()} />}
      {tab === "costing" && <CostingPanel bidId={id} currency={bid.currency} blocked={blocked} onSaved={() => void mutate()} />}
      {tab === "submission" && <SubmissionPanel bidId={id} blocked={blocked} onSaved={() => void mutate()} />}
      {tab === "followups" && <FollowUpTasks base={base} bidId={id} rfqId={bid.rfqId ?? undefined} embedded />}
      {tab === "emails" && <Communication bidId={id} />}
      {tab === "quotation" && <><QuotationPanel id={id} /><div className="mt-5"><QuoteDetailsPanel bidId={id} blocked={blocked} onSaved={() => void mutate()} /></div>{canUse(me, "pdf_documents") && <DocumentsPanel bidId={id} client={bid.client} approved={!!bid.approvedSnapshot} canEdit={canUse(me, "pdf_documents", "edit")} />}</>}
      {tab === "terms" && <BidTerms bidId={id} blocked={blocked} onSaved={() => mutate()} />}
      {tab === "vendors" && w?.rights.vendors && rfq && <div className="mb-5"><VendorPanel rfqId={rfq} canEdit={w.rights.editVendors && !blocked} onChange={() => void reload()} /></div>}
      {tab === "vendors" && canUse(me, "procurement") && <BidVendorRequests base={base} bidId={id} canCreate={canDo(me, "procurement", "edit")} />}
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
      {approve && <ApproveModal bid={bid} canApprove={canDo(me, "approvals", "approve")} onClose={() => setApprove(false)} onDone={() => { setApprove(false); mutate(); }} />}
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
        <Field required label="Comment" hint="Required to return or reject"><Textarea className="min-h-16" value={comment} onChange={(e) => setComment(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

export function CountriesPanel({ bid, editable, onChange, bar }: { bid: Bid; editable: boolean; onChange: () => unknown; bar?: Bar }) {
  const saved = useMemo<Spec[]>(() => bid.countries.map(({ country, values, overridden, locked }) => ({ country, values, overridden, locked })), [bid.countries]);
  const { data: me } = useMe(); const kept = useKept<{ rows: Spec[] | null; typed: OwnPrices }>(`${me?.id}:${bid.id}:countries`, JSON.stringify(saved));
  const [draft, putDraft] = useState<Spec[] | null>(kept.start?.rows ?? null); const { act, busy } = useAct(); const rows = draft ?? saved;
  const [typed, putTyped] = useState<OwnPrices>(kept.start?.typed ?? {});
  const setDraft = (v: Spec[] | null) => putDraft(v); const setTyped = (v: OwnPrices) => putTyped(v); const { keep } = kept;
  useEffect(() => { keep(draft || Object.keys(typed).length ? { rows: draft, typed } : null); }, [draft, typed, keep]);
  const discard = () => { setDraft(null); setTyped({}); groups.reset(); };
  // What each country costs now when it is not the card price: entered here, or changed on the Pricing tab.
  const now = useMemo<OwnPrices>(() => Object.fromEntries((bid.pricingInput?.lines ?? []).filter((l) => l.country && l.component !== "other" && (l.ownPrice || !l.fromCard) && !l.id?.startsWith("pass-")).map((l) => [priceKey(l.country as string, l.group), l.ownPrice ?? bid.pricingResult?.lines?.find((x) => x.id === l.id && Number(x.unitPrice))?.unitPrice ?? null])), [bid.pricingInput, bid.pricingResult]);
  const own = { ...now, ...typed }; const dirty = !!draft || Object.keys(typed).length > 0;
  const setOwn = (v: OwnPrices) => setTyped(Object.fromEntries(Object.entries(v).filter(([c, p]) => (p ?? null) !== (now[c] ?? null))));
  const prices = useCardPrices(rows, { clientId: bid.client.id, currency: bid.currency, category: bid.category });
  const services = isServiceBid(bid); const { data: cat } = useCatalogue(services);
  const groups = useGroups(rows, setDraft, bid.category); const parts = rows.flatMap((r) => specParts(r.country, r.values, bid.category));
  const defaults = Object.fromEntries(Object.entries(bid.masterSpec).filter(([k]) => ["segment", "loi", "ir", "audience", "methodology", "age", "gender"].includes(k)));
  const store = async () => { const changed = Object.entries(typed).filter(([c, v]) => v !== "" && parts.some((p) => p.key === c)); await put(`/bids/${bid.id}/countries`, { countries: rows.map((r) => ({ ...r, values: Object.fromEntries(Object.entries(r.values).filter(([, v]) => v !== "" && v !== null)) })), ...(changed.length ? { prices: Object.fromEntries(changed) } : {}) }); setDraft(null); setTyped({}); groups.reset(); await onChange(); };
  const save = async () => { let ok = false; await act("save", async () => { await store(); ok = true; }); return ok; };
  return (<>
    <Restored show={kept.restored} onDiscard={discard} />
    <div className="card overflow-hidden">
      {services ? <div className="p-4 sm:p-5"><ServiceLines rows={rows} setRows={setDraft} scope={bid.scope!} entries={cat?.entries ?? []} editable={editable} currency={bid.currency} prices={prices} own={own} setOwn={canUse(me, "view_selling") ? setOwn : undefined} /></div> : <TargetGroups rows={rows} setRows={setDraft} category={bid.category} state={groups} editable={editable} clientId={bid.client.id} currency={bid.currency} prices={prices} own={own} setOwn={canUse(me, "view_selling") ? setOwn : undefined} defaults={defaults} />}
      {editable && !bar && <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3"><p className="text-xs muted">Saving also updates the price lines of the quotation. A price you enter stays until you choose the card price again.</p><div className="flex gap-2">{dirty && <Button variant="ghost" onClick={discard}>Discard changes</Button>}<Button disabled={!dirty} loading={busy === "save"} onClick={() => act("save", store, "Countries saved")}>Save changes</Button></div></div>}
    </div>
    {bar?.({ dirty, busy: busy === "save", save, problem: parts.length ? null : "Choose at least one country" })}</>
  );
}

function QuotationPanel({ id }: { id: string }) {
  const { data, error } = useApi<{ ref: string; title: string; client: { name: string }; approved: boolean; approvedAt: string | null; hash: string | null; validUntil: string | null; quote: Totals & { lines: { label: string; quantity: string; unitPrice: string; lineTotal: string; feasibility?: string }[] } }>(`/bids/${id}/quotation`);
  if (error) return <div className="card p-6 text-sm muted">{(error as Error).message}</div>;
  if (!data) return <Skeleton className="h-72" />;
  const q = data.quote;
  return (
    <div className="card mx-auto max-w-3xl p-5 sm:p-8">
      <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0 flex-1"><div className="text-xs uppercase tracking-widest muted">Quotation</div><div className="text-2xl font-extrabold">{data.title}</div><div className="text-sm muted">{data.ref} · for {data.client.name} · valid until {fmtDate(data.validUntil)}</div></div>{data.approved ? <Badge tone="ok">Approved {fmtDate(data.approvedAt)}</Badge> : <Badge tone="warn">Draft, not approved</Badge>}</div>
      <div className="mt-6 scroll-thin overflow-x-auto"><table className="tbl text-sm"><thead><tr><th>Item</th><th className="text-right">Qty</th><th className="text-right">Unit price</th><th className="text-right">Amount</th></tr></thead>
        <tbody>{q.lines.map((l, i) => <tr key={i}><td>{l.label} <FeasibilityBadge value={l.feasibility} /></td><td className="text-right tabular-nums">{l.quantity}</td><td className="text-right tabular-nums">{fmtRate(l.unitPrice, q.currency)}</td><td className="text-right tabular-nums">{fmtMoney(l.lineTotal, q.currency)}</td></tr>)}</tbody></table></div>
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
