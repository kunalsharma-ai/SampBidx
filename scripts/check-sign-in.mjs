/**
 * Browser regression check for both sign-in pages: correct details must work the first time, in every situation that used to fail.
 * Needs a running web and API with test accounts, and Playwright (any recent version, it is not a dependency of the app).
 *
 *   WEB=http://localhost:3000 CONSOLE_USER=… CONSOLE_PASSWORD=… APP_USER=… APP_PASSWORD=… node scripts/check-sign-in.mjs
 *
 * Only for a test system: it signs in and out with these accounts.
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");

const env = (k) => process.env[k] ?? (console.error(`Set ${k}`), process.exit(2));
const web = process.env.WEB ?? "http://localhost:3000";
const PORTALS = {
  console: { login: "/console/login", home: "/console", user: env("CONSOLE_USER"), password: env("CONSOLE_PASSWORD") },
  app: { login: "/login", home: "/app", user: env("APP_USER"), password: env("APP_PASSWORD") },
};
const USER = 'input[name="username"]', PASSWORD = 'input[name="password"]', SUBMIT = "button[type=submit]";
const path = (page) => new URL(page.url()).pathname;
const browser = await chromium.launch();
const fresh = async () => { const c = await browser.newContext(); c.setDefaultTimeout(15_000); return c; };
/** One attempt only. The workspace has to open, and stay open. */
async function once(page, p) {
  await page.locator(USER).fill(p.user); await page.locator(PASSWORD).fill(p.password); await page.locator(SUBMIT).click();
  await stays(page, p);
}
async function stays(page, p) {
  await page.waitForURL((u) => u.pathname.startsWith(p.home) && u.pathname !== p.login);
  await page.waitForTimeout(1500);
  assert.ok(path(page).startsWith(p.home) && path(page) !== p.login, `was sent back to ${page.url()}`);
}

const checks = {};
for (const [name, p] of Object.entries(PORTALS)) {
  checks[`${name}: first attempt after being sent to the sign-in page`] = async (c) => { const page = await c.newPage(); await page.goto(web + p.home); await page.waitForURL(`**${p.login}*`); await once(page, p); };
  checks[`${name}: first attempt after the session has ended, back on the same page`] = async (c) => {
    const page = await c.newPage(); await page.goto(web + p.login); await once(page, p);
    const inside = name === "console" ? "/console/plans" : "/app/account", next = name === "console" ? "/console/features" : "/app/bids"; await page.goto(web + inside); await stays(page, p);
    // The session is gone and the person goes on working: the next answer of the server says so.
    await c.clearCookies(); await page.locator(`a[href="${next}"]`).first().evaluate((a) => a.click());
    await page.waitForURL((u) => u.pathname === p.login && u.searchParams.has("ended")); await page.getByText("Your session has ended").waitFor(); await once(page, p); assert.equal(path(page), next);
  };
  checks[`${name}: details filled in by the browser before the page is ready`] = async (c) => {
    const page = await c.newPage(); await page.route("**/*.js*", async (r) => { await new Promise((x) => setTimeout(x, 1200)); await r.continue().catch(() => undefined); });
    await page.goto(web + p.login, { waitUntil: "commit" }); await page.locator(USER).waitFor();
    await page.evaluate(([a, b, x, y]) => { for (const [s, v] of [[a, x], [b, y]]) document.querySelector(s).value = v; }, [USER, PASSWORD, p.user, p.password]);
    await page.locator(SUBMIT).click(); await stays(page, p);
  };
  checks[`${name}: many clicks send one request`] = async (c) => {
    const page = await c.newPage(); let sent = 0; page.on("request", (r) => { if (r.method() === "POST" && /\/auth\/(console\/)?login$/.test(r.url())) sent++; });
    await page.goto(web + p.login); await page.locator(USER).fill(p.user); await page.locator(PASSWORD).fill(p.password);
    await page.evaluate((s) => { const b = document.querySelector(s); b.click(); b.click(); b.form.requestSubmit(); b.click(); }, SUBMIT); await stays(page, p); assert.equal(sent, 1);
  };
  checks[`${name}: a wrong password is explained, the next attempt works`] = async (c) => {
    const page = await c.newPage(); await page.goto(web + p.login); await page.locator(USER).fill(p.user); await page.locator(PASSWORD).fill("not the password"); await page.locator(SUBMIT).click();
    await page.locator('[role="alert"]').getByText("is not correct").waitFor(); assert.equal(await page.locator(USER).inputValue(), p.user); await once(page, p);
  };
  checks[`${name}: Remember me stays after the browser was closed, and the sign-in page lets the person straight in`] = async (c) => {
    const page = await c.newPage(); await page.goto(web + p.login); await page.locator('input[name="remember"]').check(); await once(page, p);
    const kept = (await c.cookies()).filter((x) => x.expires > 0); assert.ok(kept.length > 0, "the session cookie has no end date");
    const later = await browser.newContext(); await later.addCookies(kept); const again = await later.newPage(); await again.goto(web + p.login); await stays(again, p); await later.close();
  };
}
checks["both portals side by side report their own presence"] = async (c) => {
  const heard = new Set(); c.on("response", (r) => { if (r.url().endsWith("/api/presence/beat") && r.ok()) heard.add(r.request().headers()["x-sbx-portal"]); });
  for (const p of [PORTALS.console, PORTALS.app]) { const page = await c.newPage(); await page.goto(web + p.login); await once(page, p); for (let i = 0; i < 40 && !heard.has(p === PORTALS.app ? "app" : "console"); i++) await page.waitForTimeout(200); }
  assert.deepEqual([...heard].sort(), ["app", "console"]);
};
checks["both portals side by side in one browser"] = async (c) => {
  const a = await c.newPage(), b = await c.newPage(); await a.goto(web + PORTALS.console.login); await once(a, PORTALS.console); await b.goto(web + PORTALS.app.login); await once(b, PORTALS.app);
  await a.reload(); await stays(a, PORTALS.console); await b.reload(); await stays(b, PORTALS.app);
};
async function toLastStep(page, free) {
  const asked = [];
  await page.route("**/api/auth/signup/username?*", (r) => { const u = new URL(r.request().url()).searchParams.get("u"); asked.push(u); return r.fulfill({ json: free(u, asked.length) }); });
  await page.goto(`${web}/signup`); await page.getByLabel("Full name").fill("Mira Sen"); await page.getByLabel("Business email").fill("mira@lotus.example"); await page.getByLabel("Mobile number").fill("98765 43210"); await page.locator(SUBMIT).click();
  await page.getByLabel("Company name").fill("Lotus"); await page.getByLabel("Industry").selectOption({ index: 1 }); await page.getByLabel("Business type").selectOption({ index: 1 });
  await page.getByRole("combobox", { name: "State or region" }).fill("Karnataka"); await page.getByRole("combobox", { name: "City" }).fill("Bengaluru"); await page.getByLabel("Company name").click(); await page.locator(SUBMIT).click();
  await page.getByText("This username is free").waitFor();
  return asked;
}
const TAKEN = { valid: true, available: false, suggestion: "mira.sen2" }, FREE = { valid: true, available: true, suggestion: null };
checks["sign-up proposes another username when the first one is taken, and asks only once"] = async (c) => {
  const page = await c.newPage(); const asked = await toLastStep(page, (u) => (u === "mira.sen" ? TAKEN : FREE)); await page.waitForTimeout(1500);
  assert.equal(await page.getByLabel("Username").inputValue(), "mira.sen2"); assert.equal(asked.length, 1);
};
checks["sign-up fills in another username when somebody takes it at the last moment"] = async (c) => {
  const page = await c.newPage(); await toLastStep(page, (u, n) => (n > 1 && u === "mira.sen" ? TAKEN : FREE));
  await page.route("**/api/auth/signup", (r) => r.fulfill({ status: 409, json: { message: "This username is taken", fields: [{ path: "username", message: "Taken, try another" }] } }));
  for (const i of [0, 1]) { await page.locator('input[autocomplete="new-password"]').nth(i).fill("Vx4!Harbor-Lantern"); await page.locator(".af-check input").nth(i).check(); }
  await page.locator(SUBMIT).click(); await page.getByText("Another free one is filled in").waitFor(); await page.waitForTimeout(600);
  assert.equal(await page.getByLabel("Username").inputValue(), "mira.sen2");
};

let bad = 0;
const only = process.argv[2]; const list = Object.entries(checks).filter(([n]) => !only || n.includes(only));
for (let i = 0; i < list.length; i += 4) await Promise.all(list.slice(i, i + 4).map(async ([name, run]) => {
  const c = await fresh();
  try { await run(c); console.log("ok  ", name); } catch (e) { bad++; console.log("FAIL", name, "\n     ", String(e.message).split("\n").slice(0, 5).join(" ")); }
  await c.close();
}));
await browser.close();
console.log(bad ? `${bad} of ${list.length} failed` : `all ${list.length} passed`);
process.exit(bad ? 1 : 0);
