"use client";
import { MasterOne } from "@/components/features/MasterPick";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Archive, ArrowDown, ArrowLeft, ArrowUp, CheckCircle2, Copy, Download, GripVertical, History, ImagePlus, Monitor, Plus, Send, Smartphone, Star, Trash2, Upload } from "lucide-react";
import { BLOCK_TYPES, type Block, type BlockType, type SignatureData, type Theme } from "@sampbidx/core";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Skeleton, Tabs, Textarea, errorText, useToast } from "@/components/ui";
import { post, put } from "@/lib/api";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { cx, fmtDate, timeAgo } from "@/lib/format";

export interface Library { emailStyles: { key: string; name: string; subject: string; blocks: Block[] }[]; visualStyles: Theme[]; signatureLayouts: { key: string; name: string; description: string }[]; placeholders: { key: string; label: string }[]; pdfThemes: { key: string; name: string; description: string }[]; pdfLayouts: string[]; documentTypes: Record<string, string>; sections: string[]; defaultSections: string[]; defaultPdfTheme: string; scopes: string[] }
type Tpl = { id: string; kind: string; name: string; style: string; visual: string; subject: string | null; blocks: Block[]; signature: SignatureData | null; scope: string | null; userId: string | null; clientId: string | null; department: string | null; brand: string | null; status: string; version: number; versions: { version: number; approvedAt: string }[]; isDefault: boolean; favorite: boolean; validFrom: string | null; validTo: string | null; clicks: number; archivedAt: string | null; updatedAt: string; preview?: string; canEdit?: boolean; canApprove?: boolean };
const TONE: Record<string, "neutral" | "info" | "ok"> = { DRAFT: "neutral", PENDING: "info", APPROVED: "ok" };
const BLOCK_LABEL: Record<BlockType, string> = { heading: "Heading", paragraph: "Text", quote_tables: "Quotation tables", table: "Table", image: "Image", logo: "Logo", banner: "Banner", divider: "Divider", button: "Button", qr: "QR code", social: "Social links", signature: "Signature", video: "Video thumbnail", html: "Custom HTML", spacer: "Spacer" };
const human = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, " ");

export function useLibrary() { return useApi<Library>("/templates/library"); }

/** A sandboxed preview of e-mail HTML (no scripts can run), at desktop or mobile width. */
export function EmailPreview({ html, className }: { html: string; className?: string }) {
  const [mobile, setMobile] = useState(false);
  return (
    <div className={cx("card overflow-hidden", className)}>
      <div className="flex items-center justify-between border-b px-3 py-2 text-xs"><span className="font-semibold">Preview</span><div className="flex gap-1"><Button size="sm" variant={mobile ? "ghost" : "soft"} icon={<Monitor className="size-3.5" />} onClick={() => setMobile(false)}>Desktop</Button><Button size="sm" variant={mobile ? "soft" : "ghost"} icon={<Smartphone className="size-3.5" />} onClick={() => setMobile(true)}>Mobile</Button></div></div>
      <div className="flex justify-center bg-(--surface-2) p-3"><iframe title="E-mail preview" sandbox="" srcDoc={`<!doctype html><html><body style="margin:0;background:#f1f5f9">${html}</body></html>`} className="h-[560px] rounded-md border bg-white transition-all" style={{ width: mobile ? 375 : "100%" }} /></div>
    </div>
  );
}

export function TemplateGallery({ base }: { base: string }) {
  const { data: me } = useMe();
  const router = useRouter();
  const toast = useToast();
  const { data: lib } = useLibrary();
  const [tab, setTab] = useState<"EMAIL" | "SIGNATURE" | "library">("EMAIL");
  const [archived, setArchived] = useState(false);
  const { data: rows, mutate } = useApi<Tpl[]>(tab === "library" ? null : `/templates?kind=${tab}${archived ? "&archived=1" : ""}`);
  const canEdit = canUse(me, "templates", "edit");
  const [newSig, setNewSig] = useState(false);
  const use = async (style: string, name: string) => { try { const t = await post<{ id: string }>("/templates/duplicate", { fromStyle: style, name }); router.push(`${base}/templates/${t.id}`); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  return (
    <div className="space-y-5">
      <PageHeader title="Template and signature studio" subtitle="Pick a visual design, an e-mail body style and a signature independently. Quotation tables are filled from the approved quotation."
        actions={<>{tab === "SIGNATURE" && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setNewSig(true)}>New signature</Button>}{tab === "EMAIL" && canEdit && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setTab("library")}>New from library</Button>}
          {canEdit && tab !== "library" && <ImportButton onDone={(id) => router.push(`${base}/templates/${id}`)} />}</>} />
      <div className="flex flex-wrap items-center gap-3"><Tabs value={tab} onChange={setTab} tabs={[{ key: "EMAIL", label: "E-mail templates" }, { key: "SIGNATURE", label: "Signatures" }, { key: "library", label: `Pre-built library (${lib?.emailStyles.length ?? "…"} styles)` }]} />
        {tab !== "library" && <label className="ms-auto flex items-center gap-2 text-sm"><input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} />Show archived</label>}</div>
      {tab === "library" && lib && (
        <div className="space-y-6">
          <div><div className="mb-2 font-bold">E-mail body styles</div>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{lib.emailStyles.map((s) => (
              <div key={s.key} className="card flex flex-col p-4"><div className="font-semibold">{s.name}</div><div className="mt-1 line-clamp-3 flex-1 text-xs muted">{s.blocks.find((b) => b.type === "paragraph")?.text}</div><div className="mt-1 text-xs muted">Subject: {s.subject}</div>{canEdit && <Button className="mt-3" size="sm" variant="soft" onClick={() => use(s.key, s.name)}>Use this style</Button>}</div>
            ))}</div></div>
          <div><div className="mb-2 font-bold">Visual designs</div>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">{lib.visualStyles.map((v) => (
              <div key={v.key} className="card overflow-hidden"><div className="h-14" style={{ background: v.layout === "minimal" ? "#fff" : v.headerBg, borderBottom: `3px solid ${v.primary}` }}><div className="p-3 text-sm font-bold" style={{ color: v.layout === "band" || v.layout === "centered" ? "#fff" : v.primary, fontFamily: v.font, textAlign: v.layout === "centered" ? "center" : "left" }}>Aa</div></div><div className="p-3"><div className="text-sm font-semibold">{v.name}</div><div className="text-xs muted">{v.description}</div></div></div>
            ))}</div></div>
          <p className="text-xs muted">The library holds {lib.emailStyles.length} e-mail body styles, {lib.visualStyles.length} visual designs, {lib.signatureLayouts.length} signature designs and {lib.pdfThemes.length} PDF themes. Each is structurally different; colour-only variants are not counted. Your own templates are unlimited.</p>
        </div>
      )}
      {tab !== "library" && !rows && <Skeleton className="h-40" />}
      {tab !== "library" && rows?.length === 0 && <Empty title={tab === "EMAIL" ? "No e-mail templates yet" : "No signatures yet"} text={tab === "EMAIL" ? "Start from a pre-built style in the library." : "Create your personal signature. Company and campaign signatures need full template access."} />}
      {tab !== "library" && !!rows?.length && (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{rows.map((t) => (
          <Link key={t.id} href={`${base}/templates/${t.id}`} className="card block p-4 transition hover:-translate-y-0.5 hover:shadow-lg">
            <div className="flex items-start justify-between gap-2"><div className="font-semibold">{t.name}</div><div className="flex items-center gap-1">{t.favorite && <Star className="size-4 fill-amber-400 text-amber-400" />}{t.isDefault && <Badge tone="accent">Default</Badge>}<Badge tone={TONE[t.status]}>{human(t.status)}</Badge></div></div>
            <div className="mt-1 text-xs muted">{t.kind === "SIGNATURE" ? `${human(t.scope ?? "USER")} signature · ${lib?.signatureLayouts.find((l) => l.key === t.style)?.name ?? t.style}${t.validTo ? ` · until ${fmtDate(t.validTo)}` : ""}${t.clicks ? ` · ${t.clicks} banner clicks` : ""}` : `${lib?.emailStyles.find((s) => s.key === t.style)?.name ?? t.style} · ${lib?.visualStyles.find((v) => v.key === t.visual)?.name ?? t.visual}`} · v{t.version} · {timeAgo(t.updatedAt)}</div>
            {t.preview && <div className="mt-3 max-h-28 overflow-hidden rounded-lg border bg-white p-2 text-black" dangerouslySetInnerHTML={{ __html: t.preview }} />}
          </Link>
        ))}</div>
      )}
      {newSig && <NewSignatureModal base={base} onClose={() => setNewSig(false)} canScope={canUse(me, "templates", "full")} me={me?.name ?? ""} />}
    </div>
  );
}

function ImportButton({ onDone }: { onDone: (id: string) => void }) {
  const toast = useToast();
  return (
    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-semibold hover:bg-(--surface-2)"><Upload className="size-4" />Import
      <input type="file" accept=".json" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; try { const t = await post<{ id: string }>("/templates/import", JSON.parse(await f.text())); onDone(t.id); } catch (er) { toast({ tone: "bad", text: errorText(er) }); } }} />
    </label>
  );
}

function NewSignatureModal({ base, onClose, canScope, me }: { base: string; onClose: () => void; canScope: boolean; me: string }) {
  const router = useRouter();
  const toast = useToast();
  const [name, setName] = useState("My signature");
  const [scope, setScope] = useState("USER");
  return (
    <Modal open onClose={onClose} title="New signature" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={async () => { try { const t = await post<{ id: string }>("/templates", { kind: "SIGNATURE", name, style: "classic", scope, signature: { name: me || name } }); router.push(`${base}/templates/${t.id}`); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } }}>Create</Button></>}>
      <div className="space-y-3"><Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Level" hint="Used in this order: campaign, client, personal, department, brand, company."><Select value={scope} onChange={(e) => setScope(e.target.value)}><option value="USER">Personal</option>{canScope && ["COMPANY", "BRAND", "DEPARTMENT", "CLIENT", "CAMPAIGN"].map((s) => <option key={s} value={s}>{human(s)}</option>)}</Select></Field></div>
    </Modal>
  );
}

export function TemplateEditor({ base, id }: { base: string; id: string }) {
  const { data: t, mutate } = useApi<Tpl>(`/templates/${id}`);
  if (!t) return <Skeleton className="h-96" />;
  return t.kind === "SIGNATURE" ? <SignatureEditor base={base} t={t} onChange={mutate} /> : <BodyEditor base={base} t={t} onChange={mutate} />;
}

function Toolbar({ base, t, dirty, save, onChange }: { base: string; t: Tpl; dirty: boolean; save: () => Promise<void>; onChange: () => void }) {
  const toast = useToast();
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const [versions, setVersions] = useState(false);
  const act = async (k: string, fn: () => Promise<unknown>, ok: string) => { setBusy(k); try { await fn(); toast({ tone: "ok", text: ok }); onChange(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(""); };
  return (
    <>
      <Link href={`${base}/templates`} className="inline-flex items-center gap-1.5 text-sm muted hover:text-(--text)"><ArrowLeft className="size-4" />Templates</Link>
      <PageHeader title={<>{t.name} <Badge tone={TONE[t.status]}>{human(t.status)}</Badge> <span className="text-base font-normal muted">v{t.version}</span>{t.isDefault && <Badge tone="accent">Default</Badge>}</>}
        actions={<>
          <Button variant="ghost" icon={<Star className={cx("size-4", t.favorite && "fill-amber-400 text-amber-400")} />} onClick={() => act("fav", () => post(`/templates/${t.id}/favorite`), t.favorite ? "Removed from favourites" : "Added to favourites")}>Favourite</Button>
          <a href={`/api/templates/${t.id}/export`}><Button variant="ghost" icon={<Download className="size-4" />}>Export</Button></a>
          <Button variant="ghost" icon={<Copy className="size-4" />} onClick={() => act("dup", async () => { const d = await post<{ id: string }>("/templates/duplicate", { fromId: t.id }); router.push(`${base}/templates/${d.id}`); }, "Duplicated")}>Duplicate</Button>
          {t.versions.length > 0 && <Button variant="ghost" icon={<History className="size-4" />} onClick={() => setVersions(true)}>Versions</Button>}
          {dirty && <Button variant="primary" loading={busy === "save"} onClick={() => { setBusy("save"); save().finally(() => setBusy("")); }}>Save</Button>}
          {!dirty && t.status === "DRAFT" && <Button icon={<Send className="size-4" />} loading={busy === "sub"} onClick={() => act("sub", () => post(`/templates/${t.id}/submit`), "Submitted for approval")}>Submit</Button>}
          {!dirty && ["DRAFT", "PENDING"].includes(t.status) && (t.canApprove || (t.kind === "SIGNATURE" && t.scope === "USER")) && <Button variant="primary" icon={<CheckCircle2 className="size-4" />} loading={busy === "ap"} onClick={() => act("ap", () => post(`/templates/${t.id}/approve`, {}), "Approved")}>Approve</Button>}
          {!dirty && t.status === "APPROVED" && !t.isDefault && <Button variant="soft" onClick={() => act("def", () => post(`/templates/${t.id}/default`), "Set as default")}>Make default</Button>}
          <Button variant="ghost" icon={<Archive className="size-4" />} onClick={() => act("arch", () => post(`/templates/${t.id}/archive`, { restore: !!t.archivedAt }), t.archivedAt ? "Restored" : "Archived")}>{t.archivedAt ? "Restore" : "Archive"}</Button>
        </>} />
      {t.status === "APPROVED" && <div className="card p-3 text-sm muted">Approved. Saving a change starts version {t.version + 1} as a draft that needs approval again.</div>}
      <Modal open={versions} onClose={() => setVersions(false)} title="Approved versions">
        {[...t.versions].reverse().map((v) => <div key={v.version} className="flex items-center justify-between border-b py-2 text-sm last:border-0"><span>v{v.version} · approved {fmtDate(v.approvedAt)}</span><Button size="sm" variant="ghost" onClick={() => { act("rb", () => post(`/templates/${t.id}/rollback`, { version: v.version }), `Restored v${v.version} as a new draft`); setVersions(false); }}>Restore</Button></div>)}
      </Modal>
    </>
  );
}

function BodyEditor({ base, t, onChange }: { base: string; t: Tpl; onChange: () => void }) {
  const toast = useToast();
  const { data: lib } = useLibrary();
  const { data: bids } = useApi<{ id: string; ref: string; title: string; status: string }[]>("/bids?status=approved,scheduled,quotation_sent,awaiting_response,negotiation");
  const [blocks, setBlocks] = useState<Block[]>(t.blocks);
  const [visual, setVisual] = useState(t.visual);
  const [subject, setSubject] = useState(t.subject ?? "");
  const [name, setName] = useState(t.name);
  const [sel, setSel] = useState<string | null>(t.blocks[0]?.id ?? null);
  const [bidId, setBidId] = useState("");
  const [html, setHtml] = useState("");
  const [drag, setDrag] = useState<number | null>(null);
  const dirty = JSON.stringify(blocks) !== JSON.stringify(t.blocks) || visual !== t.visual || subject !== (t.subject ?? "") || name !== t.name;
  useEffect(() => {
    const h = setTimeout(async () => { try { setHtml((await post<{ html: string }>("/templates/preview", { blocks, visual, bidId: bidId || undefined })).html); } catch { /* preview errors are shown on save */ } }, 300);
    return () => clearTimeout(h);
  }, [blocks, visual, bidId]);
  const cur = blocks.find((b) => b.id === sel);
  const setCur = (p: Partial<Block>) => setBlocks(blocks.map((b) => (b.id === sel ? { ...b, ...p } : b)));
  const move = (i: number, d: number) => { const j = i + d; if (j < 0 || j >= blocks.length) return; const n = [...blocks]; [n[i], n[j]] = [n[j], n[i]]; setBlocks(n); };
  const add = (type: BlockType) => { const b: Block = { id: `b${Date.now()}`, type, ...(type === "heading" ? { text: "Heading", level: 2 } : type === "paragraph" ? { text: "Text" } : type === "button" ? { label: "View proposal", href: "{{proposal_link}}" } : type === "table" ? { rows: [["Column A", "Column B"], ["", ""]] } : {}) }; setBlocks([...blocks, b]); setSel(b.id); };
  const save = async () => { try { await put(`/templates/${t.id}`, { blocks, visual, subject, name }); toast({ tone: "ok", text: "Saved" }); onChange(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  return (
    <div className="space-y-4">
      <Toolbar base={base} t={t} dirty={dirty} save={save} onChange={onChange} />
      <div className="grid gap-4 xl:grid-cols-[300px_1fr_1fr]">
        <div className="card space-y-3 p-4">
          <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Subject line"><Input value={subject} onChange={(e) => setSubject(e.target.value)} /></Field>
          <Field label="Visual design"><Select value={visual} onChange={(e) => setVisual(e.target.value)}>{lib?.visualStyles.map((v) => <option key={v.key} value={v.key}>{v.name}</option>)}</Select></Field>
          <Field label="Preview with bid" hint="Approved bids show real figures."><Select value={bidId} onChange={(e) => setBidId(e.target.value)}><option value="">Sample placeholders</option>{bids?.map((b) => <option key={b.id} value={b.id}>{b.ref} · {b.title}</option>)}</Select></Field>
          <div><div className="mb-1 text-xs font-semibold muted">Add a block</div><div className="flex flex-wrap gap-1">{BLOCK_TYPES.map((b) => <button key={b} className="rounded-lg border px-2 py-1 text-xs hover:bg-(--surface-2)" onClick={() => add(b)}>{BLOCK_LABEL[b]}</button>)}</div></div>
          <div><div className="mb-1 text-xs font-semibold muted">Placeholders</div><div className="flex flex-wrap gap-1">{lib?.placeholders.map((p) => <button key={p.key} title={p.label} className="rounded bg-(--surface-2) px-1.5 py-0.5 font-mono text-[11px] hover:bg-(--accent)/15" onClick={() => cur && ["heading", "paragraph", "html"].includes(cur.type) && setCur({ text: `${cur.text ?? ""}{{${p.key}}}` })}>{`{{${p.key}}}`}</button>)}</div></div>
        </div>
        <div className="space-y-3">
          <div className="card divide-y">{blocks.map((b, i) => (
            <div key={b.id} draggable onDragStart={() => setDrag(i)} onDragOver={(e) => e.preventDefault()} onDrop={() => { if (drag === null || drag === i) return; const n = [...blocks]; const [m] = n.splice(drag, 1); n.splice(i, 0, m); setBlocks(n); setDrag(null); }}
              className={cx("flex cursor-pointer items-center gap-2 px-3 py-2 text-sm", sel === b.id && "bg-(--accent)/10")} onClick={() => setSel(b.id)}>
              <GripVertical className="size-4 shrink-0 cursor-grab muted" /><Badge>{BLOCK_LABEL[b.type]}</Badge><span className="flex-1 truncate muted">{b.text ?? b.label ?? b.url ?? ""}</span>{b.showFor?.length ? <Badge tone="info">{b.showFor.join("/")}</Badge> : null}
              <button aria-label="Move up" onClick={(e) => { e.stopPropagation(); move(i, -1); }}><ArrowUp className="size-3.5 muted" /></button><button aria-label="Move down" onClick={(e) => { e.stopPropagation(); move(i, 1); }}><ArrowDown className="size-3.5 muted" /></button><button aria-label="Remove block" onClick={(e) => { e.stopPropagation(); setBlocks(blocks.filter((x) => x.id !== b.id)); }}><Trash2 className="size-3.5 muted hover:text-red-600" /></button>
            </div>
          ))}</div>
          {cur && <BlockProps b={cur} set={setCur} />}
        </div>
        <EmailPreview html={html} />
      </div>
    </div>
  );
}

function AssetInput({ value, onChange, label }: { value?: string; onChange: (url: string) => void; label: string }) {
  const toast = useToast();
  return (
    <Field label={label}><div className="flex gap-2"><Input value={value ?? ""} placeholder="https://… or upload" onChange={(e) => onChange(e.target.value)} />
      <label className="inline-flex cursor-pointer items-center rounded-xl border px-2.5 hover:bg-(--surface-2)" title="Upload image"><ImagePlus className="size-4" /><input type="file" accept="image/png,image/jpeg,image/gif,image/webp" className="hidden" onChange={async (e) => {
        const f = e.target.files?.[0]; if (!f) return;
        const b64 = await new Promise<string>((r) => { const fr = new FileReader(); fr.onload = () => r(String(fr.result).split(",")[1] ?? ""); fr.readAsDataURL(f); });
        try { onChange((await post<{ url: string }>("/templates/assets", { name: f.name, mime: f.type, dataBase64: b64 })).url); } catch (er) { toast({ tone: "bad", text: errorText(er) }); }
      }} /></label></div></Field>
  );
}

function BlockProps({ b, set }: { b: Block; set: (p: Partial<Block>) => void }) {
  return (
    <div className="card space-y-3 p-4">
      <div className="text-sm font-bold">{BLOCK_LABEL[b.type]}</div>
      {["heading", "paragraph", "html"].includes(b.type) && <Field label={b.type === "html" ? "HTML (scripts and event handlers are removed)" : "Text"}><Textarea rows={b.type === "heading" ? 2 : 6} value={b.text ?? ""} onChange={(e) => set({ text: e.target.value })} /></Field>}
      {b.type === "heading" && <Field label="Size"><Select value={b.level ?? 2} onChange={(e) => set({ level: Number(e.target.value) as 1 | 2 | 3 })}><option value={1}>Large</option><option value={2}>Medium</option><option value={3}>Small</option></Select></Field>}
      {["image", "logo", "banner", "video"].includes(b.type) && <AssetInput label={b.type === "video" ? "Thumbnail image" : "Image"} value={b.url} onChange={(url) => set({ url })} />}
      {["image", "banner", "video", "button"].includes(b.type) && <Field label={b.type === "video" ? "Video link (opens in the browser)" : "Link"}><Input value={b.href ?? ""} onChange={(e) => set({ href: e.target.value })} /></Field>}
      {["button", "video", "qr"].includes(b.type) && <Field label="Label"><Input value={b.label ?? ""} onChange={(e) => set({ label: e.target.value })} /></Field>}
      {b.type === "table" && <Field label="Rows (one per line, cells separated by |)"><Textarea rows={5} value={(b.rows ?? []).map((r) => r.join(" | ")).join("\n")} onChange={(e) => set({ rows: e.target.value.split("\n").map((l) => l.split("|").map((c) => c.trim())) })} /></Field>}
      {b.type === "social" && <Field label="Links (network | url per line)"><Textarea rows={4} value={(b.links ?? []).map((l) => `${l.network} | ${l.url}`).join("\n")} onChange={(e) => set({ links: e.target.value.split("\n").filter(Boolean).map((l) => { const [network, url] = l.split("|").map((x) => x.trim()); return { network, url: url ?? "" }; }) })} /></Field>}
      {b.type === "video" && <p className="text-xs muted">E-mail apps do not play embedded video, so a clickable thumbnail is used.</p>}
      {b.type === "qr" && <p className="text-xs muted">Shows a QR code that verifies the generated quotation PDF.</p>}
      <div className="grid grid-cols-2 gap-2">
        <Field label="Align"><Select value={b.align ?? "left"} onChange={(e) => set({ align: e.target.value as Block["align"] })}><option value="left">Left</option><option value="center">Centre</option><option value="right">Right</option></Select></Field>
        <Field label="Show only for"><Select value={b.showFor?.[0] ?? ""} onChange={(e) => set({ showFor: e.target.value ? [e.target.value] : undefined })}><option value="">All categories</option><option value="quantitative">Quantitative</option><option value="qualitative">Qualitative</option><option value="mixed">Both</option><option value="other">Other industries</option></Select></Field>
      </div>
    </div>
  );
}

function SignatureEditor({ base, t, onChange }: { base: string; t: Tpl; onChange: () => void }) {
  const toast = useToast();
  const { data: lib } = useLibrary();
  const { data: me } = useMe();
  const [d, setD] = useState<SignatureData>(t.signature ?? { name: "" });
  const [style, setStyle] = useState(t.style);
  const [meta, setMeta] = useState({ name: t.name, scope: t.scope ?? "USER", department: t.department ?? "", brand: t.brand ?? "", validFrom: t.validFrom?.slice(0, 10) ?? "", validTo: t.validTo?.slice(0, 10) ?? "" });
  const [html, setHtml] = useState("");
  const dirty = JSON.stringify(d) !== JSON.stringify(t.signature ?? { name: "" }) || style !== t.style || meta.name !== t.name || meta.scope !== (t.scope ?? "USER") || meta.validTo !== (t.validTo?.slice(0, 10) ?? "") || meta.validFrom !== (t.validFrom?.slice(0, 10) ?? "") || meta.department !== (t.department ?? "") || meta.brand !== (t.brand ?? "");
  useEffect(() => { const h = setTimeout(async () => { try { setHtml((await post<{ html: string }>("/templates/preview", { signature: { ...d, name: d.name || "Your name" }, style })).html); } catch { /* ignore */ } }, 250); return () => clearTimeout(h); }, [d, style]);
  const f = (k: keyof SignatureData) => ({ value: (d[k] as string) ?? "", onChange: (e: { target: { value: string } }) => setD({ ...d, [k]: e.target.value }) });
  const save = async () => { try { await put(`/templates/${t.id}`, { name: meta.name, style, signature: d, scope: meta.scope, department: meta.department || null, brand: meta.brand || null, validFrom: meta.validFrom || null, validTo: meta.validTo || null }); toast({ tone: "ok", text: "Saved" }); onChange(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  const full = canUse(me, "templates", "full");
  return (
    <div className="space-y-4">
      <Toolbar base={base} t={t} dirty={dirty} save={save} onChange={onChange} />
      <div className="grid gap-4 xl:grid-cols-[1fr_1fr]">
        <div className="card space-y-3 p-4">
          <div className="grid grid-cols-2 gap-3"><Field label="Signature name"><Input value={meta.name} onChange={(e) => setMeta({ ...meta, name: e.target.value })} /></Field>
            <Field label="Level"><Select disabled={!full} value={meta.scope} onChange={(e) => setMeta({ ...meta, scope: e.target.value })}>{(lib?.scopes ?? ["USER"]).map((s) => <option key={s} value={s}>{s === "USER" ? "Personal" : human(s)}</option>)}</Select></Field></div>
          {meta.scope === "DEPARTMENT" && <Field label="Department"><MasterOne list="departments" label="Department" value={meta.department} onChange={(v) => setMeta({ ...meta, department: v })} /></Field>}
          {meta.scope === "BRAND" && <Field label="Brand"><Input value={meta.brand} onChange={(e) => setMeta({ ...meta, brand: e.target.value })} /></Field>}
          {["CAMPAIGN", "CLIENT", "USER", "BRAND"].includes(meta.scope) && <div className="grid grid-cols-2 gap-3"><Field label="Active from"><Input type="date" value={meta.validFrom} onChange={(e) => setMeta({ ...meta, validFrom: e.target.value })} /></Field><Field label="Expires"><Input type="date" value={meta.validTo} onChange={(e) => setMeta({ ...meta, validTo: e.target.value })} /></Field></div>}
          <Field label="Design"><div className="grid grid-cols-2 gap-2">{lib?.signatureLayouts.map((l) => <button key={l.key} onClick={() => setStyle(l.key)} className={cx("rounded-xl border p-2 text-left text-xs", style === l.key && "border-(--accent) bg-(--accent)/10")}><b>{l.name}</b><div className="muted">{l.description}</div></button>)}</div></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Name"><Input {...f("name")} /></Field><Field label="Designation"><Input {...f("designation")} /></Field>
            <Field label="Company"><Input {...f("company")} /></Field><Field label="E-mail"><Input {...f("email")} /></Field>
            <Field label="Phone"><Input {...f("phone")} /></Field><Field label="Website"><Input {...f("website")} /></Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <AssetInput label="Logo" value={d.logoUrl} onChange={(v) => setD({ ...d, logoUrl: v })} /><AssetInput label="Profile photo" value={d.photoUrl} onChange={(v) => setD({ ...d, photoUrl: v })} />
            <AssetInput label="Handwritten signature" value={d.handwrittenUrl} onChange={(v) => setD({ ...d, handwrittenUrl: v })} /><AssetInput label="Promotional banner" value={d.bannerUrl} onChange={(v) => setD({ ...d, bannerUrl: v })} />
            <Field label="Banner link (clicks are counted)"><Input {...f("bannerHref")} /></Field><AssetInput label="Video thumbnail" value={d.videoThumbUrl} onChange={(v) => setD({ ...d, videoThumbUrl: v })} />
            <Field label="Video link"><Input {...f("videoUrl")} /></Field>
          </div>
          <Field label="Social links (network | url per line)"><Textarea rows={3} value={(d.social ?? []).map((s) => `${s.network} | ${s.url}`).join("\n")} onChange={(e) => setD({ ...d, social: e.target.value.split("\n").filter(Boolean).map((l) => { const [network, url] = l.split("|").map((x) => x.trim()); return { network, url: url ?? "" }; }) })} /></Field>
          <Field label="Disclaimer"><Textarea rows={2} {...f("disclaimer")} /></Field>
          <p className="text-xs muted">PNG, JPEG, GIF (animated) and WebP images are supported. SVG is not shown by most e-mail apps, so export it as PNG first.</p>
        </div>
        <div className="space-y-3"><EmailPreview html={html} />{t.clicks > 0 && <div className="card p-3 text-sm">Banner clicks recorded: <b>{t.clicks}</b></div>}</div>
      </div>
    </div>
  );
}

export function useEmailTemplates() { return useApi<Tpl[]>("/templates?kind=EMAIL"); }
export function useSignatures() { return useApi<Tpl[]>("/templates?kind=SIGNATURE"); }
export type { Tpl };
