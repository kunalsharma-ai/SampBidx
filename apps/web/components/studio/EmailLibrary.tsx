"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Archive, Brush, Copy, Eye, FileText, LayoutTemplate, Pencil, Plus, RotateCcw, Search, Trash2, Upload } from "lucide-react";
import { EMAIL_ACTIVITIES, EMAIL_AUDIENCES, EMAIL_CATEGORIES, EMAIL_DESIGNS, emailActivity, emailDesign, isCompleteMail, type EmailAudience } from "@sampbidx/core";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Skeleton, Tabs, Textarea, errorText, useToast, CardTitle } from "@/components/ui";
import { del, post } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { APP } from "@/lib/routing";
import { cx, timeAgo } from "@/lib/format";
import { BidPicker, Chips, DeviceSwitch, FavButton, IconButton, MailFrame, MailThumb, STATUS, STUDIO, StateBadge, activityName, fillSample, mailHtml, readyDoc, type Device, type MailWorld, type Vars } from "./shared";
import { ArchivedList } from "@/components/features/records";

export interface MailRow {
  id: string; name: string; subject: string; status: string; design: string | null; activity: string | null; folder: string | null; tags: string[]; doc: unknown; scope: string; version: number; favorite: boolean; hasDraft: boolean; defaultFor: string[]; automated: boolean; inUse: boolean; sent: number; lastUsed: string | null; canEdit: boolean; canPublish: boolean; updatedAt: string; updatedBy: string | null; publishAt: string | null;
}
export interface MailList extends MailWorld { rows: MailRow[]; tags: string[]; statuses: Record<string, number>; folders: Record<string, number>; designs: string[] | null; canCreate: boolean; manages: boolean }
type Show = { title: string; activity?: string; design?: string; row?: MailRow };

/** One e-mail, large, on three screen sizes and with the data of a real bid. */
export function EmailPreview({ show, world, onClose, onUse, busy }: { show: Show; world?: MailWorld; onClose: () => void; onUse?: (design: string) => void; busy?: boolean }) {
  const [device, setDevice] = useState<Device>("desktop"); const [design, setDesign] = useState(show.design ?? "corporate"); const [bid, setBid] = useState("");
  const { data: vars } = useApi<Vars>(bid ? `/design/emails/data?bidId=${bid}` : null); const { data: full } = useApi<{ subject: string; html: string }>(show.row ? `/design/emails/${show.row.id}` : null);
  const a = emailActivity(show.activity); const r = useMemo(() => (show.row ? (full ? fillSample(full.subject, full.html, world, vars) : null) : a ? mailHtml(readyDoc(a.key, design), world, a.subject, vars) : null), [show.row, full, world, vars, a, design]);
  return (
    <Modal wide open onClose={onClose} title={show.title} footer={onUse && <Button loading={busy} icon={<Brush className="size-4" />} onClick={() => onUse(design)}>Use this design</Button>}>
      <div className="mb-3 flex flex-wrap items-center gap-2"><DeviceSwitch value={device} onChange={setDevice} /><BidPicker value={bid} onChange={setBid} />{!show.row && <Select aria-label="Design" className="h-9 w-auto! py-1! text-sm!" value={design} onChange={(e) => setDesign(e.target.value)}>{EMAIL_DESIGNS.map((d) => <option key={d.key} value={d.key}>{d.name}</option>)}</Select>}</div>
      {r ? <><p className="mb-3 text-sm"><span className="muted">Subject: </span><b data-no-translate>{r.subject}</b></p><MailFrame html={r.html} device={device} className="h-[62vh]" /></> : <Skeleton className="h-[62vh]" />}
    </Modal>
  );
}

function useCreate() {
  const router = useRouter(); const toast = useToast(); const [busy, setBusy] = useState<string | null>(null);
  const create = async (body: Record<string, unknown>, key = "x") => { setBusy(key); try { const r = await post<{ id: string }>("/design/emails", body); router.push(`${STUDIO}/editor/${r.id}`); } catch (e) { toast({ tone: "bad", text: errorText(e) }); setBusy(null); } };
  return { create, busy };
}

function DesignCards({ activity, world, allowed, canCreate, onLook }: { activity: string; world?: MailWorld; allowed: string[] | null; canCreate: boolean; onLook: (design: string) => void }) {
  const { create, busy } = useCreate(); const a = emailActivity(activity)!;
  return (
    <div className="grid gap-5 sm:grid-cols-2 2xl:grid-cols-3">
      {EMAIL_DESIGNS.filter((d) => !allowed || allowed.includes(d.key)).map((d) => (
        <article key={activity + d.key} className="st-card">
          <button type="button" onClick={() => onLook(d.key)} aria-label={`Preview ${a.name}, ${d.name}`} className="block w-full"><MailThumb label={`${a.name}, ${d.name}`} height={300} html={() => mailHtml(readyDoc(activity, d.key), world, a.subject).html} /></button>
          <div className="flex flex-1 flex-col border-t p-4">
            <h3 className="font-bold">{d.name}</h3><p className="mt-1 flex-1 text-xs leading-relaxed muted">{d.description}</p>
            <div className="mt-3 flex flex-wrap gap-2"><Button size="sm" variant="soft" icon={<Eye className="size-3.5" />} onClick={() => onLook(d.key)}>Preview</Button>{canCreate && <Button size="sm" loading={busy === d.key} icon={<Brush className="size-3.5" />} onClick={() => create({ activity, design: d.key }, d.key)}>Use and edit</Button>}</div>
          </div>
        </article>
      ))}
    </div>
  );
}

function SavedCard({ r, world, reload, onLook }: { r: MailRow; world: MailList; reload: () => void; onLook: () => void }) {
  const toast = useToast(); const router = useRouter(); const [ask, setAsk] = useState(false);
  const act = async (f: () => Promise<unknown>, ok?: string) => { try { await f(); if (ok) toast({ tone: "ok", text: ok }); reload(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  return (
    <article className="st-card" data-template={r.id}>
      <button type="button" onClick={onLook} className="block w-full" aria-label={`Preview ${r.name}`}><SavedThumb r={r} world={world} /></button>
      <div className="flex flex-1 flex-col border-t p-4">
        <div className="flex items-start gap-1"><h3 className="min-w-0 flex-1 font-bold leading-snug" data-no-translate>{r.name}</h3><FavButton on={r.favorite} onClick={() => act(() => post(`/design/emails/${r.id}/favorite`))} /></div>
        <p className="mt-0.5 truncate text-xs muted" data-no-translate>{r.subject}</p>
        <div className="mt-2.5 flex flex-wrap gap-1.5"><StateBadge status={r.status} inUse={r.inUse} />{r.hasDraft && <Badge tone="warn">Unpublished changes</Badge>}{r.scope === "USER" && <Badge tone="info">Mine</Badge>}{r.defaultFor.length > 0 && <Badge tone="accent">Default</Badge>}{r.automated && <Badge tone="accent">Automatic</Badge>}{r.tags.slice(0, 3).map((t) => <Badge key={t}><span data-no-translate>{t}</span></Badge>)}</div>
        <p className="mt-2.5 flex-1 text-xs muted">{[activityName(r.activity), r.design ? emailDesign(r.design).name : "Own HTML", r.sent ? `sent ${r.sent} time${r.sent === 1 ? "" : "s"}` : null].filter(Boolean).join(", ")}. Changed {timeAgo(r.updatedAt)}{r.updatedBy ? <> by <span data-no-translate>{r.updatedBy}</span></> : null}.</p>
        <div className="mt-2 flex items-center gap-0.5 border-t pt-2">
          {r.canEdit && r.status !== "ARCHIVED" && <Link href={`${STUDIO}/editor/${r.id}`}><Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />}>Edit</Button></Link>}
          <span className="flex-1" />
          <IconButton label="Preview" onClick={onLook}><Eye className="size-4" /></IconButton>
          {world.canCreate && <IconButton label="Duplicate" onClick={() => act(async () => { const n = await post<{ id: string }>(`/design/emails/${r.id}/duplicate`, {}); router.push(`${STUDIO}/editor/${n.id}`); })}><Copy className="size-4" /></IconButton>}
          {r.canEdit && r.status !== "ARCHIVED" && r.canPublish && <IconButton label="Archive" onClick={() => act(() => post(`/design/emails/${r.id}/status`, { action: "archive" }), "Template archived")}><Archive className="size-4" /></IconButton>}
          {r.canEdit && r.status === "ARCHIVED" && <IconButton label="Restore" onClick={() => act(() => post(`/design/emails/${r.id}/status`, { action: "restore" }), "Template restored as a draft")}><RotateCcw className="size-4" /></IconButton>}
          {r.canEdit && ["DRAFT", "ARCHIVED", "PREVIEW", "TESTING"].includes(r.status) && <IconButton label="Delete" onClick={() => setAsk(true)}><Trash2 className="size-4" /></IconButton>}
        </div>
      </div>
      <Modal open={ask} onClose={() => setAsk(false)} title="Delete this template?" footer={<><Button variant="ghost" onClick={() => setAsk(false)}>Keep it</Button><Button variant="danger" onClick={() => { setAsk(false); void act(() => del(`/design/emails/${r.id}`), "Template deleted"); }}>Delete template</Button></>}><p className="text-sm">Its content stays in the design history. Templates that were used for messages cannot be deleted, only archived.</p></Modal>
    </article>
  );
}
function SavedThumb({ r, world }: { r: MailRow; world: MailWorld }) {
  const { data } = useApi<{ html: string; subject: string }>(r.doc ? null : `/design/emails/${r.id}`);
  const html = r.doc ? () => mailHtml(r.doc as never, world, r.subject).html : data ? () => fillSample(r.subject, data.html, world).html : "";
  return <MailThumb key={`${r.updatedAt}${!!data}`} label={r.name} height={230} html={html} />;
}

const VIEWS = [{ key: "ready", label: "Ready designs" }, { key: "saved", label: "Saved templates" }] as const;
/** Every activity in every design, and the templates the organisation keeps. */
export function EmailLibrary() {
  const params = useSearchParams(); const first = params.get("activity"); const [view, setView] = useState<"ready" | "saved">(params.get("view") === "saved" ? "saved" : "ready"); const [aud, setAud] = useState<EmailAudience>(emailActivity(first)?.audience ?? "client"); const [activity, setActivity] = useState(emailActivity(first)?.key ?? "QUOTE_SUBMIT");
  const [q, setQ] = useState(""); const [look, setLook] = useState<Show | null>(params.get("design") ? { title: activityName("QUOTE_SUBMIT") ?? "", activity: "QUOTE_SUBMIT", design: params.get("design")! } : null); const [upload, setUpload] = useState(false);
  const [f, setF] = useState({ folder: "", status: params.get("status") ?? "", tag: "", design: "", sort: "", favorite: "" }); const { create, busy } = useCreate();
  const query = new URLSearchParams(Object.entries({ ...f, q: view === "saved" ? q : "" }).filter(([, v]) => v)); const { data: base } = useApi<MailList>("/design/emails"); const { data: saved, mutate } = useApi<MailList>(view === "saved" ? `/design/emails?${query}` : null);
  const acts = useMemo(() => { const s = q.trim().toLowerCase(); return EMAIL_ACTIVITIES.filter((a) => (s ? `${a.name} ${a.group} ${a.subject}`.toLowerCase().includes(s) : a.audience === aud)); }, [aud, q]);
  const groups = useMemo(() => acts.reduce<Record<string, typeof acts>>((g, a) => { (g[a.group] ??= []).push(a); return g; }, {}), [acts]);
  const pick = acts.some((a) => a.key === activity) ? activity : acts[0]?.key ?? activity; const cur = emailActivity(pick)!; const mine = (base?.rows ?? []).filter((r) => r.activity === pick);
  return (
    <div>
      <PageHeader title="Email Template Library" subtitle={`${EMAIL_ACTIVITIES.length} business activities, ${EMAIL_DESIGNS.length} designs each. Take one, change it and publish it.`} actions={base?.canCreate && <><Button variant="soft" icon={<Upload className="size-4" />} onClick={() => setUpload(true)}>Paste HTML</Button><Link href={`${STUDIO}/editor`}><Button icon={<Plus className="size-4" />}>New template</Button></Link></>} />
      <div className="mb-5 flex flex-wrap items-center gap-3"><Tabs tabs={VIEWS.map((v) => ({ key: v.key, label: v.label }))} value={view} onChange={setView} /><div className="relative min-w-56 flex-1 sm:max-w-sm"><Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 muted" /><Input className="ps-9!" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" placeholder={view === "ready" ? "Search activities, for example invoice" : "Search name, subject or tag"} /></div></div>
      {view === "ready" ? (
        <>
          {!q && <Chips label="Kind of e-mail" value={aud} onChange={(k) => { setAud(k); setActivity(EMAIL_ACTIVITIES.find((a) => a.audience === k)!.key); }} items={(Object.keys(EMAIL_AUDIENCES) as EmailAudience[]).map((k) => ({ key: k, label: EMAIL_AUDIENCES[k], n: EMAIL_ACTIVITIES.filter((a) => a.audience === k).length }))} />}
          {!acts.length ? <Empty icon={<LayoutTemplate className="size-6" />} title="No activity found" text="Try another word, or start with an empty template." /> : (
            <div className="mt-5 grid items-start gap-6 lg:grid-cols-[250px_minmax(0,1fr)]">
              <Select aria-label="Activity" className="lg:hidden" value={pick} onChange={(e) => setActivity(e.target.value)}>{Object.entries(groups).map(([g, list]) => <optgroup key={g} label={g}>{list.map((a) => <option key={a.key} value={a.key}>{a.name}</option>)}</optgroup>)}</Select>
              <nav className="card scroll-thin sticky top-20 hidden max-h-[calc(100vh-7rem)] overflow-y-auto p-3 lg:block" aria-label="Activities">{Object.entries(groups).map(([g, list]) => <div key={g} className="mb-3 last:mb-0"><p className="px-2 pb-1 text-xs font-semibold muted">{g}</p>{list.map((a) => <button key={a.key} type="button" aria-current={a.key === pick} onClick={() => setActivity(a.key)} className={cx("block w-full rounded-lg px-2 py-1.5 text-start text-sm leading-snug", a.key === pick ? "bg-(--accent) font-semibold text-(--accent-ink)" : "hover:bg-(--surface-2)")}>{a.name}</button>)}</div>)}</nav>
              <div className="min-w-0">
                <div className="mb-4 flex flex-wrap items-end justify-between gap-2"><div><h2 className="text-xl font-bold">{cur.name}</h2><p className="text-sm muted" data-no-translate>{cur.subject}</p></div>{cur.audience === "system" && <p className="max-w-sm text-xs muted">SampBidX sends this e-mail by itself. Publish a design and make it the default to replace the built-in one.</p>}</div>
                {mine.length > 0 && <div className="mb-5 flex flex-wrap gap-2">{mine.map((r) => <Link key={r.id} href={r.canEdit ? `${STUDIO}/editor/${r.id}` : "#"} onClick={(e) => { if (!r.canEdit) { e.preventDefault(); setLook({ title: r.name, row: r }); } }} className="flex items-center gap-2 rounded-xl border bg-(--surface-solid) px-3 py-2 text-sm font-semibold hover:border-(--accent)"><span data-no-translate>{r.name}</span><StateBadge status={r.status} inUse={r.inUse} /></Link>)}</div>}
                <DesignCards activity={pick} world={base} allowed={base?.designs ?? null} canCreate={!!base?.canCreate && !(cur.systemKey && !base.manages)} onLook={(design) => setLook({ title: cur.name, activity: pick, design })} />
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          <Chips label="Category" value={f.folder} onChange={(folder) => setF({ ...f, folder })} items={[{ key: "", label: "All categories" }, ...Object.entries(EMAIL_CATEGORIES).filter(([k]) => k !== "BUSINESS").map(([k, label]) => ({ key: k, label, n: base?.folders[k] ?? 0 }))]} />
          <div className="mt-3 flex flex-wrap gap-2 [&_select]:h-10 [&_select]:w-auto!">
            <Select aria-label="Status" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="">Every status</option>{["DRAFT", "PREVIEW", "TESTING", "SCHEDULED", "PUBLISHED", "ARCHIVED"].map((s) => <option key={s} value={s}>{STATUS[s].label}</option>)}</Select>
            <Select aria-label="Design" value={f.design} onChange={(e) => setF({ ...f, design: e.target.value })}><option value="">Every design</option>{EMAIL_DESIGNS.map((d) => <option key={d.key} value={d.key}>{d.name}</option>)}</Select>
            {!!base?.tags.length && <Select aria-label="Tag" value={f.tag} onChange={(e) => setF({ ...f, tag: e.target.value })}><option value="">Every tag</option>{base.tags.map((t) => <option key={t}>{t}</option>)}</Select>}
            <Select aria-label="Order" value={f.sort} onChange={(e) => setF({ ...f, sort: e.target.value })}><option value="">Last changed first</option><option value="recent">Recently used</option><option value="used">Most used</option><option value="name">By name</option></Select>
            <button type="button" className="st-chip h-10" aria-pressed={!!f.favorite} onClick={() => setF({ ...f, favorite: f.favorite ? "" : "1" })}>Favourites</button>
            <Link href={`${STUDIO}/documents`} className="st-chip h-10"><FileText className="size-4" />Business documents</Link>
          </div>
          {f.status === "ARCHIVED" ? <div className="mt-5"><ArchivedList kind="email_template" onChanged={() => mutate()} /></div> : !saved ? <div className="mt-5 grid gap-5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-96" />)}</div> : !saved.rows.length ? <Empty icon={<LayoutTemplate className="size-6" />} title={query.size ? "Nothing matches these filters" : "No saved templates yet"} text={query.size ? "Change the filters or the search." : "Choose a ready design and make it yours."} action={!query.size && <Button onClick={() => setView("ready")}>See the ready designs</Button>} />
            : <div className="mt-5 grid gap-5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">{saved.rows.map((r) => <SavedCard key={r.id} r={r} world={saved} reload={() => void mutate()} onLook={() => setLook({ title: r.name, row: r })} />)}</div>}
        </>
      )}
      {look && <EmailPreview show={look} world={base} busy={!!busy} onClose={() => setLook(null)} onUse={!look.row && base?.canCreate ? (design) => create({ activity: look.activity, design }, "preview") : undefined} />}
      {upload && <PasteHtml onClose={() => setUpload(false)} />}
    </div>
  );
}

/** A finished e-mail from elsewhere becomes a template that is edited as HTML. */
function PasteHtml({ onClose }: { onClose: () => void }) {
  const toast = useToast(); const router = useRouter(); const [name, setName] = useState(""); const [subject, setSubject] = useState(""); const [html, setHtml] = useState(""); const [busy, setBusy] = useState(false); const whole = isCompleteMail(html);
  const save = async () => {
    setBusy(true);
    try { const r = await post<{ id: string }>("/design/emails", { name, subject, design: "minimal", folder: "CUSTOM" }); const { put } = await import("@/lib/api"); await put(`/design/emails/${r.id}`, { name, subject, html }); router.push(`${STUDIO}/editor/${r.id}`); }
    catch (e) { toast({ tone: "bad", text: errorText(e) }); setBusy(false); }
  };
  return <Modal wide open onClose={onClose} title="Paste an HTML e-mail" footer={<Button loading={busy} disabled={!name.trim() || !subject.trim() || !whole} onClick={save}>Create template</Button>}><div className="space-y-4"><div className="grid gap-4 sm:grid-cols-2"><Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field><Field label="Subject"><Input value={subject} onChange={(e) => setSubject(e.target.value)} data-no-translate /></Field></div><Field label="HTML" hint="Scripts and forms are removed." error={html && !whole ? "Paste the whole message, from <html> to </html>" : undefined}><Textarea rows={14} className="font-mono text-xs!" value={html} onChange={(e) => setHtml(e.target.value)} data-no-translate /></Field></div></Modal>;
}

/** Where the design studio starts: continue a template, or begin with a design. */
export function EditorStart() {
  const { data } = useApi<MailList>("/design/emails"); const params = useSearchParams(); const [design, setDesign] = useState(params.get("design") ?? "corporate"); const [activity, setActivity] = useState(params.get("activity") ?? ""); const { create, busy } = useCreate();
  if (!data) return <Skeleton className="h-96" />; const mine = data.rows.filter((r) => r.canEdit).slice(0, 8); const designs = EMAIL_DESIGNS.filter((d) => !data.designs || data.designs.includes(d.key));
  return (
    <div>
      <PageHeader title="Email Design Studio" subtitle="Build an e-mail from sections, by drag and drop, and see at once how it will look." />
      {mine.length > 0 && <section className="mb-8"><CardTitle className="mb-3">Continue</CardTitle><div className="scroll-thin -mx-1 flex gap-4 overflow-x-auto px-1 pb-3">{mine.map((r) => <Link key={r.id} href={`${STUDIO}/editor/${r.id}`} className="st-card w-56 shrink-0"><SavedThumb r={r} world={data} /><span className="border-t p-3"><b className="block truncate text-sm" data-no-translate>{r.name}</b><span className="mt-1.5 flex items-center justify-between gap-2"><StateBadge status={r.status} inUse={r.inUse} /><span className="text-xs muted">{timeAgo(r.updatedAt)}</span></span></span></Link>)}</div></section>}
      {data.canCreate ? (
        <section className="card p-5 sm:p-7">
          <div className="flex flex-wrap items-end gap-4"><div className="min-w-64 flex-1"><CardTitle className="mb-3">Begin a new e-mail</CardTitle><Field label="What is it about?" hint="The wording and the right details come with the activity."><Select value={activity} onChange={(e) => setActivity(e.target.value)}><option value="">Something else, with an empty page</option>{(Object.keys(EMAIL_AUDIENCES) as EmailAudience[]).filter((a) => data.manages || a !== "system").map((k) => <optgroup key={k} label={EMAIL_AUDIENCES[k]}>{EMAIL_ACTIVITIES.filter((a) => a.audience === k).map((a) => <option key={a.key} value={a.key}>{a.name}</option>)}</optgroup>)}</Select></Field></div><Button size="lg" loading={!!busy} icon={<Brush className="size-5" />} onClick={() => create({ activity: activity || null, design })}>Start designing</Button></div>
          <div className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5" role="radiogroup" aria-label="Design">{designs.map((d) => <button key={d.key} type="button" role="radio" aria-checked={design === d.key} onClick={() => setDesign(d.key)} className={cx("st-card text-start", design === d.key && "border-(--accent)! ring-3 ring-(--ring)")}><MailThumb key={activity + d.key} label={`${d.name} ${activity}`} height={210} html={() => mailHtml(readyDoc(activity || "CLIENT_GENERAL", d.key), data).html} /><span className="border-t px-3 py-2.5 text-sm font-semibold">{d.name}</span></button>)}</div>
        </section>
      ) : !mine.length && <Empty icon={<Brush className="size-6" />} title="No template is open to you for editing" text="A Super Admin can give you one to work on, or allow you to create your own." action={<Link href={`${APP}/studio/emails`}><Button variant="soft">See the library</Button></Link>} />}
    </div>
  );
}
