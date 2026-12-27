"use client";
import { useEffect, useRef, useState } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import { NOTE_FILE_URL, type NoteNode } from "@sampbidx/core";
import { cx } from "@/lib/format";
import { EMPTY_DOC, useNote, type NoteStore } from "../store";
import { extensions, find, goTo } from "./extensions";
import { FindBar, Toolbar } from "./Toolbar";

const PLACES = "sbx-note-places";
/** Where the cursor stood in each note, in this browser tab. */
const places = (): Record<string, number> => { try { return JSON.parse(sessionStorage.getItem(PLACES) ?? "{}"); } catch { return {}; } };
const PICTURE = /^image\/(png|jpeg|gif|webp)$/;

export interface NoteEditorProps { store: NoteStore; id: string; compact?: boolean; readOnly?: boolean; mayFiles: boolean; placeholder: string; label: string; focus?: boolean; say: (text: string) => void; onFocus?: () => void }

/** The page of one note. The words belong to the store: this part shows them and tells it what was written. */
export default function NoteEditor({ store, id, compact, readOnly, mayFiles, placeholder, label, focus = true, say, onFocus }: NoteEditorProps) {
  const entry = useNote(store, id); const doc = entry?.draft?.doc ?? entry?.note?.doc ?? EMPTY_DOC; const [finding, setFinding] = useState(false); const [busy, setBusy] = useState(0);
  /** The document this editor shows or has handed over last */
  const shown = useRef<NoteNode>(doc); const now = useRef({ store, id, say, mayFiles, readOnly }); now.current = { store, id, say, mayFiles, readOnly };
  const files = useRef<(l: File[]) => void>(() => undefined);

  const editor = useEditor({
    extensions: extensions(placeholder), content: doc, editable: !readOnly, immediatelyRender: false, shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: { class: "qn-doc", role: "textbox", "aria-multiline": "true", "aria-label": label, "data-qn-start": "", dir: "auto", spellcheck: "true" },
      handlePaste: (_, e) => { const l = [...(e.clipboardData?.files ?? [])]; if (!l.length || !now.current.mayFiles || (e.clipboardData?.getData("text/html") && !/^\s*(<meta[^>]*>)?\s*<img/i.test(e.clipboardData.getData("text/html")))) return false; files.current(l); return true; },
      handleDrop: (v, e, _s, moved) => { const l = [...(e.dataTransfer?.files ?? [])]; if (moved || !l.length) return false; e.preventDefault(); if (now.current.mayFiles) { const p = v.posAtCoords({ left: e.clientX, top: e.clientY }); if (p) editorRef.current?.commands.setTextSelection(p.pos); files.current(l); } return true; },
      handleClick: (_v, _p, e) => { const a = (e.target as Element).closest("a[href]"); if (a && (e.ctrlKey || e.metaKey || now.current.readOnly)) { window.open(a.getAttribute("href")!, "_blank", "noopener,noreferrer"); return true; } return false; },
    },
    onUpdate: ({ editor: e }) => { const { store: s, id: k } = now.current; s.change(k, { read: () => (shown.current = e.isDestroyed ? shown.current : (e.getJSON() as NoteNode)) }); void adopt(); },
    onBlur: () => { void now.current.store.save(now.current.id); }, onFocus,
    onDestroy: () => undefined,
  }, [id]);
  const editorRef = useRef(editor); editorRef.current = editor;

  // Changed somewhere else: another page of this browser, a device, a colleague, an earlier version
  useEffect(() => {
    if (!editor || editor.isDestroyed || doc === shown.current) return; shown.current = doc; if (JSON.stringify(editor.getJSON()) === JSON.stringify(doc)) return;
    const at = editor.state.selection.from, was = editor.isFocused; editor.commands.setContent(doc, { emitUpdate: false }); if (was) goTo(editor, at);
  }, [editor, doc]);
  useEffect(() => { if (editor && editor.isEditable === !!readOnly) editor.setEditable(!readOnly, false); }, [editor, readOnly]);
  // The cursor goes back to where it was, in a note opened for the first time behind the last word
  useEffect(() => {
    if (!editor) return; const at = places()[id]; if (focus && !readOnly) { goTo(editor, at ?? editor.state.doc.content.size); editor.view.dom.focus({ preventScroll: true }); requestAnimationFrame(() => { if (!editor.isDestroyed) editor.commands.scrollIntoView(); }); }
    return () => { if (editor.isDestroyed) return; try { const p = Object.entries({ ...places(), [id]: editor.state.selection.from }).slice(-50); sessionStorage.setItem(PLACES, JSON.stringify(Object.fromEntries(p))); } catch { /* not remembered */ } store.flush(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, id]);

  files.current = (list) => void (async () => {
    setBusy((n) => n + 1);
    try { for (const f of list) { const r = await store.upload(id, f); if (PICTURE.test(r.mime)) editor?.chain().focus().setImage({ src: r.url, alt: f.name }).run(); } } catch (e) { say((e as Error).message); } finally { setBusy((n) => n - 1); }
  })();
  /** Pictures copied from another note become files of this one, so that they stay when the other note goes. */
  const adopting = useRef(false);
  const adopt = async () => {
    const e = editorRef.current; if (!e || adopting.current || !mayFiles) return; const foreign = new Set<string>(); e.state.doc.descendants((n) => { const m = n.type.name === "image" ? NOTE_FILE_URL.exec(n.attrs.src) : null; if (m && m[1] !== id) foreign.add(n.attrs.src); }); if (!foreign.size) return;
    adopting.current = true;
    try { for (const src of foreign) { const b = await (await fetch(src)).blob(); const r = await store.upload(id, new File([b], "picture.png", { type: b.type })); if (e.isDestroyed) return; const tr = e.state.tr; e.state.doc.descendants((n, p) => { if (n.type.name === "image" && n.attrs.src === src) tr.setNodeAttribute(p, "src", r.url); }); e.view.dispatch(tr); } } catch { /* the picture stays where it is */ } finally { adopting.current = false; }
  };

  if (!editor) return <div className="qn-page" aria-busy />;
  const keys = (e: React.KeyboardEvent) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return; const k = e.key.toLowerCase();
    if (k === "s") { e.preventDefault(); e.stopPropagation(); void store.save(id).then(() => { if (!store.get(id)?.draft) say("Saved"); }); }
    if (k === "f") { e.preventDefault(); e.stopPropagation(); setFinding(true); }
  };
  return <div className={cx("qn-editor", compact && "is-compact")} onKeyDown={keys}>
    {!readOnly && <Toolbar editor={editor} compact={compact} mayFiles={mayFiles} onFiles={(l) => files.current(l)} onSave={() => void store.save(id).then(() => { if (!store.get(id)?.draft) say("Saved"); })} finding={finding} setFinding={(v) => { setFinding(v); if (!v) find(editor, ""); }} />}
    {finding && <FindBar editor={editor} close={() => setFinding(false)} />}
    <div className="qn-page scroll-thin" data-no-translate onMouseDown={(e) => { if (e.target === e.currentTarget && !readOnly) { e.preventDefault(); editor.commands.focus("end"); } }}><EditorContent editor={editor} className="contents" /></div>
    {busy > 0 && <p className="qn-busy" role="status">Adding the file…</p>}
  </div>;
}
