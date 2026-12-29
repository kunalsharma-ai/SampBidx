"use client";
import { ExtraCard } from "../ExtraFields";
import { AppName } from "@/components/brand/AppBrand";
import { BidRecipientsCard } from "../contacts/BidRecipientsCard";
import { Who } from "@/components/ui/Avatar";
import Link from "next/link";
import { BidSource } from "../integrations/Requests";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AlertTriangle, ArrowLeft, BellRing, Building2, CheckSquare, FileStack, History, MessageSquare, Plus, Save, UserCheck, Users } from "lucide-react";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Skeleton, StatusBadge, Tabs, Textarea, errorText, useToast } from "@/components/ui";
import { SampConnectButton } from "@/components/features/SampConnect";
import { ExtractionView } from "@/components/features/Rfqs";
import { canDo, canUse, useApi, useMe } from "@/lib/hooks";
import { del, patch, post, put } from "@/lib/api";
import { cx, fmtDateTime, timeAgo } from "@/lib/format";
import { BID_STATUS_LABELS, NOTE_KINDS, REVIEW_KINDS, type BidStatus, type ExtractionResult } from "@sampbidx/core";
import { Bar, Countdown, FileList, FileMeta, LOAD_TONE, LockBanner, One, PRIORITY_OPTIONS, PriorityBadge, ReasonModal, StageBadge, UploadButton, fromLocal, toLocal, useAct, useLock, useLookups, useQuery } from "./bits";
import { formToRfq, rfqToForm, RfqFields, type RfqForm } from "./RfqForm";
import { eventLabel, VendorPanel } from "./Commercial";
import { Restored, useKept } from "../bids/Drafts";
import type { Bar as StepsBar } from "../bids/Steps";
import { Failed, FollowUpTasks } from "./Work";
import { ArchivedBanner, RecordActions } from "../records";
import { ClassBadge } from "../partners/look";
import { CompanyMark } from "@/components/features/logos/Mark";
import { ActionBar } from "@/components/ui/ActionBar";

/** How the request came in. */
const CAME: Record<string, string> = { MANUAL: "Entered by hand", PASTE: "Pasted text", EMAIL: "E-mail", UPLOAD: "Import", API: "Connected system", SAMPFORCE: "SampForce", CLIENT_WORKSPACE: "Client Workspace" };
type Rfq = Record<string, unknown> & { archivedAt: string | null; id: string; ref: string; title: string; stage: string; priority: string; version: number; dueAt: string | null; internalDeadline: string | null; receivedAt: string; clientId: string | null; clientCompany: string | null; client: { id: string; name: string } | null; instructions: string | null; sourceText: string | null; emailSubject: string | null; senderName: string | null; senderEmail: string | null; source: string; assigneeId: string | null; assignee: { id: string; name: string } | null; workspace: { id: string; name: string; type: string } | null; extracted: Partial<ExtractionResult>; review: Record<string, string | null>; bids: { id: string; ref: string; title: string; status: string; currency?: string }[] };
type Note = { id: string; kind: string; kindLabel: string; text: string; by: string | null; byId: string; recipients: string[]; parentId: string | null; createdAt: string; resolvedAt: string | null; resolvedBy: string | null; mine: boolean };
type Space = {
  stageLabel: string; nextStages: { key: string; label: string }[]; stageHistory: { id: string; from: string | null; to: string; by: string | null; note: string | null; at: string }[];
  assignments: { id: string; userId: string; user: string | null; assignedBy: string | null; role: string; assignedAt: string; deadline: string | null; priority: string | null; endedAt: string | null; endReason: string | null }[]; notes: Note[];
  reviews: { id: string; kind: string; status: string; level: string; summary: string; comment: string | null; requestedBy: string | null; decidedBy: string | null; createdAt: string; decidedAt: string | null }[];
  attachments: FileMeta[]; createdBy: string | null; duplicateOf: { id: string; ref: string; title: string } | null; rights: { edit: boolean; claim: boolean; assign: boolean; override: boolean; management: boolean; priority: boolean; vendors: boolean; editVendors: boolean };
};
export type RequestSpace = Space;
export type RequestRow = Rfq;
const TERMINAL = ["WON", "LOST", "CANCELLED", "NO_BID", "CLOSED"];
const SENT = [...TERMINAL, "SUBMITTED", "AWAITING_CLIENT", "NEGOTIATION"];
type Tab = "overview" | "review" | "vendors" | "followups" | "discussion" | "reviews" | "team" | "history";

export function RfqWorkspace({ base, id }: { base: string; id: string }) {
  const { data: me } = useMe(); const { data: r, mutate, error } = useApi<Rfq>(`/rfqs/${id}`, { refreshInterval: 60_000 }); const { data: w, mutate: again } = useApi<Space>(r ? `/ops/rfqs/${id}/workspace` : null, { refreshInterval: 60_000 });
  const { q, set } = useQuery(); const tab = (q.tab ?? "overview") as Tab; const { act, busy } = useAct(); const [dlg, setDlg] = useState<"assign" | null>(null); const [to, setTo] = useState<{ key: string; label: string } | null>(null);
  const lock = useLock("rfqs", id, !!w?.rights.edit);
  const router = useRouter(); const bidId = r?.bids[0]?.id; const t = q.tab;
  // A request with a bid lives on the bid page. Older links, notifications and bookmarks end up there too.
  useEffect(() => { if (bidId) router.replace(`${base}/bids/${bidId}${t ? `?tab=${t === "overview" ? "details" : t}` : ""}`); }, [bidId, base, router, t]);
  if (error && !r) return <Failed e={error} />;
  if (!r || !w || bidId) return <div className="space-y-4"><Skeleton className="h-16" /><Skeleton className="h-96" /></div>;
  const reload = async () => { await Promise.all([mutate(), again()]); }; const blocked = lock.other; const open = !r.archivedAt && !TERMINAL.includes(r.stage);
  const questions = w.notes.filter((n) => n.kind === "CLARIFICATION" && !n.resolvedAt).length;
  const tabs: { key: Tab; label: React.ReactNode }[] = [
    { key: "overview", label: "Overview" }, { key: "review", label: "Requirement review" }, ...(w.rights.vendors ? [{ key: "vendors" as Tab, label: "Vendors" }] : []), ...(canUse(me, "follow_up_tasks") ? [{ key: "followups" as Tab, label: "Follow-ups" }] : []),
    { key: "discussion", label: <>Discussion{questions > 0 && <Badge tone="warn" className="ms-1.5">{questions}</Badge>}</> }, { key: "reviews", label: "Reviews" }, { key: "team", label: "Team" }, { key: "history", label: "History" },
  ];
  return (
    <div onInputCapture={lock.onInputCapture}>
      <Link href={`${base}/bids`} className="mb-4 inline-flex items-center gap-1.5 text-sm muted hover:text-(--text)"><ArrowLeft className="size-4" />Bids</Link>
      <PageHeader title={<span className="flex flex-wrap items-center gap-2">{!!r.client && <CompanyMark id={r.client.id} name={r.client.name} className="size-10 text-sm" />}<span data-no-translate>{r.title}</span><StageBadge stage={r.stage} label={w.stageLabel} /><PriorityBadge p={r.priority} />{!!r.client && <ClassBadge side="clients" id={r.client.id} size="sm" quiet />}</span>} subtitle={<><span className="whitespace-nowrap font-mono">{r.ref}</span> · <span data-no-translate>{r.client?.name ?? r.clientCompany ?? "No client yet"}</span> · <span>{r.assignee ? <>Assigned to <b data-no-translate>{r.assignee.name}</b></> : "Unassigned"}</span></>}
        actions={<>
          <SampConnectButton type="rfq" id={id} />
          {w.rights.claim && open && <Button icon={<UserCheck className="size-4" />} loading={busy === "claim"} onClick={() => act("claim", async () => { await post(`/ops/rfqs/${id}/claim`); await reload(); }, "This bid is yours now")}>Take this bid</Button>}
          {w.rights.assign && open && r.assigneeId && <Button variant="ghost" icon={<BellRing className="size-4" />} loading={busy === "remind"} onClick={() => act("remind", () => post(`/ops/remind/${id}`), "Reminder sent")}>Remind</Button>}
          {w.rights.assign && open && <Button variant={r.assigneeId ? "outline" : "primary"} icon={<Users className="size-4" />} onClick={() => setDlg("assign")}>{r.assigneeId ? "Reassign" : "Assign"}</Button>}
          {w.rights.edit && canDo(me, "bids", "create") && open && r.assigneeId && !blocked && <Link href={`${base}/bids/new?from=${id}`}><Button icon={<Plus className="size-4" />}>Prepare bid</Button></Link>}
          {!r.archivedAt && w.nextStages.length > 0 && <Select aria-label="Move to stage" className="h-10! w-48" value="" disabled={blocked} onChange={(e) => setTo(w.nextStages.find((s) => s.key === e.target.value) ?? null)}><option value="">Move to stage…</option>{w.nextStages.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</Select>}
          {!r.archivedAt && w.rights.edit && <RecordActions kind="bid" id={id} archived={false} onDone={() => router.push(`${base}/bids`)} />}
        </>} />
      {r.archivedAt && <ArchivedBanner kind="bid" id={id} onDone={reload} onGone={() => router.push(`${base}/bids`)} />}
      {open && <LockBanner lock={lock} canEdit={w.rights.edit} canOverride={w.rights.override && canDo(me, "rfq_override", "manage")} />}
      {w.duplicateOf && <div className="mb-4 flex items-center gap-2 rounded-xl border border-(--warn) px-4 py-2.5 text-sm"><AlertTriangle className="size-4 text-(--warn)" /><span>This may be a duplicate of</span> <Link href={`${base}/rfqs/${w.duplicateOf.id}`} className="font-semibold text-(--accent)">{w.duplicateOf.ref} <span data-no-translate>{w.duplicateOf.title}</span></Link></div>}
      {r.instructions && <div className="mb-4 rounded-xl border-s-4 border-(--accent) bg-(--surface-2) px-4 py-3 text-sm"><b>Instructions from the Admin</b><p className="mt-1 whitespace-pre-wrap" data-no-translate>{r.instructions}</p></div>}
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">{[["Submission deadline", <Countdown key="1" at={r.dueAt} done={SENT.includes(r.stage)} />], ["Internal deadline", <Countdown key="2" at={r.internalDeadline} done={SENT.includes(r.stage)} />], ["Received", <span key="3" className="text-sm font-semibold">{fmtDateTime(r.receivedAt)}{CAME[r.source] && <span className="block text-xs font-normal muted"><AppName name={CAME[r.source]} size={18} /></span>}</span>], ["Registered by", <span key="4" className="text-sm font-semibold" data-no-translate>{w.createdBy ?? "Client or connected system"}</span>]].map(([l, v], i) => <div key={i} className="card p-4"><div className="mb-1 text-xs muted">{l}</div>{v}</div>)}</div>
      <div className="mb-4"><Tabs value={tabs.some((t) => t.key === tab) ? tab : "overview"} onChange={(t) => set({ tab: t }, true)} tabs={tabs} /></div>
      {!["review", "vendors", "followups", "discussion", "reviews", "team", "history"].includes(tab) && <><div className="mb-4 empty:hidden"><BidSource rfqId={r.id} /></div><RequestDetails r={r} w={w} base={base} edit={w.rights.edit && !blocked && open} reload={reload} /></>}
      {tab === "review" && <RequestReview r={r} edit={w.rights.edit && !blocked && open} reload={reload} />}
      {tab === "vendors" && w.rights.vendors && <VendorPanel rfqId={id} canEdit={w.rights.editVendors && !blocked} onChange={() => void reload()} />}
      {tab === "followups" && <FollowUpTasks base={base} rfqId={id} embedded />}
      {tab === "discussion" && <Discussion id={id} w={w} reload={reload} assigneeId={r.assigneeId} />}
      {tab === "reviews" && <Reviews id={id} w={w} canAsk={w.rights.edit && open} reload={reload} base={base} decide={canUse(me, "approvals", "edit")} />}
      {tab === "team" && <Team id={id} w={w} reload={reload} open={open} />}
      {tab === "history" && <Trail id={id} w={w} />}
      {dlg === "assign" && <AssignDialog rfq={{ id, title: r.title, priority: r.priority, assigneeId: r.assigneeId, internalDeadline: r.internalDeadline, instructions: r.instructions }} onClose={() => setDlg(null)} onDone={async () => { setDlg(null); await reload(); }} />}
      {to && <ReasonModal title={`Move to ${to.label}`} label={["CANCELLED", "NO_BID", "ON_HOLD"].includes(to.key) ? "Reason" : "Remarks"} required={["CANCELLED", "NO_BID", "ON_HOLD"].includes(to.key)} danger={["CANCELLED", "NO_BID"].includes(to.key)} confirm="Move" onClose={() => setTo(null)} onSave={async (note) => { await post(`/ops/rfqs/${id}/stage`, { to: to.key, note: note || undefined }); setTo(null); await reload(); }} />}
    </div>
  );
}

/** The request itself: client, project, files and the original text. `bidId` is set inside the bid page. */
export function RequestDetails({ r, w, base, edit, reload, bidId, bar }: { r: Rfq; w: Space; base: string; edit: boolean; reload: () => Promise<void>; bidId?: string; bar?: StepsBar }) {
  const { data: me } = useMe(); const kept = useKept<RfqForm>(`${me?.id}:${r.id}:details`, String(r.version)); const [f, put] = useState<RfqForm | null>(kept.start); const setF = (v: RfqForm | null) => { put(v); kept.keep(v); }; const [why, setWhy] = useState(false); const { act, busy } = useAct();
  const was = rfqToForm(r); const v = f ?? was; const sensitive = !!r.assigneeId && (v.dueAt !== was.dueAt || v.priority !== was.priority);
  const save = async (reason?: string) => { const b = formToRfq(v) as Record<string, unknown>; const old = formToRfq(was) as Record<string, unknown>; const diff = Object.fromEntries(Object.entries(b).filter(([k, x]) => JSON.stringify(x) !== JSON.stringify(old[k]))); await patch(`/rfqs/${r.id}`, { ...diff, version: r.version, reason }); setF(null); setWhy(false); await reload(); };
  // In the guided steps nobody is asked for a reason: the step itself says what happened.
  const next = async () => { let ok = false; await act("save", async () => { await save(sensitive ? "Changed while preparing the quotation" : undefined); ok = true; }); return ok; };
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-4">{bidId && <ExtraCard record="bid" id={bidId} path={`/bids/${bidId}`} editable={edit} onSaved={reload} />}{bidId && <BidRecipientsCard bidId={bidId} version={r.version} editable={edit} onSaved={reload} onMain={(e) => f && setF({ ...f, contactName: e.name ?? "", contactEmail: e.email, contactPhone: e.phone ?? "" })} />}<Restored show={kept.restored} onDiscard={() => setF(null)} /><RfqFields f={v} setF={setF} disabled={!edit} priority={w.rights.priority} spec={!r.bids.length} was={was.relationshipOwnerId} /></div>
      <div className="space-y-4">
        <div className="card space-y-3 p-5"><div className="flex items-center justify-between"><h3 className="font-bold">Attachments</h3>{edit && <UploadButton scope="rfq" label="Add" onDone={async (x) => { await post(`/ops/rfqs/${r.id}/attachments`, { ids: x.map((y) => y.id) }); await reload(); }} />}</div>{w.attachments.length ? <FileList files={w.attachments} busy={!!busy} onRemove={edit ? (fid) => act("rm", async () => { await del(`/ops/rfqs/${r.id}/attachments/${fid}`); await reload(); }, "File removed from this bid") : undefined} /> : <p className="text-sm muted">No files yet.</p>}</div>
        {r.bids.filter((b) => b.id !== bidId).length > 0 && <div className="card p-5"><h3 className="mb-2 font-bold">Other bids for this request</h3>{r.bids.filter((b) => b.id !== bidId).map((b) => <Link key={b.id} href={`${base}/bids/${b.id}`} className="flex items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-(--surface-2)"><span className="whitespace-nowrap font-mono text-xs muted">{b.ref}</span><span className="flex-1 truncate" data-no-translate>{b.title}</span><StatusBadge status={b.status} label={BID_STATUS_LABELS[b.status as BidStatus]} /></Link>)}</div>}
        {r.clientId && canUse(me, "client_history") && <Link href={`${base}/clients/${r.clientId}`} className="card flex items-center gap-3 p-4 text-sm font-semibold hover:text-(--accent)"><Building2 className="size-5 text-(--accent)" />Client history, past prices and results</Link>}
        {(r.sourceText || r.senderEmail) && <details className="card p-5" open><summary className="cursor-pointer font-bold">Original request</summary><dl className="mt-3 space-y-1 text-xs">{[["Subject", r.emailSubject], ["From", [r.senderName, r.senderEmail].filter(Boolean).join(" ")]].filter(([, x]) => x).map(([l, x]) => <div key={l}><dt className="inline muted">{l}: </dt><dd className="inline font-semibold" data-no-translate>{x}</dd></div>)}</dl>{r.sourceText && <pre className="scroll-thin mt-3 max-h-96 overflow-auto whitespace-pre-wrap rounded-xl bg-(--surface-2) p-3 text-xs" data-no-translate>{r.sourceText}</pre>}</details>}
        {r.sourceText && Object.keys(r.extracted ?? {}).length > 0 && <details className="card p-5"><summary className="cursor-pointer font-bold">Values found in the text</summary><div className="mt-3"><ExtractionView ex={r.extracted} /></div></details>}
      </div>
      {why && <ReasonModal title="Why does the deadline or priority change?" text="The reason is stored in the history and sent to the person working on this bid." confirm="Save" onClose={() => setWhy(false)} onSave={save} />}
      {edit && !bar && <ActionBar className="xl:col-span-2">{f && <Button variant="soft" onClick={() => setF(null)}>Discard changes</Button>}<Button icon={<Save className="size-4" />} disabled={!f} loading={busy === "save"} onClick={() => (sensitive ? setWhy(true) : act("save", () => save(), "Bid saved"))}>Save changes</Button></ActionBar>}
      {bar && <div className="xl:col-span-2">{bar({ dirty: !!f, busy: busy === "save", save: next, problem: v.title.trim().length < 3 ? "Enter a title" : null })}</div>}
    </div>
  );
}

export function RequestReview({ r, edit, reload }: { r: Rfq; edit: boolean; reload: () => Promise<void> }) {
  const [f, setF] = useState<Record<string, string> | null>(null); const { act, busy } = useAct(); const v = f ?? (Object.fromEntries(Object.entries(r.review ?? {}).map(([k, x]) => [k, x ?? ""])) as Record<string, string>);
  const sel = (k: string, label: string, o: [string, string][]) => <Field label={label}><Select disabled={!edit} value={v[k] ?? ""} onChange={(e) => setF({ ...v, [k]: e.target.value })}><option value="">Not decided</option>{o.map(([a, b]) => <option key={a} value={a}>{b}</option>)}</Select></Field>;
  const txt = (k: string, label: string) => <Field label={label}><Textarea className="min-h-20" disabled={!edit} value={v[k] ?? ""} onChange={(e) => setF({ ...v, [k]: e.target.value })} /></Field>;
  return (
    <div className="card space-y-4 p-5">
      <div className="grid gap-4 sm:grid-cols-3">{sel("understood", "Are the requirements clear?", [["YES", "Yes"], ["PARTLY", "Partly"], ["NO", "No"]])}{sel("technicalFeasibility", "Technical feasibility", [["FEASIBLE", "Feasible"], ["WITH_CHANGES", "Feasible with changes"], ["NOT_FEASIBLE", "Not feasible"], ["UNKNOWN", "Not known yet"]])}{sel("complexity", "Project complexity", [["LOW", "Low"], ["MEDIUM", "Medium"], ["HIGH", "High"]])}</div>
      <div className="grid gap-4 lg:grid-cols-2">{txt("missingInfo", "Missing information")}{txt("clarification", "Clarification needed from the client")}{txt("countryFeasibility", "Country feasibility")}{txt("sampleAvailability", "Sample availability")}{txt("remarks", "Internal remarks")}</div>
      <div className="flex flex-wrap items-center justify-between gap-3">{r.review?.updatedAt ? <p className="text-xs muted">Last saved by <span data-no-translate>{r.review.updatedBy}</span>, {fmtDateTime(r.review.updatedAt)}</p> : <p className="text-xs muted">Not reviewed yet.</p>}{edit && <Button icon={<Save className="size-4" />} disabled={!f} loading={!!busy} onClick={() => act("s", async () => { const { updatedAt: _a, updatedBy: _b, ...b } = v; await put(`/ops/rfqs/${r.id}/review`, Object.fromEntries(Object.entries(b).map(([k, x]) => [k, x || null]))); setF(null); await reload(); }, "Review saved")}>Save review</Button>}</div>
    </div>
  );
}

export function Discussion({ id, w, reload, assigneeId }: { id: string; w: Space; reload: () => Promise<void>; assigneeId: string | null }) {
  const [text, setText] = useState(""); const [kind, setKind] = useState("COMMENT"); const [to, setTo] = useState(""); const [reply, setReply] = useState<Note | null>(null); const { act, busy } = useAct();
  const team = w.assignments.filter((a) => !a.endedAt); const kinds = Object.entries(NOTE_KINDS).filter(([k]) => w.rights.management || !["INSTRUCTION", "MANAGEMENT"].includes(k));
  const roots = w.notes.filter((n) => !n.parentId || !w.notes.some((x) => x.id === n.parentId)); const kids = (p: string) => w.notes.filter((n) => n.parentId === p).reverse();
  const send = () => act("send", async () => { await post(`/ops/rfqs/${id}/notes`, { kind: reply ? (reply.kind === "MANAGEMENT" ? "MANAGEMENT" : "COMMENT") : kind, text, recipientIds: to && !reply ? [to] : [], parentId: reply?.id }); setText(""); setReply(null); setTo(""); await reload(); }, "Posted");
  const item = (n: Note, child = false): React.ReactNode => <li key={n.id} className={cx("rounded-2xl border p-4 text-sm", child && "ms-6 mt-2", n.kind === "MANAGEMENT" && "border-(--warn) bg-[color-mix(in_oklab,var(--warn)_8%,transparent)]")}><div className="flex flex-wrap items-center gap-2"><b><Who name={n.by} size={26} /></b>{n.kind !== "COMMENT" && <Badge tone={n.kind === "MANAGEMENT" ? "warn" : n.kind === "CLARIFICATION" ? (n.resolvedAt ? "ok" : "bad") : "accent"}>{n.kindLabel}</Badge>}{n.recipients.length > 0 && <span className="text-xs muted">to <span data-no-translate>{n.recipients.join(", ")}</span></span>}<span className="ms-auto text-xs muted" title={fmtDateTime(n.createdAt)}>{timeAgo(n.createdAt)}</span></div><p className="mt-1.5 whitespace-pre-wrap" data-no-translate>{n.text}</p>{n.resolvedAt && <p className="mt-1 text-xs text-(--ok)">Answered, closed by <span data-no-translate>{n.resolvedBy}</span></p>}<div className="mt-2 flex gap-2">{!child && <Button size="sm" variant="ghost" onClick={() => setReply(n)}>Reply</Button>}{n.kind === "CLARIFICATION" && !n.resolvedAt && (n.mine || w.rights.management) && <Button size="sm" variant="ghost" loading={busy === n.id} onClick={() => act(n.id, async () => { await post(`/ops/rfqs/${id}/notes/${n.id}/resolve`); await reload(); }, "Marked as answered")}>Mark as answered</Button>}</div>{!child && kids(n.id).length > 0 && <ul>{kids(n.id).map((k) => item(k, true))}</ul>}</li>;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1fr)_340px]" data-nolock>
      <div>{!w.notes.length ? <div className="card"><Empty icon={<MessageSquare className="size-7" />} title="No messages yet" text="Comments, questions and instructions about this bid stay here, inside your organisation." /></div> : <ul className="space-y-3">{roots.map((n) => item(n))}</ul>}</div>
      <div className="card h-fit space-y-3 p-5"><h3 className="font-bold">{reply ? "Reply" : "New message"}</h3>{reply ? <p className="rounded-lg bg-(--surface-2) p-2 text-xs"><span data-no-translate>{reply.by}: {reply.text.slice(0, 120)}</span> <button className="font-semibold text-(--accent)" onClick={() => setReply(null)}>Cancel reply</button></p> : <><Field label="Kind"><Select value={kind} onChange={(e) => setKind(e.target.value)}>{kinds.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>{kind !== "MANAGEMENT" && w.rights.management && team.length > 0 && <Field label="To"><Select value={to} onChange={(e) => setTo(e.target.value)}><option value="">{assigneeId ? "Owner of the bid" : "Everyone on this bid"}</option>{team.map((a) => <option key={a.id} value={a.userId}>{a.user}</option>)}</Select></Field>}</>}
        {kind === "MANAGEMENT" && !reply && <p className="text-xs text-(--warn)">Only Admins and Super Admins can read this.</p>}<Textarea aria-label="Message" value={text} onChange={(e) => setText(e.target.value)} /><Button className="w-full" disabled={!text.trim()} loading={busy === "send"} onClick={send}>Post</Button><p className="text-xs muted">Clients and vendors never see these messages.</p></div>
    </div>
  );
}

const R_TONE: Record<string, "warn" | "ok" | "bad" | "info"> = { PENDING: "warn", APPROVED: "ok", REJECTED: "bad", CHANGES_REQUESTED: "info" };
export function Reviews({ id, w, canAsk, reload, base, decide }: { id: string; w: Space; canAsk: boolean; reload: () => Promise<void>; base: string; decide: boolean }) {
  const [kind, setKind] = useState("FEASIBILITY"); const [text, setText] = useState(""); const { act, busy } = useAct();
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1fr)_340px]" data-nolock>
      <div className="space-y-3">{!w.reviews.length ? <div className="card"><Empty icon={<CheckSquare className="size-7" />} title="No reviews yet" text="Ask an Admin to check feasibility, vendor prices, costs or a special request before you go on." /></div> : w.reviews.map((x) => <div key={x.id} className="card p-4 text-sm"><div className="flex flex-wrap items-center gap-2"><b>{REVIEW_KINDS[x.kind as keyof typeof REVIEW_KINDS]}</b><Badge tone={R_TONE[x.status] ?? "info"}>{x.status === "PENDING" ? (x.level === "SUPER" ? "Escalated, waiting" : "Waiting for a decision") : eventLabel(x.status)}</Badge><span className="ms-auto text-xs muted">{fmtDateTime(x.createdAt)}</span></div><p className="mt-1.5 whitespace-pre-wrap" data-no-translate>{x.summary}</p><p className="mt-1 text-xs muted">Asked by <span data-no-translate>{x.requestedBy}</span></p>{x.decidedAt && <div className="mt-2 rounded-xl bg-(--surface-2) p-3"><b data-no-translate>{x.decidedBy}</b> <span className="text-xs muted">{fmtDateTime(x.decidedAt)}</span>{x.comment && <p data-no-translate>{x.comment}</p>}</div>}{decide && x.status === "PENDING" && <Link href={`${base}/approvals?tab=reviews`} className="mt-2 inline-block text-xs font-semibold text-(--accent)">Decide in the approval center</Link>}</div>)}</div>
      {canAsk && <div className="card h-fit space-y-3 p-5"><h3 className="font-bold">Ask for a review</h3><Field label="What should be checked?"><Select value={kind} onChange={(e) => setKind(e.target.value)}>{Object.entries(REVIEW_KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field><Field required label="Your question or proposal"><Textarea value={text} onChange={(e) => setText(e.target.value)} /></Field><Button className="w-full" disabled={text.trim().length < 3} loading={!!busy} onClick={() => act("r", async () => { await post("/ops/reviews", { rfqId: id, kind, summary: text }); setText(""); await reload(); }, "Sent to your Admin")}>Send for review</Button><p className="text-xs muted">Client quotations are approved from the bid page.</p></div>}
    </div>
  );
}

const ROLE: Record<string, string> = { OWNER: "Owner", COLLABORATOR: "Can edit", BACKUP: "Backup, can edit", VIEWER: "Can read" };
export function Team({ id, w, reload, open }: { id: string; w: Space; reload: () => Promise<void>; open: boolean }) {
  const { data: l } = useLookups(); const { act, busy } = useAct(); const now = w.assignments.filter((a) => !a.endedAt); const others = now.filter((a) => a.role !== "OWNER"); const [who, setWho] = useState(""); const [role, setRole] = useState("COLLABORATOR");
  const save = (m: { userId: string; role: string }[], ok: string) => act("t", async () => { await put(`/ops/rfqs/${id}/team`, { members: m }); setWho(""); await reload(); }, ok); const cur = others.map((o) => ({ userId: o.userId, role: o.role }));
  return (
    <div className="space-y-5" data-nolock>
      <div className="card p-5"><h3 className="mb-3 font-bold">People on this bid</h3>{!now.length ? <p className="text-sm muted">Nobody is assigned yet.</p> : <ul className="divide-y">{now.map((a) => <li key={a.id} className="flex flex-wrap items-center gap-2 py-2 text-sm"><b data-no-translate>{a.user}</b>{a.role === "OWNER" || !w.rights.assign || !open ? <Badge tone={a.role === "OWNER" ? "accent" : "info"}>{ROLE[a.role]}</Badge> : <Select aria-label={`Role of ${a.user}`} className="h-8! w-44! py-0! text-xs" value={a.role} onChange={(e) => save(cur.map((c) => (c.userId === a.userId ? { ...c, role: e.target.value } : c)), "Role changed")}>{["COLLABORATOR", "BACKUP", "VIEWER"].map((x) => <option key={x} value={x}>{ROLE[x]}</option>)}</Select>}<span className="text-xs muted">since {fmtDateTime(a.assignedAt)}</span>{a.role !== "OWNER" && w.rights.assign && open && <Button size="sm" variant="ghost" className="ms-auto" onClick={() => save(cur.filter((c) => c.userId !== a.userId), "Removed from this bid")}>Remove</Button>}</li>)}</ul>}
        {w.rights.assign && open && <div className="mt-4 grid items-end gap-3 border-t pt-4 sm:grid-cols-[1fr_200px_auto]"><Field required label="Share with"><One options={(l?.people ?? []).filter((p) => !now.some((a) => a.userId === p.id)).map((p) => ({ value: p.id, label: p.name, hint: p.workspace }))} value={who} onChange={setWho} /></Field><Field label="Role"><Select value={role} onChange={(e) => setRole(e.target.value)}>{["COLLABORATOR", "BACKUP", "VIEWER"].map((x) => <option key={x} value={x}>{ROLE[x]}</option>)}</Select></Field><Button disabled={!who} loading={!!busy} onClick={() => save([...cur, { userId: who, role }], "Shared")}>Add</Button></div>}</div>
      <div className="card overflow-x-auto"><h3 className="p-5 pb-2 font-bold">Assignment history</h3><table className="tbl text-sm"><thead><tr><th>Person</th><th>Role</th><th>Assigned by</th><th>Assigned</th><th>Internal deadline</th><th>Priority</th><th>Ended</th></tr></thead><tbody>{w.assignments.map((a) => <tr key={a.id}><td data-no-translate>{a.user}</td><td>{ROLE[a.role]}</td><td data-no-translate>{a.assignedBy ?? "–"}</td><td className="whitespace-nowrap text-xs">{fmtDateTime(a.assignedAt)}</td><td className="whitespace-nowrap text-xs">{a.deadline ? fmtDateTime(a.deadline) : "–"}</td><td>{a.priority && <PriorityBadge p={a.priority} />}</td><td className="text-xs">{a.endedAt ? <>{fmtDateTime(a.endedAt)}<div className="muted" data-no-translate>{a.endReason}</div></> : <Badge tone="ok">Current</Badge>}</td></tr>)}</tbody></table>{!w.assignments.length && <p className="p-5 text-sm muted">No assignments yet.</p>}</div>
    </div>
  );
}

const plain = (v: unknown): string => (v === null || v === undefined || v === "" ? "empty" : Array.isArray(v) ? v.map(plain).join(", ") || "empty" : typeof v === "object" ? Object.entries(v as object).filter(([, x]) => x !== null && x !== "" && x !== undefined).map(([k, x]) => `${k} ${plain(x)}`).join(", ") || "empty" : /^\d{4}-\d\d-\d\dT/.test(String(v)) ? fmtDateTime(String(v)) : /^[A-Z][A-Z_]+$/.test(String(v)) ? words(String(v)) : String(v)).slice(0, 160);
const isId = (v: unknown) => /^[0-9a-f]{8}-[0-9a-f-]{27}$/.test(String(Array.isArray(v) ? v[0] : v));
const words = (k: string) => (/^[A-Z_]+$/.test(k) ? k : k.replace(/([A-Z])/g, " $1")).replace(/[._]/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
export function Trail({ id, w }: { id: string; w: Space }) {
  const { data } = useApi<{ id: string; action: string; by: string; role: string | null; at: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null }[]>(`/ops/rfqs/${id}/audit`);
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <div className="card p-5"><h3 className="mb-3 flex items-center gap-2 font-bold"><History className="size-4 text-(--accent)" />Status history</h3><ol className="space-y-3 border-s-2 border-(--border) ps-4">{w.stageHistory.map((h) => <li key={h.id} className="relative text-sm"><span className="absolute -start-[21px] top-1.5 size-2.5 rounded-full bg-(--accent)" />{h.from && <span className="muted">{h.from} → </span>}<b>{h.to}</b><div className="text-xs muted"><span data-no-translate>{h.by ?? "Automatic"}</span>, {fmtDateTime(h.at)}</div>{h.note && <div className="text-xs" data-no-translate>{h.note}</div>}</li>)}</ol></div>
      <div className="card p-5"><h3 className="mb-3 font-bold">Audit log</h3>{!data ? <Skeleton className="h-40" /> : <ul className="scroll-thin max-h-[640px] divide-y overflow-y-auto">{data.map((a) => <li key={a.id} className="py-2 text-sm"><div className="flex flex-wrap justify-between gap-2"><b>{words(a.action)}</b><span className="text-xs muted">{fmtDateTime(a.at)}</span></div><div className="text-xs muted"><span data-no-translate>{a.by}</span>{a.role && `, ${a.role}`}</div>{a.after && <ul className="mt-1 text-xs" data-no-translate>{Object.keys(a.after).slice(0, 8).filter((k) => JSON.stringify(a.before?.[k]) !== JSON.stringify(a.after?.[k]) && !isId(a.after?.[k]) && !isId(a.before?.[k])).map((k) => <li key={k}><span className="muted">{words(k)}:</span> {a.before && k in a.before && <><s className="opacity-60">{plain(a.before[k])}</s> → </>}{plain(a.after?.[k])}</li>)}</ul>}</li>)}</ul>}<p className="mt-3 text-xs muted">Entries cannot be changed or deleted.</p></div>
    </div>
  );
}

/** Assign or move one RFQ, with people ordered by how much work they carry. */
export function AssignDialog({ rfq, onClose, onDone }: { rfq: { id: string; title: string; priority?: string; assigneeId?: string | null; internalDeadline?: string | null; instructions?: string | null }; onClose: () => void; onDone: () => Promise<void> | void }) {
  const { data: me } = useMe(); const { data: l } = useLookups(); const toast = useToast(); const { data: s } = useApi<{ suggestions: { id: string; name: string; load: number; after: number; match: boolean; reasons: string[] }[] }>(canUse(me, "workload") ? `/ops/workload?rfqId=${rfq.id}` : null); const { data: ws } = useApi<{ id: string; name: string; type: string }[]>("/rfqs/assignable/targets");
  const [mode, setMode] = useState<"person" | "workspace">("person"); const [who, setWho] = useState(""); const [wsId, setWs] = useState(""); const [f, setF] = useState({ deadline: toLocal(rfq.internalDeadline), priority: rfq.priority ?? "NORMAL", instructions: rfq.instructions ?? "", reason: "" }); const [busy, setBusy] = useState(false); const moving = !!rfq.assigneeId;
  const save = async () => { setBusy(true); try { await post(`/rfqs/${rfq.id}/assign`, { ...(mode === "person" ? { assigneeId: who } : { workspaceId: wsId, assigneeId: null }), deadline: fromLocal(f.deadline) ?? undefined, priority: f.priority, instructions: f.instructions || undefined, reason: f.reason || undefined }); toast({ tone: "ok", text: mode === "person" ? `Assigned to ${l?.people.find((p) => p.id === who)?.name ?? "the person"}. They have been notified.` : "The team was notified. The first person to take it gets it." }); await onDone(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); setBusy(false); } };
  return (
    <Modal open wide onClose={onClose} title={moving ? "Reassign bid" : "Assign bid"} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={(mode === "person" ? !who : !wsId) || (moving && f.reason.trim().length < 3)} onClick={save}>{moving ? "Reassign" : "Assign"}</Button></>}>
      <div className="space-y-4"><p className="text-sm font-semibold" data-no-translate>{rfq.title}</p>
        <Tabs value={mode} onChange={setMode} tabs={[{ key: "person", label: "To a person" }, { key: "workspace", label: "To a team" }]} />
        {mode === "person" ? <><Field label="Person"><One options={(l?.people ?? []).filter((p) => p.id !== rfq.assigneeId).map((p) => ({ value: p.id, label: p.name, hint: p.workspace }))} value={who} onChange={setWho} /></Field>
          {!!s?.suggestions.length && <div><div className="mb-2 text-xs font-semibold muted">Suggested by workload and project category</div><div className="grid gap-2 sm:grid-cols-2">{s.suggestions.filter((x) => x.id !== rfq.assigneeId).slice(0, 4).map((x) => <button type="button" key={x.id} aria-pressed={who === x.id} onClick={() => setWho(x.id)} className={cx("rounded-xl border p-3 text-start text-sm transition hover:border-(--accent)", who === x.id && "border-(--accent) bg-(--surface-2)")}><span className="mb-1.5 flex justify-between"><b data-no-translate>{x.name}</b><span className="text-xs tabular-nums">{x.after}%</span></span><Bar percent={x.after} tone={LOAD_TONE[x.after > 100 ? "over" : x.after >= 75 ? "busy" : x.after >= 25 ? "balanced" : "light"]} /><span className="mt-1.5 block text-xs muted">{x.reasons.join(", ")}</span></button>)}</div></div>}</>
          : <Field label="Team" hint="Everyone in it sees the bid and the first person to take it becomes the owner"><Select value={wsId} onChange={(e) => setWs(e.target.value)}><option value="">Choose</option>{ws?.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Field>}
        <div className="grid gap-4 sm:grid-cols-2"><Field label="Internal deadline"><Input type="datetime-local" value={f.deadline} onChange={(e) => setF({ ...f, deadline: e.target.value })} /></Field><Field label="Priority"><Select value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}>{PRIORITY_OPTIONS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</Select></Field></div>
        <Field label="Instructions for the person"><Textarea className="min-h-16" value={f.instructions} onChange={(e) => setF({ ...f, instructions: e.target.value })} /></Field>{moving && <Field label="Reason for moving it" hint="Required"><Input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>}
      </div>
    </Modal>
  );
}
