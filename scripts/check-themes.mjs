/**
 * Browser check of the readability in every colour theme: opens a few typical pages in each palette, light and dark, and in each theme of the
 * design studio, and measures the contrast of every text against the colour behind it. Below 3:1 is a finding, below 4.5:1 is only counted.
 * Texts on pictures or on a drawn shape are left out. Texts on changing colours (gradients) are measured against every colour of the gradient; the worst one counts.
 * The theme is only put into the answer the browser gets. Nothing is saved.
 *
 * Settings as in scripts/check-layout.mjs. PAGES=/app,/app/bids chooses other pages, PART=0/4 does every fourth theme only, LOOKS="ocean dark,studio premium_light" names them.
 */
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { WEB, session, settled, start, stop } from "./layout/pages.mjs";
const core = createRequire(import.meta.url)("../packages/core/dist/index.js");

const pages = (process.env.PAGES ?? "/app,/app/bids,/app/bids/new,/app/clients,/app/company/setup,/app/studio").split(",");
const looks = [...core.PALETTES.filter((p) => p.key !== "custom").flatMap((p) => ["light", "dark"].map((mode) => ({ name: `${p.key} ${mode}`, theme: p.key, mode }))), ...core.APP_THEMES.map((t) => ({ name: `studio ${t.key}`, spec: t.spec, ref: t.key, mode: t.spec.mode }))];
const [part, of] = (process.env.PART ?? "0/1").split("/").map(Number);

const contrast = () => {
  const c = document.createElement("canvas"); c.width = c.height = 1; const x = c.getContext("2d", { willReadFrequently: true }), known = new Map();
  const rgba = (s) => { if (known.has(s)) return known.get(s); x.clearRect(0, 0, 1, 1); x.fillStyle = "#000"; x.fillStyle = s; x.fillRect(0, 0, 1, 1); const d = x.getImageData(0, 0, 1, 1).data, v = [d[0], d[1], d[2], d[3] / 255]; known.set(s, v); return v; };
  const over = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const lum = (v) => [0.2126, 0.7152, 0.0722].reduce((n, w, i) => { const q = v[i] / 255; return n + w * (q <= 0.03928 ? q / 12.92 : ((q + 0.055) / 1.055) ** 2.4); }, 0);
  const ratio = (a, b) => { const [p, q] = [lum(a), lum(b)].sort((m, n) => n - m); return (p + 0.05) / (q + 0.05); };
  const colours = (s) => { const out = []; for (const m of s.matchAll(/(#[0-9a-f]{3,8}\b)|((?:rgba?|hsla?|oklab|oklch|color)\([^()]*\))/gi)) out.push(rgba(m[0])); return out; };
  const out = []; let texts = 0, weak = 0; const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), seen = new Set();
  for (let n; (n = walk.nextNode()); ) {
    const e = n.parentElement; if (!n.data.trim() || !e || seen.has(e) || !e.checkVisibility({ opacityProperty: true }) || e.closest("svg, [aria-hidden=true], .sr-only, [disabled], [aria-disabled=true], [data-theme-sample], iframe, [data-paper]")) continue; seen.add(e);
    const r = e.getBoundingClientRect(); if (r.width < 3 || r.height < 3) continue; const s = getComputedStyle(e); if (s.webkitBackgroundClip === "text" || s.backgroundClip === "text") continue;
    let layers = [], backs = null, opacity = 1, picture = false;
    for (let p = e; p; p = p.parentElement) { const q = getComputedStyle(p); const b4 = getComputedStyle(p, "::before"); if (b4.content !== "none" && b4.position === "absolute" && parseFloat(b4.height) > r.height && (b4.backgroundImage !== "none" || rgba(b4.backgroundColor)[3] > 0.2)) { picture = true; break; } opacity *= Number(q.opacity); if (q.backgroundImage !== "none") { if (q.backgroundImage.includes("url(")) { picture = true; break; } const own = /padding-box/.test(q.backgroundClip) && /border-box/.test(q.backgroundClip) ? q.backgroundImage.split(/,\s*(?=[\w-]*gradient\()/)[0] : q.backgroundImage; /* a coloured frame is not behind the text */ const g = colours(own).filter((v) => v[3] > 0.5); if (g.length) { backs = g; break; } } const b = rgba(q.backgroundColor); if (b[3] > 0.98) { backs = [b]; break; } if (b[3] > 0) layers.push(b); if (q.position === "fixed" && !layers.length && p !== e) break; }
    if (picture || opacity < 0.6) continue; backs ??= [rgba(getComputedStyle(document.documentElement).backgroundColor)]; if (backs[0][3] < 0.5) continue; const ink = rgba(s.color); if (ink[3] < 0.1) continue; texts++;
    const worst = Math.min(...backs.map((b) => { let v = b; for (const l of layers.toReversed()) v = over(l, v); return ratio(over(ink, v), v); }));
    if (worst < 4.5) weak++; if (worst < 3) out.push({ text: n.data.trim().slice(0, 40), el: `${e.tagName.toLowerCase()}.${String(e.className).split(" ").slice(0, 6).join(".")}`, ratio: Math.round(worst * 10) / 10, ink: s.color, on: backs.map((b) => b.slice(0, 3).join(" ")).join(" | ").slice(0, 80) });
  }
  return { texts, weak, out };
};

await start(); const context = await session(process.env.APP_USER, process.env.APP_PASSWORD, "/login", "/app"); const all = [];
const names = process.env.LOOKS?.split(",");
for (const look of looks.filter((l, i) => (names ? names.includes(l.name) : true) && i % of === part)) {
  const page = await context.newPage(); await page.setViewportSize({ width: 1280, height: 900 });
  await page.route("**/api/auth/me", async (r) => { const a = await r.fetch().catch(() => null); if (!a) return r.abort().catch(() => {}); const me = await a.json(); me.preferences = { ...me.preferences, theme: look.theme ?? "signature", colorMode: look.mode }; me.look = { ...me.look, theme: look.spec ? { ref: look.ref, name: look.name, spec: look.spec } : null }; await r.fulfill({ response: a, json: me }); });
  let texts = 0, weak = 0; const bad = [];
  for (const p of pages) { await page.goto(WEB + p, { waitUntil: "load" }); await page.waitForTimeout(400); await settled(page, 4000); await page.waitForTimeout(250); let c = await page.evaluate(contrast); if (c.out.length) { await page.waitForTimeout(900); c = await page.evaluate(contrast); } texts += c.texts; weak += c.weak; bad.push(...c.out.map((f) => ({ page: p, ...f }))); }
  all.push({ look: look.name, texts, weak, bad }); console.log(`${look.name}: ${texts} texts, ${weak} below 4.5, ${bad.length} below 3`); await page.close();
}
await stop(); if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify(all, null, 1));
process.exit(all.some((a) => a.bad.length) ? 1 : 0);
