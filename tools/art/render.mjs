// Draws the 3D pictures of the application and saves them as WebP. Usage: see README.md
import { createServer } from "node:http";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const here = dirname(fileURLToPath(import.meta.url)); const { chromium } = createRequire(import.meta.url)("playwright");
const three = resolve(process.env.THREE_DIR ?? join(here, "node_modules/three")); const out = resolve(process.env.OUT ?? join(here, "../../apps/web/public/art")); const only = process.argv.slice(2); const samples = Number(process.env.SAMPLES) || undefined;
const type = { ".js": "text/javascript", ".html": "text/html" };
const srv = createServer(async (q, r) => { const p = q.url.split("?")[0]; const f = p.startsWith("/three/") ? join(three, p.slice(7)) : join(here, p); try { const b = await readFile(f); r.writeHead(200, { "Content-Type": type[extname(f)] ?? "application/octet-stream" }); r.end(b); } catch { r.writeHead(404); r.end(); } }).listen(0, "127.0.0.1"); await new Promise((d) => srv.on("listening", d));
const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] }); const page = await b.newPage(); page.on("pageerror", (e) => console.error(e.message)); page.on("console", (m) => m.type() === "error" && console.error(m.text()));
await page.goto(`http://127.0.0.1:${srv.address().port}/page.html`); await page.waitForFunction(() => window.names); const names = await page.evaluate(() => window.names); await mkdir(out, { recursive: true });
for (const kind of ["hero", "prop"]) for (const n of names[kind]) { const id = `${kind}-${n}`; if (only.length && !only.includes(id)) continue; const t = Date.now();
  const png = await page.evaluate(([k, x, o]) => window.draw(k, x, o), [kind, n, samples ? { samples } : {}]);
  const webp = await page.evaluate(async (u) => { const i = new Image(); i.src = u; await i.decode(); const c = document.createElement("canvas"); c.width = i.width; c.height = i.height; c.getContext("2d").drawImage(i, 0, 0); return c.toDataURL("image/webp", 0.86); }, png);
  const buf = Buffer.from(webp.split(",")[1], "base64"); await writeFile(join(out, `${id}.webp`), buf); console.log(id, `${Math.round(buf.length / 1024)} KB`, `${((Date.now() - t) / 1000).toFixed(1)}s`); }
await b.close(); srv.close();
