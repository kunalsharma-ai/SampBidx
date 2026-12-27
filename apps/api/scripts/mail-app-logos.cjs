/**
 * Packs the official logos of the connected applications for e-mails into src/smtp/mail-app-logos.ts, from apps/web/public/apps.
 * Only needed when a logo changes:  node scripts/mail-app-logos.cjs   (needs Playwright with Chromium)
 */
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");
const from = path.resolve(__dirname, "../../web/public/apps");
const FILES = { sampforce: ["sampforce/logo-light.png", 178], samptrek: ["samptrek/logo-light.png", 179], sampconnect: ["sampconnect/icon.png", 48] };

(async () => {
  const browser = await chromium.launch(), page = await browser.newPage({ deviceScaleFactor: 2 }), rows = [];
  for (const [key, [file, width]] of Object.entries(FILES)) {
    await page.setViewportSize({ width, height: 48 });
    await page.setContent(`<body style="margin:0;background:transparent"><img src="data:image/png;base64,${fs.readFileSync(path.join(from, file)).toString("base64")}" style="display:block;width:100%;height:100%;object-fit:contain">`);
    await page.evaluate(() => document.images[0].decode());
    const png = await page.screenshot({ omitBackground: true }); rows.push(`  ${key}: "${png.toString("base64")}",`); console.log(key, `${Math.round(png.length / 1024)} KB`);
  }
  await browser.close();
  fs.writeFileSync(path.resolve(__dirname, "../src/smtp/mail-app-logos.ts"), `// Written by scripts/mail-app-logos.cjs from the official logos in apps/web/public/apps. PNG pictures (base64) that travel inside the e-mail.\nexport const MAIL_APP_LOGOS: Record<string, string> = {\n${rows.join("\n")}\n};\n`);
})();
