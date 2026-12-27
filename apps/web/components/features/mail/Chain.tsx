"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowDownLeft, ArrowUpRight, CheckCircle2, ChevronDown, Eye, EyeOff, FileUp, Link2, Mail, MailPlus, MessagesSquare, Paperclip, Search } from "lucide-react";
import { Badge, Button, Empty, Field, Input, Modal, Skeleton, Textarea, errorText, useToast } from "@/components/ui";
import { post, put } from "@/lib/api";
import { cx, fmtDateTime } from "@/lib/format";
import { canDo, useApi, useMe } from "@/lib/hooks";
import { APP } from "@/lib/routing";
import { fileUrl } from "@/lib/upload";
import { MessageStatus } from "./common";

export type ChainKind = "continue" | "new";
export interface ChainCard { id: string; subject: string; source: string; fromEmail: string | null; fromName: string | null; to: string[]; cc: string[]; sentAt: string | null; createdAt: string; bidId: string | null; rfqId: string | null; active: boolean }
export interface ComposeInfo {
  /** The approved quotation can be attached */ quotation: boolean;
  bid: { id: string; ref: string; title: string; status: string; closed: string | null }; client: { id: string; name: string }; rfq: { id: string; ref: string } | null; owner: { id: string; name: string } | null;
  conversation: (ChainCard & { replySubject: string }) | null; conversations: ChainCard[];
  recipients: { chain: { to: string[]; cc: string[] } | null; fresh: { to: string[]; cc: string[]; bcc: string[] } };
  /** People who are inactive at the client, opted out or whose address bounced */
  warnings: { email: string; code: "INACTIVE" | "DO_NOT_EMAIL" | "NOT_IN_DIRECTORY"; message: string }[];
  contacts: { id: string; name: string; email: string; title: string | null; isPrimary: boolean; defaultTo: boolean; defaultCc: boolean }[];
  followUp: { on: boolean; rule: string | null; version: number; mode: string; modeLabel: string; max: number; template: string | null; next: string | null; timezone: string; mayChangeDate: boolean; maxDaysLater: number; open: { id: string; status: string; attempts: number; max: number; dueAt: string | null; taskId: string | null } | null };
}
interface Item { id: string; direction: "in" | "out"; original?: boolean; recorded?: boolean; subject: string; purposeLabel?: string | null; status?: string; error?: string | null; from?: string | null; fromName?: string | null; fromEmail?: string | null; to?: string[]; cc?: string[]; bcc?: string[]; hiddenCopies?: number; at: string; text?: string | null; label?: string | null; sender?: string | null; restricted?: boolean; attachments?: { id: string; name: string }[]; bid?: { id: string; ref: string; title: string } | null }

export const readFile = (f: File) => new Promise<string>((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] ?? ""); r.readAsDataURL(f); });

/** The two ways a mail can reach the client. Later follow-ups go the same way. */
export function ChainChoice({ info, value, onChange, reload, chosen, onChoose }: { info: ComposeInfo; value: ChainKind; onChange: (v: ChainKind) => void; reload: () => unknown; chosen?: string | null; onChoose?: (id: string) => void }) {
  const [look, setLook] = useState(false); const [add, setAdd] = useState(false); const { data: me } = useMe();
  const now = info.conversations.find((c) => c.id === chosen) ?? info.conversation; const edit = canDo(me, "bids", "edit");
  const card = (k: ChainKind, icon: React.ReactNode, title: string, text: string, badge?: string) => {
    const on = value === k;
    return (
      <button type="button" role="radio" aria-checked={on} onClick={() => onChange(k)} className={cx("relative flex min-w-0 items-start gap-3 rounded-(--radius-sm) border-2 p-4 text-start transition", on ? "border-(--accent) bg-(--accent)/7 shadow-sm" : "border-(--border) hover:border-(--accent)/50")}>
        <span className={cx("grid size-10 shrink-0 place-items-center rounded-xl transition", on ? "bg-(--accent) text-(--accent-ink)" : "bg-(--surface-2) text-(--accent)")}>{icon}</span>
        <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-x-2 gap-y-1"><b className="text-sm">{title}</b>{badge && <Badge tone="accent">{badge}</Badge>}</span><span className="mt-1 block text-xs muted">{text}</span></span>
        {on && <CheckCircle2 className="size-5 shrink-0 text-(--accent)" aria-hidden />}
      </button>
    );
  };
  return (
    <section aria-label="E-mail chain" data-chain={value}>
      <div role="radiogroup" aria-label="How this e-mail reaches the client" className="grid gap-3 md:grid-cols-2">
        {card("continue", <MessagesSquare className="size-5" />, "Continue existing e-mail chain", "Answers in the client's conversation: same subject and same people.", "Recommended for RFQ communication")}
        {card("new", <MailPlus className="size-5" />, "Start a new e-mail conversation", "New subject, not attached to the old conversation. Still saved with this client and bid.")}
      </div>
      <AnimatePresence initial={false} mode="wait">
        <motion.div key={value + (now?.id ?? "")} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.2 }} className="overflow-hidden">
          {value === "continue" ? (now ? (
            <div className="mt-3 rounded-(--radius-sm) border bg-(--surface-2) p-4">
              <div className="flex flex-wrap items-center gap-3">
                <Link2 className="size-4 shrink-0 text-(--accent)" /><div className="min-w-0 flex-1"><div className="text-xs muted">Conversation</div><div className="font-semibold break-words" data-no-translate>{now.subject}</div>
                  <div className="text-xs muted">{now.source === "SENT" ? <span>Started by us</span> : <><span>Started by</span> <span data-no-translate>{now.fromName || now.fromEmail}</span></>}{now.sentAt && <> · <span data-no-translate>{fmtDateTime(now.sentAt)}</span></>}</div></div>
                <Button size="sm" variant="soft" icon={look ? <EyeOff className="size-4" /> : <Eye className="size-4" />} aria-expanded={look} onClick={() => setLook(!look)}>{look ? "Hide messages" : "View messages"}</Button>
              </div>
              {info.conversations.length > 1 && onChoose && <label className="mt-3 flex flex-wrap items-center gap-2 text-sm"><span className="muted">Another conversation of this bid</span><select data-no-translate aria-label="Another conversation of this bid" className="inp h-9 min-w-0 flex-1 py-1! text-sm!" value={now.id} onChange={(e) => onChoose(e.target.value)}>{info.conversations.map((c) => <option key={c.id} value={c.id}>{c.subject}</option>)}</select></label>}
              {look && <div className="scroll-thin mt-4 max-h-96 overflow-y-auto pe-1"><Conversation id={now.id} compact /></div>}
            </div>
          ) : (
            <div className="mt-3 rounded-(--radius-sm) border border-dashed p-4 text-sm">
              <b>There is no conversation for this bid yet.</b>
              <p className="mt-1 text-xs muted">Add the client&apos;s original e-mail once, and this bid and every follow-up answer it. Without it, this e-mail starts the conversation and the follow-ups continue it.</p>
              {edit && <Button size="sm" variant="soft" className="mt-3" icon={<FileUp className="size-4" />} onClick={() => setAdd(true)}>Add the client&apos;s e-mail</Button>}
            </div>
          )) : <p className="mt-3 text-xs muted">This e-mail becomes the start of a new conversation. Later follow-ups continue it, not the old one.</p>}
        </motion.div>
      </AnimatePresence>
      {value === "continue" && now && <p className="mt-2 text-xs muted">The e-mail carries the technical reference to the conversation. The client&apos;s mail program decides how it groups messages; Gmail and Outlook group them when subject and reference match, which they do here. {edit && <button type="button" className="font-semibold text-(--accent) hover:underline" onClick={() => setAdd(true)}>Use another original e-mail</button>}</p>}
      {add && <AddOriginal bidId={info.bid.id} onClose={() => setAdd(false)} onDone={(id) => { setAdd(false); void reload(); onChoose?.(id); onChange("continue"); }} />}
    </section>
  );
}

/** The client's mail, given once: as a saved file or as copied header lines. The mailbox itself is never read. */
export function AddOriginal({ bidId, rfqId, onClose, onDone }: { bidId?: string; rfqId?: string; onClose: () => void; onDone: (id: string) => void }) {
  const toast = useToast(); const file = useRef<HTMLInputElement>(null); const [busy, setBusy] = useState(false); const [headers, setHeaders] = useState(""); const [subject, setSubject] = useState("");
  const send = async (body: object) => { setBusy(true); try { const r = await post<{ id: string }>("/conversations", { bidId, rfqId, ...body }); toast({ tone: "ok", text: "The conversation is connected. Replies go into it from now on." }); onDone(r.id); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } finally { setBusy(false); } };
  return (
    <Modal open onClose={onClose} title="Add the client's e-mail" text="SampBidX does not read your mailbox. Give it the original e-mail once." icon={Mail}>
      <div className="space-y-5">
        <div className="rounded-(--radius-sm) border p-4"><b className="text-sm">Upload the e-mail as a file</b><p className="mt-1 text-xs muted">Outlook: File, Save as, .eml. Gmail: open the message, three dots, Download message.</p>
          <input ref={file} hidden type="file" accept=".eml,message/rfc822" aria-label="E-mail file" onChange={async (e) => { const x = e.target.files?.[0]; e.target.value = ""; if (x) await send({ emlBase64: await readFile(x) }); }} />
          <Button className="mt-3" icon={<FileUp className="size-4" />} loading={busy} onClick={() => file.current?.click()}>Choose .eml file</Button></div>
        <details className="rounded-(--radius-sm) border p-4"><summary className="cursor-pointer text-sm font-bold">Or paste the message details</summary>
          <p className="mt-2 text-xs muted">Gmail: three dots, Show original. Outlook: File, Properties, Internet headers. The line &quot;Message-ID&quot; is needed.</p>
          <Textarea aria-label="Message details" className="mt-3 min-h-28 font-mono text-xs" value={headers} onChange={(e) => setHeaders(e.target.value)} placeholder={"Message-ID: <...>\nSubject: ...\nFrom: ..."} />
          <Field label="Subject" className="mt-3" hint="Only if the text above has no subject"><Input value={subject} onChange={(e) => setSubject(e.target.value)} /></Field>
          <Button className="mt-3" variant="soft" loading={busy} disabled={headers.trim().length < 5} onClick={() => send({ headers, ...(subject.trim() ? { subject } : {}) })}>Connect</Button></details>
      </div>
    </Modal>
  );
}

/** One conversation, oldest message first. */
export function Conversation({ id, compact }: { id: string; compact?: boolean }) {
  const { data: d, error } = useApi<{ conversation: ChainCard; items: Item[]; bids: { id: string; ref: string; title: string }[] }>(`/conversations/${id}`);
  if (error) return <p className="text-sm text-(--bad)">{errorText(error)}</p>; if (!d) return <div className="space-y-3">{[0, 1].map((i) => <Skeleton key={i} className="h-24" />)}</div>;
  return (
    <div data-conversation>
      {!compact && <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">{d.bids.map((b) => <Link key={b.id} href={`${APP}/bids/${b.id}`} className="rounded-full border px-3 py-1 text-xs font-semibold hover:border-(--accent)"><span className="font-mono text-(--accent)">{b.ref}</span> <span data-no-translate>{b.title}</span></Link>)}</div>}
      {!d.items.length ? <p className="text-sm muted">No message yet.</p> : <ol className="space-y-3">{d.items.map((m, i) => <MailCard key={m.id} m={m} open={!compact && i === d.items.length - 1} delay={i} />)}</ol>}
      <p className="mt-3 text-xs muted">Replies of the client appear here when somebody records them. The mailbox itself is not read.</p>
    </div>
  );
}
function MailCard({ m, open: start, delay }: { m: Item; open?: boolean; delay: number }) {
  const [open, setOpen] = useState(!!start); const inn = m.direction === "in"; const who = inn ? m.fromName || m.from || "Client" : m.sender || m.fromName || m.fromEmail || "SampBidX"; const tone = inn ? "var(--accent-3)" : "var(--accent)";
  const people = (l: string, v?: string[]) => (v?.length ? <div className="flex gap-2"><span className="w-9 shrink-0 muted">{l}</span><span className="min-w-0 break-words" data-no-translate>{v.join(", ")}</span></div> : null);
  return (
    <motion.li initial={{ opacity: 0, x: inn ? -8 : 8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: Math.min(delay, 8) * 0.04 }} className="overflow-hidden rounded-(--radius-sm) border bg-(--surface-solid)" style={{ borderInlineStart: `4px solid ${tone}` }}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-3 p-3 text-start hover:bg-(--surface-2)">
        <span className="grid size-8 shrink-0 place-items-center rounded-full" style={{ background: `color-mix(in srgb, ${tone} 14%, transparent)`, color: tone }}>{inn ? <ArrowDownLeft className="size-4" /> : <ArrowUpRight className="size-4" />}</span>
        <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-x-2 gap-y-1"><b className="text-sm" data-no-translate>{who}</b>{m.original && <Badge tone="info">Original e-mail</Badge>}{m.recorded && <Badge tone="ok">{m.label ?? "Reply recorded"}</Badge>}{m.purposeLabel && <Badge tone="accent">{m.purposeLabel}</Badge>}{m.status && !["SENT", "DELIVERED"].includes(m.status) && <MessageStatus s={m.status} />}</span>
          {!open && <span className="mt-0.5 block truncate text-xs muted" data-no-translate>{m.restricted ? "" : (m.text || m.subject).replace(/\s+/g, " ").slice(0, 160)}</span>}</span>
        <span className="shrink-0 text-end text-xs muted" data-no-translate>{fmtDateTime(m.at)}</span><ChevronDown className={cx("size-4 shrink-0 muted transition", open && "rotate-180")} />
      </button>
      {open && <div className="space-y-3 border-t p-3 text-sm"><div className="space-y-0.5 text-xs">{people("To", m.to)}{people("CC", m.cc)}{people("BCC", m.bcc)}{!!m.hiddenCopies && <div className="muted">Hidden copies: {m.hiddenCopies}</div>}</div>
        {m.error && <p className="text-xs text-(--bad)" data-no-translate>{m.error}</p>}
        {m.restricted ? <p className="rounded-lg bg-(--surface-2) p-3 text-xs muted">This message contains prices. You need the right to see prices to read it.</p> : <p className="whitespace-pre-wrap break-words" data-no-translate>{m.text || "—"}</p>}
        {!!m.attachments?.length && <div className="flex flex-wrap gap-2">{m.attachments.map((a) => <a key={a.id} href={fileUrl(a.id)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs hover:border-(--accent)"><Paperclip className="size-3" /><span data-no-translate>{a.name}</span></a>)}</div>}</div>}
    </motion.li>
  );
}

interface History { items: (Item & { conversationId: string | null })[]; total: number; page: number; conversations: (ChainCard & { bid: { id: string; ref: string; title: string } | null; sent: number; lastAt: string })[] }
/** Everything written about a client, a request or a bid. Separate requests stay separate conversations. */
export function Communication({ clientId, rfqId, bidId }: { clientId?: string; rfqId?: string; bidId?: string }) {
  const { data: me } = useMe(); const toast = useToast(); const [q, setQ] = useState(""); const [add, setAdd] = useState(false); const [open, setOpen] = useState<string | null>(null); const [page, setPage] = useState(1); const [view, setView] = useState<"chains" | "list">("chains");
  const qs = new URLSearchParams({ ...(clientId ? { clientId } : {}), ...(rfqId ? { rfqId } : {}), ...(bidId ? { bidId } : {}), page: String(page), ...(q.trim() ? (/@/.test(q) ? { contact: q.trim() } : { q: q.trim() }) : {}) });
  const { data: d, mutate, error } = useApi<History>(`/communication?${qs}`); const { data: info, mutate: again } = useApi<ComposeInfo>(bidId ? `/bids/${bidId}/compose` : null);
  if (error && !d) return <p className="card p-5 text-sm text-(--bad)">{errorText(error)}</p>;
  // On a bid the conversation in use is open from the start; an empty text means the person closed it.
  const activeId = info?.conversation?.id; const shown = open ?? (bidId ? activeId : null); const edit = canDo(me, "bids", "edit");
  const use = async (id: string) => { try { await put(`/bids/${bidId}/conversation`, { conversationId: id }); await again(); toast({ tone: "ok", text: "Follow-ups continue this conversation now" }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  return (
    <section className="space-y-4" data-communication>
      <div className="flex flex-wrap items-center gap-2">
        <label className="inp flex min-w-48 flex-1 items-center gap-2"><Search className="size-4 shrink-0 muted" /><input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Search subject, or an e-mail address" aria-label="Search the e-mails" className="min-w-0 flex-1 bg-transparent outline-none" /></label>
        <div role="group" aria-label="View" className="flex rounded-(--radius-sm) border p-1">{([["chains", "Conversations"], ["list", "All e-mails"]] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={view === k} onClick={() => setView(k)} className={cx("rounded-lg px-3 py-1.5 text-sm font-semibold", view === k ? "bg-(--accent) text-(--accent-ink)" : "muted")}>{l}</button>)}</div>
        {bidId && edit && <Button variant="soft" size="sm" icon={<FileUp className="size-4" />} onClick={() => setAdd(true)}>Add the client&apos;s e-mail</Button>}
        {bidId && canDo(me, "smtp", "create") && <Link href={`${APP}/email/compose?bid=${bidId}`}><Button size="sm" icon={<Mail className="size-4" />}>Write e-mail</Button></Link>}
      </div>
      {!d ? <Skeleton className="h-60" /> : view === "chains" ? (!d.conversations.length ? <div className="card"><Empty icon={<MessagesSquare className="size-7" />} title="No conversation yet" text="It appears as soon as an e-mail about a bid is sent, or the client's original e-mail is added." /></div> : <div className="space-y-3">{d.conversations.map((c) => (
        <article key={c.id} className={cx("card overflow-hidden", activeId === c.id && "ring-2 ring-(--accent)")}>
          <div className="flex flex-wrap items-center gap-3 p-4"><span className="grid size-10 shrink-0 place-items-center rounded-xl bg-(--accent)/12 text-(--accent)"><MessagesSquare className="size-5" /></span>
            <button type="button" className="min-w-0 flex-1 text-start" aria-expanded={shown === c.id} onClick={() => setOpen(shown === c.id ? "" : c.id)}><span className="block font-bold break-words" data-no-translate>{c.subject}</span><span className="text-xs muted">{c.bid && <span className="font-mono text-(--accent)">{c.bid.ref} </span>}<span>{c.sent} sent</span> · <span data-no-translate>{fmtDateTime(c.lastAt)}</span></span></button>
            {activeId === c.id ? <Badge tone="accent">Follow-ups go here</Badge> : bidId && edit && <Button size="sm" variant="ghost" onClick={() => use(c.id)}>Use for follow-ups</Button>}
            <ChevronDown aria-hidden className={cx("size-4 muted transition", shown === c.id && "rotate-180")} /></div>
          {shown === c.id && <div className="border-t bg-(--surface-2) p-4"><Conversation id={c.id} compact={!!bidId} /></div>}
        </article>))}</div>) : (!d.items.length ? <div className="card"><Empty icon={<Mail className="size-7" />} title="No e-mails found" text="E-mails about bids appear here." /></div> : <><ol className="space-y-3">{d.items.map((m, i) => <MailCard key={m.id} m={{ ...m, text: m.text ?? m.subject }} delay={i} />)}</ol>
        {d.total > 50 && <div className="flex items-center justify-between text-sm"><span className="muted">{d.total} emails</span><div className="flex gap-2"><Button size="sm" variant="soft" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button><Button size="sm" variant="soft" disabled={page * 50 >= d.total} onClick={() => setPage(page + 1)}>Next</Button></div></div>}</>)}
      {add && <AddOriginal bidId={bidId} rfqId={rfqId} onClose={() => setAdd(false)} onDone={() => { setAdd(false); void mutate(); void again(); }} />}
    </section>
  );
}
