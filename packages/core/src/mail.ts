/**
 * Universal e-mail: SMTP provider presets, e-mail templates with {{placeholders}},
 * the organisation e-mail policy and SMTP error classification.
 * Pure functions only; the API and the web app share them.
 */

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

export const MAIL_PLACEHOLDERS: { key: string; label: string; sample: string }[] = [
  { key: "user_name", label: "Recipient's name", sample: "Asha Verma" },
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
];
export const MAIL_PLACEHOLDER_KEYS = new Set(MAIL_PLACEHOLDERS.map((p) => p.key));

const PH = /\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g;
export function extractPlaceholders(...parts: (string | null | undefined)[]): string[] {
  const out = new Set<string>();
  for (const p of parts) for (const m of (p ?? "").matchAll(PH)) out.add(m[1]);
  return [...out];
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
export function renderMailTemplate(subject: string, html: string, vars: Record<string, string | number | null | undefined>, extraKeys: string[] = []): RenderedMail {
  const allowed = new Set([...MAIL_PLACEHOLDER_KEYS, ...extraKeys]);
  const used = extractPlaceholders(subject, html);
  const unknown = used.filter((k) => !allowed.has(k));
  const missing = used.filter((k) => allowed.has(k) && (vars[k] === undefined || vars[k] === null || String(vars[k]).trim() === ""));
  const fill = (s: string, escape: boolean) => s.replace(PH, (whole, k: string) => {
    const v = vars[k];
    if (v === undefined || v === null || String(v) === "") return whole;
    return escape ? escapeHtml(String(v)) : String(v).replace(/[\r\n]+/g, " ");
  });
  const outHtml = fill(html, true);
  return { subject: fill(subject, false), html: outHtml, text: htmlToText(outHtml), unknown, missing };
}

export type MailTemplateCategory = "ACCOUNT" | "RFQ" | "BIDDING" | "INTERNAL" | "GENERAL";
export interface DefaultMailTemplate { key: string; category: MailTemplateCategory; name: string; subject: string; html: string; description: string }

/** A button that also looks like one in Outlook: the colour sits on the table cell, not only on the link. */
const btn = (href: string, label: string) => `<table cellpadding="0" cellspacing="0" border="0" style="margin:26px 0"><tr><td align="center" bgcolor="#c2410c" style="border-radius:10px;background:#c2410c"><a href="${href}" target="_blank" style="display:inline-block;padding:14px 28px;font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:10px">${label}</a></td></tr></table>`;
const plainLink = (v: string) => `<p style="font-size:13px;color:#64748b">If the button does not work, copy this address into your browser:<br><a href="${v}" style="color:#c2410c;word-break:break-all">${v}</a></p>`;
const small = (s: string) => `<p style="color:#64748b;font-size:13px">${s}</p>`;
const h1 = (s: string) => `<h1 style="margin:0 0 14px;font-size:23px;line-height:1.3;color:#0f172a">${s}</h1>`;
const facts = (rows: [string, string][]) => `<table width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f8fafc" style="margin:20px 0;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px"><tr><td style="padding:8px 18px"><table width="100%" cellpadding="0" cellspacing="0" border="0">${rows.map(([k, v]) => `<tr><td class="k" valign="top" style="padding:8px 14px 8px 0;font-size:13px;color:#64748b;width:38%">${k}</td><td class="v" valign="top" style="padding:8px 0;font-size:14px;font-weight:600;color:#0f172a;word-break:break-word">${v}</td></tr>`).join("")}</table></td></tr></table>`;
const steps = (list: string[]) => `<p style="margin:22px 0 8px;font-weight:700;color:#0f172a">How to get started</p><table cellpadding="0" cellspacing="0" border="0">${list.map((s, i) => `<tr><td valign="top" style="padding:5px 12px 5px 0;font-size:14px;font-weight:800;color:#c2410c">${i + 1}.</td><td valign="top" style="padding:5px 0;font-size:14px;color:#334155">${s}</td></tr>`).join("")}</table>`;

const ACCOUNT_FACTS: [string, string][] = [["Organisation", "{{company_name}}"], ["Application", "{{app_name}}"], ["Your role", "{{role_name}}"], ["Your sign-in e-mail", "{{user_email}}"], ["Sign-in page", `<a href="{{login_url}}" style="color:#c2410c;word-break:break-all">{{login_url}}</a>`], ["Link valid until", "{{expires_on}}"]];
const SETUP = ["Press the button and choose your own password.", "Your account is then active, and your e-mail address is confirmed.", "Sign in with <b>{{user_email}}</b> and the password you chose."];
const HELP = `${small("The link works once and only for you. Please do not forward this e-mail. Nobody at {{app_name}} will ever ask for your password.")}<p style="font-size:14px">Questions? Contact {{support_contact}}.</p>`;
const invite = (title: string, intro: string, after: string[]) => `${h1(title)}<p>Hello {{user_name}},</p>${intro}${facts(ACCOUNT_FACTS)}${btn("{{activation_url}}", "Activate my account")}${steps([...SETUP, ...after])}${plainLink("{{activation_url}}")}${HELP}`;
const codeBox = (v: string) => `<div style="font-size:32px;font-weight:800;letter-spacing:10px;color:#0f172a;background:#f1f5f9;border-radius:12px;padding:16px;text-align:center">${v}</div>`;

export const DEFAULT_MAIL_TEMPLATES: DefaultMailTemplate[] = [
  { key: "WELCOME", category: "ACCOUNT", name: "Welcome", description: "Sent when a new account is ready.", subject: "Welcome to {{company_name}} on SampBidX", html: `<p>Hello {{user_name}},</p><p>Your SampBidX account for <b>{{company_name}}</b> is ready.</p>${btn("{{login_url}}", "Sign in to SampBidX")}<p>If you have questions, reply to this e-mail.</p>` },
  { key: "REGISTRATION_RECEIVED", category: "ACCOUNT", name: "Account registration confirmation", description: "Sent when a request for a new organisation is verified and waits for approval.", subject: "We received your SampBidX request {{reference}}", html: `<p>Hello {{user_name}},</p><p>Thank you for registering <b>{{company_name}}</b>. Your request <b>{{reference}}</b> is waiting for approval. We will e-mail you as soon as your organisation is ready.</p>` },
  { key: "EMAIL_VERIFICATION", category: "ACCOUNT", name: "Email verification", description: "One-time code that confirms a new account's e-mail address.", subject: "{{verification_code}} is your SampBidX verification code", html: `<p>Hello,</p><p>Enter this code to confirm your e-mail address and finish creating your SampBidX account.</p>${codeBox("{{verification_code}}")}<p style="color:#64748b;font-size:13px">The code expires in {{expiry_minutes}} minutes. If you did not ask for it, ignore this e-mail.</p>` },
  { key: "OTP_LOGIN", category: "ACCOUNT", name: "Sign-in code (OTP)", description: "One-time code for signing in by e-mail.", subject: "{{verification_code}} is your SampBidX sign-in code", html: `<p>Hello {{user_name}},</p><p>Use this code to sign in to SampBidX.</p>${codeBox("{{verification_code}}")}<p style="color:#64748b;font-size:13px">The code expires in {{expiry_minutes}} minutes. Nobody can sign in without it. If you did not ask for it, ignore this e-mail.</p>` },
  { key: "FORGOT_PASSWORD", category: "ACCOUNT", name: "Password reset", description: "Password reset link and code, sent when someone uses Forgot password.", subject: "Reset your SampBidX password", html: `<p>Hello {{user_name}},</p><p>We received a request to reset the password of your SampBidX account. Enter this code on the reset page:</p>${codeBox("{{verification_code}}")}<p>Or use the button below to choose a new password straight away.</p>${btn("{{reset_password_url}}", "Reset my password")}<p style="color:#64748b;font-size:13px">The link and the code work once and expire in {{expiry_minutes}} minutes. If you did not ask for this, ignore this e-mail: your password stays the same.</p>` },
  { key: "PASSWORD_CHANGED", category: "ACCOUNT", name: "Password reset confirmation", description: "Confirms that the password was changed.", subject: "Your SampBidX password was changed", html: `<p>Hello {{user_name}},</p><p>The password of your SampBidX account was changed on {{sign_in_time}} and every signed-in device was signed out.</p><p><b>If this was not you</b>, reset your password straight away and contact your administrator.</p>${btn("{{login_url}}", "Go to SampBidX")}` },
  { key: "INVITATION", category: "ACCOUNT", name: "Invitation code", description: "A code with which someone signs up by themselves.", subject: "{{inviter_name}} invited you to {{company_name}} on SampBidX", html: `<p>Hello,</p><p>{{inviter_name}} invited you to join <b>{{company_name}}</b> on SampBidX.</p>${btn("{{invitation_url}}", "Create my account")}<p>Invitation code: <b>{{invitation_code}}</b></p><p style="color:#64748b;font-size:13px">The invitation expires on {{expires_on}}.</p>` },
  { key: "ACCOUNT_ACTIVATED", category: "ACCOUNT", name: "Organisation approved", description: "Sent when a request for a new organisation is approved.", subject: "Your SampBidX account is ready", html: `<p>Hello {{user_name}},</p><p>Your SampBidX organisation account for <b>{{company_name}}</b> has been approved.</p>${btn("{{login_url}}", "Sign in")}<p>{{message}}</p>` },
  { key: "LOGIN_ALERT", category: "ACCOUNT", name: "Login security notification", description: "Sent when an account signs in from a new device or network.", subject: "New sign-in to your SampBidX account", html: `<p>Hello {{user_name}},</p><p>Your SampBidX account just signed in from a device or network we have not seen before.</p><table style="font-size:14px;color:#334155"><tr><td style="padding:2px 12px 2px 0">When</td><td><b>{{sign_in_time}}</b></td></tr><tr><td style="padding:2px 12px 2px 0">Network</td><td><b>{{ip_address}}</b></td></tr><tr><td style="padding:2px 12px 2px 0">Device</td><td><b>{{device}}</b></td></tr></table><p>If this was you, there is nothing to do. <b>If not</b>, reset your password now.</p>${btn("{{reset_password_url}}", "Secure my account")}` },
  { key: "INVITE_PRIMARY_ADMIN", category: "ACCOUNT", name: "New Super Admin invitation", description: "Sent to the first Super Admin when the Console Admin creates an organisation.", subject: "Set up {{company_name}} on {{app_name}}", html: invite("Welcome to {{app_name}}", "<p>An organisation account for <b>{{company_name}}</b> has been created, and you are its <b>Super Admin</b>. You run the organisation: its people, teams, permissions and settings.</p>", ["Open <b>People</b> to add your Super Admins, Admins and Members. Each of them gets an invitation like this one."]) },
  { key: "INVITE_SUPER_ADMIN", category: "ACCOUNT", name: "Additional Super Admin invitation", description: "Sent when a further Super Admin is added.", subject: "You are a Super Admin of {{company_name}} on {{app_name}}", html: invite("You have been added as a Super Admin", "<p>{{inviter_name}} added you to <b>{{company_name}}</b> as a <b>Super Admin</b>. You can manage people, teams, permissions and settings for the whole organisation.</p>", ["Open <b>People</b> to see and manage everyone in the organisation."]) },
  { key: "INVITE_ADMIN", category: "ACCOUNT", name: "Admin invitation", description: "Sent when an Admin is added.", subject: "You are an Admin of {{company_name}} on {{app_name}}", html: invite("You have been added as an Admin", "<p>{{inviter_name}} added you to <b>{{company_name}}</b> as an <b>Admin</b>. You look after the people and work your organisation entrusts to you.</p>", ["Your home page shows the work and people you are responsible for."]) },
  { key: "INVITE_MEMBER", category: "ACCOUNT", name: "Member invitation", description: "Sent when a Member is added.", subject: "Your {{app_name}} account at {{company_name}}", html: invite("Your account is waiting for you", "<p>{{inviter_name}} added you to <b>{{company_name}}</b> as a <b>Member</b>.</p>", ["Your home page shows the work assigned to you."]) },
  { key: "INVITATION_RESENT", category: "ACCOUNT", name: "Invitation resent", description: "Sent when an administrator sends an invitation again. Earlier links stop working.", subject: "Your new invitation to {{company_name}} on {{app_name}}", html: invite("Here is your new invitation", "<p>This is a new activation link for your <b>{{role_name}}</b> account at <b>{{company_name}}</b>. Links from earlier e-mails no longer work.</p>", []) },
  { key: "INVITATION_EXPIRED", category: "ACCOUNT", name: "Invitation expired", description: "Sent when an invitation was not used in time.", subject: "Your invitation to {{company_name}} has expired", html: `${h1("Your invitation has expired")}<p>Hello {{user_name}},</p><p>The activation link for your <b>{{role_name}}</b> account at <b>{{company_name}}</b> was valid until <b>{{expires_on}}</b> and was not used.</p><p>To join, ask {{support_contact}} to send the invitation again. You will get a new link by e-mail.</p>${small("If you do not want to join, there is nothing to do.")}` },
  { key: "ACCOUNT_ACTIVATION", category: "ACCOUNT", name: "Account activation", description: "Sent when someone who has not activated their account yet asks for a password.", subject: "Activate your {{app_name}} account", html: invite("Activate your account first", "<p>You asked for a password for your <b>{{role_name}}</b> account at <b>{{company_name}}</b>. The account is not active yet: use this link to activate it and choose your password. Earlier links no longer work.</p>", []) },
  { key: "PASSWORD_SETUP", category: "ACCOUNT", name: "Password setup", description: "Sent when an administrator resets someone's password.", subject: "Choose a new password for {{app_name}}", html: `${h1("Choose a new password")}<p>Hello {{user_name}},</p><p>Your administrator reset the password of your {{app_name}} account at <b>{{company_name}}</b>. Your old password no longer works and all your devices were signed out.</p>${facts([["Your sign-in e-mail", "{{user_email}}"], ["Link valid until", "{{expires_on}}"]])}${btn("{{activation_url}}", "Choose my password")}${plainLink("{{activation_url}}")}${HELP}` },
  { key: "ACCOUNT_READY", category: "ACCOUNT", name: "Account activated successfully", description: "Confirms that an account is active.", subject: "Your {{app_name}} account is active", html: `${h1("Your account is active")}<p>Hello {{user_name}},</p><p>Your e-mail address is confirmed and your password is set. You can sign in to <b>{{company_name}}</b> now.</p>${facts([["Organisation", "{{company_name}}"], ["Your role", "{{role_name}}"], ["Your sign-in e-mail", "{{user_email}}"]])}${btn("{{login_url}}", "Sign in")}${small("If you did not do this, contact {{support_contact}} straight away.")}` },
  { key: "ACCOUNT_SUSPENDED", category: "ACCOUNT", name: "Account suspended", description: "Sent when an account or an organisation is deactivated.", subject: "Your {{app_name}} account is suspended", html: `${h1("Your account is suspended")}<p>Hello {{user_name}},</p><p>{{message}}</p><p>You cannot sign in for now. Your work and records are kept.</p><p>If you think this is a mistake, contact {{support_contact}}.</p>` },
  { key: "ACCOUNT_REACTIVATED", category: "ACCOUNT", name: "Account reactivated", description: "Sent when a suspended account or organisation is active again.", subject: "Your {{app_name}} account is active again", html: `${h1("Welcome back")}<p>Hello {{user_name}},</p><p>{{message}}</p><p>Sign in with <b>{{user_email}}</b> and your existing password.</p>${btn("{{login_url}}", "Sign in")}${small("Forgotten your password? Use Forgot password on the sign-in page.")}` },
  { key: "BID_ASSIGNMENT", category: "BIDDING", name: "Bid assignment", description: "A bid was assigned to someone.", subject: "Bid {{bid_id}} assigned to you: {{bid_title}}", html: `<p>Hello {{user_name}},</p><p>{{assigned_by}} assigned bid <b>{{bid_id}}</b> ({{bid_title}}) for {{client_name}} to you.</p><p>Deadline: <b>{{deadline}}</b></p>${btn("{{link}}", "Open the bid")}` },
  { key: "NEW_RFQ", category: "RFQ", name: "New RFQ received", description: "A new RFQ arrived.", subject: "New RFQ {{rfq_id}}: {{rfq_title}}", html: `<p>Hello {{user_name}},</p><p>A new RFQ <b>{{rfq_title}}</b> ({{rfq_id}}) arrived from {{client_name}}.</p><p>Deadline: <b>{{deadline}}</b></p>${btn("{{link}}", "Open the RFQ")}` },
  { key: "RFQ_STATUS", category: "RFQ", name: "RFQ status update", description: "An RFQ changed status.", subject: "RFQ {{rfq_id}} is now {{rfq_status}}", html: `<p>Hello {{user_name}},</p><p>RFQ <b>{{rfq_title}}</b> ({{rfq_id}}) is now <b>{{rfq_status}}</b>.</p>${btn("{{link}}", "Open the RFQ")}` },
  { key: "BID_SUBMITTED", category: "BIDDING", name: "Bid submission notification", description: "A bid was submitted to the client.", subject: "Bid {{bid_id}} submitted to {{client_name}}", html: `<p>Hello {{user_name}},</p><p>Bid <b>{{bid_id}}</b> ({{bid_title}}) was submitted to {{client_name}}.</p>${btn("{{link}}", "Open the bid")}` },
  { key: "BID_DECISION", category: "BIDDING", name: "Bid approval / rejection", description: "An approver approved or rejected a bid.", subject: "Bid {{bid_id}} {{decision}}", html: `<p>Hello {{user_name}},</p><p>Bid <b>{{bid_id}}</b> ({{bid_title}}) was <b>{{decision}}</b>.</p><blockquote style="border-left:3px solid #f97316;margin:12px 0;padding:4px 12px;color:#475569">{{decision_note}}</blockquote>${btn("{{link}}", "Open the bid")}` },
  { key: "DEADLINE_REMINDER", category: "BIDDING", name: "Deadline reminder", description: "A bid or RFQ deadline is close.", subject: "Reminder: {{bid_id}} is due {{deadline}}", html: `<p>Hello {{user_name}},</p><p>Bid <b>{{bid_id}}</b> ({{bid_title}}) is due on <b>{{deadline}}</b>.</p>${btn("{{link}}", "Open the bid")}` },
  { key: "INTERNAL_NOTIFICATION", category: "INTERNAL", name: "Internal notification", description: "A message between teams.", subject: "{{sender_name}}: update from {{workspace_name}}", html: `<p>Hello {{user_name}},</p><p>{{message}}</p><p>— {{sender_name}}, {{workspace_name}}</p>` },
  { key: "GENERAL", category: "GENERAL", name: "General business communication", description: "A plain business e-mail to start from.", subject: "Update from {{company_name}}", html: `<p>Dear {{user_name}},</p><p>{{message}}</p><p>Kind regards,<br>{{sender_name}}<br>{{company_name}}</p>` },
];
export const ACCOUNT_TEMPLATE_KEYS = DEFAULT_MAIL_TEMPLATES.filter((t) => t.category === "ACCOUNT").map((t) => t.key);
export const defaultMailTemplate = (key: string) => DEFAULT_MAIL_TEMPLATES.find((t) => t.key === key);

/** Text colour that stays readable on a background colour. */
function readableOn(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05) >= 4.5 ? "#ffffff" : "#0f172a";
}

/**
 * Branded frame around a template body, used for account and notification e-mails. Built from tables with inline styles
 * and plain background colours so Outlook draws it like Gmail and Apple Mail do; phones get larger margins from the style block.
 */
export function mailLayout(bodyHtml: string, o: { brand?: string; footer?: string; accent?: string; logoUrl?: string; preheader?: string } = {}): string {
  const brand = escapeHtml(o.brand || "SampBidX");
  const footer = o.footer ? escapeHtml(o.footer) : "You received this e-mail because of your SampBidX account.";
  const accent = /^#[0-9a-f]{6}$/i.test(o.accent ?? "") ? (o.accent as string) : null;
  const head = accent ?? "#c2410c";
  const on = readableOn(head);
  // Buttons follow the organisation's colour; links keep a colour that is readable on white.
  const body = accent ? bodyHtml.replace(/(<td align="center" bgcolor=")#c2410c(" style="border-radius:10px;background:)#c2410c("><a [^>]*?color:)#ffffff/g, `$1${accent}$2${accent}$3${on}`) : bodyHtml;
  const logo = o.logoUrl && /^https:\/\//i.test(o.logoUrl) ? `<img src="${escapeHtml(o.logoUrl)}" alt="${brand}" height="36" style="display:block;height:36px;max-width:220px;border:0">` : brand;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${brand}</title>
<style>@media (max-width:600px){.wrap{padding:0 !important}.card{border-radius:0 !important}.pad{padding:24px 20px !important}.k,.v{display:block !important;width:100% !important;padding:2px 0 !important}.v{padding-bottom:10px !important}}</style></head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
${o.preheader ? `<div style="display:none;max-height:0;overflow:hidden;font-size:1px;line-height:1px;color:#f1f5f9">${escapeHtml(o.preheader)}</div>` : ""}
<table width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f1f5f9" style="background:#f1f5f9"><tr><td class="wrap" align="center" style="padding:28px 12px">
<table class="card" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="max-width:600px;width:100%;background:#ffffff;border-radius:16px;overflow:hidden">
<tr><td bgcolor="${head}" style="background:${head};padding:22px 32px;color:${on};font-size:20px;font-weight:800">${logo}</td></tr>
<tr><td class="pad" style="padding:32px;color:#334155;font-size:15px;line-height:1.6">${body}</td></tr>
<tr><td style="padding:18px 32px;background:#f8fafc;border-top:1px solid #e2e8f0;color:#64748b;font-size:12px;line-height:1.5">${footer}</td></tr>
</table></td></tr></table></body></html>`;
}

// ------------------------------------------------------------------ addresses

const EMAIL_RE = /^[^\s@<>(),;:"\[\]]+@[^\s@<>(),;:"\[\]]+\.[^\s@<>(),;:"\[\]]{2,}$/;
export const isEmail = (s: string) => EMAIL_RE.test(s.trim());
/** Splits "a@x.com; b@y.com, c@z.com" into clean, de-duplicated, lower-case addresses. */
export function splitEmails(s: string | string[] | null | undefined): string[] {
  const parts = Array.isArray(s) ? s : String(s ?? "").split(/[,;\s]+/);
  return [...new Set(parts.map((x) => x.trim().toLowerCase()).filter(Boolean))];
}
