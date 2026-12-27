/**
 * The look of every e-mail SampBidX sends: a colourful header with a picture, the organisation's name or logo, building
 * blocks for the body and a footer. Everything is built from tables with inline styles and plain fallback colours, so
 * Outlook, Gmail, Apple Mail and phones all show it properly. Pictures travel inside the message (cid:sbx-<name>).
 */

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

export const MAIL_ART_NAMES = ["crown", "admin", "member", "rocket", "hourglass", "mailcheck", "key", "lock", "shield", "ticket", "building", "alert", "resend", "pause", "done", "back", "inbox", "task", "send", "gavel", "clock", "chat", "bell", "chart", "handshake", "order", "quote", "plug"] as const;
export type MailArt = (typeof MAIL_ART_NAMES)[number];
export type MailTone = "orange" | "violet" | "indigo" | "blue" | "teal" | "green" | "amber" | "red";
/** What the header shows. The title may hold {{placeholders}}; an empty one stands for the subject of the message. */
export interface MailLook { art: MailArt; tone: MailTone; eyebrow: string; title: string }

interface Palette { main: string; stops: [string, string, string]; soft: string }
const TONES: Record<MailTone, Palette> = {
  orange: { main: "#c2410c", stops: ["#b91c1c", "#ea580c", "#d97706"], soft: "#fff5ee" },
  violet: { main: "#6d28d9", stops: ["#4f46e5", "#7c3aed", "#db2777"], soft: "#f6f1ff" },
  indigo: { main: "#4338ca", stops: ["#312e81", "#4f46e5", "#0284c7"], soft: "#f0f1ff" },
  blue: { main: "#1d4ed8", stops: ["#1e3a8a", "#2563eb", "#0891b2"], soft: "#eef4ff" },
  teal: { main: "#0f766e", stops: ["#0f766e", "#0e7490", "#2563eb"], soft: "#ecfbf9" },
  green: { main: "#047857", stops: ["#065f46", "#059669", "#0d9488"], soft: "#ecfdf5" },
  amber: { main: "#b45309", stops: ["#92400e", "#c2570c", "#be123c"], soft: "#fff8eb" },
  red: { main: "#be123c", stops: ["#881337", "#be123c", "#c2410c"], soft: "#fff1f3" },
};
/** These say something by their colour (all good, take care, stopped), so the organisation's colour does not replace them. */
const MEANING: MailTone[] = ["green", "amber", "red"];

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hex = (c: number[]) => `#${c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("")}`;
const mix = (a: string, b: string, t: number) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v + (y[i] - v) * t)); };
/** Contrast of white text on a colour. */
export function whiteContrast(color: string): number {
  const [r, g, b] = rgb(color).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
}
/** Darkens a colour just enough for white text to be readable on it, and for the colour to be readable on white. */
function readable(color: string, min = 4.6): string {
  let c = color;
  for (let i = 0; i < 30 && whiteContrast(c) < min; i++) c = mix(c, "#000000", 0.06);
  return c;
}
/** Turns the hue a little, for a gradient that still belongs to the same brand. */
function turn(color: string, degrees: number): string {
  const [r, g, b] = rgb(color).map((v) => v / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
  if (!d) return color;
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = ((max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 + degrees + 360) % 360;
  const k = (n: number) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  return hex([0, 8, 4].map((n) => 255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)))));
}
function palette(tone: MailTone, accent?: string): Palette {
  if (!accent || !/^#[0-9a-f]{6}$/i.test(accent) || MEANING.includes(tone)) return TONES[tone];
  const main = readable(accent.toLowerCase());
  return { main, stops: [mix(main, "#0f172a", 0.35), main, readable(turn(main, 32))], soft: mix(main, "#ffffff", 0.93) };
}

// ------------------------------------------------------------------ building blocks. INK and SOFT become the colours of the message.

const INK = "#c2410c";
const SOFT = "#fff4ed";
const T = `cellpadding="0" cellspacing="0" border="0"`;

/** A button that also looks like one in Outlook: the colour sits on the table cell, not only on the link. */
export const mailButton = (href: string, label: string) => `<table ${T} align="center" style="margin:28px auto"><tr><td align="center" bgcolor="${INK}" style="border-radius:14px;background:${INK}"><a href="${href}" target="_blank" style="display:inline-block;padding:16px 38px;font-size:16px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:14px">${label}&nbsp;&nbsp;&rarr;</a></td></tr></table>`;
export const mailLink = (v: string) => `<a href="${v}" style="color:${INK};word-break:break-all">${v}</a>`;
export const mailPlainLink = (v: string) => `<p style="font-size:13px;color:#64748b">If the button does not work, copy this address into your browser:<br>${mailLink(v)}</p>`;
export const mailSmall = (s: string) => `<p style="color:#64748b;font-size:13px">${s}</p>`;
export const mailFacts = (rows: [string, string][]) => `<table width="100%" ${T} bgcolor="${SOFT}" style="margin:22px 0;background:${SOFT};border-radius:16px"><tr><td style="padding:10px 22px"><table width="100%" ${T}>${rows.map(([k, v], i) => { const line = i ? "border-top:1px solid #e2e8f0;" : ""; return `<tr><td class="k" valign="top" style="${line}padding:11px 14px 11px 0;font-size:13px;color:#64748b;width:38%">${k}</td><td class="v" valign="top" style="${line}padding:11px 0;font-size:14px;font-weight:700;color:#0f172a;word-break:break-word">${v}</td></tr>`; }).join("")}</table></td></tr></table>`;
export const mailSteps = (list: string[], title = "How to get started") => `<p style="margin:26px 0 10px;font-size:16px;font-weight:800;color:#0f172a">${title}</p><table ${T}>${list.map((s, i) => `<tr><td valign="top" width="42" style="width:42px;min-width:42px;padding:6px 14px 6px 0"><table ${T}><tr><td align="center" width="28" height="28" bgcolor="${INK}" style="width:28px;min-width:28px;height:28px;border-radius:14px;background:${INK};color:#ffffff;font-size:13px;font-weight:800;line-height:28px">${i + 1}</td></tr></table></td><td valign="top" style="padding:9px 0 6px;font-size:14px;color:#334155">${s}</td></tr>`).join("")}</table>`;
export const mailCode = (v: string, label = "Your code") => `<table width="100%" ${T} bgcolor="${SOFT}" style="margin:24px 0;background:${SOFT};border:2px dashed ${INK};border-radius:18px"><tr><td align="center" style="padding:22px 12px 24px"><div style="font-size:12px;font-weight:700;letter-spacing:2px;color:#64748b;text-transform:uppercase">${label}</div><div class="code" style="padding-top:8px;font-size:38px;line-height:1.2;font-weight:800;letter-spacing:10px;color:${INK}">${v}</div></td></tr></table>`;
export const mailNote = (s: string) => `<table width="100%" ${T} bgcolor="${SOFT}" style="margin:22px 0;background:${SOFT}"><tr><td style="border-left:4px solid ${INK};padding:14px 18px;font-size:14px;color:#334155">${s}</td></tr></table>`;
/** Official logos of the connected applications. Mail programs do not play animated drawings, so these are still pictures, made for light backgrounds. */
const APP_LOGOS: Record<string, [name: string, width: number]> = { sampforce: ["SampForce", 178], samptrek: ["SampTrek", 179], sampconnect: ["SampConnect", 48] };
export function mailAppLogo(app: string | null | undefined): string | undefined {
  const key = (app ?? "").toLowerCase(), l = APP_LOGOS[key];
  return l && `<img src="cid:sbx-${key}" alt="${l[0]}" width="${l[1]}" height="48" style="display:block;border:0;margin:0 0 10px">`;
}
/** A list of things to look at, each with its own link. Values must already be escaped. */
export const mailCards = (items: { text: string; href?: string; action?: string; /** Picture of the message, already framed as an img tag by mailAppLogo */ logo?: string }[]) => items.map((i) => `<table width="100%" ${T} bgcolor="${SOFT}" style="margin:12px 0;background:${SOFT};border-radius:14px"><tr><td style="padding:16px 20px;font-size:15px;font-weight:600;color:#0f172a">${i.logo ?? ""}${i.text}${i.href ? `<div style="padding-top:8px"><a href="${i.href}" target="_blank" style="font-size:14px;font-weight:700;color:${INK};text-decoration:none">${i.action ?? "Open"} &rarr;</a></div>` : ""}</td></tr></table>`).join("");
/** A table of figures. Cells must already be escaped; `right` lists the columns that hold numbers. */
export const mailTable = (head: string[], rows: string[][], right: number[] = [], total?: [string, string]) => `<div style="margin:22px 0"><table width="100%" ${T} style="border-radius:14px;overflow:hidden;font-size:13px"><tr>${head.map((h, i) => `<td bgcolor="${INK}" align="${right.includes(i) ? "right" : "left"}" style="background:${INK};padding:11px 12px;font-weight:700;color:#ffffff">${h}</td>`).join("")}</tr>${rows.map((r, n) => { const bg = n % 2 ? "#ffffff" : SOFT; return `<tr>${r.map((c, i) => `<td bgcolor="${bg}" align="${right.includes(i) ? "right" : "left"}" valign="top" style="background:${bg};padding:11px 12px;color:#0f172a">${c}</td>`).join("")}</tr>`; }).join("")}</table>${total ? `<table width="100%" ${T} style="margin-top:12px"><tr><td align="right" style="padding:8px 12px;font-size:14px;color:#64748b">${total[0]}</td><td align="right" width="1%" style="padding:8px 12px;font-size:20px;font-weight:800;color:${INK};white-space:nowrap">${total[1]}</td></tr></table>` : ""}</div>`;

// ------------------------------------------------------------------ headers of the messages that are not in the template list

export const MAIL_LOOKS: Record<string, MailLook> = {
  NOTIFICATION: { art: "bell", tone: "violet", eyebrow: "Notification", title: "Something new for you" },
  REPORT: { art: "chart", tone: "blue", eyebrow: "Scheduled report", title: "" },
  FOLLOW_UP: { art: "chat", tone: "indigo", eyebrow: "Follow-up", title: "" },
  QUOTATION: { art: "quote", tone: "indigo", eyebrow: "Quotation", title: "" },
  VENDOR_RFQ: { art: "handshake", tone: "teal", eyebrow: "Request for quotation", title: "You are invited to quote" },
  VENDOR_REMINDER: { art: "clock", tone: "amber", eyebrow: "Reminder", title: "Your quotation is due soon" },
  VENDOR_PO: { art: "order", tone: "green", eyebrow: "Purchase order", title: "You have a new purchase order" },
  TEST: { art: "plug", tone: "green", eyebrow: "Test e-mail", title: "Your mail connection works" },
};

export interface MailFrame { brand?: string; footer?: string; accent?: string; logoUrl?: string; preheader?: string; look?: Omit<MailLook, "title"> | null; title?: string }

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0]).join("").toUpperCase();

/**
 * The finished e-mail around a body. With a look it gets the large coloured header; without one it is a letter on the
 * organisation's letterhead, for messages people write themselves.
 */
export function mailLayout(bodyHtml: string, o: MailFrame = {}): string {
  const own = !!o.brand && o.brand !== "SampBidX";
  const brand = esc(o.brand || "SampBidX");
  const p = palette(o.look?.tone ?? "orange", o.accent);
  const letterhead = o.accent ? palette("orange", o.accent) : p;
  const body = bodyHtml.replace(/#c2410c/gi, p.main).replace(/#fff4ed/gi, p.soft);
  const logo = o.logoUrl && /^https:\/\//i.test(o.logoUrl)
    ? `<img src="${esc(o.logoUrl)}" alt="${brand}" height="40" style="display:block;height:40px;max-width:240px;border:0">`
    : own ? `<table ${T}><tr><td align="center" width="40" height="40" bgcolor="${letterhead.main}" style="width:40px;height:40px;border-radius:12px;background:${letterhead.main};color:#ffffff;font-size:15px;font-weight:800;line-height:40px">${esc(initials(o.brand as string))}</td><td style="padding-left:12px;font-size:19px;font-weight:800;color:#0f172a">${brand}</td></tr></table>`
      : `<img src="cid:sbx-logo" alt="SampBidX" width="166" height="42" style="display:block;border:0">`;
  const hero = o.look ? `<tr><td class="hero" align="center" bgcolor="${p.main}" style="background:${p.main};background-image:linear-gradient(125deg,${p.stops.join(",")});padding:34px 32px 38px">
<img src="cid:sbx-${o.look.art}" alt="" width="440" style="display:block;width:100%;max-width:440px;height:auto;border:0">
<div style="padding-top:22px;font-size:12px;font-weight:700;letter-spacing:3px;text-transform:uppercase;color:#ffffff">${esc(o.look.eyebrow)}</div>
<h1 class="title" style="margin:8px 0 0;font-size:30px;line-height:1.25;font-weight:800;color:#ffffff">${esc(o.title || o.look.eyebrow)}</h1></td></tr>`
    : `<tr><td height="6" bgcolor="${p.main}" style="height:6px;font-size:0;line-height:0;background:${p.main};background-image:linear-gradient(90deg,${p.stops.join(",")})">&nbsp;</td></tr>`;
  const strip = ["#f97316", "#ef4444", "#a855f7", "#3b82f6", "#14b8a6"].map((c) => `<td width="20%" height="5" bgcolor="${c}" style="height:5px;font-size:0;line-height:0;background:${c}">&nbsp;</td>`).join("");
  const footer = o.footer ?? "You received this e-mail because of your SampBidX account.";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${brand}</title>
<style>@media (max-width:600px){.wrap{padding:0 0 24px !important}.brand{padding:18px 20px !important}.card{border-radius:0 !important}.hero{padding:26px 18px 30px !important}.title{font-size:25px !important}.pad{padding:28px 22px !important}.k,.v{display:block !important;width:auto !important}.k{padding:11px 0 0 !important}.v{border-top:0 !important;padding:2px 0 11px !important}.code{font-size:32px !important;letter-spacing:7px !important}}</style></head>
<body style="margin:0;padding:0;background:#eef1f8;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
${o.preheader ? `<div style="display:none;max-height:0;overflow:hidden;font-size:1px;line-height:1px;color:#eef1f8">${esc(o.preheader)}</div>` : ""}<table width="100%" ${T} bgcolor="#eef1f8" style="background:#eef1f8"><tr><td class="wrap" align="center" style="padding:28px 12px 36px">
<table width="620" ${T} style="max-width:620px;width:100%"><tr><td class="brand" style="padding:0 6px 20px">${logo}</td></tr><tr><td>
<table class="card" width="100%" ${T} bgcolor="#ffffff" style="width:100%;background:#ffffff;border-radius:24px;overflow:hidden">${hero}
<tr><td class="pad" style="padding:36px 40px;color:#334155;font-size:15px;line-height:1.65">${body}</td></tr>
<tr><td><table width="100%" ${T}><tr>${strip}</tr></table></td></tr></table></td></tr>
<tr><td align="center" style="padding:24px 24px 0;color:#64748b;font-size:12px;line-height:1.7"><b style="color:#334155">${brand}</b><br>${esc(footer)}</td></tr></table>
</td></tr></table></body></html>`;
}
