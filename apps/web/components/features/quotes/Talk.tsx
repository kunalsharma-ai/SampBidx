"use client";
import { useState } from "react";
import { MessageCircleQuestion, Send } from "lucide-react";
import { Button, Empty, Field, Textarea, useToast } from "@/components/ui";
import { post } from "@/lib/api";
import { cx, fmtDateTime, fmtMoney } from "@/lib/format";
import { CompanyMark } from "../logos/Mark";
import { Picker, useAct } from "../ops/bits";
import type { Row, Space } from "./types";

const WHAT: Record<string, string> = { REPLY: "Answer", CLARIFICATION: "Question", REVISION: "Revision asked for", REVISION_WANTED: "Wants to change the quotation", COUNTER: "Counter offer", BAFO: "Best and final offer asked for", WITHDRAWN: "Withdrawn", REJECTED: "Rejected", CANCELLED: "Cancelled", REOPEN: "Opened again" };
/** Questions and answers with vendors. Each vendor reads only its own part. */
export function Talk({ s, rows, reload }: { s: Space; rows: Row[]; reload: () => Promise<unknown> }) {
  const only = rows.length === 1 ? rows[0] : null; const [to, setTo] = useState<string[]>(only ? [only.id] : []); const [note, setNote] = useState(""); const { act, busy } = useAct(); const toast = useToast(); const live = rows.filter((x) => x.stage !== "CANCELLED"); const own = live.filter((x) => x.requestId === (only?.requestId ?? s.id));
  const talks = rows.map((x) => ({ x, list: s.messages.filter((m) => m.inviteId === x.id && (m.note || m.amount)) })).filter((t) => t.list.length).sort((a, b) => +new Date(b.list[b.list.length - 1].at) - +new Date(a.list[a.list.length - 1].at));
  const send = () => act("msg", async () => { const r = await post<{ mailed: number }>(`/vendor-quotes/${only?.requestId ?? s.id}/messages`, { inviteIds: to, note }); toast({ tone: r.mailed ? "ok" : "info", text: r.mailed ? "Sent. The vendor also gets an e-mail." : "Saved. The vendor sees it on the quotation page." }); setNote(""); await reload(); });
  return (
    <div className="space-y-5">
      {s.rights.send && own.length > 0 && <section className={cx("space-y-3", !only && "vq-panel p-5")}>{!only && <><h3 className="font-extrabold">Write to vendors</h3><Field label="To" icon={null} hint="Several vendors get the same text, each on its own page."><Picker multiple label="To" options={own.map((x) => ({ value: x.id, label: x.vendor.name }))} value={to} onChange={setTo} /></Field>{own.length > 1 && <Button size="sm" variant="ghost" onClick={() => setTo(to.length === own.length ? [] : own.map((x) => x.id))}>{to.length === own.length ? "Choose nobody" : "Choose all"}</Button>}</>}<Field label="Question or answer"><Textarea rows={3} className="!min-h-20" maxLength={4000} value={note} onChange={(e) => setNote(e.target.value)} /></Field><Button loading={busy === "msg"} disabled={!to.length || note.trim().length < 2} icon={<Send className="size-4" />} onClick={send}>Send message</Button></section>}
      {!talks.length && <Empty icon={<MessageCircleQuestion className="size-7" />} title="No messages yet" text="Questions of vendors appear here. Nobody sees what you write with another vendor." />}
      {talks.map(({ x, list }) => <section key={x.id} className={cx(!only && "vq-panel p-5")}>{!only && <h3 className="mb-3 flex items-center gap-2.5 font-extrabold"><CompanyMark id={x.vendor.id} name={x.vendor.name} logo={x.vendor.logoUrl} className="size-8" /><span className="min-w-0 truncate" data-no-translate>{x.vendor.name}</span></h3>}<ul className="space-y-2.5">{list.map((m) => <li key={m.id} className={cx("w-fit max-w-[min(100%,38rem)] rounded-2xl border px-4 py-2.5 text-sm", !m.byVendor && "ms-auto bg-(--surface-2)")}><p className="text-xs muted"><b className="text-(--text)" data-no-translate>{m.byVendor ? x.vendor.name : m.by ?? "You"}</b>{WHAT[m.kind] && <span>, <span>{WHAT[m.kind]}</span></span>}{!m.visibleToVendor && <span>, <span>internal</span></span>}, {fmtDateTime(m.at)}</p>{m.amount && <p className="font-bold" data-no-translate>{fmtMoney(m.amount, m.currency ?? s.bid.currency)}</p>}{m.note && <p className="mt-0.5 whitespace-pre-line break-words" data-no-translate>{m.note}</p>}</li>)}</ul></section>)}
    </div>
  );
}
