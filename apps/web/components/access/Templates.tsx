"use client";
import { useState } from "react";
import { motion } from "motion/react";
import { Copy, Pencil, Plus, Trash2, Users } from "lucide-react";
import { actionInfo } from "@sampbidx/core";
import { Badge, Button, Field, Input, Modal, Select, Skeleton, Textarea, errorText, useToast } from "@/components/ui";
import { del, post, put } from "@/lib/api";
import { FeatureIcon } from "@/lib/icons";
import { cx, timeAgo } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { AccessEditor, Until, grantState } from "./Editor";
import { Review, type Job } from "./Review";
import { AccessPill, Ring, RolePill, mix, useCapabilities, useDesk, type Grants, type RoleLevel } from "./kit";
import type { Role } from "@/lib/people";

export interface Template { id: string; name: string; description: string; icon: string; tone: string; role: RoleLevel; builtIn: boolean; access: Grants; cut: string[]; used: number; by: string | null; updatedAt: string | null }
export const useTemplates = () => { const d = useDesk(); return useApi<Template[]>(d.at("templates")); };
export const roleOf: Record<RoleLevel, Role> = { super: "SUPER_ADMIN", admin: "ADMIN", member: "MEMBER" };
const given = (t: Template) => Object.keys(t.access).filter((k) => grantState(k, t.access[k]).actions.length);

function Card({ t, i, chosen, onClick, children }: { t: Template; i: number; chosen?: boolean; onClick?: () => void; children?: React.ReactNode }) {
  return (
    <motion.article initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.03 }} onClick={onClick} className={cx("card relative flex flex-col overflow-hidden p-4", onClick && "cursor-pointer", chosen && "ring-2 ring-(--accent)")}>
      <span className="absolute -end-8 -top-8 size-24 rounded-full" style={{ background: mix(t.tone, 14) }} />
      <div className="flex items-start gap-3"><span className="grid size-11 shrink-0 place-items-center rounded-2xl text-white" style={{ background: `linear-gradient(140deg, ${t.tone}, color-mix(in oklab, ${t.tone} 60%, #1e1b4b))` }}><FeatureIcon name={t.icon} className="size-5" /></span><div className="min-w-0 flex-1"><h3 className="font-bold">{t.name}</h3><div className="mt-1 flex flex-wrap gap-1"><RolePill role={roleOf[t.role]} />{t.builtIn && <Badge>Ready-made</Badge>}</div></div><Ring on={given(t).length} of={Object.keys(t.access).length} color={t.tone} /></div>
      <p className="mt-3 flex-1 text-sm muted">{t.description}</p>
      {t.cut.length > 0 && <p className="mt-2 text-xs font-semibold text-(--warn)">Some parts are left out, because your organisation or you do not have them.</p>}
      <div className="mt-3 flex flex-wrap items-center gap-2 border-t pt-3 text-xs muted"><Users className="size-3.5" /><span className="tabular-nums">{t.used}</span> <span>people</span>{t.updatedAt && <span>· {timeAgo(t.updatedAt)}{t.by && <> · <span data-no-translate>{t.by}</span></>}</span>}<span className="ms-auto flex gap-1">{children}</span></div>
    </motion.article>
  );
}

/** Ready-made and own access templates: a custom role that can be given to many people in one step. */
export function TemplateGallery() {
  const desk = useDesk(); const { data, mutate } = useTemplates(); const [edit, setEdit] = useState<Partial<Template> | null>(null); const [look, setLook] = useState<Template | null>(null); const [gone, setGone] = useState<Template | null>(null); const [job, setJob] = useState<Job | null>(null); const [busy, setBusy] = useState(false); const toast = useToast();
  const { data: caps } = useCapabilities(); const may = desk.may("configure") && !desk.client;
  if (!data) return <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-52" />)}</div>;
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3"><p className="flex-1 text-sm muted">A template is a complete set of access for one role. Copy a ready-made one to change it.</p>{may && <Button icon={<Plus className="size-4" />} onClick={() => setEdit({ role: "member", access: {}, tone: "#6366f1", icon: "shield" })}>New custom role</Button>}</div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">{data.map((t, i) => <Card key={t.id} t={t} i={i} onClick={() => setLook(t)}>{may && desk.roles.includes(roleOf[t.role]) && <>
        <Mini label="Copy" onClick={() => setEdit({ ...t, id: undefined, builtIn: false, name: `${t.name} 2` })}><Copy className="size-3.5" /></Mini>
        {!t.builtIn && <><Mini label="Edit" onClick={() => setEdit(t)}><Pencil className="size-3.5" /></Mini><Mini label="Delete" onClick={() => setGone(t)}><Trash2 className="size-3.5" /></Mini></>}</>}</Card>)}</div>
      {edit && <TemplateForm start={edit} onClose={() => setEdit(null)} onDone={(name, id, users) => { setEdit(null); void mutate(); if (users.length) setJob({ ids: users.map((u) => u.id), op: { kind: "template", template: id }, title: name, text: "These people were given this template earlier. Bring them to its new state? Without this they keep the access they have.", confirm: "Update these people" }); }} />}
      {look && <Modal open wide onClose={() => setLook(null)} title={look.name}><p className="mb-4 text-sm muted">{look.description}</p>
        <div className="space-y-4">{caps?.modules.map((m) => { const fs = caps.features.filter((f) => f.module === m.key && grantState(f.key, look.access[f.key]).actions.length); return fs.length ? <section key={m.key}><h4 className="mb-1.5 flex items-center gap-2 text-sm font-bold"><FeatureIcon name={m.icon} className="size-4 text-(--accent)" />{m.name}</h4><ul className="grid gap-1.5 sm:grid-cols-2">{fs.map((f) => { const s = grantState(f.key, look.access[f.key]); return <li key={f.key} className="rounded-xl border px-3 py-2 text-sm"><span className="flex items-center justify-between gap-2"><b>{f.name}</b><AccessPill feature={f.key} s={s} /></span><span className="text-xs muted">{s.actions.map((a) => actionInfo(f.key, a).name).join(", ")}</span></li>; })}</ul></section> : null; })}</div></Modal>}
      <Modal open={!!gone} onClose={() => setGone(null)} title="Delete this template?" footer={<><Button variant="ghost" onClick={() => setGone(null)}>Cancel</Button><Button variant="danger" loading={busy} onClick={async () => { setBusy(true); try { await del(desk.at(`templates/${gone!.id}`)); await mutate(); setGone(null); toast({ tone: "ok", text: "Template deleted" }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false); }}>Delete</Button></>}><p className="text-sm"><b data-no-translate>{gone?.name}</b></p><p className="mt-2 text-sm muted">People who were given it keep the access they have.</p></Modal>
      {job && <Review job={job} onClose={() => setJob(null)} onDone={() => { setJob(null); void mutate(); }} />}
    </div>
  );
}
const Mini = ({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) => <button type="button" aria-label={label} title={label} onClick={(e) => { e.stopPropagation(); onClick(); }} className="grid size-8 place-items-center rounded-lg border hover:border-(--accent) hover:text-(--accent)">{children}</button>;

const TONES = ["#6366f1", "#0ea5e9", "#14b8a6", "#10b981", "#f59e0b", "#f97316", "#ec4899", "#8b5cf6", "#64748b"]; const ICONS = ["shield", "file-text", "truck", "calculator", "briefcase", "users", "chart", "star", "user-plus"];
function TemplateForm({ start, onClose, onDone }: { start: Partial<Template>; onClose: () => void; onDone: (name: string, id: string, users: { id: string; name: string }[]) => void }) {
  const desk = useDesk(); const toast = useToast(); const [f, setF] = useState({ name: start.name ?? "", description: start.description ?? "", role: start.role ?? "member" as RoleLevel, tone: start.tone ?? TONES[0], icon: ICONS.includes(start.icon ?? "") ? start.icon! : "shield" }); const [access, setAccess] = useState<Grants>(start.access ?? {}); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const { data: caps } = useCapabilities();
  const save = async () => { setBusy(true); setError(""); try { const fits = Object.fromEntries(Object.entries(access).filter(([k]) => caps?.features.some((x) => x.key === k && x.levels.includes(f.role)))); const body = { ...f, access: fits }; const r = await (start.id ? put<{ id: string; users: { id: string; name: string }[] }>(desk.at(`templates/${start.id}`), body) : post<{ id: string; users: { id: string; name: string }[] }>(desk.at("templates"), body)); toast({ tone: "ok", text: "Template saved" }); onDone(f.name, r.id, r.users); } catch (e) { setError(errorText(e)); setBusy(false); } };
  return (
    <Modal open wide onClose={onClose} title={start.id ? "Edit custom role" : "New custom role"} footer={<>{error && <span className="me-auto self-center text-sm font-semibold text-(--bad)">{error}</span>}<Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={f.name.trim().length < 2} onClick={save}>Save template</Button></>}>
      <div className="mb-5 grid gap-4 sm:grid-cols-2">
        <Field label="Name"><Input maxLength={60} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Made for"><Select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as RoleLevel })}>{desk.roles.map((r) => <option key={r} value={r === "SUPER_ADMIN" ? "super" : r === "ADMIN" ? "admin" : "member"}>{r === "SUPER_ADMIN" ? "Super Admins" : r === "ADMIN" ? "Admins" : "Members"}</option>)}</Select></Field>
        <div className="sm:col-span-2"><Field label="Description"><Textarea className="min-h-16" maxLength={240} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field></div>
        <div className="flex flex-wrap items-center gap-2 sm:col-span-2">{TONES.map((c) => <button key={c} type="button" aria-label={`Colour ${c}`} aria-pressed={f.tone === c} onClick={() => setF({ ...f, tone: c })} className={cx("size-7 rounded-full transition", f.tone === c && "scale-110 ring-2 ring-(--accent) ring-offset-2 ring-offset-(--surface-solid)")} style={{ background: c }} />)}<span className="mx-2 h-6 border-s" />{ICONS.map((n) => <button key={n} type="button" aria-label={`Symbol ${n}`} aria-pressed={f.icon === n} onClick={() => setF({ ...f, icon: n })} className={cx("grid size-8 place-items-center rounded-lg border", f.icon === n ? "border-(--accent) text-(--accent)" : "muted")}><FeatureIcon name={n} className="size-4" /></button>)}</div>
      </div>
      <AccessEditor value={access} onChange={setAccess} role={f.role} />
    </Modal>
  );
}

/** Choosing a template for people. It can also apply for a limited time only. */
export function TemplatePick({ role, onClose, onPick }: { role: RoleLevel; onClose: () => void; onPick: (id: string, until: string | undefined, name: string) => void }) {
  const { data } = useTemplates(); const [id, setId] = useState(""); const [until, setUntil] = useState<string | undefined>(); const [timed, setTimed] = useState(false); const t = data?.find((x) => x.id === id);
  const list = [...(data ?? [])].sort((a, b) => Number(b.role === role) - Number(a.role === role));
  return (
    <Modal open wide onClose={onClose} title="Use a template" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={!t || (timed && !until)} onClick={() => onPick(t!.id, timed ? until : undefined, t!.name)}>Review changes</Button></>}>
      {!data ? <Skeleton className="h-60" /> : <div className="grid gap-3 sm:grid-cols-2">{list.map((x, i) => <Card key={x.id} t={x} i={i} chosen={x.id === id} onClick={() => setId(x.id)} />)}</div>}
      <label className="mt-4 flex items-center gap-2 text-sm font-semibold"><input type="checkbox" className="size-4 accent-(--accent)" checked={timed} onChange={(e) => setTimed(e.target.checked)} />Only for a limited time</label>
      {timed && <Until value={until} onChange={setUntil} />}
    </Modal>
  );
}
