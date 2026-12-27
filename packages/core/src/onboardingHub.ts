import { COUNTRIES } from "./countries";
import type { OnboardingKind } from "./onboarding";

/**
 * Onboarding Hub rules shared by the API and the web app: profile fields, statuses, document categories,
 * how a form's answers map to profile fields, and how possible duplicates are recognised.
 */

export type HubSide = "clients" | "vendors";
export const sideKind = (s: string): OnboardingKind | null => (s === "clients" ? "CLIENT" : s === "vendors" ? "VENDOR" : null);
export const kindSide = (k: OnboardingKind): HubSide => (k === "CLIENT" ? "clients" : "vendors");

// ------------------------------------------------------------------ profile fields

export type HubTab = "company" | "contact" | "business" | "requirements" | "commercial";
export const HUB_TABS: { key: HubTab; label: string }[] = [
  { key: "company", label: "Company" }, { key: "contact", label: "Contact" }, { key: "business", label: "Business" },
  { key: "requirements", label: "Requirements" }, { key: "commercial", label: "Commercial" },
];
export type CombineRule = "first" | "join" | "list";
export interface HubField {
  key: string; tab: HubTab; label: string; rule: CombineRule;
  type?: "text" | "long" | "email" | "url";
  /** Encrypted at rest; people without full access see the last four characters only. */
  sensitive?: boolean;
  /** Only on this side. */
  only?: OnboardingKind;
}
const F = (tab: HubTab, key: string, label: string, rule: CombineRule = "first", o: Partial<HubField> = {}): HubField => ({ tab, key, label, rule, ...o });
const LONG = { type: "long" as const }, SENS = { sensitive: true };

export const HUB_FIELDS: HubField[] = [
  F("company", "companyName", "Company name"),
  F("company", "registeredName", "Registered business name"),
  F("company", "brandName", "Trade or brand name"),
  F("company", "website", "Website", "first", { type: "url" }),
  F("company", "industry", "Industry"),
  F("company", "companySize", "Company size"),
  F("company", "businessCategory", "Business category"),
  F("company", "description", "Business description", "join", LONG),
  F("company", "companyEmail", "General company email", "first", { type: "email" }),

  F("contact", "contactName", "Contact person"),
  F("contact", "designation", "Designation"),
  F("contact", "email", "Business email", "first", { type: "email" }),
  F("contact", "phone", "Phone"),
  F("contact", "department", "Department"),
  F("contact", "alternativeContact", "Alternative contact", "join", LONG),
  F("contact", "accountsContact", "Accounts and finance contact", "join", LONG),
  F("contact", "signatory", "Authorised signatory", "join", LONG),

  F("business", "registrationNumber", "Registration number"),
  F("business", "entityType", "Type of entity"),
  F("business", "incorporatedOn", "Date of incorporation"),
  F("business", "taxNumber", "Tax or GST number", "first", SENS),
  F("business", "pan", "PAN", "first", SENS),
  F("business", "cin", "CIN", "first", SENS),
  F("business", "address1", "Address line 1"),
  F("business", "address2", "Address line 2"),
  F("business", "city", "City"),
  F("business", "state", "State"),
  F("business", "postalCode", "Postal code"),
  F("business", "country", "Country"),
  F("business", "timeZone", "Time zone"),
  F("business", "linkedin", "LinkedIn page", "first", { type: "url" }),
  F("business", "certifications", "Certifications and memberships", "list"),

  F("requirements", "servicesRequired", "Services required", "list", { only: "CLIENT" }),
  F("requirements", "servicesOffered", "Services offered", "list", { only: "VENDOR" }),
  F("requirements", "countriesCovered", "Countries or regions covered", "list"),
  F("requirements", "capacity", "Capacity or panel size"),
  F("requirements", "projectRequirements", "Project requirements", "join", LONG),
  F("requirements", "objectives", "Business objectives", "join", LONG),
  F("requirements", "startDate", "Expected start date"),
  F("requirements", "budget", "Estimated budget"),
  F("requirements", "scope", "Project scope", "join", LONG),
  F("requirements", "targetGeography", "Target geography", "list"),
  F("requirements", "volumes", "Expected volumes"),
  F("requirements", "instructions", "Additional instructions", "join", LONG),

  F("commercial", "rates", "Rates or rate card", "join", LONG),
  F("commercial", "billingAddress", "Billing address", "join", LONG),
  F("commercial", "invoiceEmail", "Invoice email", "first", { type: "email" }),
  F("commercial", "paymentTerms", "Payment terms"),
  F("commercial", "poRequired", "PO required"),
  F("commercial", "currency", "Currency"),
  F("commercial", "contractDetails", "Contract details", "join", LONG),
  F("commercial", "taxInformation", "Tax information", "join", { ...LONG, ...SENS }),
  F("commercial", "bankAccountName", "Bank account holder", "first", { ...SENS, only: "VENDOR" }),
  F("commercial", "bankName", "Bank name", "first", { ...SENS, only: "VENDOR" }),
  F("commercial", "bankAccountNumber", "Bank account number", "first", { ...SENS, only: "VENDOR" }),
  F("commercial", "bankIfscSwift", "IFSC or SWIFT code", "first", { ...SENS, only: "VENDOR" }),
  F("commercial", "bankBranch", "Bank branch", "first", { ...SENS, only: "VENDOR" }),
];
const FIELD = new Map(HUB_FIELDS.map((f) => [f.key, f]));
export const hubField = (key: string) => FIELD.get(key);
export const hubFields = (kind: OnboardingKind) => HUB_FIELDS.filter((f) => !f.only || f.only === kind);

/** SampBidX's own onboarding form and records made before the Hub use these field names. */
export const OWN_FORM_MAP: Record<string, string> = {
  companyName: "companyName", companyType: "entityType", industry: "industry", website: "website", yearEstablished: "incorporatedOn", registrationNumber: "registrationNumber",
  gstin: "taxNumber", pan: "pan", cin: "cin", registeredAddress: "address1", billingAddress: "billingAddress", country: "country", state: "state", city: "city", pinCode: "postalCode",
  contactName: "contactName", companySize: "companySize", businessCategory: "businessCategory", timeZone: "timeZone", designation: "designation", officialEmail: "email", mobile: "phone", alternatePhone: "alternativeContact", alternateContact: "alternativeContact", department: "department",
  paymentTerms: "paymentTerms", currency: "currency", contractRequirements: "contractDetails", taxInformation: "taxInformation",
  servicesRequired: "servicesRequired", businessRequirements: "projectRequirements", areasOfOperation: "targetGeography", estimatedVolume: "volumes", remarks: "instructions",
  servicesOffered: "servicesOffered", geographicalCoverage: "countriesCovered", availableResources: "capacity", pricingStructure: "rates",
  bankAccountName: "bankAccountName", bankName: "bankName", bankAccountNumber: "bankAccountNumber", bankIfscSwift: "bankIfscSwift", bankBranch: "bankBranch",
};

/** Profile fields that offer a Master Data list while they are edited. */
export const HUB_LISTS: Record<string, { list: string; also?: string; many?: boolean }> = {
  industry: { list: "industries" }, companySize: { list: "companySizes" }, businessCategory: { list: "businessCategories" }, entityType: { list: "companyTypes" }, department: { list: "departments" }, designation: { list: "designations" }, paymentTerms: { list: "paymentTerms" }, state: { list: "states" }, city: { list: "cities" }, timeZone: { list: "timeZones" },
  servicesRequired: { list: "products", also: "methodologies", many: true }, servicesOffered: { list: "products", also: "methodologies", many: true }, countriesCovered: { list: "countries", many: true }, targetGeography: { list: "countries", many: true },
};

// ------------------------------------------------------------------ workflow

export const HUB_STATUSES = [
  { key: "NEW", label: "New submission", tone: "accent" }, { key: "UNDER_REVIEW", label: "Under review", tone: "info" },
  { key: "INFO_REQUIRED", label: "Information required", tone: "warn" }, { key: "DOCS_PENDING", label: "Documents pending", tone: "warn" },
  { key: "COMMERCIAL", label: "Commercial discussion", tone: "info" }, { key: "APPROVED", label: "Approved", tone: "ok" },
  { key: "REJECTED", label: "Rejected", tone: "bad" }, { key: "DUPLICATE", label: "Duplicate record", tone: "neutral" }, { key: "ADDED", label: "Added to Clients", tone: "ok" },
] as const;
export type HubStatus = (typeof HUB_STATUSES)[number]["key"];
export const HUB_OPEN_STATUSES: HubStatus[] = ["NEW", "UNDER_REVIEW", "INFO_REQUIRED", "DOCS_PENDING", "COMMERCIAL"];
/** Statuses a person can choose. "Added" is set only by the add step, and is final. */
export const HUB_PICKABLE = HUB_STATUSES.map((s) => s.key).filter((k) => k !== "ADDED");
export const hubStatusLabel = (s: string, kind: OnboardingKind = "CLIENT") =>
  s === "DRAFT" ? "Draft" : s === "ADDED" && kind === "VENDOR" ? "Added to Vendors" : s === "UNDER_REVIEW" && kind === "VENDOR" ? "Under verification" : HUB_STATUSES.find((x) => x.key === s)?.label ?? s;
export const HUB_PRIORITIES = ["LOW", "NORMAL", "HIGH", "URGENT"] as const;
export type HubPriority = (typeof HUB_PRIORITIES)[number];
export const HUB_SOURCES: Record<string, string> = { WEBHOOK: "Connected form", PULL: "Scheduled pull", IMPORT: "JSON import", MANUAL: "Added by hand", INTERNAL: "SampBidX form", LINK: "Shared link", API: "API" };

// ------------------------------------------------------------------ documents

export const HUB_CATEGORIES = [
  { key: "REGISTRATION", label: "Company registration" }, { key: "TAX", label: "GST, PAN or tax" }, { key: "PURCHASE_ORDER", label: "Purchase order" },
  { key: "AGREEMENT", label: "Signed agreement" }, { key: "NDA", label: "NDA" }, { key: "PROFILE", label: "Company profile" }, { key: "PRESENTATION", label: "Business presentation" },
  { key: "BRIEF", label: "Project brief" }, { key: "SOW", label: "Scope of work" }, { key: "IDENTITY", label: "Identity" }, { key: "ADDRESS", label: "Address proof" },
  { key: "SIGNATURE", label: "Signature" }, { key: "LOGO", label: "Logo" }, { key: "OTHER", label: "Other" },
] as const;
export type HubCategory = (typeof HUB_CATEGORIES)[number]["key"];
export const hubCategoryLabel = (k: string) => HUB_CATEGORIES.find((c) => c.key === k)?.label ?? k;
/** Documents a complete record is expected to have. */
export const HUB_KEY_DOCS: HubCategory[] = ["REGISTRATION", "TAX"];

const CATEGORY_RULES: [RegExp, HubCategory][] = [
  [/\bnda\b|non disclosure|confidentiality/, "NDA"],
  [/\bpo\b|purchase order/, "PURCHASE_ORDER"],
  [/\bsow\b|scope of work|statement of work/, "SOW"],
  [/address proof|proof of address|utility bill/, "ADDRESS"],
  [/\bgst|\bpan\b|\btax\b|\bvat\b|\btin\b|\bw 8|\bw 9|\bw8|\bw9/, "TAX"],
  [/incorporation|registration|\bcin\b|company cert|trade licen[cs]e|\bcoi\b/, "REGISTRATION"],
  [/passport|aadhaar|aadhar|identity|\bid (proof|card|document)|driving|\bkyc\b/, "IDENTITY"],
  [/signature|\bsign\b/, "SIGNATURE"],
  [/\blogo\b/, "LOGO"],
  [/agreement|contract|\bmsa\b|signed/, "AGREEMENT"],
  [/presentation|pitch|\bdeck\b/, "PRESENTATION"],
  [/brief|\brfp\b|\brfq\b/, "BRIEF"],
  [/company profile|\bprofile\b|brochure|capabilit/, "PROFILE"],
];
export const words = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[^A-Za-z0-9]+/g, " ").trim().toLowerCase();

/** The form's upload field decides first (own mapping, then its name), then the file name. */
export function categoryFor(field: string | null | undefined, fileName: string, docMap: Record<string, string> = {}): HubCategory {
  if (field && HUB_CATEGORIES.some((c) => c.key === docMap[field])) return docMap[field] as HubCategory;
  for (const text of [words(field ?? ""), words(fileName.replace(/\.[^.]+$/, ""))]) {
    if (!text) continue;
    const hit = CATEGORY_RULES.find(([re]) => re.test(text));
    if (hit) return hit[1];
  }
  return "OTHER";
}

// ------------------------------------------------------------------ reading answers

export interface Answer { path: string; label: string; value: string | string[] }
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const scalar = (v: unknown) => (typeof v === "boolean" ? (v ? "Yes" : "No") : String(v)).trim();
const isScalar = (v: unknown) => ["string", "number", "boolean"].includes(typeof v);
const titleCase = (s: string) => { const w = words(s); return w.charAt(0).toUpperCase() + w.slice(1); };
const LABEL_KEYS = ["label", "question", "title", "name", "key"], VALUE_KEYS = ["value", "answer", "response"];

/** Turns any JSON submission into a flat list of answers. Paths stay the same between submissions of one form. */
export function flattenAnswers(input: unknown): Answer[] {
  const out: Answer[] = [];
  const add = (path: string[], label: string, value: string | string[]) => {
    if (Array.isArray(value) ? value.some((x) => x) : value) out.push({ path: path.join("."), label, value });
  };
  const walk = (v: unknown, path: string[], depth: number) => {
    if (v === null || v === undefined || depth > 12 || out.length > 2000) return;
    const label = path.filter((p) => !/^\d+$/.test(p)).slice(-2).map(titleCase).join(" · ");
    if (isScalar(v)) return add(path, label, scalar(v));
    if (Array.isArray(v)) {
      if (v.every(isScalar)) return add(path, label, v.map(scalar).filter(Boolean));
      // [{ question, answer }] lists: the question names the answer, so its position does not matter
      const pairs = v.every((x) => isObj(x) && VALUE_KEYS.some((k) => k in x) && LABEL_KEYS.some((k) => isScalar(x[k])));
      v.forEach((x, i) => {
        if (pairs) {
          const o = x as Record<string, unknown>;
          const name = scalar(o[["key", "name", ...LABEL_KEYS].find((k) => isScalar(o[k])) as string]);
          const seen = scalar(o[LABEL_KEYS.find((k) => isScalar(o[k])) as string]);
          const val = o[VALUE_KEYS.find((k) => k in o) as string];
          const p = [...path, words(name).replace(/ /g, "_") || String(i)];
          if (isScalar(val)) add(p, seen, scalar(val));
          else if (Array.isArray(val) && val.every(isScalar)) add(p, seen, val.map(scalar).filter(Boolean));
          else walk(val, p, depth + 1);
        } else walk(x, [...path, String(i)], depth + 1);
      });
      return;
    }
    if (isObj(v)) for (const [k, x] of Object.entries(v)) walk(x, [...path, k], depth + 1);
  };
  walk(input, [], 0);
  return out;
}

const LEAF_RULES: [RegExp, string][] = [
  [/linked ?in/, "linkedin"],
  [/invoice e ?mail|billing e ?mail|e ?mail for invoices?/, "invoiceEmail"],
  [/registered (business |company )?name|legal (business |entity |company )?name/, "registeredName"],
  [/(trade|trading|brand) name|^brand$|^dba$/, "brandName"],
  [/^(company|organi[sz]ation|business|vendor|client|agency|firm|supplier)( company)?( name)?$/, "companyName"],
  [/^(company |business |corporate )?(website|web site|web ?address|site url|url|homepage)$/, "website"],
  [/(company|general|organi[sz]ation) e ?mail/, "companyEmail"],
  [/industry|sector/, "industry"],
  [/company size|employees|team size|headcount/, "companySize"],
  [/(business|company) category/, "businessCategory"],
  [/about (the )?company|(business|company) (description|overview)|nature of business/, "description"],
  [/bank (account )?(number|no)\b|^account (number|no)$|\biban\b/, "bankAccountNumber"],
  [/\bifsc\b|\bswift\b|\bbic\b|routing/, "bankIfscSwift"],
  [/account (holder|name)|beneficiary/, "bankAccountName"],
  [/bank name|^bank$/, "bankName"],
  [/bank branch|^branch$/, "bankBranch"],
  [/^pan\b|\bpan (number|no|card)/, "pan"],
  [/^cin\b|corporate identi/, "cin"],
  [/\bgst|\bvat\b|\btin\b|\bein\b|tax (id|number|no|registration)|^tax$/, "taxNumber"],
  [/registration (number|no|id)|company (number|no)$|^reg (no|number)$/, "registrationNumber"],
  [/(type of )?(entity|company|business|organi[sz]ation)( type)?$|constitution|legal (form|structure)/, "entityType"],
  [/incorporat|established|founded|year of/, "incorporatedOn"],
  [/billing address|invoice address/, "billingAddress"],
  [/address (line )?2|^line ?2$|^street ?2$/, "address2"],
  [/(address|registered office)( line)?( ?1)?$|^line ?1$|^street( address)?( ?1)?$/, "address1"],
  [/^(city|town)/, "city"],
  [/^(state|province|county)/, "state"],
  [/time ?zone/, "timeZone"],
  [/postal|post ?code|\bzip\b|pin ?code|^pin$/, "postalCode"],
  [/(countries|regions?|markets?|geograph\w*) (covered|served|of operation)|geographical coverage|^coverage$/, "countriesCovered"],
  [/target (geograph\w*|countries|markets?|regions?)|areas? of operation/, "targetGeography"],
  [/^country/, "country"],
  [/certificat|membership|accreditation/, "certifications"],
  [/services? (required|needed|of interest|interested)|services? you need/, "servicesRequired"],
  [/services? (offered|provided)|capabilit|methodolog/, "servicesOffered"],
  [/^services?$/, "services*"],
  [/panel size|capacity|available resources/, "capacity"],
  [/objective/, "objectives"],
  [/scope/, "scope"],
  [/(project|business) requirements?|^requirements?$/, "projectRequirements"],
  [/start date|expected start|^timeline$/, "startDate"],
  [/budget/, "budget"],
  [/volume/, "volumes"],
  [/instruction|^(notes?|remarks|comments?|message)$|additional (information|info|notes|remarks)/, "instructions"],
  [/payment terms?|credit (period|terms)/, "paymentTerms"],
  [/\bpo (required|needed|mandatory)|purchase order required|require\w* (a )?po\b/, "poRequired"],
  [/currency/, "currency"],
  [/rate card|^rates?$|pricing/, "rates"],
  [/contract (details?|terms?|requirements?|period|duration)/, "contractDetails"],
  [/designation|job title|^title$|position|^role$/, "designation"],
  [/department/, "department"],
  [/(contact|primary|full) (person|name)|^contact$|^name$|^full name$|your name/, "contactName"],
  [/e ?mail/, "email"],
  [/phone|mobile|telephone|\btel\b|whats ?app|contact number/, "phone"],
];

/** Suggests a profile field for an answer, or null to keep it under Additional information. */
export function autoMapField(path: string, label: string, kind: OnboardingKind): string | null {
  const segs = path.split(".").filter((p) => !/^\d+$/.test(p)).map(words);
  const leaf = segs[segs.length - 1] ?? "";
  const ctx = segs.slice(0, -1).join(" ");
  if (/^(ip|user agent|agree\w*|accept\w*|consent\w*|terms|date|signed at|timestamp|submitted at)$/.test(leaf) || /agreement|consent/.test(ctx)) return null;
  const fix = (k: string | null) => (k === "services*" ? (kind === "VENDOR" ? "servicesOffered" : "servicesRequired") : k);
  const inSide = (k: string | null) => { const f = k ? hubField(k) : undefined; return f && (!f.only || f.only === kind) ? k : null; };
  // People other than the main contact are kept together, never spread over the main contact's fields
  const role = (t: string) => (/signator|\bsign\b|signed by/.test(t) ? "signatory" : /alternat|secondary/.test(t) ? "alternativeContact" : /(accounts?|finance|billing|invoice) (contact|person|dept|department|team)|contacts? (accounts?|finance|billing|invoice)/.test(t) ? "accountsContact" : null);
  if (!/invoice e ?mail|billing e ?mail/.test(leaf)) { const r = role(`${ctx} ${leaf}`.trim()); if (r) return r; }
  if (/billing|invoice/.test(ctx)) { if (/e ?mail/.test(leaf)) return "invoiceEmail"; if (/address|line|street|city|state|postal|zip|pin|country/.test(leaf)) return "billingAddress"; }
  if (/bank/.test(ctx) && /^(name|bank)$/.test(leaf)) return inSide("bankName");
  if (/company|organi[sz]ation|business/.test(ctx) && !/contact/.test(ctx)) {
    if (leaf === "name") return "companyName";
    if (/^e ?mail/.test(leaf)) return "companyEmail";
    if (leaf === "type") return "entityType";
    if (leaf === "size") return "companySize";
    if (/^(description|about|overview)$/.test(leaf)) return "description";
  }
  for (const text of [leaf, words(label)]) {
    const hit = LEAF_RULES.find(([re]) => re.test(text));
    if (hit) { const k = inSide(fix(hit[1])); if (k) return k; }
  }
  return null;
}

export type FieldMap = Record<string, string>;
/** Mapping target that keeps an answer under Additional information. */
export const KEEP_EXTRA = "_extra";
export type ProfileValue = string | string[];
export type HubProfile = Record<string, ProfileValue>;

const splitList = (v: string) => v.split(/[,;\n|]+/).map((x) => x.trim()).filter(Boolean);

/** Combines the answers mapped to one field by the field's rule: first filled value, joined text, or a list. */
export function combine(rule: CombineRule, answers: Answer[]): ProfileValue {
  const texts = answers.map((a) => (Array.isArray(a.value) ? a.value.filter(Boolean).join(", ") : a.value)).filter(Boolean);
  if (rule === "first") return texts[0] ?? "";
  if (rule === "join") return [...new Set(texts)].join(answers.length > 1 ? "\n" : "");
  return [...new Set(answers.flatMap((a) => (Array.isArray(a.value) ? a.value.map((x) => x.trim()).filter(Boolean) : splitList(a.value))))].slice(0, 200);
}

export interface MappedAnswers { profile: HubProfile; extra: Answer[]; used: Record<string, string> }
export function mapAnswers(kind: OnboardingKind, answers: Answer[], map: FieldMap = {}, auto = true): MappedAnswers {
  const by = new Map<string, Answer[]>();
  const extra: Answer[] = [], used: Record<string, string> = {};
  for (const a of answers) {
    const own = map[a.path];
    const keep = own === KEEP_EXTRA || !!own?.startsWith(`${KEEP_EXTRA}:`);
    const f = own ? (keep ? undefined : hubField(own)) : auto ? hubField(autoMapField(a.path, a.label, kind) ?? "") : undefined;
    if (!f || (f.only && f.only !== kind)) { extra.push(keep && own!.length > KEEP_EXTRA.length + 1 ? { ...a, label: own!.slice(KEEP_EXTRA.length + 1) } : a); continue; }
    used[a.path] = f.key;
    by.set(f.key, [...(by.get(f.key) ?? []), a]);
  }
  const profile: HubProfile = {};
  for (const [k, list] of by) {
    const rule = hubField(k)!.rule;
    const v = combine(rule, list);
    if (Array.isArray(v) ? v.length : v) profile[k] = v;
    // A second answer for a single-value field is not lost
    if (rule === "first") for (const a of list.slice(1)) if (combine("first", [a]) !== v) extra.push(a);
  }
  return { profile, extra, used };
}

export const asText = (v: ProfileValue | undefined | null) => (Array.isArray(v) ? v.join(", ") : v ?? "");

/** Answers outside the profile that look like tax or bank details are protected in the same way. */
export const looksSensitive = (path: string, label: string) =>
  /\b(gst|gstin|pan|cin|vat|tin|ein|ssn|iban|ifsc|swift|aadhaar|aadhar|passport)\b|\btax\b|\bbank\b|account (number|no)\b/.test(`${words(path)} ${words(label)}`);

// ------------------------------------------------------------------ duplicates

export const normDomain = (w?: string | null) => {
  if (!w) return null;
  const d = w.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").split(/[/?#:]/)[0].replace(/\.$/, "");
  return /^[^\s@]+\.[^\s@]+$/.test(d) ? d : null;
};
export const normCompanyName = (n: string) => n.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "").replace(/(pvtltd|privatelimited|ltd|llc|inc|gmbh|limited|corp|co)$/g, "");

/** Keys that two records of the same company would share. Tax numbers are added by the API as hashes. */
export function duplicateKeys(p: HubProfile, formRef?: string | null): string[] {
  const t = (k: string) => asText(p[k]).trim();
  const out: string[] = [];
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t("email"))) out.push(`email:${t("email").toLowerCase()}`);
  const d = normDomain(t("website"));
  if (d) out.push(`website:${d}`);
  const reg = t("registrationNumber").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (reg.length >= 4) out.push(`registration:${reg}`);
  const n = normCompanyName(t("companyName"));
  if (n.length >= 3) out.push(`name:${n}`);
  if (formRef) out.push(`reference:${formRef.trim().toUpperCase()}`);
  return out;
}
export const DUPLICATE_REASON: Record<string, string> = { email: "Same business email", website: "Same website", registration: "Same registration number", name: "Same company name", reference: "Same form reference", tax: "Same tax number" };
export const duplicateReasons = (a: string[], b: string[]) => [...new Set(a.filter((k) => b.includes(k)).map((k) => k.split(":")[0]))];

// ------------------------------------------------------------------ small helpers

/** English names of every ISO 3166 country. The app's own list covers the countries it has prices for, forms can name any. */
let isoNames: Map<string, string> | undefined;
function allCountries() {
  if (isoNames) return isoNames;
  isoNames = new Map(COUNTRIES.map((c) => [c.code, c.name]));
  const names = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" });
  const skip = new Set(["EU", "EZ", "UN", "XA", "XB", "ZZ", "QO", "AC", "CP", "CQ", "DG", "EA", "IC", "TA"]);
  const letters = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
  for (const a of letters) for (const b of letters) {
    const code = a + b, name = isoNames.has(code) || skip.has(code) ? undefined : names.of(code);
    // Old codes such as UK or BU resolve to a current country's name, which is already listed under its own code
    if (name && Intl.getCanonicalLocales(`und-${code}`)[0] === `und-${code}`) isoNames.set(code, name);
  }
  return isoNames;
}
export const countryName = (code: string) => allCountries().get(code.toUpperCase()) ?? code;
const plain = (s: string) => s.normalize("NFD").toLowerCase().replace(/[^a-z]/g, "");

/** Country code from a code or an English name, or null. */
export function toCountryCode(v: string): string | null {
  const s = v.trim(), all = allCountries();
  if (/^[A-Za-z]{2}$/.test(s) && all.has(s.toUpperCase())) return s.toUpperCase();
  const alias: Record<string, string> = { usa: "US", unitedstatesofamerica: "US", america: "US", uk: "GB", greatbritain: "GB", england: "GB", scotland: "GB", wales: "GB", uae: "AE", turkey: "TR", burma: "MM", ivorycoast: "CI", czechrepublic: "CZ", hongkong: "HK", macau: "MO" };
  const k = plain(s);
  if (!k) return null;
  // The standard name counts too where the app uses another one, for example "Côte d'Ivoire" for Ivory Coast.
  const names = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" });
  return alias[k] ?? [...all].find(([, name]) => plain(name) === k)?.[0] ?? [...all.keys()].find((c) => plain(names.of(c) ?? "") === k) ?? null;
}

/** What a complete record still needs. */
export function missingItems(p: HubProfile, categories: string[]): string[] {
  const out: string[] = [];
  if (!asText(p.companyName)) out.push("Company name");
  if (!asText(p.email)) out.push("Business email");
  for (const c of HUB_KEY_DOCS) if (!categories.includes(c)) out.push(`${hubCategoryLabel(c)} document`);
  return out;
}

/** Reads "a.b.0.c" from parsed JSON. An empty path returns the value itself. */
export function readPath(v: unknown, path: string): unknown {
  return path.split(".").filter(Boolean).reduce<unknown>((o, k) => (o && typeof o === "object" && Object.prototype.hasOwnProperty.call(o, k) ? (o as Record<string, unknown>)[k] : undefined), v);
}

/** Frequent Research references name their side, so a vendor can never land among clients. */
export const referenceSide = (ref?: string | null): OnboardingKind | null => (!ref ? null : /^FR-VEN-/i.test(ref) ? "VENDOR" : /^FR-MSA-/i.test(ref) ? "CLIENT" : null);
