import { Extension, type Editor } from "@tiptap/core";
import { Highlight } from "@tiptap/extension-highlight";
import { Image } from "@tiptap/extension-image";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { TableKit } from "@tiptap/extension-table";
import { TextAlign } from "@tiptap/extension-text-align";
import { Color, FontFamily, FontSize, TextStyle } from "@tiptap/extension-text-style";
import { CharacterCount, Placeholder } from "@tiptap/extensions";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import StarterKit from "@tiptap/starter-kit";
import { NOTE_FILE_URL, NOTE_MAX, noteHref } from "@sampbidx/core";

const MOST = 8;

/** Moves paragraphs and headings in and out. Inside lists the list moves, and in a table Tab goes to the next cell. */
const Indent = Extension.create({
  name: "indent", priority: 50,
  addGlobalAttributes() { return [{ types: ["paragraph", "heading"], attributes: { indent: { default: 0, parseHTML: (e) => Math.min(MOST, Math.max(0, Number(e.getAttribute("data-indent")) || 0)), renderHTML: (a) => (a.indent ? { "data-indent": a.indent, style: `margin-inline-start:${a.indent * 1.75}rem` } : {}) } } }]; },
  addKeyboardShortcuts() { return { Tab: () => indent(this.editor, 1), "Shift-Tab": () => indent(this.editor, -1) }; },
});
export function indent(e: Editor, by: 1 | -1): boolean {
  for (const item of ["listItem", "taskItem"]) if (e.isActive(item)) { if (by > 0) e.chain().focus().sinkListItem(item).run(); else e.chain().focus().liftListItem(item).run(); return true; }
  if (e.isActive("table")) return false;
  return e.chain().focus().command(({ tr, state }) => {
    state.doc.nodesBetween(state.selection.from, state.selection.to, (n, pos) => { if (n.type.name === "paragraph" || n.type.name === "heading") tr.setNodeAttribute(pos, "indent", Math.min(MOST, Math.max(0, (n.attrs.indent ?? 0) + by))); });
    return true;
  }).run();
}

interface Found { q: string; at: number; hits: { from: number; to: number }[] }
const FIND = new PluginKey<Found>("noteFind");
function search(doc: PMNode, q: string) {
  const hits: Found["hits"] = [], w = q.toLowerCase(); if (!w) return hits;
  doc.descendants((n, pos) => {
    if (!n.isTextblock) return true;
    // Everything that is not text counts as one character, as it does in the document
    const text = n.textBetween(0, n.content.size, undefined, "\ufffc"), low = text.toLowerCase(), t = low.length === text.length ? low : text, x = low.length === text.length ? w : q;
    for (let i = t.indexOf(x); i >= 0 && hits.length < 5000; i = t.indexOf(x, i + x.length)) hits.push({ from: pos + 1 + i, to: pos + 1 + i + x.length });
    return false;
  });
  return hits;
}
const Find = Extension.create({
  name: "noteFind",
  addProseMirrorPlugins: () => [new Plugin<Found>({
    key: FIND,
    state: {
      init: () => ({ q: "", at: 0, hits: [] }),
      apply: (tr, was) => { const x = tr.getMeta(FIND) as Partial<Found> | undefined; if (!x && !(tr.docChanged && was.q)) return was; const q = x?.q ?? was.q, hits = search(tr.doc, q); return { q, hits, at: hits.length ? (((x?.at ?? was.at) % hits.length) + hits.length) % hits.length : 0 }; },
    },
    props: { decorations: (s) => { const f = FIND.getState(s); return f?.hits.length ? DecorationSet.create(s.doc, f.hits.map((h, i) => Decoration.inline(h.from, h.to, { class: i === f.at ? "qn-hit is-now" : "qn-hit" }))) : null; } },
  })],
});
export const found = (e: Editor): Found => FIND.getState(e.state) ?? { q: "", at: 0, hits: [] };
/** Looks for words and shows the one with this number. */
export function find(e: Editor, q: string, at = 0) {
  e.view.dispatch(e.state.tr.setMeta(FIND, { q, at })); const f = found(e), h = f.hits[f.at];
  if (h) (e.view.domAtPos(h.from).node.parentElement ?? e.view.dom).closest("p, li, h1, h2, h3, pre, td, th")?.scrollIntoView({ block: "nearest" });
}
export function replace(e: Editor, by: string, all: boolean) {
  const f = found(e), tr = e.state.tr; const hits = all ? [...f.hits].reverse() : f.hits[f.at] ? [f.hits[f.at]] : [];
  for (const h of hits) if (by) tr.insertText(by, h.from, h.to); else tr.delete(h.from, h.to);
  if (hits.length) e.view.dispatch(tr.setMeta(FIND, { q: f.q, at: f.at })); return hits.length;
}
/** Where the cursor stood when the note was left */
export function goTo(e: Editor, at: number) { const max = e.state.doc.content.size; e.view.dispatch(e.state.tr.setSelection(TextSelection.near(e.state.doc.resolve(Math.min(Math.max(0, at), max))))); }

export const extensions = (placeholder: string) => [
  StarterKit.configure({ heading: { levels: [1, 2, 3] }, link: { openOnClick: false, autolink: true, defaultProtocol: "https", isAllowedUri: (u) => !!noteHref(/^[a-z][\w+.-]*:|^\//i.test(u) ? u : `https://${u}`), HTMLAttributes: { target: "_blank", rel: "noopener noreferrer nofollow" } } }),
  TextStyle, Color, FontFamily, FontSize, Highlight.configure({ multicolor: true }), TextAlign.configure({ types: ["paragraph", "heading"] }), TableKit.configure({ table: { resizable: true, cellMinWidth: 108 } }), TaskList, TaskItem.configure({ nested: true }),
  // Only pictures that are stored in a note; the address of a stranger would tell them who reads it
  Image.extend({ parseHTML: () => [{ tag: "img[src]", getAttrs: (el) => (NOTE_FILE_URL.test((el as HTMLElement).getAttribute("src") ?? "") ? null : false) }] }).configure({ resize: { enabled: true, minWidth: 40, minHeight: 20, alwaysPreserveAspectRatio: true } }),
  Placeholder.configure({ placeholder }), CharacterCount.configure({ limit: NOTE_MAX }), Indent, Find,
];
