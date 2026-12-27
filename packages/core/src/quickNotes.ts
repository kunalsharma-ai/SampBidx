/** Quick Notes: the private notepad that opens over every page. What the server and the page must agree on. */
export const NOTE_MAX = 20_000;
export const NOTES_MAX = 300;

export interface QuickNote { id: string; text: string; pinned: boolean; /** goes up by one with every saved change */ version: number; updatedAt: string }

const lines = (text: string) => text.split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
/** A note has no title of its own: its first line with words is the title. */
export const noteTitle = (text: string) => (lines(text)[0] ?? "").slice(0, 120);

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** What the list shows under the title: the next lines, or the line in which a searched word stands. */
export function noteSnippet(text: string, query = ""): string {
  const rest = lines(text).slice(1), words = plain(query).split(/\s+/).filter(Boolean);
  const hit = words.length ? rest.find((l) => words.some((w) => plain(l).includes(w))) : undefined;
  if (!hit) return rest.join(" ").slice(0, 160);
  const at = Math.min(...words.map((w) => plain(hit).indexOf(w)).filter((i) => i >= 0));
  return at > 40 ? `…${hit.slice(at - 25, at + 135).trim()}` : hit.slice(0, 160);
}

/** Notes that contain every word, in any order, capital letters and accents left aside. Pinned ones first, then the newest. */
export function findNotes<T extends Pick<QuickNote, "text" | "pinned" | "updatedAt">>(notes: T[], query = ""): T[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  return notes.filter((n) => { const t = plain(n.text); return words.every((w) => t.includes(w)); })
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt));
}
