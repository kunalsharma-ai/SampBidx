/**
 * Draws the pictures used in e-mails and writes them to src/smtp/mail-art.ts.
 * Only needed when a picture changes:  node scripts/mail-art.cjs   (needs Playwright with Chromium)
 * Each picture is white and see-through, so it fits every organisation's colour.
 */
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { chromium } = require("playwright");

const root = path.resolve(__dirname, "../../..");
const icons = path.join(fs.realpathSync(path.join(root, "apps/web/node_modules/lucide-react")), "dist/esm/icons");

// name: [large icon, left card, right card]
const SCENES = {
  crown: ["crown", "users", "settings"],
  admin: ["shield-check", "users", "clipboard-list"],
  member: ["user-check", "briefcase", "star"],
  rocket: ["rocket", "star", "check"],
  hourglass: ["hourglass", "mail", "refresh-cw"],
  mailcheck: ["mail-check", "at-sign", "check"],
  key: ["key-round", "smartphone", "check"],
  lock: ["lock-keyhole", "key-round", "shield"],
  shield: ["shield-check", "lock", "check"],
  ticket: ["ticket", "user-plus", "star"],
  building: ["building-2", "check", "star"],
  alert: ["shield-alert", "map-pin", "monitor"],
  resend: ["mail", "refresh-cw", "check"],
  pause: ["pause", "lock", "clock"],
  done: ["party-popper", "star", "check"],
  back: ["door-open", "check", "star"],
  inbox: ["inbox", "file-text", "bell"],
  task: ["clipboard-check", "user", "calendar"],
  send: ["send", "file-text", "check"],
  gavel: ["gavel", "check", "file-text"],
  clock: ["alarm-clock", "calendar", "bell"],
  chat: ["message-circle", "users", "bell"],
  bell: ["bell", "message-circle", "check"],
  chart: ["chart-column", "trending-up", "file-text"],
  handshake: ["handshake", "file-text", "tag"],
  order: ["file-check", "package", "check"],
  quote: ["file-text", "calculator", "check"],
  plug: ["plug-zap", "mail", "check"],
};

function icon(name) {
  const src = fs.readFileSync(path.join(icons, `${name}.mjs`), "utf8");
  const alias = src.match(/from '\.\/([\w-]+)\.mjs'/);
  if (alias) return icon(alias[1]);
  const nodes = [...src.matchAll(/\[\s*"(path|circle|rect|line|polyline|polygon|ellipse)",\s*\{([^}]*)\}\s*\]/g)];
  if (!nodes.length) throw new Error(`No drawing for ${name}`);
  return nodes.map(([, tag, attrs]) => `<${tag} ${[...attrs.matchAll(/"?([\w-]+)"?:\s*"([^"]*)"/g)].filter((a) => a[1] !== "key").map((a) => `${a[1]}="${a[2]}"`).join(" ")}/>`).join("");
}
const put = (name, x, y, size, width) => `<g transform="translate(${x - size / 2} ${y - size / 2}) scale(${size / 24})" fill="none" stroke="#fff" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round">${icon(name)}</g>`;
const tile = (x, y, s, r, turn, inner, o) => `<g transform="rotate(${turn} ${x} ${y})"><rect x="${x - s / 2}" y="${y - s / 2}" width="${s}" height="${s}" rx="${r}" fill="#fff" fill-opacity="${o}" stroke="#fff" stroke-opacity=".55" stroke-width="1.5"/>${inner}</g>`;
const spark = (x, y, s, o) => `<path d="M${x} ${y - s}Q${x} ${y} ${x + s} ${y}Q${x} ${y} ${x} ${y + s}Q${x} ${y} ${x - s} ${y}Q${x} ${y} ${x} ${y - s}Z" fill="#fff" fill-opacity="${o}"/>`;
const dot = (x, y, r, o) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" fill-opacity="${o}"/>`;

function scene([main, left, right]) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="440" height="150" viewBox="0 0 440 150">
<path d="M104 100C124 122 136 98 146 88M294 88C308 108 324 96 336 76" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="2" stroke-dasharray="2 8" stroke-linecap="round"/>
<circle cx="220" cy="75" r="72" fill="#fff" fill-opacity=".1"/><circle cx="220" cy="75" r="56" fill="#fff" fill-opacity=".12"/>
${tile(72, 90, 52, 15, -9, put(left, 72, 90, 25, 2), 0.2)}${tile(368, 60, 52, 15, 9, put(right, 368, 60, 25, 2), 0.2)}
${tile(220, 75, 84, 25, 0, put(main, 220, 75, 46, 1.8), 0.24)}
${spark(140, 32, 9, 0.95)}${spark(302, 118, 8, 0.9)}${spark(424, 112, 6, 0.75)}${spark(20, 46, 6, 0.75)}
${dot(118, 124, 4, 0.7)}${dot(322, 26, 4.5, 0.7)}${dot(170, 132, 2.5, 0.8)}${dot(272, 14, 2.5, 0.8)}${dot(28, 122, 3, 0.55)}${dot(412, 26, 3, 0.55)}</svg>`;
}

/** The scenes only hold white, so one see-through value per point is enough: a quarter of the size of a normal PNG. */
function whitePng(alpha, width, height) {
  const table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = table[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]); const len = Buffer.alloc(4), sum = Buffer.alloc(4); len.writeUInt32BE(data.length); sum.writeUInt32BE(crc(body)); return Buffer.concat([len, body, sum]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head.set([8, 3, 0, 0, 0], 8);
  const rows = Buffer.alloc((width + 1) * height);
  for (let y = 0; y < height; y++) rows.set(alpha.subarray(y * width, (y + 1) * width), y * (width + 1) + 1);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("PLTE", Buffer.alloc(768, 255)), chunk("tRNS", Buffer.from(Array.from({ length: 256 }, (_, i) => i))), chunk("IDAT", zlib.deflateSync(rows, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ deviceScaleFactor: 2 });
  const shot = async (svg, width, height) => {
    await page.setViewportSize({ width, height });
    await page.setContent(`<body style="margin:0;background:transparent">${svg}</body>`);
    return (await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width, height } })).toString("base64");
  };
  const white = async (svg, width, height) => {
    const png = await shot(svg, width, height);
    const alpha = await page.evaluate(async (src) => {
      const img = new Image(); img.src = `data:image/png;base64,${src}`; await img.decode();
      const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
      const x = c.getContext("2d"); x.drawImage(img, 0, 0);
      return Array.from(x.getImageData(0, 0, c.width, c.height).data.filter((_, i) => i % 4 === 3));
    }, png);
    // 64 steps of transparency look the same and pack much smaller.
    return whitePng(Uint8Array.from(alpha, (a) => Math.round(a / 4.05) * 4.05), width * 2, height * 2).toString("base64");
  };
  const out = {};
  for (const [name, def] of Object.entries(SCENES)) out[name] = await white(scene(def), 440, 150);
  const logo = fs.readFileSync(path.join(root, "apps/web/public/brand/sampbidx-logo-light.svg"), "utf8").replace(/<style>[\s\S]*?<\/style>/g, "").replace(/width="\d+" height="\d+"/, 'width="166" height="42"');
  out.logo = await shot(logo, 166, 42);
  await browser.close();
  const file = path.join(root, "apps/api/src/smtp/mail-art.ts");
  fs.writeFileSync(file, `// Written by scripts/mail-art.cjs. PNG pictures (base64) that travel inside the e-mail, so no web server has to deliver them.\nexport const MAIL_ART: Record<string, string> = {\n${Object.entries(out).map(([k, v]) => `  ${k}: "${v}",`).join("\n")}\n};\n`);
  console.log(Object.entries(out).map(([k, v]) => `${k} ${Math.round(v.length * 0.75 / 1024)} KB`).join(", "));
})();
