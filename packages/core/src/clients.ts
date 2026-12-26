/** The one client list: where clients come from, how a second copy is recognised, and how a file is read. */
import { COUNTRIES } from "./countries";
import type { ContactCategory } from "./contacts";
import { normDomain, toCountryCode } from "./onboardingHub";

export type ClientSource = "SAMPFORCE" | "IMPORT" | "FORM" | "MANUAL" | "BID";
export const CLIENT_SOURCES: { key: ClientSource; label: string; hint: string }[] = [
  { key: "SAMPFORCE", label: "SampForce", hint: "Received through the SampForce connection" },
  { key: "IMPORT", label: "File import", hint: "Read from an Excel or CSV file" },
  { key: "FORM", label: "Client form", hint: "Filled in by the client and approved by your team" },
  { key: "MANUAL", label: "Added by hand", hint: "Entered by somebody in your organisation" },
  { key: "BID", label: "Added on a bid", hint: "Created while a bid was written" },
];
export const clientSourceLabel = (k: string) => CLIENT_SOURCES.find((s) => s.key === k)?.label ?? k;

// ------------------------------------------------------------------ recognising the same company

/** Pages on these sites belong to many companies, so the address says nothing about which one it is. */
const SHARED_SITES = new Set(["linkedin.com", "facebook.com", "instagram.com", "x.com", "twitter.com", "youtube.com", "google.com", "sites.google.com", "wixsite.com", "wordpress.com", "blogspot.com", "github.io", "linktr.ee", "in.linkedin.com", "uk.linkedin.com"]);
export const companyDomain = (w?: string | null) => { const d = normDomain(w); return d && !SHARED_SITES.has(d) ? d : null; };

const LEGAL = new Set(["ltd", "limited", "llc", "llp", "inc", "incorporated", "gmbh", "corp", "corporation", "co", "company", "pvt", "private", "plc", "ag", "sa", "sas", "sarl", "srl", "bv", "nv", "pte", "pty", "fze", "fzco", "fzc", "oy", "ab", "as", "aps", "kg", "spa", "kk", "sdn", "bhd"]);
/** "Acme Foods Pvt. Ltd." and "ACME Foods" give the same key. Only legal forms at the end are left out. */
export function companyNameKey(name: string): string {
  const words = name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/&/g, " and ").replace(/(\p{L})\.(?=\p{L}(\.|\b))/gu, "$1").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  while (words.length > 1 && LEGAL.has(words[words.length - 1])) words.pop();
  return words.join("");
}
const numberKey = (v?: string | null) => { const s = (v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, ""); return s.length >= 5 && /\d/.test(s) ? s : null; };

export interface CompanyIdentity { name: string; website?: string | null; taxId?: string | null; registrationNo?: string | null }
export type MatchReason = "website" | "tax" | "registration" | "name";
export const MATCH_REASON: Record<MatchReason, string> = { website: "Same website", tax: "Same tax ID", registration: "Same registration number", name: "Same name" };
/** Keys two records of the same company share, the most certain first. */
export function identityKeys(c: CompanyIdentity): { reason: MatchReason; key: string }[] {
  const out: { reason: MatchReason; key: string }[] = [];
  const d = companyDomain(c.website), t = numberKey(c.taxId), r = numberKey(c.registrationNo), n = companyNameKey(c.name);
  if (d) out.push({ reason: "website", key: `w:${d}` });
  if (t) out.push({ reason: "tax", key: `t:${t}` });
  if (r) out.push({ reason: "registration", key: `r:${r}` });
  if (n.length >= 2) out.push({ reason: "name", key: `n:${n}` });
  return out;
}

// ------------------------------------------------------------------ reading a file

export interface ClientColumn { key: string; label: string; max: number; group: "Company" | "Place" | "Commercial" | "Contact"; required?: boolean; example: string; aliases: string[] }
export const CLIENT_COLUMNS: ClientColumn[] = [
  { key: "name", label: "Company name", max: 200, group: "Company", required: true, example: "Bluepeak Insights Ltd", aliases: ["company", "client", "client name", "customer", "customer name", "account", "account name", "organisation", "organization", "organisation name", "organization name", "business name", "name of company", "company title", "legal name", "name"] },
  { key: "website", label: "Website", max: 300, group: "Company", example: "bluepeak.example", aliases: ["web", "url", "site", "web site", "company website", "domain", "homepage", "website url", "company url"] },
  { key: "type", label: "Relationship", max: 40, group: "Company", example: "Client", aliases: ["type", "relationship type", "client status", "account type", "stage"] },
  { key: "industry", label: "Industry", max: 200, group: "Company", example: "Market Research", aliases: ["sector", "vertical", "industry type", "domain industry"] },
  { key: "clientCategory", label: "Business category", max: 200, group: "Company", example: "B2B", aliases: ["category", "client category", "business type", "customer category"] },
  { key: "entityType", label: "Company type", max: 200, group: "Company", example: "Private Limited Company", aliases: ["entity type", "legal form", "entity", "ownership", "legal entity type"] },
  { key: "companySize", label: "Company size", max: 200, group: "Company", example: "51–200 Employees", aliases: ["size", "employees", "number of employees", "employee count", "headcount", "no of employees"] },
  { key: "clientGroup", label: "Client group", max: 80, group: "Company", example: "", aliases: ["group", "parent company", "parent", "holding"] },
  { key: "country", label: "Country", max: 100, group: "Place", example: "United Kingdom", aliases: ["country name", "country code", "nation", "billing country", "location country"] },
  { key: "state", label: "State or province", max: 200, group: "Place", example: "England", aliases: ["state", "province", "region", "state/province", "billing state", "county"] },
  { key: "city", label: "City", max: 200, group: "Place", example: "London", aliases: ["town", "billing city", "location", "city name"] },
  { key: "timeZone", label: "Time zone", max: 200, group: "Place", example: "Europe/London", aliases: ["timezone", "tz"] },
  { key: "registeredAddress", label: "Registered address", max: 1000, group: "Place", example: "12 Harbour Street, London", aliases: ["address", "company address", "street", "office address", "registered office", "street address"] },
  { key: "billingAddress", label: "Billing address", max: 1000, group: "Place", example: "", aliases: ["invoice address", "billing street"] },
  { key: "currency", label: "Currency", max: 40, group: "Commercial", example: "GBP", aliases: ["currency code", "preferred currency", "billing currency"] },
  { key: "paymentTerms", label: "Payment terms", max: 200, group: "Commercial", example: "Net 30", aliases: ["terms", "payment", "credit period", "credit terms"] },
  { key: "taxId", label: "Tax ID", max: 80, group: "Commercial", example: "", aliases: ["gst", "gstin", "gst number", "gst no", "vat", "vat number", "vat no", "tax number", "tax no", "tin", "ein"] },
  { key: "registrationNo", label: "Registration number", max: 80, group: "Commercial", example: "", aliases: ["company number", "registration no", "reg no", "cin", "company registration number"] },
  { key: "notes", label: "Notes", max: 5000, group: "Commercial", example: "", aliases: ["remarks", "comments", "comment", "description", "note", "remark"] },
  { key: "contactName", label: "Contact person", max: 120, group: "Contact", example: "Amelia Hart", aliases: ["contact", "contact name", "primary contact", "person", "full name", "poc", "point of contact", "contact person name", "spoc"] },
  { key: "contactEmail", label: "Contact email", max: 200, group: "Contact", example: "amelia@bluepeak.example", aliases: ["email", "e mail", "mail", "email address", "email id", "e mail id", "official email", "contact e mail", "mail id", "work email"] },
  { key: "contactPhone", label: "Contact phone", max: 40, group: "Contact", example: "+44 20 7946 0123", aliases: ["phone", "mobile", "telephone", "phone number", "mobile number", "contact number", "contact no", "tel", "cell"] },
  { key: "department", label: "Department", max: 200, group: "Contact", example: "Insights", aliases: ["dept", "contact department", "team"] },
  { key: "designation", label: "Designation", max: 200, group: "Contact", example: "Research Director", aliases: ["job title", "title", "position", "role", "contact designation", "job role"] },
  { key: "contactCategory", label: "Contact type", max: 60, group: "Contact", example: "Primary", aliases: ["contact category", "recipient type", "to or cc"] },
  { key: "altEmail", label: "Alternative email", max: 200, group: "Contact", example: "", aliases: ["alternate email", "second email", "secondary email", "email 2", "other email", "personal email"] },
  { key: "altPhone", label: "Alternative phone", max: 40, group: "Contact", example: "", aliases: ["alternate phone", "second phone", "secondary phone", "phone 2", "other phone", "alternate number", "alternative number"] },
  { key: "whatsapp", label: "WhatsApp", max: 40, group: "Contact", example: "", aliases: ["whatsapp number", "whats app", "whatsapp no"] },
  { key: "contactLocation", label: "Contact location", max: 200, group: "Contact", example: "", aliases: ["contact city", "office location", "contact office"] },
  { key: "contactNotes", label: "Contact notes", max: 2000, group: "Contact", example: "", aliases: ["contact remarks", "notes on contact"] },
];
const CATEGORY_WORDS: Record<string, ContactCategory> = { primary: "PRIMARY", "primary contact": "PRIMARY", main: "PRIMARY", to: "PRIMARY", cc: "CC", "cc contact": "CC", copy: "CC", contact: "CONTACT", additional: "CONTACT", "additional contact": "CONTACT", other: "CONTACT", secondary: "CONTACT", representative: "REPRESENTATIVE", "authorised representative": "REPRESENTATIVE", "authorized representative": "REPRESENTATIVE", signatory: "REPRESENTATIVE" };
const headKey = (h: string) => h.toLowerCase().replace(/\(.*?\)/g, " ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** Which column of the file belongs to which field. Exact names first, so "Name" is the company only when nothing better is there. */
export function guessClientColumns(headers: string[]): Record<string, number> {
  const heads = headers.map(headKey), taken = new Set<number>(), out: Record<string, number> = {};
  const take = (key: string, i: number) => { if (i < 0 || taken.has(i) || out[key] !== undefined) return; out[key] = i; taken.add(i); };
  for (const c of CLIENT_COLUMNS) { const own = [headKey(c.label), ...(c.key === "name" ? [] : [headKey(c.key.replace(/([A-Z])/g, " $1"))])]; take(c.key, heads.findIndex((h, i) => !taken.has(i) && own.includes(h))); }
  const longest = Math.max(...CLIENT_COLUMNS.map((c) => c.aliases.length));
  for (let n = 0; n < longest; n++) for (const c of CLIENT_COLUMNS) if (c.aliases[n]) take(c.key, heads.findIndex((h, i) => !taken.has(i) && h === headKey(c.aliases[n])));
  // "Company" and "Name" side by side: the second one is the person.
  take("contactName", heads.findIndex((h, i) => !taken.has(i) && h === "name"));
  return out;
}
/** The first row that looks like headings. Files often start with a title or empty rows. */
export function headerRow(rows: string[][]): number {
  let best = 0, score = -1;
  for (let i = 0; i < Math.min(rows.length, 15); i++) { const g = guessClientColumns(rows[i] ?? []); const n = Object.keys(g).length + (g.name !== undefined ? 1 : 0); if (n > score) { score = n; best = i; } }
  return score > 0 ? best : Math.max(0, rows.findIndex((r) => r.filter((c) => c.trim()).length > 1));
}

const CURRENCIES = new Set(COUNTRIES.map((c) => c.currency));
/** Only what is certain: a code, or a sign that stands for one currency. A bare "$" is used by many. */
const currencyOf = (v: string) => v.toUpperCase().match(/\b[A-Z]{3}\b/g)?.find((c) => CURRENCIES.has(c)) ?? (/€|\beuros?\b/i.test(v) ? "EUR" : /£/.test(v) ? "GBP" : /₹|\brupees?\b/i.test(v) ? "INR" : /US ?\$|\bus dollars?\b/i.test(v) ? "USD" : null);
const codes = new Map<string, string | null>();
/** Country code from a code or a name; answers are remembered, because files repeat them. */
export const countryOf = (v: string) => { const k = v.toLowerCase(); if (!codes.has(k)) { if (codes.size > 2000) codes.clear(); codes.set(k, toCountryCode(v)); } return codes.get(k) ?? null; };

export type ClientType = "CLIENT" | "PROSPECT" | "PARTNER" | "BOTH";
const TYPES: Record<string, ClientType> = { client: "CLIENT", customer: "CLIENT", active: "CLIENT", "active client": "CLIENT", won: "CLIENT", prospect: "PROSPECT", lead: "PROSPECT", potential: "PROSPECT", opportunity: "PROSPECT", partner: "PARTNER", reseller: "PARTNER", both: "BOTH", "client and vendor": "BOTH", "vendor and client": "BOTH", "client vendor": "BOTH" };
export interface ContactInput { name: string; email: string | null; phone: string | null; designation: string | null; department: string | null; altEmail?: string; altPhone?: string; whatsapp?: string; location?: string; notes?: string; category?: ContactCategory }
export interface ClientRow { company: Record<string, string | null> & { name: string; type: ClientType }; contact: ContactInput | null; /** The row cannot be imported */ errors: string[]; /** Imported, but without this value */ notes: string[]; /** Fields the errors and notes are about */ bad: string[] }

/** One row of the file. A value SampBidX cannot use is left out and named; nothing is guessed. */
export function readClientRow(cells: string[], map: Record<string, number>): ClientRow {
  const errors: string[] = [], notes: string[] = [], bad: string[] = [];
  const v = (k: string) => { const i = map[k]; const s = i === undefined ? "" : String(cells[i] ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim(); return /^(n\/?a|null|none|-+|–|—)$/i.test(s) ? "" : s; };
  const company = { name: v("name").replace(/\s+/g, " "), type: "CLIENT" } as ClientRow["company"];
  for (const c of CLIENT_COLUMNS) { const s = v(c.key); if (s.length > c.max) { bad.push(c.key); errors.push(`${c.label} is longer than ${c.max} characters`); } }
  if (company.name.length < 2) bad.push("name");
  if (!company.name) errors.push("Company name is missing"); else if (company.name.length < 2) errors.push("Company name is too short");
  for (const c of CLIENT_COLUMNS) if (c.group !== "Contact" && !["name", "type", "country", "currency", "website"].includes(c.key)) company[c.key] = v(c.key) || null;
  const type = v("type"); if (type) { const t = TYPES[headKey(type)]; if (t) company.type = t; else { bad.push("type"); notes.push(`Relationship "${type.slice(0, 60)}" is not known, saved as Client`); } }
  const site = v("website"); company.website = null; if (site) { if (normDomain(site)) company.website = site; else { bad.push("website"); notes.push(`Website "${site.slice(0, 60)}" is not a web address, left out`); } }
  const country = v("country"), code = country ? countryOf(country) : null; company.country = code; if (country && !code) { bad.push("country"); notes.push(`Country "${country.slice(0, 60)}" is not known, left out`); }
  const cur = v("currency"), cc = cur ? currencyOf(cur) : null; company.currency = cc; if (cur && !cc) { bad.push("currency"); notes.push(`Currency "${cur.slice(0, 40)}" is not known, saved as USD`); }
  const address = (k: string) => { const mail = v(k).replace(/^mailto:/i, "").toLowerCase(), first = mail.split(/[;,\s]+/).filter(Boolean)[0] ?? ""; return { mail, first, okMail: /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>".]{2,}$/.test(first) }; };
  const { mail, first, okMail } = address("contactEmail"), other = address("altEmail");
  if (mail && !okMail) { bad.push("contactEmail"); notes.push(`Email "${mail.slice(0, 60)}" is not valid, left out`); } else if (first && first !== mail) notes.push(`Only the first email address (${first}) is used`);
  const email = okMail ? first : null, phone = v("contactPhone") || null, person = v("contactName");
  if (other.mail && !other.okMail) { bad.push("altEmail"); notes.push(`Email "${other.mail.slice(0, 60)}" is not valid, left out`); }
  const kind = v("contactCategory"), category = kind ? CATEGORY_WORDS[headKey(kind)] : undefined; if (kind && !category) { bad.push("contactCategory"); notes.push(`Contact type "${kind.slice(0, 60)}" is not known, saved as additional contact`); }
  const more = Object.fromEntries(Object.entries({ altEmail: other.okMail && other.first !== email ? other.first : "", altPhone: v("altPhone"), whatsapp: v("whatsapp"), location: v("contactLocation"), notes: v("contactNotes"), category }).filter(([, x]) => x)) as Partial<ContactInput>;
  const contact = person || email || phone ? { name: person || email || company.name.slice(0, 120), email, phone, designation: v("designation") || null, department: v("department") || null, ...more } : null;
  return { company, contact, errors, notes, bad };
}

/** The same person: the same email, or the same name where one of the two has no email. */
export function sameContact(a: { name: string; email?: string | null; altEmail?: string | null }, b: { name: string; email?: string | null; altEmail?: string | null }) {
  const mails = (c: typeof a) => [c.email, c.altEmail].map((m) => (m ?? "").trim().toLowerCase()).filter(Boolean), of = mails(b);
  if (mails(a).some((m) => of.includes(m))) return true;
  if (a.email && b.email) return false;
  return a.name.trim().toLowerCase() === b.name.trim().toLowerCase();
}

// ------------------------------------------------------------------ keeping what people wrote

const empty = (v: unknown) => v === null || v === undefined || v === "";
const same = (a: unknown, b: unknown) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
/**
 * What an update from another application may change. `last` holds the values it sent before.
 * An empty field is filled, a value nobody touched since follows the application, and a value a person wrote stays.
 */
export function mergeFromSource(now: Record<string, unknown>, incoming: Record<string, unknown>, last: Record<string, unknown>) {
  const set: Record<string, unknown> = {}, kept: string[] = [], values = { ...last };
  for (const [k, v] of Object.entries(incoming)) {
    if (empty(v)) continue;
    values[k] = v;
    if (same(now[k], v)) continue;
    if (empty(now[k]) ? !same(last[k], v) : !empty(last[k]) && same(now[k], last[k])) set[k] = v;
    else if (!same(last[k], v)) kept.push(k);
  }
  return { set, kept, values };
}
