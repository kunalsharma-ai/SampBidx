/** Quick Notes and My Notes: what the server and the pages must agree on. */
import { localParts, zonedTime } from "./scheduling";

/** Letters in one note, and notes of one person. */
export const NOTE_MAX = 200_000;
export const NOTES_MAX = 5_000;
export const NOTE_FILES_MAX = 30;
export const NOTE_TAGS_MAX = 20;
export const NOTE_FOLDERS_MAX = 100;
/** The stored form of one note, in characters. */
const DOC_MAX = 2_000_000;

export const NOTE_CATEGORIES = {
  important: "Important", meeting: "Meeting", client: "Client", vendor: "Vendor", bidding: "RFQ & bidding", project: "Project", personal: "Personal", discussion: "Internal discussion", follow_up: "Follow-up",
  pricing: "Pricing & rate cards", research: "Research project", marketing: "Digital marketing", software: "IT & software", finance: "Finance & accounting",
} as const;
export type NoteCategory = keyof typeof NOTE_CATEGORIES;
export const NOTE_COLOURS = ["yellow", "orange", "pink", "purple", "blue", "teal", "green", "grey"] as const;
export type NoteColour = (typeof NOTE_COLOURS)[number];
export const NOTE_PRIORITIES = ["None", "Low", "Medium", "High", "Critical"] as const;
export const NOTE_FOLDER_ICONS = ["folder", "briefcase", "star", "heart", "users", "store", "file", "chart", "calendar", "lightbulb", "money", "lock"] as const;
export const NOTE_VIEWS = { all: "All notes", recent: "Recent", pinned: "Pinned", starred: "Starred", favourite: "Favourites", draft: "Drafts", shared: "Shared with me", sharing: "My shared notes", archived: "Archived", bin: "Recycle bin" } as const;
export type NoteView = keyof typeof NOTE_VIEWS;
export const NOTE_SORTS = { modified: "Recently modified", created: "Recently created", oldest: "Oldest first", title: "Alphabetical", priority: "Priority", custom: "Custom order" } as const;
export type NoteSort = keyof typeof NOTE_SORTS;
export const NOTE_LINKS = { bid: "RFQ or bid", client: "Client", vendor: "Vendor", project: "Project" } as const;
export type NoteLinkKind = keyof typeof NOTE_LINKS;
export const NOTE_REMINDERS = { reminder: "Reminder", follow_up: "Follow-up", review: "Review" } as const;
export type NoteReminderKind = keyof typeof NOTE_REMINDERS;
export const NOTE_REPEATS = { none: "Once", daily: "Every day", weekly: "Every week", monthly: "Every month" } as const;
export type NoteRepeat = keyof typeof NOTE_REPEATS;

export interface NoteNode { type: string; attrs?: Record<string, unknown>; content?: NoteNode[]; marks?: { type: string; attrs?: Record<string, unknown> }[]; text?: string }

/* ---------- the document ---------- */

const COLOUR = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|var\(--note-[a-z]+\))$/i;
const int = (min: number, max: number) => (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : undefined);
const oneOf = (...a: unknown[]) => (v: unknown) => (a.includes(v) ? v : undefined);
const like = (r: RegExp, max = 200) => (v: unknown) => (typeof v === "string" && v.length <= max && r.test(v) ? v : undefined);
const size = (v: unknown) => (typeof v === "number" && v >= 10 && v <= 8000 ? Math.round(v) : undefined);
type Rules = Record<string, (v: unknown) => unknown>;
const ALIGN: Rules = { textAlign: oneOf("left", "center", "right", "justify"), indent: int(0, 8) };
const CELL: Rules = { colspan: int(1, 50), rowspan: int(1, 500), colwidth: (v) => (Array.isArray(v) && v.length <= 50 && v.every((x) => typeof x === "number" && x > 0 && x < 5000) ? v : undefined), align: oneOf("left", "center", "right") };
/** Links lead to web pages, e-mail, telephone or a page of this application. Anything a browser would run is taken out. */
export const noteHref = like(/^(https?:\/\/|mailto:|tel:|\/(?!\/))[^\s<>"]*$/i, 2000);
export const NOTE_FILE_URL = /^\/api\/notes\/([\w-]{36})\/files\/([\w-]{36})$/;
const NODES: Record<string, Rules> = {
  doc: {}, paragraph: ALIGN, heading: { ...ALIGN, level: int(1, 3) }, bulletList: {}, orderedList: { start: int(0, 100_000) }, listItem: {}, taskList: {}, taskItem: { checked: oneOf(true, false) }, blockquote: {},
  codeBlock: { language: like(/^[\w+#-]*$/, 30) }, horizontalRule: {}, hardBreak: {}, text: {}, table: {}, tableRow: {}, tableCell: CELL, tableHeader: CELL,
  image: { src: like(NOTE_FILE_URL), alt: like(/^[^<>]*$/, 300), title: like(/^[^<>]*$/, 300), width: size, height: size },
};
const MARKS: Record<string, Rules> = {
  bold: {}, italic: {}, underline: {}, strike: {}, code: {}, highlight: { color: like(COLOUR) }, link: { href: noteHref },
  textStyle: { color: like(COLOUR), fontFamily: like(/^[\w\s"',()-]*$/, 120), fontSize: like(/^\d{1,2}(\.\d+)?px$/) },
};
const attrsOf = (rules: Rules, given: unknown) => { const out: Record<string, unknown> = {}; for (const [k, f] of Object.entries(rules)) { const v = f((given as Record<string, unknown> | undefined)?.[k]); if (v !== undefined) out[k] = v; } return Object.keys(out).length ? out : undefined; };

/**
 * A document as it may be stored: only the parts the editor knows, only the attributes they have. Whatever else is sent does not reach
 * the database or another person's screen. Returns null for something that is no document, or a larger one than a note may be.
 */
export function cleanNoteDoc(input: unknown): NoteNode | null {
  let left = DOC_MAX;
  const walk = (n: unknown, depth: number): NoteNode | null => {
    if (!n || typeof n !== "object" || depth > 40) return null;
    const x = n as NoteNode, rules = Object.hasOwn(NODES, x.type) ? NODES[x.type] : undefined; if (!rules) return null;
    const marks = Array.isArray(x.marks) ? x.marks.flatMap((m) => { const r = m && Object.hasOwn(MARKS, m.type) ? MARKS[m.type] : undefined; if (!r) return []; const a = attrsOf(r, m.attrs); return m.type === "link" && !a ? [] : [{ type: m.type, ...(a ? { attrs: a } : {}) }]; }) : [];
    if (x.type === "text") { const t = typeof x.text === "string" ? x.text.replaceAll("\0", "") : ""; left -= t.length + 30; return t && left > 0 ? { type: "text", ...(marks.length ? { marks } : {}), text: t } : null; }
    const attrs = attrsOf(rules, x.attrs); left -= 40;
    if (x.type === "image" && !attrs?.src) return null;
    const content = Array.isArray(x.content) ? x.content.map((c) => walk(c, depth + 1)).filter((c): c is NoteNode => !!c) : undefined;
    return { type: x.type, ...(attrs ? { attrs } : {}), ...(content?.length ? { content } : {}), ...(marks.length ? { marks } : {}) };
  };
  const doc = walk(input, 0);
  return doc?.type === "doc" && left > 0 ? { ...doc, content: doc.content ?? [{ type: "paragraph" }] } : null;
}

const BLOCKS = new Set(["paragraph", "heading", "codeBlock", "tableRow", "horizontalRule"]);
/** The words of a document, one line per paragraph or table row. */
export function noteText(doc: NoteNode | null | undefined): string {
  const lines: string[] = []; let line = "";
  const walk = (n: NoteNode, row: boolean) => {
    if (n.type === "text") line += n.text ?? ""; else if (n.type === "hardBreak") line += row ? " " : "\n";
    for (const c of n.content ?? []) walk(c, row || n.type === "tableRow");
    if (n.type === "tableCell" || n.type === "tableHeader") line += " | "; else if (row && BLOCKS.has(n.type) && n.type !== "tableRow") line += " ";
    if (BLOCKS.has(n.type) && (!row || n.type === "tableRow")) { lines.push(n.type === "tableRow" ? line.replace(/\s*\|\s*$/, "").replace(/\s+\|/g, " |") : line); line = ""; }
  };
  if (doc) walk(doc, false);
  if (line) lines.push(line);
  return lines.join("\n").replace(/\n+$/, "");
}
/** Plain text as a document: every line is a paragraph. */
export const noteDoc = (text: string): NoteNode => ({ type: "doc", content: text.split("\n").map((l) => (l ? { type: "paragraph", content: [{ type: "text", text: l }] } : { type: "paragraph" })) });
/** What is ticked in the checklists of a note, or null without a checklist. */
export function noteTasks(doc: NoteNode | null | undefined): { done: number; all: number } | null {
  let done = 0, all = 0; const walk = (n: NoteNode) => { if (n.type === "taskItem") { all++; if (n.attrs?.checked) done++; } n.content?.forEach(walk); }; if (doc) walk(doc); return all ? { done, all } : null;
}
/** The files of the note that its pictures show. */
export function noteImages(doc: NoteNode | null | undefined): string[] {
  const out: string[] = []; const walk = (n: NoteNode) => { const id = n.type === "image" ? NOTE_FILE_URL.exec(String(n.attrs?.src ?? ""))?.[2] : undefined; if (id) out.push(id); n.content?.forEach(walk); }; if (doc) walk(doc); return out;
}

/* ---------- lists and search ---------- */

const lines = (text: string) => text.split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
/** The name of a note: its title, or its first line with words. */
export const noteTitle = (text: string, title = "") => title.trim() || (lines(text)[0] ?? "").slice(0, 120);
/** Capital letters and accents do not matter in a search. */
export const foldNote = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export const noteWords = (query: string) => foldNote(query).split(/\s+/).filter(Boolean).slice(0, 12);

/** What a list shows under the title: the next lines, or the line in which a searched word stands. */
export function noteSnippet(text: string, query = "", title = "", size = 160): string {
  const rest = lines(text).slice(title.trim() ? 0 : 1), words = noteWords(query);
  const hit = words.length ? rest.find((l) => words.some((w) => foldNote(l).includes(w))) : undefined;
  if (!hit) return rest.join(" ").slice(0, size);
  const at = Math.min(...words.map((w) => foldNote(hit).indexOf(w)).filter((i) => i >= 0));
  return at > 40 ? `…${hit.slice(at - 25, at + size - 25).trim()}` : hit.slice(0, size);
}

export const cleanTag = (s: string) => s.replace(/^#+/, "").replace(/\s+/g, " ").trim().slice(0, 40);
export function cleanTags(tags: string[]): string[] {
  const seen = new Map<string, string>(); for (const t of tags) { const c = cleanTag(t); if (c && !seen.has(foldNote(c))) seen.set(foldNote(c), c); } return [...seen.values()].slice(0, NOTE_TAGS_MAX);
}

/* ---------- reminders ---------- */

/** The next time of a repeating reminder after `after`, at the same time of day in the zone of the person. Null when it was meant once. */
export function nextReminder(first: Date, repeat: NoteRepeat, tz: string, after: Date): Date | null {
  if (repeat === "none") return null;
  const p = localParts(first, tz), [y, m, d] = p.date.split("-").map(Number);
  const at = (n: number) => {
    let day: Date;
    if (repeat === "monthly") { const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate(); day = new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))); }
    else day = new Date(Date.UTC(y, m - 1, d + n * (repeat === "weekly" ? 7 : 1)));
    return zonedTime(day.toISOString().slice(0, 10), p.hour, p.minute, tz);
  };
  const days = Math.max(0, (+after - +first) / 86400_000);
  for (let n = Math.max(1, Math.floor(days / (repeat === "monthly" ? 31 : repeat === "weekly" ? 7 : 1)) - 1); ; n++) { const t = at(n); if (t > after) return t; }
}
