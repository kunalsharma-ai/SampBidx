/** People at a client: what kind of contact they are, who is written to, and the recipients of one bid. */

export const CONTACT_CATEGORIES = [
  { key: "PRIMARY", label: "Primary contact", many: "Primary contacts", text: "Gets quotations and follow-ups", tone: "#4169e1" },
  { key: "CONTACT", label: "Additional contact", many: "Additional contacts", text: "Known to you, chosen when needed", tone: "#0891b2" },
  { key: "CC", label: "CC contact", many: "CC contacts", text: "Gets a copy of every new bid e-mail", tone: "#7c3aed" },
  { key: "REPRESENTATIVE", label: "Authorised representative", many: "Authorised representatives", text: "May decide or sign for the client", tone: "#1e3a8a" },
] as const;
export type ContactCategory = (typeof CONTACT_CATEGORIES)[number]["key"];
export const CONTACT_CATEGORY_KEYS = CONTACT_CATEGORIES.map((c) => c.key) as [ContactCategory, ...ContactCategory[]];
/** Active people one client can have. */
export const MAX_CONTACTS = 100;
/** Addresses on one line of an e-mail, as the mailer accepts them. */
export const MAX_ON_LINE = 20;

/** The category of a contact. Contacts that came from a file, a form or another application carry only the older marks. */
export function contactCategory(c: { category?: string | null; isPrimary?: boolean; defaultCc?: boolean }): ContactCategory {
  if (c.isPrimary) return "PRIMARY";
  const own = CONTACT_CATEGORY_KEYS.find((k) => k === c.category) ?? "CONTACT";
  return own === "CONTACT" && c.defaultCc ? "CC" : own;
}
/** The older marks that belong to a category, for everything that still reads them. */
export const contactMarks = (category: ContactCategory, isPrimary: boolean) => ({ category: isPrimary ? ("PRIMARY" as const) : category, isPrimary, defaultTo: isPrimary, defaultCc: !isPrimary && category === "CC" });

export const mailKey = (v?: string | null) => (v ?? "").trim().toLowerCase();
const ADDRESS = /^(?!\.)(?!.*\.\.)[a-z0-9_'+\-.]*[a-z0-9_+-]@([a-z0-9][a-z0-9-]*\.)+[a-z]{2,}$/i;
/** The addresses in a typed text, apart by comma, semicolon or space, and what is not an address. The same rule as on the server, so nothing accepted here is refused there. */
export function typedAddresses(text: string): { ok: string[]; bad: string[] } {
  const all = [...new Set(text.split(/[,;\s]+/).map(mailKey).filter(Boolean))], fits = (x: string) => x.length <= 200 && ADDRESS.test(x);
  return { ok: all.filter(fits), bad: all.filter((x) => !fits(x)) };
}
/** The contact who already has one of these addresses, as the official or the alternative one. */
export function contactWithMail<T extends { id?: string; email?: string | null; altEmail?: string | null }>(list: readonly T[], mails: (string | null | undefined)[], exceptId?: string): T | undefined {
  const want = new Set(mails.map(mailKey).filter(Boolean));
  return want.size ? list.find((c) => (!exceptId || c.id !== exceptId) && [c.email, c.altEmail].some((m) => m && want.has(mailKey(m)))) : undefined;
}

// ------------------------------------------------------------------ recipients of one bid

export type RecipientLine = "to" | "cc" | "bcc";
/** DIRECTORY: a saved contact of the client. BID_ONLY: a person entered for this bid. TYPED: an address without a person. */
export type RecipientSource = "DIRECTORY" | "BID_ONLY" | "TYPED";
export interface BidRecipientEntry {
  /** Always in small letters, once per bid */
  email: string;
  name: string | null;
  designation: string | null;
  department: string | null;
  phone: string | null;
  notes?: string | null;
  category: ContactCategory | null;
  source: RecipientSource;
  contactId: string | null;
}
export interface RecipientWarning { email: string; code: "INACTIVE" | "DO_NOT_EMAIL" | "NOT_IN_DIRECTORY"; message: string }
/** GET /bids/:id/recipients. `to[0]` is the main recipient; the rest of `to` are the additional ones. */
export interface BidRecipients {
  bidId: string;
  client: { id: string; name: string };
  /** False: nobody chose yet and the lists are a suggestion from the client's directory */
  saved: boolean;
  /** The reader may change the lists */
  editable: boolean;
  to: BidRecipientEntry[];
  cc: BidRecipientEntry[];
  bcc: BidRecipientEntry[];
  /** BCC addresses the reader may not see, because only people who work on the bid see them */
  hiddenBcc: number;
  warnings: RecipientWarning[];
}
export type RecipientLists = Pick<BidRecipients, "to" | "cc" | "bcc">;
export const RECIPIENT_LINES: RecipientLine[] = ["to", "cc", "bcc"];
export const addressesOf = (r: RecipientLists) => ({ to: r.to.map((x) => x.email), cc: r.cc.map((x) => x.email), bcc: r.bcc.map((x) => x.email) });

export interface DirectoryPerson { id: string; name: string; email?: string | null; altEmail?: string | null; designation?: string | null; department?: string | null; phone?: string | null; category?: string | null; isPrimary?: boolean; defaultTo?: boolean; defaultCc?: boolean; status?: string | null }
export const entryOf = (c: DirectoryPerson, email = c.email): BidRecipientEntry => ({ email: mailKey(email), name: c.name, designation: c.designation ?? null, department: c.department ?? null, phone: c.phone ?? null, category: contactCategory(c), source: "DIRECTORY", contactId: c.id });

/**
 * Who a new bid goes to until somebody chooses: the person on the bid, or the default primary contact; CC contacts get a copy.
 * Inactive people are never suggested.
 */
export function suggestRecipients(contacts: readonly DirectoryPerson[], person?: { email?: string | null; name?: string | null; phone?: string | null } | null): RecipientLists {
  const list = contacts.filter((c) => mailKey(c.email) && c.status !== "INACTIVE");
  const asked = mailKey(person?.email), known = asked ? contactWithMail(contacts, [asked]) : undefined;
  const main: BidRecipientEntry[] = asked
    ? [known ? entryOf(known, asked) : { email: asked, name: person?.name || null, designation: null, department: null, phone: person?.phone || null, category: null, source: person?.name ? "BID_ONLY" : "TYPED", contactId: null }]
    : (() => { const marked = list.filter((c) => c.isPrimary || c.defaultTo).sort((a, b) => Number(!!b.isPrimary) - Number(!!a.isPrimary)); return (marked.length ? marked : list.slice(0, 1)).map((c) => entryOf(c)); })();
  const taken = new Set(main.map((x) => x.email));
  return { to: main.slice(0, MAX_ON_LINE), cc: list.filter((c) => contactCategory(c) === "CC" && !taken.has(mailKey(c.email))).slice(0, MAX_ON_LINE).map((c) => entryOf(c)), bcc: [] };
}

/** Puts a person on a line. Somebody is on one line only, so an earlier place is given up. `line` null takes the person off. */
export function placeRecipient(r: RecipientLists, e: BidRecipientEntry, line: RecipientLine | null, first = false): RecipientLists {
  const rest = Object.fromEntries(RECIPIENT_LINES.map((l) => [l, r[l].filter((x) => x.email !== e.email)])) as unknown as RecipientLists;
  if (!line) return rest;
  const at = first ? -1 : r[line].findIndex((x) => x.email === e.email);
  rest[line] = first ? [e, ...rest[line]] : at < 0 ? [...rest[line], e] : r[line].map((x) => (x.email === e.email ? e : x));
  return rest;
}
export const lineOf = (r: RecipientLists, email: string): RecipientLine | null => RECIPIENT_LINES.find((l) => r[l].some((x) => x.email === mailKey(email))) ?? null;

/** The words of a contact history. */
export const CONTACT_FIELD_LABELS: Record<string, string> = {
  name: "Name", designation: "Designation", department: "Department", email: "Official e-mail", altEmail: "Alternative e-mail", phone: "Phone", altPhone: "Alternative phone", whatsapp: "WhatsApp", location: "Location", notes: "Notes", category: "Contact type", isPrimary: "Default primary contact", status: "Status",
};
