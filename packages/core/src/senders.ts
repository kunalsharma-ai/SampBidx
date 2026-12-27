/** What salespeople send from SampForce, and who they are. Nobody is recognised by name: a person links the account once. */
export const SENT_KINDS = {
  REQUEST: { one: "Request sent", many: "Requests sent" }, CLIENT: { one: "Client shared", many: "Clients shared" }, DOCUMENT: { one: "Document sent", many: "Documents" }, MEETING: { one: "Meeting", many: "Meetings" },
  CALL: { one: "Call", many: "Calls" }, EMAIL: { one: "E-mail", many: "E-mails" }, FOLLOW_UP: { one: "Follow-up", many: "Follow-ups" }, NOTE: { one: "Note", many: "Notes" }, OTHER: { one: "Other activity", many: "Other" },
} as const;
export type SentKind = keyof typeof SENT_KINDS;
/** The word SampForce uses, in any spelling. A word nobody knows is kept as "Other activity". */
export function sentKind(v: unknown): SentKind {
  const w = String(v ?? "").trim().toUpperCase().replace(/[\s-]+/g, "_"); if (Object.hasOwn(SENT_KINDS, w) && w !== "REQUEST" && w !== "CLIENT") return w as SentKind;
  return ({ FILE: "DOCUMENT", ATTACHMENT: "DOCUMENT", VISIT: "MEETING", PHONE: "CALL", MAIL: "EMAIL", FOLLOWUP: "FOLLOW_UP", TASK: "FOLLOW_UP", REMINDER: "FOLLOW_UP", COMMENT: "NOTE" } as Record<string, SentKind>)[w] ?? "OTHER";
}

export interface SentPerson { id: string | null; name: string; email: string | null }
type Item = Record<string, unknown>;
const text = (v: unknown, n = 200) => (typeof v === "string" || typeof v === "number" ? String(v).trim().replace(/\s+/g, " ").slice(0, n) || null : null);
function person(v: unknown): SentPerson | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null; const p = v as Item, mail = text(p.email)?.toLowerCase() ?? null, email = mail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail) ? mail : null, id = text(p.id), name = text(p.name) ?? email ?? id;
  return name ? { id, name, email } : null;
}
/** The salesperson of a record. Whoever pressed the button for them is named next to it and gets no credit. */
export function sentBy(item: Item, mapped?: { name?: unknown; email?: unknown }): { person: SentPerson | null; helper: string | null } {
  const sales = person(item.sales_rep) ?? person(mapped) ?? person(item.owner), by = person(item.sent_by); const one = sales ?? by;
  const same = !!by && !!one && (by.id && one.id ? by.id === one.id : by.email && one.email ? by.email === one.email : by.name === one.name);
  return { person: one, helper: by && !same ? by.name : null };
}
/** The strongest sign a person can be recognised by again */
export const senderKey = (p: SentPerson) => (p.id ? `id:${p.id}` : p.email ? `mail:${p.email}` : `name:${p.name.toLowerCase()}`);
/** When it was sent. A date that cannot be read, or one in the future, falls back to the day of arrival. */
export function sentAt(item: Item, arrived: Date): Date {
  for (const k of ["sent_at", "at", "created_at", "received_at"]) { const t = text(item[k]); if (!t) continue; const d = new Date(t); if (!Number.isNaN(+d) && d.getUTCFullYear() >= 2000 && +d <= +arrived + 5 * 60_000) return d; }
  return arrived;
}
