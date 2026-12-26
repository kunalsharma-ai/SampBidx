"use client";
import { useRef, useState, type ReactNode } from "react";
import { Reorder, useDragControls } from "motion/react";
import { ChevronDown, ChevronUp, FileText, GripVertical, Paperclip, Plus, Star, Trash2, X } from "lucide-react";
import { LANGUAGE_LEVELS, SKILL_CATEGORIES, SKILL_LEVELS, SKILL_LIBRARY, type ListSection, type ProfileEntry, type ProfileFile, type Skill, type SkillCategory } from "@sampbidx/core";
import { Button, Field, Input, Select, Textarea, errorText, useToast } from "@/components/ui";
import { post } from "@/lib/api";
import { cx } from "@/lib/format";
import { fileHref } from "./ProfileView";

const newId = () => Math.random().toString(36).slice(2, 12);
const asBase64 = (f: File) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] ?? ""); r.onerror = () => no(r.error); r.readAsDataURL(f); });

/** One certificate, kept with the skill or entry it belongs to. */
function FileField({ value, onChange }: { value: ProfileFile | null; onChange: (f: ProfileFile | null) => void }) {
  const input = useRef<HTMLInputElement>(null); const [busy, setBusy] = useState(false); const toast = useToast();
  const take = async (f?: File) => {
    if (!f) return; if (f.size > 8 * 1048576) { toast({ tone: "bad", text: "Files can be at most 8 MB" }); return; }
    setBusy(true); try { onChange(await post<ProfileFile>("/profile/certificates", { name: f.name, dataBase64: await asBase64(f) })); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false);
  };
  return (
    <div className="flex min-w-0 items-center gap-2 text-sm">
      <input ref={input} type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" className="hidden" aria-label="Certificate" onChange={(e) => { void take(e.target.files?.[0]); e.target.value = ""; }} />
      {value ? <><FileText className="size-4 shrink-0 text-(--accent)" /><a href={fileHref(value.id)} target="_blank" rel="noopener noreferrer" className="truncate font-semibold hover:underline" data-no-translate>{value.name}</a><button type="button" aria-label="Remove the certificate" onClick={() => onChange(null)} className="rounded-full p-1 hover:text-(--bad)"><X className="size-4" /></button></>
        : <Button size="sm" variant="outline" loading={busy} icon={<Paperclip className="size-3.5" />} onClick={() => input.current?.click()}>Attach a certificate</Button>}
      {!value && <span className="text-xs muted">PDF, JPG, PNG or WebP, up to 8 MB</span>}
    </div>
  );
}

/** One line of a list that opens for editing. Drag the handle or use the arrows to change the order. */
function Line<T extends { id: string }>({ item, head, open, onOpen, onRemove, onMove, first, last, children }: { item: T; head: ReactNode; open: boolean; onOpen: () => void; onRemove: () => void; onMove: (by: number) => void; first: boolean; last: boolean; children: ReactNode }) {
  const drag = useDragControls(); const b = "grid size-8 shrink-0 place-items-center rounded-lg hover:bg-(--surface-2) disabled:opacity-30";
  return (
    <Reorder.Item value={item} dragListener={false} dragControls={drag} className="relative rounded-2xl border bg-(--surface-solid)" layout="position">
      <div className="flex items-center gap-1 p-2">
        <span onPointerDown={(e) => drag.start(e)} className="grid size-8 shrink-0 cursor-grab touch-none place-items-center muted" aria-hidden><GripVertical className="size-4" /></span>
        <button type="button" aria-expanded={open} onClick={onOpen} className="min-w-0 flex-1 px-1 py-1 text-start">{head}</button>
        <button type="button" aria-label="Move up" title="Move up" disabled={first} onClick={() => onMove(-1)} className={cx(b, "hidden sm:grid")}><ChevronUp className="size-4" /></button><button type="button" aria-label="Move down" title="Move down" disabled={last} onClick={() => onMove(1)} className={cx(b, "hidden sm:grid")}><ChevronDown className="size-4" /></button>
        <button type="button" aria-label="Remove" title="Remove" onClick={onRemove} className={cx(b, "hover:text-(--bad)")}><Trash2 className="size-4" /></button>
      </div>
      {open && <div className="space-y-4 border-t p-4">{children}<div className="flex items-center gap-2 sm:hidden"><Button size="sm" variant="outline" disabled={first} icon={<ChevronUp className="size-3.5" />} onClick={() => onMove(-1)}>Move up</Button><Button size="sm" variant="outline" disabled={last} icon={<ChevronDown className="size-3.5" />} onClick={() => onMove(1)}>Move down</Button></div></div>}
    </Reorder.Item>
  );
}
const moved = <T,>(l: T[], i: number, by: number) => { const n = [...l]; const [x] = n.splice(i, 1); n.splice(i + by, 0, x); return n; };

const Stars = ({ level, onChange }: { level: number; onChange: (n: number) => void }) => (
  <div role="radiogroup" aria-label="Level" className="grid grid-cols-5 gap-1">{SKILL_LEVELS.map((l, i) => <button key={l} type="button" role="radio" aria-checked={level === i + 1} title={l} onClick={() => onChange(i + 1)} className="min-w-0 text-center"><span className={cx("block h-2.5 rounded-full transition", i < level ? "bg-[linear-gradient(90deg,var(--accent),var(--accent-2))]" : "bg-(--surface-2)")} /><span className={cx("mt-1 block truncate text-[0.65rem]", level === i + 1 ? "font-bold" : "muted")}>{l}</span></button>)}</div>
);

export function SkillsEditor({ value, onChange }: { value: Skill[]; onChange: (s: Skill[]) => void }) {
  const [open, setOpen] = useState<string | null>(null); const [name, setName] = useState(""); const [cat, setCat] = useState<SkillCategory>("Research"); const has = (n: string) => value.some((s) => s.name.toLowerCase() === n.toLowerCase());
  const add = (n: string, category: SkillCategory) => { const t = n.trim().replace(/\s+/g, " "); if (!t || has(t) || value.length >= 60) return; const id = newId(); onChange([...value, { id, name: t, category, level: 3, years: null, note: "", top: false, file: null }]); setOpen(id); };
  const set = (id: string, p: Partial<Skill>) => onChange(value.map((s) => (s.id === id ? { ...s, ...p } : s)));
  const text = name.trim().toLowerCase(); const known = SKILL_LIBRARY.find((s) => s.name.toLowerCase() === text); const offer = SKILL_LIBRARY.filter((s) => !has(s.name) && (text ? s.name.toLowerCase().includes(text) : s.category === cat));
  const own = () => { add(known?.name ?? name, known?.category ?? cat); setName(""); };
  return (
    <div className="space-y-5">
      <div className="rounded-2xl bg-(--surface-2) p-4">
        <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label="Category">{SKILL_CATEGORIES.map((c) => <button key={c} type="button" aria-pressed={cat === c} onClick={() => setCat(c)} className={cx("rounded-full px-3 py-1 text-xs font-bold", cat === c ? "bg-(--accent) text-(--accent-ink)" : "border hover:border-(--accent)")}>{c}</button>)}</div>
        <div className="flex gap-2"><Input value={name} maxLength={60} aria-label="Skill" placeholder="Find a skill or type your own" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); own(); } }} /><Button className="shrink-0" icon={<Plus className="size-4" />} disabled={!text || has(name.trim())} onClick={own}>Add</Button></div>
        {offer.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5">{offer.map((s) => <button key={s.name} type="button" onClick={() => { add(s.name, s.category); setName(""); }} className="flex items-center gap-1 rounded-full border bg-(--surface-solid) px-2.5 py-1 text-xs hover:border-(--accent) hover:text-(--accent)"><Plus className="size-3" /><span>{s.name}</span></button>)}</div>}
      </div>
      <Reorder.Group axis="y" values={value} onReorder={onChange} className="space-y-2">{value.map((s, i) => (
        <Line key={s.id} item={s} open={open === s.id} first={i === 0} last={i === value.length - 1} onOpen={() => setOpen(open === s.id ? null : s.id)} onRemove={() => onChange(value.filter((x) => x.id !== s.id))} onMove={(by) => onChange(moved(value, i, by))}
          head={<span className="flex items-center gap-3"><span className="min-w-0 flex-1"><b className="flex items-center gap-1.5 text-sm">{s.top && <Star className="size-3.5 shrink-0 fill-amber-400 text-amber-500" aria-label="Strongest skill" />}<span className="truncate" data-no-translate>{s.name}</span></b><span className="text-xs muted">{SKILL_LEVELS[s.level - 1]}</span></span><span aria-hidden className="h-2 w-16 overflow-hidden rounded-full bg-(--surface-2) sm:w-28"><span className="block h-full rounded-full bg-[linear-gradient(90deg,var(--accent),var(--accent-2))] transition-all" style={{ width: `${s.level * 20}%` }} /></span></span>}>
          <div><div className="mb-1.5 text-[0.8rem] font-semibold">Level</div><Stars level={s.level} onChange={(level) => set(s.id, { level })} /></div>
          <div className="grid gap-4 sm:grid-cols-3"><Field label="Name"><Input value={s.name} maxLength={60} onChange={(e) => set(s.id, { name: e.target.value })} /></Field><Field label="Category"><Select value={s.category} onChange={(e) => set(s.id, { category: e.target.value as SkillCategory })}>{SKILL_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</Select></Field><Field label="Years of experience"><Input type="number" min={0} max={70} step={0.5} value={s.years ?? ""} onChange={(e) => set(s.id, { years: e.target.value === "" ? null : Math.min(70, Math.max(0, Number(e.target.value))) })} /></Field></div>
          <Field label="Description" hint={`${s.note.length} / 400`}><Textarea className="min-h-20" maxLength={400} value={s.note} onChange={(e) => set(s.id, { note: e.target.value })} /></Field>
          <div className="flex flex-wrap items-center justify-between gap-3"><FileField value={s.file} onChange={(file) => set(s.id, { file })} /><button type="button" aria-pressed={s.top} onClick={() => set(s.id, { top: !s.top })} className={cx("flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold", s.top && "border-amber-400 bg-amber-400/15")}><Star className={cx("size-3.5", s.top && "fill-amber-400 text-amber-500")} /><span>One of my strongest skills</span></button></div>
        </Line>))}</Reorder.Group>
      {!value.length && <p className="text-sm muted">Choose a skill above to start. Three skills already say a lot.</p>}
    </div>
  );
}

interface Form { add: string; title: string; example: string; org?: string; from?: string; to?: string; now?: string; note?: string; level?: boolean; file?: boolean }
const FORMS: Record<ListSection, Form> = {
  experience: { add: "Add a position", title: "Position", example: "Senior Research Executive", org: "Company", from: "From", to: "Until", now: "I work here today", note: "What you did" },
  responsibilities: { add: "Add a responsibility", title: "Responsibility", example: "Quotations for healthcare studies", note: "Details" },
  achievements: { add: "Add an achievement", title: "Achievement", example: "Largest multi-country study of the year", org: "Given by", from: "When", note: "Details" },
  education: { add: "Add education", title: "Degree or course", example: "MBA Marketing", org: "School or university", from: "From", to: "Until", now: "I study there today", note: "Details" },
  certifications: { add: "Add a certification", title: "Certification", example: "Certified Research Professional", org: "Issued by", from: "Issued", to: "Valid until", note: "Details", file: true },
  training: { add: "Add training", title: "Training", example: "Advanced questionnaire design", org: "Provider", from: "When", note: "Details", file: true },
  languages: { add: "Add a language", title: "Language", example: "Hindi", level: true },
  interests: { add: "Add an interest", title: "Interest or hobby", example: "Photography" },
};
export function ListEditor({ kind, value, onChange }: { kind: ListSection; value: ProfileEntry[]; onChange: (e: ProfileEntry[]) => void }) {
  const f = FORMS[kind]; const [open, setOpen] = useState<string | null>(null);
  const add = () => { const id = newId(); onChange([...value, { id, title: "", org: "", from: "", to: "", current: false, note: "", level: f.level ? "Fluent" : "", file: null }]); setOpen(id); };
  const set = (id: string, p: Partial<ProfileEntry>) => onChange(value.map((e) => (e.id === id ? { ...e, ...p } : e)));
  return (
    <div className="space-y-3">
      <Reorder.Group axis="y" values={value} onReorder={onChange} className="space-y-2">{value.map((e, i) => (
        <Line key={e.id} item={e} open={open === e.id} first={i === 0} last={i === value.length - 1} onOpen={() => setOpen(open === e.id ? null : e.id)} onRemove={() => onChange(value.filter((x) => x.id !== e.id))} onMove={(by) => onChange(moved(value, i, by))}
          head={<span className="block min-w-0"><b className="block truncate text-sm">{e.title ? <span data-no-translate>{e.title}</span> : <span className="muted">Not filled in yet</span>}</b>{(e.org || e.level) && <span className="block truncate text-xs muted">{e.org ? <span data-no-translate>{e.org}</span> : e.level}</span>}</span>}>
          <div className={cx("grid gap-4", (f.org || f.level) && "sm:grid-cols-2")}>
            <Field label={f.title} error={e.title.trim() ? undefined : "Without this the entry is not saved"}><Input autoFocus={!e.title} value={e.title} maxLength={160} placeholder={f.example} onChange={(x) => set(e.id, { title: x.target.value })} /></Field>
            {f.org && <Field label={f.org}><Input value={e.org} maxLength={160} onChange={(x) => set(e.id, { org: x.target.value })} /></Field>}
            {f.level && <Field label="Level"><Select value={e.level} onChange={(x) => set(e.id, { level: x.target.value })}>{LANGUAGE_LEVELS.map((l) => <option key={l}>{l}</option>)}</Select></Field>}
            {f.from && <Field label={f.from}><Input type="month" min="1950-01" max="2099-12" value={e.from} onChange={(x) => set(e.id, { from: x.target.value })} /></Field>}
            {f.to && <Field label={f.to} error={e.from && e.to && !e.current && e.to < e.from ? "This is before the start" : undefined}><Input type="month" min={e.from || "1950-01"} max="2099-12" disabled={e.current} value={e.current ? "" : e.to} onChange={(x) => set(e.id, { to: x.target.value })} /></Field>}
          </div>
          {f.now && <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-(--accent)" checked={e.current} onChange={(x) => set(e.id, { current: x.target.checked, ...(x.target.checked ? { to: "" } : {}) })} /><span>{f.now}</span></label>}
          {f.note && <Field label={f.note} hint={`${e.note.length} / 1200`}><Textarea className="min-h-20" maxLength={1200} value={e.note} onChange={(x) => set(e.id, { note: x.target.value })} /></Field>}
          {f.file && <FileField value={e.file} onChange={(file) => set(e.id, { file })} />}
        </Line>))}</Reorder.Group>
      <Button variant="outline" icon={<Plus className="size-4" />} disabled={value.length >= 40} onClick={add}>{f.add}</Button>
    </div>
  );
}
