/**
 * Browser check of the layout of every page: nothing may overlap, leave its box, be cut off or make the page wider than the screen.
 * Needs a running web and API with test accounts and test data, and Playwright (any recent version, it is not a dependency of the app).
 *
 *   WEB=http://localhost:3000 APP_USER=… APP_PASSWORD=… node scripts/check-layout.mjs
 *
 * Optional: CONSOLE_USER, CONSOLE_PASSWORD   also the pages of the Console
 *           CLIENT_WORKSPACE, VENDOR_WORKSPACE   also the workspaces, each as address:username:password
 *           ONLY=/app/bids,/console          only these addresses (each with everything below it when it ends in *)
 *           SIZES=320x568,1440x900           other screens (the default is the list SIZES below)
 *           SCHEME=dark                      the device prefers dark
 *           LANG_CODE=de                     another language
 *           SHOTS=folder                     a picture of every page and size
 *           OUT=file.json                    all findings as a file
 *           WORKERS=4                        pages at the same time
 *
 * Pages are found in apps/web/app. Addresses with an id are filled in from links on the other pages, or from PARAMS (JSON: pattern to address).
 * It only opens pages. It saves nothing. The exit code is 1 when there are findings.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inspect } from "./layout/inspect.mjs";
import { WEB, SCREENS, collect, crashed, finish, groups, settled } from "./layout/pages.mjs";

const SIZES = SCREENS("320x568,375x812,430x932,600x900,768x1024,900x700,1024x1366,1280x720,1440x900,1920x1080"); const { SHOTS, OUT } = process.env;
const findings = [], opened = [], failed = [];
async function check(context, route, address) {
  const page = await context.newPage();
  try {
    await page.goto(WEB + address, { waitUntil: "load", timeout: 30_000 }); await page.waitForTimeout(350); await settled(page); await crashed(page);
    await collect(page);
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height }); await page.waitForTimeout(180); await settled(page, 2000);
      let found = await page.evaluate(inspect, null);
      // Something still moving after the change of size is not a finding: it has to be there a moment later too
      if (found.length) { await page.waitForTimeout(450); const again = new Set((await page.evaluate(inspect, null)).map((f) => f.kind + f.el)); found = found.filter((f) => again.has(f.kind + f.el)); }
      for (const f of found) findings.push({ route, address, size: `${width}x${height}`, ...f });
      if (SHOTS) await page.screenshot({ path: join(SHOTS, `${address.replace(/[^\w-]+/g, "_").slice(1) || "home"}-${width}.png`), fullPage: true });
    }
    opened.push({ route, address, at: new URL(page.url()).pathname });
  } catch (e) { failed.push({ route, address, why: String(e.message).split("\n")[0] }); } finally { await page.close(); }
}
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const missing = await groups(check);
if (OUT) writeFileSync(OUT, JSON.stringify({ findings, opened, failed, missing }, null, 1));
finish(findings, opened, failed, missing);
