"use client";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Eye, Mail, PencilLine, RefreshCw, Save, Send, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { Badge, Button, Field, Input, Modal, Select, Skeleton, Textarea, ToggleRow, errorText, useToast } from "@/components/ui";
import { DeviceSwitch, MailFrame, type Device } from "@/components/studio/shared";
import { ApiError, post } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { fileUrl, uploadFiles } from "@/lib/upload";
import { cx } from "@/lib/format";
import { FileList, UploadButton, type FileMeta } from "../../ops/bits";
import { RichEditor } from "../../mail/Composer";
import { WRITE_HERE } from "@sampbidx/core";
import { newKey } from "../../mail/common";
import { Note } from "./Breakdown";
import { nameOf, type Invite, type MailKind } from "./vendor";

interface Tpl { key: string | null; id: string; name: string; description: string; subject: string; html: string }
interface Setup { templates: Tpl[]; connected: boolean; allowed: boolean; attachments: boolean; maxMb: number; from: string; draft: { subject: string; html: string; cc: string[]; bcc: string[]; templateKey: string | null; files: FileMeta[] } | null }
interface Result { inviteId: string; ok: boolean; status: string; error: string | null }
const START: Record<MailKind, string> = { REQUEST: "VENDOR_PRICING_REQUEST", REMINDER: "VENDOR_FOLLOW_UP", REVISION: "VENDOR_REVISED_QUOTE_REQUEST", CLARIFICATION: "VENDOR_TECHNICAL_CLARIFICATION" };
const TITLE: Record<MailKind, string> = { REQUEST: "Send the pricing request", REMINDER: "Remind the vendor", REVISION: "Ask for a revised quotation", CLARIFICATION: "Ask the vendor a question" };

/** The e-mail to one or more vendors. Every vendor gets its own message; none of them sees another address. */
export function VendorMail({ bidId, invites, kind, files: given = [], onClose, onChanged }: { bidId: string; invites: Invite[]; kind: MailKind; files?: FileMeta[]; onClose: () => void; onChanged: () => void }) {
  const toast = useToast(); const single = invites.length === 1 ? invites[0] : null; const { data: s, error } = useApi<Setup>(`/bids/${bidId}/vendor-pricing/mail${single ? `?inviteId=${single.id}` : ""}`, { revalidateOnFocus: false });
  const [f, setF] = useState<{ template: string; subject: string; html: string; to: string; cc: string; bcc: string; message: string; branding: boolean; signature: boolean } | null>(null); const [files, setFiles] = useState<FileMeta[]>(given); const [copy, setCopy] = useState(false);
  const [look, setLook] = useState<{ html: string; subject: string; missing: string[]; unknown: string[]; leaks: string[]; to: string } | null>(null); const [show, setShow] = useState(false); const [who, setWho] = useState(invites[0]?.id ?? ""); const [device, setDevice] = useState<Device>("desktop"); const [busy, setBusy] = useState<string | null>(null); const [err, setErr] = useState<string | null>(null); const [done, setDone] = useState<Result[] | null>(null);
  // One key for one message: pressing Send twice, or trying again after a lost connection, never sends it twice.
  const key = useRef(newKey()); const seen = useRef("");
  useEffect(() => {
    if (!s || f) return; const d = kind === "REQUEST" ? s.draft : null; const t = s.templates.find((x) => x.key === (d?.templateKey ?? START[kind])) ?? s.templates[0];
    setF({ template: t?.id ?? "", subject: d?.subject ?? t?.subject ?? "", html: d?.html ?? t?.html ?? "", to: single?.email ?? "", cc: d?.cc.join(", ") ?? "", bcc: d?.bcc.join(", ") ?? "", message: "", branding: true, signature: true }); if (d?.files.length) setFiles(d.files); if (d?.cc.length || d?.bcc.length) setCopy(true);
  }, [s, f, kind, single]);
  const asks = !!f && /\{\{\s*message\s*\}\}/.test(f.html);
  const body = f && { inviteIds: invites.map((i) => i.id), kind, subject: f.subject, html: f.html, cc: f.cc, bcc: f.bcc, ...(single && f.to.trim() && f.to.trim() !== single.email ? { to: f.to.trim() } : {}), ...(f.message.trim() ? { message: f.message.trim() } : {}), attachmentIds: files.map((x) => x.id), templateKey: s?.templates.find((x) => x.id === f.template)?.key ?? null, branding: f.branding, signature: f.signature };
  const stamp = JSON.stringify([body, who]);
  useEffect(() => {
    if (!body || !body.html) return; const t = setTimeout(async () => { if (seen.current === stamp) return; seen.current = stamp; try { const r = await post<NonNullable<typeof look>>(`/bids/${bidId}/vendor-pricing/mail/preview`, { ...body, to: undefined, cc: [], bcc: [], inviteIds: [who] }); if (seen.current === stamp) setLook(r); } catch (e) { setErr(errorText(e)); } }, 400);
    return () => clearTimeout(t);
  }, [stamp]); // eslint-disable-line react-hooks/exhaustive-deps
  const put = (p: Partial<NonNullable<typeof f>>) => { setF((x) => x && { ...x, ...p }); setErr(null); };
  const pick = (id: string) => { const t = s!.templates.find((x) => x.id === id); if (t) put({ template: id, subject: t.subject, html: t.html }); };
  const send = async (action: "send" | "draft") => {
    setBusy(action); setErr(null);
    try {
      const r = await post<{ sent: number; waiting: number; failed: number; results: Result[] }>(`/bids/${bidId}/vendor-pricing/mail`, { ...body, action, key: action === "draft" ? newKey() : key.current }); onChanged();
      if (action === "draft") { toast({ tone: "ok", text: "Draft saved" }); onClose(); } else setDone(r.results);
    } catch (e) { setErr(errorText(e)); if (e instanceof ApiError && (e.body.missing || e.body.leaks)) setShow(false); }
    setBusy(null);
  };
  const retry = async () => { key.current = newKey(); const left = done!.filter((x) => bad(x)).map((x) => x.inviteId); setBusy("retry"); try { const r = await post<{ results: Result[] }>(`/bids/${bidId}/vendor-pricing/mail`, { ...body, inviteIds: left, action: "send", key: key.current }); setDone(done!.map((x) => r.results.find((y) => y.inviteId === x.inviteId) ?? x)); onChanged(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(null); };
  const bad = (x: Result) => ["FAILED", "BOUNCED", "CANCELLED"].includes(x.status);

  if (done) return (
    <Modal open onClose={onClose} icon={Mail} title={done.every((x) => x.ok) ? "Sent" : "Result"} footer={<>{done.some(bad) && <Button variant="outline" loading={busy === "retry"} icon={<RefreshCw className="size-4" />} onClick={retry}>Try again</Button>}<Button onClick={onClose}>Done</Button></>}>
      <ul className="space-y-2.5" role="status">{done.map((x) => { const i = invites.find((y) => y.id === x.inviteId)!; return <li key={x.inviteId} className="flex items-start gap-3 rounded-xl border p-3 text-sm">{x.ok ? <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-(--ok)" /> : bad(x) ? <AlertTriangle className="mt-0.5 size-5 shrink-0 text-(--bad)" /> : <RefreshCw className="mt-0.5 size-5 shrink-0 text-(--warn)" />}<div className="min-w-0 flex-1"><b data-no-translate>{nameOf(i)}</b><div className="text-xs muted">{x.ok ? "Accepted by your mail server" : bad(x) ? "Not sent" : "Waiting, it is sent automatically"}</div>{x.error && <p className="mt-1 break-words text-xs">{x.error}</p>}</div></li>; })}</ul>
    </Modal>
  );
  const open = look ? [...new Set([...look.missing, ...look.unknown])] : []; const block = !s?.allowed ? "You do not have permission to send e-mails to vendors" : !s.connected ? "No mail connection yet" : !f?.subject.trim() ? "Add a subject" : (asks && !f!.message.trim()) || f!.html.includes(WRITE_HERE) ? "Write your message" : open.length ? "Some placeholders have no value" : look?.leaks.length ? "The e-mail names somebody a vendor must not see" : null;
  return (
    <Modal open wide onClose={onClose} icon={Mail} title={TITLE[kind]} text={invites.length > 1 ? "Each vendor gets its own e-mail." : undefined} footer={<><span className="me-auto self-center text-xs text-(--warn)">{f && block}</span>{kind === "REQUEST" && <Button variant="ghost" loading={busy === "draft"} disabled={!f || !s?.allowed} icon={<Save className="size-4" />} onClick={() => send("draft")}>Save draft</Button>}<Button variant="soft" disabled={!f} icon={show ? <PencilLine className="size-4" /> : <Eye className="size-4" />} onClick={() => setShow(!show)}>{show ? "Edit" : "Preview"}</Button><Button loading={busy === "send"} disabled={!f || !!block} icon={<Send className="size-4" />} onClick={() => send("send")}>{invites.length > 1 ? "Send to all" : "Send"}</Button></>}>
      {error ? <Note tone="bad">{errorText(error)}</Note> : !s || !f ? <Skeleton className="h-96" /> : <div className="space-y-4">
        {err && <Note tone="bad">{err}</Note>}{!s.connected && <Note tone="warn">Your organisation has no working mail connection. <Link className="font-semibold text-(--accent)" href="/app/email">Connect it</Link>, or send the vendor link another way and record the answer here.</Note>}
        {look && look.leaks.length > 0 && <Note tone="bad"><b>Vendors must not see your client or other vendors.</b> <span>Take this out of the text</span>: <b data-no-translate>{look.leaks.join(", ")}</b></Note>}
        {open.length > 0 && !(open.length === 1 && open[0] === "message") && <Note tone="warn"><span>These placeholders have no value. Fill them in or remove them</span>: <b data-no-translate>{open.map((x) => `{{${x}}}`).join(", ")}</b></Note>}
        {show ? <div className="space-y-3"><div className="flex flex-wrap items-center justify-between gap-3">{invites.length > 1 ? <Select aria-label="Preview for" className="w-56!" value={who} onChange={(e) => setWho(e.target.value)}>{invites.map((i) => <option key={i.id} value={i.id}>{nameOf(i)}</option>)}</Select> : <span />}<DeviceSwitch value={device} onChange={setDevice} /></div>{look ? <><p className="text-sm"><span className="muted">Subject</span>: <b data-no-translate>{look.subject}</b></p><MailFrame html={look.html} device={device} /></> : <Skeleton className="h-96" />}</div> : <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="To" hint={single ? undefined : "One separate e-mail for each address."} className={single ? undefined : "sm:col-span-2"}>{single ? <><Input type="email" list="vendor-contacts" value={f.to} onChange={(e) => put({ to: e.target.value })} /><datalist id="vendor-contacts">{single.vendor?.contacts.filter((c) => c.email).map((c) => <option key={c.id} value={c.email!}>{c.name}</option>)}</datalist></> : <div className="flex flex-wrap gap-1.5 rounded-xl border p-2.5">{invites.map((i) => <Badge key={i.id} tone="info"><span data-no-translate>{nameOf(i)}: {i.email}</span></Badge>)}</div>}</Field>
            <Field label="Template"><Select value={f.template} onChange={(e) => pick(e.target.value)}>{s.templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Field>
            {copy ? <><Field label="CC"><Input value={f.cc} onChange={(e) => put({ cc: e.target.value })} /></Field><Field label="BCC"><Input value={f.bcc} onChange={(e) => put({ bcc: e.target.value })} /></Field></> : <button type="button" className={cx("self-end pb-2 text-start text-sm font-semibold text-(--accent)")} onClick={() => setCopy(true)}>Add CC or BCC</button>}
            <Field label="Subject" required className="sm:col-span-2"><Input value={f.subject} onChange={(e) => put({ subject: e.target.value })} /></Field>
            {asks && <Field label="Your message" required hint="Appears in the e-mail where the template says so." className="sm:col-span-2"><Textarea rows={3} autoFocus value={f.message} onChange={(e) => put({ message: e.target.value })} /></Field>}
          </div>
          <div><div className="mb-1.5 text-[0.8rem] font-semibold">Text</div><RichEditor html={f.html} onChange={(html) => put({ html })} onImage={async (file) => { try { const [u] = await uploadFiles([file], "email"); return fileUrl(u.id); } catch (e) { toast({ tone: "bad", text: errorText(e) }); return null; } }} /></div>
          <div className="grid gap-3 sm:grid-cols-2"><div className="rounded-xl border p-3"><ToggleRow checked={f.branding} onChange={(v) => put({ branding: v })} label="Logo and company design" /></div><div className="rounded-xl border p-3"><ToggleRow checked={f.signature} onChange={(v) => put({ signature: v })} label="Signature" /></div></div>
          {s.attachments && <div className="space-y-2"><div className="flex flex-wrap items-center gap-3"><span className="text-[0.8rem] font-semibold">Attachments</span><UploadButton scope="procurement" onDone={(x) => setFiles((y) => [...y, ...x])} /></div><FileList files={files} onRemove={(id) => setFiles(files.filter((x) => x.id !== id))} /></div>}
          <p className="flex items-start gap-1.5 text-xs muted"><ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-(--ok)" />Each vendor gets its own message and link. The name of your client is checked before sending.</p>
        </>}
      </div>}
    </Modal>
  );
}
