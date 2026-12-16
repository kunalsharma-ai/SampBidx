"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "motion/react";
import { AlertTriangle, ArrowLeft, Inbox, Plus, Search, Send, Sparkles, UserCheck, Wand2 } from "lucide-react";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Skeleton, StatusBadge, Tabs, Textarea, errorText, useToast } from "@/components/ui";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { patch, post } from "@/lib/api";
import { cx, fmtDate, fmtDateTime, daysUntil, timeAgo } from "@/lib/format";
import { BID_CATEGORIES, countryByCode, type ExtractionResult } from "@sampbidx/core";

type RfqRow = { id: string; ref: string; title: string; status: string; priority: string; dueAt: string | null; createdAt: string; client: { id: string; name: string } | null; bidCount: number; assignee: { id: string; name: string } | null; workspace: { id: string; name: string; type: string } | null; duplicateOf: string | null };
type RfqDetail = RfqRow & { source: string; sourceText: string | null; extracted: Partial<ExtractionResult>; bids: { id: string; ref: string; title: string; status: string; category: string }[]; history: { action: string; actorEmail: string; at: string; details: Record<string, unknown> }[] };
type Target = { id: string; name: string; type: string; users: { id: string; name: string; title: string | null }[] };
const STATUSES = ["NEW", "IN_REVIEW", "ASSIGNED", "IN_PROGRESS", "QUOTED", "CLOSED", "NO_BID"];

function Due({ d }: { d: string | null }) {
  const n = daysUntil(d);
  if (n === null) return <span className="text-xs muted">No deadline</span>;
  return <span className={cx("text-xs font-semibold", n < 0 ? "text-(--bad)" : n <= 2 ? "text-(--warn)" : "muted")}>{n < 0 ? `${-n}d overdue` : n === 0 ? "Due today" : `Due in ${n}d`}</span>;
}

export function RfqList({ base, title = "RFQs", subtitle, mine }: { base: string; title?: string; subtitle?: string; mine?: boolean }) {
  const { data: me } = useMe();
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const { data, isLoading } = useApi<RfqRow[]>(`/rfqs?${new URLSearchParams({ ...(status ? { status } : {}), ...(q ? { q } : {}), ...(mine ? { mine: "true" } : {}) })}`);
  return (
    <div>
      <PageHeader title={title} subtitle={subtitle ?? "Requests for quotation in your scope, soonest deadline first."} actions={canUse(me, "rfqs", "edit") && <Link href={`${base}/rfqs/new`}><Button icon={<Plus className="size-4" />}>New RFQ</Button></Link>} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1.5">{["", ...STATUSES].map((s) => <button key={s} onClick={() => setStatus(s)} className={cx("rounded-full border px-3 py-1 text-xs font-semibold transition", status === s ? "border-transparent bg-[linear-gradient(135deg,var(--accent),var(--accent-2))] text-(--accent-ink)" : "bg-(--surface) muted hover:text-(--text)")}>{s ? s.replace("_", " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) : "All"}</button>)}</div>
        <div className="card ml-auto flex min-w-60 items-center gap-2 px-3 py-1.5"><Search className="size-4 muted" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search RFQs" className="flex-1 bg-transparent text-sm outline-none" aria-label="Search RFQs" /></div>
      </div>
      {isLoading && !data ? <div className="space-y-2">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-16" />)}</div> : !data?.length ? (
        <div className="card"><Empty icon={<Inbox className="size-7" />} title="No RFQs here" text="Paste a client's email and SampBidX pulls out sample size, LOI, IR, countries and deadline for you." action={canUse(me, "rfqs", "edit") && <Link href={`${base}/rfqs/new`}><Button>Add an RFQ</Button></Link>} /></div>
      ) : (
        <div className="space-y-2">
          {data.map((r, i) => (
            <motion.div key={r.id} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: Math.min(i, 12) * 0.025 }}>
              <Link href={`${base}/rfqs/${r.id}`} className="card flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 transition hover:-translate-y-px hover:shadow-lg">
                <span className={cx("h-9 w-1 rounded-full", r.priority === "URGENT" ? "bg-(--bad)" : r.priority === "HIGH" ? "bg-(--warn)" : "bg-(--border)")} />
                <div className="min-w-0 flex-1"><div className="truncate font-semibold">{r.title}</div><div className="text-xs muted"><span className="font-mono">{r.ref}</span> · {r.client?.name ?? "No client yet"}{r.duplicateOf ? " · possible duplicate" : ""}</div></div>
                <div className="hidden text-xs md:block">{r.assignee ? <span className="flex items-center gap-1"><UserCheck className="size-3.5 text-(--ok)" />{r.assignee.name}</span> : r.workspace ? r.workspace.name : <span className="muted">Unassigned</span>}</div>
                <Due d={r.dueAt} />
                <StatusBadge status={r.status} />
              </Link>
            </motion.div>
          ))}
        </div>
      )}
    </div>
  );
}

function Confidence({ c }: { c: string }) {
  return <Badge tone={c === "high" ? "ok" : c === "medium" ? "warn" : "bad"}>{c}</Badge>;
}

export function ExtractionView({ ex }: { ex: Partial<ExtractionResult> }) {
  const rows: { label: string; v?: { value: unknown; confidence: string; source: string } }[] = [
    { label: "Sample size", v: ex.sampleSize }, { label: "LOI (minutes)", v: ex.loiMinutes }, { label: "Incidence rate (%)", v: ex.incidenceRate },
    { label: "Audience", v: ex.audience }, { label: "Age", v: ex.ageRange }, { label: "Gender", v: ex.gender }, { label: "Category", v: ex.category }, { label: "Deadline", v: ex.deadline }, { label: "Budget", v: ex.budget },
  ];
  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-2">
        {rows.map((r) => (
          <div key={r.label} className={cx("rounded-xl border p-3", !r.v && "border-dashed opacity-70")}>
            <div className="flex items-center justify-between text-xs muted">{r.label}{r.v && <Confidence c={r.v.confidence} />}</div>
            <div className="mt-0.5 font-bold">{r.v ? String(r.v.value) : "Not found"}</div>
            {r.v && <div className="mt-1 line-clamp-2 text-[0.7rem] italic muted" title={r.v.source}>“{r.v.source}”</div>}
          </div>
        ))}
      </div>
      {!!ex.countries?.length && <div><div className="mb-1 text-xs font-semibold muted">Countries</div><div className="flex flex-wrap gap-1.5">{ex.countries.map((c) => <Badge key={c.value} tone="accent">{countryByCode(c.value)?.name ?? c.value}</Badge>)}</div></div>}
      {!!ex.methodologies?.length && <div><div className="mb-1 text-xs font-semibold muted">Methods</div><div className="flex flex-wrap gap-1.5">{ex.methodologies.map((c) => <Badge key={c.value}>{c.value}</Badge>)}</div></div>}
      {!!ex.conflicts?.length && <div className="rounded-xl border border-(--bad) p-3 text-sm"><div className="flex items-center gap-1.5 font-semibold text-(--bad)"><AlertTriangle className="size-4" />Conflicts to check</div><ul className="mt-1 list-disc pl-5">{ex.conflicts.map((c) => <li key={c}>{c}</li>)}</ul></div>}
      {!!ex.missing?.length && <p className="text-xs muted">Not in the text: {ex.missing.join(", ")}. Ask the client or fill these in on the bid.</p>}
      {ex.engine && <p className="text-[0.7rem] muted">Read by SampBidX’s built-in rules. Nothing leaves your workspace.</p>}
    </div>
  );
}

export function RfqNew({ base }: { base: string }) {
  const router = useRouter();
  const toast = useToast();
  const { data: clients } = useApi<{ id: string; name: string }[]>("/companies?kind=clients");
  const [f, setF] = useState({ title: "", clientId: "", priority: "NORMAL", dueAt: "", sourceText: "" });
  const [ex, setEx] = useState<ExtractionResult | null>(null);
  const [busy, setBusy] = useState<"x" | "s" | null>(null);
  const [dup, setDup] = useState<{ ref: string; title: string } | null>(null);
  async function extract() {
    setBusy("x");
    try { const r = await post<ExtractionResult>("/rfqs/extract", { text: f.sourceText }); setEx(r); if (!f.dueAt && r.deadline) { const d = new Date(r.deadline.value); if (!isNaN(+d)) setF((s) => ({ ...s, dueAt: d.toISOString().slice(0, 10) })); } }
    catch (e) { toast({ tone: "bad", text: errorText(e) }); }
    setBusy(null);
  }
  async function save(confirmDuplicate = false) {
    setBusy("s");
    try {
      const r = await post<{ id: string }>("/rfqs", { title: f.title, clientId: f.clientId || null, priority: f.priority, dueAt: f.dueAt || null, sourceText: f.sourceText || null, source: f.sourceText ? "PASTE" : "MANUAL", confirmDuplicate });
      toast({ tone: "ok", text: "RFQ saved" }); router.push(`${base}/rfqs/${r.id}`);
    } catch (e) {
      const d = (e as { body?: { duplicate?: { ref: string; title: string } } }).body?.duplicate;
      if (d) setDup(d); else toast({ tone: "bad", text: errorText(e) });
    }
    setBusy(null);
  }
  return (
    <div>
      <Link href={`${base}/rfqs`} className="mb-4 inline-flex items-center gap-1.5 text-sm muted hover:text-(--text)"><ArrowLeft className="size-4" />RFQs</Link>
      <PageHeader title="New RFQ" subtitle="Paste the client’s email or brief. SampBidX reads it and shows where each value came from." />
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="card space-y-4 p-5">
          <Field label="Title"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Gen pop tracker, 5 countries" /></Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Client"><Select value={f.clientId} onChange={(e) => setF({ ...f, clientId: e.target.value })}><option value="">Choose later</option>{clients?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
            <Field label="Priority"><Select value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}>{["LOW", "NORMAL", "HIGH", "URGENT"].map((p) => <option key={p} value={p}>{p.toLowerCase().replace(/^\w/, (c) => c.toUpperCase())}</option>)}</Select></Field>
            <Field label="Deadline"><Input type="date" value={f.dueAt} onChange={(e) => setF({ ...f, dueAt: e.target.value })} /></Field>
          </div>
          <Field label="Client’s request"><Textarea className="min-h-64 font-mono text-[0.8rem]" value={f.sourceText} onChange={(e) => { setEx(null); setF({ ...f, sourceText: e.target.value }); }} placeholder={"Hi team, please quote N=1000 completes in US, UK and DE.\nLOI 15 min, IR 30%, adults 18-65. Need costs by Friday."} /></Field>
          <div className="flex flex-wrap gap-2"><Button variant="soft" icon={<Wand2 className="size-4" />} disabled={f.sourceText.length < 10} loading={busy === "x"} onClick={extract}>Read the request</Button><Button icon={<Send className="size-4" />} disabled={f.title.length < 3} loading={busy === "s"} onClick={() => save()}>Save RFQ</Button></div>
        </div>
        <div className="card p-5">
          <div className="mb-3 flex items-center gap-2 font-bold"><Sparkles className="size-4 text-(--accent)" />What SampBidX found</div>
          {ex ? <ExtractionView ex={ex} /> : <p className="text-sm muted">Paste the request and choose “Read the request”. Values are saved with the RFQ and carried into the bid when you create it. Nothing is guessed: anything not in the text stays empty.</p>}
        </div>
      </div>
      <Modal open={!!dup} onClose={() => setDup(null)} title="This may be a duplicate" footer={<><Button variant="ghost" onClick={() => setDup(null)}>Go back</Button><Button onClick={() => { setDup(null); save(true); }}>Save anyway</Button></>}>
        <p className="text-sm">It looks like <b>{dup?.ref}</b> “{dup?.title}”. Save it only if it is a separate request.</p>
      </Modal>
    </div>
  );
}

export function RfqView({ base, id }: { base: string; id: string }) {
  const { data: me } = useMe();
  const { data: r, mutate } = useApi<RfqDetail>(`/rfqs/${id}`);
  const [assigning, setAssigning] = useState(false);
  const [creating, setCreating] = useState(false);
  const [tab, setTab] = useState<"details" | "source" | "history">("details");
  const toast = useToast();
  if (!r) return <div className="space-y-4"><Skeleton className="h-16" /><Skeleton className="h-80" /></div>;
  const canEdit = canUse(me, "rfqs", "edit");
  return (
    <div>
      <Link href={`${base}/rfqs`} className="mb-4 inline-flex items-center gap-1.5 text-sm muted hover:text-(--text)"><ArrowLeft className="size-4" />RFQs</Link>
      <PageHeader title={<>{r.title} <StatusBadge status={r.status} /></>} subtitle={<><span className="font-mono">{r.ref}</span> · {r.client?.name ?? "No client"} · received {fmtDate(r.createdAt)} · <Due d={r.dueAt} /></>}
        actions={<>
          {canUse(me, "rfq_assignment", "edit") && <Button variant="soft" icon={<UserCheck className="size-4" />} onClick={() => setAssigning(true)}>{r.assignee ? "Reassign" : "Assign"}</Button>}
          {canEdit && <Select aria-label="Change status" className="h-10! w-40" value={r.status} onChange={async (e) => { try { await patch(`/rfqs/${r.id}`, { status: e.target.value }); mutate(); } catch (er) { toast({ tone: "bad", text: errorText(er) }); } }}>{STATUSES.map((s) => <option key={s} value={s}>{s.replace("_", " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase())}</option>)}</Select>}
          {canUse(me, "bids", "edit") && <Button icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>Create bid</Button>}
        </>} />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <div className="card p-4"><div className="text-xs muted">Workspace</div><div className="font-bold">{r.workspace?.name ?? "Not assigned"}</div></div>
        <div className="card p-4"><div className="text-xs muted">Assigned to</div><div className="font-bold">{r.assignee?.name ?? "Nobody yet"}</div></div>
        <div className="card p-4"><div className="text-xs muted">Bids from this RFQ</div><div className="font-bold">{r.bids.length}</div></div>
      </div>
      <div className="mb-4"><Tabs value={tab} onChange={setTab} tabs={[{ key: "details", label: "Extracted details" }, { key: "source", label: "Original request" }, { key: "history", label: "History" }]} /></div>
      {tab === "details" && <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]"><div className="card p-5"><ExtractionView ex={r.extracted ?? {}} /></div>
        <div className="card p-5"><div className="mb-3 font-bold">Bids</div>{!r.bids.length ? <p className="text-sm muted">No bid yet. Create one and the details on the left are filled in for you.</p> : r.bids.map((b) => <Link key={b.id} href={`${base}/bids/${b.id}`} className="flex items-center gap-2 rounded-lg px-2 py-2 hover:bg-(--surface-2)"><span className="font-mono text-xs muted">{b.ref}</span><span className="flex-1 truncate text-sm">{b.title}</span><StatusBadge status={b.status} /></Link>)}</div></div>}
      {tab === "source" && <div className="card whitespace-pre-wrap p-5 font-mono text-sm">{r.sourceText || "This RFQ was entered by hand."}</div>}
      {tab === "history" && <div className="card divide-y">{r.history.map((h, i) => <div key={i} className="flex items-center gap-3 px-4 py-3 text-sm"><Badge>{h.action.replace("rfq.", "").replace(/_/g, " ")}</Badge><span className="muted">{h.actorEmail}</span><span className="ml-auto text-xs muted" title={fmtDateTime(h.at)}>{timeAgo(h.at)}</span></div>)}</div>}
      {assigning && <AssignModal rfq={r} onClose={() => setAssigning(false)} onDone={() => { setAssigning(false); mutate(); }} />}
      {creating && <NewBidModal base={base} rfq={r} onClose={() => setCreating(false)} />}
    </div>
  );
}

export function AssignModal({ rfq, onClose, onDone }: { rfq: { id: string; title: string; workspace: { id: string } | null; assignee: { id: string } | null }; onClose: () => void; onDone: () => void }) {
  const { data: targets } = useApi<Target[]>("/rfqs/assignable/targets");
  const [ws, setWs] = useState(rfq.workspace?.id ?? "");
  const [who, setWho] = useState(rfq.assignee?.id ?? "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const target = targets?.find((t) => t.id === ws);
  return (
    <Modal open onClose={onClose} title={`Assign “${rfq.title}”`} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={!ws} onClick={async () => { setBusy(true); try { await post(`/rfqs/${rfq.id}/assign`, { workspaceId: ws, assigneeId: who || null, note: note || undefined }); toast({ tone: "ok", text: "Assigned" }); onDone(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false); }}>Assign</Button></>}>
      <div className="space-y-4">
        <Field label="Workspace"><Select value={ws} onChange={(e) => { setWs(e.target.value); setWho(""); }}><option value="">Choose</option>{targets?.map((t) => <option key={t.id} value={t.id}>{t.type === "MANAGER" ? "Bid Manager" : "Bid Executive"} · {t.name} ({t.users.length})</option>)}</Select></Field>
        <Field label="Person (optional)"><Select value={who} onChange={(e) => setWho(e.target.value)} disabled={!target}><option value="">Anyone in the workspace</option>{target?.users.map((p) => <option key={p.id} value={p.id}>{p.name}{p.title ? ` · ${p.title}` : ""}</option>)}</Select></Field>
        <Field label="Note"><Textarea className="min-h-16" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

export function NewBidModal({ base, rfq, onClose }: { base: string; rfq?: { id: string; title: string; client: { id: string } | null; extracted?: Partial<ExtractionResult> }; onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const { data: clients } = useApi<{ id: string; name: string; currency: string }[]>("/companies?kind=clients");
  const cat = rfq?.extracted?.category?.value;
  const [f, setF] = useState({ title: rfq?.title ?? "", clientId: rfq?.client?.id ?? "", category: (cat ?? "quantitative") as string, industry: "", countries: "" });
  const [busy, setBusy] = useState(false);
  return (
    <Modal open onClose={onClose} title={rfq ? "Create bid from RFQ" : "New bid"} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={async () => {
      setBusy(true);
      try {
        const b = await post<{ id: string }>("/bids", { title: f.title, clientId: f.clientId, category: f.category, industry: f.industry || undefined, rfqId: rfq?.id, countries: f.countries.split(/[,\s]+/).filter(Boolean).map((c) => c.toUpperCase()) });
        router.push(`${base}/bids/${b.id}`);
      } catch (e) { toast({ tone: "bad", text: errorText(e) }); setBusy(false); }
    }}>Create bid</Button></>}>
      <div className="space-y-4">
        <Field label="Title"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label="Client">{clients && !clients.length ? <p className="text-sm muted">Add a client first in Clients.</p> : <Select value={f.clientId} onChange={(e) => setF({ ...f, clientId: e.target.value })}><option value="">Choose a client</option>{clients?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>}</Field>
        <Field label="Category"><Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{Object.entries(BID_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label="Industry"><Input value={f.industry} onChange={(e) => setF({ ...f, industry: e.target.value })} placeholder="FMCG, healthcare…" /></Field>
        <Field label="Countries" hint={rfq?.extracted?.countries?.length ? `Leave empty to use the ${rfq.extracted.countries.length} countries found in the RFQ` : "Country codes, e.g. US GB DE"}><Input value={f.countries} onChange={(e) => setF({ ...f, countries: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}
