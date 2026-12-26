/** Client and vendor onboarding forms. One definition drives the form, validation and API field mapping. */
export type OnboardingKind = "CLIENT" | "VENDOR";
export type FieldType = "text" | "email" | "tel" | "url" | "number" | "textarea" | "select" | "country" | "currency" | "year";

export interface OnboardingField {
  key: string; label: string; type: FieldType; required?: boolean;
  /** Encrypted at rest and shown only to people with full onboarding access */
  sensitive?: boolean;
  /** Master Data list offered as a dropdown ("countries" for country names). Another value can always be typed. */
  list?: string;
  /** A second list whose entries are offered too */
  also?: string;
  /** Several entries, separated by commas */
  many?: boolean;
  options?: string[]; pattern?: string; patternHint?: string; max?: number;
}
export interface OnboardingSection { key: string; title: string; fields: OnboardingField[] }
export interface OnboardingDocType { key: string; label: string; required?: boolean }

const GSTIN = { pattern: "^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$", patternHint: "15 characters, for example 27ABCDE1234F1Z5" };
const PAN = { pattern: "^[A-Z]{5}[0-9]{4}[A-Z]$", patternHint: "10 characters, for example ABCDE1234F" };
const CIN = { pattern: "^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$", patternHint: "21 characters, for example U72900MH2015PTC123456" };
const PIN = { pattern: "^[A-Za-z0-9 -]{3,10}$", patternHint: "Postal or PIN code" };
const PHONE = { pattern: "^\\+?[0-9 ()-]{7,20}$", patternHint: "Digits with an optional + country code" };

export const CLIENT_FORM: OnboardingSection[] = [
  { key: "company", title: "Company information", fields: [
    { key: "companyName", label: "Company name", type: "text", required: true, max: 200 },
    { key: "companyType", label: "Company type", type: "text", required: true, list: "companyTypes" },
    { key: "industry", label: "Industry", type: "text", required: true, list: "industries" },
    { key: "businessCategory", label: "Business category", type: "text", list: "businessCategories" },
    { key: "companySize", label: "Company size", type: "text", list: "companySizes" },
    { key: "website", label: "Company website", type: "url" },
    { key: "yearEstablished", label: "Year of establishment", type: "year" },
    { key: "registrationNumber", label: "Company registration number", type: "text" },
    { key: "gstin", label: "GSTIN", type: "text", sensitive: true, ...GSTIN },
    { key: "pan", label: "PAN", type: "text", sensitive: true, ...PAN },
    { key: "cin", label: "CIN (where applicable)", type: "text", sensitive: true, ...CIN },
    { key: "registeredAddress", label: "Registered office address", type: "textarea", required: true },
    { key: "billingAddress", label: "Billing address", type: "textarea" },
    { key: "country", label: "Country", type: "country", required: true },
    { key: "state", label: "State", type: "text", list: "states" },
    { key: "city", label: "City", type: "text", required: true, list: "cities" },
    { key: "pinCode", label: "PIN code", type: "text", ...PIN },
    { key: "timeZone", label: "Time zone", type: "text", list: "timeZones" },
  ] },
  { key: "contact", title: "Primary contact", fields: [
    { key: "contactName", label: "Contact person's name", type: "text", required: true },
    { key: "department", label: "Department", type: "text", list: "departments" },
    { key: "designation", label: "Designation", type: "text", list: "designations" },
    { key: "officialEmail", label: "Official email", type: "email", required: true },
    { key: "mobile", label: "Mobile number", type: "tel", required: true, ...PHONE },
    { key: "alternatePhone", label: "Alternate contact number", type: "tel", ...PHONE },
  ] },
  { key: "commercial", title: "Commercial information", fields: [
    { key: "paymentTerms", label: "Payment terms", type: "text", list: "paymentTerms" },
    { key: "currency", label: "Preferred currency", type: "currency", required: true },
    { key: "billingRequirements", label: "Billing requirements", type: "textarea" },
    { key: "contractRequirements", label: "Contract requirements", type: "textarea" },
    { key: "taxInformation", label: "Tax information", type: "textarea", sensitive: true },
  ] },
  { key: "business", title: "Business information", fields: [
    { key: "servicesRequired", label: "Services required", type: "text", required: true, list: "products", also: "methodologies", many: true, max: 5000 },
    { key: "businessRequirements", label: "Business requirements", type: "textarea" },
    { key: "areasOfOperation", label: "Areas of operation", type: "text", list: "countries", many: true, max: 5000 },
    { key: "engagementType", label: "Expected engagement type", type: "text", list: "engagementTypes" },
    { key: "estimatedVolume", label: "Estimated business volume", type: "text" },
    { key: "remarks", label: "Additional remarks", type: "textarea" },
  ] },
];
export const CLIENT_DOCS: OnboardingDocType[] = [
  { key: "registration_certificate", label: "Company registration certificate" }, { key: "gst_certificate", label: "GST certificate" },
  { key: "pan_document", label: "PAN document" }, { key: "company_profile", label: "Company profile" },
  { key: "agreements", label: "Relevant agreements" }, { key: "other", label: "Other supporting documents" },
];

export const VENDOR_FORM: OnboardingSection[] = [
  { key: "company", title: "Vendor company information", fields: [
    { key: "companyName", label: "Vendor company name", type: "text", required: true, max: 200 },
    { key: "vendorType", label: "Vendor type", type: "text", required: true, list: "vendorTypes" },
    { key: "businessCategory", label: "Business category", type: "text", required: true, list: "businessCategories" },
    { key: "industry", label: "Industry", type: "text", list: "industries" },
    { key: "companySize", label: "Company size", type: "text", list: "companySizes" },
    { key: "website", label: "Company website", type: "url" },
    { key: "registrationNumber", label: "Registration number", type: "text" },
    { key: "gstin", label: "GSTIN", type: "text", sensitive: true, ...GSTIN },
    { key: "pan", label: "PAN", type: "text", sensitive: true, ...PAN },
    { key: "registeredAddress", label: "Registered address", type: "textarea", required: true },
    { key: "operatingAddress", label: "Operating address", type: "textarea" },
    { key: "country", label: "Country", type: "country", required: true },
    { key: "state", label: "State", type: "text", list: "states" },
    { key: "city", label: "City", type: "text", required: true, list: "cities" },
    { key: "pinCode", label: "PIN code", type: "text", ...PIN },
    { key: "timeZone", label: "Time zone", type: "text", list: "timeZones" },
  ] },
  { key: "contact", title: "Contact information", fields: [
    { key: "contactName", label: "Primary contact name", type: "text", required: true },
    { key: "department", label: "Department", type: "text", list: "departments" },
    { key: "designation", label: "Designation", type: "text", list: "designations" },
    { key: "officialEmail", label: "Official email", type: "email", required: true },
    { key: "mobile", label: "Mobile number", type: "tel", required: true, ...PHONE },
    { key: "alternateContact", label: "Alternate contact details", type: "text" },
  ] },
  { key: "service", title: "Service information", fields: [
    { key: "servicesOffered", label: "Services offered", type: "text", required: true, list: "products", also: "methodologies", many: true, max: 5000 },
    { key: "productCategories", label: "Product categories", type: "text", list: "products", many: true, max: 5000 },
    { key: "technicalCapabilities", label: "Technical capabilities", type: "textarea" },
    { key: "geographicalCoverage", label: "Geographical coverage (countries)", type: "text", required: true, list: "countries", many: true, max: 5000 },
    { key: "previousExperience", label: "Previous experience", type: "textarea" },
    { key: "majorClients", label: "Major clients", type: "text" },
    { key: "relevantProjects", label: "Relevant projects", type: "textarea" },
    { key: "availableResources", label: "Available resources", type: "text" },
  ] },
  { key: "commercial", title: "Commercial information", fields: [
    { key: "pricingStructure", label: "Pricing structure", type: "textarea" },
    { key: "currency", label: "Preferred currency", type: "currency", required: true },
    { key: "paymentTerms", label: "Payment terms", type: "text", list: "paymentTerms" },
    { key: "bankAccountName", label: "Bank account holder name", type: "text", sensitive: true },
    { key: "bankName", label: "Bank name", type: "text", sensitive: true },
    { key: "bankAccountNumber", label: "Bank account number", type: "text", sensitive: true, pattern: "^[0-9A-Za-z]{6,34}$", patternHint: "6 to 34 letters or digits (IBAN accepted)" },
    { key: "bankIfscSwift", label: "IFSC / SWIFT code", type: "text", sensitive: true, pattern: "^[A-Za-z0-9]{8,11}$", patternHint: "8 to 11 letters or digits" },
    { key: "bankBranch", label: "Branch", type: "text", sensitive: true },
    { key: "invoiceRequirements", label: "Invoice requirements", type: "textarea" },
  ] },
];
export const VENDOR_DOCS: OnboardingDocType[] = [
  { key: "gst_certificate", label: "GST certificate" }, { key: "pan_document", label: "PAN document" },
  { key: "registration_certificate", label: "Company registration certificate" }, { key: "bank_proof", label: "Bank proof (cancelled cheque or letter)" },
  { key: "certifications", label: "Certifications" }, { key: "experience_documents", label: "Experience documents" }, { key: "other", label: "Other relevant attachments" },
];

export const onboardingForm = (kind: OnboardingKind) => (kind === "CLIENT" ? CLIENT_FORM : VENDOR_FORM);
export const onboardingDocs = (kind: OnboardingKind) => (kind === "CLIENT" ? CLIENT_DOCS : VENDOR_DOCS);
export const onboardingFields = (kind: OnboardingKind) => onboardingForm(kind).flatMap((s) => s.fields);

export interface OnboardingCheck { ok: boolean; errors: { path: string; message: string }[]; clean: Record<string, string> }

/** Validates a submission. Drafts only need a company name; submissions need every required field. */
export function validateOnboarding(kind: OnboardingKind, data: Record<string, unknown>, mode: "draft" | "submit"): OnboardingCheck {
  const errors: { path: string; message: string }[] = [];
  const clean: Record<string, string> = {};
  for (const f of onboardingFields(kind)) {
    const raw = data[f.key];
    const v = raw === undefined || raw === null ? "" : String(raw).trim();
    if (!v) {
      if ((mode === "submit" && f.required) || f.key === "companyName") errors.push({ path: f.key, message: `${f.label} is required` });
      continue;
    }
    const max = f.max ?? (f.type === "textarea" ? 5000 : 300);
    if (v.length > max) { errors.push({ path: f.key, message: `${f.label} is too long` }); continue; }
    const val = ["gstin", "pan", "cin", "bankIfscSwift"].includes(f.key) ? v.toUpperCase().replace(/\s/g, "") : f.type === "email" ? v.toLowerCase() : v;
    if (f.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)) errors.push({ path: f.key, message: "Enter a valid email" });
    else if (f.type === "url" && !/^https?:\/\/[^\s]+\.[^\s]+$/.test(val)) errors.push({ path: f.key, message: "Enter a full web address starting with https://" });
    else if (f.type === "year" && (!/^\d{4}$/.test(val) || Number(val) < 1800 || Number(val) > new Date().getFullYear())) errors.push({ path: f.key, message: "Enter a valid year" });
    else if (f.type === "country" && !/^[A-Z]{2}$/.test(val.toUpperCase())) errors.push({ path: f.key, message: "Choose a country" });
    else if (f.type === "currency" && !/^[A-Z]{3}$/.test(val.toUpperCase())) errors.push({ path: f.key, message: "Choose a currency" });
    else if (f.type === "select" && f.options && !f.options.includes(val)) errors.push({ path: f.key, message: "Choose one of the options" });
    else if (f.pattern && !new RegExp(f.pattern).test(val)) errors.push({ path: f.key, message: f.patternHint ?? "Invalid format" });
    else clean[f.key] = f.type === "country" || f.type === "currency" ? val.toUpperCase() : val;
  }
  return { ok: errors.length === 0, errors, clean };
}

/** Splits clean data into the readable part and the part that must be encrypted. */
export function splitSensitive(kind: OnboardingKind, clean: Record<string, string>) {
  const sens = new Set(onboardingFields(kind).filter((f) => f.sensitive).map((f) => f.key));
  const open: Record<string, string> = {};
  const secret: Record<string, string> = {};
  for (const [k, v] of Object.entries(clean)) (sens.has(k) ? secret : open)[k] = v;
  return { open, secret };
}

export function maskValue(v: string) {
  return v.length <= 4 ? "••••" : `${"•".repeat(Math.min(8, v.length - 4))}${v.slice(-4)}`;
}
