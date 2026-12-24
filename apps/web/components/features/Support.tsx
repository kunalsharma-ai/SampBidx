"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckCheck, FileText, LifeBuoy, Paperclip, Plus, Send, X } from "lucide-react";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Textarea, errorText, useToast } from "@/components/ui";
import { patch, post } from "@/lib/api";
import { APP } from "@/lib/routing";
import { useApi } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import { useRealtime } from "@/lib/realtime";
import { fileUrl, fmtSize, uploadFiles, type UploadedFile } from "@/lib/upload";
import { cx, fmtDateTime, timeAgo } from "@/lib/format";

type Side = "client" | "console";
interface Ticket { id: string; number: number; subject: string; category: string; priority: string; status: string; tenantName?: string; lastMessageAt: string; unread: boolean; assigneeId: string | null; createdAt: string }
interface TicketDetail extends Ticket { tenant?: { id: string; name: string }; messages: { id: string; author: string; fromConsole: boolean; body: string; system: boolean; createdAt: string; attachments: UploadedFile[] }[]; seenByConsoleAt?: string | null; seenByClientAt?: string | null }

const STATUSES = ["OPEN", "IN_PROGRESS", "AWAITING_RESPONSE", "RESOLVED", "CLOSED"];
const STATUS_LABEL: Record<string, string> = { OPEN: "Open", IN_PROGRESS: "In progress", AWAITING_RESPONSE: "Awaiting response", RESOLVED: "Resolved", CLOSED: "Closed" };
const STATUS_TONE: Record<string, "info" | "warn" | "accent" | "ok" | "neutral"> = { OPEN: "info", IN_PROGRESS: "accent", AWAITING_RESPONSE: "warn", RESOLVED: "ok", CLOSED: "neutral" };
const PRIORITY_TONE: Record<string, "neutral" | "info" | "warn" | "bad"> = { LOW: "neutral", NORMAL: "info", HIGH: "warn", URGENT: "bad" };
const CATEGORIES = ["GENERAL", "TECHNICAL", "ACCOUNT", "BILLING", "INTEGRATION", "FEATURE_REQUEST"];
const label = (s: string) => s.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

/** SAMPBIDX Help & Support. The client side is the organisation; the console side sees every client's tickets. */
export function SupportDesk({ side, ticketId }: { side: Side; ticketId?: string }) {
  const t = useT();
  const base = side === "console" ? "/console/support" : `${APP}/support`;
  const api = side === "console" ? "/console/support/tickets" : "/support/tickets";
  const [status, setStatus] = useState("");
  const { data, mutate } = useApi<Ticket[] | { items: Ticket[]; counts: Record<string, number> }>(`${api}${status ? `?status=${status}` : ""}`, { refreshInterval: 30_000 });
  const items = Array.isArray(data) ? data : data?.items;
  const counts = !Array.isArray(data) ? data?.counts : undefined;
  const [newOpen, setNewOpen] = useState(false);
  useRealtime("support", () => mutate());
  return (
    <div className="space-y-4">
      <PageHeader title={side === "console" ? t("nav.supportInbox") : "SAMPBIDX Help & Support"}
        subtitle={side === "console" ? "Tickets from every client. Only tickets are visible here, never client business data." : "Report problems, access issues or integration failures straight to the SampBidX team."}
        actions={side === "client" ? <Button icon={<Plus className="size-4" />} onClick={() => setNewOpen(true)}>New ticket</Button> : undefined} />
      {counts && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {STATUSES.map((s) => <button key={s} onClick={() => setStatus(status === s ? "" : s)} className={cx("card px-4 py-3 text-start transition hover:-translate-y-0.5", status === s && "ring-2 ring-(--ring)")}><div className="text-xs muted">{STATUS_LABEL[s]}</div><div className="text-2xl font-black">{counts[s] ?? 0}</div></button>)}
        </div>
      )}
      <div className="card grid min-h-[560px] overflow-hidden lg:grid-cols-[380px_1fr]">
        <aside className="border-e">
          <div className="flex items-center gap-2 border-b p-3"><Select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option>{STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</Select></div>
          <ul className="max-h-[640px] overflow-y-auto scroll-thin">
            {items?.map((tk) => (
              <li key={tk.id}>
                <Link href={`${base}/${tk.id}`} className={cx("block border-b px-4 py-3 transition hover:bg-(--surface-2)", ticketId === tk.id && "bg-(--surface-2)")}>
                  <div className="flex items-center gap-2"><span className="font-mono text-xs muted">#{tk.number}</span><Badge tone={STATUS_TONE[tk.status]}>{STATUS_LABEL[tk.status]}</Badge><Badge tone={PRIORITY_TONE[tk.priority]}>{label(tk.priority)}</Badge>{tk.unread && <span className="ms-auto size-2 rounded-full bg-(--accent)" />}</div>
                  <div className={cx("mt-1 truncate", tk.unread && "font-bold")}>{tk.subject}</div>
                  <div className="text-xs muted">{tk.tenantName ? `${tk.tenantName} · ` : ""}{timeAgo(tk.lastMessageAt)}</div>
                </Link>
              </li>
            ))}
            {items && !items.length && <li className="p-8 text-center text-sm muted">No tickets</li>}
          </ul>
        </aside>
        <section className="min-w-0">{ticketId ? <TicketView side={side} id={ticketId} onChange={() => mutate()} /> : <Empty icon={<LifeBuoy className="size-6" />} title="Choose a ticket" text={side === "client" ? "Or open a new one. The SampBidX team usually answers within one working day." : "New tickets appear here in real time."} />}</section>
      </div>
      {side === "client" && <NewTicket open={newOpen} onClose={() => setNewOpen(false)} onCreated={() => { setNewOpen(false); mutate(); }} />}
    </div>
  );
}

function Attach({ files, setFiles }: { files: UploadedFile[]; setFiles: (f: UploadedFile[]) => void }) {
  const toast = useToast();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="flex cursor-pointer items-center gap-1.5 rounded-(--radius-sm) border px-3 py-1.5 text-xs font-semibold hover:border-(--accent)"><Paperclip className="size-3.5" />Attach files or screenshots<input type="file" multiple accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.zip" className="hidden" onChange={async (e) => { const l = e.target.files; e.target.value = ""; if (!l) return; try { setFiles([...files, ...(await uploadFiles(l, "support"))]); } catch (er) { toast({ tone: "bad", text: errorText(er) }); } }} /></label>
      {files.map((f) => <span key={f.id} className="flex items-center gap-1 rounded-full bg-(--surface-2) px-2 py-1 text-xs">{f.name}<button onClick={() => setFiles(files.filter((x) => x.id !== f.id))} aria-label="Remove"><X className="size-3" /></button></span>)}
    </div>
  );
}

function NewTicket({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ subject: "", category: "TECHNICAL", priority: "NORMAL", body: "" });
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try { await post("/support/tickets", { ...f, attachmentIds: files.map((x) => x.id) }); toast({ tone: "ok", text: "Ticket created. The SampBidX team has been notified." }); setF({ subject: "", category: "TECHNICAL", priority: "NORMAL", body: "" }); setFiles([]); onCreated(); }
    catch (e) { toast({ tone: "bad", text: errorText(e) }); } finally { setBusy(false); }
  };
  return (
    <Modal open={open} onClose={onClose} title="New support ticket" footer={<Button loading={busy} onClick={submit} disabled={!f.subject.trim() || !f.body.trim()}>Create ticket</Button>}>
      <div className="space-y-3">
        <Field label="Subject"><Input value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} placeholder="Short summary of the problem" /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Category"><Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{CATEGORIES.map((c) => <option key={c} value={c}>{label(c)}</option>)}</Select></Field>
          <Field label="Priority"><Select value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}>{["LOW", "NORMAL", "HIGH", "URGENT"].map((c) => <option key={c} value={c}>{label(c)}</option>)}</Select></Field>
        </div>
        <Field label="What happened?"><Textarea value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} placeholder="Steps, what you expected and what you saw" /></Field>
        <Attach files={files} setFiles={setFiles} />
      </div>
    </Modal>
  );
}

function TicketView({ side, id, onChange }: { side: Side; id: string; onChange: () => void }) {
  const t = useT();
  const toast = useToast();
  const api = side === "console" ? `/console/support/tickets/${id}` : `/support/tickets/${id}`;
  const { data, mutate } = useApi<TicketDetail>(api, { refreshInterval: 20_000 });
  const { data: agents } = useApi<{ id: string; name: string }[]>(side === "console" ? "/console/support/agents" : null);
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useRealtime("support", (d) => { if ((d as { ticketId: string }).ticketId === id) mutate(); });
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [data?.messages.length]);
  if (!data) return <div className="p-6"><div className="skeleton h-40" /></div>;
  const send = async () => {
    setBusy(true);
    try { await post(`${api}/messages`, { body, attachmentIds: files.map((f) => f.id) }); setBody(""); setFiles([]); mutate(); onChange(); }
    catch (e) { toast({ tone: "bad", text: errorText(e) }); } finally { setBusy(false); }
  };
  const setStatus = async (s: string) => {
    try { side === "console" ? await patch(api, { status: s }) : await post(`${api}/status`, { status: s }); mutate(); onChange(); }
    catch (e) { toast({ tone: "bad", text: errorText(e) }); }
  };
  const seen = side === "client" ? data.seenByConsoleAt : data.seenByClientAt;
  const lastOwn = [...data.messages].reverse().find((m) => !m.system && m.fromConsole === (side === "console"));
  return (
    <div className="flex h-full flex-col">
      <div className="border-b px-5 py-4">
        <div className="flex flex-wrap items-center gap-2"><span className="font-mono text-sm muted">#{data.number}</span><Badge tone={STATUS_TONE[data.status]}>{STATUS_LABEL[data.status]}</Badge><Badge tone={PRIORITY_TONE[data.priority]}>{label(data.priority)}</Badge><Badge>{label(data.category)}</Badge>{data.tenant && <Badge tone="accent">{data.tenant.name}</Badge>}</div>
        <h2 className="mt-1 text-lg font-bold">{data.subject}</h2>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {side === "console" && (
            <>
              <Select className="w-auto!" value={data.status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">{STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</Select>
              <Select className="w-auto!" value={data.priority} onChange={async (e) => { await patch(api, { priority: e.target.value }); mutate(); onChange(); }} aria-label="Priority">{["LOW", "NORMAL", "HIGH", "URGENT"].map((s) => <option key={s} value={s}>{label(s)}</option>)}</Select>
              <Select className="w-auto!" value={data.assigneeId ?? ""} onChange={async (e) => { await patch(api, { assigneeId: e.target.value || null }); mutate(); }} aria-label="Assigned to"><option value="">Unassigned</option>{agents?.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select>
            </>
          )}
          {side === "client" && (data.status === "RESOLVED" || data.status === "CLOSED" ? <Button size="sm" variant="soft" onClick={() => setStatus("OPEN")}>{t("btn.reopen")}</Button> : <><Button size="sm" variant="soft" onClick={() => setStatus("RESOLVED")}>{t("btn.resolve")}</Button><Button size="sm" variant="ghost" onClick={() => setStatus("CLOSED")}>{t("btn.close")}</Button></>)}
        </div>
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto p-5 scroll-thin">
        {data.messages.map((m) => {
          if (m.system) { const [, to] = m.body.split("->"); return <div key={m.id} className="text-center text-xs muted">— {m.author} changed the status to <b>{STATUS_LABEL[to] ?? to}</b> · {fmtDateTime(m.createdAt)} —</div>; }
          const mine = m.fromConsole === (side === "console");
          return (
            <div key={m.id} className={cx("flex", mine && "justify-end")}>
              <div className="max-w-[80%]">
                <div className={cx("mb-0.5 text-[0.7rem] muted", mine && "text-end")}>{m.author} · {fmtDateTime(m.createdAt)}</div>
                <div className={cx("rounded-2xl px-4 py-2.5 text-sm", mine ? "bubble-me" : "bubble-them")}>
                  <div data-no-translate className="whitespace-pre-wrap break-words">{m.body}</div>
                  {m.attachments.map((f) => <a key={f.id} href={fileUrl(f.id)} className="mt-1.5 flex items-center gap-2 rounded-lg bg-black/10 px-2 py-1.5 text-xs font-semibold"><FileText className="size-4" />{f.name} <span className="opacity-70">{fmtSize(f.size)}</span></a>)}
                </div>
                {lastOwn?.id === m.id && seen && new Date(seen) >= new Date(m.createdAt) && <div className="mt-0.5 flex items-center justify-end gap-1 text-[0.68rem] text-(--accent)"><CheckCheck className="size-3.5" />Read {timeAgo(seen)}</div>}
              </div>
            </div>
          );
        })}
        <div ref={end} />
      </div>
      {data.status !== "CLOSED" ? (
        <div className="space-y-2 border-t p-4">
          <Textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write a reply" className="min-h-20" />
          <div className="flex items-center justify-between gap-2"><Attach files={files} setFiles={setFiles} /><Button loading={busy} disabled={!body.trim()} onClick={send} icon={<Send className="size-4" />}>{t("btn.send")}</Button></div>
        </div>
      ) : <p className="border-t p-4 text-center text-sm muted">This ticket is closed. Reopen it to continue the conversation.</p>}
    </div>
  );
}
