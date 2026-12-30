/**
 * Browser check of everything that opens: presses each different button of a page once and looks at the window, menu, tab or form that appears.
 * It must lie inside the screen and on top, its last buttons must be reachable, nothing in it may overlap or be cut off, and Escape must close it.
 * An empty form is also sent, to see the validation messages. Nothing is saved: every request except reading is stopped in the browser.
 *
 * Same settings as scripts/check-layout.mjs (WEB, APP_USER, APP_PASSWORD, CONSOLE_USER, CONSOLE_PASSWORD, ONLY, SIZES, SCHEME, LANG_CODE, OUT, WORKERS, PARAMS).
 */
import { writeFileSync } from "node:fs";
import { inspect } from "./layout/inspect.mjs";
import { WEB, SCREENS, crashed, finish, groups, settled } from "./layout/pages.mjs";

const SIZES = SCREENS("375x812,1280x720");
const OVER = "[role=dialog], [role=alertdialog], [role=menu], [role=listbox], [data-popover]";
const SKIP = /sign out|log ?out|print|download|export|full screen/i;
const findings = [], opened = [], failed = []; let pressed = 0, windows = 0; const headerDone = new Set();

/** The different buttons on the page. Rows of a list have the same buttons, so numbers and names are left out of the key. */
const buttons = (scope) => {
  const root = scope ? [...document.querySelectorAll(scope)].filter((e) => e.checkVisibility()).at(-1) : document; if (!root) return [];
  const names = new Map();
  for (const b of root.querySelectorAll("button, [role=tab], [role=combobox], summary")) {
    if (b.disabled || !b.checkVisibility() || b.getAttribute("aria-disabled") === "true") continue;
    const raw = (b.getAttribute("aria-label") || b.innerText || b.title || "").trim().replace(/\s+/g, " ").slice(0, 80), row = b.closest("tr, li, article");
    const key = `${row ? "row:" + (b.className.slice?.(0, 60) ?? "") + raw.split(" ")[0] : raw.replace(/\d+/g, "#")}`; if (names.has(key)) continue;
    names.set(key, { key, raw, header: !!b.closest("header.sticky, aside, nav") }); b.dataset.cw = key;
  }
  return [...names.values()];
};
/** Where the newest open part lies, and what of it cannot be used. */
const placed = (over) => {
  const all = [...document.querySelectorAll(over)].filter((e) => e.checkVisibility() && e.getBoundingClientRect().width > 4), newest = all.at(-1), e = newest?.closest("[data-popover]") ?? newest; if (!e) return null;
  const r = e.getBoundingClientRect(), bad = [], W = window.innerWidth, H = window.innerHeight;
  if (r.left < -1 || r.right > W + 1 || r.top < -1 || r.bottom > H + 1) bad.push(["off-screen", `${Math.round(r.left)},${Math.round(r.top)} to ${Math.round(r.right)},${Math.round(r.bottom)} on ${W}x${H}`]);
  const last = [...e.querySelectorAll("button, a[href], input, select, textarea")].filter((b) => b.checkVisibility() && !b.disabled).at(-1);
  if (last) { last.scrollIntoView({ block: "nearest" }); const b = last.getBoundingClientRect(), hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); if (b.width > 2 && !(hit && (last.contains(hit) || hit.contains(last) || hit.closest("[aria-live]")))) bad.push(["not-reachable", `${(last.innerText || last.getAttribute("aria-label") || last.tagName).slice(0, 40)} is under ${hit ? hit.tagName.toLowerCase() + "." + String(hit.className).slice(0, 60) : "nothing"}`]); }
  return { n: all.length, name: (e.getAttribute("aria-label") || e.innerText || "").trim().replace(/\s+/g, " ").slice(0, 60), bad };
};
const count = (over) => [...document.querySelectorAll(over)].filter((e) => e.checkVisibility() && e.getBoundingClientRect().width > 4).length;
const press = ([key, scope]) => { const root = scope ? [...document.querySelectorAll(scope)].filter((e) => e.checkVisibility()).at(-1) : document; const b = [...(root ?? document).querySelectorAll("[data-cw]")].find((x) => x.dataset.cw === key && x.isConnected && x.checkVisibility() && !x.disabled); if (!b) return false; b.scrollIntoView({ block: "center" }); b.focus?.(); b.click(); return true; };

/** Windows whose inside was tried already: the same one opens from many pages. */
const tried = new Set();
async function check(context, route, address) {
  for (const [width, height] of SIZES) {
    const page = await context.newPage(); page.setDefaultTimeout(8000); const size = `${width}x${height}`;
    await page.route("**/api/**", (r) => (["GET", "HEAD"].includes(r.request().method()) ? r.continue() : r.fulfill({ status: 400, contentType: "application/json", body: '{"message":"Stopped by the layout check"}' })));
    page.on("dialog", (d) => d.dismiss().catch(() => {}));
    const note = (step, list) => { for (const f of list) findings.push({ route, address, size, step, ...f }); };
    const load = async () => { await page.goto(WEB + address, { waitUntil: "load", timeout: 30_000 }); await page.waitForTimeout(300); await settled(page, 4000); await crashed(page); };
    const look = async (step, before) => {
      const p = await page.evaluate(placed, OVER); if (!p || p.n <= before) return null; windows++;
      note(step, p.bad.map(([kind, detail]) => ({ kind, el: p.name, detail }))); note(step, (await page.evaluate(inspect, OVER)).filter((f) => f.kind !== "covered")); return p;
    };
    try {
      await page.setViewportSize({ width, height }); await load(); const path = new URL(page.url()).pathname; const known = new Set((await page.evaluate(inspect, null)).map((f) => f.kind + f.el));
      for (const b of await page.evaluate(buttons, null)) {
        if (SKIP.test(b.raw)) continue; if (b.header) { if (process.env.HEADER === "0") continue; const k = size + route.split("/")[1] + b.key; if (headerDone.has(k)) continue; headerDone.add(k); }
        const before = await page.evaluate(count, OVER); const text = await page.evaluate(() => document.body.innerText.length); await page.evaluate(buttons, null); if (!(await page.evaluate(press, [b.key, null]))) continue; pressed++; await page.waitForTimeout(340);
        if (new URL(page.url()).pathname !== path) { await load(); continue; }
        const step = `press "${b.raw}"`; const w = await look(step, before);
        if (!w) { if (Math.abs((await page.evaluate(() => document.body.innerText.length)) - text) > 12) { await settled(page, 2500); note(step, (await page.evaluate(inspect, null)).filter((f) => !known.has(f.kind + f.el))); } continue; }
        await settled(page, 2000);
        // Dropdowns, date fields and tabs inside the window, then the empty form
        const all = (await page.evaluate(buttons, OVER)).slice(0, 14), same = size + w.name + all.map((x) => x.key).join(); const inner = tried.has(same) ? [] : all; tried.add(same); const send = inner.filter((x) => /^(save|add|create|send|continue|submit|next|invite|request|apply|start|update|upload)/i.test(x.raw)).at(-1);
        for (const x of inner) {
          if (x === send || SKIP.test(x.raw) || /^(close|cancel|back|remove|delete)/i.test(x.raw)) continue; const n = await page.evaluate(count, OVER); await page.evaluate(buttons, OVER); if (!(await page.evaluate(press, [x.key, OVER]))) continue; pressed++; await page.waitForTimeout(340);
          if (new URL(page.url()).pathname !== path) break; if (await look(`${step}, then "${x.raw}"`, n)) { await page.keyboard.press("Escape"); await page.waitForTimeout(260); const now = await page.evaluate(count, OVER); if (now < n && !/QuickCalc|Quick Notes|Capture & Record|Add another capture/.test(x.raw)) { note(`${step}, then "${x.raw}"`, [{ kind: "escape", el: w.name, detail: "Escape closed more than the newest part" }]); break; } if (now > n) { await page.mouse.click(2, 2); break; } }
        }
        if (send && new URL(page.url()).pathname === path && (await page.evaluate(press, [send.key, OVER]))) { await page.waitForTimeout(260); note(`${step}, then "${send.raw}" with empty fields`, (await page.evaluate(inspect, OVER)).filter((f) => f.kind !== "covered")); }
        for (let i = 0; i < 4 && (await page.evaluate(count, OVER)) > before; i++) { await page.keyboard.press("Escape"); await page.waitForTimeout(260); }
        if ((await page.evaluate(count, OVER)) > before) { note(step, [{ kind: "escape", el: w.name, detail: "Escape does not close it" }]); await load(); } else if (new URL(page.url()).pathname !== path) await load();
      }
      opened.push({ route, address, size });
    } catch (e) { failed.push({ route, address, size, why: String(e.message).split("\n")[0] }); } finally { await page.close(); }
  }
}
const missing = await groups(check);
console.log(`${pressed} buttons pressed, ${windows} windows, menus and lists looked at`);
if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify({ findings, opened, failed, missing, pressed, windows }, null, 1));
finish(findings, opened, failed, missing);
