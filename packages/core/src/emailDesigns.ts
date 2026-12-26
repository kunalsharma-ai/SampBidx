/**
 * The visual e-mail designs of the Templates & Design Studio.
 *
 * A template is a list of blocks (EmailDoc). A design decides how the header, the title, the facts, the buttons and the
 * footer are built, so two designs differ in structure and not only in colour. The result is one complete HTML document
 * made of tables with inline styles, which mail programs show reliably, with the {{placeholders}} still in it.
 */
import { isHex, mixHex, readableOn, turnHue, underWhite } from "./colors";
import { contrastRatio, inkFor } from "./themes";
import { escapeHtml } from "./mail";

export const EMAIL_BLOCKS = {
  hero: "Title banner", heading: "Heading", text: "Text", button: "Button", buttons: "Two buttons", image: "Image", banner: "Banner", facts: "Details", table: "Table", pricing: "Price table",
  columns: "Two columns", steps: "Steps", note: "Information card", code: "Code", badge: "Badge", quote: "Quote", stats: "Key figures", divider: "Divider", spacer: "Space", social: "Social icons",
  contact: "Contact details", signature: "Signature", attachments: "Attached files", html: "Own HTML",
} as const;
export type EmailBlockKind = keyof typeof EMAIL_BLOCKS;
export interface BlockStyle { bg?: string; bg2?: string; color?: string; accent?: string; align?: "left" | "center" | "right"; size?: number; padY?: number; padX?: number; radius?: number; border?: string; font?: string; shape?: ButtonShape; width?: number }
export interface BlockWhen { key: string; op: "filled" | "is" | "not"; value?: string }
export interface EmailBlock {
  id: string; kind: EmailBlockKind; data: Record<string, unknown>; style?: BlockStyle;
  /** Shown only when this is true for the message */
  when?: BlockWhen;
  /** A shared component; `detached` keeps this template's own version of it */
  component?: string; detached?: boolean;
}
export type ButtonShape = "pill" | "rounded" | "square" | "outline" | "underline" | "block";
export interface EmailSettings {
  /** Colours follow the organisation's branding */
  useBrand: boolean; primary?: string; secondary?: string; accent?: string; page?: string; card?: string; text?: string;
  font?: string; headFont?: string; size?: number; width?: number; radius?: number; buttons?: ButtonShape;
  /** Height of the space around the logo */
  headerHeight?: number; headerAlign?: "left" | "center" | "right"; showHeader?: boolean; showFooter?: boolean; tagline?: string; footerText?: string; social?: { network: string; url: string }[];
  headerComponent?: string; footerComponent?: string;
}
export interface EmailDoc { v: 1; design: string; settings: EmailSettings; blocks: EmailBlock[] }
export interface EmailBrand { name?: string; accent?: string; secondary?: string; social?: { network: string; url: string }[] }

export const EMAIL_FONTS: { key: string; name: string; stack: string }[] = [
  { key: "segoe", name: "Segoe / Roboto", stack: "'Segoe UI',Roboto,Helvetica,Arial,sans-serif" }, { key: "helvetica", name: "Helvetica", stack: "'Helvetica Neue',Helvetica,Arial,sans-serif" },
  { key: "arial", name: "Arial", stack: "Arial,Helvetica,sans-serif" }, { key: "verdana", name: "Verdana", stack: "Verdana,Geneva,sans-serif" }, { key: "trebuchet", name: "Trebuchet", stack: "'Trebuchet MS',Tahoma,Arial,sans-serif" },
  { key: "tahoma", name: "Tahoma", stack: "Tahoma,Verdana,Arial,sans-serif" }, { key: "georgia", name: "Georgia", stack: "Georgia,'Times New Roman',serif" }, { key: "palatino", name: "Palatino", stack: "'Palatino Linotype',Palatino,Georgia,serif" },
  { key: "times", name: "Times", stack: "'Times New Roman',Times,serif" }, { key: "mono", name: "Courier", stack: "'Courier New',Courier,monospace" },
];
const fontOf = (k: string | undefined, other: string) => EMAIL_FONTS.find((f) => f.key === k)?.stack ?? other;

type Header = "left" | "center" | "split" | "band" | "letterhead" | "minimal" | "frame" | "tiles" | "festive" | "bar";
type Hero = "photo" | "plain" | "gold" | "gradient" | "serif" | "mosaic" | "split" | "animated" | "garland" | "formal";
type Facts = "panel" | "lines" | "ledger" | "cards" | "grid" | "table";
export interface EmailDesign {
  key: string; name: string; description: string; tags: string[]; font: string; headFont: string; primary: string; secondary: string; accent: string; page: string; card: string; text: string; muted: string;
  radius: number; width: number; buttons: ButtonShape; header: Header; hero: Hero; facts: Facts; footer: "light" | "dark" | "center" | "legal" | "strip" | "festive"; order: "text" | "facts" | "action"; divider: "line" | "dots" | "double" | "gold" | "strip";
}
const d = (x: EmailDesign) => x;
export const EMAIL_DESIGNS: EmailDesign[] = [
  d({ key: "corporate", name: "Premium Corporate", description: "Deep navy title band with a side stripe, details in a panel, dark footer.", tags: ["Client", "Formal"], font: "segoe", headFont: "segoe", primary: "#1e3a8a", secondary: "#0f172a", accent: "#0ea5e9", page: "#e9eef6", card: "#ffffff", text: "#1f2937", muted: "#5b6579", radius: 14, width: 640, buttons: "rounded", header: "split", hero: "photo", facts: "panel", footer: "dark", order: "text", divider: "line" }),
  d({ key: "minimal", name: "Modern Minimal", description: "White space, large type, thin lines and a quiet outlined button.", tags: ["Clean"], font: "helvetica", headFont: "helvetica", primary: "#111827", secondary: "#6b7280", accent: "#2563eb", page: "#ffffff", card: "#ffffff", text: "#111827", muted: "#6b7280", radius: 0, width: 580, buttons: "outline", header: "minimal", hero: "plain", facts: "lines", footer: "light", order: "text", divider: "line" }),
  d({ key: "luxury", name: "Luxury Professional", description: "Black and gold, centred serif title in a fine frame.", tags: ["Client", "Premium"], font: "georgia", headFont: "palatino", primary: "#b08d3c", secondary: "#14110b", accent: "#d9b966", page: "#17140e", card: "#fffdf7", text: "#2b2619", muted: "#756b52", radius: 0, width: 620, buttons: "square", header: "frame", hero: "gold", facts: "ledger", footer: "center", order: "text", divider: "gold" }),
  d({ key: "gradient", name: "Gradient Modern", description: "Full-width gradient with a floating card and pill buttons.", tags: ["Modern"], font: "segoe", headFont: "trebuchet", primary: "#6d28d9", secondary: "#db2777", accent: "#06b6d4", page: "#f3f0ff", card: "#ffffff", text: "#1e1b3a", muted: "#6b6788", radius: 26, width: 640, buttons: "pill", header: "band", hero: "gradient", facts: "cards", footer: "center", order: "action", divider: "dots" }),
  d({ key: "elegant", name: "Elegant Business", description: "Letterhead with serif headings, warm paper and soft green.", tags: ["Client", "Letter"], font: "georgia", headFont: "georgia", primary: "#2f5d50", secondary: "#a6804f", accent: "#a6804f", page: "#f4f0e8", card: "#fffefb", text: "#2c2a26", muted: "#7a7365", radius: 4, width: 620, buttons: "underline", header: "letterhead", hero: "serif", facts: "ledger", footer: "legal", order: "text", divider: "double" }),
  d({ key: "creative", name: "Creative & Colorful", description: "A mosaic of colours, bold type, details as bright tiles.", tags: ["Lively"], font: "trebuchet", headFont: "trebuchet", primary: "#e11d48", secondary: "#7c3aed", accent: "#f59e0b", page: "#fff7ed", card: "#ffffff", text: "#27212e", muted: "#6f6478", radius: 20, width: 640, buttons: "pill", header: "tiles", hero: "mosaic", facts: "grid", footer: "strip", order: "text", divider: "strip" }),
  d({ key: "executive", name: "Executive Professional", description: "Two-column title with a dark side panel, the key facts first.", tags: ["Client", "Internal"], font: "arial", headFont: "arial", primary: "#0f766e", secondary: "#13262f", accent: "#14b8a6", page: "#eef2f3", card: "#ffffff", text: "#1c2b33", muted: "#5b6b73", radius: 8, width: 660, buttons: "square", header: "bar", hero: "split", facts: "table", footer: "legal", order: "facts", divider: "line" }),
  d({ key: "animated", name: "Modern Animated", description: "Moving light in the title and a gently pulsing button. Mail programs without animation show a still picture.", tags: ["Modern", "Animated"], font: "segoe", headFont: "segoe", primary: "#0284c7", secondary: "#4f46e5", accent: "#22d3ee", page: "#0b1226", card: "#ffffff", text: "#16203a", muted: "#5d6884", radius: 22, width: 640, buttons: "pill", header: "center", hero: "animated", facts: "cards", footer: "center", order: "action", divider: "dots" }),
  d({ key: "festive", name: "Festive Special", description: "A garland of lights, warm colours and a celebration footer.", tags: ["Seasonal"], font: "trebuchet", headFont: "georgia", primary: "#b91c1c", secondary: "#166534", accent: "#eab308", page: "#fdf2e3", card: "#fffdf8", text: "#3a2417", muted: "#83695a", radius: 18, width: 620, buttons: "rounded", header: "festive", hero: "garland", facts: "panel", footer: "festive", order: "text", divider: "gold" }),
  d({ key: "formal", name: "Clean & Formal", description: "A plain business letter with a reference table and legal footer.", tags: ["Letter", "Formal"], font: "arial", headFont: "arial", primary: "#1f2937", secondary: "#4b5563", accent: "#1d4ed8", page: "#f3f4f6", card: "#ffffff", text: "#1f2937", muted: "#4b5563", radius: 0, width: 640, buttons: "square", header: "left", hero: "formal", facts: "table", footer: "legal", order: "facts", divider: "line" }),
];
export const emailDesign = (key: string | null | undefined): EmailDesign => EMAIL_DESIGNS.find((x) => x.key === key) ?? EMAIL_DESIGNS[0];

// ------------------------------------------------------------------ rendering

const T = `cellpadding="0" cellspacing="0" border="0" role="presentation"`;
const str = (v: unknown, other = "") => (typeof v === "string" ? v : typeof v === "number" ? String(v) : other);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const plain = (v: unknown) => escapeHtml(str(v));
/** An address in a link or picture: only safe kinds, or a placeholder that holds one. */
export function mailUrl(v: unknown): string {
  const u = str(v).trim();
  if (/^\{\{\s*[a-z_]+\s*\}\}$/.test(u)) return u;
  if (/^(https?:|mailto:|tel:)/i.test(u) || /^\/api\/(public\/assets|files)\/[0-9a-f-]+/i.test(u)) return escapeHtml(u);
  if (/^data:image\/(png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i.test(u)) return u;
  return "";
}
/** Without this value the message makes no sense, so the button stays and an empty value stops the sending. */
const MUST_HAVE = new Set(["activation_url", "reset_password_url", "invitation_url", "verification_code"]);
const loneKey = (v: unknown) => { const m = /^\s*(?:<[^>]+>)*\{\{\s*([a-z_]+)\s*\}\}(?:<\/[^>]+>)*\s*$/.exec(str(v)); return m && !MUST_HAVE.has(m[1]) ? m[1] : null; };
const onlyIf = (key: string | null, html: string) => (key ? `{{#if ${key}}}${html}{{/if}}` : html);
/** Text written by people: only simple formatting survives. */
export const richText = (v: unknown) => str(v).replace(/<(?!\/?(?:b|strong|i|em|u|s|br|a|ul|ol|li|p|span|sub|sup)\b)[^>]*>/gi, "").replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "").replace(/javascript:/gi, "");

interface Look extends EmailDesign { fontStack: string; headStack: string; soft: string; line: string; onPrimary: string; link: string; size: number; dark: boolean; headerHeight: number; tagline: string }
function lookOf(doc: EmailDoc, brand: EmailBrand): Look {
  const base = emailDesign(doc.design), s = doc.settings; const pick = (v: string | undefined, other: string) => (isHex(v) ? v : other);
  // Black and gold stays black and gold: a brand colour takes the place of the design's main colour everywhere else.
  const brandMain = s.useBrand && isHex(brand.accent) && base.key !== "luxury" ? brand.accent : null;
  const primary = pick(s.primary, brandMain ?? base.primary);
  const secondary = pick(s.secondary, brandMain ? (isHex(brand.secondary) ? brand.secondary : ["gradient", "creative", "animated"].includes(base.key) ? turnHue(primary, 40) : mixHex(primary, "#0b1020", 0.62)) : base.secondary);
  const card = pick(s.card, base.card), text = readableOn(pick(s.text, base.text), card, 7); const accent = pick(s.accent, base.accent);
  return {
    ...base, primary, secondary, accent, card, text, page: pick(s.page, base.page), muted: readableOn(base.muted, card), radius: s.radius ?? base.radius, width: Math.min(760, Math.max(480, s.width ?? base.width)), buttons: s.buttons ?? base.buttons,
    fontStack: fontOf(s.font ?? base.font, EMAIL_FONTS[0].stack), headStack: fontOf(s.headFont ?? base.headFont, EMAIL_FONTS[0].stack), size: Math.min(20, Math.max(12, s.size ?? 15)),
    soft: mixHex(primary, card, 0.93), line: mixHex(text, card, 0.86), onPrimary: inkFor(primary), link: readableOn(primary, card), dark: contrastRatio("#ffffff", card) > 7, headerHeight: s.headerHeight ?? 24, tagline: str(s.tagline),
  };
}
const gradient = (angle: number, ...c: string[]) => `background:${c[0]};background-image:linear-gradient(${angle}deg,${c.join(",")})`;

/** The organisation's logo, or its name when there is none. Filled in when the message is sent, so a new logo shows at once. */
const logo = (L: Look, on: "light" | "dark", align: "left" | "center" | "right" = "left", h = 38) => {
  const c = on === "dark" ? "#ffffff" : readableOn(L.primary, L.card);
  const img = `<img src="{{organization_logo}}" alt="{{organization_name}}" height="${h}" style="display:${align === "center" ? "inline-block" : "block"};height:${h}px;max-width:220px;border:0">`;
  return `{{#if organization_logo}}${on === "dark" ? `<span style="display:inline-block;background:#ffffff;border-radius:8px;padding:7px 11px">${img}</span>` : img}{{else}}<span style="font-family:${L.headStack};font-size:${Math.round(h / 1.9)}px;font-weight:bold;color:${c};letter-spacing:.2px">{{organization_name}}</span>{{/if}}`;
};
const strip = (colors: string[], h = 5) => `<table width="100%" ${T}><tr>${colors.map((c) => `<td height="${h}" bgcolor="${c}" style="height:${h}px;font-size:0;line-height:0;background:${c}">&nbsp;</td>`).join("")}</tr></table>`;
const FEST = ["#dc2626", "#eab308", "#16a34a", "#f97316", "#0891b2"];
const lights = (n = 13) => `<table width="100%" ${T}><tr>${Array.from({ length: n }, (_, i) => `<td align="center" style="font-size:0;line-height:0;padding:0 2px"><table ${T} align="center"><tr><td width="2" height="${i % 2 ? 14 : 8}" bgcolor="#8a6a4a" style="width:2px;height:${i % 2 ? 14 : 8}px;font-size:0;line-height:0">&nbsp;</td></tr></table><div class="sbx-blink${i % 3}" style="width:13px;height:17px;border-radius:50% 50% 55% 55%;background:${FEST[i % 5]};margin:0 auto;font-size:0;line-height:0">&nbsp;</div></td>`).join("")}</tr></table>`;

function header(L: Look, s: EmailSettings): string {
  const pad = Math.max(8, Math.min(60, L.headerHeight)); const align = s.headerAlign; const tag = (c: string) => (L.tagline ? `<div style="padding-top:4px;font-size:12px;color:${c}">${plain(L.tagline)}</div>` : "");
  const row = (inner: string, css = "") => `<tr><td class="sbx-pad" align="${align ?? "left"}" style="padding:${pad}px 36px;${css}">${inner}</td></tr>`;
  switch (L.header) {
    case "center": return `<tr><td align="${align ?? "center"}" class="sbx-pad" style="padding:${pad}px 36px;background:${L.card}">${logo(L, "light", "center")}${tag(L.muted)}</td></tr>`;
    case "split": return `<tr><td class="sbx-pad" style="padding:${pad}px 36px;background:${L.card}"><table width="100%" ${T}><tr><td align="${align ?? "left"}">${logo(L, "light", align ?? "left")}</td><td align="right" style="font-size:12px;line-height:1.5;color:${L.muted}">${L.tagline ? plain(L.tagline) : "{{#if organization_website}}{{organization_website}}{{/if}}"}</td></tr></table></td></tr>`;
    case "band": return `<tr><td align="${align ?? "center"}" class="sbx-pad" style="padding:${pad}px 36px 0;${gradient(120, underWhite(L.primary), underWhite(L.secondary))}">${logo(L, "dark", "center")}${tag("#ffffff")}</td></tr>`;
    case "letterhead": return `<tr><td align="${align ?? "center"}" class="sbx-pad" style="padding:${pad + 8}px 36px ${pad}px;border-bottom:3px double ${L.accent}">${logo(L, "light", "center", 44)}<div style="padding-top:8px;font-size:12px;letter-spacing:.4px;color:${L.muted}">${L.tagline ? plain(L.tagline) : "{{#if organization_address}}{{organization_address}}{{/if}}"}</div></td></tr>`;
    case "minimal": return row(logo(L, "light", align ?? "left", 30) + tag(L.muted), "padding-bottom:8px");
    case "frame": return `<tr><td align="${align ?? "center"}" class="sbx-pad" bgcolor="${L.secondary}" style="padding:${pad + 4}px 36px ${pad}px;background:${L.secondary}">${logo({ ...L, primary: L.accent, card: L.secondary }, "light", "center", 40)}<div style="padding-top:10px;font-size:12px;letter-spacing:3px;color:${L.accent}">&#9472;&#9472;&#9472;&#9472;&nbsp;&#9670;&nbsp;&#9472;&#9472;&#9472;&#9472;</div>${tag(L.accent)}</td></tr>`;
    case "tiles": return `<tr><td>${strip([L.primary, L.accent, L.secondary, "#16a34a", "#0ea5e9"], 10)}</td></tr>${row(logo(L, "light", align ?? "left") + tag(L.muted))}`;
    case "festive": return `<tr><td style="padding:0 18px">${lights()}</td></tr><tr><td align="${align ?? "center"}" class="sbx-pad" style="padding:${pad}px 36px 10px">${logo(L, "light", "center")}${tag(L.muted)}</td></tr>`;
    case "bar": return `<tr><td class="sbx-pad" bgcolor="${L.secondary}" align="${align ?? "left"}" style="padding:${Math.max(12, pad - 6)}px 28px;background:${L.secondary}">${logo(L, "dark", align ?? "left", 30)}${tag("#ffffff")}</td></tr>`;
    default: return `<tr><td class="sbx-pad" style="padding:${pad}px 36px;border-bottom:1px solid ${L.line}"><table width="100%" ${T}><tr><td align="${align ?? "left"}">${logo(L, "light", align ?? "left", 34)}${tag(L.muted)}</td><td align="right" valign="top" style="font-size:12px;color:${L.muted}">{{#if today}}{{today}}{{/if}}</td></tr></table></td></tr>`;
  }
}

function footer(L: Look, s: EmailSettings, brand: EmailBrand): string {
  const social = socialRow(s.social?.length ? s.social : brand.social ?? [], L, L.footer === "dark" ? "#cbd5e1" : L.muted);
  const contact = "{{#if organization_address}}{{organization_address}}<br>{{/if}}{{#if organization_phone}}{{organization_phone}}{{/if}}{{#if organization_email}} &nbsp;&middot;&nbsp; {{organization_email}}{{/if}}{{#if organization_website}}<br>{{organization_website}}{{/if}}";
  const own = s.footerText ? `<div style="padding-top:10px">${richText(s.footerText)}</div>` : "";
  const box = (css: string, c: string, inner: string, align = "center") => `<tr><td align="${align}" class="sbx-pad" style="padding:26px 36px;font-size:12px;line-height:1.7;color:${c};${css}">${inner}</td></tr>`;
  switch (L.footer) {
    case "dark": { const bg = underWhite(mixHex(L.secondary, "#0b1020", 0.35), 9); return box(`background:${bg}`, "#cbd5e1", `<table width="100%" ${T}><tr><td class="sbx-col" valign="top" style="font-size:12px;line-height:1.7;color:#cbd5e1"><b style="color:#ffffff;font-size:14px">{{organization_name}}</b><br>${contact}${own}</td><td class="sbx-col" align="right" valign="top">${social}</td></tr></table>`, "left"); }
    case "center": return box(L.key === "luxury" ? `background:${L.secondary}` : `border-top:1px solid ${L.line}`, L.key === "luxury" ? "#cfc4a4" : L.muted, `${social}<b style="color:${L.key === "luxury" ? L.accent : L.text}">{{organization_name}}</b><br>${contact}${own}`);
    case "legal": return box(`border-top:1px solid ${L.line}`, L.muted, `<b style="color:${L.text}">{{organization_name}}</b><br>${contact}<div style="padding-top:10px;font-size:11px">This message is meant for the person it is addressed to. If you received it by mistake, please tell the sender and delete it.</div>${own}${social}`, "left");
    case "strip": return `<tr><td>${strip([L.primary, L.accent, L.secondary, "#16a34a", "#0ea5e9"], 8)}</td></tr>${box(`background:${L.soft}`, L.muted, `<b style="color:${L.text};font-size:14px">{{organization_name}}</b><br>${contact}${own}${social}`)}`;
    case "festive": return `${box("", L.muted, `<div style="font-size:18px;letter-spacing:6px;color:${readableOn(L.accent, L.card, 2.4)}">&#10022; &#10047; &#10022;</div><b style="color:${L.text}">{{organization_name}}</b><br>${contact}${own}${social}`)}<tr><td>${strip(FEST, 7)}</td></tr>`;
    default: return box(`border-top:1px solid ${L.line}`, L.muted, `{{organization_name}}<br>${contact}${own}${social}`, "left");
  }
}
const NET: Record<string, string> = { linkedin: "in", x: "X", facebook: "f", instagram: "ig", youtube: "&#9654;", website: "www", whatsapp: "wa" };
export const SOCIAL_NETWORKS = Object.keys(NET);
function socialRow(items: { network: string; url: string }[], L: Look, c: string) {
  const ok = items.filter((i) => mailUrl(i.url) && NET[i.network]); if (!ok.length) return "";
  return `<table ${T} style="margin:10px 0" align="center"><tr>${ok.map((i) => `<td style="padding:0 4px"><table ${T}><tr><td align="center" width="30" height="30" style="width:30px;height:30px;border:1px solid ${c};border-radius:15px"><a href="${mailUrl(i.url)}" target="_blank" title="${escapeHtml(i.network)}" style="display:block;font-size:12px;font-weight:bold;line-height:28px;color:${c};text-decoration:none">${NET[i.network]}</a></td></tr></table></td>`).join("")}</tr></table>`;
}

function hero(L: Look, b: EmailBlock): string {
  const eyebrow = plain(b.data.eyebrow), title = plain(b.data.title), sub = b.data.subtitle ? richText(b.data.subtitle) : ""; const st = b.style ?? {}; const size = st.size ?? 30; const align = st.align;
  const c1 = isHex(st.bg) ? st.bg : L.primary, c2 = isHex(st.bg2) ? st.bg2 : isHex(st.bg) ? mixHex(st.bg, "#0b1020", 0.3) : L.secondary; const image = mailUrl(b.data.image);
  const h = (color: string, extra = "") => `<h1 class="sbx-title" style="margin:0;font-family:${L.headStack};font-size:${size}px;line-height:1.22;font-weight:bold;color:${isHex(st.color) ? st.color : color};${extra}">${title}</h1>`;
  const eye = (color: string, extra = "") => (eyebrow ? `<div style="padding-bottom:9px;font-size:12px;font-weight:bold;letter-spacing:2.4px;text-transform:uppercase;color:${color};${extra}">${eyebrow}</div>` : "");
  const under = (color: string) => (sub ? `<div style="padding-top:10px;font-size:15px;line-height:1.6;color:${color}">${sub}</div>` : "");
  const pic = image ? `<tr><td style="font-size:0;line-height:0"><img src="${image}" alt="" width="${L.width}" style="display:block;width:100%;height:auto;border:0"></td></tr>` : "";
  switch (L.hero) {
    case "plain": return `${pic}<tr><td class="sbx-pad" align="${align ?? "left"}" style="padding:26px 36px 6px">${eye(L.muted)}${h(L.text, `font-size:${size + 6}px;letter-spacing:-.6px`)}${under(L.muted)}<div style="padding-top:20px"><table ${T}><tr><td width="44" height="3" bgcolor="${c1}" style="width:44px;height:3px;font-size:0;line-height:0">&nbsp;</td></tr></table></div></td></tr>`;
    case "gold": return `${pic}<tr><td align="center" class="sbx-pad" bgcolor="${L.secondary}" style="padding:4px 28px 34px;background:${L.secondary}"><table width="100%" ${T}><tr><td align="${align ?? "center"}" style="border:1px solid ${L.accent};padding:34px 26px">${eye(L.accent, "letter-spacing:4px")}${h("#fffaf0", "font-weight:normal")}${under("#d8cfb6")}</td></tr></table></td></tr>`;
    case "gradient": return `<tr><td align="center" class="sbx-pad" style="padding:34px 36px 64px;${gradient(120, underWhite(c1), underWhite(c2))}">${eye("#ffffff")}${h("#ffffff", `font-size:${size + 4}px`)}${under("#ffffff")}</td></tr>${pic}<tr><td style="padding:0 34px;font-size:0;line-height:0"><table width="100%" ${T}><tr><td height="26" bgcolor="${L.card}" style="height:26px;background:${L.card};border-radius:${L.radius}px ${L.radius}px 0 0;margin-top:-26px;font-size:0;line-height:0">&nbsp;</td></tr></table></td></tr>`;
    case "serif": return `${pic}<tr><td align="${align ?? "center"}" class="sbx-pad" style="padding:36px 44px 10px">${eye(readableOn(L.accent, L.card), "font-weight:normal;letter-spacing:3px")}${h(readableOn(c1, L.card, 6), "font-weight:normal")}${under(L.muted)}</td></tr>`;
    case "mosaic": { const m = [c1, L.accent, c2, "#16a34a", "#0ea5e9", c1]; const tile = (c: string, r: string) => `<td width="16%" height="46" bgcolor="${c}" style="height:46px;background:${c};border-radius:${r};font-size:0;line-height:0">&nbsp;</td>`; return `<tr><td class="sbx-pad" style="padding:0 36px"><table width="100%" cellpadding="0" cellspacing="6" border="0" role="presentation"><tr>${m.map((c, i) => tile(c, ["23px", "0 23px 0 0", "4px", "23px 0 23px 0", "50%", "0 0 0 23px"][i])).join("")}</tr></table></td></tr>${pic}<tr><td align="${align ?? "left"}" class="sbx-pad" style="padding:18px 36px 6px">${eye(readableOn(c2, L.card))}${h(readableOn(c1, L.card), `font-size:${size + 4}px`)}${under(L.muted)}</td></tr>`; }
    case "split": return `<tr><td><table width="100%" ${T}><tr><td class="sbx-side" width="38%" valign="middle" bgcolor="${underWhite(c1)}" style="width:38%;background:${underWhite(c1)};padding:30px 28px">${image ? `<img src="${image}" alt="" width="190" style="display:block;width:100%;height:auto;border:0;border-radius:6px">` : `${eye("#ffffff")}<div style="font-family:${L.headStack};font-size:20px;line-height:1.35;font-weight:bold;color:#ffffff">{{#if bid_id}}{{bid_id}}{{else}}{{organization_name}}{{/if}}</div>`}</td><td class="sbx-side" valign="middle" align="${align ?? "left"}" bgcolor="${L.soft}" style="background:${L.soft};padding:30px 30px">${image ? eye(L.link) : ""}${h(L.text, `font-size:${size - 4}px`)}${under(L.muted)}</td></tr></table></td></tr>`;
    case "animated": return `<tr><td align="center" class="sbx-pad sbx-flow" style="padding:46px 36px 50px;${gradient(110, underWhite(c1), underWhite(c2), underWhite(L.accent), underWhite(c1))};background-size:300% 100%"><table ${T} align="center"><tr>${[0, 1, 2].map((i) => `<td style="padding:0 5px 16px"><div class="sbx-dot sbx-d${i}" style="width:10px;height:10px;border-radius:5px;background:#ffffff;font-size:0;line-height:0">&nbsp;</div></td>`).join("")}</tr></table>${eye("#ffffff")}<div class="sbx-rise">${h("#ffffff", `font-size:${size + 4}px`)}${under("#ffffff")}</div></td></tr>${pic}`;
    case "garland": return `${pic}<tr><td align="center" class="sbx-pad" style="padding:8px 30px"><table width="100%" ${T}><tr><td align="${align ?? "center"}" style="${gradient(135, underWhite(c1), underWhite(mixHex(c1, "#3b0a0a", 0.35)))};border:3px solid ${L.accent};border-radius:${L.radius}px;padding:34px 24px"><div style="font-size:20px;color:${L.accent};letter-spacing:8px;padding-bottom:10px">&#10022;&#10022;&#10022;</div>${eye("#ffe9b0")}${h("#ffffff")}${under("#fff3da")}</td></tr></table></td></tr>`;
    case "formal": return `${pic}<tr><td class="sbx-pad" align="${align ?? "left"}" style="padding:26px 36px 0">${eyebrow ? `<div style="font-size:13px;color:${L.muted};padding-bottom:4px">${eyebrow}</div>` : ""}${h(L.text, `font-size:${size - 9}px`)}${under(L.muted)}</td></tr>`;
    default: { const bg = underWhite(c1, 6); return `<tr><td style="padding:0"><table width="100%" ${T}><tr><td width="10" bgcolor="${L.accent}" style="width:10px;background:${L.accent};font-size:0;line-height:0">&nbsp;</td><td class="sbx-pad" align="${align ?? "left"}" bgcolor="${bg}" style="${gradient(105, bg, underWhite(c2, 6))};padding:38px 32px 40px">${eye("#dbeafe")}${h("#ffffff")}${under("#e2e8f0")}</td></tr></table></td></tr>${pic}`; }
  }
}

function button(L: Look, href: unknown, label: unknown, st: BlockStyle = {}, quiet = false): string {
  const url = mailUrl(href); if (!url) return ""; const shape = quiet ? "outline" : st.shape ?? L.buttons; const bg = underWhite(isHex(st.bg) ? st.bg : L.primary); const ink = isHex(st.color) ? st.color : "#ffffff"; const align = st.align ?? (["plain", "formal", "split", "serif"].includes(L.hero) ? "left" : "center");
  const size = st.size ?? 15; const text = plain(label) || "Open"; const pulse = L.key === "animated" ? ` class="sbx-pulse"` : "";
  const a = (css: string) => `<a href="${url}" target="_blank" style="display:inline-block;font-family:${L.fontStack};font-size:${size}px;font-weight:bold;text-decoration:none;${css}">${text}</a>`;
  const cell = shape === "underline" ? `<td>${a(`color:${readableOn(bg, L.card)};padding:4px 0;border-bottom:2px solid ${L.accent}`)}</td>`
    : shape === "outline" ? `<td align="center" style="border:2px solid ${readableOn(bg, L.card)};border-radius:${quiet ? Math.min(L.radius, 14) : 4}px">${a(`color:${readableOn(bg, L.card)};padding:12px 28px`)}</td>`
      : `<td align="center" bgcolor="${bg}"${pulse} style="background:${bg};border-radius:${st.radius ?? { pill: 40, rounded: 10, square: 2, block: 8 }[shape]}px">${a(`color:${ink};padding:15px 34px${shape === "block" ? ";display:block" : ""}`)}</td>`;
  return onlyIf(loneKey(href), `<table ${T} align="${align}"${shape === "block" ? ' width="100%"' : ""} style="margin:${align === "center" ? "0 auto" : "0"}"><tr>${cell}</tr></table>`);
}

type Row = { label: string; value: string };
export const rowsOf = (v: unknown): Row[] => list(v).map((r) => (Array.isArray(r) ? { label: str(r[0]), value: str(r[1]) } : { label: str((r as Row)?.label), value: str((r as Row)?.value) }));
function facts(L: Look, rows: Row[]): string {
  const val = (r: Row) => richText(r.value); const each = (f: (r: Row, i: number) => string) => rows.map((r, i) => onlyIf(loneKey(r.value), f(r, i))).join("");
  switch (L.facts) {
    case "lines": return `<table width="100%" ${T}>${each((r) => `<tr><td valign="top" style="padding:13px 0;border-bottom:1px solid ${L.line};font-size:13px;color:${L.muted}">${plain(r.label)}</td><td valign="top" align="right" style="padding:13px 0;border-bottom:1px solid ${L.line};font-size:15px;color:${L.text}">${val(r)}</td></tr>`)}</table>`;
    case "ledger": return `<table width="100%" ${T} style="border-top:2px solid ${L.accent};border-bottom:2px solid ${L.accent}">${each((r) => `<tr><td valign="top" width="42%" style="width:42%;padding:11px 12px 11px 0;border-bottom:1px dotted ${L.accent};font-size:14px;font-style:italic;color:${L.muted}">${plain(r.label)}</td><td valign="top" style="padding:11px 0;border-bottom:1px dotted ${L.accent};font-size:15px;color:${L.text}">${val(r)}</td></tr>`)}</table>`;
    case "cards": return each((r) => `<table width="100%" ${T} style="margin:0 0 10px"><tr><td style="background:${L.soft};border-radius:${Math.min(L.radius, 16)}px;padding:13px 18px"><div style="font-size:12px;color:${L.muted}">${plain(r.label)}</div><div style="padding-top:2px;font-size:16px;font-weight:bold;color:${L.text}">${val(r)}</div></td></tr></table>`);
    // Tiles stand side by side where there is room and below each other on a phone, whatever is left out.
    case "grid": { const c = [L.primary, L.accent, L.secondary, "#16a34a"]; return `<div style="font-size:0;text-align:left">${each((r, i) => `<div class="sbx-tile" style="display:inline-block;width:50%;vertical-align:top"><table width="100%" ${T}><tr><td style="padding:0 8px 10px 0"><table width="100%" ${T}><tr><td style="background:${mixHex(c[i % 4], "#ffffff", 0.88)};border-top:4px solid ${c[i % 4]};border-radius:12px;padding:12px 15px"><div style="font-size:12px;color:${readableOn(c[i % 4], mixHex(c[i % 4], "#ffffff", 0.88))};font-weight:bold">${plain(r.label)}</div><div style="padding-top:3px;font-size:15px;font-weight:bold;color:${readableOn(L.text, "#ffffff")}">${val(r)}</div></td></tr></table></td></tr></table></div>`)}</div>`; }
    case "table": return `<table width="100%" ${T} style="border:1px solid ${L.line}">${each((r) => `<tr><td valign="top" width="36%" bgcolor="${L.soft}" style="width:36%;background:${L.soft};padding:10px 14px;border-bottom:1px solid ${L.line};font-size:13px;font-weight:bold;color:${L.text}">${plain(r.label)}</td><td valign="top" style="padding:10px 14px;border-bottom:1px solid ${L.line};font-size:14px;color:${L.text}">${val(r)}</td></tr>`)}</table>`;
    default: return `<table width="100%" ${T} style="background:${L.soft};border-left:4px solid ${L.accent};border-radius:0 ${L.radius}px ${L.radius}px 0"><tr><td style="padding:8px 22px"><table width="100%" ${T}>${each((r) => `<tr><td valign="top" width="38%" style="width:38%;padding:9px 12px 9px 0;font-size:13px;color:${L.muted}">${plain(r.label)}</td><td valign="top" style="padding:9px 0;font-size:14px;font-weight:bold;color:${L.text}">${val(r)}</td></tr>`)}</table></td></tr></table>`;
  }
}
function table(L: Look, head: unknown[], rows: unknown[], money: boolean, total?: { label: string; value: string } | null): string {
  const right = (i: number) => (money && i > 0 ? "right" : "left"); const bg = underWhite(L.primary); const light = ["minimal", "elegant", "formal", "luxury"].includes(L.key);
  const th = (h: unknown, i: number) => `<td align="${right(i)}" ${light ? "" : `bgcolor="${bg}"`} style="${light ? `border-bottom:2px solid ${L.accent};color:${L.text}` : `background:${bg};color:#ffffff`};padding:10px 12px;font-size:13px;font-weight:bold">${plain(h)}</td>`;
  return `<table width="100%" ${T}${light ? "" : ` style="border-radius:${Math.min(12, L.radius)}px;overflow:hidden"`}><tr>${head.map(th).join("")}</tr>${rows.map((r, n) => `<tr>${head.map((_, i) => `<td align="${right(i)}" valign="top" style="padding:10px 12px;font-size:14px;color:${L.text};border-bottom:1px solid ${L.line};${!light && n % 2 === 0 ? `background:${L.soft}` : ""}">${richText(list(r)[i])}</td>`).join("")}</tr>`).join("")}${total?.value ? onlyIf(loneKey(total.value), `<tr><td colspan="${Math.max(1, head.length - 1)}" align="right" style="padding:13px 12px;font-size:14px;color:${L.muted}">${plain(total.label)}</td><td align="right" style="padding:13px 12px;font-size:18px;font-weight:bold;color:${L.link}">${richText(total.value)}</td></tr>`) : ""}</table>`;
}
function divider(L: Look, c?: string) {
  const color = isHex(c) ? c : L.accent;
  if (L.divider === "dots") return `<div style="text-align:center;font-size:18px;letter-spacing:8px;line-height:18px;color:${color}">&bull;&bull;&bull;</div>`;
  if (L.divider === "gold") return `<div style="text-align:center;font-size:14px;line-height:14px;color:${color}">&#9670;&nbsp;&#9671;&nbsp;&#9670;</div>`;
  if (L.divider === "strip") return strip([L.primary, L.accent, L.secondary], 4);
  return `<div style="border-top:${L.divider === "double" ? "3px double" : "1px solid"} ${isHex(c) ? c : L.divider === "double" ? L.accent : L.line};font-size:0;line-height:0">&nbsp;</div>`;
}

function block(L: Look, b: EmailBlock, brand: EmailBrand): string {
  const x = b.data, st = b.style ?? {}; const p = (inner: string, css = "") => `<div style="font-size:${st.size ?? L.size}px;line-height:1.65;color:${isHex(st.color) ? st.color : L.text};text-align:${st.align ?? "left"};${css}">${inner}</div>`;
  switch (b.kind) {
    case "heading": return `<h2 style="margin:0;font-family:${L.headStack};font-size:${st.size ?? 20}px;line-height:1.3;color:${isHex(st.color) ? st.color : L.text};text-align:${st.align ?? "left"}">${plain(x.text)}</h2>`;
    case "text": return p(richText(x.html).replace(/<a\s/gi, `<a style="color:${L.link}" `).replace(/\n/g, "<br>"));
    case "button": return button(L, x.url, x.label, st);
    case "buttons": return `<table ${T} align="${st.align ?? "center"}" style="margin:0 auto"><tr><td class="sbx-col" style="padding:4px 6px">${button(L, x.url, x.label, { ...st, align: "center" })}</td><td class="sbx-col" style="padding:4px 6px">${button(L, x.url2, x.label2, { align: "center" }, true)}</td></tr></table>`;
    case "image": { const src = mailUrl(x.src); if (!src) return ""; const w = Math.round(((st.width ?? 100) / 100) * (L.width - 72)); const img = `<img src="${src}" alt="${plain(x.alt)}" width="${w}" style="display:inline-block;width:100%;max-width:${w}px;height:auto;border:0;border-radius:${st.radius ?? Math.min(L.radius, 16)}px">`; const href = mailUrl(x.href); return `<div style="text-align:${st.align ?? "center"}">${href ? `<a href="${href}" target="_blank">${img}</a>` : img}</div>`; }
    case "banner": { const c = underWhite(isHex(st.bg) ? st.bg : L.primary); const image = mailUrl(x.image); return `<table width="100%" ${T}><tr><td align="${st.align ?? "center"}" ${image && !image.startsWith("{{") ? `background="${image}"` : ""} style="${gradient(115, c, underWhite(isHex(st.bg2) ? st.bg2 : L.secondary))};${image && !image.startsWith("{{") ? `background-image:url('${image}');background-size:cover;background-position:center;` : ""}border-radius:${st.radius ?? L.radius}px;padding:26px 24px"><div style="font-family:${L.headStack};font-size:${st.size ?? 21}px;font-weight:bold;line-height:1.3;color:#ffffff">${plain(x.title)}</div>${x.text ? `<div style="padding-top:7px;font-size:14px;line-height:1.6;color:#ffffff">${richText(x.text)}</div>` : ""}${x.url ? onlyIf(loneKey(x.url), `<div style="padding-top:16px"><a href="${mailUrl(x.url)}" target="_blank" style="display:inline-block;background:#ffffff;color:${readableOn(c, "#ffffff")};font-size:14px;font-weight:bold;text-decoration:none;padding:11px 24px;border-radius:${L.buttons === "pill" ? 30 : 6}px">${plain(x.label) || "Open"}</a></div>`) : ""}</td></tr></table>`; }
    case "facts": return `${x.title ? `<div style="padding-bottom:10px;font-family:${L.headStack};font-size:16px;font-weight:bold;color:${L.text}">${plain(x.title)}</div>` : ""}${facts(L, rowsOf(x.rows))}`;
    case "table": return table(L, list(x.head), list(x.rows), false);
    case "pricing": return table(L, list(x.head), list(x.rows), true, { label: str(x.totalLabel, "Total"), value: str(x.total) });
    case "columns": return `<table width="100%" ${T}><tr><td class="sbx-col" width="50%" valign="top" style="width:50%;padding:0 12px 0 0">${p(richText(x.left).replace(/\n/g, "<br>"))}</td><td class="sbx-col" width="50%" valign="top" style="width:50%;padding:0 0 0 12px">${p(richText(x.right).replace(/\n/g, "<br>"))}</td></tr></table>`;
    case "steps": return `${x.title ? `<div style="padding-bottom:8px;font-family:${L.headStack};font-size:16px;font-weight:bold;color:${L.text}">${plain(x.title)}</div>` : ""}<table width="100%" ${T}>${list(x.items).map((s, i) => `<tr><td valign="top" width="40" style="width:40px;padding:7px 0"><table ${T}><tr><td align="center" width="26" height="26" style="width:26px;height:26px;border-radius:${L.radius > 6 ? 13 : 0}px;${["lines", "ledger"].includes(L.facts) ? `border:1px solid ${L.accent};color:${L.link}` : `background:${underWhite(L.primary)};color:#ffffff`};font-size:13px;font-weight:bold;line-height:26px">${i + 1}</td></tr></table></td><td valign="top" style="padding:9px 0;font-size:${L.size - 1}px;line-height:1.55;color:${L.text}">${richText(s)}</td></tr>`).join("")}</table>`;
    case "note": { const c = isHex(st.accent) ? st.accent : L.accent; return onlyIf(loneKey(x.html), `<table width="100%" ${T}><tr><td style="background:${isHex(st.bg) ? st.bg : L.soft};border-${L.key === "luxury" || L.key === "elegant" ? "top" : "left"}:4px solid ${c};${L.radius ? `border-radius:${Math.min(L.radius, 12)}px;` : ""}padding:15px 18px">${p(richText(x.html).replace(/\n/g, "<br>"), "font-size:14px")}</td></tr></table>`); }
    case "code": return `<table width="100%" ${T}><tr><td align="center" style="background:${L.soft};border:2px dashed ${L.link};border-radius:${Math.min(L.radius, 16)}px;padding:20px 12px"><div style="font-size:12px;font-weight:bold;letter-spacing:2px;text-transform:uppercase;color:${L.muted}">${plain(x.label) || "Your code"}</div><div class="sbx-code" style="padding-top:8px;font-size:36px;font-weight:bold;letter-spacing:9px;color:${readableOn(L.primary, L.soft, 6)}">${richText(x.value)}</div></td></tr></table>`;
    case "badge": { const c = isHex(st.bg) ? st.bg : L.accent; return `<div style="text-align:${st.align ?? "left"}"><span style="display:inline-block;background:${mixHex(c, "#ffffff", 0.84)};color:${readableOn(c, mixHex(c, "#ffffff", 0.84))};border-radius:30px;padding:6px 15px;font-size:13px;font-weight:bold">${plain(x.text)}</span></div>`; }
    case "quote": return `<table width="100%" ${T}><tr><td valign="top" width="34" style="width:34px;font-family:Georgia,serif;font-size:46px;line-height:40px;color:${L.accent}">&ldquo;</td><td style="font-family:Georgia,serif;font-size:17px;font-style:italic;line-height:1.6;color:${L.text}">${richText(x.text)}${x.by ? `<div style="padding-top:6px;font-size:13px;font-style:normal;color:${L.muted}">${plain(x.by)}</div>` : ""}</td></tr></table>`;
    case "stats": { const s = rowsOf(x.items).slice(0, 4); return `<table width="100%" ${T}><tr>${s.map((r) => `<td class="sbx-col" align="center" style="padding:14px 8px;border-top:3px solid ${L.accent}"><div style="font-family:${L.headStack};font-size:24px;font-weight:bold;color:${L.link}">${richText(r.value)}</div><div style="padding-top:3px;font-size:12px;color:${L.muted}">${plain(r.label)}</div></td>`).join("")}</tr></table>`; }
    case "divider": return divider(L, st.accent);
    case "spacer": return `<div style="height:${Math.min(120, Number(x.height) || 20)}px;font-size:0;line-height:0">&nbsp;</div>`;
    case "social": return socialRow((list(x.items) as { network: string; url: string }[]).length ? (list(x.items) as { network: string; url: string }[]) : brand.social ?? [], L, L.muted);
    case "contact": return `<div style="text-align:${st.align ?? "left"};font-size:14px;line-height:1.7;color:${L.text}"><b>${plain(x.title) || "Get in touch"}</b><br>{{#if sender_name}}{{sender_name}}<br>{{/if}}{{#if sender_phone}}{{sender_phone}}<br>{{/if}}{{#if sender_email}}<a href="mailto:{{sender_email}}" style="color:${L.link}">{{sender_email}}</a>{{/if}}</div>`;
    case "signature": return `<div class="sbx-sign" style="font-size:${L.size}px;line-height:1.6;color:${L.text}">${x.closing !== "" ? `${plain(x.closing) || "Kind regards,"}<br>` : ""}<span style="font-family:${L.headStack};font-size:17px;font-weight:bold;color:${readableOn(L.primary, L.card)}">{{sender_name}}</span>{{#if sender_designation}}<br><span style="font-size:13px;color:${L.muted}">{{sender_designation}}</span>{{/if}}<br><span style="font-size:13px;color:${L.muted}">{{organization_name}}{{#if sender_phone}} &nbsp;|&nbsp; {{sender_phone}}{{/if}}{{#if sender_email}} &nbsp;|&nbsp; {{sender_email}}{{/if}}</span></div>`;
    case "attachments": return `<table width="100%" ${T}><tr><td style="border:1px solid ${L.line};border-radius:${Math.min(L.radius, 10)}px;padding:12px 16px;font-size:14px;color:${L.text}">&#128206;&nbsp; <b>${plain(x.title) || "Attached to this e-mail"}</b>${list(x.names).map((n) => `<br><span style="color:${L.muted}">${plain(n)}</span>`).join("")}</td></tr></table>`;
    case "html": return str(x.html);
    default: return "";
  }
}

export type ComponentMap = Record<string, { kind: string; data: Record<string, unknown> }>;
/** Puts the current version of shared components into a template. Detached blocks keep what their template says. */
export function withComponents(doc: EmailDoc, components: ComponentMap): EmailDoc {
  const s = { ...doc.settings };
  for (const key of ["headerComponent", "footerComponent"] as const) { const c = s[key] ? components[s[key] as string] : null; if (c) Object.assign(s, c.data.settings ?? {}); }
  return { ...doc, settings: s, blocks: doc.blocks.map((b) => { const c = b.component && !b.detached ? components[b.component] : null; const v = c?.data.block as EmailBlock | undefined; return v ? { ...b, kind: v.kind, data: v.data, style: v.style } : b; }) };
}

const CSS = (L: Look) => `@media (max-width:620px){.sbx-wrap{padding:0 !important}.sbx-pad{padding-left:20px !important;padding-right:20px !important}.sbx-col{display:block !important;width:auto !important;padding-left:0 !important;padding-right:0 !important;text-align:left !important}.sbx-side{display:block !important;width:auto !important;padding:22px 20px !important;text-align:left !important}.sbx-tile{width:100% !important}.sbx-title{font-size:25px !important}.sbx-code{font-size:29px !important;letter-spacing:6px !important}}${L.key === "animated" ? "@keyframes sbxflow{0%{background-position:0 0}100%{background-position:300% 0}}@keyframes sbxdot{0%,100%{opacity:.35;transform:translateY(0)}50%{opacity:1;transform:translateY(-6px)}}@keyframes sbxpulse{0%,100%{opacity:1}50%{opacity:.82}}@keyframes sbxrise{from{opacity:.2;transform:translateY(12px)}to{opacity:1;transform:none}}.sbx-flow{animation:sbxflow 14s linear infinite}.sbx-dot{animation:sbxdot 1.6s ease-in-out infinite}.sbx-d1{animation-delay:.2s}.sbx-d2{animation-delay:.4s}.sbx-pulse{animation:sbxpulse 2.4s ease-in-out infinite}.sbx-rise{animation:sbxrise .9s ease-out}" : ""}${L.key === "festive" ? "@keyframes sbxblink{0%,100%{opacity:1}50%{opacity:.4}}.sbx-blink0{animation:sbxblink 2s infinite}.sbx-blink1{animation:sbxblink 2.6s infinite}.sbx-blink2{animation:sbxblink 3.1s infinite}" : ""}@media (prefers-reduced-motion:reduce){*{animation:none !important}}`;

/** The complete e-mail. Placeholders and conditions stay in it and are filled for every recipient. */
export function renderEmailDoc(doc: EmailDoc, brand: EmailBrand = {}, o: { components?: ComponentMap; /** Marks the blocks for the editor */ mark?: boolean } = {}): string {
  const D = o.components ? withComponents(doc, o.components) : doc; const L = lookOf(D, brand), s = D.settings;
  const cond = (b: EmailBlock, html: string) => (b.when?.key && html ? `{{#if ${b.when.key.replace(/[^a-z0-9_]/gi, "")}${b.when.op === "filled" ? "" : ` ${b.when.op} ${str(b.when.value).replace(/[{}<>]/g, "")}`}}}${html}{{/if}}` : html);
  const rows = D.blocks.map((b, i) => {
    const mark = o.mark ? ` data-block="${escapeHtml(b.id)}"` : "";
    if (b.kind === "hero") return cond(b, o.mark ? hero(L, b).replace("<tr>", `<tr${mark}>`) : hero(L, b));
    const inner = block(L, b, brand) || (o.mark ? `<div style="border:2px dashed #94a3b8;border-radius:10px;padding:22px;text-align:center;color:#64748b;font-size:14px;">${EMAIL_BLOCKS[b.kind]}</div>` : ""); if (!inner) return "";
    const st = b.style ?? {}; const y = st.padY ?? 11, side = st.padX ?? 36; const last = i === D.blocks.length - 1;
    const bg = b.kind !== "note" && b.kind !== "banner" && b.kind !== "button" && b.kind !== "badge" && isHex(st.bg) ? `background:${st.bg};` : "";
    return cond(b, `<tr${mark}><td class="sbx-pad" style="padding:${y}px ${side}px ${last ? y + 18 : y}px;${bg}${st.border && isHex(st.border) ? `border:1px solid ${st.border};` : ""}${st.font ? `font-family:${fontOf(st.font, L.fontStack)};` : ""}">${inner}</td></tr>`);
  }).join("");
  const frame = L.key === "minimal" ? "" : L.key === "formal" ? `border:1px solid ${L.line};` : L.key === "elegant" ? `border:1px solid ${mixHex(L.accent, L.card, 0.5)};` : L.key === "luxury" ? `border:1px solid ${L.accent};` : "";
  return `<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>{{organization_name}}</title><style>${CSS(L)}</style></head><body style="margin:0;padding:0;background:${L.page};font-family:${L.fontStack}"><table width="100%" ${T} bgcolor="${L.page}" style="background:${L.page}"><tr><td class="sbx-wrap" align="center" style="padding:28px 12px 36px"><table width="${L.width}" ${T} bgcolor="${L.card}" style="width:100%;max-width:${L.width}px;background:${L.card};${frame}border-radius:${L.radius}px;overflow:hidden;font-family:${L.fontStack}">${s.showHeader === false ? "" : header(L, s)}${rows}${s.showFooter === false ? "" : footer(L, s, brand)}</table></td></tr></table></body></html>`;
}
/** A body that already is a whole e-mail and must not get another frame. */
export const isCompleteMail = (html: string | null | undefined) => /<html[\s>]/i.test(html ?? "");

/** Things that would make a designed e-mail unpleasant or unsafe to receive. */
export function emailDocProblems(doc: EmailDoc): string[] {
  const out: string[] = []; if (!doc.blocks.length) out.push("Add at least one section");
  for (const b of doc.blocks) {
    const name = EMAIL_BLOCKS[b.kind] ?? b.kind; const x = b.data;
    if (["button", "buttons"].includes(b.kind)) { if (!mailUrl(x.url)) out.push(`${name} "${str(x.label)}" has no valid link`); if (!str(x.label).trim()) out.push(`${name} has no text`); }
    if (b.kind === "banner" && x.url && !mailUrl(x.url)) out.push(`${name}: the link is not valid`);
    if (b.kind === "image" && !mailUrl(x.src)) out.push(`${name}: choose a picture`);
    if (b.kind === "image" && !str(x.alt).trim()) out.push(`${name}: describe the picture for people who cannot see it`);
    if (b.when && !b.when.key) out.push(`${name}: choose what its condition looks at`);
    for (const m of str(x.html ?? x.text).matchAll(/href="([^"]*)"/gi)) if (!mailUrl(m[1])) out.push(`${name}: the link ${m[1] || "(empty)"} is not valid`);
  }
  return out;
}
let made = 0;
export const newBlockId = () => `b${Date.now().toString(36)}${(made = (made + 1) % 1296).toString(36)}`;
export function newBlock(kind: EmailBlockKind): EmailBlock {
  const data: Record<EmailBlockKind, Record<string, unknown>> = {
    hero: { eyebrow: "Update", title: "Write a clear title", subtitle: "" }, heading: { text: "New heading" }, text: { html: "Write your message here." }, button: { label: "Open", url: "{{link}}" }, buttons: { label: "Accept", url: "{{link}}", label2: "Ask a question", url2: "mailto:{{sender_email}}" },
    image: { src: "", alt: "", href: "" }, banner: { title: "Something to celebrate", text: "", label: "", url: "" }, facts: { title: "", rows: [["Bid", "{{bid_id}}"], ["Project", "{{bid_title}}"]] }, table: { head: ["Item", "Details"], rows: [["First", "Text"], ["Second", "Text"]] },
    pricing: { head: ["Item", "Quantity", "Amount"], rows: [["Fieldwork", "{{sample_size|as agreed}}", "{{quotation_amount}}"]], totalLabel: "Total", total: "{{quotation_amount}}" }, columns: { left: "Left column", right: "Right column" }, steps: { title: "Next steps", items: ["First step", "Second step"] },
    note: { html: "Something worth knowing." }, code: { label: "Your code", value: "{{verification_code}}" }, badge: { text: "New" }, quote: { text: "A short quote.", by: "" }, stats: { items: [["Countries", "3"], ["Interviews", "1,200"], ["Weeks", "4"]] },
    divider: {}, spacer: { height: 20 }, social: { items: [] }, contact: { title: "Get in touch" }, signature: { closing: "Kind regards," }, attachments: { title: "Attached to this e-mail", names: [] }, html: { html: "" },
  };
  return { id: newBlockId(), kind, data: data[kind] };
}
