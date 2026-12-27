"use client";
import { CurrencyOne } from "@/components/features/MasterPick";
import { useState } from "react";
import { CheckCircle2, Copy, FileSignature, Link2, Plus, RefreshCw, Send, ShieldOff, XCircle, FileText, CalendarDays, Paperclip } from "lucide-react";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Skeleton, Textarea, ToggleRow, errorText, useToast, DropZone, PickedFiles, FormSection } from "@/components/ui";
import { post, put } from "@/lib/api";
import { canDo, canUse, useApi, useMe } from "@/lib/hooks";
import { cx, fmtDate, fmtDateTime, fmtMoney, fmtRate, timeAgo, numLocale } from "@/lib/format";
import { isPassed } from "@sampbidx/core";
import { FeasibilityBadge, QuoteTotals, type Totals } from "./bids/totals";
import { uploadFiles, fileUrl, type UploadedFile } from "@/lib/upload";
import { RecordActions, WithArchive } from "./records";

const human = (s: string) => s.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
type PAction = { id: string; kind: string; name: string; email: string; note: string | null; createdAt: string; scope: { countries?: string[]; awardedValue?: string | null } };
type PLink = { id: string; kind: string; bidId: string | null; clientId: string; expiresAt: string; revokedAt: string | null; lastUsedAt: string | null; createdAt: string; url: string | null; actions: PAction[] };

const copy = async (t: string, toast: ReturnType<typeof useToast>) => { try { await navigator.clipboard.writeText(t); toast({ tone: "ok", text: "Link copied" }); } catch { toast({ tone: "info", text: t }); } };

/** Links that let a client view and decide on an approved quotation, and the actions they took. */
export function BidPortalPanel({ bidId, canEdit }: { bidId: string; canEdit: boolean }) {
  const { data, mutate } = useApi<PLink[]>(`/portal/links?bidId=${bidId}`);
  const [days, setDays] = useState(30);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  if (!data) return <Skeleton className="h-48" />;
  const live = data.filter((l) => !l.revokedAt && new Date(l.expiresAt) > new Date());
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_1.2fr]">
      <div className="card p-5">
        <div className="mb-1 flex items-center gap-2 font-bold"><Link2 className="size-4 text-(--accent)" />Client portal link</div>
        <p className="mb-4 text-sm muted">The client opens the approved quotation without an account, downloads the PDF, and can accept, accept some countries, reject, ask for a revision, give feedback or upload a PO. Only client-facing prices are shown. The client must confirm with an e-mail address that is on file as a contact.</p>
        {canEdit && <div className="flex flex-wrap items-end gap-2"><Field label="Valid for (days)"><Input type="number" min={1} max={90} className="w-28" value={days} onChange={(e) => setDays(Number(e.target.value))} /></Field>
          <Button loading={busy} icon={<Plus className="size-4" />} onClick={async () => { setBusy(true); try { const l = await post<{ url: string }>("/portal/links", { kind: "QUOTE", bidId, days }); await copy(l.url, toast); mutate(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false); }}>Create link</Button></div>}
        <div className="mt-5 space-y-2">
          {!data.length && <p className="text-sm muted">No links yet. A link can be created once the quotation is approved.</p>}
          {data.map((l) => {
            const expired = new Date(l.expiresAt) < new Date();
            return (
              <div key={l.id} className="rounded-xl border p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={l.revokedAt ? "neutral" : expired ? "warn" : "ok"}>{l.revokedAt ? "Revoked" : expired ? "Expired" : "Active"}</Badge>
                  <span className="muted">created {fmtDate(l.createdAt)} · expires {fmtDate(l.expiresAt)}{l.lastUsedAt ? ` · last opened ${timeAgo(l.lastUsedAt)}` : " · not opened yet"}</span>
                  <span className="ms-auto flex gap-1">
                    {l.url && <Button size="sm" variant="ghost" icon={<Copy className="size-4" />} onClick={() => copy(l.url!, toast)}>Copy</Button>}
                    {canEdit && !l.revokedAt && <Button size="sm" variant="ghost" icon={<ShieldOff className="size-4" />} onClick={async () => { try { await post(`/portal/links/${l.id}/revoke`); mutate(); toast({ tone: "ok", text: "Link revoked" }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } }}>Revoke</Button>}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
        {live.length > 1 && <p className="mt-3 text-xs muted">{live.length} links are active. Revoke the ones you no longer need.</p>}
      </div>
      <div className="card p-5">
        <div className="mb-3 font-bold">What the client did</div>
        {!data.some((l) => l.actions.length) ? <p className="text-sm muted">No client activity through the portal yet.</p> : (
          <ol className="space-y-3 border-l-2 border-(--border) pl-4">
            {data.flatMap((l) => l.actions).sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt)).map((a) => (
              <li key={a.id} className="relative text-sm"><span className={cx("absolute -left-[22px] top-1 size-3 rounded-full border-2 border-(--surface-solid)", a.kind === "REJECT" ? "bg-red-500" : ["ACCEPT", "PARTIAL", "PO_UPLOAD"].includes(a.kind) ? "bg-emerald-500" : "bg-(--accent)")} />
                <div className="font-semibold">{human(a.kind)} <span className="font-normal muted">by {a.name} ({a.email})</span></div>
                <div className="text-xs muted">{fmtDateTime(a.createdAt)}</div>
                {a.scope?.countries && <div className="mt-0.5 text-xs">Countries: {a.scope.countries.join(", ")}{a.scope.awardedValue ? ` · awarded ${a.scope.awardedValue}` : ""}</div>}
                {a.note && <div data-no-translate className="mt-1 whitespace-pre-wrap">{a.note}</div>}
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}

/** Link a client can use to submit new RFQs (for the client detail page). */
export function ClientRfqLink({ clientId }: { clientId: string }) {
  const { data: me } = useMe();
  const { data, mutate } = useApi<PLink[]>(canUse(me, "client_portal") ? `/portal/links?clientId=${clientId}` : null);
  const toast = useToast();
  if (!canUse(me, "client_portal")) return null;
  const live = data?.find((l) => !l.revokedAt && new Date(l.expiresAt) > new Date());
  return (
    <div className="card p-5">
      <div className="mb-1 font-bold">Request link</div>
      <p className="mb-3 text-sm muted">The client can send new requests through this link. Each one lands in Bids with the source “Client portal”.</p>
      {live ? <div className="flex flex-wrap items-center gap-2 text-sm"><Badge tone="ok">Active until {fmtDate(live.expiresAt)}</Badge>{live.url && <Button size="sm" variant="ghost" icon={<Copy className="size-4" />} onClick={() => copy(live.url!, toast)}>Copy link</Button>}{canUse(me, "client_portal", "edit") && <Button size="sm" variant="ghost" icon={<ShieldOff className="size-4" />} onClick={async () => { await post(`/portal/links/${live.id}/revoke`); mutate(); }}>Revoke</Button>}<span className="muted">{live.actions.length} submissions</span></div>
        : canUse(me, "client_portal", "edit") ? <Button size="sm" icon={<Plus className="size-4" />} onClick={async () => { try { const l = await post<{ url: string }>("/portal/links", { kind: "RFQ", clientId, days: 90 }); await copy(l.url, toast); mutate(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } }}>Create link</Button> : <p className="text-sm muted">No active link.</p>}
    </div>
  );
}

// ---------------------------------------------------------------- Change orders
type QLine = { id?: string; label: string; country?: string; quantity: string | number; unitCost?: string | number | null; method: string; value: string | number; [k: string]: unknown };
type CO = { id: string; number: number; title: string; reason: string; changes: string; status: string; deltaValue: string | null; syncStatus: string; requestedById: string; createdAt: string; clientDecision: string | null; history: { at: string; by: string; event: string; comment?: string }[]; pricingInput: { lines: QLine[]; discounts: unknown[]; charges: unknown[]; taxes: unknown[] } | null; pricingResult: { grandTotal: string; currency: string } | null; baseSnapshot: { awardedValue: string | null; result: { grandTotal: string } | null } };
const CO_TONE: Record<string, "ok" | "warn" | "bad" | "info" | "neutral"> = { DRAFT: "neutral", SUBMITTED: "warn", APPROVED: "info", REJECTED: "bad", CLIENT_ACCEPTED: "ok", CLIENT_REJECTED: "bad" };

export function ChangeOrdersPanel({ bidId, bidStatus, currency }: { bidId: string; bidStatus: string; currency: string }) {
  const { data: me } = useMe();
  const { data, mutate, error } = useApi<CO[]>(`/bids/${bidId}/change-orders`);
  const [creating, setCreating] = useState(false);
  const [pricing, setPricing] = useState<CO | null>(null);
  const toast = useToast();
  const edit = canDo(me, "change_orders", "edit");
  const awarded = ["won", "partially_won", "converted_to_project"].includes(bidStatus);
  const step = async (c: CO, s: string, body: object = {}) => { try { await post(`/change-orders/${c.id}/${s}`, body); mutate(); toast({ tone: "ok", text: "Updated" }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  if (error) return <Empty title="Change orders are not available" text={errorText(error)} />;
  if (!data) return <Skeleton className="h-48" />;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm muted">Changes to an awarded project, such as added countries, sample or scope, are priced against the last accepted version. The awarded value changes only when the client accepts.</p>
        {edit && awarded && <Button className="ms-auto" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>New change order</Button>}
      </div>
      {!awarded && <div className="rounded-xl border bg-(--surface-2) px-4 py-2.5 text-sm">Change orders open once the bid is won.</div>}
      {!data.length ? <Empty title="No change orders" text="When the client asks for a change after award, record it here." /> : data.map((c) => (
        <div key={c.id} className="card p-5">
          <div className="flex flex-wrap items-center gap-2"><span className="font-mono text-sm muted">CO-{c.number}</span><span className="font-bold">{c.title}</span><Badge tone={CO_TONE[c.status] ?? "neutral"}>{human(c.status)}</Badge>
            {c.status === "CLIENT_ACCEPTED" && <Badge tone={c.syncStatus === "PENDING_PUSH" ? "info" : "neutral"}>{c.syncStatus === "NOT_CONNECTED" ? "SAMPTREK not connected" : human(c.syncStatus)}</Badge>}
            <span className="ms-auto text-right text-sm"><div className="muted">Change in value</div><div className={cx("text-lg font-extrabold", Number(c.deltaValue) < 0 ? "text-red-600" : "text-emerald-600")}>{c.deltaValue ? `${Number(c.deltaValue) >= 0 ? "+" : ""}${fmtMoney(c.deltaValue, currency)}` : "—"}</div></span>
          </div>
          <div className="mt-3 grid gap-3 text-sm md:grid-cols-3">
            <div><div className="text-xs muted">Reason</div>{c.reason}</div>
            <div className="md:col-span-2"><div className="text-xs muted">What changes</div><div data-no-translate className="whitespace-pre-wrap">{c.changes}</div></div>
            <div><div className="text-xs muted">Previous total</div>{c.baseSnapshot.result ? fmtMoney(c.baseSnapshot.result.grandTotal, currency) : "—"}</div>
            <div><div className="text-xs muted">New total</div>{c.pricingResult ? fmtMoney(c.pricingResult.grandTotal, currency) : "—"}</div>
            <div><div className="text-xs muted">History</div>{c.history.slice(-3).map((h, i) => <div key={i} className="text-xs">{human(h.event)} · {h.by} · {timeAgo(h.at)}{h.comment ? `: ${h.comment}` : ""}</div>)}</div>
          </div>
          {edit && <div className="mt-4 flex flex-wrap gap-2">
            {c.status === "DRAFT" && <><Button size="sm" variant="ghost" onClick={() => setPricing(c)}>Edit pricing</Button><Button size="sm" icon={<Send className="size-4" />} onClick={() => step(c, "submit")}>Submit for approval</Button></>}
            {c.status === "SUBMITTED" && canUse(me, "approvals", "edit") && <><Button size="sm" icon={<CheckCircle2 className="size-4" />} onClick={() => step(c, "approve")}>Approve</Button><Button size="sm" variant="ghost" icon={<XCircle className="size-4" />} onClick={() => step(c, "reject")}>Reject</Button></>}
            {c.status === "APPROVED" && <><Button size="sm" icon={<CheckCircle2 className="size-4" />} onClick={() => step(c, "client", { decision: "ACCEPTED" })}>Client accepted</Button><Button size="sm" variant="ghost" onClick={() => step(c, "client", { decision: "REJECTED" })}>Client declined</Button></>}
          </div>}
        </div>
      ))}
      {creating && <NewChangeOrder bidId={bidId} onClose={() => setCreating(false)} onDone={() => { setCreating(false); mutate(); }} />}
      {pricing && <ChangePricing co={pricing} canCost={canUse(me, "view_costs")} currency={currency} onClose={() => setPricing(null)} onDone={() => { setPricing(null); mutate(); }} />}
    </div>
  );
}

function NewChangeOrder({ bidId, onClose, onDone }: { bidId: string; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ title: "", reason: "", changes: "" });
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  return (
    <Modal open onClose={onClose} title="New change order" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={async () => { setBusy(true); try { await post(`/bids/${bidId}/change-orders`, f); onDone(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false); }}>Create</Button></>}>
      <div className="space-y-4">
        <Field required label="Title"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Add Brazil, n=300" /></Field>
        <Field label="Reason"><Input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="Client request on 12 Dec call" /></Field>
        <Field label="What changes" hint="Countries, sample, LOI, deliverables or timeline."><Textarea value={f.changes} onChange={(e) => setF({ ...f, changes: e.target.value })} /></Field>
        <p className="text-xs muted">Pricing starts from the last accepted version. Edit the lines after creating it.</p>
      </div>
    </Modal>
  );
}

function ChangePricing({ co, canCost, currency, onClose, onDone }: { co: CO; canCost: boolean; currency: string; onClose: () => void; onDone: () => void }) {
  const [lines, setLines] = useState<QLine[]>(co.pricingInput?.lines ?? []);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const set = (i: number, p: Partial<QLine>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...p } : l)));
  return (
    <Modal wide open onClose={onClose} title={`Price change order CO-${co.number}`} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={async () => { setBusy(true); try { await put(`/change-orders/${co.id}/pricing`, { lines, discounts: co.pricingInput?.discounts ?? [], charges: co.pricingInput?.charges ?? [], taxes: co.pricingInput?.taxes ?? [] }); toast({ tone: "ok", text: "Repriced" }); onDone(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false); }}>Save and recalculate</Button></>}>
      <div className="overflow-x-auto">
        <table className="w-full text-sm"><thead><tr className="text-left text-xs muted"><th className="p-2">Line</th><th className="p-2">Country</th><th className="p-2">Quantity</th>{canCost && <th className="p-2">Unit cost</th>}<th className="p-2">Method</th><th className="p-2">Value</th><th /></tr></thead>
          <tbody>{lines.map((l, i) => (
            <tr key={i} className="border-t">
              <td className="p-1"><Input value={l.label} onChange={(e) => set(i, { label: e.target.value })} /></td>
              <td className="p-1"><Input className="w-20" maxLength={2} value={l.country ?? ""} onChange={(e) => set(i, { country: e.target.value.toUpperCase() || undefined })} /></td>
              <td className="p-1"><Input className="w-24" inputMode="decimal" value={String(l.quantity)} onChange={(e) => set(i, { quantity: e.target.value })} /></td>
              {canCost && <td className="p-1"><Input className="w-28" inputMode="decimal" value={String(l.unitCost ?? "")} onChange={(e) => set(i, { unitCost: e.target.value || null })} /></td>}
              <td className="p-1"><Select className="w-36" value={l.method} onChange={(e) => set(i, { method: e.target.value })}><option value="markup">Markup %</option><option value="margin">Margin %</option><option value="fixed_profit">Fixed profit</option><option value="manual">Manual price</option></Select></td>
              <td className="p-1"><Input className="w-28" inputMode="decimal" value={String(l.value)} onChange={(e) => set(i, { value: e.target.value })} /></td>
              <td className="p-1"><Button size="sm" variant="ghost" aria-label="Remove" icon={<XCircle className="size-4" />} onClick={() => setLines(lines.filter((_, j) => j !== i))} /></td>
            </tr>))}</tbody></table>
      </div>
      <Button className="mt-3" size="sm" variant="ghost" icon={<Plus className="size-4" />} onClick={() => setLines([...lines, { label: "New line", quantity: 1, method: "manual", value: 0, unitCost: null, component: "quantitative" }])}>Add line</Button>
      {!canCost && <p className="mt-2 text-xs muted">Costs are kept as they are; you cannot see or change them.</p>}
      <p className="mt-2 text-xs muted">Amounts in {currency}.</p>
    </Modal>
  );
}

// ---------------------------------------------------------------- Contracts
type Ctr = { id: string; ref: string; type: string; title: string; companyId: string | null; company: { id: string; name: string; type: string } | null; startDate: string | null; endDate: string | null; renewalDate: string | null; autoRenew: boolean; value: string | null; currency: string | null; terms: string | null; pricingNotes: string | null; status: string; state: string; version: number; versions: { version: number; at: string }[]; confidential: boolean; ownerId: string; acceptedName: string | null; acceptedAt: string | null; attachmentIds: string[]; files: UploadedFile[] };
const C_TONE: Record<string, "ok" | "warn" | "bad" | "info" | "neutral"> = { DRAFT: "neutral", PENDING_APPROVAL: "warn", ACTIVE: "ok", EXPIRING: "warn", EXPIRED: "bad", TERMINATED: "bad", PENDING_CLIENT: "info" };

export function ContractsCenter() {
  const { data: me } = useMe();
  const [type, setType] = useState("");
  const { data, mutate } = useApi<{ rows: Ctr[]; types: Record<string, string> }>(`/contracts${type ? `?type=${type}` : ""}`);
  const [open, setOpen] = useState<Ctr | "new" | null>(null);
  const toast = useToast();
  const edit = canDo(me, "contracts", "edit"), full = canUse(me, "contracts", "full");
  const step = async (c: Ctr, s: string) => { try { const r = await post<{ url?: string }>(`/contracts/${c.id}/${s}`, {}); if (r.url) await copy(r.url, toast); else toast({ tone: "ok", text: "Updated" }); mutate(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  const rows = data?.rows ?? [];
  const counts = { active: rows.filter((r) => r.state === "ACTIVE").length, expiring: rows.filter((r) => r.state === "EXPIRING").length, pending: rows.filter((r) => ["DRAFT", "PENDING_APPROVAL"].includes(r.status)).length };
  return (
    <div>
      <PageHeader title="Contracts" subtitle="Master service agreements, NDAs, vendor agreements and rate contracts, with versions, approvals, client acceptance and expiry alerts." actions={edit && <Button icon={<Plus className="size-4" />} onClick={() => setOpen("new")}>New contract</Button>} />
      <WithArchive kind="contract" onChanged={() => mutate()}>
      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <div className="card p-4"><div className="text-xs muted">Active</div><div className="text-2xl font-extrabold">{counts.active}</div></div>
        <div className="card p-4"><div className="text-xs muted">Expiring within 30 days</div><div className="text-2xl font-extrabold text-amber-600">{counts.expiring}</div></div>
        <div className="card p-4"><div className="text-xs muted">Draft or awaiting approval</div><div className="text-2xl font-extrabold">{counts.pending}</div></div>
      </div>
      <div className="mb-3"><Select className="w-64" value={type} onChange={(e) => setType(e.target.value)}><option value="">All types</option>{Object.entries(data?.types ?? {}).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></div>
      {!data ? <Skeleton className="h-64" /> : !rows.length ? <Empty icon={<FileSignature className="size-6" />} title="No contracts yet" text="Add your MSAs, NDAs and vendor agreements to track renewals and acceptance." /> : (
        <div className="card overflow-x-auto"><table className="w-full text-sm">
          <thead><tr className="text-left text-xs muted"><th className="p-3">Contract</th><th className="p-3">Party</th><th className="p-3">Term</th><th className="p-3">Value</th><th className="p-3">Status</th><th className="p-3">Acceptance</th><th className="p-3" /></tr></thead>
          <tbody>{rows.map((c) => (
            <tr key={c.id} className="border-t align-top">
              <td className="p-3"><button className="text-left font-semibold hover:underline" onClick={() => setOpen(c)}>{c.title}</button><div className="text-xs muted"><span className="font-mono">{c.ref}</span> · {data.types[c.type] ?? c.type} · v{c.version}{c.confidential ? " · confidential" : ""}</div></td>
              <td className="p-3">{c.company?.name ?? "—"}</td>
              <td className="p-3">{fmtDate(c.startDate)} – {fmtDate(c.endDate)}{c.autoRenew && <div className="text-xs muted"><RefreshCw className="mr-1 inline size-3" />auto-renews</div>}</td>
              <td className="p-3">{c.value ? fmtMoney(c.value, c.currency ?? "USD") : "—"}</td>
              <td className="p-3"><Badge tone={C_TONE[c.state] ?? C_TONE[c.status] ?? "neutral"}>{human(c.state === "EXPIRING" ? "EXPIRING" : c.status)}</Badge></td>
              <td className="p-3 text-xs">{c.acceptedAt ? <>{c.acceptedName}<div className="muted">{fmtDateTime(c.acceptedAt)}</div></> : <span className="muted">Not accepted</span>}</td>
              <td className="p-3"><div className="flex flex-wrap justify-end gap-1">
                {edit && c.status === "DRAFT" && <Button size="sm" variant="ghost" onClick={() => step(c, "submit")}>Submit</Button>}
                {full && c.status === "PENDING_APPROVAL" && <Button size="sm" onClick={() => step(c, "approve")}>Approve</Button>}
                {edit && c.status === "ACTIVE" && c.companyId && !c.acceptedAt && <Button size="sm" variant="ghost" icon={<Link2 className="size-4" />} onClick={() => step(c, "acceptance-link")}>Acceptance link</Button>}
                {full && c.status === "ACTIVE" && <Button size="sm" variant="ghost" onClick={() => step(c, "terminate")}>Terminate</Button>}
                <RecordActions compact size="sm" kind="contract" id={c.id} archived={false} onDone={() => mutate()} />
              </div></td>
            </tr>))}</tbody>
        </table></div>
      )}
      </WithArchive>
      {open && <ContractModal c={open === "new" ? null : open} types={data?.types ?? {}} canEdit={edit} onClose={() => setOpen(null)} onDone={() => { setOpen(null); mutate(); }} />}
    </div>
  );
}

function ContractModal({ c, types, canEdit, onClose, onDone }: { c: Ctr | null; types: Record<string, string>; canEdit: boolean; onClose: () => void; onDone: () => void }) {
  const { data: clients } = useApi<{ id: string; name: string }[]>("/companies?kind=clients");
  const { data: vendors } = useApi<{ id: string; name: string }[]>("/companies?kind=vendors");
  const [f, setF] = useState({ type: c?.type ?? Object.keys(types)[0] ?? "MSA", title: c?.title ?? "", companyId: c?.companyId ?? "", startDate: c?.startDate?.slice(0, 10) ?? "", endDate: c?.endDate?.slice(0, 10) ?? "", renewalDate: c?.renewalDate?.slice(0, 10) ?? "", autoRenew: c?.autoRenew ?? false, value: c?.value ?? "", currency: c?.currency ?? "USD", terms: c?.terms ?? "", pricingNotes: c?.pricingNotes ?? "", confidential: c?.confidential ?? false });
  const [files, setFiles] = useState<UploadedFile[]>(c?.files ?? []);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const material = c && (c.status === "ACTIVE" || !!c.acceptedAt);
  const save = async () => {
    setBusy(true);
    const body = { ...f, companyId: f.companyId || null, startDate: f.startDate || null, endDate: f.endDate || null, renewalDate: f.renewalDate || null, value: f.value || null, currency: f.value ? f.currency : null, terms: f.terms || null, pricingNotes: f.pricingNotes || null, attachmentIds: files.map((x) => x.id) };
    try { if (c) await put(`/contracts/${c.id}`, body); else await post("/contracts", body); onDone(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
    setBusy(false);
  };
  return (
    <Modal wide open onClose={onClose} title={c ? `${c.ref} · v${c.version}` : "New contract"} footer={<><Button variant="ghost" onClick={onClose}>Close</Button>{canEdit && <Button loading={busy} onClick={save}>{c ? "Save" : "Create"}</Button>}</>}>
      {material && <div className="mb-4 rounded-xl border bg-(--surface-2) px-4 py-2.5 text-sm">This contract is active or accepted. Saving creates version {c!.version + 1}, which needs approval and acceptance again.</div>}
      <div className="space-y-4"><FormSection title="Contract" icon={FileText} tone="company" cols={2}>
        <Field label="Type"><Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{Object.entries(types).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field required label="Title"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label="Party"><Select value={f.companyId} onChange={(e) => setF({ ...f, companyId: e.target.value })}><option value="">None</option><optgroup label="Clients">{clients?.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup><optgroup label="Vendors">{vendors?.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup></Select></Field>
        <div className="grid grid-cols-[minmax(0,1fr)_8rem] gap-2"><Field label="Value"><Input inputMode="decimal" value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} /></Field><Field label="Currency"><CurrencyOne value={f.currency} onChange={(v) => setF({ ...f, currency: v })} /></Field></div>
        </FormSection><FormSection title="Dates" icon={CalendarDays} tone="time" cols={2}>
        <Field label="Start date"><Input type="date" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} /></Field>
        <Field label="End date"><Input type="date" value={f.endDate} onChange={(e) => setF({ ...f, endDate: e.target.value })} /></Field>
        <Field label="Renewal reminder date"><Input type="date" value={f.renewalDate} onChange={(e) => setF({ ...f, renewalDate: e.target.value })} /></Field>
        <div className="flex flex-col justify-end gap-2"><ToggleRow checked={f.autoRenew} onChange={(v) => setF({ ...f, autoRenew: v })} label="Renew automatically for the same term" /><ToggleRow checked={f.confidential} onChange={(v) => setF({ ...f, confidential: v })} label="Confidential (owner and full-access users only)" /></div>
        </FormSection><FormSection title="Terms and files" icon={Paperclip} tone="text" cols={2}>
        <Field className="md:col-span-2" label="Terms"><Textarea className="min-h-32" value={f.terms} onChange={(e) => setF({ ...f, terms: e.target.value })} /></Field>
        <Field className="md:col-span-2" label="Pricing rules" hint="Rates, discounts or caps agreed in this contract."><Textarea className="min-h-16" value={f.pricingNotes} onChange={(e) => setF({ ...f, pricingNotes: e.target.value })} /></Field>
        <Field className="md:col-span-2" label="Signed copies and attachments">
          <div className="flex flex-wrap items-center gap-2">{files.map((x) => <span key={x.id} className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs"><a href={fileUrl(x.id)} className="hover:underline">{x.name}</a>{canEdit && <button aria-label="Remove" onClick={() => setFiles(files.filter((y) => y.id !== x.id))}><XCircle className="size-3.5" /></button>}</span>)}
            </div>{canEdit && <DropZone small multiple className="mt-2" label="Signed copies and attachments" title="Drop files here, or click to choose" text="Up to 8 MB each" onFiles={async (l) => { try { setFiles([...files, ...(await uploadFiles(l, "contract"))]); } catch (er) { toast({ tone: "bad", text: errorText(er) }); } }} />}
        </Field>
      </FormSection></div>
      {c && c.versions.length > 0 && <div className="mt-4 text-xs muted">Earlier versions: {c.versions.map((v) => `v${v.version} (${fmtDate(v.at)})`).join(", ")}</div>}
    </Modal>
  );
}

// ---------------------------------------------------------------- Public client portal
type PortalView = {
  kind: "QUOTE" | "RFQ" | "CONTRACT"; company: { name: string; logoUrl: string | null }; client: string; expiresAt: string;
  history: { kind: string; name: string; note: string | null; at: string }[];
  quote?: { ref: string; title: string; status: string; validUntil: string | null; expired: boolean; countries: { code: string; name: string }[]; pricing: (Totals & { lines: { label: string; country?: string; quantity: string; unitPrice: string; lineTotal: string; feasibility?: string }[] }) | null; pdf: boolean; documentRef: string | null };
  project?: { projectStatus: string; progressStatus: string; updatedAt: string } | null; canDecide?: boolean;
  contract?: { ref: string; type: string; title: string; terms: string | null; startDate: string | null; endDate: string | null; value: string | null; currency: string | null; version: number; acceptedAt: string | null; acceptedName: string | null; canAccept: boolean };
};
const toB64 = (f: File) => new Promise<{ name: string; mime: string; dataBase64: string }>((res, rej) => { const r = new FileReader(); r.onload = () => res({ name: f.name, mime: f.type || "application/octet-stream", dataBase64: String(r.result).split(",")[1] ?? "" }); r.onerror = () => rej(r.error); r.readAsDataURL(f); });

export function ClientPortal({ token }: { token: string }) {
  const { data, error, mutate } = useApi<PortalView>(`/public/portal/${token}`, { revalidateOnFocus: false });
  const [who, setWho] = useState({ name: "", email: "" });
  const [act, setAct] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [agree, setAgree] = useState(false);
  const [countries, setCountries] = useState<string[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [rfq, setRfq] = useState({ title: "", details: "", dueAt: "" });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const toast = useToast();
  const base = `/public/portal/${token}`;
  const submit = async (path: string, body: object, ok: string) => {
    setBusy(true);
    try { const enc = await Promise.all(files.map(toB64)); await post(path, { ...who, ...body, files: enc }); setDone(ok); setAct(null); setNote(""); setFiles([]); mutate(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
    setBusy(false);
  };
  if (error) return <Shell><Empty title="This link is not available" text="It may have expired or been withdrawn. Please ask your account contact for a new one." /></Shell>;
  if (!data) return <Shell><Skeleton className="h-96" /></Shell>;
  const q = data.quote, c = data.contract;
  const ACTS: Record<string, string> = { ACCEPT: "Accept quotation", PARTIAL: "Accept some countries", REJECT: "Decline", REVISION: "Ask for a revision", FEEDBACK: "Send feedback", PO_UPLOAD: "Upload purchase order" };
  const identity = <div className="grid gap-3 sm:grid-cols-2"><Field label="Your name"><Input value={who.name} onChange={(e) => setWho({ ...who, name: e.target.value })} /></Field><Field label="Your work e-mail" hint="Must be the address your account team has on file."><Input type="email" value={who.email} onChange={(e) => setWho({ ...who, email: e.target.value })} /></Field></div>;
  const fileInput = (n: number) => <Field label="Attachments" hint={`Up to ${n} files, 8 MB each.`}><DropZone small multiple label="Attachments" title="Drop files here, or click to choose" onFiles={(l) => setFiles([...files, ...l].slice(0, n))} /><PickedFiles files={files} onRemove={(i) => setFiles(files.filter((_, k) => k !== i))} /></Field>;
  return (
    <Shell head={<div className="flex items-center gap-3">{data.company.logoUrl ? <img src={data.company.logoUrl} alt="" className="h-10 w-auto" /> : <img src="/brand/sampbidx-icon.svg" alt="" className="size-10" />}<div><div className="text-lg font-semibold">{data.company.name}</div><div className="text-sm muted">Client portal · {data.client}</div></div></div>}>
      {done && <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"><CheckCircle2 className="mr-2 inline size-4" />{done}</div>}
      {q && (
        <div className="card p-6">
          <div className="flex flex-wrap items-start gap-3"><div><div className="text-xs muted font-mono">{q.ref}</div><h1 className="text-2xl font-bold">{q.title}</h1><div className="mt-1 text-sm muted">{q.countries.map((x) => x.name).join(", ")}{q.validUntil ? ` · valid until ${fmtDate(q.validUntil)}` : ""}</div></div>
            <div className="ms-auto flex flex-col items-end gap-2"><Badge tone={q.expired ? "bad" : q.status === "awaiting_your_decision" ? "info" : ["won", "partially_won", "converted_to_project"].includes(q.status) ? "ok" : "neutral"}>{q.expired ? "Expired" : human(q.status)}</Badge>{q.pdf && <a className="text-sm font-semibold text-(--accent) hover:underline" href={`/api${base}/pdf`}>Download PDF{q.documentRef ? ` (${q.documentRef})` : ""}</a>}</div></div>
          {q.pricing ? (
            <div className="mt-5 overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs muted"><th className="p-2">Item</th><th className="p-2">Country</th><th className="p-2 text-right">Quantity</th><th className="p-2 text-right">Unit price</th><th className="p-2 text-right">Total</th></tr></thead>
              <tbody>{q.pricing.lines.map((l, i) => <tr key={i} className="border-t"><td className="p-2">{l.label} <FeasibilityBadge value={l.feasibility} /></td><td className="p-2">{l.country ?? ""}</td><td className="p-2 text-right">{Number(l.quantity).toLocaleString(numLocale())}</td><td className="p-2 text-right">{fmtRate(l.unitPrice, q.pricing!.currency)}</td><td className="p-2 text-right">{fmtMoney(l.lineTotal, q.pricing!.currency)}</td></tr>)}</tbody>
            </table><QuoteTotals q={q.pricing} className="ms-auto mt-4 w-80 max-w-full px-2" /></div>
          ) : <p className="mt-4 text-sm muted">This quotation is being updated. Your contact will share the new version.</p>}
          {data.project && <div className="mt-5 rounded-xl border p-4 text-sm"><div className="font-semibold">Project status</div>{human(data.project.projectStatus)} · {human(data.project.progressStatus)} <span className="muted">(updated {fmtDate(data.project.updatedAt)})</span></div>}
          <div className="mt-6 flex flex-wrap gap-2">{Object.entries(ACTS).filter(([k]) => data.canDecide || !["ACCEPT", "PARTIAL", "REJECT"].includes(k)).map(([k, v]) => <Button key={k} variant={act === k ? "primary" : "ghost"} onClick={() => { setAct(k); setAgree(false); setDone(null); }}>{v}</Button>)}</div>
          {act && (
            <div className="mt-5 space-y-4 rounded-xl border p-4">
              {identity}
              {act === "PARTIAL" && <Field label="Countries you approve"><div className="flex flex-wrap gap-2">{q.countries.filter((x) => !q.pricing?.lines.some((l) => l.country === x.code && isPassed(l.feasibility))).map((x) => <label key={x.code} className={cx("cursor-pointer rounded-lg border px-3 py-1.5 text-sm", countries.includes(x.code) && "border-(--accent) bg-(--surface-2)")}><input type="checkbox" className="mr-1.5" checked={countries.includes(x.code)} onChange={(e) => setCountries(e.target.checked ? [...countries, x.code] : countries.filter((y) => y !== x.code))} />{x.name}</label>)}</div></Field>}
              <Field label={act === "REJECT" ? "Reason (optional)" : act === "REVISION" ? "What should change?" : "Message"}><Textarea value={note} onChange={(e) => setNote(e.target.value)} /></Field>
              {["ACCEPT", "PARTIAL", "PO_UPLOAD", "FEEDBACK", "REVISION"].includes(act) && fileInput(3)}
              {["ACCEPT", "PARTIAL"].includes(act) && <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={agree} onChange={(e) => setAgree(e.target.checked)} />I confirm that I am authorised to accept this quotation and its terms on behalf of {data.client}.</label>}
              <Button loading={busy} onClick={() => submit(`${base}/action`, { kind: act, note: note || undefined, agree, countries: act === "PARTIAL" ? countries : undefined }, act === "ACCEPT" || act === "PARTIAL" ? "Thank you. Your acceptance has been recorded and the team has been notified." : "Thank you. The team has been notified.")}>Submit</Button>
            </div>
          )}
        </div>
      )}
      {c && (
        <div className="card p-6">
          <div className="text-xs muted font-mono">{c.ref} · version {c.version}</div><h1 className="text-2xl font-bold">{c.title}</h1><div className="mt-1 text-sm muted">{c.type}{c.startDate ? ` · ${fmtDate(c.startDate)} – ${fmtDate(c.endDate)}` : ""}{c.value ? ` · ${fmtMoney(c.value, c.currency ?? "USD")}` : ""}</div>
          {c.terms && <div data-no-translate className="mt-4 max-h-96 overflow-y-auto whitespace-pre-wrap rounded-xl border bg-(--surface-2) p-4 text-sm">{c.terms}</div>}
          {c.acceptedAt ? <div className="mt-4 text-sm"><CheckCircle2 className="mr-1 inline size-4 text-emerald-600" />Accepted by {c.acceptedName} on {fmtDateTime(c.acceptedAt)}.</div> : c.canAccept ? (
            <div className="mt-5 space-y-4">{identity}<label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={agree} onChange={(e) => setAgree(e.target.checked)} />I have read this agreement and accept it on behalf of {data.client}.</label>
              <Button loading={busy} onClick={() => submit(`${base}/action`, { kind: "ACCEPT_CONTRACT", agree }, "Thank you. Your acceptance has been recorded.")}>Accept agreement</Button></div>
          ) : <p className="mt-4 text-sm muted">This agreement is not open for acceptance.</p>}
        </div>
      )}
      {data.kind === "RFQ" && (
        <div className="card p-6"><h1 className="text-2xl font-bold">Send a new request</h1><p className="mb-4 text-sm muted">Describe your study. The team receives it right away.</p>
          <div className="space-y-4">{identity}
            <Field label="Project title"><Input value={rfq.title} onChange={(e) => setRfq({ ...rfq, title: e.target.value })} /></Field>
            <Field label="Details" hint="Countries, sample size, audience, LOI, incidence, deliverables and timing."><Textarea className="min-h-40" value={rfq.details} onChange={(e) => setRfq({ ...rfq, details: e.target.value })} /></Field>
            <Field label="Quote needed by"><Input type="date" value={rfq.dueAt} onChange={(e) => setRfq({ ...rfq, dueAt: e.target.value })} /></Field>
            {fileInput(5)}
            <Button loading={busy} onClick={() => submit(`${base}/rfq`, { ...rfq, dueAt: rfq.dueAt || undefined }, "Thank you. Your request has been received.")}>Send request</Button>
          </div></div>
      )}
      {data.history.length > 0 && <div className="card p-5"><div className="mb-2 font-semibold">Your activity on this link</div>{data.history.map((h, i) => <div key={i} className="border-t py-2 text-sm first:border-0">{human(h.kind)} by {h.name} · <span className="muted">{fmtDateTime(h.at)}</span>{h.note && <div className="muted">{h.note}</div>}</div>)}</div>}
      <p className="text-center text-xs muted">Link valid until {fmtDate(data.expiresAt)}. Powered by SampBidX.</p>
    </Shell>
  );
}

function Shell({ children, head }: { children: React.ReactNode; head?: React.ReactNode }) {
  return <div className="ws-public mode-light min-h-screen bg-[var(--bg)] text-[var(--ink)]"><div className="mx-auto max-w-4xl space-y-6 px-4 py-8">{head && <header>{head}</header>}{children}</div></div>;
}


