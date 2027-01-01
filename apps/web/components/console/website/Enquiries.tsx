"use client";
import { useEffect, useState } from "react";
import { Download, Inbox, Mail, MailWarning, Paperclip, Search, Trash2 } from "lucide-react";
import { COUNTRIES } from "@sampbidx/core";
import { Badge, Button, Empty, Input, Modal, Select, Skeleton, Textarea, errorText, useToast } from "@/components/ui";
import { del, patch, post } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { cx, fmtDateTime } from "@/lib/format";
import { fileUrl, fmtSize } from "@/lib/upload";
import { SITE_API, type Enquiry, type EnquiryState } from "./types";

export const STATE: Record<EnquiryState, [string, "accent" | "info" | "ok" | "neutral"]> = { NEW: ["New", "accent"], OPEN: ["In progress", "info"], DONE: ["Answered", "ok"], SPAM: ["Spam", "neutral"] };
const KIND: Record<string, string> = { SUPPORT: "Support", DEMO: "Demo request", SALES: "Sales" };

export function Enquiries({ first, refresh }: { first?: string | null; refresh: () => void }) {
  const [q, setQ] = useState(""), [find, setFind] = useState(""), [status, setStatus] = useState("ALL"), [kind, setKind] = useState(""), [page, setPage] = useState(1), [open, setOpen] = useState<string | null>(first ?? null);
  useEffect(() => { const t = setTimeout(() => { setFind(q); setPage(1); }, 300); return () => clearTimeout(t); }, [q]);
  const query = new URLSearchParams({ status, kind, q: find }).toString(), { data, mutate, isLoading } = useApi<{ total: number; size: number; items: Enquiry[] }>(`${SITE_API}/enquiries?${query}&page=${page}`);
  const cur = data?.items.find((e) => e.id === open) ?? null, pages = Math.max(1, Math.ceil((data?.total ?? 0) / (data?.size ?? 25))), again = async () => { await mutate(); refresh(); };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-0 flex-1 basis-64"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 muted" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, e-mail, subject or number" aria-label="Search enquiries" className="pl-9!" /></div>
        <div className="w-44"><Select aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="ALL">All except spam</option>{Object.entries(STATE).map(([k, [n]]) => <option key={k} value={k}>{n}</option>)}</Select></div>
        <div className="w-44"><Select aria-label="Kind" value={kind} onChange={(e) => { setKind(e.target.value); setPage(1); }}><option value="">Every kind</option>{Object.entries(KIND).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</Select></div>
        <a className="inline-flex h-10 items-center gap-2 rounded-(--radius-sm) border px-4 text-sm font-semibold hover:border-(--accent)" href={`/api${SITE_API}/enquiries/export?${query}`}><Download className="size-4" />Excel (CSV)</a>
      </div>
      {isLoading && !data ? <Skeleton className="h-72" /> : !data?.items.length ? <div className="card"><Empty icon={<Inbox className="size-7" />} title={find || kind || status !== "ALL" ? "Nothing found" : "No enquiries yet"} text="Questions, demo requests and sales requests from the website arrive here and at your support address." /></div> : (
        <ul className="card divide-y overflow-hidden">{data.items.map((e) => (
          <li key={e.id}><button type="button" onClick={() => setOpen(e.id)} className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-left transition hover:bg-(--surface-2)/60">
            <span className="w-24 shrink-0 text-xs font-semibold tabular-nums muted">{e.ref}</span>
            <span className="min-w-0 flex-1 basis-56"><span className={cx("block truncate", e.status === "NEW" && "font-bold")} data-no-translate>{e.subject}</span><span className="block truncate text-xs muted" data-no-translate>{e.name}, {e.email}{e.company && `, ${e.company}`}</span></span>
            {e.files.length > 0 && <Paperclip className="size-4 muted" aria-label="With files" />}{e.mailProblem && e.status !== "SPAM" && <MailWarning className="size-4 text-(--warn)" aria-label="Not sent by e-mail" />}
            <Badge>{KIND[e.kind] ?? e.kind}</Badge><Badge tone={STATE[e.status][1]}>{STATE[e.status][0]}</Badge><span className="w-36 text-right text-xs muted">{fmtDateTime(e.createdAt)}</span>
          </button></li>))}
        </ul>
      )}
      {pages > 1 && <div className="flex items-center justify-center gap-3 text-sm"><Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Back</Button><span>{page} / {pages}</span><Button size="sm" variant="outline" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</Button></div>}
      {cur && <One key={cur.id} e={cur} onClose={() => setOpen(null)} again={again} />}
    </div>
  );
}

function One({ e, onClose, again }: { e: Enquiry; onClose: () => void; again: () => Promise<void> }) {
  const toast = useToast(), [note, setNote] = useState(e.note), [busy, setBusy] = useState(""), [sure, setSure] = useState(false), at = `${SITE_API}/enquiries/${e.id}`;
  const run = async (name: string, f: () => Promise<unknown>, text: string, close = false) => { setBusy(name); try { await f(); await again(); toast({ tone: "ok", text }); if (close) onClose(); } catch (x) { toast({ tone: "bad", text: errorText(x) }); } finally { setBusy(""); } };
  const reply = `mailto:${encodeURIComponent(e.email)}?subject=${encodeURIComponent(`Re: ${e.subject} [${e.ref}]`)}`;
  return (
    <Modal open onClose={onClose} wide icon={Inbox} title={e.subject} text={`${e.ref}, ${KIND[e.kind] ?? e.kind}, ${fmtDateTime(e.createdAt)}`} footer={sure ? <><span className="mr-auto self-center text-sm">Delete this enquiry and its files for good?</span><Button variant="outline" onClick={() => setSure(false)}>Cancel</Button><Button variant="danger" loading={busy === "drop"} onClick={() => run("drop", () => del(at), "Deleted", true)}>Delete</Button></> : <><Button variant="ghost" className="mr-auto" icon={<Trash2 className="size-4" />} onClick={() => setSure(true)}>Delete</Button><a href={reply} className="inline-flex h-10 items-center gap-2 rounded-(--radius-sm) border px-4 text-sm font-semibold hover:border-(--accent)"><Mail className="size-4" />Answer in your mail program</a></>}>
      <div className="grid gap-6 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4"><p className="whitespace-pre-wrap break-words rounded-xl bg-(--surface-2) p-4 leading-relaxed" data-no-translate>{e.message}</p>
          {e.files.length > 0 && <ul className="space-y-2">{e.files.map((f) => <li key={f.id}><a href={fileUrl(f.id)} className="flex items-center gap-2 rounded-xl border px-3 py-2 text-sm hover:border-(--accent)"><Paperclip className="size-4" /><span className="min-w-0 flex-1 truncate" data-no-translate>{f.name}</span><span className="muted">{fmtSize(f.size)}</span></a></li>)}</ul>}
          {e.files.length > 0 && <p className="text-xs muted">These files come from a stranger. Open them with care.</p>}
        </div>
        <div className="space-y-4 text-sm">
          <dl className="space-y-1.5">{([["Name", e.name], ["E-mail", e.email], ["Company", e.company], ["Phone", e.phone], ["Country", COUNTRIES.find((c) => c.code === e.country)?.name ?? e.country], ["Industry", e.industry], ["Wished time", e.wishDate && `${new Date(`${e.wishDate}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" })}, ${e.wishTime}${e.timeZone ? ` (${e.timeZone})` : ""}`], ["Sent from", e.page], ["First page", e.landing], ["Came from", e.source]] as const).filter(([, v]) => v).map(([n, v]) => <div key={n} className="flex gap-3"><dt className="w-24 shrink-0 muted">{n}</dt><dd className="min-w-0 break-words" data-no-translate>{v}</dd></div>)}</dl>
          <label className="block font-semibold">Status<span className="mt-1.5 block font-normal"><Select value={e.status} disabled={busy === "state"} onChange={(x) => run("state", () => patch(at, { status: x.target.value }), "Status changed")}>{Object.entries(STATE).map(([k, [n]]) => <option key={k} value={k}>{n}</option>)}</Select></span>{e.handledByName && <span className="mt-1 block text-xs font-normal muted">{e.handledByName}{e.handledAt && `, ${fmtDateTime(e.handledAt)}`}</span>}</label>
          <div><label className="block font-semibold">Internal note<Textarea className="mt-1.5 font-normal" rows={3} value={note} onChange={(x) => setNote(x.target.value)} /></label>{note !== e.note && <Button size="sm" className="mt-2" loading={busy === "note"} onClick={() => run("note", () => patch(at, { note }), "Note saved")}>Save note</Button>}</div>
          <div className="rounded-xl border p-3">{e.mailProblem || e.mail?.status === "FAILED" ? <><p className="flex gap-2 font-semibold text-(--warn)"><MailWarning className="size-4 shrink-0" />Not sent by e-mail</p><p className="mt-1 muted">{e.mailProblem ?? e.mail?.error}</p></> : e.sentTo ? <p>Sent to <b data-no-translate>{e.sentTo}</b></p> : <p className="muted">Not sent by e-mail</p>}<Button size="sm" variant="outline" className="mt-2" loading={busy === "send"} onClick={() => run("send", () => post(`${at}/send`), "Handed to the mail server")}>{e.sentTo ? "Send again" : "Send now"}</Button></div>
        </div>
      </div>
    </Modal>
  );
}
