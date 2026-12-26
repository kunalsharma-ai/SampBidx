"use client";
import { useEffect, useRef, useState } from "react";
import { Bold, Heading3, Italic, Link2, List, ListOrdered, Quote, RemoveFormatting, Strikethrough, Underline } from "lucide-react";
import { plainOf } from "@sampbidx/core";
import { Button } from "@/components/ui";
import { cx } from "@/lib/format";

const KEEP = new Set(["P", "BR", "B", "STRONG", "I", "EM", "U", "S", "UL", "OL", "LI", "H3", "BLOCKQUOTE", "A"]);
const RENAME: Record<string, string> = { DIV: "P", H1: "H3", H2: "H3", STRIKE: "S", DEL: "S" };
const DROP = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "SVG", "MATH", "TEMPLATE", "NOSCRIPT", "TITLE"]);
const goodLink = (h: string) => /^(https?:\/\/|mailto:)/i.test(h.trim());

/** The same formatting the server keeps. The text is read in a document of its own, where nothing loads or runs. */
export function cleanHtml(html: string): string {
  if (!html || typeof DOMParser === "undefined") return "";
  const from = new DOMParser().parseFromString(html, "text/html"), out = document.implementation.createHTMLDocument("");
  const walk = (src: Node, to: Node) => src.childNodes.forEach((n) => {
    if (n.nodeType === Node.TEXT_NODE) { to.appendChild(out.createTextNode(n.nodeValue ?? "")); return; }
    if (n.nodeType !== Node.ELEMENT_NODE) return;
    const tag = n.nodeName.toUpperCase(); if (DROP.has(tag)) return; const name = RENAME[tag] ?? tag;
    if (!KEEP.has(name)) { walk(n, to); return; }
    const el = out.createElement(name.toLowerCase());
    if (name === "A") { const h = (n as Element).getAttribute("href") ?? ""; if (goodLink(h)) { el.setAttribute("href", h.trim()); el.setAttribute("target", "_blank"); el.setAttribute("rel", "noopener noreferrer nofollow"); } }
    walk(n, el); to.appendChild(el);
  });
  walk(from.body, out.body);
  return out.body.innerHTML.trim();
}

export const RichText = ({ html, className }: { html: string; className?: string }) => <div data-no-translate className={cx("rich", className)} dangerouslySetInnerHTML={{ __html: cleanHtml(html) }} />;

const TOOLS = [["bold", "Bold", Bold], ["italic", "Italic", Italic], ["underline", "Underline", Underline], ["strikeThrough", "Strikethrough", Strikethrough], ["h3", "Heading", Heading3], ["insertUnorderedList", "Bullet list", List], ["insertOrderedList", "Numbered list", ListOrdered], ["quote", "Quote", Quote]] as const;

/** A small text editor. It counts what a reader sees, not the formatting. */
export function RichEditor({ value, onChange, max, label, placeholder }: { value: string; onChange: (html: string) => void; max: number; label: string; placeholder?: string }) {
  const box = useRef<HTMLDivElement>(null); const sent = useRef<string | null>(null); const range = useRef<Range | null>(null); const [on, setOn] = useState<string[]>([]); const [link, setLink] = useState<string | null>(null);
  // Writing into the box while somebody types would move the cursor, so only texts from outside are written.
  useEffect(() => { if (box.current && value !== sent.current) { box.current.innerHTML = cleanHtml(value); sent.current = value; } }, [value]);
  const emit = () => { const h = cleanHtml(box.current?.innerHTML ?? ""); const v = plainOf(h) ? h : ""; sent.current = v; onChange(v); };
  const block = () => { try { return document.queryCommandValue("formatBlock").toLowerCase(); } catch { return ""; } };
  const look = () => { if (!box.current?.contains(document.getSelection()?.anchorNode ?? null)) return; const s: string[] = TOOLS.map(([k]) => k).filter((k) => k !== "h3" && k !== "quote" && document.queryCommandState(k)); const b = block(); if (b === "h3") s.push("h3"); if (b === "blockquote") s.push("quote"); setOn(s); };
  const run = (k: string) => {
    box.current?.focus(); document.execCommand("defaultParagraphSeparator", false, "p");
    if (k === "h3" || k === "quote") { const tag = k === "h3" ? "h3" : "blockquote"; document.execCommand("formatBlock", false, block() === tag ? "p" : tag); }
    else document.execCommand(k, false);
    emit(); look();
  };
  const openLink = () => { const s = document.getSelection(); range.current = s?.rangeCount && box.current?.contains(s.anchorNode) ? s.getRangeAt(0).cloneRange() : null; setLink(s?.anchorNode?.parentElement?.closest("a")?.getAttribute("href") ?? "https://"); };
  const setHref = () => {
    let h = (link ?? "").trim(); if (h && !/^[a-z]+:/i.test(h)) h = h.includes("@") ? `mailto:${h}` : `https://${h}`;
    box.current?.focus(); const s = document.getSelection(); if (range.current && s) { s.removeAllRanges(); s.addRange(range.current); }
    if (goodLink(h)) { if (s?.isCollapsed) document.execCommand("insertText", false, h); if (s?.isCollapsed) for (let i = 0; i < h.length; i++) s.modify("extend", "backward", "character"); document.execCommand("createLink", false, h); }
    setLink(null); emit();
  };
  const n = plainOf(value).length; const over = n > max;
  const tool = "grid size-8 place-items-center rounded-lg transition hover:bg-(--surface-2)";
  return (
    <div>
      <div className={cx("overflow-hidden rounded-(--radius-sm) border bg-(--surface-solid) focus-within:border-(--accent)", over && "border-(--bad)!")}>
        <div role="toolbar" aria-label="Formatting" className="flex flex-wrap items-center gap-0.5 border-b px-1.5 py-1">
          {TOOLS.map(([k, l, I]) => <button key={k} type="button" aria-label={l} title={l} aria-pressed={on.includes(k)} onMouseDown={(e) => e.preventDefault()} onClick={() => run(k)} className={cx(tool, on.includes(k) && "bg-(--surface-2) text-(--accent)")}><I className="size-4" /></button>)}
          <button type="button" aria-label="Link" title="Link" onMouseDown={(e) => e.preventDefault()} onClick={openLink} className={tool}><Link2 className="size-4" /></button>
          <button type="button" aria-label="Remove formatting" title="Remove formatting" onMouseDown={(e) => e.preventDefault()} onClick={() => { run("removeFormat"); document.execCommand("unlink"); document.execCommand("formatBlock", false, "p"); emit(); look(); }} className={tool}><RemoveFormatting className="size-4" /></button>
        </div>
        {link !== null && <div className="flex items-center gap-2 border-b px-2 py-1.5"><input autoFocus aria-label="Address of the link" value={link} onChange={(e) => setLink(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); setHref(); } if (e.key === "Escape") { e.stopPropagation(); setLink(null); } }} className="bare min-w-0 flex-1 bg-transparent px-1 text-sm" /><Button size="sm" onClick={setHref}>Add link</Button><Button size="sm" variant="ghost" onClick={() => setLink(null)}>Cancel</Button></div>}
        <div className="relative">
          {!n && placeholder && <span aria-hidden className="pointer-events-none absolute inset-x-3 top-2.5 text-sm muted">{placeholder}</span>}
          <div ref={box} role="textbox" aria-multiline="true" aria-label={label} contentEditable suppressContentEditableWarning data-no-translate className="rich bare min-h-24 px-3 py-2.5 text-sm" onInput={emit} onKeyUp={look} onMouseUp={look} onFocus={() => { document.execCommand("defaultParagraphSeparator", false, "p"); look(); }} onBlur={() => setOn([])}
            onPaste={(e) => { e.preventDefault(); document.execCommand("insertText", false, e.clipboardData.getData("text/plain")); }} onDrop={(e) => e.preventDefault()} />
        </div>
      </div>
      <div className={cx("mt-1 text-end text-xs tabular-nums", over ? "font-bold text-(--bad)" : "muted")}>{n} / {max}</div>
    </div>
  );
}
