/** Reading records from a file: which kinds there are, the fields of each kind, and how columns are recognised. The API and the import page share it. */
import { CLIENT_COLUMNS, guessClientColumns } from "./clients";
import { masterList, PLACE_LISTS } from "./masterData";
import { guessVendorColumns, VENDOR_COLUMNS } from "./vendorDesk";

export const IMPORT_KINDS = ["clients", "vendors", "bids", "master-data"] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];
/** What happens with a record that exists already. Nothing is ever replaced unless a person chose "update". */
export type ImportMode = "skip" | "fill" | "update";
export type ImportChoice = "new" | "fill" | "update" | "skip";
/** new: added. fill: completes or changes a record. person: another contact of a company in the same file. same: nothing new. check: a person has to decide. skip: left out by a person. error: cannot be used. */
export type ImportState = "new" | "fill" | "person" | "same" | "check" | "skip" | "error";

export interface ImportField { key: string; label: string; group: string; required?: boolean; example: string; aliases: string[]; max: number; /** Master Data list behind the field */ list?: string; many?: boolean; hint?: string }
export interface ImportKindDef {
  key: ImportKind; label: string; one: string; many: string; maxRows: number; modes: ImportMode[];
  /** A record that matches one of these is the same one. People can leave rules out for a file. */
  rules: { key: string; label: string }[];
  /** Feature that allows it, and the feature the records themselves need */
  feature: string; needs: string | null;
  text: string;
}
export const MAX_IMPORT_BYTES = 8 * 1024 * 1024;
export const IMPORTS: Record<ImportKind, ImportKindDef> = {
  clients: { key: "clients", label: "Clients", one: "client", many: "clients", maxRows: 5000, modes: ["fill", "skip"], feature: "client_import", needs: "clients", text: "Companies with their contacts, places and terms",
    rules: [{ key: "website", label: "Same website" }, { key: "tax", label: "Same tax ID" }, { key: "registration", label: "Same registration number" }, { key: "name", label: "Same name" }] },
  vendors: { key: "vendors", label: "Vendors", one: "vendor", many: "vendors", maxRows: 10_000, modes: ["skip", "fill", "update"], feature: "vendor_import", needs: "vendors", text: "Suppliers with coverage, methods, contacts and terms",
    rules: [{ key: "code", label: "Same Vendor ID" }, { key: "email", label: "Same email" }, { key: "website", label: "Same website" }, { key: "tax", label: "Same tax ID" }, { key: "registration", label: "Same registration number" }, { key: "name", label: "Same name" }] },
  bids: { key: "bids", label: "Bids", one: "bid", many: "bids", maxRows: 1000, modes: ["skip"], feature: "bid_import", needs: "rfqs", text: "Requests with client, countries, dates and study details",
    rules: [{ key: "similar", label: "Similar title, client, countries, sample and deadline" }] },
  "master-data": { key: "master-data", label: "Master Data", one: "entry", many: "entries", maxRows: 10_000, modes: ["skip", "fill"], feature: "master_import", needs: "master_data", text: "Entries for the lists behind every dropdown",
    rules: [{ key: "name", label: "Same name" }] },
};
export const isImportKind = (k: string): k is ImportKind => (IMPORT_KINDS as readonly string[]).includes(k);

const CLIENT_LISTS: Record<string, string> = { industry: "industries", clientCategory: "businessCategories", entityType: "companyTypes", companySize: "companySizes", paymentTerms: "paymentTerms", department: "departments", designation: "designations", state: "states", city: "cities", timeZone: "timeZones", country: "countries" };
const VENDOR_META: Record<string, { group: string; list?: string; max: number }> = {
  code: { group: "Company", max: 40 }, name: { group: "Company", max: 200 }, services: { group: "Company", list: "vendorTypes", max: 1000 }, website: { group: "Company", max: 300 }, taxId: { group: "Company", max: 80 }, registrationNo: { group: "Company", max: 80 },
  contactName: { group: "Contact", max: 120 }, email: { group: "Contact", max: 200 }, phone: { group: "Contact", max: 40 },
  country: { group: "Place", list: "countries", max: 100 }, state: { group: "Place", list: "states", max: 200 }, city: { group: "Place", list: "cities", max: 200 }, registeredAddress: { group: "Place", max: 1000 },
  countriesCovered: { group: "Capabilities", list: "countries", max: 5000 }, methodologies: { group: "Capabilities", list: "methodologies", max: 5000 }, specializations: { group: "Capabilities", list: "industries", max: 5000 }, audiences: { group: "Capabilities", max: 100 }, panelSize: { group: "Capabilities", max: 20 }, sampleCapabilities: { group: "Capabilities", max: 2000 },
  preferredChannel: { group: "Commercial", max: 40 }, paymentTerms: { group: "Commercial", list: "paymentTerms", max: 200 }, currency: { group: "Commercial", max: 10 }, status: { group: "Commercial", max: 20 }, priority: { group: "Commercial", max: 20 }, notes: { group: "Commercial", max: 5000 },
};
const VENDOR_HINTS: Record<string, string> = { code: "Leave empty for new vendors. An existing Vendor ID finds that vendor.", audiences: "B2B, B2C, HCP", priority: "1 Strategic, 2 Preferred, 3 Regular, 4 Backup", status: "Active or Inactive", currency: "Three letters, such as USD", preferredChannel: "E-mail, Phone, WhatsApp, Portal or Other", country: "Name or two-letter code", countriesCovered: "Several countries separated by commas" };

const b = (key: string, label: string, group: string, example: string, aliases: string[], max: number, more: Partial<ImportField> = {}): ImportField => ({ key, label, group, example, aliases, max, ...more });
export const BID_IMPORT_FIELDS: ImportField[] = [
  b("title", "Title", "Bid", "Snack usage and attitudes", ["rfq title", "bid title", "project title", "project", "project name", "study name", "subject"], 200, { required: true }),
  b("projectCategory", "Project category", "Bid", "Usage and Attitude", ["category", "type", "project type"], 80, { list: "projectCategories" }),
  b("industry", "Industry", "Bid", "FMCG", ["sector", "vertical"], 400, { list: "industries" }),
  b("priority", "Priority", "Bid", "Medium", ["urgency"], 20, { hint: "Critical, High, Medium or Low" }),
  b("description", "Description", "Bid", "Brand and category habits", ["details", "project description", "remarks", "notes", "brief"], 50_000),
  b("client", "Client", "Client", "Bluepeak Insights Ltd", ["client name", "client company", "company", "company name", "customer"], 200, { hint: "Linked to the client in your list when the name is the same" }),
  b("relationshipOwner", "Business Relationship Owner", "Client", "", ["relationship owner", "poc", "business owner"], 120, { hint: "A person of the Relationship Owner Directory. Empty: the owner of the client" }),
  b("contactName", "Contact person", "Client", "Amelia Hart", ["contact", "contact name"], 120),
  b("contactEmail", "Contact email", "Client", "amelia@bluepeak.example", ["email", "client email", "e mail", "mail"], 200),
  b("contactPhone", "Contact phone", "Client", "+44 20 7946 0123", ["phone", "contact number", "phone number", "mobile"], 40),
  b("countries", "Countries", "Study", "United Kingdom, Germany", ["country", "markets", "geography"], 3000, { list: "countries", many: true, hint: "Several countries separated by commas" }),
  b("sampleSize", "Sample size", "Study", "1000", ["sample", "completes", "n"], 20, { hint: "Whole number for all countries together" }),
  b("methodology", "Methodology", "Study", "Online survey (CAWI)", ["method", "service", "mode"], 500, { list: "methodologies" }),
  b("audience", "Target audience", "Study", "Main grocery shoppers", ["audience", "respondents", "target group"], 2000, { list: "audiences" }),
  b("loi", "LOI (minutes)", "Study", "15", ["loi", "length of interview", "interview length"], 10),
  b("ir", "IR (%)", "Study", "60", ["ir", "incidence", "incidence rate"], 10),
  b("languages", "Languages", "Study", "English, German", ["language"], 300, { list: "languages", many: true }),
  b("timeline", "Fieldwork timeline", "Study", "14 days", ["timeline", "fieldwork", "field time"], 500, { list: "timelines" }),
  b("receivedAt", "Received date", "Dates and budget", "2027-01-15", ["received", "date received", "request date"], 40, { hint: "YYYY-MM-DD" }),
  b("dueAt", "Submission deadline", "Dates and budget", "2027-01-22", ["deadline", "due", "due date", "submission date"], 40, { hint: "YYYY-MM-DD" }),
  b("budget", "Budget", "Dates and budget", "", ["estimated budget", "client budget"], 30),
  b("estimatedValue", "Estimated project value", "Dates and budget", "", ["estimated value", "project value"], 30),
  b("expectedRevenue", "Expected revenue", "Dates and budget", "", ["expected billing", "billing amount"], 30),
  b("currency", "Currency", "Dates and budget", "GBP", ["currency code"], 10, { hint: "Three letters, such as USD" }),
];
function masterFields(list?: string): ImportField[] {
  const one = masterList(list ?? "")?.one ?? "entry", place = PLACE_LISTS.includes(list ?? "");
  const example = masterList(list ?? "")?.defaults[0] ?? (list === "states" ? "Example State" : list === "cities" ? "Example City" : `Example ${one}`);
  return [
    b("value", "Name", "Entry", example, ["value", "entry", "title", one, masterList(list ?? "")?.label ?? "", list ?? "", `${one} name`, "option", "item"], 200, { required: true }),
    ...(place ? [b("country", "Country", "Entry", "India", ["country code", "country name"], 100, { required: true, list: "countries", hint: "Name or two-letter code" })] : []),
    ...(list === "cities" ? [b("state", "State or province", "Entry", "Maharashtra", ["state", "province", "region"], 200, { list: "states" })] : []),
    ...(place ? [b("timeZone", "Time zone", "Entry", "Asia/Kolkata", ["timezone", "tz"], 100, { list: "timeZones" })] : []),
    ...(list === "designations" ? [b("departments", "Departments", "Entry", "Sales", ["department", "dept"], 1000, { list: "departments", many: true, hint: "Several departments separated by commas" })] : []),
    ...(list === "products" ? [b("sku", "SKU", "Entry", "TR-01", ["code", "item code"], 60), b("unit", "Unit", "Entry", "hour", ["uom", "per"], 30), b("price", "Selling price", "Entry", "45", ["price", "rate"], 20), b("currency", "Currency", "Entry", "USD", ["ccy"], 10)] : []),
    ...(place ? [] : [b("note", "Note", "Entry", "", ["notes", "description", "remarks", "comment"], 500)]),
  ];
}
/** The fields a file can fill. Master Data depends on the chosen list. */
export function importFields(kind: ImportKind, list?: string): ImportField[] {
  if (kind === "clients") return CLIENT_COLUMNS.map((c) => ({ ...c, list: CLIENT_LISTS[c.key] }));
  if (kind === "vendors") return VENDOR_COLUMNS.map((c) => ({ key: c.k, label: c.label, required: c.required, example: c.example, aliases: c.also, many: c.many, hint: VENDOR_HINTS[c.k] ?? (c.many ? "Several entries separated by commas" : undefined), ...VENDOR_META[c.k] }));
  return kind === "bids" ? BID_IMPORT_FIELDS : masterFields(list);
}

const headKey = (h: string) => h.toLowerCase().replace(/\(.*?\)/g, " ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
function guess(fields: ImportField[], headers: string[]): Record<string, number> {
  const heads = headers.map(headKey), taken = new Set<number>(), out: Record<string, number> = {};
  const take = (names: (f: ImportField) => string[]) => { for (const f of fields) { if (out[f.key] !== undefined) continue; const want = names(f).map(headKey).filter(Boolean); const i = heads.findIndex((h, n) => !taken.has(n) && !!h && want.includes(h)); if (i >= 0) { out[f.key] = i; taken.add(i); } } };
  take((f) => [f.label, f.key.replace(/([A-Z])/g, " $1")]);
  // Aliases in the order they are written: the first names are the surest.
  for (let n = 0; n < Math.max(...fields.map((f) => f.aliases.length)); n++) take((f) => (f.aliases[n] ? [f.aliases[n]] : []));
  return out;
}
/** Which column of the file belongs to which field. Every column is used once; people can change the result. */
export function guessImportColumns(kind: ImportKind, headers: string[], list?: string): Record<string, number> {
  return kind === "clients" ? guessClientColumns(headers) : kind === "vendors" ? guessVendorColumns(headers) : guess(importFields(kind, list), headers);
}
/** The first row that looks like headings. Files often start with a title or empty rows. */
export function importHeaderRow(kind: ImportKind, rows: string[][], list?: string): number {
  const need = importFields(kind, list).filter((f) => f.required).map((f) => f.key); let best = 0, score = 0;
  for (let i = 0; i < Math.min(rows.length, 15); i++) { const g = guessImportColumns(kind, rows[i] ?? [], list); const n = Object.keys(g).length + need.filter((k) => g[k] !== undefined).length; if (n > score) { score = n; best = i; } }
  return score > 0 ? best : Math.max(0, rows.findIndex((r) => r.filter((c) => c.trim()).length > 1));
}
/** Columns SampBidX adds to a report. They are ignored when the corrected file is read again. */
export const REPORT_COLUMNS = ["SampBidX row", "SampBidX result", "SampBidX explanation"];
/** Text of a cell without control characters. "N/A", "-" and similar mean empty. */
export const cellValue = (v: unknown) => { const s = String(v ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/^'(?=[=+\-@])/, "").trim(); return /^(n\/?a|null|none|-+|–|—)$/i.test(s) ? "" : s; };
export const manyValues = (v: string) => [...new Set(v.split(/[,;|\n]/).map((x) => x.trim()).filter(Boolean))];
