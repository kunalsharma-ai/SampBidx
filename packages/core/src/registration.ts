/**
 * Sign-up and account creation rules shared by the API and the web app.
 * Administrators decide which fields are required, optional or hidden; a few
 * fields are always required because an account cannot exist without them.
 */
import { COUNTRIES } from "./countries";

export const SIGNUP_LEVELS = ["super", "admin", "member"] as const;
export type SignupLevel = (typeof SIGNUP_LEVELS)[number];

export type FieldRule = "required" | "optional" | "hidden";
export type FieldGroup = "personal" | "professional" | "account" | "consent";

export interface RegistrationField {
  key: string;
  label: string;
  group: FieldGroup;
  type: "text" | "email" | "tel" | "url" | "country" | "dial" | "select" | "language" | "checkbox" | "textarea";
  /** Fields that every account needs. Administrators cannot hide or relax them. */
  locked?: boolean;
  defaultRule: FieldRule;
  max?: number;
  options?: string[];
}

export const INDUSTRIES = [
  "Market research", "Healthcare and life sciences", "Technology and software", "Financial services", "Manufacturing", "Construction and engineering",
  "Logistics and transport", "Retail and consumer goods", "Energy and utilities", "Telecommunications", "Media and advertising", "Education",
  "Government and public sector", "Professional services", "Hospitality and travel", "Other",
] as const;

export const DEPARTMENTS = ["Sales", "Bid management", "Operations", "Finance", "Procurement", "Project management", "Leadership", "Marketing", "IT", "Other"] as const;

export const BUSINESS_TYPES = ["Private limited company", "Public limited company", "Limited liability partnership", "Partnership", "Sole proprietorship", "Government body", "Non-profit organisation", "Freelancer or consultant", "Other"] as const;

export const REGISTRATION_FIELDS: RegistrationField[] = [
  { key: "firstName", label: "First name", group: "personal", type: "text", locked: true, defaultRule: "required", max: 60 },
  { key: "lastName", label: "Last name", group: "personal", type: "text", locked: true, defaultRule: "required", max: 60 },
  { key: "email", label: "Business email", group: "personal", type: "email", locked: true, defaultRule: "required", max: 254 },
  { key: "dialCode", label: "Country code", group: "personal", type: "dial", defaultRule: "required" },
  { key: "mobile", label: "Mobile number", group: "personal", type: "tel", defaultRule: "required", max: 20 },
  { key: "country", label: "Country", group: "personal", type: "country", defaultRule: "required" },
  { key: "language", label: "Preferred language", group: "personal", type: "language", defaultRule: "optional" },
  { key: "companyName", label: "Company name", group: "professional", type: "text", defaultRule: "required", max: 160 },
  { key: "designation", label: "Designation", group: "professional", type: "text", defaultRule: "optional", max: 80 },
  { key: "department", label: "Department", group: "professional", type: "select", defaultRule: "optional", options: [...DEPARTMENTS] },
  { key: "industry", label: "Industry", group: "professional", type: "select", defaultRule: "required", options: [...INDUSTRIES] },
  { key: "businessType", label: "Business type", group: "professional", type: "select", defaultRule: "optional", options: [...BUSINESS_TYPES] },
  { key: "website", label: "Business website", group: "professional", type: "url", defaultRule: "optional", max: 200 },
  { key: "address", label: "Company address", group: "professional", type: "textarea", defaultRule: "optional", max: 300 },
  { key: "state", label: "State or region", group: "professional", type: "text", defaultRule: "optional", max: 80 },
  { key: "city", label: "City", group: "professional", type: "text", defaultRule: "optional", max: 80 },
  { key: "postalCode", label: "Postal code", group: "professional", type: "text", defaultRule: "optional", max: 20 },
  { key: "username", label: "Username", group: "account", type: "text", defaultRule: "optional", max: 32 },
  { key: "terms", label: "I accept the Terms and Conditions", group: "consent", type: "checkbox", locked: true, defaultRule: "required" },
  { key: "privacy", label: "I accept the Privacy Policy", group: "consent", type: "checkbox", locked: true, defaultRule: "required" },
  { key: "marketing", label: "Send me product news and offers", group: "consent", type: "checkbox", defaultRule: "optional" },
];

export type FieldRules = Record<string, FieldRule>;

/** What a new organisation is asked, where that differs from an invited person. The Console can change each of them. */
export const ORGANISATION_RULES: FieldRules = {
  state: "required", city: "required", businessType: "required", username: "required",
  language: "hidden", designation: "hidden", department: "hidden", address: "hidden", postalCode: "hidden", marketing: "hidden",
};

/** Merges stored rules over the defaults. Locked fields always stay required. */
export function resolveFieldRules(stored?: Partial<Record<string, unknown>> | null, newOrganisation = false): FieldRules {
  const out: FieldRules = {};
  for (const f of REGISTRATION_FIELDS) {
    const v = stored?.[f.key];
    out[f.key] = f.locked ? "required" : v === "required" || v === "optional" || v === "hidden" ? v : (newOrganisation && ORGANISATION_RULES[f.key]) || f.defaultRule;
  }
  return out;
}

/**
 * Only keeps known keys and valid values, so a saved rule set can never relax a locked field. For the platform, rules equal to
 * those of a new organisation are left out, so saving the page does not make them binding for invited people too.
 */
export function sanitizeFieldRules(input: unknown, newOrganisation = false): FieldRules {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const out: FieldRules = {};
  for (const f of REGISTRATION_FIELDS) {
    if (f.locked) continue;
    const v = raw[f.key];
    if (v === "required" || v === "optional" || v === "hidden") { if (!newOrganisation || v !== (ORGANISATION_RULES[f.key] ?? f.defaultRule)) out[f.key] = v; }
  }
  return out;
}

export const USERNAME_RE = /^[a-z0-9](?:[a-z0-9._-]{1,30}[a-z0-9])$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const FREE_MAIL = ["gmail.com", "yahoo.com", "hotmail.com", "outlook.com", "live.com", "aol.com", "icloud.com", "proton.me", "protonmail.com", "gmx.com", "mail.com", "yandex.com"];

export const isFreeMail = (email: string) => FREE_MAIL.includes(email.split("@")[1]?.toLowerCase() ?? "");

export type RegistrationInput = Record<string, string | boolean | undefined>;
export interface FieldProblem { path: string; message: string }

/** Validates sign-up values against the rules. Returns cleaned values and any problems. */
export function checkRegistration(input: RegistrationInput, rules: FieldRules): { values: Record<string, string | boolean>; problems: FieldProblem[] } {
  const values: Record<string, string | boolean> = {};
  const problems: FieldProblem[] = [];
  // One "Full name" field instead of two. A single name is a complete name.
  const whole = typeof input.fullName === "string" ? input.fullName.trim().replace(/\s+/g, " ") : null;
  if (whole !== null) {
    if (whole.length < 2 || whole.length > 120) problems.push({ path: "fullName", message: whole ? "Use 2 to 120 characters" : "Enter your full name" });
    const cut = whole.lastIndexOf(" ");
    values.firstName = (cut > 0 ? whole.slice(0, cut) : whole).slice(0, 60); if (cut > 0) values.lastName = whole.slice(cut + 1, cut + 61);
  }
  for (const f of REGISTRATION_FIELDS) {
    const rule = rules[f.key] ?? f.defaultRule;
    if (rule === "hidden" || (whole !== null && (f.key === "firstName" || f.key === "lastName"))) continue;
    const raw = input[f.key];
    if (f.type === "checkbox") {
      const on = raw === true || raw === "true";
      if (rule === "required" && !on) problems.push({ path: f.key, message: f.key === "terms" || f.key === "privacy" ? "You need to accept this to continue" : "Required" });
      values[f.key] = on;
      continue;
    }
    const v = typeof raw === "string" ? raw.trim() : "";
    if (!v) {
      if (rule === "required") problems.push({ path: f.key, message: `Enter your ${f.label.toLowerCase()}` });
      continue;
    }
    if (f.max && v.length > f.max) { problems.push({ path: f.key, message: `Use at most ${f.max} characters` }); continue; }
    if (f.type === "email" && !EMAIL_RE.test(v)) { problems.push({ path: f.key, message: "Enter a valid email address" }); continue; }
    if (f.type === "tel" && !/^[0-9 ()-]{5,20}$/.test(v)) { problems.push({ path: f.key, message: "Use digits only, without the country code" }); continue; }
    if (f.type === "dial" && !DIAL_CODES.some((d) => d.dial === v)) { problems.push({ path: f.key, message: "Choose a country code" }); continue; }
    if (f.type === "country" && !COUNTRIES.some((c) => c.code === v)) { problems.push({ path: f.key, message: "Choose a country" }); continue; }
    if (f.type === "url" && !/^(https?:\/\/)?[a-z0-9.-]+\.[a-z]{2,}(\/\S*)?$/i.test(v)) { problems.push({ path: f.key, message: "Enter a website such as example.com" }); continue; }
    if (f.type === "select" && f.options && !f.options.includes(v)) { problems.push({ path: f.key, message: "Choose one of the options" }); continue; }
    if (f.key === "username" && !USERNAME_RE.test(v.toLowerCase())) { problems.push({ path: f.key, message: "Use 3 to 32 lowercase letters, numbers, dots, dashes or underscores" }); continue; }
    values[f.key] = f.type === "email" || f.key === "username" ? v.toLowerCase() : v;
  }
  return { values, problems };
}

export const fullName = (v: { firstName?: unknown; lastName?: unknown }) => [v.firstName, v.lastName].filter((x) => typeof x === "string" && x.trim()).join(" ").trim();

/** International dialling codes for the countries SampBidX lists. */
const DIAL: Record<string, string> = {
  US: "+1", CA: "+1", MX: "+52", BR: "+55", AR: "+54", CL: "+56", CO: "+57", PE: "+51", GB: "+44", IE: "+353", DE: "+49", FR: "+33", IT: "+39",
  ES: "+34", PT: "+351", NL: "+31", BE: "+32", LU: "+352", AT: "+43", CH: "+41", SE: "+46", NO: "+47", DK: "+45", FI: "+358", IS: "+354", PL: "+48",
  CZ: "+420", HU: "+36", RO: "+40", GR: "+30", TR: "+90", RU: "+7", UA: "+380", AE: "+971", SA: "+966", QA: "+974", KW: "+965", BH: "+973", OM: "+968",
  EG: "+20", MA: "+212", IL: "+972", JO: "+962", ZA: "+27", NG: "+234", KE: "+254", GH: "+233", IN: "+91", CN: "+86", JP: "+81", KR: "+82", AU: "+61",
  NZ: "+64", SG: "+65", MY: "+60", TH: "+66", ID: "+62", PH: "+63", VN: "+84", HK: "+852", TW: "+886", PK: "+92", BD: "+880", LK: "+94",
  AD: "+376", AF: "+93", AG: "+1", AI: "+1", AL: "+355", AM: "+374", AO: "+244", AQ: "+672", AS: "+1", AW: "+297", AX: "+358", AZ: "+994", BA: "+387", BB: "+1",
  BF: "+226", BG: "+359", BI: "+257", BJ: "+229", BL: "+590", BM: "+1", BN: "+673", BO: "+591", BQ: "+599", BS: "+1", BT: "+975", BW: "+267", BY: "+375", BZ: "+501",
  CC: "+61", CD: "+243", CF: "+236", CG: "+242", CI: "+225", CK: "+682", CM: "+237", CR: "+506", CU: "+53", CV: "+238", CW: "+599", CX: "+61", CY: "+357", DJ: "+253",
  DM: "+1", DO: "+1", DZ: "+213", EC: "+593", EE: "+372", EH: "+212", ER: "+291", ET: "+251", FJ: "+679", FK: "+500", FM: "+691", FO: "+298", GA: "+241", GD: "+1",
  GE: "+995", GF: "+594", GG: "+44", GI: "+350", GL: "+299", GM: "+220", GN: "+224", GP: "+590", GQ: "+240", GS: "+500", GT: "+502", GU: "+1", GW: "+245", GY: "+592",
  HM: "+672", HN: "+504", HR: "+385", HT: "+509", IM: "+44", IO: "+246", IQ: "+964", IR: "+98", JE: "+44", JM: "+1", KG: "+996", KH: "+855", KI: "+686", KM: "+269",
  KN: "+1", KP: "+850", KY: "+1", KZ: "+7", LA: "+856", LB: "+961", LC: "+1", LI: "+423", LR: "+231", LS: "+266", LT: "+370", LV: "+371", LY: "+218", MC: "+377",
  MD: "+373", ME: "+382", MF: "+590", MG: "+261", MH: "+692", MK: "+389", ML: "+223", MM: "+95", MN: "+976", MO: "+853", MP: "+1", MQ: "+596", MR: "+222", MS: "+1",
  MT: "+356", MU: "+230", MV: "+960", MW: "+265", MZ: "+258", NA: "+264", NC: "+687", NE: "+227", NF: "+672", NI: "+505", NP: "+977", NR: "+674", NU: "+683", PA: "+507",
  PF: "+689", PG: "+675", PM: "+508", PN: "+64", PR: "+1", PS: "+970", PW: "+680", PY: "+595", RE: "+262", RS: "+381", RW: "+250", SB: "+677", SC: "+248", SD: "+249",
  SH: "+290", SI: "+386", SJ: "+47", SK: "+421", SL: "+232", SM: "+378", SN: "+221", SO: "+252", SR: "+597", SS: "+211", ST: "+239", SV: "+503", SX: "+1", SY: "+963",
  SZ: "+268", TC: "+1", TD: "+235", TF: "+262", TG: "+228", TJ: "+992", TK: "+690", TL: "+670", TM: "+993", TN: "+216", TO: "+676", TT: "+1", TV: "+688", TZ: "+255",
  UG: "+256", UM: "+1", UY: "+598", UZ: "+998", VA: "+39", VC: "+1", VE: "+58", VG: "+1", VI: "+1", VU: "+678", WF: "+681", WS: "+685", YE: "+967", YT: "+262",
  ZM: "+260", ZW: "+263",
};

export const DIAL_CODES = COUNTRIES.filter((c, i, a) => DIAL[c.code] && a.findIndex((x) => x.code === c.code) === i).map((c) => ({ code: c.code, name: c.name, dial: DIAL[c.code] }));

/**
 * Takes "+91 98765 43210" apart into the country and the rest. Several countries share a code (+1, +7): `prefer` decides between them.
 * `code` is null for a number without a country code, or with one that is not listed; the number is then left as it is.
 */
export function splitPhone(value: string | null | undefined, prefer?: string | null): { code: string | null; dial: string; number: string } {
  const v = (value ?? "").replace(/^\s*00(?=[1-9])/, "+").trimStart(); const digits = /^\+[\d\s().-]*/.exec(v)?.[0].replace(/[^\d]/g, "") ?? "";
  const hit = digits ? DIAL_CODES.filter((c) => digits.startsWith(c.dial.slice(1))) : [];
  if (!hit.length) return { code: null, dial: "", number: v };
  const c = hit.find((x) => x.code === prefer) ?? hit[0]; let left = c.dial.length - 1, i = 1;
  for (; left > 0; i++) if (/\d/.test(v[i])) left--;
  return { code: c.code, dial: c.dial, number: v.slice(i).replace(/^[\s.-]+/, "") };
}
/** One number with its country code, or nothing when no number is entered. */
export function joinPhone(code: string | null, number: string): string {
  const n = number.trimStart(); if (/^(\+|00)/.test(n)) return n.replace(/^00/, "+");
  const dial = DIAL_CODES.find((c) => c.code === code)?.dial; return n && dial ? `${dial} ${n}` : n;
}

/** OTP and sign-in limits. */
export const OTP_LENGTH = 6;
export const OTP_TTL_MINUTES = 10;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_SECONDS = 60;
export const OTP_MAX_PER_HOUR = 5;
export const REMEMBER_ME_DAYS = 30;
