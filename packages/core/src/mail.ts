/**
 * Universal e-mail: SMTP provider presets, e-mail templates with {{placeholders}},
 * the organisation e-mail policy and SMTP error classification.
 * Pure functions only; the API and the web app share them.
 */

import { mailButton as btn, mailCode, mailFacts as facts, mailLink, mailNote as note, mailPlainLink as plainLink, mailSmall as small, mailSteps as steps, type MailArt, type MailLook, type MailTone } from "./mailDesign";
import { BUSINESS_TEMPLATES } from "./businessTemplates";
import { FOLLOW_UP_TEMPLATES, type FollowUpStage } from "./followUpTemplates";

// ------------------------------------------------------------------ providers

export type SmtpEncryption = "SSL" | "TLS" | "STARTTLS";
export interface SmtpProviderPreset {
  key: string;
  name: string;
  host: string;
  port: number;
  encryption: SmtpEncryption;
  /** What to put in the username field */
  username: string;
  /** What to put in the password field */
  password: string;
  /** Google or Microsoft sign-in is available (OAuth2) */
  oauth?: "GOOGLE" | "MICROSOFT";
  /** Typical sending limits, shown as a suggestion only. 0: depends on the account. */
  suggestedDailyLimit: number;
  suggestedPerMinute: number;
  /** Delivery event webhooks SampBidX can read for this provider */
  events?: string;
  note: string;
}

export const SMTP_PROVIDERS: SmtpProviderPreset[] = [
  { key: "GMAIL", name: "Gmail / Google Workspace", host: "smtp.gmail.com", port: 587, encryption: "STARTTLS", username: "The full Gmail or Workspace address", password: "A Google app password (2-step verification must be on), or use Sign in with Google", oauth: "GOOGLE", suggestedDailyLimit: 2000, suggestedPerMinute: 60, note: "Google Workspace accounts can send about 2,000 messages a day; free Gmail about 500. Sign in with Google avoids storing a password." },
  { key: "OUTLOOK", name: "Microsoft 365 / Outlook", host: "smtp.office365.com", port: 587, encryption: "STARTTLS", username: "The full mailbox address", password: "The mailbox password (SMTP AUTH must be allowed for the mailbox), or use Sign in with Microsoft", oauth: "MICROSOFT", suggestedDailyLimit: 10000, suggestedPerMinute: 30, note: "Microsoft 365 allows 30 messages a minute and 10,000 recipients a day per mailbox. Microsoft is retiring password sign-in for SMTP: prefer Sign in with Microsoft." },
  { key: "ZOHO", name: "Zoho Mail", host: "smtp.zoho.com", port: 465, encryption: "SSL", username: "The full Zoho address", password: "An application-specific password from Zoho Accounts > Security", suggestedDailyLimit: 0, suggestedPerMinute: 0, note: "Use smtp.zoho.eu or smtp.zoho.in if your account lives in the EU or India data centre. Zoho limits depend on your plan." },
  { key: "SES", name: "Amazon SES", host: "email-smtp.us-east-1.amazonaws.com", port: 587, encryption: "STARTTLS", username: "The SMTP username from the SES console (not your AWS access key)", password: "The SMTP password from the SES console", suggestedDailyLimit: 0, suggestedPerMinute: 0, events: "Amazon SNS notifications (Bounce, Complaint, Delivery) with original headers included", note: "Change the region in the host to match your SES region. New SES accounts are in the sandbox and can only send to verified addresses. Use your account's own sending quota." },
  { key: "SENDGRID", name: "SendGrid", host: "smtp.sendgrid.net", port: 587, encryption: "STARTTLS", username: "apikey (this exact word)", password: "A SendGrid API key with Mail Send permission", suggestedDailyLimit: 0, suggestedPerMinute: 0, events: "Event Webhook (delivered, bounce, dropped, open, click, spamreport)", note: "The sender address or domain must be verified in SendGrid." },
  { key: "BREVO", name: "Brevo", host: "smtp-relay.brevo.com", port: 587, encryption: "STARTTLS", username: "Your Brevo SMTP login", password: "An SMTP key from Brevo > SMTP & API", suggestedDailyLimit: 300, suggestedPerMinute: 0, events: "Transactional webhook (delivered, hard_bounce, soft_bounce, opened, spam)", note: "The free plan sends 300 e-mails a day." },
  { key: "MAILGUN", name: "Mailgun", host: "smtp.mailgun.org", port: 587, encryption: "STARTTLS", username: "The SMTP login of your sending domain, e.g. postmaster@mg.example.com", password: "The SMTP password of that domain", suggestedDailyLimit: 0, suggestedPerMinute: 0, events: "Webhooks (delivered, permanent_fail, temporary_fail, opened, complained)", note: "Use smtp.eu.mailgun.org for EU domains." },
  { key: "CUSTOM", name: "Custom SMTP server", host: "", port: 587, encryption: "STARTTLS", username: "As given by your mail administrator", password: "As given by your mail administrator", suggestedDailyLimit: 0, suggestedPerMinute: 0, note: "Any SMTP server that supports SSL/TLS or STARTTLS. Ask your mail administrator for the host, port and account." },
];
export const SMTP_PROVIDER_KEYS = SMTP_PROVIDERS.map((p) => p.key);
export const providerPreset = (key: string) => SMTP_PROVIDERS.find((p) => p.key === key) ?? SMTP_PROVIDERS[SMTP_PROVIDERS.length - 1];

/** What the encryption field offers. Older settings also know "TLS", which means the same as SSL. */
export const SMTP_ENCRYPTIONS: { key: "SSL" | "STARTTLS"; label: string; hint: string }[] = [
  { key: "SSL", label: "SSL/TLS", hint: "Encrypted from the first byte. Port 465." },
  { key: "STARTTLS", label: "STARTTLS", hint: "Starts plain and switches to encryption before anything is sent. Port 587 (also 25 and 2525)." },
];

/**
 * How to open the connection. Port 465 always expects encryption at once and 587, 25 and 2525 always start plain, so
 * for those ports the port decides. A "TLS on 587" setting would otherwise fail on every attempt ("wrong version number").
 */
export function smtpEncryption(port: number, chosen: string): "SSL" | "STARTTLS" {
  if (port === 465) return "SSL";
  if (port === 587 || port === 25 || port === 2525) return "STARTTLS";
  return chosen === "STARTTLS" ? "STARTTLS" : "SSL";
}

/** Google shows app passwords as four groups of four letters. The spaces are not part of the password. */
export function cleanSmtpPassword(host: string, password: string): string {
  const joined = password.replace(/\s+/g, "");
  return /(^|\.)(gmail|google|googlemail)\.com$/i.test(host.trim()) && /^[a-z]{16}$/i.test(joined) ? joined : password;
}

// ------------------------------------------------------------------ connection statuses

export const SMTP_STATUSES = ["NOT_TESTED", "CONNECTED", "ERROR", "AUTH_FAILED", "DISCONNECTED", "SUSPENDED"] as const;
export type SmtpStatus = (typeof SMTP_STATUSES)[number];
export const SMTP_STATUS_LABEL: Record<string, string> = {
  NOT_TESTED: "Pending verification", CONNECTED: "Connected", ERROR: "Connection failed", AUTH_FAILED: "Authentication failed", DISCONNECTED: "Disconnected", SUSPENDED: "Temporarily suspended",
};

/** How an SMTP failure should be handled. */
export type SmtpFailure = "transient" | "auth" | "permanent";
export function classifySmtpError(e: { code?: string; responseCode?: number; message?: string; command?: string } | null | undefined): SmtpFailure {
  const code = e?.code ?? "";
  const rc = e?.responseCode ?? 0;
  if (code === "ESECRET") return "auth";
  if (code === "EAUTH" || rc === 535 || rc === 534 || rc === 530) return "auth";
  if (rc >= 400 && rc < 500) return "transient";
  // Refused before the recipient was even named (greeting, encryption, sender address): this connection is the problem,
  // not the message, so another connection may well deliver it.
  if (rc >= 500 && (/^(CONN|EHLO|HELO|STARTTLS|MAIL FROM)/i.test(e?.command ?? "") || /SendAsDenied|not allowed to send as|sender address rejected/i.test(e?.message ?? ""))) return "transient";
  if (rc >= 500) return "permanent";
  if (["ECONNECTION", "ETIMEDOUT", "ETIMEOUT", "ESOCKET", "ECONNREFUSED", "ECONNRESET", "EDNS", "ENOTFOUND", "EAI_AGAIN", "EPROTOCOL", "ETLS", "EHOSTUNREACH", "ENETUNREACH"].includes(code)) return "transient";
  if (/certificate|self[- ]signed|CERT_/i.test(e?.message ?? "")) return "transient";
  if (code === "EENVELOPE" || code === "EMESSAGE") return "permanent";
  return "transient";
}

/** Minutes to wait before retry n (1-based). After the last entry the message fails. */
export const RETRY_BACKOFF_MINUTES = [1, 5, 15, 60, 180, 360];
export const MAX_SEND_ATTEMPTS = RETRY_BACKOFF_MINUTES.length + 1;

// ------------------------------------------------------------------ policy

export type EmailMode = "ORG_ONLY" | "PERSONAL" | "CHOOSE";
export const EMAIL_MODES: EmailMode[] = ["ORG_ONLY", "PERSONAL", "CHOOSE"];
export const EMAIL_MODE_LABEL: Record<EmailMode, string> = {
  ORG_ONLY: "Organisation SMTP only",
  PERSONAL: "Own SMTP (organisation SMTP as backup)",
  CHOOSE: "Choose between organisation and own SMTP",
};
export interface EmailFeatureFlags { compose: boolean; schedule: boolean; attachments: boolean; templates: boolean; history: boolean }
export const EMAIL_FEATURE_KEYS: (keyof EmailFeatureFlags)[] = ["compose", "schedule", "attachments", "templates", "history"];
export const EMAIL_FEATURE_LABEL: Record<keyof EmailFeatureFlags, string> = {
  compose: "Send e-mail from SampBidX", schedule: "Schedule e-mail", attachments: "Attach files", templates: "Create own templates", history: "See e-mail history",
};
export const DEFAULT_EMAIL_FEATURES: Record<"admin" | "member", EmailFeatureFlags> = {
  admin: { compose: true, schedule: true, attachments: true, templates: true, history: true },
  member: { compose: true, schedule: true, attachments: true, templates: false, history: true },
};
export function emailFeatures(stored: unknown, level: "super" | "admin" | "member"): EmailFeatureFlags {
  if (level === "super") return { compose: true, schedule: true, attachments: true, templates: true, history: true };
  const s = ((stored ?? {}) as Record<string, Partial<EmailFeatureFlags>>)[level] ?? {};
  const d = DEFAULT_EMAIL_FEATURES[level];
  const out = { ...d };
  for (const k of EMAIL_FEATURE_KEYS) if (typeof s[k] === "boolean") out[k] = s[k] as boolean;
  return out;
}

export interface UserEmailOverride { mode?: "INHERIT" | EmailMode; suspended?: boolean; dailyLimit?: number }

/**
 * The SMTP mode that applies to one person. The platform switch and the plan come first:
 * without them no Admin or Member can use their own SMTP.
 */
export function effectiveEmailMode(o: { level: "super" | "admin" | "member"; policyMode: string; override?: UserEmailOverride | null; personalAllowedByPlatform: boolean }): EmailMode {
  if (o.level === "super") return "ORG_ONLY";
  if (!o.personalAllowedByPlatform) return "ORG_ONLY";
  const m = o.override?.mode && o.override.mode !== "INHERIT" ? o.override.mode : o.policyMode;
  return (EMAIL_MODES as string[]).includes(m) ? (m as EmailMode) : "ORG_ONLY";
}

// ------------------------------------------------------------------ attachments

export const MAIL_ATTACHMENT_EXTENSIONS = ["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "csv", "txt", "jpg", "jpeg", "png", "gif", "webp", "zip"];
export const MAIL_INLINE_IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];
export function attachmentAllowed(name: string, blocked: string[] = []): boolean {
  const ext = (name.split(".").pop() ?? "").toLowerCase();
  return MAIL_ATTACHMENT_EXTENSIONS.includes(ext) && !blocked.map((b) => b.toLowerCase().replace(/^\./, "")).includes(ext);
}

// ------------------------------------------------------------------ placeholders and templates

export type PlaceholderGroup = "organisation" | "recipient" | "bid" | "commercial" | "vendor" | "sender" | "meeting" | "account" | "other";
export const PLACEHOLDER_GROUPS: Record<PlaceholderGroup, string> = { organisation: "Your organisation", recipient: "Recipient", bid: "Bid and project", commercial: "Prices and payment", vendor: "Vendor", sender: "Sender", meeting: "Meetings", account: "Account and security", other: "Other" };
export interface MailPlaceholder { key: string; label: string; sample: string; group?: PlaceholderGroup }
export const MAIL_PLACEHOLDERS: MailPlaceholder[] = [
  { key: "user_name", label: "Recipient's name", sample: "Asha Verma" },
  { key: "new_email", label: "New e-mail address of an account", sample: "asha@example.com" },
  { key: "company_name", label: "Organisation name", sample: "Northwind Research" },
  { key: "workspace_name", label: "Team name", sample: "EMEA Bids" },
  { key: "bid_id", label: "Bid reference", sample: "BID-2026-0142" },
  { key: "bid_title", label: "Bid title", sample: "UK brand tracker wave 3" },
  { key: "bid_status", label: "Bid status", sample: "Submitted" },
  { key: "rfq_id", label: "RFQ reference", sample: "RFQ-2026-0310" },
  { key: "rfq_title", label: "RFQ title", sample: "Consumer panel study, 5 countries" },
  { key: "rfq_status", label: "RFQ status", sample: "In progress" },
  { key: "client_name", label: "Client name", sample: "Orbit Foods" },
  { key: "assigned_manager", label: "Assigned Admin", sample: "Mona Shah" },
  { key: "assigned_by", label: "Assigned by", sample: "Rita Admin" },
  { key: "deadline", label: "Deadline", sample: "24 Dec 2026, 17:00" },
  { key: "decision", label: "Approval decision", sample: "Approved" },
  { key: "decision_note", label: "Decision note", sample: "Margin looks good." },
  { key: "sender_name", label: "Sender's name", sample: "Rita Admin" },
  { key: "message", label: "Message text", sample: "Please review the updated quotation." },
  { key: "link", label: "Link into SampBidX", sample: "https://app.example.com/bids/1" },
  { key: "login_url", label: "Sign-in address", sample: "https://app.example.com/login" },
  { key: "reset_password_url", label: "Password reset link", sample: "https://app.example.com/reset-password?token=…" },
  { key: "verification_code", label: "One-time code", sample: "482913" },
  { key: "expiry_minutes", label: "Code or link lifetime in minutes", sample: "10" },
  { key: "invitation_url", label: "Invitation link", sample: "https://app.example.com/signup?code=…" },
  { key: "invitation_code", label: "Invitation code", sample: "SBX-7KQ2-M9TD-XA4P" },
  { key: "inviter_name", label: "Who sent the invitation", sample: "Rita Admin" },
  { key: "expires_on", label: "Expiry date", sample: "31 Dec 2026, 17:00 UTC" },
  { key: "app_name", label: "Application name", sample: "SampBidX" },
  { key: "role_name", label: "Role", sample: "Admin" },
  { key: "user_email", label: "Registered e-mail address", sample: "asha@northwind.example" },
  { key: "activation_url", label: "Activation link", sample: "https://app.example.com/activate?token=…" },
  { key: "support_contact", label: "Whom to ask for help", sample: "Rita Admin (rita@northwind.example)" },
  { key: "ip_address", label: "Network address", sample: "203.0.113.7" },
  { key: "device", label: "Browser and device", sample: "Chrome on Windows" },
  { key: "sign_in_time", label: "Sign-in time", sample: "21 Dec 2026, 09:14 UTC" },
  { key: "reference", label: "Request reference", sample: "REG-M3K2A9" },
  { key: "username", label: "Username", sample: "asha.verma" },
  { key: "plan_name", label: "Plan", sample: "Free" },
  { key: "workspace_url", label: "Workspace address", sample: "https://app.example.com/w/northwind" },
  { key: "trial_days", label: "Length of the free trial", sample: "15 days" },
  { key: "trial_start", label: "First day of the trial", sample: "26 Dec 2026" },
  { key: "trial_end", label: "Last day of the trial", sample: "10 Jan 2027" },
  { key: "organization_name", label: "Your organisation's name", sample: "Northwind Research", group: "organisation" },
  { key: "organization_logo", label: "Address of your logo", sample: "", group: "organisation" },
  { key: "organization_website", label: "Your website", sample: "https://www.northwind.example", group: "organisation" },
  { key: "organization_address", label: "Your address", sample: "14 Harbour Street, London", group: "organisation" },
  { key: "organization_phone", label: "Your phone number", sample: "+44 20 5550 0142", group: "organisation" },
  { key: "organization_email", label: "Your general e-mail address", sample: "hello@northwind.example", group: "organisation" },
  { key: "recipient_name", label: "Recipient's name", sample: "Asha Verma", group: "recipient" },
  { key: "recipient_email", label: "Recipient's e-mail address", sample: "asha@orbitfoods.example", group: "recipient" },
  { key: "recipient_type", label: "client, vendor or employee (for conditions)", sample: "client", group: "recipient" },
  { key: "vendor_name", label: "Vendor name", sample: "Meridian Fieldwork", group: "vendor" },
  { key: "vendor_reference", label: "Vendor request reference", sample: "VRQ-2026-0088", group: "vendor" },
  { key: "vendor_deadline", label: "Vendor answer needed by", sample: "14 Jan 2027, 17:00 UTC", group: "vendor" },
  { key: "portal_link", label: "Link to the client or vendor portal", sample: "https://app.example.com/portal", group: "vendor" },
  { key: "study_type", label: "Study type", sample: "Quantitative online survey", group: "bid" },
  { key: "country", label: "Country or countries", sample: "United Kingdom, Germany", group: "bid" },
  { key: "sample_size", label: "Sample size", sample: "1,200", group: "bid" },
  { key: "target_audience", label: "Target audience", sample: "Adults 18 to 65, main grocery buyers", group: "bid" },
  { key: "interview_length", label: "Interview length", sample: "15 minutes", group: "bid" },
  { key: "submission_date", label: "Submission date", sample: "12 Jan 2027", group: "bid" },
  { key: "start_date", label: "Start date", sample: "18 Jan 2027", group: "bid" },
  { key: "end_date", label: "End date", sample: "26 Feb 2027", group: "bid" },
  { key: "project_status", label: "Project status", sample: "Fieldwork 60% complete", group: "bid" },
  { key: "assigned_executive", label: "Assigned person", sample: "Dev Kapoor", group: "bid" },
  { key: "quotation_amount", label: "Quotation amount", sample: "USD 24,500", group: "commercial" },
  { key: "previous_amount", label: "Earlier quotation amount", sample: "USD 26,800", group: "commercial" },
  { key: "currency", label: "Currency", sample: "USD", group: "commercial" },
  { key: "valid_until", label: "Quotation valid until", sample: "11 Feb 2027", group: "commercial" },
  { key: "payment_terms", label: "Payment terms", sample: "50% on start, 50% on delivery", group: "commercial" },
  { key: "invoice_number", label: "Invoice number", sample: "INV-2027-0031", group: "commercial" },
  { key: "invoice_amount", label: "Invoice amount", sample: "USD 12,250", group: "commercial" },
  { key: "due_date", label: "Payment due date", sample: "28 Feb 2027", group: "commercial" },
  { key: "payment_date", label: "Payment date", sample: "20 Feb 2027", group: "commercial" },
  { key: "contract_name", label: "Contract or agreement", sample: "Master services agreement 2027", group: "commercial" },
  { key: "meeting_date", label: "Meeting date and time", sample: "15 Jan 2027, 14:00 UTC", group: "meeting" },
  { key: "meeting_link", label: "Meeting link", sample: "https://meet.example.com/orbit", group: "meeting" },
  { key: "meeting_location", label: "Meeting place", sample: "Video call", group: "meeting" },
  { key: "sender_designation", label: "Sender's job title", sample: "Bid Manager", group: "sender" },
  { key: "sender_email", label: "Sender's e-mail address", sample: "rita@northwind.example", group: "sender" },
  { key: "sender_phone", label: "Sender's phone number", sample: "+44 20 5550 0177", group: "sender" },
  { key: "today", label: "Today's date", sample: "12 Jan 2027", group: "other" },
  { key: "period", label: "Period", sample: "January 2027", group: "other" },
  { key: "score", label: "Score or result", sample: "94%", group: "other" },
  { key: "client_contact_name", label: "Client contact's name", sample: "Asha Verma", group: "recipient" },
  { key: "employee_name", label: "Responsible employee's name", sample: "Rita Admin", group: "sender" },
  { key: "employee_email", label: "Responsible employee's e-mail address", sample: "rita@northwind.example", group: "sender" },
  { key: "project_name", label: "Project name", sample: "UK brand tracker wave 3", group: "bid" },
  { key: "original_bid_date", label: "Date the bid was first e-mailed", sample: "12 Jan 2027", group: "bid" },
  { key: "follow_up_number", label: "Number of this follow-up", sample: "2", group: "bid" },
  { key: "previous_email_date", label: "Date of the last e-mail to the client", sample: "14 Jan 2027", group: "bid" },
  { key: "next_follow_up_date", label: "Date of the next follow-up", sample: "19 Jan 2027", group: "bid" },
  { key: "company_logo", label: "Address of your logo", sample: "", group: "organisation" },
  { key: "recipient_company", label: "Recipient's company", sample: "Orbit Foods", group: "recipient" },
  { key: "proposal_link", label: "Link to the proposal", sample: "https://app.example.com/portal", group: "bid" },
  { key: "company_contact_details", label: "Your phone, e-mail and website", sample: "+44 20 5550 0142 | hello@northwind.example", group: "organisation" },
];
const GROUP_OF: Record<string, PlaceholderGroup> = { user_name: "recipient", user_email: "recipient", new_email: "recipient", company_name: "organisation", workspace_name: "organisation", bid_id: "bid", bid_title: "bid", bid_status: "bid", rfq_id: "bid", rfq_title: "bid", rfq_status: "bid", client_name: "bid", assigned_manager: "bid", assigned_by: "bid", deadline: "bid", decision: "bid", decision_note: "bid", sender_name: "sender", message: "other", link: "other" };
for (const p of MAIL_PLACEHOLDERS) p.group ??= GROUP_OF[p.key] ?? "account";
/** Two names for the same thing: whichever has a value fills the other. */
const ALIASES: [string, string][] = [["organization_name", "company_name"], ["recipient_name", "user_name"], ["recipient_email", "user_email"], ["vendor_deadline", "deadline"], ["client_contact_name", "recipient_name"], ["employee_name", "sender_name"], ["employee_email", "sender_email"], ["project_name", "bid_title"], ["company_logo", "organization_logo"], ["proposal_link", "portal_link"]];
export const MAIL_PLACEHOLDER_KEYS = new Set(MAIL_PLACEHOLDERS.map((p) => p.key));

/** Whether an e-mail names the price of a bid. Such an e-mail takes the quotation along. */
export const namesPrice = (...texts: (string | null | undefined)[]) => texts.some((t) => /\{\{\s*(quotation_amount|grand_total|quotation_table)\b/i.test(t ?? ""));
/** {{key}} or {{key|text to use when it is empty}} */
const PH = /\{\{\s*([a-zA-Z0-9_.]+)\s*(?:\|([^{}]*))?\}\}/g;
const IF = /\{\{\s*#if\s+([a-zA-Z0-9_.]+)(?:\s+(is|not)\s+([^{}]*?))?\s*\}\}/;
const IF_ALL = new RegExp(IF.source, "g");
/** {{Client_Name}} and {{client_name}} are the same placeholder. */
const sameCase = (s: string) => s.replace(/(\{\{\s*(?:#if\s+)?)([a-zA-Z0-9_.]+)/g, (all, open: string, k: string) => (!MAIL_PLACEHOLDER_KEYS.has(k) && MAIL_PLACEHOLDER_KEYS.has(k.toLowerCase()) ? open + k.toLowerCase() : all));
/** Every placeholder in the texts, also those inside conditions and those with a fallback. */
export function extractPlaceholders(...parts: (string | null | undefined)[]): string[] {
  const out = new Set<string>();
  for (const raw of parts) { const p = sameCase(raw ?? ""); for (const m of p.matchAll(PH)) if (m[1] !== "else") out.add(m[1]); for (const m of p.matchAll(IF_ALL)) out.add(m[1]); }
  return [...out];
}
type MailVars = Record<string, string | number | null | undefined>;
const filled = (v: unknown) => v !== undefined && v !== null && String(v).trim() !== "";
/** Fills in the second name of values that have two. */
export function withAliases(vars: MailVars): MailVars {
  const out = { ...vars };
  for (const [a, b] of ALIASES) { if (!filled(out[a]) && filled(out[b])) out[a] = out[b]; else if (!filled(out[b]) && filled(out[a])) out[b] = out[a]; }
  return out;
}
/**
 * Conditional content: {{#if client_name}}..{{else}}..{{/if}}, {{#if recipient_type is vendor}}..{{/if}} and "not".
 * Works from the innermost condition outwards. What is left over is a mistake in the template and is reported.
 */
export function resolveConditions(text: string, vars: MailVars): string {
  const inner = new RegExp(`${IF.source}((?:(?!\\{\\{\\s*(?:#if|/if))[\\s\\S])*?)\\{\\{\\s*/if\\s*\\}\\}`);
  let s = text;
  for (let i = 0; i < 2000; i++) {
    const m = inner.exec(s); if (!m) break;
    const [all, key, op, value, body] = m; const v = vars[key]; const same = String(v ?? "").trim().toLowerCase() === (value ?? "").trim().toLowerCase();
    const [yes, no = ""] = body.split(/\{\{\s*else\s*\}\}/);
    s = s.slice(0, m.index) + ((op === "is" ? same : op === "not" ? !same : filled(v)) ? yes : no) + s.slice(m.index + all.length);
  }
  return s;
}
/** Mistakes in placeholders and conditions that would show up in a sent message. */
export function templateProblems(subject: string, html: string, extraKeys: string[] = []): string[] {
  const known = new Set([...MAIL_PLACEHOLDER_KEYS, ...extraKeys]); const out: string[] = [];
  for (const k of extractPlaceholders(subject, html)) if (!known.has(k)) out.push(`{{${k}}} is not a known placeholder`);
  for (const [where, s] of [["The subject", subject], ["The message", html]] as const) {
    const opens = (s.match(IF_ALL) ?? []).length, closes = (s.match(/\{\{\s*\/if\s*\}\}/g) ?? []).length;
    if (opens !== closes) out.push(`${where} has ${opens} condition${opens === 1 ? "" : "s"} but ${closes} closing {{/if}}`);
    const rest = s.replace(IF_ALL, "").replace(/\{\{\s*(?:\/if|else)\s*\}\}/g, "").replace(PH, "");
    const odd = /\{\{[^}]{0,60}\}{0,2}/.exec(rest); if (odd) out.push(`${where} has an unreadable placeholder: ${odd[0]}`);
  }
  return out;
}

export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

/** Plain-text alternative of an HTML body. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(style|script|head)[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<a\s[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, t: string) => { const label = t.replace(/<[^>]+>/g, "").trim(); return label && label !== href ? `${label} (${href})` : href; })
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n• ")
    .replace(/<\/t[dh]>/gi, " ")
    .replace(/<\/(p|div|h[1-6]|tr|table|ul|ol|blockquote)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

export interface RenderedMail { subject: string; html: string; text: string; unknown: string[]; missing: string[] }

/**
 * Fills {{placeholders}}. Values are HTML-escaped in the body. Placeholders that are not in the
 * library are reported as unknown; known ones without a value are reported as missing. Callers refuse to send
 * while either list is not empty.
 */
export function renderMailTemplate(subject: string, html: string, values: MailVars, extraKeys: string[] = []): RenderedMail {
  const allowed = new Set([...MAIL_PLACEHOLDER_KEYS, ...extraKeys]); const vars = withAliases(values);
  subject = sameCase(subject); html = sameCase(html);
  const unknown = extractPlaceholders(subject, html).filter((k) => !allowed.has(k));
  subject = resolveConditions(subject, vars); html = resolveConditions(html, vars);
  // Something that is neither a placeholder nor a finished condition must never reach a recipient.
  for (const s of [subject, html]) for (const m of s.replace(PH, "").matchAll(/\{\{\s*([^{}\s]{1,40})[^{}]*\}\}/g)) unknown.push(m[1]);
  const missing = [...new Set([...`${subject}\n${html}`.matchAll(PH)].filter((m) => allowed.has(m[1]) && !filled(vars[m[1]]) && m[2] === undefined).map((m) => m[1]))];
  const fill = (s: string, escape: boolean) => s.replace(PH, (whole, k: string, other?: string) => {
    const v = filled(vars[k]) ? vars[k] : other?.trim();
    if (v === undefined || v === null) return whole;
    return escape ? (filled(vars[k]) ? escapeHtml(String(v)) : String(v)) : String(v).replace(/[\r\n]+/g, " ");
  });
  const outHtml = fill(html, true);
  return { subject: fill(subject, false), html: outHtml, text: htmlToText(outHtml), unknown, missing };
}

export type MailTemplateCategory = "ACCOUNT" | "RFQ" | "BIDDING" | "INTERNAL" | "GENERAL" | "FOLLOW_UP" | "CLIENT" | "VENDOR";
/** look: the coloured header. A template without one goes out as a letter on the organisation's letterhead. */
export interface DefaultMailTemplate { key: string; category: MailTemplateCategory; name: string; subject: string; html: string; description: string; look?: MailLook; stage?: FollowUpStage }

const hello = "<p>Hello {{user_name}},</p>";
const ACCOUNT_FACTS: [string, string][] = [["Organisation", "{{company_name}}"], ["Application", "{{app_name}}"], ["Your role", "{{role_name}}"], ["Your sign-in e-mail", "{{user_email}}"], ["Sign-in page", mailLink("{{login_url}}")], ["Link valid until", "{{expires_on}}"]];
const SETUP = ["Press the button and choose your own password.", "Your account is then active, and your e-mail address is confirmed.", "Sign in with <b>{{user_email}}</b> and the password you chose."];
const HELP = `${small("The link works once and only for you. Please do not forward this e-mail. Nobody at {{app_name}} will ever ask for your password.")}<p style="font-size:14px">Questions? Contact {{support_contact}}.</p>`;
const invite = (intro: string, after: string[]) => `${hello}${intro}${btn("{{activation_url}}", "Activate my account")}${facts(ACCOUNT_FACTS)}${steps([...SETUP, ...after])}${plainLink("{{activation_url}}")}${HELP}`;
const look = (art: MailArt, tone: MailTone, eyebrow: string, title: string): MailLook => ({ art, tone, eyebrow, title });
const BID_FACTS: [string, string][] = [["Bid", "{{bid_id}}"], ["Project", "{{bid_title}}"]];

export const DEFAULT_MAIL_TEMPLATES: DefaultMailTemplate[] = [
  { key: "WELCOME", category: "ACCOUNT", name: "Welcome", description: "Sent when a new account is ready.", subject: "Welcome to {{company_name}} on SampBidX", look: look("rocket", "violet", "Welcome aboard", "Great to have you, {{user_name}}"), html: `${hello}<p>Your SampBidX account for <b>{{company_name}}</b> is ready. Your RFQs, bids and team are waiting for you.</p>${btn("{{login_url}}", "Sign in to SampBidX")}${note("If you have questions, reply to this e-mail.")}` },
  { key: "WELCOME_FREE", category: "ACCOUNT", name: "Welcome to a free account", description: "Sent when a new organisation signed up by itself and its free account is open.", subject: "Welcome to {{app_name}}: {{company_name}} is ready", look: look("rocket", "blue", "Your workspace is open", "Welcome, {{user_name}}"), html: `${hello}<p>Your e-mail address is confirmed and the workspace of <b>{{company_name}}</b> is open.{{#if trial_end}} Your free trial of <b>{{trial_days}}</b> has started.{{/if}}</p>${btn("{{login_url}}", "Open my workspace")}${facts([["Username", "{{username}}"], ["Account e-mail", "{{user_email}}"], ["Workspace", "{{company_name}}"], ["Workspace address", mailLink("{{workspace_url}}")], ["Your role", "{{role_name}}"], ["Plan", "{{plan_name}}"], ["Free trial starts", "{{trial_start|No trial period}}"], ["Free trial ends", "{{trial_end|No end date}}"], ["Sign-in page", mailLink("{{login_url}}")]])}${steps(["Open the sign-in page.", "Sign in with your username or your e-mail address, and the password you chose when you signed up.", "Add your company details, then create your first bid."])}${note(`<b>Prefer a new password?</b> We never send passwords by e-mail. <a href="{{activation_url}}" style="font-weight:700">Choose a new password</a> with this personal link. It works once, until {{expires_on}}.`)}<p style="font-size:14px">Questions? Contact {{support_contact}}.</p>` },
  { key: "REGISTRATION_RECEIVED", category: "ACCOUNT", name: "Account registration confirmation", description: "Sent when a request for a new organisation is verified and waits for approval.", subject: "We received your SampBidX request {{reference}}", look: look("hourglass", "blue", "Request received", "Thank you, we are on it"), html: `${hello}<p>Thank you for registering <b>{{company_name}}</b>.</p>${facts([["Organisation", "{{company_name}}"], ["Your reference", "{{reference}}"], ["Status", "Waiting for approval"]])}<p>We will e-mail you as soon as your organisation is ready. There is nothing to do until then.</p>` },
  { key: "EMAIL_VERIFICATION", category: "ACCOUNT", name: "Email verification", description: "One-time code that confirms a new account's e-mail address.", subject: "{{verification_code}} is your SampBidX verification code", look: look("mailcheck", "teal", "Email verification", "Confirm your e-mail address"), html: `<p>Hello,</p><p>Enter this code to confirm your e-mail address and finish creating your SampBidX account.</p>${mailCode("{{verification_code}}")}${small("The code expires in {{expiry_minutes}} minutes. If you did not ask for it, ignore this e-mail.")}` },
  { key: "OTP_LOGIN", category: "ACCOUNT", name: "Sign-in code (OTP)", description: "One-time code for signing in by e-mail.", subject: "{{verification_code}} is your SampBidX sign-in code", look: look("key", "indigo", "Sign-in code", "Here is your key"), html: `${hello}<p>Use this code to sign in to SampBidX.</p>${mailCode("{{verification_code}}")}${small("The code expires in {{expiry_minutes}} minutes. Nobody can sign in without it. If you did not ask for it, ignore this e-mail.")}` },
  { key: "FORGOT_PASSWORD", category: "ACCOUNT", name: "Password reset", description: "Password reset link and code, sent when someone uses Forgot password.", subject: "Reset your SampBidX password", look: look("lock", "indigo", "Password reset", "Forgot your password?"), html: `${hello}<p>No problem. Press the button to choose a new password for your SampBidX account.</p>${btn("{{reset_password_url}}", "Reset my password")}<p>Or enter this code on the reset page:</p>${mailCode("{{verification_code}}")}${small("The link and the code work once and expire in {{expiry_minutes}} minutes. If you did not ask for this, ignore this e-mail: your password stays the same.")}` },
  { key: "EMAIL_CHANGE", category: "ACCOUNT", name: "Confirm a new e-mail address", description: "One-time code sent to a new address before it replaces the old one.", subject: "{{verification_code}} confirms your new e-mail address", look: look("mailcheck", "teal", "New e-mail address", "Confirm your new e-mail address"), html: `${hello}<p>You asked to use this address for your SampBidX account. Enter this code in your profile to confirm it.</p>${mailCode("{{verification_code}}")}${small("The code expires in {{expiry_minutes}} minutes. If you did not ask for it, ignore this e-mail and nothing changes.")}` },
  { key: "EMAIL_CHANGED", category: "ACCOUNT", name: "E-mail address changed", description: "Tells the former address that the account now uses another one.", subject: "The e-mail address of your SampBidX account was changed", look: look("shield", "green", "Security", "Your e-mail address was changed"), html: `${hello}<p>Your SampBidX account now uses <b>{{new_email}}</b> to sign in. This address no longer works for signing in.</p>${note("<b>Was this not you?</b> Contact your administrator straight away.")}` },
  { key: "PASSWORD_CHANGED", category: "ACCOUNT", name: "Password reset confirmation", description: "Confirms that the password was changed.", subject: "Your SampBidX password was changed", look: look("shield", "green", "Security", "Your password was changed"), html: `${hello}<p>The password of your SampBidX account was changed on <b>{{sign_in_time}}</b>, and every signed-in device was signed out.</p>${btn("{{login_url}}", "Go to SampBidX")}${note("<b>Was this not you?</b> Reset your password straight away and contact your administrator.")}` },
  { key: "INVITATION", category: "ACCOUNT", name: "Invitation code", description: "A code with which someone signs up by themselves.", subject: "{{inviter_name}} invited you to {{company_name}} on SampBidX", look: look("ticket", "violet", "You are invited", "Join {{company_name}}"), html: `<p>Hello,</p><p>{{inviter_name}} invited you to join <b>{{company_name}}</b> on SampBidX.</p>${mailCode(`<span style="font-size:24px;letter-spacing:2px">{{invitation_code}}</span>`, "Invitation code")}${btn("{{invitation_url}}", "Create my account")}${small("The invitation expires on {{expires_on}}.")}` },
  { key: "ACCOUNT_ACTIVATED", category: "ACCOUNT", name: "Organisation approved", description: "Sent when a request for a new organisation is approved.", subject: "Your SampBidX account is ready", look: look("building", "green", "Approved", "{{company_name}} is ready to go"), html: `${hello}<p>Your SampBidX organisation account for <b>{{company_name}}</b> has been approved.</p>${note("{{message}}")}${btn("{{login_url}}", "Sign in")}` },
  { key: "LOGIN_ALERT", category: "ACCOUNT", name: "Login security notification", description: "Sent when an account signs in from a new device or network.", subject: "New sign-in to your SampBidX account", look: look("alert", "amber", "Security check", "Was this you?"), html: `${hello}<p>Your SampBidX account just signed in from a device or network we have not seen before.</p>${facts([["When", "{{sign_in_time}}"], ["Network", "{{ip_address}}"], ["Device", "{{device}}"]])}<p>If this was you, there is nothing to do. <b>If not</b>, reset your password now.</p>${btn("{{reset_password_url}}", "Secure my account")}` },
  { key: "INVITE_PRIMARY_ADMIN", category: "ACCOUNT", name: "New Super Admin invitation", description: "Sent to the first Super Admin when the Console Admin creates an organisation.", subject: "Set up {{company_name}} on {{app_name}}", look: look("crown", "orange", "Super Admin invitation", "Welcome to {{app_name}}, {{user_name}}"), html: invite("<p>An organisation account for <b>{{company_name}}</b> has been created, and you are its <b>Super Admin</b>. You run the organisation: its people, teams, permissions and settings.</p>", ["Open <b>People</b> to add your Super Admins, Admins and Members. Each of them gets an invitation like this one."]) },
  { key: "INVITE_SAMPLEDGE", category: "ACCOUNT", name: "Invitation with a Sampledge account", description: "Sent instead of an invitation to someone whose Sampledge account is already connected. They choose no password.", subject: "{{company_name}} is ready on {{app_name}}", look: look("rocket", "orange", "Your workspace is ready", "Welcome to {{app_name}}, {{user_name}}"), html: `${hello}<p>Your <b>{{role_name}}</b> account at <b>{{company_name}}</b> is ready. Sign in with your <b>Sampledge account</b>. You need no other password.</p>${btn("{{activation_url}}", "Open {{app_name}}")}${facts([["Organisation", "{{company_name}}"], ["Application", "{{app_name}}"], ["Your role", "{{role_name}}"], ["Your Sampledge account", "{{user_email}}"], ["Sign-in page", mailLink("{{login_url}}")]])}${plainLink("{{activation_url}}")}<p style="font-size:14px">Questions? Contact {{support_contact}}.</p>` },
  { key: "SAMPLEDGE_LINKED", category: "ACCOUNT", name: "Sampledge account connected", description: "Tells someone that their account can now also be opened with their Sampledge account.", subject: "Your Sampledge account is connected to SampBidX", look: look("shield", "green", "Security", "Your Sampledge account is connected"), html: `${hello}<p>Since <b>{{sign_in_time}}</b> you can sign in to SampBidX with your Sampledge account. Your SampBidX password keeps working.</p>${btn("{{login_url}}", "Go to SampBidX")}${note("<b>Was this not you?</b> Change your password, disconnect it under My account, and tell your administrator.")}` },
  { key: "INVITE_SUPER_ADMIN", category: "ACCOUNT", name: "Additional Super Admin invitation", description: "Sent when a further Super Admin is added.", subject: "You are a Super Admin of {{company_name}} on {{app_name}}", look: look("crown", "violet", "Super Admin invitation", "You are now a Super Admin"), html: invite("<p>{{inviter_name}} added you to <b>{{company_name}}</b> as a <b>Super Admin</b>. You can manage people, teams, permissions and settings for the whole organisation.</p>", ["Open <b>People</b> to see and manage everyone in the organisation."]) },
  { key: "INVITE_ADMIN", category: "ACCOUNT", name: "Admin invitation", description: "Sent when an Admin is added.", subject: "You are an Admin of {{company_name}} on {{app_name}}", look: look("admin", "blue", "Admin invitation", "You are now an Admin"), html: invite("<p>{{inviter_name}} added you to <b>{{company_name}}</b> as an <b>Admin</b>. You look after the people and work your organisation entrusts to you.</p>", ["Your home page shows the work and people you are responsible for."]) },
  { key: "INVITE_MEMBER", category: "ACCOUNT", name: "Member invitation", description: "Sent when a Member is added.", subject: "Your {{app_name}} account at {{company_name}}", look: look("member", "teal", "Member invitation", "Join your team at {{company_name}}"), html: invite("<p>{{inviter_name}} added you to <b>{{company_name}}</b> as a <b>Member</b>. Activate your account to start working with your team.</p>", ["Your home page shows the work assigned to you."]) },
  { key: "INVITATION_RESENT", category: "ACCOUNT", name: "Invitation resent", description: "Sent when an administrator sends an invitation again. Earlier links stop working.", subject: "Your new invitation to {{company_name}} on {{app_name}}", look: look("resend", "violet", "Invitation", "Here is your new invitation"), html: invite("<p>This is a new activation link for your <b>{{role_name}}</b> account at <b>{{company_name}}</b>. Links from earlier e-mails no longer work.</p>", []) },
  { key: "INVITATION_EXPIRED", category: "ACCOUNT", name: "Invitation expired", description: "Sent when an invitation was not used in time.", subject: "Your invitation to {{company_name}} has expired", look: look("hourglass", "amber", "Invitation expired", "Your invitation ran out of time"), html: `${hello}<p>The activation link for your <b>{{role_name}}</b> account at <b>{{company_name}}</b> was not used in time.</p>${facts([["Organisation", "{{company_name}}"], ["Role", "{{role_name}}"], ["Link was valid until", "{{expires_on}}"]])}${note("<b>Still want to join?</b> Ask {{support_contact}} to send the invitation again. You will get a new link by e-mail.")}${small("If you do not want to join, there is nothing to do.")}` },
  { key: "ACCOUNT_ACTIVATION", category: "ACCOUNT", name: "Account activation", description: "Sent when someone who has not activated their account yet asks for a password.", subject: "Activate your {{app_name}} account", look: look("rocket", "orange", "Account activation", "One step left"), html: invite("<p>You asked for a password for your <b>{{role_name}}</b> account at <b>{{company_name}}</b>. The account is not active yet: use this link to activate it and choose your password. Earlier links no longer work.</p>", []) },
  { key: "PASSWORD_SETUP", category: "ACCOUNT", name: "Password setup", description: "Sent when an administrator resets someone's password.", subject: "Choose a new password for {{app_name}}", look: look("lock", "indigo", "Password setup", "Choose a new password"), html: `${hello}<p>Your administrator reset the password of your {{app_name}} account at <b>{{company_name}}</b>. Your old password no longer works and all your devices were signed out.</p>${btn("{{activation_url}}", "Choose my password")}${facts([["Your sign-in e-mail", "{{user_email}}"], ["Link valid until", "{{expires_on}}"]])}${plainLink("{{activation_url}}")}${HELP}` },
  { key: "ACCOUNT_READY", category: "ACCOUNT", name: "Account activated successfully", description: "Confirms that an account is active.", subject: "Your {{app_name}} account is active", look: look("done", "green", "All set", "Your account is active"), html: `${hello}<p>Your e-mail address is confirmed and your password is set. You can sign in to <b>{{company_name}}</b> now.</p>${btn("{{login_url}}", "Sign in")}${facts([["Organisation", "{{company_name}}"], ["Your role", "{{role_name}}"], ["Your sign-in e-mail", "{{user_email}}"]])}${small("If you did not do this, contact {{support_contact}} straight away.")}` },
  { key: "EXT_INVITE", category: "ACCOUNT", name: "Workspace invitation for clients and vendors", description: "Sent to a person of a client or vendor with the address of their workspace and a link to choose a password. It never contains a password.", subject: "Your {{workspace_name}} workspace is ready", look: look("rocket", "blue", "Workspace invitation", "Welcome, {{user_name}}"), html: `${hello}<p><b>{{company_name}}</b> opened a private workspace for you. Requests, quotations, messages and files are in one safe place there.</p>${btn("{{activation_url}}", "Choose my password")}${facts([["Workspace", "{{workspace_name}}"], ["Username", "{{username}}"], ["Link valid until", "{{expires_on}}"]])}${note("Your address for signing in later: {{login_url}}")}${plainLink("{{activation_url}}")}${small("The link works once. Please do not share your username or password with colleagues: everybody can get an account of their own.")}` },
  { key: "EXT_RESET", category: "ACCOUNT", name: "Workspace password link", description: "Sent when a person of a client or vendor asks for a new password.", subject: "Choose a new password for {{workspace_name}}", look: look("lock", "indigo", "Password", "Choose a new password"), html: `${hello}<p>Use this link to choose a new password for your workspace <b>{{workspace_name}}</b> at <b>{{company_name}}</b>.</p>${btn("{{activation_url}}", "Choose a new password")}${facts([["Username", "{{username}}"], ["Link valid until", "{{expires_on}}"]])}${plainLink("{{activation_url}}")}${small("If you did not ask for this, ignore this e-mail. Your password stays as it is.")}` },
  { key: "EXT_NEWS", category: "ACCOUNT", name: "Workspace news for clients and vendors", description: "Sent when something new waits in a client or vendor workspace. Prices are never in it.", subject: "{{company_name}}: news in your workspace", look: look("inbox", "blue", "Workspace news", "Something new for you"), html: `${hello}${note("{{message}}")}<p>You find the details in your workspace <b>{{workspace_name}}</b>.</p>${btn("{{link}}", "Open my workspace")}${small("You can switch these e-mails off in your workspace under My account.")}` },
  { key: "ACCOUNT_SUSPENDED", category: "ACCOUNT", name: "Account suspended", description: "Sent when an account or an organisation is deactivated.", subject: "Your {{app_name}} account is suspended", look: look("pause", "red", "Account status", "Your account is suspended"), html: `${hello}<p>{{message}}</p>${note("You cannot sign in for now. <b>Your work and records are kept.</b>")}<p>If you think this is a mistake, contact {{support_contact}}.</p>` },
  { key: "ACCOUNT_REACTIVATED", category: "ACCOUNT", name: "Account reactivated", description: "Sent when a suspended account or organisation is active again.", subject: "Your {{app_name}} account is active again", look: look("back", "green", "Account reactivated", "Welcome back, {{user_name}}"), html: `${hello}<p>{{message}}</p><p>Sign in with <b>{{user_email}}</b> and your existing password.</p>${btn("{{login_url}}", "Sign in")}${small("Forgotten your password? Use Forgot password on the sign-in page.")}` },
  { key: "BID_ASSIGNMENT", category: "BIDDING", name: "Bid assignment", description: "A bid was assigned to someone.", subject: "Bid {{bid_id}} assigned to you: {{bid_title}}", look: look("task", "violet", "New assignment", "A bid is waiting for you"), html: `${hello}<p>{{assigned_by}} assigned a bid for <b>{{client_name}}</b> to you.</p>${facts([...BID_FACTS, ["Client", "{{client_name}}"], ["Deadline", "{{deadline}}"]])}${btn("{{link}}", "Open the bid")}` },
  { key: "NEW_RFQ", category: "RFQ", name: "New RFQ received", description: "A new RFQ arrived.", subject: "New RFQ {{rfq_id}}: {{rfq_title}}", look: look("inbox", "blue", "New RFQ", "A new request has arrived"), html: `${hello}<p>A new RFQ arrived from <b>{{client_name}}</b>.</p>${facts([["RFQ", "{{rfq_id}}"], ["Project", "{{rfq_title}}"], ["Client", "{{client_name}}"], ["Deadline", "{{deadline}}"]])}${btn("{{link}}", "Open the RFQ")}` },
  { key: "RFQ_STATUS", category: "RFQ", name: "RFQ status update", description: "An RFQ changed status.", subject: "RFQ {{rfq_id}} is now {{rfq_status}}", look: look("inbox", "teal", "RFQ update", "Your RFQ has moved on"), html: `${hello}<p>There is news about an RFQ you follow.</p>${facts([["RFQ", "{{rfq_id}}"], ["Project", "{{rfq_title}}"], ["Status now", "{{rfq_status}}"]])}${btn("{{link}}", "Open the RFQ")}` },
  { key: "BID_SUBMITTED", category: "BIDDING", name: "Bid submission notification", description: "A bid was submitted to the client.", subject: "Bid {{bid_id}} submitted to {{client_name}}", look: look("send", "green", "Bid submitted", "The bid is on its way"), html: `${hello}<p>The bid was submitted to <b>{{client_name}}</b>.</p>${facts([...BID_FACTS, ["Client", "{{client_name}}"]])}${btn("{{link}}", "Open the bid")}` },
  { key: "BID_DECISION", category: "BIDDING", name: "Bid approval / rejection", description: "An approver approved or rejected a bid.", subject: "Bid {{bid_id}} {{decision}}", look: look("gavel", "indigo", "Approval decision", "There is a decision on your bid"), html: `${hello}<p>An approver looked at your bid.</p>${facts([...BID_FACTS, ["Decision", "{{decision}}"]])}${note("{{decision_note}}")}${btn("{{link}}", "Open the bid")}` },
  { key: "DEADLINE_REMINDER", category: "BIDDING", name: "Deadline reminder", description: "A bid or RFQ deadline is close.", subject: "Reminder: {{bid_id}} is due {{deadline}}", look: look("clock", "amber", "Deadline reminder", "The clock is ticking"), html: `${hello}<p>A bid you work on is due soon.</p>${facts([...BID_FACTS, ["Due", "{{deadline}}"]])}${btn("{{link}}", "Open the bid")}` },
  { key: "INTERNAL_NOTIFICATION", category: "INTERNAL", name: "Internal notification", description: "A message between teams.", subject: "{{sender_name}}: update from {{workspace_name}}", look: look("chat", "violet", "Team update", "News from {{workspace_name}}"), html: `${hello}${note("{{message}}")}<p><b>{{sender_name}}</b><br>{{workspace_name}}</p>` },
  { key: "GENERAL", category: "GENERAL", name: "General business communication", description: "A plain business e-mail to start from.", subject: "Update from {{company_name}}", html: `<p>Dear {{user_name}},</p><p>{{message}}</p><p>Kind regards,<br><b>{{sender_name}}</b><br>{{company_name}}</p>` },
  ...FOLLOW_UP_TEMPLATES,
  ...BUSINESS_TEMPLATES,
];

/** The filled title of a header. When a value is missing, `otherwise` is shown. */
export function mailTitle(look: MailLook, vars: Record<string, string | number | null | undefined>, otherwise = look.eyebrow): string {
  const r = renderMailTemplate(look.title, "", vars);
  return r.missing.length || r.unknown.length ? otherwise : r.subject;
}
/** First words of the message, shown by the inbox next to the subject. */
export const mailPreheader = (text: string) => text.replace(/https?:\/\/\S+/g, "").replace(/\s+/g, " ").trim().slice(0, 140);
export const ACCOUNT_TEMPLATE_KEYS = DEFAULT_MAIL_TEMPLATES.filter((t) => t.category === "ACCOUNT").map((t) => t.key);
export const defaultMailTemplate = (key: string) => DEFAULT_MAIL_TEMPLATES.find((t) => t.key === key);

// ------------------------------------------------------------------ addresses

const EMAIL_RE = /^[^\s@<>(),;:"\[\]]+@[^\s@<>(),;:"\[\]]+\.[^\s@<>(),;:"\[\]]{2,}$/;
export const isEmail = (s: string) => EMAIL_RE.test(s.trim());
/** Splits "a@x.com; b@y.com, c@z.com" into clean, de-duplicated, lower-case addresses. */
export function splitEmails(s: string | string[] | null | undefined): string[] {
  const parts = Array.isArray(s) ? s : String(s ?? "").split(/[,;\s]+/);
  return [...new Set(parts.map((x) => x.trim().toLowerCase()).filter(Boolean))];
}
