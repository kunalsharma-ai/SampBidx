import type { OnboardingKind } from "./onboarding";
import { countryName, flattenAnswers, KEEP_EXTRA, type Answer, type FieldMap, type HubCategory } from "./onboardingHub";
import { joinPhone } from "./registration";

/**
 * The two Frequent Research onboarding forms (client-onboarding-full.html and vendor-onboarding-full.html), read from their real
 * structure. Each has its own field map. The forms send codes ("b2c", "CATI", "GB"); people see the words the form showed.
 * Nothing is dropped: an answer without a profile field is kept under Additional information, and the original is stored as sent.
 */

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const obj = (v: unknown) => (isObj(v) ? v : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown) => (v === null || v === undefined ? "" : String(v)).trim();

/** What the forms call their own choices */
const LABELS = {
  types: { sample: "Panel and sample provider", fieldwork: "Fieldwork and data collection agency", freelance: "Freelancer or independent professional", tech: "Technology and other services" },
  audiences: { b2c: "Consumers (B2C)", b2b: "Business decision makers (B2B)", hcp: "Healthcare professionals", patient: "Patients and caregivers", youth: "Teens and youth (with parental consent)", it: "IT decision makers" },
  sampleMethods: { CAWI: "Online surveys (CAWI)", CATI: "Telephone (CATI)", CAPI: "Face-to-face (CAPI)", IDI: "In-depth interviews (IDI)", FGD: "Focus groups (FGD)", COMMUNITY: "Online communities" },
  sources: { optin: "Opt-in website recruitment", social: "Social media", affiliate: "Affiliate and partner networks", loyalty: "Loyalty programmes", offline: "Offline and telephone recruitment", river: "River sample", db: "Professional databases" },
  quality: { iso20252: "ISO 20252", iso27001: "ISO 27001", iso9001: "ISO 9001", esomar: "ESOMAR member", msrs: "MRSI, MRS or Insights Association member", dedupe: "Digital fingerprinting and de-duplication", dqc: "Attention and speeder checks", gdpr: "GDPR and DPDP compliant" },
  integration: { redirect: "Redirect links (complete, terminate, quota full)", api: "Sample API", router: "Router or marketplace", s2s: "Server-to-server postback", hashing: "Secure hash or signature on links" },
  fieldMethods: { CATI: "CATI", CAPI: "CAPI or tablet", PAPI: "Pen and paper (PAPI)", F2F: "Door-to-door or street intercept", CLT: "Central location tests (CLT)", HUT: "Home-use tests (HUT)", FGD: "Focus groups", IDI: "In-depth interviews", RECRUIT: "Qualitative recruitment", FACILITY: "Viewing facilities", MYSTERY: "Mystery shopping", ETHNO: "Ethnography and accompanied visits" },
  skills: { moderator: "Qualitative moderator", interviewer: "Interviewer (CATI or CAPI)", recruiter: "Respondent recruiter", translator: "Translator", transcriber: "Transcriber", programmer: "Survey programmer", dp: "Data processing and tabulation", coder: "Open-end coder", analyst: "Research analyst or report writer", designer: "Designer (reports or creative)", developer: "Software developer", marketing: "Digital marketer", accountant: "Accountant or bookkeeper" },
  tech: { saas: "Software and SaaS licences", survey: "Survey and research platforms", it: "IT services and support", cloud: "Cloud and hosting", telecom: "Telecom and dialler", incentives: "Incentives and gift cards", printing: "Printing and stationery", logistics: "Courier and logistics", travel: "Travel and events", consulting: "Consulting and professional services", hr: "Staffing and HR services", other: "Other" },
} as const;
const named = (table: Record<string, string>) => (v: unknown) => list(v).map(text).filter(Boolean).map((x) => table[x] ?? x);
const countries = (v: unknown) => list(v).map(text).filter(Boolean).map(countryName);
/** "research-business-panel" where the form did not send the name of a service */
const fromId = (id: string) => { const s = id.replace(/^(research|digital|tech|technology|staffing|custom)-/, "").replace(/-/g, " "); return s.charAt(0).toUpperCase() + s.slice(1); };

/** field: profile field, "" for Additional information. label: what people read. as: how the value is written. */
interface Rule { field: string; label?: string; as?: (v: unknown, all: Record<string, unknown>) => unknown }
const r = (field: string, label?: string, as?: Rule["as"]): Rule => ({ field, label, as });
const country = (v: unknown) => (text(v) ? countryName(text(v)) : "");
const pre = (word: string) => (v: unknown) => (text(v) ? `${word}: ${text(v)}` : "");

const PERSON = (path: string, field: string, who: string): Record<string, Rule> => ({
  [`${path}.name`]: r(field, `${who} · Name`), [`${path}.designation`]: r(field, `${who} · Designation`), [`${path}.email`]: r(field, `${who} · Email`), [`${path}.phone`]: r(field, `${who} · Phone`),
});
const ADDRESS = (path: string, label: string, fields: [string, string, string, string, string, string]): Record<string, Rule> => Object.fromEntries((["line1", "line2", "city", "state", "postal", "country"] as const).map((k, i) => [`${path}.${k}`, r(fields[i], `${label} · ${["Address line 1", "Address line 2", "City", "State", "Postal code", "Country"][i]}`, k === "country" ? country : undefined)]));
const BILL = "billingAddress";

/** Both forms ask these in the same way. */
const COMMON: Record<string, Rule> = {
  region: r("", "Region of the form", (v) => (v === "IN" ? "India" : v === "INTL" ? "International" : v)), renewalOf: r("", "Renewal of agreement"),
  "poc.id": r("", "Contact at our side · Code"), "poc.custom": r("", "Contact at our side · Entered by hand"), "poc.name": r("", "Contact at our side"),
  "company.legalName": r("companyName", "Legal name"), "company.tradeName": r("brandName", "Trade name"), "company.entityType": r("entityType", "Type of entity"), "company.regNo": r("registrationNumber", "Registration number"),
  "company.incDate": r("incorporatedOn", "Date of incorporation"), "company.years": r("", "Years in business"), "company.employees": r("companySize", "Employees"), "company.website": r("website", "Website"), "company.linkedin": r("linkedin", "LinkedIn page"),
  "company.about": r("description", "About the company"), "company.country": r("", "Country of incorporation", country), "company.industry": r("industry", "Industry"),
  ...ADDRESS("address.registered", "Registered address", ["address1", "address2", "city", "state", "postalCode", "country"]), ...ADDRESS("address.billing", "Billing address", [BILL, BILL, BILL, BILL, BILL, BILL]),
  "address.billingSame": r(BILL, "Billing address", (v) => (v === true ? "Same as the registered address" : "")), "address.phone": r("", "Company phone"), "address.fax": r("", "Fax"), "address.email": r("companyEmail", "Company email"),
  "tax.gstin": r("taxNumber", "GSTIN"), "tax.taxId": r("taxNumber", "Tax ID"), "tax.pan": r("pan", "PAN"), "tax.gstType": r("taxInformation", "GST registration", pre("GST registration")), "tax.tan": r("taxInformation", "TAN", pre("TAN")),
  "tax.msme": r("taxInformation", "MSME registered", pre("MSME registered")), "tax.udyam": r("taxInformation", "Udyam number", pre("Udyam number")), "tax.taxForm": r("taxInformation", "Tax form", pre("Tax form")), "tax.duns": r("", "D-U-N-S number"),
  "contacts.management.0.name": r("contactName", "Main contact · Name"), "contacts.management.0.designation": r("designation", "Main contact · Designation"), "contacts.management.0.email": r("email", "Main contact · Email"), "contacts.management.0.phone": r("phone", "Main contact · Phone"),
  ...PERSON("contacts.management.1", "alternativeContact", "Second contact"), ...PERSON("contacts.finance", "accountsContact", "Accounts contact"), ...PERSON("contacts.signatory", "signatory", "Authorised signatory"),
  "contacts.invoiceEmail": r("invoiceEmail", "Invoice email"), "contacts.signatorySource": r("", "Signatory taken from", (v) => ({ mgmt0: "Main contact", mgmt1: "Second contact", finance: "Accounts contact", other: "Entered separately", custom: "Entered separately" })[text(v)] ?? v),
  "commercial.currency": r("currency", "Currency"), "commercial.effectiveDate": r("contractDetails", "Effective date", pre("Effective from")), "commercial.notes": r("instructions", "Notes"),
  "commercial.paymentTerms": r("paymentTerms", "Payment terms", (v, all) => (text(v) === "custom" ? text(obj(all.commercial).customTerms) || "Custom" : /^\d+$/.test(text(v)) ? `Net ${text(v)}` : v)), "commercial.customTerms": r("", "Custom payment terms"),
  "terms.viewed": r("", "Terms · Read"), "terms.accepted": r("", "Terms · Accepted"), "terms.accuracy": r("", "Terms · Details are correct"), "terms.privacy": r("", "Terms · Privacy notice accepted"),
  "sign.name": r("", "Signed by · Name"), "sign.designation": r("", "Signed by · Designation"), "sign.email": r("", "Signed by · Email"), "sign.place": r("", "Signed by · Place"), "sign.typedName": r("", "Signed by · Typed name"), "sign.consent": r("", "Signed by · Consent to sign electronically"),
};
const CLIENT: Record<string, Rule> = {
  ...COMMON, "company.services": r("servicesRequired", "Services required"), "commercial.poRequired": r("poRequired", "Purchase order required", (v) => (v === "yes" ? "Yes" : v === "no" ? "No" : v)), "commercial.monthlyVolume": r("volumes", "Expected monthly volume"),
  "terms.credit": r("", "Terms · Credit check accepted"),
};
const VENDOR: Record<string, Rule> = {
  ...COMMON, types: r("businessCategory", "Type of vendor", (v) => named(LABELS.types)(v).join(", ")), "terms.conduct": r("", "Terms · Code of conduct accepted"), "commercial.invoiceFrequency": r("contractDetails", "Invoice frequency", pre("Invoices")),
  "caps.sample.countries": r("countriesCovered", "Panel · Countries", countries), "caps.sample.audiences": r("", "Panel · Audiences", named(LABELS.audiences)), "caps.sample.methods": r("servicesOffered", "Panel · Methods", named(LABELS.sampleMethods)), "caps.sample.panelSize": r("capacity", "Panel · Size"),
  "caps.sample.sources": r("", "Panel · Recruitment sources", named(LABELS.sources)), "caps.sample.quality": r("certifications", "Panel · Quality and certifications", named(LABELS.quality)), "caps.sample.integration": r("", "Panel · Integration", named(LABELS.integration)), "caps.sample.esomar37": r("", "Panel · ESOMAR 37 answers"), "caps.sample.notes": r("instructions", "Panel · Notes"),
  "caps.fieldwork.methods": r("servicesOffered", "Fieldwork · Methods", named(LABELS.fieldMethods)), "caps.fieldwork.countries": r("countriesCovered", "Fieldwork · Countries", countries), "caps.fieldwork.cities": r("targetGeography", "Fieldwork · Cities"), "caps.fieldwork.languages": r("", "Fieldwork · Languages"),
  "caps.fieldwork.teamSize": r("capacity", "Fieldwork · Team size"), "caps.fieldwork.catiSeats": r("", "Fieldwork · CATI seats"), "caps.fieldwork.facilities": r("", "Fieldwork · Facilities"), "caps.fieldwork.notes": r("instructions", "Fieldwork · Notes"),
  "caps.freelance.skills": r("servicesOffered", "Freelance · Skills", named(LABELS.skills)), "caps.freelance.languages": r("", "Freelance · Languages"), "caps.freelance.experience": r("", "Freelance · Experience"), "caps.freelance.availability": r("", "Freelance · Availability"),
  "caps.freelance.rate": r("rates", "Freelance · Rate", (v, all) => (text(v) ? [text(obj(all.commercial).currency), text(v), text(obj(obj(all.caps).freelance).rateUnit)].filter(Boolean).join(" ") : "")), "caps.freelance.rateUnit": r("", "Freelance · Rate unit"), "caps.freelance.portfolio": r("", "Freelance · Portfolio"), "caps.freelance.notes": r("instructions", "Freelance · Notes"),
  "caps.tech.categories": r("servicesOffered", "Technology · Categories", named(LABELS.tech)), "caps.tech.description": r("description", "Technology · Description"),
  "commercial.bank.holder": r("bankAccountName", "Bank · Account holder"), "commercial.bank.bankName": r("bankName", "Bank · Name"), "commercial.bank.accountNo": r("bankAccountNumber", "Bank · Account number"), "commercial.bank.accountNo2": r("", "Bank · Account number repeated"), "commercial.bank.accountType": r("", "Bank · Account type"),
  "commercial.bank.ifsc": r("bankIfscSwift", "Bank · IFSC"), "commercial.bank.swift": r("bankIfscSwift", "Bank · SWIFT"), "commercial.bank.iban": r("", "Bank · IBAN"), "commercial.bank.routing": r("", "Bank · Routing number"), "commercial.bank.sortCode": r("", "Bank · Sort code"), "commercial.bank.branch": r("bankBranch", "Bank · Branch"),
};
const RULES: Record<OnboardingKind, Record<string, Rule>> = { CLIENT, VENDOR };

/** Upload fields of the forms and where each belongs */
const DOCS: Record<string, HubCategory> = {
  doc_gst: "TAX", doc_gstdecl: "TAX", doc_pan: "TAX", doc_tax: "TAX", doc_taxform: "TAX", doc_taxreg: "TAX", doc_lowtds: "TAX", doc_trc: "TAX", doc_coi: "REGISTRATION", doc_msme: "REGISTRATION", doc_moa: "REGISTRATION", doc_goodstanding: "REGISTRATION",
  doc_address: "ADDRESS", doc_id: "IDENTITY", doc_auth: "OTHER", doc_profile: "PROFILE", doc_fieldprofile: "PROFILE", doc_cv: "PROFILE", doc_catalogue: "PRESENTATION", doc_panelbook: "PRESENTATION", doc_esomar37: "OTHER", doc_cheque: "OTHER", doc_bank: "OTHER", doc_ratecard: "OTHER", doc_iso: "OTHER",
  logo: "LOGO", signature: "SIGNATURE",
};
export const frDocCategory = (field: string): HubCategory | null => DOCS[field] ?? (/^agreement_/.test(field) ? "AGREEMENT" : null);
export const frDocMap = (fields: (string | null)[]): Record<string, string> => Object.fromEntries(fields.flatMap((f) => { const c = f ? frDocCategory(f) : null; return c ? [[f as string, c]] : []; }));

/** The side a payload of these forms belongs to, or null when it is another kind of submission. */
export function frFormKind(body: unknown): OnboardingKind | null {
  if (!isObj(body) || !isObj(body.company) || typeof body.company.legalName !== "string" || !isObj(body.contacts) || !Array.isArray(body.contacts.management) || !isObj(body.address)) return null;
  return body.kind === "vendor" || Array.isArray(body.types) || isObj(body.caps) ? "VENDOR" : "CLIENT";
}

/** Reads a submission of one of the two forms: readable answers and the field each belongs to. */
export function readFrForm(kind: OnboardingKind, body: Record<string, unknown>): { answers: Answer[]; map: FieldMap } {
  const rules = RULES[kind], map: FieldMap = {}, out: Answer[] = [];
  const add = (path: string, label: string, value: unknown, field: string) => {
    const v = Array.isArray(value) ? value.map(text).filter(Boolean) : typeof value === "boolean" ? (value ? "Yes" : "No") : text(value);
    if (!v.length) return;
    out.push({ path, label, value: v }); map[path] = field || KEEP_EXTRA;
  };
  // The parts that belong together are read together; the parts are then done.
  const done = new Set<string>(["kind", "version"]);
  const names = [...new Set(list(body.agreements).flatMap((a) => list(obj(a).services).map(text)).filter(Boolean))];
  const ids = list(obj(body.company).services).map(text).filter(Boolean);
  // The agreements carry the names of the chosen services. Where one is missing, its code is made readable.
  if (kind === "CLIENT" && ids.length) { add("company.services", "Services required", names.length >= ids.length ? names : ids.map(fromId), "servicesRequired"); done.add("company.services"); }
  const own = (items: unknown, path: string, field: string, label: string) => { const l = list(items).map((x) => text(obj(x).name)).filter(Boolean); if (l.length) add(path, label, l, field); done.add(path); };
  if (kind === "CLIENT") own(obj(body.company).customServices, "company.customServices", "servicesRequired", "Other services required");
  else own(obj(body.caps).custom, "caps.custom", "servicesOffered", "Other services offered");
  list(body.agreements).forEach((x, n) => {
    const a = obj(x);
    add(`agreements.${n}`, `Signed agreement ${n + 1}`, [text(a.title), text(a.code) && `(${text(a.code)})`, text(a.ref), text(a.effective) && `from ${text(a.effective)}`, text(a.expiry) && `to ${text(a.expiry)}`].filter(Boolean).join(" "), "contractDetails");
    // A service that is named only here is still an answer
    if (kind === "VENDOR" || !ids.length) add(`agreements.${n}.services`, `Signed agreement ${n + 1} · Covers`, list(a.services), "");
  });
  done.add("agreements");

  const all = flattenAnswers(body), at = new Map(all.map((a) => [a.path, a]));
  const raw = (path: string) => path.split(".").reduce<unknown>((o, k) => (Array.isArray(o) ? o[Number(k)] : isObj(o) ? o[k] : undefined), body);
  const isDone = (path: string) => { let p = path; for (;;) { if (done.has(p)) return true; const i = p.lastIndexOf("."); if (i < 0) return false; p = p.slice(0, i); } };
  for (const [path, rule] of Object.entries(rules)) {
    if (isDone(path) || !at.has(path)) continue;
    const v = raw(path); let field = rule.field;
    if (path === "address.billingSame" && v !== true) continue;
    // The hidden billing address of a form where both are the same is not the billing address
    if (path.startsWith("address.billing.") && obj(body.address).billingSame === true) { field = ""; }
    // Nobody fills in a signatory of their own when a named contact signs: the person who signed is the signatory
    if (/^sign\.(name|designation|email)$/.test(path) && text(obj(body.contacts).signatorySource) !== "custom") field = "signatory";
    if (path === "company.country" && !text(obj(obj(body.address).registered).country)) field = "country";
    if (path === "commercial.customTerms" && text(obj(body.commercial).paymentTerms) === "custom") { done.add(path); continue; }
    if (path === "commercial.bank.accountNo2" && text(v) === text(obj(obj(body.commercial).bank).accountNo)) { done.add(path); continue; }
    if (path === "caps.freelance.rateUnit" && text(obj(obj(body.caps).freelance).rate)) { done.add(path); continue; }
    if (path === "commercial.bank.iban" && !text(obj(obj(body.commercial).bank).accountNo)) field = "bankAccountNumber";
    let value: unknown = v;
    if (path.endsWith(".phone")) { const code = `${path}Code`; value = joinPhone(text(raw(code)) || null, text(v)); done.add(code); }
    if (rule.as) value = rule.as(value, body);
    add(path, rule.label ?? at.get(path)!.label, value, field);
    done.add(path);
  }
  list(obj(body.contacts).references).forEach((_, n) => {
    const p = `contacts.references.${n}`, phone = text(raw(`${p}.phone`));
    for (const [k, l] of [["company", "Company"], ["person", "Name"], ["email", "Email"]] as const) add(`${p}.${k}`, `Reference ${n + 1} · ${l}`, raw(`${p}.${k}`), "");
    if (phone) add(`${p}.phone`, `Reference ${n + 1} · Phone`, joinPhone(text(raw(`${p}.phoneCode`)) || null, phone), "");
    done.add(p);
  });
  // A code for the country of a phone number that was left empty says nothing
  for (const a of all) if (a.path.endsWith(".phoneCode") && !text(raw(a.path.slice(0, -4)))) done.add(a.path);
  // Everything else the form sent, also questions added to it later
  for (const a of all) if (!isDone(a.path) && !out.some((x) => x.path === a.path)) out.push(a);
  // What the form records about the browser and the moment of signing is kept, never guessed into a field
  for (const a of out) if (!map[a.path] && /^(meta|sign|terms|client|vendor)(\.|$)/.test(a.path)) map[a.path] = KEEP_EXTRA;
  return { answers: out, map };
}

/** The field a path of the forms goes to, for the mapping page. */
export function frField(kind: OnboardingKind, path: string): string | null {
  if (path === "company.customServices") return "servicesRequired";
  if (path === "caps.custom") return "servicesOffered";
  if (/^agreements\.\d+$/.test(path)) return "contractDetails";
  return RULES[kind][path]?.field || null;
}
