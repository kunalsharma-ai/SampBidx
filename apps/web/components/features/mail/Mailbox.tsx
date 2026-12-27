"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { motion } from "motion/react";
import { Archive, ArchiveRestore, Ban, BellRing, Briefcase, CalendarClock, Copy, FileEdit, Inbox, Layers, Link2, MessagesSquare, Paperclip, RefreshCw, RotateCcw, Search, Send, Star, Trash2, XCircle, type LucideIcon } from "lucide-react";
import { MAIL_PURPOSES } from "@sampbidx/core";
import { Badge, Button, Empty, Input, Modal, Select, Skeleton, errorText, useToast } from "@/components/ui";
import { del, patch, post } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { One } from "@/components/features/ops/bits";
import { Conversation } from "./Chain";
import { cx, fmtDateTime, timeAgo } from "@/lib/format";
import { fileUrl, fmtSize } from "@/lib/upload";
import { KIND_LABEL, MESSAGE_STATUS, MessageStatus, newKey, SCOPE_LABEL, type MailLevel, type Message } from "./common";
import { APP } from "@/lib/routing";

interface ListResp { rows: Message[]; total: number; page: number; pages: number; folders: Record<string, number> }
const FOLDERS: { key: string; label: string; icon: LucideIcon; apart?: boolean }[] = [
  { key: "sent", label: "Sent", icon: Send }, { key: "drafts", label: "Drafts", icon: FileEdit }, { key: "scheduled", label: "Scheduled", icon: CalendarClock }, { key: "outbox", label: "Outbox", icon: Inbox }, { key: "failed", label: "Failed", icon: XCircle },
  { key: "bids", label: "Bid e-mails", icon: Briefcase, apart: true }, { key: "followups", label: "Follow-up e-mails", icon: BellRing },
  { key: "starred", label: "Starred", icon: Star, apart: true }, { key: "archive", label: "Archive", icon: Archive }, { key: "cancelled", label: "Cancelled", icon: Ban }, { key: "", label: "All", icon: Layers },
];

/** Sent, outbox, scheduled, drafts and failed e-mails, with search, filters and the actions each state allows. "logs" shows the technical delivery view. */
export function Mailbox({ level, mode = "mailbox", canSend }: { level: MailLevel; mode?: "mailbox" | "logs"; canSend: boolean }) {
  const params = useSearchParams();
  const [folder, setFolder] = useState(mode === "logs" ? "" : params.get("folder") ?? "sent");
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const [status, setStatus] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => { const t = setTimeout(() => setQuery(q), 300); return () => clearTimeout(t); }, [q]);
  useEffect(() => setPage(1), [folder, query, kind, status, from, to]);
  const qs = new URLSearchParams(Object.entries({ folder, q: query, kind, status, from: from ? new Date(from).toISOString() : "", to: to ? new Date(`${to}T23:59:59`).toISOString() : "", page: String(page) }).filter(([, v]) => v));
  const { data, mutate, isLoading } = useApi<ListResp>(`/mail/messages?${qs}`, { refreshInterval: 20_000 });
  const rows = data?.rows ?? []; const toast = useToast();

  const flag = async (m: Message, v: object) => { try { await patch(`/mail/messages/${m.id}`, v); await mutate(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };

  return (
    <div className={cx(mode === "mailbox" ? "grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[210px_minmax(0,1fr)]" : "block")}>
      {mode === "mailbox" && (
        <nav aria-label="Folders" className="scroll-thin flex gap-1 overflow-x-auto lg:rounded-(--radius) lg:border lg:bg-(--surface) lg:sticky lg:top-4 lg:block lg:space-y-0.5 lg:self-start lg:p-2">
          {FOLDERS.map((f) => { const on = folder === f.key, n = f.key ? data?.folders[f.key] : 0; return (
            <button key={f.key} type="button" aria-current={on || undefined} onClick={() => setFolder(f.key)} className={cx("flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-semibold transition lg:w-full", f.apart && "lg:mt-3", on ? "bg-(--accent) text-(--accent-ink) shadow-sm" : "hover:bg-(--surface-2)")}>
              <f.icon className="size-4 shrink-0" /><span className="whitespace-nowrap">{f.label}</span>{!!n && <span className={cx("ms-auto rounded-full px-1.5 text-[0.7rem] tabular-nums", on ? "bg-white/25" : "bg-(--surface-2)")}>{n}</span>}
            </button>); })}
        </nav>
      )}
      <div className="min-w-0 space-y-4">
      <div className="card flex flex-wrap items-center gap-2 p-3">
        <div className="relative min-w-48 flex-1"><Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 muted" /><Input className="ps-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search subject, recipient or sender" /></div>
        <Select className="w-auto!" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Type"><option value="">All types</option>{Object.entries(KIND_LABEL).filter(([k]) => level === "super" || k !== "ACCOUNT").map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
        {mode === "logs" && <Select className="w-auto!" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="">All statuses</option>{Object.entries(MESSAGE_STATUS).filter(([k]) => k !== "DRAFT").map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select>}
        <Input type="date" className="w-auto!" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From date" />
        <Input type="date" className="w-auto!" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To date" />
        <Button variant="ghost" size="sm" icon={<RefreshCw className="size-4" />} onClick={() => mutate()}>Refresh</Button>
      </div>

      <div className="card overflow-hidden">
        {isLoading && !data ? <div className="space-y-2 p-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-10" />)}</div> : rows.length === 0 ? (
          <Empty icon={<Inbox className="size-6" />} title="Nothing here" text={query || kind || from || to ? "No emails match these filters." : "Emails appear here as soon as they are saved, scheduled or sent."} />
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl text-sm">
              <thead>
                {mode === "logs"
                  ? <tr><th>When</th><th>Status</th><th>Type</th><th>To</th><th>Connection</th><th>Attempts</th><th>Server response / error</th></tr>
                  : <tr><th aria-label="Star" /><th>Status</th><th>To</th><th>Subject</th>{level !== "member" && <th>Sender</th>}<th>Type</th><th>When</th></tr>}
              </thead>
              <tbody>
                {rows.map((m, i) => (
                  <motion.tr key={m.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: Math.min(i, 12) * 0.015 }} onClick={() => setOpen(m.id)} className="cursor-pointer hover:bg-(--surface-2)">
                    {mode === "logs" ? (
                      <>
                        <td className="whitespace-nowrap">{fmtDateTime(m.sentAt ?? m.createdAt)}</td>
                        <td><MessageStatus s={m.status} /></td>
                        <td className="text-xs muted">{KIND_LABEL[m.kind] ?? m.kind}</td>
                        <td className="max-w-48 truncate" data-no-translate>{m.to.join(", ")}</td>
                        <td className="whitespace-nowrap text-xs">{m.configScope ? `${SCOPE_LABEL[m.configScope] ?? m.configScope} · ${m.provider ?? ""}` : "—"}</td>
                        <td className="text-center">{m.attempts}</td>
                        <td className={cx("max-w-80 truncate text-xs", m.error ? "text-(--bad)" : "muted")} title={m.error ?? m.smtpResponse ?? ""} data-no-translate>{m.error ?? m.smtpResponse ?? ""}</td>
                      </>
                    ) : (
                      <>
                        <td className="w-10 pe-0!"><button type="button" aria-pressed={!!m.starred} aria-label={m.starred ? "Remove star" : "Add star"} onClick={(e) => { e.stopPropagation(); void flag(m, { starred: !m.starred }); }} className="grid size-8 place-items-center rounded-full hover:bg-(--surface-2)"><Star className={cx("size-4", m.starred ? "fill-current text-amber-500" : "muted")} /></button></td>
                        <td><MessageStatus s={m.status} /></td>
                        <td className="max-w-52 truncate" data-no-translate>{m.to.join(", ") || "—"}</td>
                        <td className="max-w-72"><div className="flex items-center gap-1.5 truncate font-semibold" data-no-translate>{m.attachmentIds.length > 0 && <Paperclip className="size-3.5 shrink-0 muted" />}{m.subject || "(no subject)"}</div>{m.bid && <div className="truncate text-xs muted"><span className="font-mono text-(--accent)">{m.bid.ref}</span> <span data-no-translate>{m.bid.client.name}</span></div>}{m.status === "SCHEDULED" && m.scheduledAt && <div className="text-xs text-(--accent)">Goes out {fmtDateTime(m.scheduledAt)}</div>}{m.status === "RETRYING" && m.nextAttemptAt && <div className="text-xs text-(--warn)">Next try {timeAgo(m.nextAttemptAt)}</div>}</td>
                        {level !== "member" && <td className="whitespace-nowrap text-xs" data-no-translate>{m.senderName ?? "—"}</td>}
                        <td className="text-xs muted">{m.purpose ? MAIL_PURPOSES[m.purpose] : KIND_LABEL[m.kind] ?? m.kind}</td>
                        <td className="whitespace-nowrap text-xs muted">{fmtDateTime(m.sentAt ?? m.createdAt)}</td>
                      </>
                    )}
                  </motion.tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.pages > 1 && (
          <div className="flex items-center justify-between border-t p-3 text-sm">
            <span className="muted">{data.total} emails</span>
            <div className="flex gap-2"><Button size="sm" variant="soft" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button><span className="px-2 py-1">{page} / {data.pages}</span><Button size="sm" variant="soft" disabled={page >= data.pages} onClick={() => setPage(page + 1)}>Next</Button></div>
          </div>
        )}
      </div>
      </div>
      <MessageDrawer id={open} level={level} canSend={canSend} onClose={() => setOpen(null)} onChanged={() => mutate()} />
    </div>
  );
}

const EVENT_LABEL: Record<string, string> = {
  queued: "Queued", scheduled: "Scheduled", attempt: "Sending attempt", sent: "Accepted by the mail server", accepted: "Accepted by the mail server", retry: "Temporary failure, will retry", failed: "Failed",
  delivered: "Delivered (provider event)", bounced: "Bounced", opened: "Opened (provider event)", cancelled: "Cancelled", fallback: "Switched to a backup connection", deferred: "Temporary failure, will retry", soft_bounce: "Soft bounce (temporary)", complaint: "Marked as spam by the recipient", clicked: "Link clicked (provider event)",
};

function MessageDrawer({ id, level, canSend, onClose, onChanged }: { id: string | null; level: MailLevel; canSend: boolean; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const router = useRouter();
  const { data: m, mutate } = useApi<Message>(id ? `/mail/messages/${id}` : null);
  const [busy, setBusy] = useState<string | null>(null);
  const act = async (k: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(k);
    try { await fn(); toast({ tone: "ok", text: ok }); mutate(); onChanged(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } finally { setBusy(null); }
  };
  const [chain, setChain] = useState(false); const [bidTo, setBidTo] = useState<string | null>(null); const { data: bids } = useApi<{ id: string; ref?: string | null; title: string; client?: { name: string } }[]>(bidTo !== null ? "/bids" : null);
  const compose = (draft: string) => router.push(`${APP}/email/compose?draft=${draft}`);
  const secret = m?.secret || m?.kind === "ACCOUNT";
  return (
    <Modal wide open={!!id} onClose={onClose} title={m ? <span data-no-translate>{m.subject || "(no subject)"}</span> : "Email"}>
      {!m ? <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-8" />)}</div> : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <MessageStatus s={m.status} />
            <Badge>{KIND_LABEL[m.kind] ?? m.kind}</Badge>
            {m.configScope && <Badge tone="info">{SCOPE_LABEL[m.configScope] ?? m.configScope} SMTP</Badge>}
            <span className="ms-auto text-xs muted">{MESSAGE_STATUS[m.status]?.hint}</span>
          </div>
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            <div className="flex gap-2"><dt className="w-20 shrink-0 muted">From</dt><dd className="min-w-0 break-words" data-no-translate>{m.fromName ? `${m.fromName} <${m.fromEmail}>` : m.fromEmail ?? "Decided when sent"}</dd></div>
            <div className="flex gap-2"><dt className="w-20 shrink-0 muted">Sent by</dt><dd data-no-translate>{m.sender?.name ?? "SampBidX"}</dd></div>
            <div className="flex gap-2"><dt className="w-20 shrink-0 muted">To</dt><dd className="min-w-0 break-words" data-no-translate>{m.to.join(", ")}</dd></div>
            {m.cc.length > 0 && <div className="flex gap-2"><dt className="w-20 shrink-0 muted">CC</dt><dd className="min-w-0 break-words" data-no-translate>{m.cc.join(", ")}</dd></div>}
            {m.bcc.length > 0 && <div className="flex gap-2"><dt className="w-20 shrink-0 muted">BCC</dt><dd className="min-w-0 break-words" data-no-translate>{m.bcc.join(", ")}</dd></div>}
            {m.replyTo && <div className="flex gap-2"><dt className="w-20 shrink-0 muted">Reply-to</dt><dd data-no-translate>{m.replyTo}</dd></div>}
            <div className="flex gap-2"><dt className="w-20 shrink-0 muted">Created</dt><dd>{fmtDateTime(m.createdAt)}</dd></div>
            {m.scheduledAt && <div className="flex gap-2"><dt className="w-20 shrink-0 muted">Scheduled</dt><dd>{fmtDateTime(m.scheduledAt)}</dd></div>}
            {m.sentAt && <div className="flex gap-2"><dt className="w-20 shrink-0 muted">Accepted</dt><dd>{fmtDateTime(m.sentAt)}</dd></div>}
            <div className="flex gap-2"><dt className="w-20 shrink-0 muted">Delivered</dt><dd>{m.deliveredAt ? fmtDateTime(m.deliveredAt) : <span className="muted">No delivery event received</span>}</dd></div>
            {m.bouncedAt && <div className="flex gap-2"><dt className="w-20 shrink-0 muted">Bounced</dt><dd className="text-(--bad)">{fmtDateTime(m.bouncedAt)}</dd></div>}
            {m.openedAt && <div className="flex gap-2"><dt className="w-20 shrink-0 muted">Opened</dt><dd>{fmtDateTime(m.openedAt)}</dd></div>}
            {m.messageId && <div className="flex gap-2 sm:col-span-2"><dt className="w-20 shrink-0 muted">Message ID</dt><dd className="min-w-0 break-all font-mono text-xs" data-no-translate>{m.messageId}</dd></div>}
          </dl>
          {m.error && <p className="rounded-(--radius-sm) bg-(--surface-2) p-3 text-sm text-(--bad)" data-no-translate><b>Error:</b> {m.error}</p>}
          {m.smtpResponse && !m.error && <p className="rounded-(--radius-sm) bg-(--surface-2) p-3 font-mono text-xs" data-no-translate>{m.smtpResponse}</p>}

          {secret ? <p className="rounded-(--radius-sm) border border-dashed p-4 text-sm muted">Account emails (codes, reset links) are not shown here, for security. Their content is removed once they are sent.</p>
            : m.view ? <iframe title="Email content" sandbox="allow-same-origin" className="h-[56vh] w-full rounded-(--radius-sm) border bg-white" srcDoc={m.view} />
            : null}

          {!!m.attachments?.length && (
            <div className="flex flex-wrap gap-2">{m.attachments.map((a) => <a key={a.id} href={fileUrl(a.id)} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 rounded-full border bg-(--surface-2) px-3 py-1 text-xs hover:border-(--accent)"><Paperclip className="size-3" /><span data-no-translate>{a.name}</span><span className="muted">{fmtSize(a.size)}</span></a>)}</div>
          )}

          {m.events.length > 0 && (
            <div>
              <div className="mb-2 text-sm font-bold">Activity</div>
              <ol className="relative space-y-3 border-s ps-5">
                {m.events.map((e, i) => (
                  <li key={i} className="relative text-sm">
                    <span className={cx("absolute -start-[1.42rem] top-1.5 size-2.5 rounded-full ring-4 ring-(--surface-solid)", ["failed", "bounced"].includes(e.type) ? "bg-(--bad)" : e.type === "retry" ? "bg-(--warn)" : ["sent", "accepted", "delivered"].includes(e.type) ? "bg-(--ok)" : "bg-(--accent)")} />
                    <div className="font-semibold">{EVENT_LABEL[e.type] ?? e.type}{e.source && e.source !== "smtp" && <span className="ms-2 text-xs font-normal muted">via {e.source}</span>}</div>
                    <div className="text-xs muted">{fmtDateTime(e.at)}{e.recipient ? ` · ${e.recipient}` : ""}</div>
                    {e.detail && <div className="text-xs muted" data-no-translate>{e.detail}</div>}
                  </li>
                ))}
              </ol>
            </div>
          )}

          {!secret && m.status !== "DRAFT" && (
            <div className="space-y-3 rounded-(--radius-sm) border p-4 text-sm" data-mail-bid>
              <div className="flex flex-wrap items-center gap-2">{m.bid ? <><Briefcase className="size-4 text-(--accent)" /><Link href={`${APP}/bids/${m.bid.id}`} className="font-semibold hover:text-(--accent)"><span className="font-mono text-(--accent)">{m.bid.ref}</span> <span data-no-translate>{m.bid.title}</span></Link>{m.purpose && <Badge tone="accent">{MAIL_PURPOSES[m.purpose]}</Badge>}</> : <span className="muted">Not connected to a bid. No follow-up is planned for it.</span>}
                <span className="ms-auto flex flex-wrap gap-2">{m.conversationId && <Button size="sm" variant="soft" icon={<MessagesSquare className="size-4" />} aria-expanded={chain} onClick={() => setChain(!chain)}>{chain ? "Hide conversation" : "Conversation"}</Button>}{!m.bid && canSend && <Button size="sm" variant="soft" icon={<Link2 className="size-4" />} onClick={() => setBidTo("")}>Connect to a bid</Button>}</span></div>
              {bidTo !== null && !m.bid && <div className="flex flex-wrap items-center gap-2"><div className="min-w-56 flex-1"><One label="Bid" placeholder="Choose the bid" options={(bids ?? []).map((b) => ({ value: b.id, label: [b.ref, b.title].filter(Boolean).join(" · "), hint: b.client?.name }))} value={bidTo} onChange={setBidTo} /></div>
                <Button size="sm" disabled={!bidTo} loading={busy === "link"} onClick={() => act("link", () => patch(`/mail/messages/${m.id}`, { bidId: bidTo, purpose: "INITIAL_BID", startFollowUps: true }), "Connected. The follow-up is planned.")}>Connect and plan follow-up</Button><Button size="sm" variant="ghost" disabled={!bidTo} onClick={() => act("link", () => patch(`/mail/messages/${m.id}`, { bidId: bidTo, purpose: "GENERAL" }), "Connected")}>Only connect</Button></div>}
              {chain && m.conversationId && <div className="scroll-thin max-h-96 overflow-y-auto"><Conversation id={m.conversationId} compact /></div>}
            </div>
          )}
          {canSend && !secret && (
            <div className="flex flex-wrap gap-2 border-t pt-4">
              {m.status !== "DRAFT" && <Button variant="ghost" icon={m.archived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />} loading={busy === "arch"} onClick={() => act("arch", () => patch(`/mail/messages/${m.id}`, { archived: !m.archived }), m.archived ? "Moved back" : "Moved to your archive")}>{m.archived ? "Move back" : "Archive"}</Button>}
              {m.status === "DRAFT" && <Button icon={<FileEdit className="size-4" />} onClick={() => compose(m.id)}>Open draft</Button>}
              {(m.status === "DRAFT" || m.status === "SCHEDULED") && <Button variant="soft" icon={<Send className="size-4" />} loading={busy === "send"} onClick={() => act("send", () => post(`/mail/messages/${m.id}/send`), "Sent")}>Send now</Button>}
              {m.status === "SCHEDULED" && <Button variant="soft" icon={<FileEdit className="size-4" />} loading={busy === "todraft"} onClick={() => act("todraft", () => post(`/mail/messages/${m.id}/cancel`, { toDraft: true }), "Moved back to drafts")}>Edit (back to draft)</Button>}
              {["SCHEDULED", "QUEUED", "RETRYING"].includes(m.status) && <Button variant="ghost" icon={<Ban className="size-4" />} loading={busy === "cancel"} onClick={() => act("cancel", () => post(`/mail/messages/${m.id}/cancel`, {}), "Cancelled")}>Cancel sending</Button>}
              {["FAILED", "RETRYING"].includes(m.status) && <Button icon={<RotateCcw className="size-4" />} loading={busy === "retry"} onClick={() => act("retry", () => post(`/mail/messages/${m.id}/retry`), "Retried")}>Retry now</Button>}
              {["SENT", "DELIVERED", "BOUNCED", "FAILED", "CANCELLED"].includes(m.status) && <Button variant="soft" icon={<Send className="size-4" />} loading={busy === "resend"} onClick={() => act("resend", () => post(`/mail/messages/${m.id}/resend`, { idempotencyKey: newKey() }), "A new copy was sent")}>Resend</Button>}
              <Button variant="ghost" icon={<Copy className="size-4" />} loading={busy === "dup"} onClick={async () => { setBusy("dup"); try { const r = await post<{ id: string }>(`/mail/messages/${m.id}/duplicate`); compose(r.id); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } finally { setBusy(null); } }}>Duplicate</Button>
              {["DRAFT", "CANCELLED"].includes(m.status) && <Button variant="ghost" className="ms-auto text-(--bad)" icon={<Trash2 className="size-4" />} loading={busy === "del"} onClick={() => act("del", async () => { await del(`/mail/messages/${m.id}`); onClose(); }, "Deleted")}>Delete</Button>}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
