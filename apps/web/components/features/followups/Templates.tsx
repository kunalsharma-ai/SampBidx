"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { motion } from "motion/react";
import { Copy, Eye, FileText, Pencil, Plus, RotateCcw, Star, Trash2 } from "lucide-react";
import { Badge, Button, Empty, Field, Input, Modal, Select, Skeleton, ToggleRow, errorText, useToast } from "@/components/ui";
import { del, post, put } from "@/lib/api";
import { cx } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { APP } from "@/lib/routing";
import { fileUrl, uploadFiles } from "@/lib/upload";
import { RichEditor } from "../mail/Composer";
import { Chip, Failed, SearchBox } from "../ops/Work";

export interface Tpl { id: string; ref: string; key: string | null; name: string; description: string; stage: string; subject: string; html: string; active: boolean; builtIn: boolean; changed: boolean; sharedWith: string[]; teamIds: string[]; designed: boolean }
export interface TplResp { templates: Tpl[]; stages: Record<string, string>; placeholders: { key: string; label: string; sample: string }[]; teams: { id: string; name: string }[]; rights: { create: boolean; edit: boolean; activate: boolean; remove: boolean } }
const TONE: Record<string, string> = { INITIAL: "#1d4ed8", FIRST: "#0891b2", SECOND: "#4f46e5", NEGOTIATION: "#7c3aed", FINAL: "#be185d", BUSINESS: "#0f766e" };

export function Templates() {
  const { data: d, error, mutate } = useApi<TplResp>("/follow-up-center/templates"); const { data: policy } = useApi<{ data: { stages: { template: string | null }[]; repeat: { template: string | null } } }>("/follow-up-center/policy");
  const toast = useToast(); const [stage, setStage] = useState(""); const [q, setQ] = useState(""); const [edit, setEdit] = useState<Partial<Tpl> | null>(null); const [view, setView] = useState<{ t: Tpl; html?: string; subject?: string } | null>(null); const [drop, setDrop] = useState<Tpl | null>(null);
  const list = useMemo(() => (d?.templates ?? []).filter((t) => (!stage || t.stage === stage) && (!q || `${t.name} ${t.subject}`.toLowerCase().includes(q.toLowerCase()))), [d, stage, q]);
  if (error && !d) return <Failed e={error} />; if (!d) return <Skeleton className="h-96" />;
  const used = (t: Tpl) => { const s = policy?.data; if (!s) return null; const i = s.stages.findIndex((x) => x.template === t.ref); return i >= 0 ? `Used for follow-up ${i + 1}` : s.repeat.template === t.ref ? "Used for later follow-ups" : null; };
  const run = async (f: () => Promise<unknown>, text: string) => { try { await f(); await mutate(); toast({ tone: "ok", text }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  const body = (t: Tpl, more: object = {}) => ({ name: t.name, stage: t.stage, subject: t.subject, html: t.html, sharedWith: t.sharedWith, teamIds: t.teamIds, active: t.active, ...more });
  const toggle = (t: Tpl, active: boolean) => run(() => (t.id.startsWith("default:") ? post("/follow-up-center/templates", { ...body(t, { active }), key: t.key }) : put(`/follow-up-center/templates/${t.id}`, body(t, { active }))), active ? "Template switched on" : "Template switched off");
  const look = async (t: Tpl) => { setView({ t }); try { const r = await post<{ html: string; subject: string }>("/mail/preview", { subject: t.subject, html: t.html, templateKey: t.key, includeSignature: true }); setView({ t, ...r }); } catch (e) { setView(null); toast({ tone: "bad", text: errorText(e) }); } };
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2"><SearchBox value={q} onChange={setQ} placeholder="Search templates" />{d.rights.create && <Button icon={<Plus className="size-4" />} onClick={() => setEdit({ stage: stage || "FIRST", active: true, sharedWith: ["admin", "member"], teamIds: [] })}>New template</Button>}</div>
      <div className="mb-5 flex flex-wrap gap-1.5"><Chip on={!stage} onClick={() => setStage("")}>All ({d.templates.length})</Chip>{Object.entries(d.stages).map(([k, l]) => <Chip key={k} on={stage === k} onClick={() => setStage(k)}>{l} ({d.templates.filter((t) => t.stage === k).length})</Chip>)}</div>
      {!list.length ? <div className="card"><Empty icon={<FileText className="size-7" />} title="No template matches" text="Try another word or stage." /></div> : <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" data-templates>{list.map((t, i) => { const u = used(t); return (
        <motion.article key={t.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 9) * 0.02 }} className={cx("card relative flex min-w-0 flex-col overflow-hidden p-4", !t.active && "opacity-60")}>
          <span aria-hidden className="absolute inset-x-0 top-0 h-1" style={{ background: TONE[t.stage] ?? "var(--accent)" }} />
          <div className="flex items-start gap-3"><div className="min-w-0 flex-1"><h3 className="font-bold leading-snug break-words" data-no-translate={!t.builtIn || undefined}>{t.name}</h3><p className="mt-0.5 text-xs muted break-words" data-no-translate>{t.subject}</p></div></div>
          {t.description && <p className="mt-2 text-xs muted">{t.description}</p>}
          <div className="mt-3 flex flex-wrap gap-1.5"><Badge><span className="size-1.5 rounded-full" style={{ background: TONE[t.stage] }} />{d.stages[t.stage]}</Badge>{t.builtIn ? t.changed && <Badge tone="info">Own wording</Badge> : <Badge tone="info">Own template</Badge>}{u && <Badge tone="accent"><Star className="size-3" />{u}</Badge>}{!t.active && <Badge>Switched off</Badge>}{t.teamIds.length > 0 && <Badge>Only some teams</Badge>}</div>
          <div className="mt-auto flex flex-wrap items-center gap-1 pt-4"><Button size="sm" variant="ghost" icon={<Eye className="size-4" />} onClick={() => look(t)}>Preview</Button>
            {d.rights.edit && (t.designed ? <Link href={`${APP}/studio/editor/${t.id}`}><Button size="sm" variant="ghost" icon={<Pencil className="size-4" />}>Edit design</Button></Link> : <Button size="sm" variant="ghost" icon={<Pencil className="size-4" />} onClick={() => setEdit(t)}>Edit</Button>)}
            {d.rights.create && !t.designed && <Button size="sm" variant="ghost" icon={<Copy className="size-4" />} onClick={() => setEdit({ ...t, id: undefined, key: null, builtIn: false, changed: false, name: `${t.name} (copy)` })}>Copy</Button>}
            {d.rights.remove && (!t.builtIn || t.changed) && <Button size="sm" variant="ghost" aria-label={t.builtIn ? "Restore the original" : "Delete template"} title={t.builtIn ? "Restore the original" : "Delete template"} icon={t.builtIn ? <RotateCcw className="size-4" /> : <Trash2 className="size-4" />} onClick={() => setDrop(t)} />}
            {d.rights.activate && <span className="ms-auto"><ToggleRow checked={t.active} onChange={(v) => toggle(t, v)} label="Active" /></span>}</div>
        </motion.article>); })}</div>}
      {edit && <Editor t={edit} d={d} onClose={() => setEdit(null)} onSaved={async () => { setEdit(null); await mutate(); }} />}
      {view && <Modal open wide onClose={() => setView(null)} title={view.t.name}>{view.html ? <><p className="mb-3 text-sm"><span className="muted">Subject</span> <b data-no-translate>{view.subject}</b></p><iframe title="Template preview" sandbox="allow-same-origin" className="h-[62vh] w-full rounded-(--radius-sm) border bg-white" srcDoc={view.html} /><p className="mt-2 text-xs muted">Shown with sample values.</p></> : <Skeleton className="h-80" />}</Modal>}
      {drop && <Modal open onClose={() => setDrop(null)} title={drop.builtIn ? "Restore the original?" : "Delete this template?"} footer={<><Button variant="ghost" onClick={() => setDrop(null)}>Back</Button><Button variant="danger" onClick={async () => { const t = drop; setDrop(null); await run(() => del(`/follow-up-center/templates/${t.id}`), t.builtIn ? "The original template is back" : "Template deleted"); }}>{drop.builtIn ? "Restore" : "Delete"}</Button></>}><p className="text-sm">{drop.builtIn ? "Your own wording is removed and the ready-made text is used again." : <><b data-no-translate>{drop.name}</b> <span>is removed for everybody. E-mails already sent stay as they are.</span></>}</p></Modal>}
    </div>
  );
}

function Editor({ t, d, onClose, onSaved }: { t: Partial<Tpl>; d: TplResp; onClose: () => void; onSaved: () => Promise<void> }) {
  const toast = useToast(); const [busy, setBusy] = useState(""); const [err, setErr] = useState(""); const [shown, setShown] = useState<string | null>(null); const [find, setFind] = useState("");
  const [f, setF] = useState({ name: t.name ?? "", stage: t.stage ?? "FIRST", subject: t.subject ?? "", html: t.html ?? "", sharedWith: t.sharedWith ?? ["admin", "member"], teamIds: t.teamIds ?? [], active: t.active ?? true });
  const save = async () => { setBusy("save"); setErr(""); try { if (t.id && !t.id.startsWith("default:")) await put(`/follow-up-center/templates/${t.id}`, f); else await post("/follow-up-center/templates", { ...f, ...(t.builtIn ? { key: t.key } : {}) }); toast({ tone: "ok", text: "Template saved" }); await onSaved(); } catch (e) { setErr(errorText(e)); setBusy(""); } };
  const look = async () => { if (shown) return setShown(null); setBusy("look"); try { setShown((await post<{ html: string }>("/mail/preview", { subject: f.subject, html: f.html, templateKey: t.key ?? null, includeSignature: true })).html); } catch (e) { setErr(errorText(e)); } setBusy(""); };
  const image = async (x: File) => { try { const [u] = await uploadFiles([x], "email"); return fileUrl(u.id); } catch (e) { toast({ tone: "bad", text: errorText(e) }); return null; } };
  const flip = (k: "sharedWith" | "teamIds", v: string) => setF((x) => ({ ...x, [k]: x[k].includes(v) ? x[k].filter((y) => y !== v) : [...x[k], v] })); const vars = d.placeholders.filter((p) => !find || `${p.key} ${p.label}`.toLowerCase().includes(find.toLowerCase()));
  return (
    <Modal open wide onClose={onClose} title={t.id ? "Edit template" : "New template"} text={t.builtIn ? "Your own wording of a ready-made template. The original can be restored." : undefined} footer={<><Button variant="ghost" icon={<Eye className="size-4" />} loading={busy === "look"} onClick={look}>{shown ? "Back to writing" : "Preview"}</Button><span className="flex-1" /><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy === "save"} disabled={f.name.trim().length < 2 || !f.subject.trim() || !f.html.replace(/<[^>]+>/g, "").trim()} onClick={save}>Save template</Button></>}>
      {err && <p role="alert" className="mb-4 rounded-(--radius-sm) border border-(--bad) p-3 text-sm text-(--bad)">{err}</p>}
      {shown ? <iframe title="Template preview" sandbox="allow-same-origin" className="h-[60vh] w-full rounded-(--radius-sm) border bg-white" srcDoc={shown} /> : <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2"><Field required label="Name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field><Field label="Stage"><Select value={f.stage} onChange={(e) => setF({ ...f, stage: e.target.value })}>{Object.entries(d.stages).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field></div>
        <Field required label="Subject" hint="Used when a new conversation starts. In an existing conversation the client's subject stays."><Input value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /></Field>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_230px]"><div className="min-w-0"><div className="mb-1.5 text-[0.8rem] font-semibold">Message</div><RichEditor html={f.html} onChange={(html) => setF((x) => ({ ...x, html }))} onImage={image} /></div>
          <div><div className="mb-1.5 text-[0.8rem] font-semibold">Variables</div><Input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search" aria-label="Search variables" className="mb-2 h-9! py-1! text-sm" /><ul className="scroll-thin max-h-72 space-y-1 overflow-y-auto">{vars.map((p) => <li key={p.key}><button type="button" title={p.sample} onClick={() => setF((x) => ({ ...x, html: /<\/p>\s*$/.test(x.html) ? x.html.replace(/<\/p>\s*$/, ` {{${p.key}}}</p>`) : `${x.html} {{${p.key}}}` }))} className="w-full rounded-lg border px-2.5 py-1.5 text-start text-xs hover:border-(--accent)"><b>{p.label}</b><span className="block truncate font-mono text-[0.68rem] text-(--accent)" data-no-translate>{`{{${p.key}}}`}</span></button></li>)}</ul></div></div>
        <div className="rounded-(--radius-sm) border p-4"><div className="mb-2 text-sm font-bold">Who may use it</div><div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">{[["admin", "Admins"], ["member", "Members"]].map(([k, l]) => <label key={k} className="flex items-center gap-2"><input type="checkbox" checked={f.sharedWith.includes(k)} onChange={() => flip("sharedWith", k)} />{l}</label>)}</div>{d.teams.length > 0 && <div className="mt-3 border-t pt-3"><div className="mb-2 text-xs muted">Only these teams. None chosen: every team.</div><div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">{d.teams.map((x) => <label key={x.id} className="flex items-center gap-2"><input type="checkbox" checked={f.teamIds.includes(x.id)} onChange={() => flip("teamIds", x.id)} /><span data-no-translate>{x.name}</span></label>)}</div></div>}</div>
      </div>}
    </Modal>
  );
}
