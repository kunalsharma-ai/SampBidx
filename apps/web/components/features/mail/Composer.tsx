"use client";
import { TermsAttachment } from "../terms/TermsAttachment";
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { motion, AnimatePresence } from "motion/react";
import {
  AlertTriangle, Bold, CalendarClock, Eraser, Eye, FileText, Heading2, ImagePlus, Italic, Link2, List, ListOrdered, Paperclip, Quote, Save, Send, Strikethrough, Underline, Upload, X,
} from "lucide-react";
import { Button, Empty, Field, Input, Modal, Select, Toggle, ToggleRow, errorText, useToast } from "@/components/ui";
import { api, del, post, put } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { cx, fmtDateTime, fromField, toField, dayOf, zoneHint } from "@/lib/format";
import { fileUrl, fmtSize, uploadFiles, type UploadedFile } from "@/lib/upload";
import { ConnectionStatus, QuotaBar, newKey, splitList, type Message, type Overview } from "./common";
import { APP } from "@/lib/routing";
import { DeviceSwitch, MailFrame, type Device } from "@/components/studio/shared";
import { MAIL_PURPOSES, namesPrice, WRITE_HERE, type MailPurpose } from "@sampbidx/core";
import { ChainChoice, type ChainKind, type ComposeInfo } from "./Chain";
import { FollowUpPanel, NO_FOLLOW_UP, type FollowUpPick } from "./FollowUpPanel";
import { One } from "@/components/features/ops/bits";
import { CATS, catOf } from "./Templates";


interface Template { designed?: boolean; id: string; key?: string | null; name: string; category: string; stage?: string | null; subject: string; html: string; active: boolean; builtIn: boolean }
interface TemplatesResp { templates: Template[]; placeholders: { key: string; label: string; sample: string }[]; canCreate: boolean }

const ALLOWED = ["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "csv", "txt", "jpg", "jpeg", "png", "gif", "webp", "zip"];
const FONTS = [
  { label: "Default", value: "" },
  { label: "Arial", value: "Arial, Helvetica, sans-serif" },
  { label: "Georgia", value: "Georgia, serif" },
  { label: "Verdana", value: "Verdana, Geneva, sans-serif" },
  { label: "Times", value: "'Times New Roman', Times, serif" },
  { label: "Courier", value: "'Courier New', monospace" },
];
const SIZES = [{ label: "Small", value: "2" }, { label: "Normal", value: "3" }, { label: "Large", value: "5" }, { label: "Huge", value: "6" }];
const placeholderKeys = (...parts: string[]) => [...new Set(parts.join(" ").match(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi)?.map((m) => m.replace(/[{}\s]/g, "")) ?? [])];
const AUTO_VARS = new Set(["sender_name", "company_name", "workspace_name", "login_url"]);

/** Rich text area using the browser's editing commands; the server sanitises the HTML again before storing or sending. */
export function RichEditor({ html, onChange, onImage, disabled }: { html: string; onChange: (h: string) => void; onImage: (f: File) => Promise<string | null>; disabled?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const last = useRef(html);
  const [linkOpen, setLinkOpen] = useState(false);
  const [link, setLink] = useState("https://");
  const saved = useRef<Range | null>(null);
  useEffect(() => {
    if (ref.current && html !== last.current) { ref.current.innerHTML = html; last.current = html; }
  }, [html]);
  useEffect(() => { if (ref.current && !ref.current.innerHTML) ref.current.innerHTML = html; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const sync = () => { const h = ref.current?.innerHTML ?? ""; last.current = h; onChange(h); };
  const cmd = (c: string, v?: string) => { ref.current?.focus(); document.execCommand("styleWithCSS", false, "true"); document.execCommand(c, false, v); sync(); };
  const keepSel = () => { const s = window.getSelection(); saved.current = s && s.rangeCount ? s.getRangeAt(0) : null; };
  const restore = () => { const s = window.getSelection(); if (saved.current && s) { s.removeAllRanges(); s.addRange(saved.current); } };
  const insertImage = async (f: File) => {
    const url = await onImage(f);
    if (!url) return;
    ref.current?.focus(); restore();
    document.execCommand("insertHTML", false, `<img src="${url}" alt="${f.name.replace(/"/g, "")}" style="max-width:100%;height:auto" />`);
    sync();
  };
  const Tool = ({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) => (
    <button type="button" title={label} aria-label={label} disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={onClick} className="grid size-8 place-items-center rounded-md transition hover:bg-(--surface-solid) hover:text-(--accent) disabled:opacity-40">{icon}</button>
  );
  return (
    <div className={cx("overflow-hidden rounded-(--radius-sm) border bg-(--surface-solid) focus-within:ring-2 focus-within:ring-(--ring)", disabled && "opacity-60")}>
      <div className="flex flex-wrap items-center gap-0.5 border-b bg-(--surface-2) px-2 py-1.5">
        <select aria-label="Font" disabled={disabled} className="h-8 rounded-md border bg-(--surface-solid) px-2 text-xs" onChange={(e) => { if (e.target.value) cmd("fontName", e.target.value); e.target.value = ""; }} defaultValue="">
          {FONTS.map((f) => <option key={f.label} value={f.value}>{f.value ? f.label : "Font"}</option>)}
        </select>
        <select aria-label="Size" disabled={disabled} className="h-8 rounded-md border bg-(--surface-solid) px-2 text-xs" onChange={(e) => { if (e.target.value) cmd("fontSize", e.target.value); e.target.value = ""; }} defaultValue="">
          <option value="">Size</option>{SIZES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
        <span className="mx-1 h-5 w-px bg-(--border)" />
        <Tool icon={<Bold className="size-4" />} label="Bold" onClick={() => cmd("bold")} />
        <Tool icon={<Italic className="size-4" />} label="Italic" onClick={() => cmd("italic")} />
        <Tool icon={<Underline className="size-4" />} label="Underline" onClick={() => cmd("underline")} />
        <Tool icon={<Strikethrough className="size-4" />} label="Strikethrough" onClick={() => cmd("strikeThrough")} />
        <label title="Text colour" className="relative grid size-8 cursor-pointer place-items-center rounded-md hover:bg-(--surface-solid)">
          <span className="size-4 rounded-full border bg-gradient-to-br from-rose-500 via-amber-400 to-sky-500" />
          <input type="color" aria-label="Text colour" disabled={disabled} className="absolute inset-0 cursor-pointer opacity-0" onChange={(e) => cmd("foreColor", e.target.value)} />
        </label>
        <span className="mx-1 h-5 w-px bg-(--border)" />
        <Tool icon={<Heading2 className="size-4" />} label="Heading" onClick={() => cmd("formatBlock", "h3")} />
        <Tool icon={<Quote className="size-4" />} label="Quote" onClick={() => cmd("formatBlock", "blockquote")} />
        <Tool icon={<List className="size-4" />} label="Bulleted list" onClick={() => cmd("insertUnorderedList")} />
        <Tool icon={<ListOrdered className="size-4" />} label="Numbered list" onClick={() => cmd("insertOrderedList")} />
        <span className="mx-1 h-5 w-px bg-(--border)" />
        <Tool icon={<Link2 className="size-4" />} label="Insert link" onClick={() => { keepSel(); setLinkOpen(true); }} />
        <label title="Insert image" className={cx("grid size-8 cursor-pointer place-items-center rounded-md hover:bg-(--surface-solid) hover:text-(--accent)", disabled && "pointer-events-none opacity-40")} onMouseDown={keepSel}>
          <ImagePlus className="size-4" />
          <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void insertImage(f); }} />
        </label>
        <Tool icon={<Eraser className="size-4" />} label="Clear formatting" onClick={() => { cmd("removeFormat"); cmd("formatBlock", "p"); }} />
      </div>
      <div
        ref={ref}
        role="textbox"
        aria-multiline="true"
        aria-label="Message"
        contentEditable={!disabled}
        suppressContentEditableWarning
        data-no-translate
        onInput={sync}
        onBlur={sync}
        onPaste={(e) => {
          const img = [...e.clipboardData.files].find((f) => f.type.startsWith("image/"));
          if (img) { e.preventDefault(); keepSel(); void insertImage(img); }
        }}
        className="mail-editor min-h-64 max-h-[60vh] overflow-y-auto px-4 py-3 text-sm leading-relaxed outline-none [&_a]:text-(--accent) [&_a]:underline [&_blockquote]:border-s-4 [&_blockquote]:ps-3 [&_blockquote]:muted [&_h3]:text-lg [&_h3]:font-bold [&_ol]:list-decimal [&_ol]:ps-6 [&_ul]:list-disc [&_ul]:ps-6"
      />
      <Modal open={linkOpen} onClose={() => setLinkOpen(false)} title="Insert link" footer={<Button onClick={() => { setLinkOpen(false); ref.current?.focus(); restore(); if (/^(https?:|mailto:)/i.test(link)) { document.execCommand("createLink", false, link); sync(); } }}>Insert</Button>}>
        <Field label="Web address" hint="Starts with https:// or mailto:"><Input value={link} onChange={(e) => setLink(e.target.value)} autoFocus /></Field>
      </Modal>
    </div>
  );
}

function AddressField({ label, value, onChange, error, extra }: { label: string; value: string; onChange: (v: string) => void; error?: string; extra?: React.ReactNode }) {
  const list = splitList(value);
  const bad = list.filter((x) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x));
  return (
    <div className="flex items-start gap-3 border-b py-2">
      <span className="w-16 shrink-0 pt-2 text-xs font-bold uppercase tracking-wide muted">{label}</span>
      <div className="min-w-0 flex-1">
        <input data-no-translate value={value} onChange={(e) => onChange(e.target.value)} placeholder="name@company.com, another@company.com" className="w-full bg-transparent py-1.5 text-sm outline-none" aria-label={label} />
        {(bad.length > 0 || error) && <p className="text-xs text-(--bad)">{error ?? `Check: ${bad.join(", ")}`}</p>}
        {list.length > 1 && !bad.length && <p className="text-[0.7rem] muted">{list.length} recipients</p>}
      </div>
      {extra}
    </div>
  );
}

/** Full composer: rich text, attachments, templates with placeholders, signature, schedule, preview and confirmation. */
export function Composer({ ov, reload }: { ov: Overview; reload: () => void }) {
  const toast = useToast();
  const router = useRouter();
  const params = useSearchParams();
  const draftId = params.get("draft");
  const wanted = params.get("template");
  const { data: tpl } = useApi<TemplatesResp>("/mail/templates");
  const [f, setF] = useState({ to: "", cc: "", bcc: "", subject: "", html: "", replyTo: ov.settings.replyTo ?? "", includeSignature: true, branding: true, quotation: null as boolean | null, source: (ov.settings.source ?? "ORG") as "ORG" | "PERSONAL", configId: "", templateId: "", bidId: params.get("bid") ?? "", purpose: (params.get("purpose") && (params.get("purpose") as string) in MAIL_PURPOSES ? params.get("purpose") : "INITIAL_BID") as MailPurpose, chain: "continue" as ChainKind, conversationId: null as string | null });
  const [follow, setFollow] = useState<FollowUpPick>(NO_FOLLOW_UP);
  const { data: bids } = useApi<{ id: string; ref?: string | null; title: string; client?: { name: string } }[]>("/bids");
  const { data: info, mutate: reloadInfo } = useApi<ComposeInfo>(f.bidId ? `/bids/${f.bidId}/compose?purpose=${f.purpose}` : null);
  /** The addresses filled in last; only those are replaced when the chain changes, never what somebody typed. */
  const filled = useRef({ to: "", cc: "", bcc: "" });
  const [live, setLive] = useState<{ html: string; missing: string[]; known: Record<string, string> } | null>(null);
  const [vars, setVars] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [showCc, setShowCc] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [when, setWhen] = useState("");
  const [preview, setPreview] = useState<{ subject: string; html: string; missing: string[]; unknown: string[] } | null>(null);
  const [confirm, setConfirm] = useState<"send" | "schedule" | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [device, setDevice] = useState<Device>("desktop"); const [drag, setDrag] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loadedDraft, setLoadedDraft] = useState<string | null>(null);
  const key = useRef(newKey());
  const p = ov.policy;
  const limits = p.limits;
  const sending = ov.sending;
  const canChoose = p.mode === "CHOOSE" && ov.personal.some((c) => c.active);
  const ownConnections = ov.personal.filter((c) => c.active && c.status !== "DISCONNECTED");

  // Open an existing draft (from the mailbox or "Duplicate").
  useEffect(() => {
    if (!draftId || loadedDraft === draftId) return;
    setLoadedDraft(draftId);
    api<Message>(`/mail/messages/${draftId}`).then((m) => {
      setF((x) => ({ ...x, to: m.to.join(", "), cc: m.cc.join(", "), bcc: m.bcc.join(", "), subject: m.subject, html: m.html ?? (m.text ? `<p>${m.text.replace(/[<>&]/g, "").replace(/\n/g, "<br>")}</p>` : ""), replyTo: m.replyTo ?? x.replyTo, branding: m.templateKey !== "PLAIN", templateId: m.templateId ?? x.templateId, source: (m.source as "ORG" | "PERSONAL") ?? x.source, configId: m.configId ?? "", bidId: m.bidId ?? "", purpose: m.purpose ?? x.purpose, chain: m.followUp?.chain ?? "continue", conversationId: m.conversationId ?? null }));
      setFollow({ ...NO_FOLLOW_UP, ...(m.followUp ? { on: m.followUp.on ?? null, at: m.followUp.at ?? null, template: m.followUp.template ?? null, assigneeId: m.followUp.assigneeId ?? null } : {}) });
      setShowCc(!!(m.cc.length || m.bcc.length));
      setFiles(m.attachments ?? []);
    }).catch((e) => toast({ tone: "bad", text: errorText(e) }));
  }, [draftId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Recipients come from the conversation, or from the client's contacts when a new one starts.
  useEffect(() => {
    if (!info || info.bid.id !== f.bidId || (draftId && loadedDraft !== draftId)) return;
    const from = f.chain === "continue" && info.recipients.chain ? info.recipients.chain : info.recipients.fresh; const to = from.to.join(", "), cc = from.cc.join(", "), bcc = from === info.recipients.fresh ? info.recipients.fresh.bcc.join(", ") : "";
    setF((x) => { const free = (now: string, last: string) => !now.trim() || now === last; const next = { ...x, to: free(x.to, filled.current.to) ? to : x.to, cc: free(x.cc, filled.current.cc) ? cc : x.cc, bcc: free(x.bcc, filled.current.bcc) ? bcc : x.bcc }; if (next.cc || next.bcc) setShowCc(true); filled.current = { to: next.to === to ? to : filled.current.to, cc: next.cc === cc ? cc : filled.current.cc, bcc: next.bcc === bcc ? bcc : filled.current.bcc }; return next; });
  }, [info, f.chain, f.bidId]); // eslint-disable-line react-hooks/exhaustive-deps
  const conversation = info ? info.conversations.find((c) => c.id === f.conversationId) ?? info.conversation : null;
  const lockedSubject = f.bidId && f.chain === "continue" && conversation ? (conversation.id === info?.conversation?.id ? info.conversation.replySubject : /^re\s*:/i.test(conversation.subject) ? conversation.subject : `Re: ${conversation.subject}`) : null;
  const subject = lockedSubject ?? f.subject;

  const needed = useMemo(() => placeholderKeys(f.subject, f.html).filter((k) => !AUTO_VARS.has(k)), [f.subject, f.html]);
  const known = useMemo(() => new Map((tpl?.placeholders ?? []).map((x) => [x.key, x])), [tpl]);
  const totalSize = files.reduce((s, x) => s + x.size, 0);
  const written = new Set([f.to, f.cc, f.bcc].flatMap((l) => splitList(l.toLowerCase()))); const stale = f.bidId ? (info?.warnings ?? []).filter((w) => written.has(w.email)) : [];
  const recipients = splitList(f.to).length + splitList(f.cc).length + splitList(f.bcc).length;

  const addFiles = useCallback(async (list: FileList | File[]) => {
    const arr = [...list];
    if (!p.features.attachments) return toast({ tone: "bad", text: "A Super Admin has not allowed attachments" });
    const rejected = arr.filter((x) => !ALLOWED.includes(x.name.split(".").pop()?.toLowerCase() ?? ""));
    if (rejected.length) toast({ tone: "bad", text: `Not allowed: ${rejected.map((x) => x.name).join(", ")}. Use PDF, Word, Excel, PowerPoint, CSV, images or ZIP.` });
    const ok = arr.filter((x) => !rejected.includes(x));
    if (!ok.length) return;
    if (totalSize + ok.reduce((s, x) => s + x.size, 0) > limits.maxAttachmentMb * 1048576) return toast({ tone: "bad", text: `Attachments can be at most ${limits.maxAttachmentMb} MB in total` });
    setBusy("upload");
    try { const up = await uploadFiles(ok, "email"); setFiles((x) => [...x, ...up]); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } finally { setBusy(null); }
  }, [p.features.attachments, totalSize, limits.maxAttachmentMb, toast]);

  const uploadImage = async (file: File) => {
    try { const [up] = await uploadFiles([file], "email"); return fileUrl(up.id); } catch (e) { toast({ tone: "bad", text: errorText(e) }); return null; }
  };

  const useTemplate = (id: string) => {
    const t = tpl?.templates.find((x) => x.id === id);
    setF((x) => ({ ...x, templateId: id, ...(t ? { subject: t.subject, html: t.html } : {}) }));
  };
  // A template chosen in the design studio opens here ready to send.
  useEffect(() => { if (wanted && tpl) useTemplate(wanted); }, [wanted, !!tpl]); // eslint-disable-line react-hooks/exhaustive-deps, react-hooks/rules-of-hooks
  /** A designed e-mail keeps its layout; people fill in its values and see the finished message. */
  const chosen = tpl?.templates.find((t) => t.id === f.templateId);
  // Every e-mail with a price takes the quotation along, unless the person switches it off.
  const pricing = !!f.bidId && !!info?.quotation && (namesPrice(f.subject, f.html) || chosen?.category === "CLIENT" || ["INITIAL_BID", "QUOTATION", "REVISED_QUOTATION", "UPDATED_PROPOSAL", "COMMERCIAL_PROPOSAL", "NEGOTIATION"].includes(f.purpose)); const attachQuotation = !!info?.quotation && !!f.bidId && (f.quotation ?? pricing);
  const byServer = !!f.bidId; // with a bid chosen the server fills its values and knows what is still missing
  const designed = !!tpl?.templates.find((t) => t.id === f.templateId)?.designed || /<!doctype|<html/i.test(f.html.slice(0, 200));
  useEffect(() => {
    if (!designed && !byServer) return;
    const t = setTimeout(() => { post<{ html: string; missing: string[]; known: Record<string, string> }>("/mail/preview", { subject: f.subject, html: f.html, vars: Object.fromEntries(Object.entries(vars).filter(([, v]) => v.trim())), includeSignature: f.includeSignature, branding: f.branding, templateId: f.templateId || null, bidId: f.bidId || null, to: splitList(f.to).filter((x) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)) }).then(setLive).catch(() => setLive(null)); }, 400);
    return () => clearTimeout(t);
  }, [designed, byServer, f.subject, f.html, f.includeSignature, f.branding, f.templateId, f.bidId, f.to, vars]);

  const body = (action?: string) => ({
    to: splitList(f.to), cc: splitList(f.cc), bcc: splitList(f.bcc), subject, html: f.html, attachmentIds: files.map((x) => x.id),
    source: canChoose ? f.source : null, configId: f.configId || null, templateId: f.templateId || null, bidId: f.bidId || null, vars: Object.fromEntries(Object.entries(vars).filter(([, v]) => v.trim())),
    replyTo: f.replyTo || null, includeSignature: f.includeSignature, branding: f.branding, attachQuotation, idempotencyKey: key.current,
    ...(f.bidId ? { purpose: f.purpose, chain: f.chain, conversationId: f.chain === "continue" ? f.conversationId : null, followUp: follow } : {}),
    ...(action ? { action } : {}), ...(action === "schedule" && when ? { scheduledAt: fromField(when).toISOString() } : {}),
  });

  const reset = () => {
    setF((x) => ({ ...x, to: "", cc: "", bcc: "", subject: "", html: "", templateId: "", bidId: "", chain: "continue", conversationId: null })); setFollow(NO_FOLLOW_UP); filled.current = { to: "", cc: "", bcc: "" }; setVars({}); setFiles([]); setWhen(""); setErrors({});
    key.current = newKey();
    if (draftId) router.replace(`${APP}/email/compose`);
  };

  const fail = (e: unknown) => {
    const fields = (e as { fields?: { path: string; message: string }[] }).fields ?? [];
    setErrors(Object.fromEntries(fields.map((x) => [x.path, x.message])));
    toast({ tone: "bad", text: errorText(e) });
  };

  const submit = async (action: "send" | "schedule" | "draft") => {
    setBusy(action); setErrors({});
    try {
      if (action === "draft" && draftId) {
        await put(`/mail/messages/${draftId}`, body());
        toast({ tone: "ok", text: "Draft saved" });
        return;
      }
      const r = await post<{ ok: boolean; queued: boolean; message?: string; id: string; status: string }>("/mail/messages", body(action));
      if (draftId && action !== "draft") await del(`/mail/messages/${draftId}`).catch(() => undefined);
      if (action === "draft") { toast({ tone: "ok", text: "Draft saved" }); router.replace(`${APP}/email/compose?draft=${r.id}`); key.current = newKey(); return; }
      if (action === "schedule") toast({ tone: "ok", text: `Scheduled for ${fmtDateTime(when)}` });
      else if (r.ok) toast({ tone: "ok", text: "Sent. The mail server accepted your email." });
      else toast({ tone: "info", text: `Not sent yet: ${r.message ?? "the mail server is not reachable"}. SampBidX will retry automatically; see Outbox.` });
      reset(); reload();
    } catch (e) { fail(e); } finally { setBusy(null); setConfirm(null); setScheduleOpen(false); }
  };

  const ask = (action: "send" | "schedule") => (ov.settings.confirmBeforeSend ? setConfirm(action) : submit(action));

  const showPreview = async () => {
    setBusy("preview");
    try { setPreview(await post("/mail/preview", { subject, html: f.html, vars, includeSignature: f.includeSignature, branding: f.branding, source: canChoose ? f.source : null, configId: f.configId || null, templateId: f.templateId || null, bidId: f.bidId || null })); }
    catch (e) { fail(e); } finally { setBusy(null); }
  };

  // Of a designed e-mail only the server knows which values its conditions really need.
  const asked = designed || byServer ? [...new Set([...(live?.missing ?? []), ...Object.keys(vars)])].filter((k) => known.has(k)) : needed;
  if (!p.features.compose) return <Empty icon={<Send className="size-6" />} title="Composing is switched off for you" text="A Super Admin has not allowed sending email from SampBidX. You can still see your history if it is shared with you." />;

  const ready = !!sending && sending.status === "CONNECTED" && sending.active;
  const unwritten = f.html.includes(WRITE_HERE);
  const canSend = !unwritten && !!f.to.trim() && !!subject.trim() && !!f.html.replace(/<[^>]+>/g, "").trim() && !p.suspended;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
      <motion.div
        initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
        className={cx("card relative p-5 sm:p-6", drag && "ring-2 ring-(--accent)")}
        onDragOver={(e: DragEvent) => { e.preventDefault(); if (e.dataTransfer.types.includes("Files")) setDrag(true); }}
        onDragLeave={(e: DragEvent) => { if (e.currentTarget === e.target) setDrag(false); }}
        onDrop={(e: DragEvent) => { e.preventDefault(); setDrag(false); if (e.dataTransfer.files.length) void addFiles(e.dataTransfer.files); }}
      >
        <AnimatePresence>{drag && <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="pointer-events-none absolute inset-0 z-10 grid place-items-center rounded-(--radius) bg-(--surface-solid)/90 text-center"><div><Upload className="mx-auto mb-2 size-8 text-(--accent)" /><b>Drop files to attach</b><p className="text-xs muted">Up to {limits.maxAttachmentMb} MB in total</p></div></motion.div>}</AnimatePresence>
        {p.suspended && <div className="mb-4 flex items-center gap-3 rounded-(--radius-sm) border border-(--bad) bg-(--surface-2) px-4 py-3 text-sm"><AlertTriangle className="size-5 shrink-0 text-(--bad)" /><span>{p.suspended}</span></div>}
        {!p.suspended && !ready && (
          <div className="mb-4 flex flex-wrap items-center gap-3 rounded-(--radius-sm) border border-(--warn) bg-(--surface-2) px-4 py-3 text-sm">
            <AlertTriangle className="size-5 shrink-0 text-(--warn)" />
            <span className="flex-1">{sending ? "The SMTP connection has not passed a test yet. Emails wait in the Outbox and are retried until it works." : "No working SMTP connection is available, so emails cannot be sent yet."}</span>
            <Button size="sm" variant="soft" onClick={() => router.push(`${APP}/email/${ov.level === "super" ? "connections" : "settings"}`)}>Open SMTP settings</Button>
          </div>
        )}
        {draftId && <div className="mb-3 text-xs font-semibold text-(--accent)">Editing a draft</div>}
        <div className="mb-4 grid gap-3 sm:grid-cols-2">
          {tpl && <Field label="Template" hint={chosen?.category === "FOLLOW_UP" || !chosen ? undefined : "Change the text below as you like. The template stays as it is."} className="sm:col-span-2"><Select aria-label="Template" value={f.templateId} onChange={(e) => useTemplate(e.target.value)}>
            <option value="">No template: an empty e-mail</option>
            {[...new Set([...Object.keys(CATS), ...tpl.templates.map((t) => t.category)])].map((k) => [k, tpl.templates.filter((t) => t.active && t.category === k && k !== "ACCOUNT")] as const).filter(([, l]) => l.length).map(([k, l]) => <optgroup key={k} label={catOf(k).label}>{l.map((t) => <option key={t.id} value={t.id}>{t.name}{t.designed ? " (design)" : ""}</option>)}</optgroup>)}
          </Select></Field>}
          <Field label="About this bid" hint={f.bidId ? undefined : "Choose a bid to use its e-mail chain and follow-ups"}><One label="Bid" placeholder="No bid: a separate e-mail" options={(bids ?? []).map((b) => ({ value: b.id, label: [b.ref, b.title].filter(Boolean).join(" · "), hint: b.client?.name }))} value={f.bidId} onChange={(bidId) => { setF((x) => ({ ...x, bidId, conversationId: null })); setFollow(NO_FOLLOW_UP); }} /></Field>
          {f.bidId && <Field label="What is this e-mail?"><Select value={f.purpose} onChange={(e) => { setF((x) => ({ ...x, purpose: e.target.value as MailPurpose })); setFollow(NO_FOLLOW_UP); }}>{Object.entries(MAIL_PURPOSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>}
        </div>
        {f.bidId && <div className="mb-4 empty:hidden"><TermsAttachment bidId={f.bidId} purpose={f.purpose} /></div>}
        {f.bidId && (info ? <div className="mb-5"><ChainChoice info={info} value={f.chain} onChange={(chain) => setF((x) => ({ ...x, chain }))} reload={() => reloadInfo()} chosen={f.conversationId} onChoose={(conversationId) => setF((x) => ({ ...x, conversationId }))} /></div> : <div className="mb-5 h-32 animate-pulse rounded-(--radius-sm) bg-(--surface-2)" />)}
        <div className="rounded-(--radius-sm) border px-4">
          <AddressField label="To" value={f.to} onChange={(v) => setF({ ...f, to: v })} error={errors.to} extra={!showCc ? <button className="mt-2 shrink-0 text-xs font-bold text-(--accent)" onClick={() => setShowCc(true)}>CC / BCC</button> : undefined} />
          {showCc && <><AddressField label="CC" value={f.cc} onChange={(v) => setF({ ...f, cc: v })} /><AddressField label="BCC" value={f.bcc} onChange={(v) => setF({ ...f, bcc: v })} /></>}
          <div className="flex items-center gap-3 py-2">
            <span className="w-16 shrink-0 text-xs font-bold uppercase tracking-wide muted">Subject</span>
            <input data-no-translate value={subject} readOnly={!!lockedSubject} title={lockedSubject ? "Kept, so that the e-mail stays in the conversation" : undefined} onChange={(e) => setF({ ...f, subject: e.target.value })} className={cx("w-full bg-transparent py-1.5 text-sm font-semibold outline-none", lockedSubject && "muted")} aria-label="Subject" placeholder="What is this email about?" />
          </div>
        </div>
        {stale.map((w) => <p key={w.email} role="alert" className="mt-2 flex items-start gap-1.5 text-xs font-semibold text-(--warn)"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" /><span>{w.message}</span></p>)}
        {info && info.contacts.length > 0 && <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs"><span className="muted">Client contacts:</span>{info.contacts.filter((c) => !info.warnings.some((w) => w.email === c.email)).slice(0, 12).map((c) => { const on = [f.to, f.cc, f.bcc].some((l) => splitList(l.toLowerCase()).includes(c.email)); return <button key={c.id} type="button" disabled={on} title={c.email} onClick={() => { setF((x) => { const k = x.to.trim() ? "cc" as const : "to" as const; return { ...x, [k]: [...splitList(x[k]), c.email].join(", ") }; }); setShowCc(true); }} className={cx("rounded-full border px-2.5 py-1 font-semibold transition", on ? "border-transparent bg-(--accent)/12 text-(--accent)" : "hover:border-(--accent)")}><span data-no-translate>{on ? "" : "+ "}{c.name}</span></button>; })}</div>}
        {errors.subject && <p className="mt-1 text-xs text-(--bad)">{errors.subject}</p>}
        {designed ? (
          <div className="mt-4 space-y-3" data-designed-mail>
            <div className="flex flex-wrap items-center gap-3"><span className="flex-1 text-xs muted">Values of the chosen bid are filled in when you send. The design is changed in the design studio.</span></div>
            {live ? <MailFrame html={live.html} className="h-[62vh]" /> : <div className="h-[62vh] animate-pulse rounded-(--radius-sm) bg-(--surface-2)" />}
          </div>
        ) : <div className="mt-4"><RichEditor html={f.html} onChange={(h) => setF((x) => ({ ...x, html: h }))} onImage={uploadImage} /></div>}
        {errors.html && <p className="mt-1 text-xs text-(--bad)">{errors.html}</p>}

        {unwritten && <p className="mt-1 text-xs text-(--warn)">Write your message in place of the sample sentence.</p>}
        {asked.length > 0 && (
          <div className="mt-4 rounded-(--radius-sm) border border-dashed p-4">
            <div className="mb-2 text-sm font-bold">Placeholders</div>
            <p className="mb-3 text-xs muted">Fill these in before sending. Your name, organisation, workspace and login link are filled in for you.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {asked.map((k) => (
                <Field key={k} label={`{{${k}}}`} hint={known.get(k)?.label ?? "Unknown placeholder: remove it or use one from the list"} error={errors[`vars.${k}`]}>
                  <Input value={vars[k] ?? ""} onChange={(e) => setVars({ ...vars, [k]: e.target.value })} placeholder={known.get(k)?.sample} disabled={!known.has(k)} />
                </Field>
              ))}
            </div>
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <label className={cx("flex cursor-pointer items-center gap-1.5 rounded-(--radius-sm) border px-3 py-2 text-xs font-semibold transition hover:border-(--accent)", !p.features.attachments && "pointer-events-none opacity-40")}>
            <Paperclip className="size-3.5" />{busy === "upload" ? "Uploading…" : "Attach files"}
            <input type="file" multiple className="hidden" accept={ALLOWED.map((x) => `.${x}`).join(",")} onChange={(e) => { const l = e.target.files; e.target.value = ""; if (l) void addFiles(l); }} />
          </label>
          <span className="text-xs muted">or drag files here · {fmtSize(totalSize)} of {limits.maxAttachmentMb} MB</span>
        </div>
        {f.bidId && info?.quotation && <div className="mt-3 rounded-(--radius-sm) border p-3"><ToggleRow checked={attachQuotation} onChange={(v) => setF({ ...f, quotation: v })} label="Attach quotation PDF" /><p className="mt-1.5 text-xs muted">The approved quotation in your company design, with every price the client may see.</p></div>}
        {files.length > 0 && (
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {files.map((x) => (
              <motion.div layout key={x.id} initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} className="flex items-center gap-3 rounded-(--radius-sm) border bg-(--surface-2) p-2">
                {x.mime.startsWith("image/") ? <img src={fileUrl(x.id)} alt="" className="size-10 rounded object-cover" /> : <div className="grid size-10 place-items-center rounded bg-(--surface-solid) text-[0.6rem] font-bold uppercase text-(--accent)">{x.name.split(".").pop()}</div>}
                <a href={fileUrl(x.id)} target="_blank" rel="noreferrer" className="min-w-0 flex-1"><div className="truncate text-sm font-semibold" data-no-translate>{x.name}</div><div className="text-xs muted">{fmtSize(x.size)}</div></a>
                <button aria-label="Remove attachment" onClick={() => setFiles(files.filter((y) => y.id !== x.id))} className="rounded p-1 hover:bg-(--surface-solid)"><X className="size-4" /></button>
              </motion.div>
            ))}
          </div>
        )}

        <div className="mt-6 flex flex-wrap items-center gap-2 border-t pt-4">
          <Button icon={<Send className="size-4" />} loading={busy === "send"} disabled={!canSend} onClick={() => ask("send")}>Send now</Button>
          {p.features.schedule && <Button variant="soft" icon={<CalendarClock className="size-4" />} disabled={!canSend} onClick={() => setScheduleOpen(true)}>Schedule</Button>}
          <Button variant="soft" icon={<Eye className="size-4" />} loading={busy === "preview"} onClick={showPreview}>Preview</Button>
          <Button variant="ghost" icon={<Save className="size-4" />} loading={busy === "draft"} onClick={() => submit("draft")}>Save draft</Button>
          <Button variant="ghost" className="ms-auto" onClick={reset}>Discard</Button>
        </div>
      </motion.div>

      <aside className="space-y-4">
        {f.bidId && info && <FollowUpPanel info={info} purpose={f.purpose} value={follow} onChange={setFollow} templates={(tpl?.templates ?? []).filter((t) => t.category === "FOLLOW_UP" && t.active)} />}
        <div className="card p-5">
          <div className="mb-3 text-sm font-bold">Sending from</div>
          {sending ? (
            <div className="space-y-1">
              <div className="truncate font-semibold" data-no-translate>{sending.fromName} &lt;{sending.fromEmail}&gt;</div>
              <div className="flex flex-wrap items-center gap-2 text-xs muted"><ConnectionStatus c={sending} />{sending.source === "PERSONAL" ? "Your own SMTP" : "Organisation SMTP"}</div>
            </div>
          ) : <ConnectionStatus c={null} />}
          {canChoose && (
            <Field label="Send through" className="mt-4">
              <Select value={f.source} onChange={(e) => setF({ ...f, source: e.target.value as "ORG" | "PERSONAL", configId: "" })}>
                <option value="ORG">Organisation SMTP</option><option value="PERSONAL">My own SMTP</option>
              </Select>
            </Field>
          )}
          {(p.mode === "PERSONAL" || (canChoose && f.source === "PERSONAL")) && ownConnections.length > 1 && (
            <Field label="My connection" className="mt-3">
              <Select value={f.configId} onChange={(e) => setF({ ...f, configId: e.target.value })}>
                <option value="">Default ({ownConnections.find((c) => c.isDefault)?.name ?? ownConnections[0].name})</option>
                {ownConnections.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.fromEmail}</option>)}
              </Select>
            </Field>
          )}
          <Field label="Reply-to" className="mt-3"><Input type="email" value={f.replyTo} onChange={(e) => setF({ ...f, replyTo: e.target.value })} placeholder="Optional" /></Field>
          <div className="mt-3 flex items-center justify-between gap-3 text-sm"><span>Logo and company design</span><Toggle checked={f.branding} onChange={(v) => setF({ ...f, branding: v })} label="Logo and company design" /></div>
          <div className="mt-3 flex items-center justify-between gap-3 text-sm"><span>Add my signature</span><Toggle checked={f.includeSignature} onChange={(v) => setF({ ...f, includeSignature: v })} label="Add my signature" /></div>
        </div>
        <div className="card space-y-3 p-5">
          <div className="text-sm font-bold">Your limits</div>
          {limits.perUserDaily > 0 && <QuotaBar label="Today (you)" used={ov.usage.mineToday} limit={limits.perUserDaily} />}
          {limits.perWorkspaceDaily > 0 && ov.level !== "super" && <QuotaBar label="Today (workspace)" used={ov.usage.workspaceToday} limit={limits.perWorkspaceDaily} />}
          <QuotaBar label="Today (organisation)" used={ov.usage.orgToday} limit={limits.daily} />
          {p.features.schedule && limits.maxScheduled > 0 && <QuotaBar label="Scheduled" used={ov.usage.scheduled} limit={limits.maxScheduled} />}
          <p className="text-xs muted">Up to {limits.maxRecipients} recipients per email{recipients ? ` · ${recipients} added` : ""}.</p>
        </div>
      </aside>

      <Modal open={scheduleOpen} onClose={() => setScheduleOpen(false)} title="Schedule this email" footer={<Button loading={busy === "schedule"} disabled={!when} onClick={() => ask("schedule")}>Schedule</Button>}>
        <Field required label="Send at" hint={zoneHint()} error={errors.scheduledAt}><Input type="datetime-local" value={when} min={toField(new Date(Date.now() + 120_000))} onChange={(e) => setWhen(e.target.value)} /></Field>
        <div className="mt-3 flex flex-wrap gap-2">
          {[{ l: "In 1 hour", h: 1 }, { l: "Tomorrow 9:00", h: -1 }, { l: "Monday 9:00", h: -2 }].map((o) => (
            <button key={o.l} className="rounded-full border px-3 py-1 text-xs font-semibold hover:border-(--accent)" onClick={() => {
              if (o.h > 0) return setWhen(toField(new Date(Date.now() + o.h * 3600_000)));
              const d = new Date(`${dayOf(new Date())}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + (o.h === -1 ? 1 : (8 - d.getUTCDay()) % 7 || 7));
              setWhen(`${d.toISOString().slice(0, 10)}T09:00`);
            }}>{o.l}</button>
          ))}
        </div>
      </Modal>

      <Modal open={!!confirm} onClose={() => setConfirm(null)} title={confirm === "schedule" ? "Schedule this email?" : "Send this email?"} footer={<><Button variant="ghost" onClick={() => setConfirm(null)}>Back</Button><Button loading={busy === confirm} onClick={() => confirm && submit(confirm)}>{confirm === "schedule" ? "Schedule" : "Send now"}</Button></>}>
        <dl className="space-y-2 text-sm">
          <div className="flex gap-3"><dt className="w-20 muted">To</dt><dd className="min-w-0 flex-1 break-words" data-no-translate>{splitList(f.to).join(", ")}</dd></div>
          {f.cc && <div className="flex gap-3"><dt className="w-20 muted">CC</dt><dd className="min-w-0 flex-1 break-words" data-no-translate>{splitList(f.cc).join(", ")}</dd></div>}
          {f.bcc && <div className="flex gap-3"><dt className="w-20 muted">BCC</dt><dd className="min-w-0 flex-1 break-words" data-no-translate>{splitList(f.bcc).join(", ")}</dd></div>}
          <div className="flex gap-3"><dt className="w-20 muted">Subject</dt><dd className="flex-1 font-semibold" data-no-translate>{subject}</dd></div>
          {info && <><div className="flex gap-3"><dt className="w-20 shrink-0 muted">Bid</dt><dd className="flex-1" data-no-translate>{info.bid.ref} · {info.client.name}</dd></div>
            {stale.length > 0 && <div className="flex gap-3"><dt className="w-20 shrink-0 muted">Check</dt><dd className="flex-1 font-semibold text-(--warn)">{stale.map((w) => w.message).join(" ")}</dd></div>}
            <div className="flex gap-3"><dt className="w-20 shrink-0 muted">Chain</dt><dd className="flex-1 font-semibold">{f.chain === "continue" && conversation ? "Continues the existing conversation" : "Starts a new conversation"}</dd></div>
            <div className="flex gap-3"><dt className="w-20 shrink-0 muted">Follow-up</dt><dd className="flex-1">{info.bid.closed || !(follow.on ?? (info.followUp.on || !!info.followUp.open)) ? "None" : follow.at || info.followUp.next ? <><b data-no-translate>{fmtDateTime(follow.at ?? info.followUp.next)}</b> · <span>{info.followUp.modeLabel}</span></> : "By the company policy"}</dd></div></>}
          <div className="flex gap-3"><dt className="w-20 muted">Files</dt><dd className="flex-1">{attachQuotation && <span>Quotation PDF{files.length ? ", " : ""}</span>}{files.length ? `${files.length} (${fmtSize(totalSize)})` : attachQuotation ? "" : "None"}</dd></div>
          {confirm === "schedule" && <div className="flex gap-3"><dt className="w-20 muted">When</dt><dd className="flex-1">{fmtDateTime(when)}</dd></div>}
          <div className="flex gap-3"><dt className="w-20 muted">From</dt><dd className="flex-1" data-no-translate>{sending ? sending.fromEmail : "—"}</dd></div>
        </dl>
        <p className="mt-4 text-xs muted">You can turn this check off under My settings.</p>
      </Modal>

      <Modal wide open={!!preview} onClose={() => setPreview(null)} title="Preview">
        {preview && (
          <div>
            {(preview.missing.length > 0 || preview.unknown.length > 0) && <p className="mb-3 rounded-(--radius-sm) bg-(--surface-2) p-3 text-xs">Sample values are shown for: {[...preview.missing, ...preview.unknown].map((k) => `{{${k}}}`).join(", ")}. {preview.unknown.length ? "Unknown placeholders will stop the email from sending." : ""}</p>}
            <div className="mb-3 text-lg font-bold" data-no-translate>{preview.subject || "(no subject)"}</div>
            <div className="mb-3"><DeviceSwitch value={device} onChange={setDevice} /></div><MailFrame html={preview.html} device={device} className="h-[60vh]" />
            {files.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{files.map((x) => <a key={x.id} href={fileUrl(x.id)} target="_blank" rel="noreferrer" className="rounded-full bg-(--surface-2) px-3 py-1 text-xs"><Paperclip className="me-1 inline size-3" />{x.name}</a>)}</div>}
          </div>
        )}
      </Modal>
    </div>
  );
}
