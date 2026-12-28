/** Shared by the browser checks of the layout: which pages there are, signing in, waiting until a page is still, and the summary. */
import { readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const { chromium } = createRequire(import.meta.url)("playwright");

export const WEB = process.env.WEB ?? "http://localhost:3000";
export const SCREENS = (usual) => (process.env.SIZES ?? usual).split(",").map((s) => s.split("x").map(Number));
const ONLY = process.env.ONLY?.split(",");
const { SCHEME = "light", LANG_CODE } = process.env;
const PARAMS = JSON.parse(process.env.PARAMS ?? "{}");
const root = join(dirname(fileURLToPath(import.meta.url)), "../../apps/web/app");

/** Every page.tsx as an address, for example /app/bids/[id]. */
function pages(dir, at = "") {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? pages(join(dir, e.name), /^\(.*\)$/.test(e.name) ? at : `${at}/${e.name}`) : e.name === "page.tsx" ? [at || "/"] : []));
}
const all = pages(root).sort();
const isConsole = (r) => r === "/console" || (r.startsWith("/console/") && !/^\/console\/(login|setup|create-password)/.test(r));
const isApp = (r) => r === "/app" || r.startsWith("/app/");
/** Pages of a Client or Vendor Workspace. The accounts come as "address:username:password". */
const portal = (side) => (r) => r.startsWith(`/${side}-workspace/`); const isPortal = (r) => portal("client")(r) || portal("vendor")(r);
const SPACES = { client: process.env.CLIENT_WORKSPACE?.split(":"), vendor: process.env.VENDOR_WORKSPACE?.split(":") };
const wanted = (r) => !ONLY || ONLY.some((o) => (o.endsWith("*") ? r.startsWith(o.slice(0, -1)) : r === o));
const pattern = (r) => new RegExp(`^${r.replace(/\/\[\[\.\.\.\w+\]\]/g, "").replace(/\[\w+\]/g, "(?!new$|import$)[\\w-]{6,}")}$`);

const links = new Set(); let browser;
export const start = async () => { browser ??= await chromium.launch(); }; export const stop = () => browser.close();
export async function session(user, password, login, home) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", colorScheme: SCHEME });
  // The language belongs to the account. It is only changed in the answer this browser gets.
  if (LANG_CODE) await context.route("**/api/auth/me", async (r) => { const a = await r.fetch().catch(() => null); if (!a) return r.abort().catch(() => {}); if (!a.ok()) return r.fulfill({ response: a }); const me = await a.json(); me.preferences = { ...me.preferences, language: LANG_CODE }; await r.fulfill({ response: a, json: me }); });
  if (!user) return context;
  const page = await context.newPage();
  await page.goto(WEB + login); await page.locator('input[name="username"]').fill(user); await page.locator('input[name="password"]').fill(password); await page.locator("button[type=submit]").click();
  await page.waitForURL((u) => u.pathname.startsWith(home) && u.pathname !== login, { timeout: 20_000 });
  await page.waitForTimeout(1500); await page.close();
  return context;
}
/** The same for a workspace: the sign-in is shown in place, so the address stays. */
async function workspace(side) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" }), page = await context.newPage(), [slug, user, password] = SPACES[side];
  await page.goto(`${WEB}/${side}-workspace/${slug}`); await page.locator('input[autocomplete="username"]').fill(user); await page.locator('input[autocomplete="current-password"]').fill(password); await page.locator("form button[type=submit]").click();
  await page.locator("#content").waitFor({ timeout: 20_000 }); await page.close(); return context;
}
/** A page that crashed looks tidy to every other check. */
export const crashed = async (page) => { if (await page.evaluate(() => /This page couldn.t load|Application error/.test(document.body.innerText))) throw new Error("The page crashed"); };
/** The page has stopped loading and moving: no skeletons, and the same height twice. */
export async function settled(page, ms = 6000) {
  const end = Date.now() + ms; let last = "";
  while (Date.now() < end) {
    const now = await page.evaluate(() => `${document.querySelectorAll(".skeleton").length}|${document.documentElement.scrollHeight}|${document.body.innerText.length}`);
    if (now === last && now.startsWith("0|")) return;
    last = now; await page.waitForTimeout(150);
  }
}
export const collect = async (page) => { for (const l of await page.evaluate(() => [...document.querySelectorAll("a[href^='/']")].map((a) => a.getAttribute("href").split(/[?#]/)[0]))) links.add(l); };
async function run(check, context, routes) {
  const queue = [...routes];
  await Promise.all(Array.from({ length: Number(process.env.WORKERS ?? 4) }, async () => { for (let r; (r = queue.shift()); ) await check(context, r[0], r[1]); }));
}

/** Opens every wanted page with the right account and gives it to the check. Returns the addresses nobody could open. */
export async function groups(check) {
  await start();
  const parts = [
    [isApp, () => session(process.env.APP_USER, process.env.APP_PASSWORD, "/login", "/app"), !!process.env.APP_USER],
    [isConsole, () => session(process.env.CONSOLE_USER, process.env.CONSOLE_PASSWORD, "/console/login", "/console"), !!process.env.CONSOLE_USER],
    ...["client", "vendor"].map((side) => [portal(side), () => workspace(side), !!SPACES[side], (r) => r.replace("[slug]", SPACES[side][0])]),
    [(r) => !isApp(r) && !isConsole(r) && !isPortal(r), () => session(), true],
  ];
  const missing = [];
  for (const [belongs, open, able, fill = (r) => r] of parts) {
    const mine = all.filter((r) => belongs(r) && wanted(r)); if (!mine.length) continue;
    if (!able) { missing.push(...mine); continue; }
    const context = await open(); const plain = mine.filter((r) => !/\[\w/.test(fill(r)));
    await run(check, context, plain.map((r) => [r, fill(r).replace(/\/\[\[.*/, "")]));
    const ids = mine.filter((r) => /\[\w/.test(fill(r))).map((r) => [r, PARAMS[r] ?? [...links].find((l) => pattern(fill(r)).test(l))]);
    missing.push(...ids.filter(([, a]) => !a).map(([r]) => r)); await run(check, context, ids.filter(([, a]) => a)); await context.close();
  }
  await browser.close(); return missing;
}

export function finish(findings, opened, failed, missing) {
  const by = (k) => Object.entries(findings.reduce((n, f) => ({ ...n, [f[k]]: (n[f[k]] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1]);
  console.log(`${opened.length} pages, ${findings.length} findings`);
  for (const [k, n] of by("kind")) console.log(`  ${k}: ${n}`);
  for (const [r, n] of by("route").slice(0, 25)) console.log(`  ${String(n).padStart(4)}  ${r}`);
  if (failed.length) console.log("Not opened:", failed.map((f) => `${f.address} (${f.why})`).join(", "));
  if (missing.length) console.log("No address or account for:", missing.join(", "));
  process.exit(findings.length || failed.length ? 1 : 0);
}
