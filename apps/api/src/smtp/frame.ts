import { MAIL_LOOKS, defaultMailTemplate, escapeHtml, htmlToText, isCompleteMail, mailLayout, mailPreheader, mailTitle, type MailLook } from "@sampbidx/core";
import type { MailAttachment } from "./smtp.service";
import { MAIL_ART as SCENES } from "./mail-art";
import { MAIL_APP_LOGOS } from "./mail-app-logos";

const MAIL_ART: Record<string, string> = { ...SCENES, ...MAIL_APP_LOGOS };

const webOrigin = () => process.env.WEB_ORIGIN ?? "http://localhost:3000";

/** templateKey of a message that already has its own complete design (the visual quotation mailer). */
export const DESIGNED = "DESIGNED";

/** templateKey of a message the sender wants without logo, colours and frame. */
export const PLAIN = "PLAIN";

type Row = { kind: string; templateKey: string | null };
/** Which design a message has. Quotations made in the visual mailer keep the design chosen there. */
export function designKey(m: Row): string | null {
  if (m.templateKey) return m.templateKey;
  if (m.kind === "QUOTATION") return DESIGNED;
  return MAIL_LOOKS[m.kind] ? m.kind : null;
}
const lookFor = (key: string | null): MailLook | null => (key ? MAIL_LOOKS[key] ?? defaultMailTemplate(key)?.look ?? null : null);

export interface Branding { displayName?: string; accent?: string; logoUrl?: string }
export const brandOf = (tenant: { name: string; branding: unknown } | null | undefined) => {
  const b = (tenant?.branding ?? {}) as Branding;
  return { brand: b.displayName || tenant?.name || "SampBidX", accent: b.accent || undefined, logoUrl: b.logoUrl?.startsWith("/") ? `${webOrigin()}${b.logoUrl}` : b.logoUrl || undefined };
};

/** Adds the sender's signature. A designed e-mail takes it inside its page, in the place of its signature section. */
export function signMail(html: string, signature: string): string {
  const block = `<div class="sbx-signature" style="margin-top:18px">${signature}</div>`;
  if (!isCompleteMail(html)) return `${html}${block}`;
  if (html.includes("sbx-signature")) return html;
  // The signature section of the design keeps its greeting and shows the sender's own signature.
  const own = /(<div class="sbx-sign"[^>]*>)([\s\S]*?)<\/div>/i;
  if (own.test(html)) return html.replace(own, (_, open: string, inner: string) => `${open}${inner.split("<span")[0]}<div class="sbx-signature" style="margin-top:8px">${signature}</div></div>`);
  return html.replace(/<\/body>(?![\s\S]*<\/body>)/i, `<div style="max-width:620px;margin:0 auto;padding:0 28px 28px;font-family:Arial,sans-serif">${block}</div></body>`);
}

/** Puts the organisation's design around a stored body. A body that already is a complete e-mail stays as it is. */
export function frameMail(m: Row & { subject: string }, body: { html: string | null; text: string | null }, brand: ReturnType<typeof brandOf>): string | null {
  const key = designKey(m);
  const html = body.html ?? (body.text ? `<p>${escapeHtml(body.text).replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}" style="color:#c2410c">${u}</a>`).replace(/\n/g, "<br>")}</p>` : null);
  if (html && key === PLAIN) {
    // A designed page becomes the plain letter it contains.
    const letter = isCompleteMail(html) ? `<p>${escapeHtml(htmlToText(html)).replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}">${u}</a>`).replace(/\n{2,}/g, "</p><p>").replace(/\n/g, "<br>")}</p>` : html;
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(m.subject)}</title></head><body style="margin:0;padding:20px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#1f2937"><div style="max-width:640px">${letter}</div></body></html>`;
  }
  if (!html || key === DESIGNED || /<html[\s>]/i.test(html)) return html;
  const look = lookFor(key);
  const internal = m.kind === "NOTIFICATION" || m.kind === "REPORT";
  return mailLayout(html, {
    ...brand, look, title: look ? (look.title ? mailTitle(look, {}, m.subject) : m.subject) : undefined, preheader: mailPreheader(body.text || htmlToText(html)),
    footer: internal ? "You received this e-mail because of your SampBidX account. You can choose which e-mails you get under Account > Notifications." : m.kind === "TEST" ? undefined : `Sent by ${brand.brand}.`,
  });
}

const ART = /cid:sbx-([a-z]+)/g;
/** The pictures of the design travel inside the message: nothing has to be loaded from a server, so they always show. */
export function artAttachments(html: string | null): (MailAttachment & { contentDisposition: "inline" })[] {
  const names = [...new Set([...(html ?? "").matchAll(ART)].map((m) => m[1]))].filter((n) => MAIL_ART[n]);
  return names.map((n) => ({ filename: `${n}.png`, content: Buffer.from(MAIL_ART[n], "base64"), contentType: "image/png", cid: `sbx-${n}`, contentDisposition: "inline" }));
}
/** The same pictures for showing a message in the browser. */
export const artForScreen = (html: string) => html.replace(ART, (whole, n: string) => (MAIL_ART[n] ? `data:image/png;base64,${MAIL_ART[n]}` : whole));
