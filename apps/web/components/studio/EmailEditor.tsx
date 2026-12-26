"use client";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, AlignLeft, ArrowLeft, Badge as BadgeIcon, Braces, CalendarClock, ChartNoAxesColumn, CheckCircle2, Code2, Columns2, Contact, CreditCard, GripVertical, Heading, History, Image as ImageIcon, Info, KeyRound, Layers, LayoutPanelTop, ListOrdered, Megaphone, Minus, MousePointerClick, MoveVertical, Paperclip, PenLine, Quote, Redo2, Rocket, Save, Search, Send, Settings2, Share2, Shapes, Table2, TextQuote, Undo2, type LucideIcon } from "lucide-react";
import { EMAIL_BLOCKS, EMAIL_CATEGORIES, MAIL_PLACEHOLDERS, PLACEHOLDER_GROUPS, emailActivity, emailDocProblems, isCompleteMail, newBlock, newBlockId, renderEmailDoc, templateProblems, type EmailBlock, type EmailBlockKind, type EmailDoc, type PlaceholderGroup } from "@sampbidx/core";
import { Badge, Button, Empty, Field, Input, Modal, Select, Skeleton, ToggleRow, errorText, useToast } from "@/components/ui";
import { post, put } from "@/lib/api";
import { useApi, useMe } from "@/lib/hooks";
import { cx, fmtDateTime, timeAgo, fromField, zoneHint } from "@/lib/format";
import { Canvas, type Dragged } from "./Canvas";
import { BlockInspector, MessageInspector, type Part } from "./Inspector";
import { BidPicker, DEVICES, DeviceSwitch, IconButton, MailFrame, STUDIO, StateBadge, fillSample, localInput, mailHtml, type Device, type MailWorld, type Vars } from "./shared";
import type { MailRow } from "./EmailLibrary";
import { actionWord } from "./words";

interface Work { name: string; subject: string; doc: EmailDoc | null; html: string }
interface Full extends Omit<MailRow, "doc">, MailWorld { html: string; doc: EmailDoc | null; draft: Work | null; sharedWith: string[]; editorIds: string[]; testedAt: string | null; publishedAt: string | null; problems: { errors: string[]; notes: string[] }; testSend: boolean; people: { id: string; name: string; email: string }[]; recent: { id: string; kind: string; status: string; to: string[]; subject: string; createdAt: string; error: string | null }[] }
const ICONS: Record<EmailBlockKind, LucideIcon> = { hero: LayoutPanelTop, heading: Heading, text: AlignLeft, button: MousePointerClick, buttons: MousePointerClick, image: ImageIcon, banner: Megaphone, facts: ListOrdered, table: Table2, pricing: CreditCard, columns: Columns2, steps: ListOrdered, note: Info, code: KeyRound, badge: BadgeIcon, quote: Quote, stats: ChartNoAxesColumn, divider: Minus, spacer: MoveVertical, social: Share2, contact: Contact, signature: PenLine, attachments: Paperclip, html: Code2 };
const KIND_OF: Partial<Record<EmailBlockKind, string>> = { button: "BUTTON", banner: "BANNER", note: "INFO_CARD", pricing: "PRICING_TABLE", table: "QUOTE_TABLE", facts: "QUOTE_TABLE", signature: "SIGNATURE_BLOCK", contact: "SIGNATURE_BLOCK", badge: "BADGE" };

/** Remembers where somebody was writing, so that a variable lands there. */
function useInsert(onNowhere: (text: string) => void) {
  const at = useRef<{ el: HTMLElement; range?: Range; from?: number; to?: number } | null>(null);
  const keep = useCallback(() => {
    const el = document.activeElement as HTMLElement | null; if (!el?.closest("[data-writes]")) return;
    if (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && ["text", ""].includes(el.type))) at.current = { el, from: el.selectionStart ?? el.value.length, to: el.selectionEnd ?? el.value.length };
    else if (el.isContentEditable) { const s = window.getSelection(); if (s?.rangeCount) at.current = { el, range: s.getRangeAt(0).cloneRange() }; }
  }, []);
  useEffect(() => { document.addEventListener("selectionchange", keep); return () => document.removeEventListener("selectionchange", keep); }, [keep]);
  return (text: string) => {
    const a = at.current; if (!a || !a.el.isConnected) return onNowhere(text); a.el.focus();
    if (a.range) { const s = window.getSelection(); s?.removeAllRanges(); s?.addRange(a.range); document.execCommand("insertText", false, text); return; }
    const el = a.el as HTMLInputElement; const value = el.value.slice(0, a.from) + text + el.value.slice(a.to); const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value); el.dispatchEvent(new Event("input", { bubbles: true })); const n = (a.from ?? 0) + text.length; requestAnimationFrame(() => el.setSelectionRange(n, n));
  };
}

function Variables({ insert, vars }: { insert: (t: string) => void; vars: Vars }) {
  const [q, setQ] = useState(""); const [other, setOther] = useState(""); const s = q.trim().toLowerCase(); const list = MAIL_PLACEHOLDERS.filter((p) => !s || `${p.label} ${p.key}`.toLowerCase().includes(s));
  return (
    <div><div className="relative"><Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 muted" /><Input className="ps-9!" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search variables" aria-label="Search variables" /></div>
      <Field label="Text when the value is missing" hint="Optional. Without it, a missing value stops the sending." className="mt-3"><Input value={other} onChange={(e) => setOther(e.target.value.replace(/[{}|]/g, ""))} placeholder="for example: your project" /></Field>
      <p className="mt-3 text-xs muted">Click where the value should stand, then choose it here.</p>
      <div className="mt-2 space-y-4">{(Object.keys(PLACEHOLDER_GROUPS) as PlaceholderGroup[]).map((g) => { const rows = list.filter((p) => p.group === g); return rows.length ? <div key={g}><p className="st-panel-title mb-1">{PLACEHOLDER_GROUPS[g]}</p>{rows.map((p) => <button key={p.key} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => insert(`{{${p.key}${other.trim() ? `|${other.trim()}` : ""}}}`)} className="block w-full rounded-lg px-2 py-1.5 text-start hover:bg-(--surface-2)"><span className="block text-sm font-medium">{p.label}</span><span className="block truncate text-xs muted" data-no-translate>{`{{${p.key}}}`} {String(vars[p.key] || p.sample)}</span></button>)}</div> : null; })}{!list.length && <p className="text-sm muted">No variable with this name.</p>}</div>
    </div>
  );
}

export function EmailEditor({ id }: { id: string }) {
  const { data, error, mutate } = useApi<Full>(`/design/emails/${id}`);
  if (error) return <Empty icon={<AlertTriangle className="size-6" />} title="This template cannot be opened" text={errorText(error)} action={<Link href={`${STUDIO}/emails`}><Button variant="soft">Back to the library</Button></Link>} />;
  if (!data) return <Skeleton className="h-[75vh]" />;
  return <Workbench t={data} reload={async () => { await mutate(); }} />;
}

function Workbench({ t, reload }: { t: Full; reload: () => Promise<void> }) {
  const toast = useToast(); const router = useRouter(); const { data: me } = useMe(); const { data: comp, mutate: reloadParts } = useApi<{ rows: Part[]; manages: boolean }>("/design/components"); const { data: lib } = useApi<{ designs: string[] | null }>("/design/emails?sort=name");
  const start: Work = useMemo(() => t.draft ?? { name: t.name, subject: t.subject, doc: t.doc, html: t.html }, [t]);
  const [w, setW] = useState<Work>(start); const [past, setPast] = useState<Work[]>([]); const [future, setFuture] = useState<Work[]>([]); const [stamp, setStamp] = useState(t.updatedAt); const [dirty, setDirty] = useState(false); const mark = useRef({ key: "", at: 0 });
  const [sel, setSel] = useState<string | null>(null); const [left, setLeft] = useState<"add" | "order" | "vars">("add"); const [device, setDevice] = useState<Device>("desktop"); const [bid, setBid] = useState(""); const [view, setView] = useState<"design" | "html" | "preview">("design"); const [open, setOpen] = useState<"test" | "publish" | "details" | "versions" | null>(null); const [busy, setBusy] = useState(false);
  const { data: real } = useApi<Vars>(bid ? `/design/emails/data?bidId=${bid}` : null); const parts = useMemo(() => comp?.rows ?? [], [comp]); const world: MailWorld = useMemo(() => ({ brand: t.brand, organisation: t.organisation, components: Object.fromEntries(parts.length ? parts.map((p) => [p.id, { kind: p.kind, data: p.data }]) : Object.entries(t.components)) }), [t, parts]); const dragged = useRef<Dragged | null>(null);
  const canEdit = t.canEdit && t.status !== "ARCHIVED";
  /** Changes of one field in quick succession are one step back. */
  const change = (n: Partial<Work>, key = "") => { if (!canEdit) return; const now = Date.now(); if (!key || mark.current.key !== key || now - mark.current.at > 1200) setPast((p) => [...p.slice(-80), w]); mark.current = { key, at: now }; setFuture([]); setW({ ...w, ...n }); setDirty(true); };
  const undo = () => { const p = past[past.length - 1]; if (!p) return; setPast(past.slice(0, -1)); setFuture([w, ...future]); setW(p); setDirty(true); mark.current.key = ""; }; const redo = () => { const n = future[0]; if (!n) return; setFuture(future.slice(1)); setPast([...past, w]); setW(n); setDirty(true); mark.current.key = ""; };
  const doc = w.doc; const setDoc = (d: EmailDoc, key = "") => change({ doc: d }, key); const blocks = doc?.blocks ?? [];
  const at = (bid2: string) => blocks.findIndex((b) => b.id === bid2);
  const tools = {
    move: (x: string, by: number) => { const i = at(x), n = [...blocks]; if (!doc || i < 0 || i + by < 0 || i + by >= n.length) return; const [b] = n.splice(i, 1); n.splice(i + by, 0, b); setDoc({ ...doc, blocks: n }); },
    copy: (x: string) => { const i = at(x); if (!doc || i < 0) return; const c = { ...structuredClone(blocks[i]), id: newBlockId() }; setDoc({ ...doc, blocks: [...blocks.slice(0, i + 1), c, ...blocks.slice(i + 1)] }); setSel(c.id); },
    remove: (x: string) => { if (!doc) return; setDoc({ ...doc, blocks: blocks.filter((b) => b.id !== x) }); setSel(null); },
  };
  const place = (d: Dragged, index: number) => {
    if (!doc) return; if (d.type === "move") { const i = at(d.id); if (i < 0) return; const n = blocks.filter((b) => b.id !== d.id); n.splice(index > i ? index - 1 : index, 0, blocks[i]); return setDoc({ ...doc, blocks: n }); }
    const part = d.type === "part" ? parts.find((p) => p.id === d.id) : null; const own = part?.data.block as EmailBlock | undefined; const b: EmailBlock = own ? { ...structuredClone(own), id: newBlockId(), component: part!.id } : newBlock((d as { kind: string }).kind as EmailBlockKind); const n = [...blocks]; n.splice(index, 0, b); setDoc({ ...doc, blocks: n }); setSel(b.id);
  };
  const addAfter = (d: Dragged) => place(d, sel && at(sel) >= 0 ? at(sel) + 1 : Math.max(0, blocks.length - (blocks[blocks.length - 1]?.kind === "signature" ? 1 : 0)));
  const insert = useInsert((text) => { void navigator.clipboard?.writeText(text).catch(() => {}); toast({ tone: "info", text: `${text} copied. Click into a text first to insert it there.` }); });
  const marked = useMemo(() => (doc ? mailHtml(doc, world, w.subject, real, true) : fillSample(w.subject, w.html, world, real)), [doc, world, w.subject, w.html, real]);
  const source = useMemo(() => (doc ? renderEmailDoc(doc, world.brand, { components: world.components }) : w.html), [doc, world, w.html]);
  const errors = useMemo(() => [...new Set([...(w.name.trim().length < 2 ? ["Name the template"] : []), ...(w.subject.trim() ? [] : ["Add a subject"]), ...templateProblems(w.subject, source), ...(doc ? emailDocProblems(doc) : isCompleteMail(source) ? [] : ["The HTML must be a whole message, from <html> to </html>"])])], [w.name, w.subject, source, doc]);
  const save = useCallback(async (quiet?: boolean) => {
    setBusy(true);
    try { const r = await put<{ updatedAt: string }>(`/design/emails/${t.id}`, { name: w.name, subject: w.subject, ...(w.doc ? { doc: w.doc } : { html: w.html }), updatedAt: stamp }); setStamp(r.updatedAt); setDirty(false); await reload(); if (!quiet) toast({ tone: "ok", text: t.status === "PUBLISHED" ? "Saved. Publish to put the changes to use." : "Saved" }); return true; }
    catch (e) { toast({ tone: "bad", text: errorText(e) }); return false; } finally { setBusy(false); }
  }, [t.id, t.status, w, stamp, reload, toast]);
  const step = useCallback(async (o: "test" | "publish") => { if (errors.length || !dirty || (await save(true))) setOpen(o); }, [errors.length, dirty, save]);
  useEffect(() => { const f = (e: KeyboardEvent) => { if (!(e.ctrlKey || e.metaKey)) return; if (e.key === "s") { e.preventDefault(); if (canEdit && dirty) void save(); } }; const leave = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); }; window.addEventListener("keydown", f); window.addEventListener("beforeunload", leave); return () => { window.removeEventListener("keydown", f); window.removeEventListener("beforeunload", leave); }; }, [save, dirty, canEdit]);
  const share = async (b: EmailBlock, name: string) => { try { const r = await post<{ id: string }>("/design/components", { kind: KIND_OF[b.kind] ?? "CTA", name, data: { block: { kind: b.kind, data: b.data, style: b.style ?? {} } } }); await reloadParts(); if (doc) setDoc({ ...doc, blocks: blocks.map((x) => (x.id === b.id ? { ...x, component: r.id, detached: undefined } : x)) }); toast({ tone: "ok", text: "Shared part saved. Other templates can use it now." }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  const chosen = blocks.find((b) => b.id === sel); const blockParts = parts.filter((p) => !!p.data.block);
  const dragProps = (d: Dragged) => ({ draggable: canEdit, onDragStart: (e: React.DragEvent) => { dragged.current = d; e.dataTransfer.setData("text/plain", "section"); e.dataTransfer.effectAllowed = "copyMove"; }, onDragEnd: () => { dragged.current = null; } });
  const back = () => { if (!dirty || window.confirm("Leave without saving your changes?")) router.push(`${STUDIO}/emails?view=saved`); };

  return (
    <div data-editor={t.id}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <IconButton label="Back to the library" onClick={back}><ArrowLeft className="size-5 rtl:rotate-180" /></IconButton>
        <input aria-label="Name of the template" value={w.name} disabled={!canEdit} onChange={(e) => change({ name: e.target.value }, "name")} className="min-w-40 flex-1 rounded-lg bg-transparent px-2 py-1 text-lg font-extrabold outline-none hover:bg-(--surface-2) focus:bg-(--surface-solid) focus:ring-2 focus:ring-(--ring)" data-no-translate />
        <StateBadge status={t.status} inUse={t.inUse} />{(dirty || t.hasDraft) && <Badge tone="warn">{dirty ? "Not saved" : "Unpublished changes"}</Badge>}{t.publishAt && <Badge tone="info">Goes live {fmtDateTime(t.publishAt)}</Badge>}
        {canEdit && <><IconButton label="Undo" disabled={!past.length} onClick={undo}><Undo2 className="size-4" /></IconButton><IconButton label="Redo" disabled={!future.length} onClick={redo}><Redo2 className="size-4" /></IconButton></>}
        <IconButton label="Details and access" onClick={() => setOpen("details")}><Settings2 className="size-4" /></IconButton><IconButton label="Versions" onClick={() => setOpen("versions")}><History className="size-4" /></IconButton>
        {canEdit && <Button variant="soft" loading={busy} disabled={!dirty} icon={<Save className="size-4" />} onClick={() => save()}>Save</Button>}{t.testSend && <Button variant="soft" icon={<Send className="size-4" />} onClick={() => step("test")}>Send test</Button>}{canEdit && <Button icon={<Rocket className="size-4" />} onClick={() => step("publish")}>{t.canPublish ? "Publish" : "Hand in"}</Button>}
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border bg-(--surface-solid) px-3 py-2" data-writes>
        <label className="flex min-w-60 flex-1 items-center gap-2 text-sm"><span className="muted">Subject</span><input aria-label="Subject" value={w.subject} disabled={!canEdit} onChange={(e) => change({ subject: e.target.value }, "subject")} className="bare min-w-0 flex-1 bg-transparent py-1 font-semibold" data-no-translate /></label>
        <BidPicker value={bid} onChange={setBid} /><DeviceSwitch value={device} onChange={setDevice} />
        <div className="inline-flex rounded-full border p-0.5" role="group" aria-label="View">{([["design", "Design"], ["preview", "Preview"], ["html", "HTML"]] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={view === k} onClick={() => setView(k)} className={cx("rounded-full px-3 py-1.5 text-xs font-semibold", view === k ? "bg-(--text) text-(--bg)" : "muted hover:text-(--text)")}>{l}</button>)}</div>
      </div>
      {view === "html" ? <HtmlView key={doc ? "made" : "own"} source={source} made={!!doc} canEdit={canEdit} onUse={(html) => { change({ doc: null, html }); toast({ tone: "info", text: "This template is now edited as HTML. Undo brings the sections back." }); }} preview={marked.html} device={device} errors={errors} />
        : view === "preview" || !doc ? <><p className="mb-3 text-sm"><span className="muted">Subject: </span><b data-no-translate>{marked.subject}</b></p><MailFrame html={marked.html} device={device} className="h-[72vh]" />{!doc && canEdit && <p className="mt-3 text-sm muted">This template is written in HTML. Open the HTML view to change it.</p>}</> : (
          <div className="grid items-start gap-4 lg:grid-cols-[270px_minmax(0,1fr)] xl:grid-cols-[270px_minmax(0,1fr)_330px]">
            {canEdit && <aside className="card scroll-thin order-2 p-3 lg:sticky lg:top-20 lg:order-1 lg:max-h-[calc(100vh-6.5rem)] lg:overflow-y-auto">
              <div className="mb-3 grid grid-cols-3 gap-1 rounded-xl bg-(--surface-2) p-1 text-xs" role="tablist">{([["add", Shapes, "Sections"], ["order", Layers, "Order"], ["vars", Braces, "Variables"]] as const).map(([k, I, l]) => <button key={k} type="button" role="tab" aria-selected={left === k} onClick={() => setLeft(k)} className={cx("flex items-center justify-center gap-1.5 rounded-lg py-2 font-semibold", left === k ? "bg-(--surface-solid) shadow-sm" : "muted")}><I className="size-3.5" />{l}</button>)}</div>
              {left === "add" && <><p className="mb-2 text-xs muted">Drag a section into the message, or click to add it below the chosen one.</p><div className="grid grid-cols-2 gap-1.5">{(Object.keys(EMAIL_BLOCKS) as EmailBlockKind[]).map((k) => { const I = ICONS[k]; return <button key={k} type="button" data-add={k} {...dragProps({ type: "new", kind: k })} onClick={() => addAfter({ type: "new", kind: k })} className="flex min-h-16 cursor-grab flex-col items-center justify-center gap-1.5 rounded-xl border bg-(--surface-solid) px-1 py-2 text-center text-xs font-semibold leading-tight hover:border-(--accent) hover:text-(--accent)"><I className="size-5" />{EMAIL_BLOCKS[k]}</button>; })}</div>{blockParts.length > 0 && <><p className="st-panel-title mb-1.5 mt-5">Shared parts</p><div className="space-y-1.5">{blockParts.map((p) => <button key={p.id} type="button" {...dragProps({ type: "part", id: p.id })} onClick={() => addAfter({ type: "part", id: p.id })} className="flex min-h-10 w-full cursor-grab items-center gap-2 rounded-xl border px-2.5 text-start text-sm font-semibold hover:border-(--accent)"><Share2 className="size-4 shrink-0 text-(--accent)" /><span className="truncate" data-no-translate>{p.name}</span></button>)}</div></>}</>}
              {left === "order" && <ol className="space-y-1">{blocks.map((b, i) => { const I = ICONS[b.kind]; return <li key={b.id} {...dragProps({ type: "move", id: b.id })} onDragOver={(e) => { if (dragged.current) e.preventDefault(); }} onDrop={(e) => { e.preventDefault(); e.stopPropagation(); if (dragged.current) place(dragged.current, i); dragged.current = null; }} className={cx("flex items-center rounded-lg", sel === b.id ? "bg-(--accent) text-(--accent-ink)" : "hover:bg-(--surface-2)")}><GripVertical className="ms-1 size-4 shrink-0 cursor-grab opacity-50" /><button type="button" onClick={() => setSel(b.id)} className="flex min-h-10 min-w-0 flex-1 items-center gap-2 px-1.5 text-start text-sm"><I className="size-4 shrink-0" /><span className="min-w-0 flex-1 truncate">{EMAIL_BLOCKS[b.kind]}</span>{b.when && <TextQuote className="size-3.5 opacity-70" aria-label="Has a condition" />}{b.component && <Share2 className="size-3.5 opacity-70" aria-label="Shared part" />}</button></li>; })}</ol>}
              {left === "vars" && <Variables insert={insert} vars={{ ...t.organisation, ...real }} />}
            </aside>}
            <div className={cx("order-1 min-w-0 lg:order-2", !canEdit && "lg:col-span-2")}>
              {errors.length > 0 && <div className="mb-3 rounded-2xl border border-(--warn) bg-(--surface-solid) p-3 text-sm" role="status"><p className="flex items-center gap-2 font-semibold"><AlertTriangle className="size-4 text-(--warn)" />{errors.length === 1 ? "One thing to correct before publishing" : `${errors.length} things to correct before publishing`}</p><ul className="mt-1 list-disc ps-9 text-xs leading-relaxed">{errors.slice(0, 6).map((e) => <li key={e}>{e}</li>)}</ul></div>}
              <div className="st-canvas scroll-thin overflow-auto rounded-2xl border p-4 lg:max-h-[calc(100vh-8rem)] lg:min-h-[70vh]"><Canvas html={marked.html} width={DEVICES[device].width} selected={canEdit ? sel : null} onSelect={(x) => canEdit && setSel(x)} onDrop={place} dragged={dragged} tools={tools} /></div>
            </div>
            {canEdit && <aside className="card scroll-thin order-3 p-4 lg:col-span-2 xl:sticky xl:top-20 xl:col-span-1 xl:max-h-[calc(100vh-6.5rem)] xl:overflow-y-auto" data-writes>
              {chosen ? <><button type="button" className="mb-3 text-xs font-semibold text-(--accent)" onClick={() => setSel(null)}>Back to the whole message</button><BlockInspector key={chosen.id} b={chosen} parts={parts} manages={!!comp?.manages} onShare={(n) => share(chosen, n)} set={(b) => setDoc({ ...doc, blocks: blocks.map((x) => (x.id === b.id ? b : x)) }, b.id)} /></> : <MessageInspector doc={doc} parts={parts} allowed={lib?.designs ?? null} set={(d) => setDoc(d, "message")} />}
            </aside>}
          </div>)}
      {open === "test" && <TestModal t={t} errors={errors} bid={bid} email={me?.email ?? ""} onClose={() => setOpen(null)} reload={reload} />}
      {open === "publish" && <PublishModal t={t} errors={errors} superAdmin={me?.level === "super"} onClose={() => setOpen(null)} reload={reload} onTest={() => setOpen("test")} onStamp={setStamp} />}
      {open === "details" && <DetailsModal t={t} w={w} stamp={stamp} canEdit={canEdit} onClose={() => setOpen(null)} onSaved={async (x) => { setStamp(x); setDirty(false); await reload(); setOpen(null); }} />}
      {open === "versions" && <VersionsModal t={t} world={world} canEdit={canEdit} onClose={() => setOpen(null)} onRestored={() => window.location.reload()} />}
    </div>
  );
}

function HtmlView({ source, made, canEdit, onUse, preview, device, errors }: { source: string; made: boolean; canEdit: boolean; onUse: (html: string) => void; preview: string; device: Device; errors: string[] }) {
  const pretty = useMemo(() => source.replace(/(<\/(?:tr|table|head|style|div|h1|h2|td)>)(?=<)/g, "$1\n"), [source]); const [text, setText] = useState(pretty); const changed = text !== pretty; useEffect(() => { if (made) setText(pretty); }, [pretty, made]);
  const problems = useMemo(() => { const out = templateProblems("", text).map((e) => e.replace("The message", "The HTML")); if (!isCompleteMail(text)) out.unshift("The HTML must be a whole message, from <html> to </html>"); if (/<script|<iframe|<form|\son\w+=/i.test(text)) out.push("Scripts, forms and frames are removed when you save"); return out; }, [text]);
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <div className="card p-4" data-writes><div className="mb-2 flex flex-wrap items-center gap-2"><h2 className="flex-1 font-bold">HTML of this message</h2>{canEdit && <Button size="sm" disabled={!changed || !isCompleteMail(text)} onClick={() => onUse(text)}>Use this HTML</Button>}</div>{made && <p className="mb-2 text-xs muted">This is made from your sections. When you change it here, the template is edited as HTML from then on.</p>}<textarea spellCheck={false} aria-label="HTML" readOnly={!canEdit} value={text} onChange={(e) => setText(e.target.value)} className="inp h-[58vh] font-mono text-xs! leading-relaxed" data-no-translate /><ul className="mt-2 text-xs">{(changed ? problems : errors).length ? (changed ? problems : errors).map((p) => <li key={p} className="text-(--bad)">{p}</li>) : <li className="flex items-center gap-1.5 text-(--ok)"><CheckCircle2 className="size-3.5" />Placeholders and structure are in order</li>}</ul></div>
      <MailFrame html={changed ? fillSample("", text).html : preview} device={device} className="h-[72vh]" />
    </div>
  );
}

function TestModal({ t, errors, bid, email, onClose, reload }: { t: Full; errors: string[]; bid: string; email: string; onClose: () => void; reload: () => Promise<void> }) {
  const [to, setTo] = useState(email); const [b, setB] = useState(bid); const [busy, setBusy] = useState(false); const [done, setDone] = useState<{ ok: boolean; text: string } | null>(null);
  const send = async () => { setBusy(true); setDone(null); try { const r = await post<{ to: string }>(`/design/emails/${t.id}/test`, { to, bidId: b || null }); setDone({ ok: true, text: `The mail server accepted the test e-mail to ${r.to}. Please check how it looks in the inbox.` }); await reload(); } catch (e) { setDone({ ok: false, text: errorText(e) }); await reload(); } setBusy(false); };
  return (
    <Modal open onClose={onClose} title="Send a test e-mail" footer={<Button loading={busy} disabled={!!errors.length || !to} icon={<Send className="size-4" />} onClick={send}>Send test</Button>}>
      <div className="space-y-4">{errors.length > 0 && <Problems errors={errors} />}<Field required label="To"><Input type="email" value={to} onChange={(e) => setTo(e.target.value)} data-no-translate /></Field><div><p className="mb-1.5 text-[0.8rem] font-semibold">Values</p><BidPicker value={b} onChange={setB} /><p className="mt-1 text-xs muted">Values that are not known are filled with samples. The subject begins with [Test].</p></div>
        {done && <p role="status" className={cx("rounded-xl border p-3 text-sm", done.ok ? "border-(--ok)" : "border-(--bad)")}>{done.text}</p>}
        {t.recent.length > 0 && <div><p className="st-panel-title mb-1">Last messages with this template</p><ul className="divide-y text-sm">{t.recent.slice(0, 6).map((r) => <li key={r.id} className="py-1.5"><span className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate" data-no-translate>{r.to.join(", ")}</span><Badge tone={["SENT", "DELIVERED"].includes(r.status) ? "ok" : ["FAILED", "BOUNCED"].includes(r.status) ? "bad" : "neutral"}>{{ SENT: "Accepted", DELIVERED: "Delivered", FAILED: "Not sent", BOUNCED: "Bounced", QUEUED: "Waiting" }[r.status] ?? r.status.toLowerCase()}</Badge></span><span className="text-xs muted">{r.kind === "TEST" ? "Test, " : ""}{timeAgo(r.createdAt)}{r.error ? `. ${r.error}` : ""}</span></li>)}</ul></div>}</div>
    </Modal>
  );
}
const Problems = ({ errors }: { errors: string[] }): ReactNode => <div className="rounded-xl border border-(--bad) p-3 text-sm"><b>Correct this first</b><ul className="mt-1 list-disc ps-5">{errors.map((e) => <li key={e}>{e}</li>)}</ul></div>;

function PublishModal({ t, errors, superAdmin, onClose, reload, onTest, onStamp }: { t: Full; errors: string[]; superAdmin: boolean; onClose: () => void; reload: () => Promise<void>; onTest: () => void; onStamp: (s: string) => void }) {
  const toast = useToast(); const [untested, setUntested] = useState(false); const [when, setWhen] = useState(""); const [def, setDef] = useState(false); const [busy, setBusy] = useState(""); const a = emailActivity(t.activity); const ready = !errors.length && (!!t.testedAt || untested);
  const act = async (action: string, extra: Record<string, unknown> = {}) => { setBusy(action); try { const r = await post<{ updatedAt: string }>(`/design/emails/${t.id}/status`, { action, untested, ...extra }); onStamp(r.updatedAt); if (action === "publish" && def && a) await post(`/design/emails/${t.id}/default`, { activity: a.key }); await reload(); toast({ tone: "ok", text: { publish: "Published. It can be used now.", schedule: "Planned", unpublish: "Back to draft", review: "Handed in for review" }[action] ?? "Done" }); onClose(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(""); };
  if (!t.canPublish) return <Modal open onClose={onClose} title="Hand in for review" footer={<Button loading={busy === "review"} disabled={!!errors.length || t.status === "PUBLISHED"} onClick={() => act("review")}>Hand in</Button>}>{errors.length ? <Problems errors={errors} /> : <p className="text-sm">{t.status === "PUBLISHED" ? "Your changes are saved. A Super Admin publishes them." : "A Super Admin looks at the template and publishes it."}</p>}</Modal>;
  return (
    <Modal open onClose={onClose} title={t.status === "PUBLISHED" ? "Publish the changes" : "Publish this template"} footer={<>{t.status === "PUBLISHED" && <Button variant="ghost" loading={busy === "unpublish"} onClick={() => act("unpublish")}>Take out of use</Button>}<Button loading={busy === "publish"} disabled={!ready || !!when} icon={<Rocket className="size-4" />} onClick={() => act("publish")}>Publish now</Button></>}>
      <div className="space-y-4 text-sm">
        {errors.length > 0 ? <Problems errors={errors} /> : <p className="flex items-center gap-2"><CheckCircle2 className="size-4 text-(--ok)" />Placeholders, links and pictures are in order.</p>}
        {t.problems.notes.map((n) => <p key={n} className="flex gap-2"><Info className="mt-0.5 size-4 shrink-0 text-(--accent)" />{n}</p>)}
        {t.testedAt ? <p className="flex items-center gap-2"><CheckCircle2 className="size-4 text-(--ok)" />Tested {timeAgo(t.testedAt)}</p> : <div className="rounded-xl border p-3"><p>Nobody has sent a test of this version yet.</p><div className="mt-2 flex flex-wrap items-center gap-4">{t.testSend && <Button size="sm" variant="soft" onClick={onTest}>Send a test first</Button>}<label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-(--accent)" checked={untested} onChange={(e) => setUntested(e.target.checked)} />Publish without a test</label></div></div>}
        {superAdmin && a && t.scope === "ORG" && (t.defaultFor.includes(a.key) ? <p className="muted">This is the default for {a.name}.</p> : <ToggleRow label={`Use it as the default for "${a.name}"`} checked={def} onChange={setDef} />)}
        <Field label="Or publish at a set time" hint={zoneHint()}><span className="flex gap-2"><Input type="datetime-local" min={localInput(new Date(Date.now() + 60_000))} value={when} onChange={(e) => setWhen(e.target.value)} /><Button variant="soft" disabled={!when || !ready} loading={busy === "schedule"} icon={<CalendarClock className="size-4" />} onClick={() => act("schedule", { publishAt: fromField(when).toISOString() })}>Plan</Button></span></Field>
      </div>
    </Modal>
  );
}

function DetailsModal({ t, w, stamp, canEdit, onClose, onSaved }: { t: Full; w: Work; stamp: string; canEdit: boolean; onClose: () => void; onSaved: (stamp: string) => Promise<void> }) {
  const toast = useToast(); const { data: me } = useMe(); const [folder, setFolder] = useState(t.folder ?? "CUSTOM"); const [tags, setTags] = useState(t.tags.join(", ")); const [shared, setShared] = useState(t.sharedWith); const [editors, setEditors] = useState(t.editorIds); const [busy, setBusy] = useState(false); const a = emailActivity(t.activity); const org = t.scope === "ORG" && t.canPublish;
  const save = async () => { setBusy(true); try { const r = await put<{ updatedAt: string }>(`/design/emails/${t.id}`, { name: w.name, subject: w.subject, ...(w.doc ? { doc: w.doc } : { html: w.html }), folder, tags: tags.split(",").map((x) => x.trim()).filter(Boolean), ...(org ? { sharedWith: shared, editorIds: editors } : {}), updatedAt: stamp }); toast({ tone: "ok", text: "Saved" }); await onSaved(r.updatedAt); } catch (e) { toast({ tone: "bad", text: errorText(e) }); setBusy(false); } };
  const role = (k: string, on: boolean) => setShared(on ? [...shared, k] : shared.filter((x) => x !== k));
  return (
    <Modal open onClose={onClose} title="Details and access" footer={canEdit && <Button loading={busy} onClick={save}>Save</Button>}>
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2"><Field label="Category"><Select disabled={!canEdit} value={folder} onChange={(e) => setFolder(e.target.value)}>{Object.entries(EMAIL_CATEGORIES).filter(([k]) => k !== "BUSINESS").map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field><Field label="Tags" hint="Separated by commas"><Input disabled={!canEdit} value={tags} onChange={(e) => setTags(e.target.value)} data-no-translate /></Field></div>
        <dl className="grid grid-cols-2 gap-3 rounded-xl bg-(--surface-2) p-3 text-sm"><div><dt className="muted">Activity</dt><dd className="font-semibold">{a?.name ?? "Free template"}</dd></div><div><dt className="muted">Version</dt><dd className="font-semibold">{t.version}</dd></div><div><dt className="muted">Sent</dt><dd className="font-semibold">{t.sent}</dd></div><div><dt className="muted">Published</dt><dd className="font-semibold">{t.publishedAt ? fmtDateTime(t.publishedAt) : "Not yet"}</dd></div></dl>
        {org && <><div className="space-y-2.5"><p className="text-sm font-bold">Who may use it</p><ToggleRow label="Admins" checked={shared.includes("admin")} onChange={(x: boolean) => role("admin", x)} /><ToggleRow label="Members" checked={shared.includes("member")} onChange={(x: boolean) => role("member", x)} /></div>
          <div><p className="text-sm font-bold">Who may work on it</p><p className="mb-2 text-xs muted">They save drafts and hand them in. A Super Admin publishes.</p><div className="scroll-thin max-h-44 space-y-1 overflow-y-auto">{t.people.map((p) => <label key={p.id} className="flex min-h-9 items-center gap-2.5 text-sm"><input type="checkbox" className="size-4 accent-(--accent)" checked={editors.includes(p.id)} onChange={(e) => setEditors(e.target.checked ? [...editors, p.id] : editors.filter((x) => x !== p.id))} /><span data-no-translate>{p.name}</span><span className="truncate text-xs muted" data-no-translate>{p.email}</span></label>)}{!t.people.length && <p className="text-sm muted">There are no Admins or Members yet.</p>}</div></div></>}
        {me?.level === "super" && t.status === "PUBLISHED" && a && t.scope === "ORG" && <ToggleRow label={`Default for "${a.name}"`} checked={t.defaultFor.includes(a.key)} onChange={async (on: boolean) => { try { await post(`/design/emails/${t.id}/default`, { activity: a.key, on }); await onSaved(stamp); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } }} />}
      </div>
    </Modal>
  );
}

function VersionsModal({ t, world, canEdit, onClose, onRestored }: { t: Full; world: MailWorld; canEdit: boolean; onClose: () => void; onRestored: () => void }) {
  const toast = useToast(); const { data } = useApi<{ rows: { id: string; version: number; action: string; by: string | null; at: string; note: string | null }[] }>(`/design/history?entity=EMAIL&entityId=${t.id}`); const [id, setId] = useState<string | null>(null); const { data: v } = useApi<{ data: Work }>(id ? `/design/history/${id}` : null);
  const shown = v ? (v.data.doc ? mailHtml(v.data.doc, world, v.data.subject) : fillSample(v.data.subject, v.data.html, world)) : null;
  return (
    <Modal wide open onClose={onClose} title="Versions of this template" footer={canEdit && id && <Button onClick={async () => { try { await post(`/design/history/${id}/restore`); toast({ tone: "ok", text: "Restored" }); onRestored(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } }}>Restore this version</Button>}>
      <div className="grid gap-4 md:grid-cols-[250px_minmax(0,1fr)]"><ol className="scroll-thin max-h-[64vh] space-y-1 overflow-y-auto">{data?.rows.map((r) => <li key={r.id}><button type="button" aria-pressed={id === r.id} onClick={() => setId(r.id)} className={cx("w-full rounded-xl border px-3 py-2 text-start text-sm", id === r.id && "border-(--accent) ring-2 ring-(--ring)")}><b>Version {r.version}</b> <span className="muted">{actionWord(r.action)}</span><span className="block text-xs muted">{[r.by, fmtDateTime(r.at)].filter(Boolean).join(", ")}</span></button></li>)}</ol>{shown ? <div><p className="mb-2 text-sm font-semibold" data-no-translate>{shown.subject}</p><MailFrame html={shown.html} className="h-[60vh]" /></div> : <div className="grid h-[60vh] place-items-center rounded-2xl border text-sm muted">Choose a version to see it</div>}</div>
    </Modal>
  );
}
