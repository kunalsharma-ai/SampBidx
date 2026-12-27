"use client";
import { useRef, useState, type ReactNode } from "react";
import type { Editor } from "@tiptap/react";
import { useEditorState } from "@tiptap/react";
import { AlignCenter, AlignJustify, AlignLeft, AlignRight, Baseline, Bold, CalendarClock, ChevronDown, ChevronUp, Code, Ellipsis, Highlighter, ImagePlus, IndentDecrease, IndentIncrease, Italic, Keyboard, Link2, List, ListChecks, ListOrdered, Minus, Paperclip, Quote, Redo2, RemoveFormatting, Replace, Save, Search, Smile, Strikethrough, Table, Trash2, Type, Underline, Undo2, X, type LucideIcon } from "lucide-react";
import { noteHref } from "@sampbidx/core";
import { usePopover } from "@/components/ui";
import { cx } from "@/lib/format";
import { copyText } from "../../calculator/insert";
import { keyName, SHORTCUTS } from "../shortcuts";
import { find, found, indent, replace } from "./extensions";
import { EMOJI, FONTS, INKS, MARKERS, SIZES } from "./look";

/** Buttons never take the cursor out of the note. */
const stay = (e: { preventDefault: () => void }) => e.preventDefault();

function Tool({ icon: I, label, on, active, keys, disabled, children }: { icon: LucideIcon; label: string; on: () => void; active?: boolean; keys?: string; disabled?: boolean; children?: ReactNode }) {
  return <button type="button" className="qn-tool" aria-label={label} title={keys ? `${label} (${keyName(keys)})` : label} aria-pressed={active} disabled={disabled} onMouseDown={stay} onClick={on}><I aria-hidden />{children}</button>;
}
function Menu({ icon: I, label, active, width = 220, face, children }: { icon?: LucideIcon; label: string; active?: boolean; width?: number; face?: ReactNode; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false); const close = () => setOpen(false); const pop = usePopover<HTMLButtonElement>(open, close, width);
  return <><button ref={pop.anchor} type="button" className={cx("qn-tool", !!face && "is-wide")} aria-label={label} title={label} aria-haspopup="true" aria-expanded={open} aria-pressed={active} onMouseDown={stay} onClick={() => setOpen((o) => !o)}>{I && <I aria-hidden />}{face}<ChevronDown aria-hidden className="qn-caret" /></button>
    {pop.show(<div className="qn-menu" onMouseDown={(e) => { if (!(e.target as Element).closest("input, select")) e.preventDefault(); }}>{children(close)}</div>)}</>;
}
const Row = ({ on, active, children, icon: I }: { on: () => void; active?: boolean; icon?: LucideIcon; children: ReactNode }) => <button type="button" className="qn-row" aria-pressed={active} onClick={on}>{I && <I aria-hidden />}<span>{children}</span></button>;

const stamp = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(document.documentElement.lang || "en", o).format(new Date());

export function Toolbar({ editor: e, compact, onFiles, mayFiles, onSave, finding, setFinding }: { editor: Editor; compact?: boolean; onFiles: (f: File[]) => void; mayFiles: boolean; onSave: () => void; finding: boolean; setFinding: (v: boolean) => void }) {
  const [more, setMore] = useState(false); const pics = useRef<HTMLInputElement>(null), files = useRef<HTMLInputElement>(null);
  const s = useEditorState({ editor: e, selector: ({ editor: x }) => ({
    bold: x.isActive("bold"), italic: x.isActive("italic"), underline: x.isActive("underline"), strike: x.isActive("strike"), level: [1, 2, 3].find((l) => x.isActive("heading", { level: l })) ?? 0, bullet: x.isActive("bulletList"), number: x.isActive("orderedList"), check: x.isActive("taskList"), quote: x.isActive("blockquote"), code: x.isActive("codeBlock"), table: x.isActive("table"),
    marker: x.isActive("highlight") ? (x.getAttributes("highlight").color as string) ?? "" : null, ink: x.getAttributes("textStyle").color as string | undefined, font: (x.getAttributes("textStyle").fontFamily as string) ?? "", size: (x.getAttributes("textStyle").fontSize as string) ?? "", align: (["center", "right", "justify"] as const).find((a) => x.isActive({ textAlign: a })) ?? "left", link: x.getAttributes("link").href as string | undefined, undo: x.can().undo(), redo: x.can().redo(),
  }) });
  const c = () => e.chain().focus(); const Align = { left: AlignLeft, center: AlignCenter, right: AlignRight, justify: AlignJustify }[s.align]; const all = !compact || more;
  const pick = (x: React.ChangeEvent<HTMLInputElement>) => { const l = [...(x.target.files ?? [])]; x.target.value = ""; if (l.length) onFiles(l); };
  return <div className="qn-toolbar" role="toolbar" aria-label="Formatting" data-more={all || undefined}>
    {all && <div className="qn-group"><Tool icon={Undo2} label="Undo" keys="Ctrl+Z" disabled={!s.undo} on={() => c().undo().run()} /><Tool icon={Redo2} label="Redo" keys="Ctrl+Y" disabled={!s.redo} on={() => c().redo().run()} /></div>}
    {all && <div className="qn-group">
      <Menu label="Paragraph style" face={<span className="qn-style">{s.level ? `Heading ${s.level}` : s.quote ? "Quote" : s.code ? "Code" : "Text"}</span>}>{(close) => <>
        <Row active={!s.level && !s.quote && !s.code} on={() => { c().clearNodes().run(); close(); }}>Text</Row>
        {([1, 2, 3] as const).map((l) => <Row key={l} active={s.level === l} on={() => { c().toggleHeading({ level: l }).run(); close(); }}><span className={`qn-h${l}`}>{`Heading ${l}`}</span></Row>)}
        <Row icon={Quote} active={s.quote} on={() => { c().toggleBlockquote().run(); close(); }}>Quote</Row><Row icon={Code} active={s.code} on={() => { c().toggleCodeBlock().run(); close(); }}>Code</Row></>}</Menu>
      <Menu icon={Type} label="Font and size" active={!!s.font || !!s.size}>{(close) => <>
        <p className="qn-cap">Size</p><div className="qn-sizes"><button type="button" aria-pressed={!s.size} onClick={() => { c().unsetFontSize().run(); close(); }}>Auto</button>{SIZES.map((n) => <button key={n} type="button" aria-pressed={s.size === `${n}px`} onClick={() => { c().setFontSize(`${n}px`).run(); close(); }}>{n}</button>)}</div>
        <p className="qn-cap">Font</p>{FONTS.map(([name, f]) => <Row key={name} active={s.font === f} on={() => { if (f) c().setFontFamily(f).run(); else c().unsetFontFamily().run(); close(); }}><span style={{ fontFamily: f || undefined }}>{name}</span></Row>)}</>}</Menu>
    </div>}
    <div className="qn-group">
      <Tool icon={Bold} label="Bold" keys="Ctrl+B" active={s.bold} on={() => c().toggleBold().run()} /><Tool icon={Italic} label="Italic" keys="Ctrl+I" active={s.italic} on={() => c().toggleItalic().run()} /><Tool icon={Underline} label="Underline" keys="Ctrl+U" active={s.underline} on={() => c().toggleUnderline().run()} />
      {all && <Tool icon={Strikethrough} label="Strikethrough" keys="Ctrl+Shift+S" active={s.strike} on={() => c().toggleStrike().run()} />}
      <Menu icon={Highlighter} label="Highlight" active={s.marker !== null} width={208}>{(close) => <><p className="qn-cap">Highlight</p><div className="qn-swatches">{MARKERS.map(([n, v]) => <button key={v} type="button" aria-label={n} title={n} aria-pressed={s.marker === v} style={{ background: v }} onClick={() => { c().setHighlight({ color: v }).run(); close(); }} />)}<button type="button" className="is-none" aria-label="No highlight" title="No highlight" onClick={() => { c().unsetHighlight().run(); close(); }}><X aria-hidden /></button></div></>}</Menu>
      <Menu icon={Baseline} label="Text colour" active={!!s.ink} width={208}>{(close) => <><p className="qn-cap">Text colour</p><div className="qn-swatches">{INKS.map(([n, v]) => <button key={v} type="button" aria-label={n} title={n} aria-pressed={s.ink === `var(--note-${v})`} style={{ background: `var(--note-${v})` }} onClick={() => { c().setColor(`var(--note-${v})`).run(); close(); }} />)}<button type="button" className="is-none" aria-label="Standard colour" title="Standard colour" onClick={() => { c().unsetColor().run(); close(); }}><X aria-hidden /></button></div></>}</Menu>
    </div>
    <div className="qn-group">
      <Tool icon={List} label="Bullet list" keys="Ctrl+Shift+8" active={s.bullet} on={() => c().toggleBulletList().run()} />{all && <Tool icon={ListOrdered} label="Numbered list" keys="Ctrl+Shift+7" active={s.number} on={() => c().toggleOrderedList().run()} />}<Tool icon={ListChecks} label="Checklist" keys="Ctrl+Shift+9" active={s.check} on={() => c().toggleTaskList().run()} />
      {all && <><Tool icon={IndentDecrease} label="Move out" keys="Shift+Tab" on={() => indent(e, -1)} /><Tool icon={IndentIncrease} label="Move in" keys="Tab" on={() => indent(e, 1)} />
        <Menu icon={Align} label="Alignment" width={160}>{(close) => ([["left", "Left", AlignLeft], ["center", "Centre", AlignCenter], ["right", "Right", AlignRight], ["justify", "Justified", AlignJustify]] as const).map(([a, n, I]) => <Row key={a} icon={I} active={s.align === a} on={() => { c().setTextAlign(a).run(); close(); }}>{n}</Row>)}</Menu></>}
    </div>
    {all && <div className="qn-group">
      <LinkMenu editor={e} href={s.link} />
      <Menu icon={Table} label="Table and columns" active={s.table}>{(close) => { const go = (f: () => void) => () => { f(); close(); }; return s.table ? <>
        <Row on={go(() => c().addRowAfter().run())}>Add a row below</Row><Row on={go(() => c().addRowBefore().run())}>Add a row above</Row><Row on={go(() => c().addColumnAfter().run())}>Add a column after</Row><Row on={go(() => c().addColumnBefore().run())}>Add a column before</Row><Row on={go(() => c().toggleHeaderRow().run())}>Heading row on or off</Row><Row on={go(() => c().mergeOrSplit().run())}>Merge or split cells</Row>
        <Row on={go(() => c().deleteRow().run())}>Delete the row</Row><Row on={go(() => c().deleteColumn().run())}>Delete the column</Row><Row icon={Trash2} on={go(() => c().deleteTable().run())}>Delete the table</Row></>
        : <>{([["Table 3 × 3", 3, 3, true], ["Table 5 × 4", 5, 4, true], ["Two columns", 1, 2, false], ["Three columns", 1, 3, false]] as const).map(([n, rows, cols, withHeaderRow]) => <Row key={n} on={go(() => c().insertTable({ rows, cols, withHeaderRow }).run())}>{n}</Row>)}</>; }}</Menu>
      {mayFiles && <><Tool icon={ImagePlus} label="Picture or screenshot" on={() => pics.current?.click()} /><Tool icon={Paperclip} label="Attach a file" on={() => files.current?.click()} /></>}
      <Menu icon={Smile} label="Emojis and symbols" width={296}>{() => EMOJI.map(([n, l]) => <div key={n}><p className="qn-cap">{n}</p><div className="qn-emoji" data-no-translate>{l.split(" ").map((x) => <button key={x} type="button" onClick={() => c().insertContent({ type: "text", text: x }).run()}>{x}</button>)}</div></div>)}</Menu>
      <Menu icon={CalendarClock} label="Date and time">{(close) => ([["Today's date", { dateStyle: "long" }], ["Time", { timeStyle: "short" }], ["Date and time", { dateStyle: "medium", timeStyle: "short" }]] as [string, Intl.DateTimeFormatOptions][]).map(([n, o]) => <Row key={n} on={() => { c().insertContent({ type: "text", text: `${stamp(o)} ` }).run(); close(); }}>{n}<small data-no-translate>{stamp(o)}</small></Row>)}</Menu>
      <Tool icon={Minus} label="Dividing line" on={() => c().setHorizontalRule().run()} /><Tool icon={RemoveFormatting} label="Clear formatting" on={() => c().unsetAllMarks().clearNodes().unsetTextAlign().run()} />
    </div>}
    {all && <div className="qn-group"><Tool icon={Search} label="Find and replace" keys="Ctrl+F" active={finding} on={() => setFinding(!finding)} /><Tool icon={Save} label="Save now" keys="Ctrl+S" on={onSave} /><Shortcuts /></div>}
    {compact && <div className="qn-group"><Tool icon={more ? ChevronUp : Ellipsis} label={more ? "Fewer tools" : "More tools"} active={more} on={() => setMore((m) => !m)} /></div>}
    <input ref={pics} type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple hidden onChange={pick} /><input ref={files} type="file" multiple hidden onChange={pick} />
  </div>;
}

function LinkMenu({ editor: e, href }: { editor: Editor; href?: string }) {
  const [url, setUrl] = useState<string | null>(null); const [bad, setBad] = useState(false);
  return <Menu icon={Link2} label="Link" active={!!href} width={290}>{(close) => {
    const value = url ?? href ?? ""; const end = () => { setUrl(null); setBad(false); close(); };
    const set = () => {
      const raw = value.trim(), to = /^[a-z][\w+.-]*:|^\//i.test(raw) ? raw : /^[^\s@]+@[^\s@]+$/.test(raw) ? `mailto:${raw}` : `https://${raw}`; if (!raw || !noteHref(to)) return setBad(true);
      if (e.state.selection.empty && !href) e.chain().focus().insertContent({ type: "text", text: raw, marks: [{ type: "link", attrs: { href: to } }] }).run(); else e.chain().focus().extendMarkRange("link").setLink({ href: to }).run(); end();
    };
    return <div className="grid gap-2 p-1"><input autoFocus className="inp" value={value} placeholder="https://…" aria-label="Address of the link" onChange={(x) => { setUrl(x.target.value); setBad(false); }} onKeyDown={(x) => { if (x.key === "Enter") { x.preventDefault(); set(); } }} data-no-translate />
      {bad && <p role="alert" className="text-xs text-(--bad)">This is not an address that can be opened.</p>}
      <div className="flex flex-wrap gap-2"><button type="button" className="qn-btn is-main" onClick={set}>Set link</button>{href && <><a className="qn-btn" href={href} target="_blank" rel="noopener noreferrer nofollow">Open</a><button type="button" className="qn-btn" onClick={() => void copyText(href)}>Copy</button><button type="button" className="qn-btn" onClick={() => { e.chain().focus().extendMarkRange("link").unsetLink().run(); end(); }}>Remove</button></>}</div></div>;
  }}</Menu>;
}

export function Shortcuts() {
  return <Menu icon={Keyboard} label="Keyboard shortcuts" width={310}>{() => <><p className="qn-cap">Keyboard shortcuts</p><dl className="qn-keys">{SHORTCUTS.map(([n, k]) => <div key={n}><dt>{n}</dt><dd data-no-translate><kbd>{keyName(k)}</kbd></dd></div>)}</dl></>}</Menu>;
}

/** Looks for words inside the note and replaces them. */
export function FindBar({ editor: e, close }: { editor: Editor; close: () => void }) {
  const [q, setQ] = useState(""), [by, setBy] = useState(""), [n, setN] = useState<number | null>(null); const f = useEditorState({ editor: e, selector: ({ editor: x }) => { const r = found(x); return { at: r.at, all: r.hits.length }; } }); const end = () => { find(e, ""); close(); e.commands.focus(); };
  return <div className="qn-find" role="search" onKeyDown={(x) => { if (x.key === "Escape") { x.stopPropagation(); x.preventDefault(); end(); } }}>
    <div className="qn-find-row"><input autoFocus type="text" value={q} aria-label="Find in this note" placeholder="Find in this note" onChange={(x) => { setQ(x.target.value); setN(null); find(e, x.target.value); }} onKeyDown={(x) => { if (x.key === "Enter") { x.preventDefault(); find(e, q, f.at + (x.shiftKey ? -1 : 1)); } }} />
      <span aria-live="polite" data-no-translate>{q ? `${f.all ? f.at + 1 : 0} / ${f.all}` : ""}</span><Tool icon={ChevronUp} label="Previous" disabled={!f.all} on={() => find(e, q, f.at - 1)} /><Tool icon={ChevronDown} label="Next" disabled={!f.all} on={() => find(e, q, f.at + 1)} /><Tool icon={X} label="Close the search" on={end} /></div>
    {e.isEditable && <div className="qn-find-row"><input type="text" value={by} aria-label="Replace with" placeholder="Replace with" onChange={(x) => setBy(x.target.value)} /><button type="button" className="qn-btn" disabled={!f.all} onClick={() => { replace(e, by, false); find(e, q, f.at); }}><Replace aria-hidden />Replace</button><button type="button" className="qn-btn" disabled={!f.all} onClick={() => setN(replace(e, by, true))}>Replace all</button></div>}
    {n !== null && <p role="status">{n} replaced</p>}
  </div>;
}
