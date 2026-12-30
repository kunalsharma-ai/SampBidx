import { sensitiveParts, type SensitiveKind } from "@sampbidx/core";

/**
 * Takes a picture of our own page without asking the browser for the screen: the page is copied with its styles into an SVG picture and
 * drawn on a canvas. That works for a page of any length in one piece, so nothing has to be stitched, and on phones too.
 * What it cannot show: content of other websites inside a frame (the SampConnect chat), because browsers keep that apart.
 */
export interface Box { x: number; y: number; w: number; h: number }
export interface Word { text: string; box: Box }
export interface Secret { kind: SensitiveKind; text: string; box: Box }
export interface Shot { canvas: HTMLCanvasElement; /** Pixels of the picture per pixel of the page */ scale: number; /** In pixels of the picture */ words: Word[]; secrets: Secret[]; /** Made smaller, because browsers have a largest size */ reduced: boolean }

/** Our own floating parts, and what else never belongs into a picture */
const LEAVE_OUT = "[data-capture-ui], [data-popover], .toast-stack, nextjs-portal, script, noscript, template";
const FLOATING = ".qn-fab, .sc-launcher, .fb-rail, .fb-tab, nav.fixed";
const MOST_SIDE = 16384, MOST_AREA = 180_000_000;

const files = new Map<string, Promise<string | null>>();
/** The content of a file of this website as text that fits into the picture itself. */
function inlined(url: string): Promise<string | null> {
  if (/^data:/.test(url)) return Promise.resolve(url); let p = files.get(url);
  if (!p) { p = fetch(url, { credentials: "same-origin", signal: AbortSignal.timeout(8000) }).then((r) => (r.ok ? r.blob() : null)).then((b) => (b ? toDataUrl(b) : null)).catch(() => null); files.set(url, p); if (files.size > 300) files.delete(files.keys().next().value!); }
  return p;
}
export const toDataUrl = (b: Blob) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.onerror = () => no(r.error); r.readAsDataURL(b); });

const VH = /(-?\d*\.?\d+)(?:d|s|l)?vh\b/g;
/** Heights are measured by the window, not by the picture, which can be much longer. */
const fixVh = (css: string) => css.replace(VH, (_, n: string) => `${(parseFloat(n) * window.innerHeight) / 100}px`);

let styles: { of: string; css: Promise<string> } | null = null;
/** All rules of the page with their pictures and with the fonts that are in use. Kept until the page loads other styles. */
function styleText(): Promise<string> {
  const sheets = [...document.styleSheets], of = `${sheets.length}|${sheets.map((s) => { try { return s.cssRules.length; } catch { return "-"; } }).join()}|${window.innerHeight}|${[...document.fonts].filter((f) => f.status === "loaded").length}`;
  if (styles?.of !== of) styles = { of, css: buildStyles(sheets) }; return styles.css;
}
async function buildStyles(sheets: CSSStyleSheet[]) {
  const used = new Set([...document.fonts].filter((f) => f.status === "loaded").map((f) => `${f.family.replace(/["']/g, "").toLowerCase()}|${f.style}|${f.unicodeRange.replace(/\s/g, "").toLowerCase()}`)); const jobs: Promise<string>[] = [];
  const urls = async (css: string, base: string) => { const found = [...new Set([...css.matchAll(/url\((["']?)(.*?)\1\)/g)].map((m) => m[2]))].filter((u) => u && !/^(data:|#)/.test(u)); const got = await Promise.all(found.map(async (u) => [u, (await inlined(new URL(u, base).href)) ?? "data:,"] as const)); return got.reduce((t, [u, d]) => t.split(u).join(d), css); };
  for (const s of sheets) {
    let rules: CSSRule[]; try { rules = [...s.cssRules]; } catch { continue; /* styles of another website */ } const base = s.href ?? location.href; let plain = "";
    for (const r of rules) {
      if (r instanceof CSSFontFaceRule) { const st = r.style, key = `${st.getPropertyValue("font-family").replace(/["']/g, "").toLowerCase()}|${st.getPropertyValue("font-style") || "normal"}|${(st.getPropertyValue("unicode-range") || "U+0-10FFFF").replace(/\s/g, "").toLowerCase()}`; if (used.has(key)) jobs.push(urls(r.cssText, base)); }
      else plain += `${r.cssText}\n`;
    }
    if (s.media.mediaText) plain = `@media ${s.media.mediaText}{${plain}}`; jobs.push(urls(fixVh(plain), base));
  }
  return (await Promise.all(jobs)).join("\n");
}

const px = (n: number) => `${Math.round(n * 100) / 100}px`;
/** Copies the page and gives the copy what a copy loses: typed text, drawings, scroll positions, and the place of everything that sticks or floats. */
async function copyOf(root: HTMLElement, o: { whole: boolean; open?: Element | null }) {
  const all = [root, ...root.querySelectorAll<HTMLElement>("*")], copy = root.cloneNode(true) as HTMLElement, mine = [copy, ...copy.querySelectorAll<HTMLElement>("*")], jobs: Promise<unknown>[] = [], gone: Element[] = [];
  const at = root.getBoundingClientRect(), sticky: { from: HTMLElement; to: HTMLElement; was: DOMRect }[] = [];
  for (let i = 0; i < all.length; i++) {
    const a = all[i], b = mine[i]; if (a.matches(LEAVE_OUT) || (o.whole && a.matches(FLOATING))) { gone.push(b); continue; }
    if (a instanceof HTMLInputElement) { if (a.type === "checkbox" || a.type === "radio") b.toggleAttribute("checked", a.checked); else if (a.type === "password") b.setAttribute("value", "•".repeat(a.value.length)); else if (a.type !== "file") b.setAttribute("value", a.value); }
    else if (a instanceof HTMLTextAreaElement) b.textContent = a.value;
    else if (a instanceof HTMLSelectElement) [...a.options].forEach((x, n) => (b as HTMLSelectElement).options[n]?.toggleAttribute("selected", x.selected));
    else if (a instanceof HTMLImageElement) { const src = a.currentSrc || a.src; b.removeAttribute("srcset"); b.removeAttribute("loading"); b.previousElementSibling?.closest("picture")?.querySelectorAll("source").forEach((s) => s.remove()); if (src) jobs.push(inlined(src).then((d) => b.setAttribute("src", d ?? "data:image/gif;base64,R0lGODlhAQABAAAAACw="))); }
    else if (a instanceof HTMLCanvasElement || a instanceof HTMLVideoElement) { const w = a instanceof HTMLVideoElement ? a.videoWidth : a.width, h = a instanceof HTMLVideoElement ? a.videoHeight : a.height; if (w && h) try { const c = document.createElement("canvas"); c.width = w; c.height = h; c.getContext("2d")!.drawImage(a, 0, 0); const im = document.createElement("img"); im.src = c.toDataURL(); im.className = a.className; const cs = getComputedStyle(a); im.style.cssText = `${a.style.cssText};width:${cs.width};height:${cs.height};object-fit:${cs.objectFit}`; b.replaceWith(im); } catch { /* a drawing with content of another website */ } }
    else if (a instanceof HTMLIFrameElement) { const d = document.createElement("div"), cs = getComputedStyle(a); d.style.cssText = `width:${cs.width};height:${cs.height};background:repeating-linear-gradient(45deg,#e2e8f0 0 10px,#f1f5f9 10px 20px);border-radius:${cs.borderRadius}`; b.replaceWith(d); }
    if (a.hasAttribute("style")) b.setAttribute("style", fixVh(a.getAttribute("style")!)); if (a.tagName === "DETAILS" && (a as HTMLDetailsElement).open) b.setAttribute("open", "");
    const open = o.open === a && (a.scrollHeight > a.clientHeight + 1 || a.scrollWidth > a.clientWidth + 1);
    if (open) { b.style.cssText += `;overflow:visible!important;max-height:none!important;height:${px(a.scrollHeight)}!important;width:${px(a.scrollWidth + a.offsetWidth - a.clientWidth)}!important;max-width:none!important`; }
    else if (a.scrollTop || a.scrollLeft) { for (const k of b.children as unknown as HTMLElement[]) if (k.style) k.style.translate = `${px(-a.scrollLeft)} ${px(-a.scrollTop)}`; }
    if (!(a instanceof HTMLElement)) continue; const cs = getComputedStyle(a), pos = cs.position;
    // The copy stands still, in the moment that was on the screen
    if (cs.animationName !== "none") b.style.cssText += `;opacity:${cs.opacity};transform:${cs.transform};translate:${cs.translate};scale:${cs.scale};rotate:${cs.rotate};filter:${cs.filter};background-position:${cs.backgroundPosition}`;
    // Bars for scrolling are left out; where they take room, the room stays
    if (/auto|scroll/.test(cs.overflowY) && a.scrollHeight > a.clientHeight && !open) { const bar = a.offsetWidth - a.clientWidth - parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth); b.style.cssText += `;scrollbar-width:none!important${bar > 0 ? `;padding-inline-end:${px(parseFloat(cs.paddingInlineEnd) + bar)}!important` : ""}`; }
    if (pos === "sticky") sticky.push({ from: a, to: b, was: a.getBoundingClientRect() });
    else if (pos === "fixed" && !a.offsetParent) { const r = a.getBoundingClientRect(); b.style.cssText += `;position:fixed!important;inset:auto!important;left:${px(r.left - at.left)}!important;top:${px(r.top - at.top)}!important;width:${px(r.width)}!important;height:${px(r.height)}!important;margin:0!important;translate:none!important;transform:none!important`; }
  }
  // Where a sticking part would be if it did not stick: measured in one go and put back before the browser draws
  if (sticky.length) {
    const kept = sticky.map((s) => s.from.style.cssText); for (const s of sticky) { s.from.style.setProperty("position", "relative", "important"); s.from.style.setProperty("inset", "auto", "important"); }
    const free = sticky.map((s) => s.from.getBoundingClientRect()); sticky.forEach((s, i) => { s.from.style.cssText = kept[i]; if (!kept[i]) s.from.removeAttribute("style"); });
    sticky.forEach((s, i) => { const full = o.whole && s.was.height >= window.innerHeight - 1; s.to.style.cssText += `;position:relative!important;inset:auto!important;${o.whole ? "" : `left:${px(s.was.left - free[i].left)}!important;top:${px(s.was.top - free[i].top)}!important;`}${full ? "height:auto!important;max-height:none!important;align-self:stretch!important" : ""}`; });
  }
  for (const g of gone) g.remove(); await Promise.all(jobs); return copy;
}

export const wsOf = () => document.querySelector<HTMLElement>(".ws") ?? document.body;

/** clip: in pixels of the workspace, measured from its upper left corner. */
async function draw(root: HTMLElement, clip: Box, o: { whole: boolean; open?: Element | null; scale?: number; background?: string }): Promise<{ canvas: HTMLCanvasElement; scale: number; reduced: boolean }> {
  const [css, copy] = await Promise.all([styleText(), copyOf(root, o)]); const width = root.getBoundingClientRect().width, w = Math.ceil(clip.w), h = Math.ceil(clip.h);
  const html = document.documentElement, style = document.createElement("style"), wide = Math.max(window.innerWidth, w);
  style.textContent = `${css}\n*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important;content-visibility:visible!important}`;
  // The outer box is what the picture shows, the inner one the page moved below it
  const outer = document.createElement("div"); outer.setAttribute("style", `position:relative;width:${w}px;height:${h}px;overflow:hidden;background:${o.background ?? "transparent"}`); for (const a of ["dir", "lang"]) if (html.hasAttribute(a)) outer.setAttribute(a, html.getAttribute(a)!);
  const inner = document.createElement("div"); inner.setAttribute("style", `position:absolute;left:${px(-clip.x)};top:${px(-clip.y)};width:${px(width)};transform:translate(0,0)`); inner.append(copy); outer.append(style, inner);
  const body = new XMLSerializer().serializeToString(outer).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "");
  const want = o.scale ?? Math.max(2, Math.min(3, window.devicePixelRatio || 1)), scale = Math.min(want, MOST_SIDE / w, MOST_SIDE / h, Math.sqrt(MOST_AREA / (w * h)));
  // The styles for a width look at the picture's own width, so it is as wide as the window and cut afterwards
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${wide}" height="${h}" viewBox="0 0 ${wide} ${h}" class="${html.className.replace(/[<&"]/g, "")}"><foreignObject x="0" y="0" width="${wide}" height="${h}">${body}</foreignObject></svg>`;
  const img = new Image(); img.decoding = "async"; img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`; await img.decode();
  const canvas = document.createElement("canvas"); canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale); const c = canvas.getContext("2d")!;
  c.drawImage(img, 0, 0, wide * scale, h * scale); return { canvas, scale, reduced: scale < want - 0.01 };
}

const INLINE = /^(inline|contents|ruby)/;
/** The words in a part of the page with their places. Nothing has to be guessed from pixels, because the page knows its own text. */
export function readWords(root: HTMLElement, clip: Box, scale: number): { words: Word[]; secrets: Secret[] } {
  const at = root.getBoundingClientRect(), words: Word[] = [], secrets: Secret[] = []; const place = (r: DOMRect): Box | null => { const x = r.left - at.left - clip.x, y = r.top - at.top - clip.y; if (r.width < 1 || x >= clip.w || y >= clip.h || x + r.width <= 0 || y + r.height <= 0) return null; return { x: x * scale, y: y * scale, w: r.width * scale, h: r.height * scale }; };
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n instanceof Element && (n.matches(LEAVE_OUT) || n.matches("style,svg,[aria-hidden=true]") || !n.checkVisibility({ opacityProperty: true, visibilityProperty: true })) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
  const block = (n: Node) => { let e = n.parentElement!; while (e !== root && INLINE.test(getComputedStyle(e).display)) e = e.parentElement!; return e; };
  type Group = { of: Element; parts: { node: Text; from: number }[]; text: string }; let group: Group | null = null; const range = document.createRange();
  const end = () => {
    const g = group; group = null; if (!g || !g.text.trim()) return; const first = g.parts.map((p) => { range.selectNodeContents(p.node); return place(range.getBoundingClientRect()); }).filter((b): b is Box => !!b); if (!first.length) return;
    const x = Math.min(...first.map((b) => b.x)), y = Math.min(...first.map((b) => b.y)); words.push({ text: g.text.replace(/\s+/g, " ").trim(), box: { x, y, w: Math.max(...first.map((b) => b.x + b.w)) - x, h: Math.max(...first.map((b) => b.y + b.h)) - y } });
    for (const s of sensitiveParts(g.text)) for (const p of g.parts) { const from = Math.max(0, s.from - p.from), to = Math.min(p.node.length, s.to - p.from); if (from >= to) continue; range.setStart(p.node, from); range.setEnd(p.node, to); for (const r of range.getClientRects()) { const b = place(r); if (b) secrets.push({ kind: s.kind, text: s.text, box: b }); } }
  };
  while (walk.nextNode()) {
    const n = walk.currentNode;
    if (n instanceof Text) { if (!n.data.trim()) { if (group) group.text += " "; if (group) group.parts.push({ node: n, from: group.text.length - 1 }); continue; } const of = block(n); let g = group as Group | null; if (g?.of !== of) { end(); g = group = { of, parts: [], text: "" }; } g.parts.push({ node: n, from: g.text.length }); g.text += n.data; }
    else if ((n instanceof HTMLInputElement && !["checkbox", "radio", "file", "password", "hidden", "color", "range"].includes(n.type)) || n instanceof HTMLTextAreaElement) { end(); const b = place(n.getBoundingClientRect()); if (b && n.value.trim()) { words.push({ text: n.value, box: b }); for (const s of sensitiveParts(n.value)) secrets.push({ kind: s.kind, text: s.text, box: b }); } }
  }
  end(); return { words, secrets };
}

async function shoot(root: HTMLElement, clip: Box, o: { whole: boolean; open?: Element | null; scale?: number }): Promise<Shot> { const r = await draw(root, clip, { ...o, background: solid(root) }); return { ...r, ...readWords(root, clip, r.scale) }; }
const solid = (e: Element) => { for (let x: Element | null = e; x; x = x.parentElement) { const b = getComputedStyle(x).backgroundColor; if (b && !/, 0\)$|transparent/.test(b)) return b; } return "#ffffff"; };

/** What can be seen now */
export function shootVisible(): Promise<Shot> { const ws = wsOf(), r = ws.getBoundingClientRect(), w = document.documentElement.clientWidth; return shoot(ws, { x: -r.left, y: -r.top, w, h: window.innerHeight }, { whole: false }); }
/** The page from its first to its last line. It is scrolled through once before, so that parts which load late are there. */
export async function shootPage(contentOnly: boolean, progress?: (part: number) => void): Promise<Shot> {
  const top = window.scrollY, step = Math.max(300, window.innerHeight - 100), html = document.documentElement, was = html.style.scrollBehavior; html.style.scrollBehavior = "auto";
  try { for (let y = 0, n = 0; y < html.scrollHeight - window.innerHeight && n < 80; y += step, n++) { window.scrollTo(0, y); progress?.(Math.min(0.9, y / html.scrollHeight)); await new Promise((r) => setTimeout(r, 70)); } if (html.scrollHeight > window.innerHeight + 10) { window.scrollTo(0, html.scrollHeight); await new Promise((r) => setTimeout(r, 180)); } }
  finally { window.scrollTo(0, top); html.style.scrollBehavior = was; }
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 60)));
  const ws = wsOf(), main = contentOnly ? ws.querySelector<HTMLElement>("main") : null, r = ws.getBoundingClientRect(), m = (main ?? ws).getBoundingClientRect();
  return shoot(ws, main ? { x: m.left - r.left, y: m.top - r.top, w: m.width, h: m.height } : { x: 0, y: 0, w: r.width, /* without the room that is kept free for the floating buttons */ h: Math.max(window.innerHeight, Math.max(r.height, ws.scrollHeight) - (parseFloat(getComputedStyle(ws).paddingBottom) || 0)) }, { whole: true });
}
/** One part of the page. Its scrolled-away content can be included, such as the rest of a long table. */
export async function shootElement(e: HTMLElement, all: boolean): Promise<Shot> {
  const ws = wsOf(), a = ws.getBoundingClientRect(), b = e.getBoundingClientRect(), box = { x: b.left - a.left, y: b.top - a.top, w: b.width, h: b.height };
  if (!all || (e.scrollHeight <= e.clientHeight + 1 && e.scrollWidth <= e.clientWidth + 1)) return shoot(ws, box, { whole: false });
  const r = await draw(ws, { ...box, w: e.scrollWidth + e.offsetWidth - e.clientWidth, h: e.scrollHeight }, { whole: true, open: e, background: solid(e) }); return { ...r, ...readWords(e, { x: -e.scrollLeft, y: -e.scrollTop, w: e.scrollWidth, h: e.scrollHeight }, r.scale) };
}
export const hiddenPart = (e: HTMLElement) => { const s = getComputedStyle(e), f = /auto|scroll/; return (f.test(s.overflowY) && e.scrollHeight > e.clientHeight + 4) || (f.test(s.overflowX) && e.scrollWidth > e.clientWidth + 4); };
