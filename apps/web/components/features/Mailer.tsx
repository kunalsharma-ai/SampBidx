"use client";
import { TermsAttachment, useTermsMail } from "./terms/TermsAttachment";
import { Recipients, inLine, NOTHING_TYPED, linesToRoles, savedRoles, withTyped, type MailContact, type Roles, type Typed } from "./Recipients";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { CalendarClock, Download, FileText, Palette, Paperclip, Save, X, Send, ShieldCheck } from "lucide-react";
import { CLIENT_TEMPLATES, letterBlocks, PLAIN_VISUAL, typedAddresses, type RecipientLists, fillText, pdfDesign, withIds, withPriceTable, WRITE_HERE, type Block } from "@sampbidx/core";
import { Badge, Button, Field, Input, Modal, Select, Skeleton, Textarea, ToggleRow, errorText, useToast } from "@/components/ui";
import { post, put } from "@/lib/api";
import { canDo, canUse, useApi, useMe } from "@/lib/hooks";
import { cx, fmtDateTime, fromField, zoneHint } from "@/lib/format";
import { DesignGallery } from "./quote/DesignGallery";
import { LogoUpload } from "./quote/LogoUpload";
import { ReadyTexts } from "./quote/ReadyTexts";
import { StepBar } from "./bids/Steps";
import { ChainChoice, type ChainKind, type ComposeInfo } from "./mail/Chain";
import { FollowUpPanel, NO_FOLLOW_UP, type FollowUpPick } from "./mail/FollowUpPanel";
import { EmailPreview, useEmailTemplates, useLibrary, useSignatures } from "./Templates";

type Doc = { id: string; ref: string; type: string; typeLabel: string; theme: string; layout: string; version: number; attachmentId: string; createdAt: string; current: boolean };
type Letter = { id: string; key?: string | null; name: string; subject: string; html: string; category: string; active: boolean; designed?: boolean };
type MailDraft = { source: string; subject: string; blocks: Block[]; visual: string; signatureId: string | null; to: string[]; cc: string[]; bcc: string[]; attachPdf: boolean; pdfTheme: string | null };
type BidLite = { id: string; ref: string; title: string; status: string; client: { name: string } };

const LAYOUTS: Record<string, string> = { compact: "Compact", detailed: "Detailed", country_wise: "Country-wise" };
const SECTION_LABEL = (s: string) => ({ qr: "QR code and contact", cover: "Cover page" })[s] ?? s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ");

/** Quotation PDFs of a bid: choose a design, check the two logos, generate. Generated documents never change; a new one is a new version. */
export function DocumentsPanel({ bidId, client, approved, canEdit }: { bidId: string; client: { id: string; name: string }; approved: boolean; canEdit: boolean }) {
  const toast = useToast();
  const { data: me, mutate: reloadMe } = useMe();
  const { data: lib, mutate: reloadLib } = useLibrary();
  const { data: docs, mutate } = useApi<Doc[]>(`/bids/${bidId}/documents`);
  const { data: company, mutate: reloadClient } = useApi<{ logoUrl: string | null }>(canUse(me, "clients") ? `/companies/${client.id}` : null);
  const [f, setF] = useState({ type: "QUOTATION", layout: "detailed", summary: "", remarks: "", timeline: "", deliverables: "", assumptions: "" });
  const [design, setDesign] = useState<string | null>(null);
  const [sections, setSections] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const theme = design ?? lib?.defaultPdfTheme ?? "";
  const secs = sections ?? lib?.defaultSections ?? [];
  const own = me?.tenant?.branding;
  const generate = async () => {
    setBusy(true);
    try { await post(`/bids/${bidId}/documents`, { ...f, theme, sections: secs }); toast({ tone: "ok", text: "PDF generated" }); mutate(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
    setBusy(false);
  };
  const makeDefault = async () => { try { await put("/org/settings", { settings: { pdfTheme: theme } }); toast({ tone: "ok", text: "This design is now the default for all quotations" }); reloadLib(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  return (
    <div className="mx-auto mt-5 max-w-5xl space-y-4">
      {canEdit && (
        <div className="card space-y-4 p-5">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 font-bold"><Palette className="size-4 text-(--accent)" />Quotation PDF design</div>
            {lib && theme !== lib.defaultPdfTheme && canUse(me, "branding", "edit") && <Button size="sm" variant="ghost" className="ms-auto" onClick={makeDefault}>Use as default design</Button>}
          </div>
          {lib ? <DesignGallery value={theme} onChange={setDesign} standard={lib.defaultPdfTheme} /> : <Skeleton className="h-60" />}
          <div className="grid gap-3 sm:grid-cols-2">
            <LogoUpload label="Left side of the header: your logo" name={own?.displayName || me?.tenant?.name || ""} value={own?.logoUrl} path="/org/logo" canEdit={canUse(me, "branding", "edit")} onSaved={() => reloadMe()} />
            <LogoUpload label="Right side of the header: client logo" name={client.name} value={company?.logoUrl} company={canUse(me, "clients") ? client.id : undefined} path={`/companies/${client.id}/logo`} canEdit={canDo(me, "clients", "edit")} onSaved={() => reloadClient()} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Document type"><Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{lib && Object.entries(lib.documentTypes).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
            <Field label="Layout"><Select value={f.layout} onChange={(e) => setF({ ...f, layout: e.target.value })}>{Object.entries(LAYOUTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          </div>
          <Field label="Remarks" hint="Shown to the client in the PDF. Empty uses the notes written on the bid."><Textarea rows={2} value={f.remarks} onChange={(e) => setF({ ...f, remarks: e.target.value })} /></Field>
          <details className="text-sm"><summary className="cursor-pointer muted">Sections and text</summary>
            <div className="mt-2 grid grid-cols-2 gap-1 sm:grid-cols-4">{lib?.sections.map((s) => <label key={s} className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={secs.includes(s)} onChange={(e) => setSections(e.target.checked ? [...secs, s] : secs.filter((x) => x !== s))} />{SECTION_LABEL(s)}</label>)}</div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Field label="Executive summary"><Textarea rows={2} value={f.summary} onChange={(e) => setF({ ...f, summary: e.target.value })} /></Field>
              <Field label="Timeline"><Textarea rows={2} value={f.timeline} onChange={(e) => setF({ ...f, timeline: e.target.value })} /></Field>
              <Field label="Deliverables"><Textarea rows={2} value={f.deliverables} onChange={(e) => setF({ ...f, deliverables: e.target.value })} /></Field>
              <Field label="Assumptions"><Textarea rows={2} value={f.assumptions} onChange={(e) => setF({ ...f, assumptions: e.target.value })} /></Field>
            </div>
          </details>
          {!approved && <div className="rounded-lg bg-amber-500/10 px-3 py-2 text-xs">Approve the quotation first. PDFs are made only from the approved figures.</div>}
          <Button variant="primary" disabled={!approved || !lib} loading={busy} icon={<FileText className="size-4" />} onClick={generate}>Generate PDF</Button>
        </div>
      )}
      <div className="card p-4">
        <div className="mb-3 flex items-center gap-2 font-bold"><FileText className="size-4" />Documents</div>
        {!docs && <Skeleton className="h-20" />}
        {docs?.length === 0 && <div className="text-sm muted">No PDF generated yet.</div>}
        {docs?.map((d) => <div key={d.id} className="flex flex-wrap items-center gap-2 border-b py-2 text-sm last:border-0"><b>{d.typeLabel}</b><span className="font-mono text-xs">{d.ref}</span><span className="muted">v{d.version} · {pdfDesign(d.theme).name} · {LAYOUTS[d.layout] ?? d.layout} · {fmtDateTime(d.createdAt)}</span>{d.current ? <Badge tone="ok">Matches approval</Badge> : <Badge tone="warn">Older pricing</Badge>}<a className="ms-auto" href={`/api/files/${d.attachmentId}`}><Button size="sm" variant="ghost" icon={<Download className="size-3.5" />}>PDF</Button></a></div>)}
      </div>
    </div>
  );
}

/** Smart Mailer: template, signature, recipients, quotation tables in the body, PDF attached, now or scheduled. */
export function SmartMailer({ bid, onClose, onSent, guided }: { bid: BidLite; onClose: () => void; onSent: () => void; /** The last of the guided steps: on the page instead of in a window */ guided?: { theme: string | null; back: () => void; /** Stands between the e-mail and the buttons at the end */ children?: ReactNode } }) {
  const toast = useToast();
  const { data: me } = useMe();
  const { data: lib } = useLibrary();
  const { data: tpls } = useEmailTemplates();
  const { data: sigs } = useSignatures();
  // The letters for clients as the organisation changed them; without access to its library, the original ones.
  const mails = canUse(me, "smtp"); const { data: library, error: noLibrary } = useApi<{ templates: Letter[] }>(me && mails ? "/mail/templates" : null);
  const letters = useMemo<Letter[]>(() => (library ? library.templates.filter((t) => t.category === "CLIENT" && t.active && !t.designed) : CLIENT_TEMPLATES.map((t) => ({ ...t, id: `default:${t.key}`, active: true }))), [library]);
  const lettersReady = !!me && (!mails || !!library || !!noLibrary);
  const { data: kept, error: noDraft, mutate: reloadDraft } = useApi<{ draft: { data: MailDraft; at: string; by: string | null } | null }>(`/mailer/quotation/${bid.id}/draft`, { revalidateOnFocus: false });
  const approvedTpls = (tpls ?? []).filter((t) => t.status === "APPROVED");
  const def = approvedTpls.find((t) => t.isDefault);
  const [source, setSource] = useState<string>("");
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [subject, setSubject] = useState("");
  const [visual, setVisual] = useState("modern_corporate");
  const [signatureId, setSignatureId] = useState<string>("");
  const [roles, setRoles] = useState<Roles>({}); const [typed, setTyped] = useState<Typed>(NOTHING_TYPED); const started = useRef(false); const auto = useRef("");
  const { data: info, mutate: reloadInfo } = useApi<ComposeInfo>(`/bids/${bid.id}/compose?purpose=QUOTATION`); const [chain, setChain] = useState<ChainKind>("continue"); const [follow, setFollow] = useState<FollowUpPick>(NO_FOLLOW_UP); const [conv, setConv] = useState<string | null>(null);
  const locked = chain === "continue" && info?.conversation ? info.conversation.replySubject : null;
  const everybody = withTyped(roles, typed); const to = inLine(everybody, "to"), cc = inLine(everybody, "cc"), bcc = inLine(everybody, "bcc"); const unread = typedAddresses(typed.text).bad;
  const [attachPdf, setAttachPdf] = useState(true); const [attachTerms, setAttachTerms] = useState(true); const termsMail = useTermsMail(bid.id);
  const [design, setDesign] = useState<string | null>(guided?.theme ?? null);
  const [prices, setPrices] = useState(true);
  const [when, setWhen] = useState<"now" | "at" | "auto">("now");
  const [sendAt, setSendAt] = useState("");
  const [rec, setRec] = useState("");
  const [preview, setPreview] = useState<{ html: string; contacts: MailContact[]; recipients?: RecipientLists & { saved: boolean }; withoutEmail: string[]; latestDocument: Doc | null; values: Record<string, string>; missing: string[] } | null>(null); const [brand, setBrand] = useState(true);
  const [busy, setBusy] = useState(false); const [failed, setFailed] = useState("");
  const fill = (s: string) => s.replace(/\{\{\s*bid_ref\s*\}\}/g, bid.ref).replace(/\{\{\s*bid_id\s*\}\}/g, bid.ref).replace(/\{\{\s*(project_name|bid_title)\s*\}\}/g, bid.title).replace(/\{\{\s*client_name\s*\}\}/g, bid.client.name).replace(/\{\{\s*\w+\s*\}\}/g, "").trim();
  useEffect(() => {
    if (source || !lib || !tpls || !lettersReady || (!kept && !noDraft)) return;
    const d = kept?.draft?.data;
    if (d) {
      setSource(d.source); setSubject(d.subject); setBlocks(d.blocks); if (d.visual === PLAIN_VISUAL) setBrand(false); else setVisual(d.visual); setSignatureId(d.signatureId ?? ""); setAttachPdf(d.attachPdf); setDesign(d.pdfTheme ?? design); setPrices(d.blocks.some((b) => b.type === "quote_tables"));
      if (d.to.length + d.cc.length + d.bcc.length) { started.current = true; setRoles(Object.fromEntries([...d.bcc.map((e) => [e, "bcc"] as const), ...d.cc.map((e) => [e, "cc"] as const), ...d.to.map((e) => [e, "to"] as const)])); }
      return;
    }
    const first = letters.find((t) => t.key === "CLIENT_COMMERCIAL_QUOTATION") ?? letters[0];
    choose(def ? `tpl:${def.id}` : first ? `mail:${first.id}` : "style:professional");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lib, tpls, lettersReady, kept, noDraft]);
  const choose = (v: string) => {
    setSource(v);
    if (v.startsWith("tpl:")) { const t = approvedTpls.find((x) => x.id === v.slice(4)); if (t) { setBlocks(withPriceTable(t.blocks, prices)); setSubject(fill(t.subject ?? "")); setVisual(t.visual); } }
    else if (v.startsWith("mail:")) { const t = letters.find((x) => x.id === v.slice(5)); if (t) { setBlocks(withPriceTable(letterBlocks(t.html), prices)); setSubject(fill(t.subject)); } }
    else { const s = lib?.emailStyles.find((x) => x.key === v.slice(6)); if (s) { setBlocks(withPriceTable(withIds(s.blocks.map(({ id: _i, ...b }) => b)), prices)); setSubject(fill(s.subject)); } }
  };
  const body = useMemo(() => ({ blocks, visual: brand ? visual : PLAIN_VISUAL, signatureId: signatureId || null }), [blocks, visual, brand, signatureId]);
  useEffect(() => {
    if (!blocks.length) return;
    const h = setTimeout(async () => {
      try {
        const p = await post<NonNullable<typeof preview>>(`/mailer/quotation/${bid.id}/preview`, body);
        setPreview(p);
        if (!started.current) { started.current = true; const r = p.recipients ? savedRoles(p.recipients) : {}; auto.current = JSON.stringify(r); setRoles(r); }
      } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
    }, 300);
    return () => clearTimeout(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [body, bid.id]);
  // In a conversation the people of the conversation get the quotation, otherwise the people chosen on the bid, unless somebody chose others here.
  const people = chain === "continue" ? info?.recipients.chain ?? null : null; const contacts = preview?.contacts;
  useEffect(() => {
    if (!contacts || !info) return;
    const next = linesToRoles(people ?? info.recipients.fresh);
    setRoles((now) => { if (JSON.stringify(now) !== auto.current) return now; auto.current = JSON.stringify(next); return next; });
  }, [info, people, !!contacts]); // eslint-disable-line react-hooks/exhaustive-deps
  // The newest PDF of the approved figures keeps its design; otherwise the organisation's default is used.
  const pdfTheme = design ?? (preview?.latestDocument?.current ? preview.latestDocument.theme : lib?.defaultPdfTheme) ?? "";
  const ready = preview?.latestDocument?.current && preview.latestDocument.theme === pdfTheme ? preview.latestDocument : null;
  // The sentences are shown with the real names and figures, not with their placeholders.
  const shown = (t?: string) => (preview ? fillText(t ?? "", preview.values) : t ?? "");
  const editText = (id: string, text: string) => setBlocks(blocks.map((b) => (b.id === id ? { ...b, text } : b)));
  /** An opening goes under the greeting; every other sentence goes to the end, before the signature. */
  const addText = (text: string, group: string) => {
    const block: Block = { id: `t${Date.now().toString(36)}${blocks.length}`, type: "paragraph", text };
    const first = blocks.findIndex((b) => b.type === "paragraph"), sign = blocks.findIndex((b) => b.type === "signature");
    const at = group === "Opening" ? first + 1 : sign < 0 ? blocks.length : sign;
    setBlocks([...blocks.slice(0, at), block, ...blocks.slice(at)]);
  };
  const send = async () => {
    setBusy(true); setFailed("");
    try {
      const r = await post<{ scheduled?: boolean; sendAt?: string }>(`/mailer/quotation/${bid.id}/send`, { chain, followUp: follow, to, cc, bcc, subject: locked ?? subject, blocks, visual: body.visual, signatureId: signatureId || null, attachPdf, attachTerms, pdfTheme: pdfTheme || undefined, when, sendAt: when === "at" && sendAt ? fromField(sendAt).toISOString() : undefined, recurrence: rec ? { every: rec, interval: 1 } : null });
      toast({ tone: "ok", text: r.scheduled ? `Scheduled for ${fmtDateTime(r.sendAt)}` : "Accepted by your mail server for delivery" });
      onSent(); onClose();
    } catch (e) { setFailed(errorText(e)); if (guided) window.scrollTo({ top: 0, behavior: "smooth" }); }
    setBusy(false);
  };
  const saveDraft = async () => {
    setBusy(true); setFailed("");
    try { await put(`/mailer/quotation/${bid.id}/draft`, { source, subject, blocks, visual: body.visual, signatureId: signatureId || null, to, cc, bcc, attachPdf, pdfTheme: design }); toast({ tone: "ok", text: "Draft saved. It opens again when you come back to this e-mail." }); void reloadDraft(); } catch (e) { setFailed(errorText(e)); }
    setBusy(false);
  };
  const canSchedule = canDo(me, "scheduling", "edit");
  const label = when === "now" ? (guided ? "Send to client" : "Send now") : "Schedule"; const icon = when === "now" ? <Send className="size-4" /> : <CalendarClock className="size-4" />;
  const why = unread.length ? "Check the address you typed" : !to.length ? "Choose at least one person for To" : !(locked ?? subject).trim() ? "Enter a subject" : blocks.some((b) => b.text?.includes(WRITE_HERE)) ? "Write your message" : preview?.missing.length ? `No value for ${preview.missing.map((k) => `{{${k}}}`).join(", ")}. Fill it in or remove it.` : when === "at" && !sendAt ? "Choose the time" : attachTerms && termsMail?.problem ? "The terms and conditions are not complete" : null;
  const form = (<>
    {kept?.draft && <p className="mb-3 text-xs muted"><span>Draft saved</span> {fmtDateTime(kept.draft.at)}{kept.draft.by && <span data-no-translate> · {kept.draft.by}</span>}</p>}
    {failed && <div role="alert" className="mb-4 rounded-xl border border-(--bad) bg-(--surface-solid) p-4 text-sm"><b className="text-(--bad)">The e-mail was not sent</b><p className="mt-1">{failed}</p></div>}
    {info ? <div className={cx("mb-4", guided && "card p-5")}><ChainChoice info={info} value={chain} onChange={setChain} chosen={conv} onChoose={async (id) => { setConv(id); try { await put(`/bids/${bid.id}/conversation`, { conversationId: id }); await reloadInfo(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } }} reload={() => reloadInfo()} /></div> : <Skeleton className="mb-4 h-28" />}
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[340px_minmax(0,1fr)]">
      <div className={cx("space-y-3", guided && "card h-fit p-5")}>
          <Field label="Template"><Select value={source} aria-label="Template" onChange={(e) => choose(e.target.value)}><optgroup label="Letters for clients">{letters.map((t) => <option key={t.id} value={`mail:${t.id}`}>{t.name}</option>)}</optgroup>{approvedTpls.length > 0 && <optgroup label="Your approved templates">{approvedTpls.map((t) => <option key={t.id} value={`tpl:${t.id}`}>{t.name}{t.isDefault ? " (default)" : ""}</option>)}</optgroup>}<optgroup label="Pre-built styles">{lib?.emailStyles.map((s) => <option key={s.key} value={`style:${s.key}`}>{s.name}</option>)}</optgroup></Select></Field>
          {preview ? <Recipients contacts={preview.contacts} withoutEmail={preview.withoutEmail} value={roles} onChange={setRoles} typed={typed} onTyped={setTyped} /> : <Skeleton className="h-40" />}
          <Field label="Subject" hint={locked ? "Kept, so that the e-mail stays in the conversation" : undefined}><Input value={locked ?? subject} disabled={!!locked} onChange={(e) => setSubject(e.target.value)} /></Field>
          <div className="space-y-2"><div className="text-xs font-semibold muted">Message text</div>
            {blocks.filter((b) => b.type === "paragraph" || b.type === "heading").map((b) => <div key={b.id} className="flex items-start gap-1">{b.type === "heading" ? <Input aria-label="Heading" className="font-semibold" value={shown(b.text)} onChange={(e) => editText(b.id, e.target.value)} /> : <Textarea aria-label="Paragraph" rows={Math.min(9, Math.max(2, shown(b.text).split("\n").reduce((a, l) => a + Math.max(1, Math.ceil(l.length / 34)), 0)))} value={shown(b.text)} onChange={(e) => editText(b.id, e.target.value)} />}<Button size="sm" variant="ghost" aria-label="Remove this text" icon={<X className="size-3.5" />} onClick={() => setBlocks(blocks.filter((x) => x.id !== b.id))} /></div>)}
            <ReadyTexts use="quotation" onAdd={addText} />
          </div>
          <TermsAttachment bidId={bid.id} value={attachTerms} onChange={setAttachTerms} />
          <div className="space-y-2 rounded-xl border p-3"><ToggleRow checked={attachPdf} onChange={setAttachPdf} label="Attach quotation PDF" />{attachPdf && <><DesignGallery small value={pdfTheme} onChange={setDesign} /><div className="flex items-center gap-2 text-xs"><Paperclip className="size-3.5 shrink-0" />{ready ? `${ready.ref} v${ready.version}` : "A new PDF in this design is made when you send."}</div></>}</div>
          <div className="rounded-xl border p-3"><ToggleRow checked={brand} onChange={setBrand} label="Logo and company design" /></div>
          <details className="rounded-xl border p-3"><summary className="cursor-pointer select-none text-sm font-semibold">More options</summary><div className="mt-3 space-y-3">
          <div className="grid grid-cols-2 gap-2"><Field label="Design"><Select disabled={!brand} value={visual} onChange={(e) => setVisual(e.target.value)}>{lib?.visualStyles.map((v) => <option key={v.key} value={v.key}>{v.name}</option>)}</Select></Field>
            <Field label="Signature"><Select value={signatureId} onChange={(e) => setSignatureId(e.target.value)}><option value="">Automatic</option>{(sigs ?? []).filter((s) => s.status === "APPROVED").map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field></div>
          <div className="rounded-xl border p-3"><ToggleRow checked={prices} onChange={(v) => { setPrices(v); setBlocks(withPriceTable(blocks, v)); }} label="Show the price table in the e-mail" /></div>
          <Field label="When"><Select value={when} onChange={(e) => setWhen(e.target.value as typeof when)}><option value="now">Send now</option>{canSchedule && <option value="at">At a chosen time</option>}{canSchedule && <option value="auto">Automatically, next working slot</option>}</Select></Field>
          {when === "at" && <Field label="Send at" hint={zoneHint()}><Input type="datetime-local" value={sendAt} onChange={(e) => setSendAt(e.target.value)} /></Field>}
          {when !== "now" && <Field label="Repeat"><Select value={rec} onChange={(e) => setRec(e.target.value)}><option value="">Do not repeat</option><option value="day">Daily</option><option value="week">Weekly</option><option value="month">Monthly</option></Select></Field>}
          </div></details>
          {info && <FollowUpPanel info={info} purpose="QUOTATION" value={follow} onChange={setFollow} templates={[]} />}
          <p className="flex items-start gap-1.5 text-xs muted"><ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-emerald-600" />The tables in the e-mail and the PDF come from the same approved figures. If the quotation changes before a scheduled send, it is blocked.</p>
      </div>
      {preview ? <EmailPreview className={cx("self-start", !guided && "lg:sticky lg:top-0")} html={preview.html} /> : <Skeleton className="h-96" />}
    </div>
  </>);
  if (guided) return <>{form}{guided.children}<StepBar back={guided.back} extra={<Button variant="ghost" size="sm" disabled={busy || !blocks.length} icon={<Save className="size-4" />} onClick={() => void saveDraft()}>Save draft</Button>} label={label} icon={icon} busy={busy} disabled={!!why} onNext={() => void send()} note={why ? <span className="text-(--warn)">{why}</span> : <><span className="muted">Goes to</span> <b data-no-translate>{to.join(", ")}</b>{cc.length > 0 && <span data-no-translate> · CC {cc.length}</span>}{bcc.length > 0 && <span data-no-translate> · BCC {bcc.length}</span>}</>} /></>;
  return <Modal open onClose={onClose} wide title={`Send quotation ${bid.ref}`} footer={<><span className="me-auto self-center text-xs text-(--warn)">{why}</span><Button variant="ghost" disabled={busy || !blocks.length} icon={<Save className="size-4" />} onClick={() => void saveDraft()}>Save draft</Button><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} disabled={!!why} icon={icon} onClick={send}>{label}</Button></>}>{form}</Modal>;
}
