/** Company logos read from the company's own website: where to look, and what each state means. No outside service and no AI is involved. */
import { companyDomain, companyNameKey } from "./clients";
import { normDomain } from "./onboardingHub";

export type LogoState = "WAITING" | "FOUND" | "SUGGESTED" | "NOT_FOUND" | "NO_SITE" | "FAILED" | "REMOVED" | "UPLOADED";
export type SiteFrom = "WEBSITE" | "EMAIL" | "NAME";
export const LOGO_STATES: Record<LogoState, { label: string; text: string; tone: "ok" | "info" | "warn" | "neutral" }> = {
  WAITING: { label: "Looking for the logo", text: "The company's website is being read.", tone: "info" },
  FOUND: { label: "From the website", text: "Read from the company's own website.", tone: "ok" },
  UPLOADED: { label: "Uploaded", text: "Added by your team. It is never replaced automatically.", tone: "ok" },
  SUGGESTED: { label: "Check the website", text: "A website with this company name was found. Confirm it and the logo follows.", tone: "warn" },
  NOT_FOUND: { label: "No logo on the website", text: "The website shows no usable logo. The initials are shown instead.", tone: "neutral" },
  NO_SITE: { label: "Website missing", text: "Add the website or a business e-mail and the logo follows.", tone: "warn" },
  FAILED: { label: "Website did not answer", text: "It is tried again automatically.", tone: "warn" },
  REMOVED: { label: "Removed", text: "Somebody removed the logo, so it is not fetched again until you ask.", tone: "neutral" },
};

/** Mailboxes anybody can open: the part after the @ says nothing about the company. */
const FREE = /^(gmail|googlemail|yahoo|ymail|rocketmail|outlook|hotmail|live|msn|icloud|me|mac|aol|proton|protonmail|pm|gmx|mail|yandex|zoho|zohomail|rediffmail|qq|163|126|sina|naver|daum|hanmail|web|t-online|orange|wanadoo|free|laposte|libero|tutanota|fastmail|hey|inbox|bk|list|comcast|verizon|att|sbcglobal|btinternet)\.(com|net|org|me|de|fr|it|es|in|ru|cn|co\.[a-z]{2}|com\.[a-z]{2}|[a-z]{2})$/;
/** Pages of many companies. Their logo would be the logo of the platform. */
const SHARED = ["linkedin.com", "facebook.com", "fb.com", "instagram.com", "x.com", "twitter.com", "youtube.com", "google.com", "goo.gl", "wa.me", "whatsapp.com", "linktr.ee", "indiamart.com", "justdial.com", "crunchbase.com", "clutch.co", "glassdoor.com", "wikipedia.org", "t.me", "medium.com", "bit.ly"];
const shared = (d: string) => SHARED.some((s) => d === s || d.endsWith(`.${s}`));

export const isFreeMailDomain = (d: string) => FREE.test(d.toLowerCase());
/** The domain of a business e-mail address, or null for free mailboxes. */
export function mailSite(email?: string | null): string | null {
  const d = normDomain(email?.split("@")[1]);
  return d && !isFreeMailDomain(d) && !shared(d) ? d : null;
}

export interface LogoSource { name: string; website?: string | null; /** Main contact first */ emails?: (string | null | undefined)[]; /** Domains of the reader's own organisation: a colleague entered as contact must not give a client our own logo */ own?: string[] }
/** The page to read, or null when only the name is known. */
export function logoSite(c: LogoSource): { url: string; from: SiteFrom } | null {
  const d = companyDomain(c.website);
  if (d && !shared(d)) {
    const raw = (c.website as string).trim();
    try { const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`); u.hash = ""; u.username = ""; u.password = ""; return { url: u.href, from: "WEBSITE" }; } catch { /* not an address: the e-mail may help */ }
  }
  for (const e of c.emails ?? []) { const m = mailSite(e); if (m && !c.own?.includes(m)) return { url: `https://${m}/`, from: "EMAIL" }; }
  return null;
}

const COUNTRY_END: Record<string, string[]> = { IN: ["in", "co.in"], GB: ["co.uk"], DE: ["de"], FR: ["fr"], ES: ["es"], IT: ["it"], NL: ["nl"], AU: ["com.au"], CA: ["ca"], AE: ["ae"], SG: ["com.sg", "sg"], JP: ["co.jp"], BR: ["com.br"], ZA: ["co.za"], CH: ["ch"], SE: ["se"], PL: ["pl"], US: [], MY: ["com.my"], ID: ["co.id"], SA: ["com.sa"], EG: ["com.eg"] };
/** Addresses a company of this name probably uses. The page must name the company itself, and a person confirms it, before anything is used. */
export function guessSites(name: string, country?: string | null): string[] {
  const k = companyNameKey(name);
  if (!/^[a-z0-9]{3,40}$/.test(k)) return [];
  return ["com", ...(COUNTRY_END[country ?? ""] ?? [])].map((e) => `https://${k}.${e}/`);
}
/** True when one part of a page title, such as "Acme Research | Home", is exactly the company name. */
export function namesCompany(titles: (string | null | undefined)[], name: string): boolean {
  const k = companyNameKey(name);
  return k.length >= 3 && titles.some((t) => !!t && [t, ...t.split(/\s*[|–—:•·»]\s*|\s+-\s+/)].some((p) => companyNameKey(p) === k));
}
