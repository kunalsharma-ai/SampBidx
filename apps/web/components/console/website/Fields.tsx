"use client";
import { useState } from "react";
import { ArrowDown, ArrowUp, Bold, Check, Crosshair, Heading2, Link2, List, Plus, Trash2 } from "lucide-react";
import type { SiteData, SiteField, SiteProblem } from "@sampbidx/core";
import { Button, Field, Input, Select, Textarea, ToggleRow } from "@/components/ui";
import { ICONS } from "@/lib/icons";
import { cx } from "@/lib/format";
import { Rich } from "@/components/site/Rich";
import { PictureField } from "./Media";
import type { Options } from "./types";

type Set = (v: unknown) => void;
type Row = Record<string, unknown>;
const s = (v: unknown) => (typeof v === "string" ? v : v === null || v === undefined ? "" : String(v));
const arr = <T,>(v: unknown) => (Array.isArray(v) ? (v as T[]) : []);

/** Several parts below each other that can be added, moved and removed. */
function Rows({ value, onChange, max, add, blank, children }: { value: Row[]; onChange: (v: Row[]) => void; max: number; add: string; blank: Row; children: (r: Row, set: (p: Row) => void, i: number) => React.ReactNode }) {
  const move = (i: number, by: number) => { const n = [...value]; [n[i], n[i + by]] = [n[i + by], n[i]]; onChange(n); };
  return (
    <div className="space-y-3">
      {value.map((r, i) => (
        <div key={i} className="flex gap-3 rounded-xl border bg-(--surface-2)/50 p-3">
          <div className="min-w-0 flex-1 space-y-2">{children(r, (p) => onChange(value.map((x, j) => (j === i ? { ...x, ...p } : x))), i)}</div>
          <div className="flex shrink-0 flex-col gap-1">
            <button type="button" disabled={!i} onClick={() => move(i, -1)} aria-label={`Move part ${i + 1} up`} className="rounded-lg p-1.5 hover:bg-(--surface-2) disabled:opacity-30"><ArrowUp className="size-4" /></button>
            <button type="button" disabled={i === value.length - 1} onClick={() => move(i, 1)} aria-label={`Move part ${i + 1} down`} className="rounded-lg p-1.5 hover:bg-(--surface-2) disabled:opacity-30"><ArrowDown className="size-4" /></button>
            <button type="button" onClick={() => onChange(value.filter((_, j) => j !== i))} aria-label={`Remove part ${i + 1}`} className="rounded-lg p-1.5 hover:text-(--bad)"><Trash2 className="size-4" /></button>
          </div>
        </div>
      ))}
      {value.length < max && <Button type="button" size="sm" variant="outline" icon={<Plus className="size-4" />} onClick={() => onChange([...value, { ...blank }])}>{add}</Button>}
    </div>
  );
}

/** Choose from a longer list, with a search. */
function Picks({ value, onChange, options, max = 30, label }: { value: string[]; onChange: Set; options: { key: string; name: string; note?: string }[]; max?: number; label: string }) {
  const [q, setQ] = useState("");
  const list = options.filter((o) => value.includes(o.key) || (o.name + o.key).toLowerCase().includes(q.trim().toLowerCase()));
  const lost = value.filter((k) => !options.some((o) => o.key === k));
  return (
    <div className="rounded-xl border p-2">
      {options.length > 8 && <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label={`Search in ${label}`} className="mb-2" />}
      <div className="scroll-thin grid max-h-52 gap-1 overflow-y-auto sm:grid-cols-2" role="group" aria-label={label}>
        {list.map((o) => { const on = value.includes(o.key); return <button key={o.key} type="button" aria-pressed={on} disabled={!on && value.length >= max} onClick={() => onChange(on ? value.filter((k) => k !== o.key) : [...value, o.key])} className={cx("flex items-start gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition hover:bg-(--surface-2) disabled:opacity-40", on && "bg-(--accent)/12 font-semibold")}><span className={cx("mt-0.5 grid size-4 shrink-0 place-items-center rounded border", on && "border-(--accent) bg-(--accent) text-white")}>{on && <Check className="size-3" />}</span><span className="min-w-0"><span>{o.name}</span>{o.note && <span className="block text-xs font-normal muted">{o.note}</span>}</span></button>; })}
        {lost.map((k) => <button key={k} type="button" onClick={() => onChange(value.filter((x) => x !== k))} className="rounded-lg px-2.5 py-2 text-left text-sm text-(--warn)">{k} no longer exists. Remove</button>)}
      </div>
    </div>
  );
}

function RichEditor({ value, onChange, label }: { value: string; onChange: Set; label: string }) {
  const [look, setLook] = useState(false), id = `rich-${label.replace(/\W/g, "")}`;
  const wrap = (before: string, after = "", line = false) => {
    const t = document.getElementById(id) as HTMLTextAreaElement | null; if (!t) return;
    const a = t.selectionStart, b = t.selectionEnd, sel = value.slice(a, b), start = line ? value.lastIndexOf("\n", a - 1) + 1 : a;
    onChange(line ? value.slice(0, start) + before + value.slice(start) : value.slice(0, a) + before + (sel || "text") + after + value.slice(b));
    requestAnimationFrame(() => { t.focus(); const p = b + before.length; t.setSelectionRange(p, p); });
  };
  const tools: [string, typeof Bold, () => void][] = [["Heading", Heading2, () => wrap("## ", "", true)], ["Bold", Bold, () => wrap("**", "**")], ["List", List, () => wrap("- ", "", true)], ["Link", Link2, () => wrap("[", "](/help)")]];
  return (
    <div className="rounded-xl border">
      <div className="flex items-center gap-1 border-b p-1.5">{!look && tools.map(([n, I, f]) => <button key={n} type="button" title={n} aria-label={n} onClick={f} className="rounded-lg p-2 hover:bg-(--surface-2)"><I className="size-4" /></button>)}<button type="button" className="ml-auto rounded-lg px-3 py-1.5 text-sm font-semibold hover:bg-(--surface-2)" onClick={() => setLook(!look)}>{look ? "Write" : "Look at it"}</button></div>
      {look ? <div className="web-rich min-h-40 p-4"><Rich text={value} /></div> : <textarea id={id} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} rows={Math.min(22, Math.max(6, value.split("\n").length + 2))} className="block w-full resize-y bg-transparent p-4 text-sm leading-relaxed outline-none" />}
    </div>
  );
}

/** Click on the picture to say where visitors should look. */
function Spot({ r, set }: { r: Row; set: (p: Row) => void }) {
  if (!r.image) return null;
  return <div className="max-w-sm"><button type="button" aria-label="Choose the point to look at" className="relative block w-full overflow-hidden rounded-lg border" onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(); set({ x: Math.round(((e.clientX - b.left) / b.width) * 100), y: Math.round(((e.clientY - b.top) / b.height) * 100) }); }}><img src={s(r.image)} alt="" className="block w-full" />{typeof r.x === "number" && typeof r.y === "number" && <Crosshair className="absolute size-7 -translate-1/2 rounded-full bg-white/80 text-red-600" style={{ left: `${r.x}%`, top: `${r.y}%` }} />}</button><p className="mt-1 text-xs muted">Click where visitors should look. The demo moves closer to that point. {typeof r.x === "number" && <button type="button" className="underline" onClick={() => set({ x: null, y: null })}>Show the whole picture</button>}</p></div>;
}

function Control({ f, value, set, options, bad }: { f: SiteField; value: unknown; set: Set; options?: Options; bad: boolean }) {
  switch (f.type) {
    case "long": return <Textarea value={s(value)} onChange={(e) => set(e.target.value)} maxLength={f.max} rows={3} />;
    case "rich": return <RichEditor value={s(value)} onChange={set} label={f.label} />;
    case "number": return <Input type="number" value={s(value)} min={f.min} max={f.max} onChange={(e) => set(e.target.value === "" ? null : Number(e.target.value))} invalid={bad} />;
    case "date": return <Input type="date" value={s(value)} onChange={(e) => set(e.target.value)} invalid={bad} />;
    case "color": return <div className="flex items-center gap-2"><input type="color" aria-label={`${f.label}: pick`} value={/^#[0-9a-f]{6}$/i.test(s(value)) ? s(value) : "#2459e0"} onChange={(e) => set(e.target.value)} className="h-10 w-14 cursor-pointer rounded-lg border bg-transparent p-1" /><Input value={s(value)} placeholder="Original" onChange={(e) => set(e.target.value)} invalid={bad} className="max-w-36" /></div>;
    case "image": return <PictureField value={s(value)} onChange={set} label={f.label} />;
    case "icon": return <div className="flex flex-wrap gap-1.5" role="group" aria-label={f.label}>{Object.entries(ICONS).map(([k, I]) => <button key={k} type="button" title={k} aria-label={k} aria-pressed={value === k} onClick={() => set(k)} className={cx("grid size-9 place-items-center rounded-lg border transition hover:border-(--accent)", value === k && "border-(--accent) bg-(--accent) text-white")}><I className="size-4" /></button>)}</div>;
    case "choice": return f.max ? <Picks label={f.label} value={arr<string>(value)} onChange={set} options={(f.choices ?? []).map(([key, name]) => ({ key, name }))} /> : <Select value={s(value)} onChange={(e) => set(e.target.value)}>{!f.required && <option value="">None</option>}{f.required && !value && <option value="">Choose</option>}{(f.choices ?? []).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</Select>;
    case "refs": {
      const of = (options?.refs ?? []).filter((r) => r.kind === f.of);
      return f.one ? <Select value={s(value)} onChange={(e) => set(e.target.value)}><option value="">{f.required ? "Choose" : "None"}</option>{of.map((r) => <option key={r.key} value={r.key}>{r.title}</option>)}</Select> : <Picks label={f.label} value={arr<string>(value)} onChange={set} max={f.max} options={of.map((r) => ({ key: r.key, name: r.title }))} />;
    }
    case "features": return <Picks label={f.label} value={arr<string>(value)} onChange={set} options={(options?.features ?? []).map((x) => ({ key: x.key, name: x.name, note: x.on ? undefined : "Switched off at the moment" }))} />;
    case "words": return <Words value={arr<string>(value)} set={set} comma={/comma/i.test(f.hint ?? "")} />;
    case "points": return <Rows value={arr<Row>(value)} onChange={set} max={f.max ?? 8} add="Add point" blank={{ title: "", text: "" }}>{(r, up) => <><Input aria-label="Title" placeholder="Title" value={s(r.title)} onChange={(e) => up({ title: e.target.value })} /><Input aria-label="Text" placeholder="Text (optional)" value={s(r.text)} onChange={(e) => up({ text: e.target.value })} /></>}</Rows>;
    case "buttons": return <Rows value={arr<Row>(value)} onChange={set} max={f.max ?? 4} add="Add button" blank={{ label: "", href: "", look: "soft" }}>{(r, up) => <div className="grid gap-2 sm:grid-cols-[1fr_1.3fr_9rem]"><Input aria-label="Text on the button" placeholder="Text on the button" value={s(r.label)} onChange={(e) => up({ label: e.target.value })} /><Input aria-label="Link" placeholder="/signup or https://" value={s(r.href)} onChange={(e) => up({ href: e.target.value })} /><Select aria-label="Look" value={s(r.look) || "soft"} onChange={(e) => up({ look: e.target.value })}><option value="main">Main</option><option value="soft">Second</option><option value="plain">Text only</option></Select></div>}</Rows>;
    case "steps": return <Rows value={arr<Row>(value)} onChange={set} max={f.max ?? 20} add="Add step" blank={{ title: "", text: "", image: "" }}>{(r, up, i) => <><b className="text-xs muted">Step {i + 1}</b><Input aria-label="Title of the step" placeholder="Title" value={s(r.title)} onChange={(e) => up({ title: e.target.value })} /><Textarea aria-label="What to do" placeholder="What to do" rows={3} value={s(r.text)} onChange={(e) => up({ text: e.target.value })} /><PictureField label="Screenshot of the step" value={s(r.image)} onChange={(v) => up({ image: v })} /></>}</Rows>;
    case "frames": return <Rows value={arr<Row>(value)} onChange={set} max={f.max ?? 12} add="Add picture" blank={{ image: "", title: "", text: "", x: null, y: null }}>{(r, up) => <><PictureField label="Picture" value={s(r.image)} onChange={(v) => up({ image: v })} /><Spot r={r} set={up} /><Input aria-label="Title" placeholder="Title" value={s(r.title)} onChange={(e) => up({ title: e.target.value })} /><Input aria-label="Text" placeholder="Text" value={s(r.text)} onChange={(e) => up({ text: e.target.value })} /></>}</Rows>;
    default: return <Input type={f.type === "email" ? "email" : "text"} value={s(value)} maxLength={f.max} onChange={(e) => set(e.target.value)} invalid={bad} placeholder={f.type === "url" ? "https:// or /page" : undefined} />;
  }
}
/** The text stays as it is typed; the list is made from it. */
function Words({ value, set, comma }: { value: string[]; set: Set; comma: boolean }) {
  const [t, setT] = useState(value.join(comma ? ", " : "\n"));
  const type = (v: string) => { setT(v); set(v.split(comma ? /[,\n]/ : "\n").map((x) => x.trim()).filter(Boolean)); };
  return comma ? <Input value={t} onChange={(e) => type(e.target.value)} /> : <Textarea rows={Math.max(3, Math.min(9, value.length + 1))} value={t} onChange={(e) => type(e.target.value)} />;
}

const WIDE = new Set(["long", "rich", "image", "icon", "points", "buttons", "steps", "frames", "features", "words"]);
/** A form built from the list of fields that the server checks against. */
export function SiteForm({ fields, data, onChange, problems, options }: { fields: SiteField[]; data: SiteData; onChange: (d: SiteData) => void; problems: SiteProblem[]; options?: Options }) {
  return (
    <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
      {fields.map((f) => {
        const error = problems.find((p) => p.path === f.key)?.message, set: Set = (v) => onChange({ ...data, [f.key]: v });
        if (f.type === "toggle") return <div key={f.key} className="self-center"><ToggleRow label={f.label} checked={data[f.key] === true} onChange={set} />{f.hint && <p className="mt-1 text-xs muted">{f.hint}</p>}</div>;
        const many = f.type === "choice" ? !!f.max : f.type === "refs" ? !f.one : false, wide = WIDE.has(f.type) || many || (f.type === "text" && (f.max ?? 0) >= 100);
        // A label may stand around one control only; parts with several controls name themselves.
        const group = many || ["rich", "image", "icon", "points", "buttons", "steps", "frames", "features", "color"].includes(f.type);
        const control = <Control f={f} value={data[f.key]} set={set} options={options} bad={!!error} />;
        return <div key={f.key} className={cx(wide && "sm:col-span-2")}>{group ? <fieldset><legend className="mb-1.5 text-sm font-semibold">{f.label}{f.required && <span className="text-(--bad)"> *</span>}</legend>{control}{error ? <p className="mt-1 text-xs text-(--bad)">{error}</p> : f.hint && <p className="mt-1 text-xs muted">{f.hint}</p>}</fieldset> : <Field label={f.label} hint={f.hint} error={error} required={f.required}>{control}</Field>}</div>;
      })}
    </div>
  );
}
