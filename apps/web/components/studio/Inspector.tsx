"use client";
import { useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Link2, Link2Off, Plus, Share2, X } from "lucide-react";
import { EMAIL_BLOCKS, EMAIL_DESIGNS, EMAIL_FONTS, MAIL_PLACEHOLDERS, SOCIAL_NETWORKS, emailDesign, switchDesign, type BlockStyle, type ButtonShape, type EmailBlock, type EmailBlockKind, type EmailDoc, type EmailSettings } from "@sampbidx/core";
import { RichEditor } from "@/components/features/mail/Composer";
import { Button, Field, Input, Select, Textarea, ToggleRow } from "@/components/ui";
import { cx } from "@/lib/format";
import { ColorField, IconButton, ImageField, Range } from "./shared";

export interface Part { id: string; kind: string; name: string; data: Record<string, unknown>; version: number; uses: { id: string; name: string; own: boolean }[] }
type Set = (data: Record<string, unknown>) => void;
const s = (v: unknown) => (typeof v === "string" ? v : ""); const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const SHAPES: Record<ButtonShape, string> = { pill: "Pill", rounded: "Rounded", square: "Square", outline: "Outline", underline: "Underlined text", block: "Full width" };

/** Rows with one, two or three fields that can be added, moved and removed. */
export function Rows({ label, rows, cols, onChange, add = "Add row" }: { label: string; rows: string[][]; cols: string[]; onChange: (r: string[][]) => void; add?: string }) {
  const move = (i: number, d: number) => { const n = [...rows]; const [x] = n.splice(i, 1); n.splice(i + d, 0, x); onChange(n); };
  return (
    <fieldset><legend className="mb-1.5 text-[0.8rem] font-semibold">{label}</legend>
      <div className="space-y-2">{rows.map((r, i) => (
        <div key={i} className="rounded-xl border p-2">
          <div className={cx("grid gap-1.5", cols.length > 1 && "sm:grid-cols-2")}>{cols.map((c, k) => <input key={k} aria-label={`${c || label} ${i + 1}`} placeholder={c} className="inp h-9 px-2.5! text-sm!" value={r[k] ?? ""} onChange={(e) => onChange(rows.map((x, n) => (n === i ? cols.map((_, m) => (m === k ? e.target.value : x[m] ?? "")) : x)))} data-no-translate />)}</div>
          <div className="mt-1 flex justify-end"><IconButton label="Move up" disabled={!i} onClick={() => move(i, -1)}><ArrowUp className="size-3.5" /></IconButton><IconButton label="Move down" disabled={i === rows.length - 1} onClick={() => move(i, 1)}><ArrowDown className="size-3.5" /></IconButton><IconButton label="Remove" onClick={() => onChange(rows.filter((_, n) => n !== i))}><X className="size-3.5" /></IconButton></div>
        </div>))}</div>
      <Button size="sm" variant="ghost" className="mt-2" icon={<Plus className="size-3.5" />} onClick={() => onChange([...rows, cols.map(() => "")])}>{add}</Button>
    </fieldset>
  );
}
const Text = ({ label, k, d, set, hint, area }: { label: string; k: string; d: Record<string, unknown>; set: Set; hint?: string; area?: boolean }) => <Field label={label} hint={hint}>{area ? <Textarea rows={3} value={s(d[k])} onChange={(e) => set({ [k]: e.target.value })} data-no-translate /> : <Input value={s(d[k])} onChange={(e) => set({ [k]: e.target.value })} data-no-translate />}</Field>;
const Rich = ({ label, k, d, set }: { label: string; k: string; d: Record<string, unknown>; set: Set }) => <div><div className="mb-1.5 text-[0.8rem] font-semibold">{label}</div><div className="[&_.mail-editor]:min-h-32"><RichEditor html={s(d[k])} onChange={(h) => set({ [k]: h })} onImage={async () => null} /></div></div>;
const LINK = "A web address, mailto: or a variable such as {{link}}";
export function SocialRows({ items, onChange }: { items: unknown; onChange: (v: { network: string; url: string }[]) => void }) {
  const rows = arr(items) as { network: string; url: string }[];
  return <div className="space-y-2">{rows.map((r, i) => <div key={i} className="flex gap-1.5"><select aria-label="Network" className="inp h-9 w-30! py-1! text-sm!" value={r.network} onChange={(e) => onChange(rows.map((x, n) => (n === i ? { ...x, network: e.target.value } : x)))}>{SOCIAL_NETWORKS.map((n) => <option key={n} value={n}>{n[0].toUpperCase() + n.slice(1)}</option>)}</select><input aria-label="Address" className="inp h-9 min-w-0 px-2! text-sm!" value={r.url} placeholder="https://" onChange={(e) => onChange(rows.map((x, n) => (n === i ? { ...x, url: e.target.value } : x)))} data-no-translate /><IconButton label="Remove" onClick={() => onChange(rows.filter((_, n) => n !== i))}><X className="size-4" /></IconButton></div>)}<Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => onChange([...rows, { network: "linkedin", url: "" }])}>Add network</Button></div>;
}

function Content({ kind, d, set }: { kind: EmailBlockKind; d: Record<string, unknown>; set: Set }): ReactNode {
  const p = { d, set }; const cells = (v: unknown) => arr(v).map((r) => (Array.isArray(r) ? r.map(s) : [s((r as { label?: string }).label), s((r as { value?: string }).value)]));
  switch (kind) {
    case "hero": return <><Text {...p} k="eyebrow" label="Small line above" /><Text {...p} k="title" label="Title" area /><Text {...p} k="subtitle" label="Text below" area /><ImageField label="Picture behind the title" value={s(d.image)} onChange={(image) => set({ image })} /></>;
    case "heading": return <Text {...p} k="text" label="Heading" />;
    case "text": return <Rich {...p} k="html" label="Text" />;
    case "button": return <><Text {...p} k="label" label="Button text" /><Text {...p} k="url" label="Link" hint={LINK} /></>;
    case "buttons": return <><Text {...p} k="label" label="First button" /><Text {...p} k="url" label="Its link" hint={LINK} /><Text {...p} k="label2" label="Second button" /><Text {...p} k="url2" label="Its link" /></>;
    case "image": return <><ImageField label="Picture" value={s(d.src)} onChange={(src) => set({ src })} hint="PNG, JPG, GIF or WebP. {{organization_logo}} shows your logo." /><Text {...p} k="alt" label="Description" hint="Read out and shown when pictures are blocked" /><Text {...p} k="href" label="Link when clicked" /></>;
    case "banner": return <><Text {...p} k="title" label="Title" /><Text {...p} k="text" label="Text" area /><Text {...p} k="label" label="Button text" /><Text {...p} k="url" label="Button link" hint={LINK} /><ImageField label="Background picture" value={s(d.image)} onChange={(image) => set({ image })} /></>;
    case "facts": return <><Text {...p} k="title" label="Title" /><Rows label="Details" cols={["Label", "Value"]} rows={cells(d.rows)} onChange={(rows) => set({ rows })} /></>;
    case "table": case "pricing": { const head = arr(d.head).map(s); return <><Field label="Columns" hint="Separate the names with a comma"><Input defaultValue={head.join(", ")} onBlur={(e) => { const h = e.target.value.split(",").map((x) => x.trim()).filter(Boolean).slice(0, 6); if (h.length) set({ head: h, rows: cells(d.rows).map((r) => h.map((_, i) => r[i] ?? "")) }); }} data-no-translate /></Field><Rows label="Rows" cols={head} rows={cells(d.rows)} onChange={(rows) => set({ rows })} />{kind === "pricing" && <div className="grid grid-cols-2 gap-3"><Text {...p} k="totalLabel" label="Total label" /><Text {...p} k="total" label="Total" /></div>}</>; }
    case "columns": return <><Rich {...p} k="left" label="Left" /><Rich {...p} k="right" label="Right" /></>;
    case "steps": return <><Text {...p} k="title" label="Title" /><Rows label="Steps" cols={["Step"]} rows={arr(d.items).map((x) => [s(x)])} onChange={(r) => set({ items: r.map((x) => x[0]) })} add="Add step" /></>;
    case "note": return <Rich {...p} k="html" label="Text" />;
    case "code": return <><Text {...p} k="label" label="Label" /><Text {...p} k="value" label="Code" /></>;
    case "badge": return <Text {...p} k="text" label="Text" />;
    case "quote": return <><Text {...p} k="text" label="Quote" area /><Text {...p} k="by" label="From" /></>;
    case "stats": return <Rows label="Figures" cols={["Label", "Figure"]} rows={cells(d.items)} onChange={(items) => set({ items })} add="Add figure" />;
    case "spacer": return <Range label="Height" value={Number(d.height) || 20} min={4} max={120} unit=" px" onChange={(height) => set({ height })} />;
    case "social": return <><p className="text-xs muted">Without entries the networks of your branding are shown.</p><SocialRows items={d.items} onChange={(items) => set({ items })} /></>;
    case "contact": return <><Text {...p} k="title" label="Title" /><p className="text-xs muted">Name, phone and e-mail of the sender are filled in.</p></>;
    case "signature": return <><Text {...p} k="closing" label="Closing words" /><p className="text-xs muted">Name, role and contact details of the sender are filled in.</p></>;
    case "attachments": return <><Text {...p} k="title" label="Title" /><Rows label="Files mentioned" cols={["File name"]} rows={arr(d.names).map((x) => [s(x)])} onChange={(r) => set({ names: r.map((x) => x[0]) })} add="Add file name" /><p className="text-xs muted">This announces the files. Attach them when you send the message.</p></>;
    case "html": return <Field label="HTML" hint="Scripts and forms are removed."><Textarea rows={12} className="font-mono text-xs!" value={s(d.html)} onChange={(e) => set({ html: e.target.value })} data-no-translate /></Field>;
    default: return <p className="text-sm muted">This section has no text. Change its look below.</p>;
  }
}
type StyleKey = keyof BlockStyle;
const STYLES: Partial<Record<EmailBlockKind, StyleKey[]>> = {
  hero: ["align", "bg", "bg2", "color", "size"], heading: ["align", "color", "size", "bg", "font"], text: ["align", "color", "size", "bg", "font"], button: ["align", "shape", "bg", "color", "radius", "size"], buttons: ["align", "shape", "bg", "color"], image: ["align", "width", "radius", "bg"], banner: ["align", "bg", "bg2", "color"], note: ["bg", "accent", "color", "size"], badge: ["align", "bg"], divider: ["accent"], contact: ["align", "bg"], facts: ["bg"], table: ["bg"], pricing: ["bg"], columns: ["align", "color", "size", "bg"], quote: ["bg"], steps: ["bg"], stats: ["bg"], social: ["bg"], signature: ["bg"], attachments: ["bg"], code: ["bg"], spacer: ["bg"], html: ["bg"],
};
const COLOR: Partial<Record<StyleKey, string>> = { bg: "Background", bg2: "Second background colour", color: "Text", accent: "Line", border: "Border" };
function StyleFields({ kind, st, set }: { kind: EmailBlockKind; st: BlockStyle; set: (p: BlockStyle) => void }) {
  const keys = [...(STYLES[kind] ?? ["bg"]), ...(["button", "hero", "banner", "note", "badge"].includes(kind) ? [] : ["border" as const])] as StyleKey[];
  return (
    <div className="space-y-3">
      {keys.includes("align") && <Field label="Alignment"><Select value={st.align ?? ""} onChange={(e) => set({ align: (e.target.value || undefined) as BlockStyle["align"] })}><option value="">As in the design</option><option value="left">Left</option><option value="center">Centre</option><option value="right">Right</option></Select></Field>}
      {keys.includes("shape") && <Field label="Button shape"><Select value={st.shape ?? ""} onChange={(e) => set({ shape: (e.target.value || undefined) as ButtonShape })}><option value="">As in the design</option>{Object.entries(SHAPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>}
      {keys.includes("font") && <Field label="Font"><Select value={st.font ?? ""} onChange={(e) => set({ font: e.target.value || undefined })}><option value="">As in the design</option>{EMAIL_FONTS.map((f) => <option key={f.key} value={f.key}>{f.name}</option>)}</Select></Field>}
      {keys.filter((k) => COLOR[k]).map((k) => <ColorField key={k} label={COLOR[k]!} value={st[k] as string | undefined} onChange={(v) => set({ [k]: v })} onClear={() => set({ [k]: undefined })} />)}
      {keys.includes("size") && <Range label="Text size" value={st.size ?? (kind === "hero" ? 30 : kind === "heading" ? 20 : 15)} min={11} max={kind === "hero" ? 48 : 34} unit=" px" onChange={(size) => set({ size })} />}
      {keys.includes("width") && <Range label="Width" value={st.width ?? 100} min={10} max={100} unit="%" onChange={(width) => set({ width })} />}
      {keys.includes("radius") && <Range label="Corners" value={st.radius ?? 12} min={0} max={40} unit=" px" onChange={(radius) => set({ radius })} />}
      <div className="grid grid-cols-2 gap-4"><Range label="Space above and below" value={st.padY ?? 11} min={0} max={60} unit=" px" onChange={(padY) => set({ padY })} />{kind !== "hero" && <Range label="Space at the sides" value={st.padX ?? 36} min={0} max={80} unit=" px" onChange={(padX) => set({ padX })} />}</div>
    </div>
  );
}

/** Everything about the chosen section. */
export function BlockInspector({ b, set, parts, onShare, manages }: { b: EmailBlock; set: (b: EmailBlock) => void; parts: Part[]; onShare: (name: string) => void; manages: boolean }) {
  const [tab, setTab] = useState<"content" | "look" | "rule">("content"); const [share, setShare] = useState<string | null>(null); const part = b.component ? parts.find((p) => p.id === b.component) : null; const linked = !!part && !b.detached; const own = (part?.data.block ?? null) as EmailBlock | null;
  const known = MAIL_PLACEHOLDERS;
  return (
    <div data-inspector={b.kind}>
      <div className="mb-3 flex items-center justify-between gap-2"><h3 className="font-bold">{EMAIL_BLOCKS[b.kind]}</h3>{manages && !part && b.kind !== "hero" && <button type="button" className="flex items-center gap-1 text-xs font-semibold text-(--accent)" onClick={() => setShare(EMAIL_BLOCKS[b.kind])}><Share2 className="size-3.5" />Make it a shared part</button>}</div>
      {share !== null && <div className="mb-4 rounded-xl border p-3"><Field required label="Name of the shared part" hint="Later changes to it reach every template that uses it."><Input value={share} onChange={(e) => setShare(e.target.value)} /></Field><div className="mt-2 flex justify-end gap-2"><Button size="sm" variant="ghost" onClick={() => setShare(null)}>Cancel</Button><Button size="sm" disabled={share.trim().length < 2} onClick={() => { onShare(share); setShare(null); }}>Save part</Button></div></div>}
      {part && <div className="mb-4 rounded-xl bg-(--surface-2) p-3 text-sm"><p className="flex items-center gap-2 font-semibold">{linked ? <Link2 className="size-4 text-(--accent)" /> : <Link2Off className="size-4" />}<span data-no-translate>{part.name}</span></p><p className="mt-1 text-xs muted">{linked ? "Changes are made in the shared part and reach every template that uses it." : "This template keeps its own version. Changes of the shared part do not reach it."}</p><Button size="sm" variant="soft" className="mt-2" onClick={() => set(linked ? { ...b, kind: own?.kind ?? b.kind, data: own?.data ?? b.data, style: own?.style ?? b.style, detached: true } : { ...b, detached: undefined })}>{linked ? "Change it only here" : "Use the shared version again"}</Button></div>}
      <div className="mb-4 flex gap-1 rounded-xl bg-(--surface-2) p-1 text-sm" role="tablist">{([["content", "Content"], ["look", "Look"], ["rule", b.when ? "Condition on" : "Condition"]] as const).filter(([k]) => !linked || k === "rule").map(([k, l]) => <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => setTab(k)} className={cx("flex-1 rounded-lg px-2 py-1.5 font-semibold", (linked ? "rule" : tab) === k ? "bg-(--surface-solid) shadow-sm" : "muted")}>{l}</button>)}</div>
      {!linked && tab === "content" && <div className="space-y-4"><Content kind={b.kind} d={b.data} set={(x) => set({ ...b, data: { ...b.data, ...x } })} /></div>}
      {!linked && tab === "look" && <StyleFields kind={b.kind} st={b.style ?? {}} set={(x) => { const n = { ...b.style, ...x }; for (const k of Object.keys(n) as StyleKey[]) if (n[k] === undefined) delete n[k]; set({ ...b, style: n }); }} />}
      {(linked || tab === "rule") && (
        <div className="space-y-3"><p className="text-xs muted">Show this section only when a value of the message fits, for example only to vendors or only when a deadline is known.</p>
          <Field label="Look at"><Select value={b.when?.key ?? ""} onChange={(e) => set({ ...b, when: e.target.value ? { key: e.target.value, op: b.when?.op ?? "filled", value: b.when?.value } : undefined })}><option value="">Always show</option>{known.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}</Select></Field>
          {b.when && <><Field label="Show when it"><Select value={b.when.op} onChange={(e) => set({ ...b, when: { ...b.when!, op: e.target.value as "filled" | "is" | "not" } })}><option value="filled">has a value</option><option value="is">is exactly</option><option value="not">is anything but</option></Select></Field>{b.when.op !== "filled" && <Field label="Value"><Input value={b.when.value ?? ""} placeholder={known.find((k) => k.key === b.when!.key)?.sample} onChange={(e) => set({ ...b, when: { ...b.when!, value: e.target.value } })} data-no-translate /></Field>}</>}
        </div>
      )}
    </div>
  );
}

/** Design, colours, type, header and footer of the whole message. */
export function MessageInspector({ doc, set, parts, allowed }: { doc: EmailDoc; set: (d: EmailDoc) => void; parts: Part[]; allowed: string[] | null }) {
  const D = emailDesign(doc.design); const v = doc.settings; const put = (p: Partial<EmailSettings>) => { const n = { ...v, ...p }; for (const k of Object.keys(n) as (keyof EmailSettings)[]) if (n[k] === undefined) delete n[k]; set({ ...doc, settings: n }); };
  const Group = ({ title, children }: { title: string; children: ReactNode }) => <details open className="border-t pt-3 first:border-0 first:pt-0"><summary className="mb-3 cursor-pointer text-sm font-bold">{title}</summary><div className="space-y-3 pb-3">{children}</div></details>;
  const headers = parts.filter((p) => p.kind === "HEADER"), footers = parts.filter((p) => p.kind === "FOOTER");
  return (
    <div className="space-y-3" data-inspector="message">
      {Group({ title: "Design", children: <><div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Design">{EMAIL_DESIGNS.filter((d) => !allowed || allowed.includes(d.key)).map((d) => <button key={d.key} type="button" role="radio" aria-checked={doc.design === d.key} onClick={() => set(switchDesign(doc, d.key))} className={cx("flex min-h-11 items-center gap-2 rounded-lg border px-2 py-1.5 text-start text-xs font-semibold leading-tight hover:border-(--accent)", doc.design === d.key && "border-(--accent) ring-2 ring-(--ring)")}><span className="size-5 shrink-0 rounded-full" style={{ background: `conic-gradient(${d.primary} 0 34%, ${d.secondary} 0 67%, ${d.accent} 0)` }} />{d.name}</button>)}</div><p className="text-xs muted">Your text and pictures stay when you change the design.</p></> })}
      {Group({ title: "Colours", children: <><ToggleRow label="Use the colours of your branding" checked={v.useBrand} onChange={(useBrand: boolean) => put({ useBrand })} />{([["primary", "Main colour", D.primary], ["secondary", "Second colour", D.secondary], ["accent", "Accent", D.accent], ["page", "Page", D.page], ["card", "Message", D.card], ["text", "Text", D.text]] as const).map(([k, l, d]) => <ColorField key={k} label={l} value={v[k] ?? undefined} hint={v[k] ? undefined : d} onChange={(c) => put({ [k]: c })} onClear={() => put({ [k]: undefined })} />)}</> })}
      {Group({ title: "Type and shape", children: <><div className="grid grid-cols-2 gap-3"><Field label="Text font"><Select value={v.font ?? ""} onChange={(e) => put({ font: e.target.value || undefined })}><option value="">As designed</option>{EMAIL_FONTS.map((f) => <option key={f.key} value={f.key}>{f.name}</option>)}</Select></Field><Field label="Headings"><Select value={v.headFont ?? ""} onChange={(e) => put({ headFont: e.target.value || undefined })}><option value="">As designed</option>{EMAIL_FONTS.map((f) => <option key={f.key} value={f.key}>{f.name}</option>)}</Select></Field></div><Range label="Text size" value={v.size ?? 15} min={13} max={19} unit=" px" onChange={(size) => put({ size })} /><Range label="Width of the message" value={v.width ?? D.width} min={480} max={760} step={10} unit=" px" onChange={(width) => put({ width })} /><Range label="Corners" value={v.radius ?? D.radius} min={0} max={40} unit=" px" onChange={(radius) => put({ radius })} /><Field label="Buttons"><Select value={v.buttons ?? ""} onChange={(e) => put({ buttons: (e.target.value || undefined) as ButtonShape })}><option value="">As designed</option>{Object.entries(SHAPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field></> })}
      {Group({ title: "Header", children: <><ToggleRow label="Show the header with your logo" checked={v.showHeader !== false} onChange={(x: boolean) => put({ showHeader: x ? undefined : false })} />{v.showHeader !== false && <>{headers.length > 0 && <Field label="Shared header"><Select value={v.headerComponent ?? ""} onChange={(e) => put({ headerComponent: e.target.value || undefined })}><option value="">Own settings</option>{headers.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</Select></Field>}{!v.headerComponent && <><Field label="Place of the logo"><Select value={v.headerAlign ?? ""} onChange={(e) => put({ headerAlign: (e.target.value || undefined) as EmailSettings["headerAlign"] })}><option value="">As designed</option><option value="left">Left</option><option value="center">Centre</option><option value="right">Right</option></Select></Field><Range label="Height" value={v.headerHeight ?? 24} min={6} max={70} unit=" px" onChange={(headerHeight) => put({ headerHeight })} /><Field label="Line beside the logo"><Input value={v.tagline ?? ""} onChange={(e) => put({ tagline: e.target.value || undefined })} data-no-translate /></Field></>}</>}</> })}
      {Group({ title: "Footer", children: <><ToggleRow label="Show the footer" checked={v.showFooter !== false} onChange={(x: boolean) => put({ showFooter: x ? undefined : false })} />{v.showFooter !== false && <>{footers.length > 0 && <Field label="Shared footer"><Select value={v.footerComponent ?? ""} onChange={(e) => put({ footerComponent: e.target.value || undefined })}><option value="">Own settings</option>{footers.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</Select></Field>}{!v.footerComponent && <><Field label="Text" hint="Without a text, your address and contact details are shown."><Textarea rows={3} value={v.footerText ?? ""} onChange={(e) => put({ footerText: e.target.value || undefined })} data-no-translate /></Field><div><p className="mb-1.5 text-[0.8rem] font-semibold">Social icons</p>{v.social ? <SocialRows items={v.social} onChange={(social) => put({ social })} /> : <Button size="sm" variant="ghost" onClick={() => put({ social: [] })}>Choose for this template</Button>}{v.social && <button type="button" className="mt-1 text-xs font-semibold text-(--accent)" onClick={() => put({ social: undefined })}>Use those of your branding</button>}</div></>}</>}</> })}
    </div>
  );
}
