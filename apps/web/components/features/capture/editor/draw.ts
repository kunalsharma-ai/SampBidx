import type { Box } from "../engine/page";
import { canvasOf } from "../engine/output";
import type { Frame, Item, ShapeName, Sheet } from "../types";

/** Draws a picture with everything on it. The editor and the finished file use the same code, so they look the same. */
export const FONT = '"Source Sans 3 Variable", system-ui, sans-serif';
export const SHAPES: ShapeName[] = ["star", "diamond", "triangle", "check", "cross", "heart"];
export const boxOf = (x0: number, y0: number, x1: number, y1: number): Box => ({ x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) });
/** Black or white, whichever can be read on a colour */
export const inkOn = (c: string) => { const n = parseInt(c.slice(1), 16), f = (v: number) => { v /= 255; return v <= 0.04 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(n >> 16) + 0.7152 * f((n >> 8) & 255) + 0.0722 * f(n & 255) > 0.35 ? "#0f172a" : "#ffffff"; };

type Pen = CanvasRenderingContext2D;
export function shapePath(s: ShapeName, b: Box): Path2D {
  const p = new Path2D(), at = (x: number, y: number) => [b.x + x * b.w, b.y + y * b.h] as const, poly = (l: [number, number][], close = true) => { l.forEach(([x, y], i) => (i ? p.lineTo(...at(x, y)) : p.moveTo(...at(x, y)))); if (close) p.closePath(); };
  if (s === "diamond") poly([[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]]); else if (s === "triangle") poly([[0.5, 0], [1, 1], [0, 1]]); else if (s === "check") poly([[0.05, 0.55], [0.38, 0.88], [0.95, 0.12]], false); else if (s === "cross") { poly([[0.1, 0.1], [0.9, 0.9]], false); poly([[0.9, 0.1], [0.1, 0.9]], false); }
  else if (s === "star") poly([...Array(10)].map((_, i) => { const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 0.2 : 0.5; return [0.5 + r * Math.cos(a), 0.52 + r * Math.sin(a)]; }));
  else { const [x, y] = at(0.5, 0.95); p.moveTo(x, y); p.bezierCurveTo(...at(-0.35, 0.4), ...at(0.2, -0.2), ...at(0.5, 0.25)); p.bezierCurveTo(...at(0.8, -0.2), ...at(1.35, 0.4), x, y); p.closePath(); }
  return p;
}
const lines = (t: string) => t.split("\n");
const meter = typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d");
export function textSize(text: string, font: number) { if (!meter) return { w: 0, h: 0 }; meter.font = `700 ${font}px ${FONT}`; const l = lines(text || " "); return { w: Math.max(...l.map((x) => meter.measureText(x).width), font * 0.5), h: l.length * font * 1.28 }; }
/** Breaks a text so that it fits a width */
function wrap(c: Pen, text: string, w: number) { const out: string[] = []; for (const l of lines(text)) { let cur = ""; for (const word of l.split(" ")) { const t = cur ? `${cur} ${word}` : word; if (cur && c.measureText(t).width > w) { out.push(cur); cur = word; } else cur = t; } out.push(cur); } return out; }
const rtl = (t: string) => /[\u0590-\u08ff]/.test(t);
function write(c: Pen, text: string[], x: number, y: number, font: number, w: number) { c.textBaseline = "middle"; text.forEach((l, i) => { const r = rtl(l); c.direction = r ? "rtl" : "ltr"; c.textAlign = r ? "right" : "left"; c.fillText(l, r ? x + w : x, y + font * (0.64 + i * 1.28)); }); c.direction = "ltr"; c.textAlign = "left"; }
function arrow(c: Pen, x0: number, y0: number, x1: number, y1: number, width: number) { const a = Math.atan2(y1 - y0, x1 - x0), s = Math.min(width * 4.2 + 6, Math.hypot(x1 - x0, y1 - y0) * 0.6 + 2); c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1 - Math.cos(a) * s * 0.7, y1 - Math.sin(a) * s * 0.7); c.stroke(); c.beginPath(); c.moveTo(x1, y1); c.lineTo(x1 - s * Math.cos(a - 0.45), y1 - s * Math.sin(a - 0.45)); c.lineTo(x1 - s * 0.72 * Math.cos(a), y1 - s * 0.72 * Math.sin(a)); c.lineTo(x1 - s * Math.cos(a + 0.45), y1 - s * Math.sin(a + 0.45)); c.closePath(); c.fill(); }
function smooth(c: Pen, p: number[]) { c.beginPath(); c.moveTo(p[0], p[1]); if (p.length < 5) { c.lineTo(p[2] ?? p[0] + 0.1, p[3] ?? p[1]); } else { for (let i = 2; i < p.length - 2; i += 2) c.quadraticCurveTo(p[i], p[i + 1], (p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2); c.lineTo(p.at(-2)!, p.at(-1)!); } c.stroke(); }

/** Hides what is below for good: only a few averaged colours are left, nothing that could be made sharp again. */
function hide(c: Pen, base: HTMLCanvasElement, it: Extract<Item, { t: "hide" }>) {
  const x = Math.max(0, Math.floor(it.b.x)), y = Math.max(0, Math.floor(it.b.y)), w = Math.min(base.width, Math.ceil(it.b.x + it.b.w)) - x, h = Math.min(base.height, Math.ceil(it.b.y + it.b.h)) - y; if (w < 1 || h < 1) return;
  if (it.how === "solid") { c.fillStyle = it.color; c.fillRect(x, y, w, h); return; }
  const cell = Math.max(10, Math.min(48, Math.round(Math.max(Math.min(w, h) / 3, it.width * 3)))), cw = Math.max(1, Math.round(w / cell)), ch = Math.max(1, Math.round(h / cell)); let s = canvasOf(w, h); s.getContext("2d")!.drawImage(base, x, y, w, h, 0, 0, w, h);
  // Half by half, so that every pixel counts into the average
  while (s.width > cw * 2 || s.height > ch * 2) { const n = canvasOf(Math.max(cw, Math.ceil(s.width / 2)), Math.max(ch, Math.ceil(s.height / 2))); n.getContext("2d")!.drawImage(s, 0, 0, n.width, n.height); s = n; } const t = canvasOf(cw, ch); t.getContext("2d")!.drawImage(s, 0, 0, cw, ch);
  c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip(); c.imageSmoothingEnabled = it.how === "blur"; c.imageSmoothingQuality = "high"; c.drawImage(t, 0, 0, cw, ch, x, y, w, h); c.restore();
}

function drawItem(c: Pen, base: HTMLCanvasElement, it: Item) {
  c.save(); c.strokeStyle = c.fillStyle = it.color; c.lineWidth = it.width; c.lineCap = c.lineJoin = "round";
  switch (it.t) {
    case "pen": smooth(c, it.p); break;
    case "marker": c.globalAlpha = 0.38; c.lineWidth = it.width * 5; c.lineCap = "butt"; smooth(c, it.p); break;
    case "line": c.beginPath(); c.moveTo(it.p[0], it.p[1]); c.lineTo(it.p[2], it.p[3]); c.stroke(); break;
    case "arrow": arrow(c, ...it.p, it.width); break;
    case "measure": {
      const [x0, y0, x1, y1] = it.p, a = Math.atan2(y1 - y0, x1 - x0) + Math.PI / 2, e = it.width * 3 + 4; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); for (const [x, y] of [[x0, y0], [x1, y1]]) { c.moveTo(x - e * Math.cos(a), y - e * Math.sin(a)); c.lineTo(x + e * Math.cos(a), y + e * Math.sin(a)); } c.stroke();
      const t = `${Math.round(Math.hypot(x1 - x0, y1 - y0))} px`, f = 12 + it.width * 2.5, s = textSize(t, f), mx = (x0 + x1) / 2, my = (y0 + y1) / 2; c.beginPath(); c.roundRect(mx - s.w / 2 - f * 0.5, my - s.h / 2 - f * 0.15, s.w + f, s.h + f * 0.3, f * 0.5); c.fill(); c.fillStyle = inkOn(it.color); c.font = `700 ${f}px ${FONT}`; write(c, [t], mx - s.w / 2, my - s.h / 2, f, s.w); break;
    }
    case "rect": c.beginPath(); c.roundRect(it.b.x, it.b.y, it.b.w, it.b.h, Math.min(it.width * 1.5, it.b.w / 2, it.b.h / 2)); if (it.fill) c.fill(); else c.stroke(); break;
    case "ellipse": c.beginPath(); c.ellipse(it.b.x + it.b.w / 2, it.b.y + it.b.h / 2, it.b.w / 2, it.b.h / 2, 0, 0, 7); if (it.fill) c.fill(); else c.stroke(); break;
    case "shape": { const p = shapePath(it.shape, it.b); if (it.fill && it.shape !== "check" && it.shape !== "cross") c.fill(p); else { if (it.shape === "check" || it.shape === "cross") c.lineWidth = it.width * 1.6; c.stroke(p); } break; }
    case "text": { const s = textSize(it.text, it.font), m = it.font * 0.35; if (it.back) { c.beginPath(); c.roundRect(it.x - m, it.y - m * 0.6, s.w + 2 * m, s.h + m * 1.2, it.font * 0.3); c.fill(); c.fillStyle = inkOn(it.color); } c.font = `700 ${it.font}px ${FONT}`; write(c, lines(it.text), it.x, it.y, it.font, s.w); break; }
    case "callout": {
      const { x, y, w, h } = it.b, [tx, ty] = it.tip, cx = x + w / 2, cy = y + h / 2, a = Math.atan2(ty - cy, tx - cx), g = Math.min(w, h) * 0.22, r = Math.min(it.font * 0.6, w / 2, h / 2); c.beginPath(); c.roundRect(x, y, w, h, r); c.fill(); c.beginPath(); c.moveTo(cx + g * Math.cos(a + 1.57), cy + g * Math.sin(a + 1.57)); c.lineTo(tx, ty); c.lineTo(cx + g * Math.cos(a - 1.57), cy + g * Math.sin(a - 1.57)); c.closePath(); c.fill();
      c.fillStyle = inkOn(it.color); c.font = `700 ${it.font}px ${FONT}`; const m = it.font * 0.6, l = wrap(c, it.text, w - 2 * m), th = l.length * it.font * 1.28; c.beginPath(); c.rect(x, y, w, h); c.clip(); write(c, l, x + m, y + Math.max(m * 0.5, (h - th) / 2), it.font, w - 2 * m); break;
    }
    case "step": case "note": { const r = it.font; c.beginPath(); if (it.t === "step") c.arc(it.x, it.y, r, 0, 7); else c.roundRect(it.x - r, it.y - r, 2 * r, 2 * r, [r, r, r, r * 0.15]); c.fill(); c.lineWidth = r * 0.14; c.strokeStyle = "#fff"; c.stroke(); c.fillStyle = inkOn(it.color); c.font = `800 ${r * 1.1}px ${FONT}`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(String(it.n), it.x, it.y + r * 0.06); break; }
    case "cursor": { const s = it.font / 12; c.translate(it.x, it.y); c.scale(s, s); const p = new Path2D("M0 0 L0 17 L4.2 13.2 L6.9 19.4 L9.8 18.1 L7.2 12.1 L12.6 11.8 Z"); c.lineWidth = 1.6; c.strokeStyle = "#fff"; c.stroke(p); c.fill(p); break; }
    case "hide": hide(c, base, it); break;
    case "picture": c.imageSmoothingQuality = "high"; c.drawImage(it.image, it.b.x, it.b.y, it.b.w, it.b.h); break;
    case "spot": break;
  }
  c.restore();
}

/** Room around the picture for border and background */
export const roomOf = (f: Frame) => f.pad + f.border;
export const outSize = (s: Sheet) => ({ w: s.base.width + 2 * roomOf(s.frame), h: s.base.height + 2 * roomOf(s.frame) });
const colours = (back: string) => back.split(",");
/** scale: pixels of the target per pixel of the picture. skip: an item that is being written right now. */
export function drawSheet(c: Pen, s: Sheet, scale: number, skip?: string) {
  const f = s.frame, { w, h } = outSize(s), r = roomOf(f), b = s.base; c.save(); c.setTransform(scale, 0, 0, scale, 0, 0); c.clearRect(0, 0, w, h); c.imageSmoothingQuality = "high";
  if (f.pad) { const l = colours(f.back); if (l[0] !== "none") { if (l.length > 1) { const g = c.createLinearGradient(0, 0, w, h); l.forEach((x, i) => g.addColorStop(i / (l.length - 1), x)); c.fillStyle = g; } else c.fillStyle = l[0]; c.fillRect(0, 0, w, h); } }
  const card = (grow: number) => { c.beginPath(); c.roundRect(r - grow, r - grow, b.width + 2 * grow, b.height + 2 * grow, f.radius ? f.radius + grow : 0); };
  if (f.shadow && f.pad) { c.save(); c.shadowColor = "rgba(15,23,42,.45)"; c.shadowBlur = f.pad * 0.7 * scale; c.shadowOffsetY = f.pad * 0.22 * scale; c.fillStyle = f.border ? f.borderColor : "#fff"; card(f.border); c.fill(); c.restore(); }
  if (f.border) { c.fillStyle = f.borderColor; card(f.border); c.fill(); }
  c.save(); if (f.radius) { card(0); c.clip(); } c.drawImage(b, r, r); c.translate(r, r); for (const i of s.items) if (i.t === "hide") drawItem(c, b, i);
  const spots = s.items.filter((i) => i.t === "spot"); if (spots.length) { const p = new Path2D(); p.rect(0, 0, b.width, b.height); for (const i of spots) if (i.t === "spot") { const q = new Path2D(); q.roundRect(i.b.x, i.b.y, i.b.w, i.b.h, 8); p.addPath(q); } c.fillStyle = "rgba(2,6,23,.58)"; c.fill(p, "evenodd"); } c.restore();
  c.save(); c.translate(r, r); for (const i of s.items) if (i.t !== "hide" && i.id !== skip) drawItem(c, b, i); c.restore();
  if (f.mark.trim()) {
    const z = Math.max(14, Math.min(b.width, b.height * 2) * 0.026), t = textSize(f.mark, z); c.font = `700 ${z}px ${FONT}`; c.textBaseline = "middle"; c.lineJoin = "round"; const put = (x: number, y: number, a: number) => { c.globalAlpha = a; c.lineWidth = z * 0.16; c.strokeStyle = "rgba(15,23,42,.75)"; c.strokeText(f.mark, x, y); c.fillStyle = "#fff"; c.fillText(f.mark, x, y); };
    if (f.markAt === "tile") { c.beginPath(); c.rect(r, r, b.width, b.height); c.clip(); c.translate(w / 2, h / 2); c.rotate(-0.45); const d = Math.hypot(w, h), dx = t.w + z * 5; for (let y = -d / 2, n = 0; y < d / 2; y += z * 6, n++) for (let x = -d / 2 - (n % 2) * dx * 0.5; x < d / 2; x += dx) put(x, y, 0.2); }
    else put(f.markAt.endsWith("l") ? r + z : r + b.width - t.w - z, f.markAt.startsWith("t") ? r + z * 1.2 : r + b.height - z * 1.2, 0.85);
  }
  c.restore();
}
/** The finished picture in full size. Comments can be written below it. */
export function finish(s: Sheet, notes = false): HTMLCanvasElement {
  const { w, h } = outSize(s), list = notes ? s.items.filter((i) => i.t === "note") : [], c = canvasOf(w, h), x = c.getContext("2d")!; drawSheet(x, s, 1); if (!list.length) return c;
  const z = Math.max(16, Math.min(40, w * 0.018)); x.font = `600 ${z}px ${FONT}`; const rows = list.map((i) => (i.t === "note" ? { i, l: wrap(x, i.text || "—", w - z * 6) } : null)!).filter(Boolean), high = rows.reduce((n, r) => n + r.l.length * z * 1.35 + z, z * 1.5), o = canvasOf(w, h + high), g = o.getContext("2d")!; g.fillStyle = "#fff"; g.fillRect(0, 0, o.width, o.height); g.drawImage(c, 0, 0); let y = h + z * 1.4;
  for (const { i, l } of rows) { drawItem(g, s.base, { ...i, t: "note", x: z * 2.2, y: y + z * 0.5, font: z * 0.8 } as Item); g.fillStyle = "#0f172a"; g.font = `600 ${z}px ${FONT}`; write(g, l, z * 4, y - z * 0.15, z, w - z * 6); y += l.length * z * 1.35 + z; } return o;
}

// ------------------------------------------------------------------ places and changes
export function boundsOf(i: Item): Box {
  if ("b" in i) return i.t === "callout" ? grow(i.b, i.tip) : i.b;
  if ("p" in i) { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let k = 0; k < i.p.length; k += 2) { x0 = Math.min(x0, i.p[k]); x1 = Math.max(x1, i.p[k]); y0 = Math.min(y0, i.p[k + 1]); y1 = Math.max(y1, i.p[k + 1]); } return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }; }
  if (i.t === "text") { const s = textSize(i.text, i.font); return { x: i.x, y: i.y, ...s }; } if (i.t === "cursor") return { x: i.x, y: i.y, w: i.font * 1.05, h: i.font * 1.65 }; return { x: i.x - i.font, y: i.y - i.font, w: 2 * i.font, h: 2 * i.font };
}
const grow = (b: Box, [x, y]: [number, number]): Box => { const x0 = Math.min(b.x, x), y0 = Math.min(b.y, y); return { x: x0, y: y0, w: Math.max(b.x + b.w, x) - x0, h: Math.max(b.y + b.h, y) - y0 }; };
const near = (px: number, py: number, x0: number, y0: number, x1: number, y1: number) => { const l = (x1 - x0) ** 2 + (y1 - y0) ** 2, t = l ? Math.max(0, Math.min(1, ((px - x0) * (x1 - x0) + (py - y0) * (y1 - y0)) / l)) : 0; return Math.hypot(px - x0 - t * (x1 - x0), py - y0 - t * (y1 - y0)); };
/** The uppermost item at a place. Empty frames are caught at their line, not in the middle. */
export function hit(items: Item[], x: number, y: number, slack: number): Item | null {
  for (const i of [...items].reverse()) {
    if ("p" in i) { const d = slack + (i.t === "marker" ? i.width * 2.5 : i.width / 2); for (let k = 0; k + 3 < i.p.length; k += 2) if (near(x, y, i.p[k], i.p[k + 1], i.p[k + 2], i.p[k + 3]) <= d) return i; continue; }
    const b = boundsOf(i), inside = x >= b.x - slack && x <= b.x + b.w + slack && y >= b.y - slack && y <= b.y + b.h + slack; if (!inside) continue;
    if ((i.t === "rect" || i.t === "ellipse" || i.t === "spot") && !(i.t !== "spot" && i.fill)) { const m = slack * 1.5 + i.width; if (x > b.x + m && x < b.x + b.w - m && y > b.y + m && y < b.y + b.h - m) continue; } return i;
  }
  return null;
}
export function move(i: Item, dx: number, dy: number): Item {
  if ("p" in i) return { ...i, p: i.p.map((v, k) => v + (k % 2 ? dy : dx)) } as Item; if (i.t === "callout") return { ...i, b: { ...i.b, x: i.b.x + dx, y: i.b.y + dy }, tip: [i.tip[0] + dx, i.tip[1] + dy] }; if ("b" in i) return { ...i, b: { ...i.b, x: i.b.x + dx, y: i.b.y + dy } }; return { ...i, x: i.x + dx, y: i.y + dy };
}
/** Every place goes through f; sizes are multiplied by k. */
function mapped(i: Item, f: (x: number, y: number) => [number, number], k = 1): Item {
  const width = i.width * k, box = (b: Box): Box => { const [a, c] = f(b.x, b.y), [d, e] = f(b.x + b.w, b.y + b.h); return boxOf(a, c, d, e); };
  if ("p" in i) { const p: number[] = []; for (let n = 0; n < i.p.length; n += 2) p.push(...f(i.p[n], i.p[n + 1])); return { ...i, width, p } as Item; }
  if (i.t === "callout") return { ...i, width, b: k === 1 ? upright(i.b, f) : box(i.b), tip: f(...i.tip), font: i.font * k }; if (i.t === "picture") return { ...i, width, b: k === 1 ? upright(i.b, f) : box(i.b) }; if ("b" in i) return { ...i, width, b: box(i.b) };
  if (i.t === "text") { const s = textSize(i.text, i.font), [cx, cy] = f(i.x + s.w / 2, i.y + s.h / 2); return { ...i, width, font: i.font * k, x: cx - (s.w * k) / 2, y: cy - (s.h * k) / 2 }; } const [x, y] = f(i.x, i.y); return { ...i, width, x, y, font: i.font * k };
}
const seen = <T extends { box: Box }>(l: T[], w: number, h: number, f: (b: Box) => Box): T[] => l.map((o) => ({ ...o, box: f(o.box) })).filter((o) => o.box.x < w && o.box.y < h && o.box.x + o.box.w > 0 && o.box.y + o.box.h > 0);
const carried = (s: Sheet, base: HTMLCanvasElement, items: Item[], f: (b: Box) => Box): Partial<Sheet> => ({ base, items, words: seen(s.words, base.width, base.height, f), secrets: seen(s.secrets, base.width, base.height, f) });
/** Things with writing keep their form and stand upright; only their middle moves along. */
const upright = (b: Box, f: (x: number, y: number) => [number, number]): Box => { const [cx, cy] = f(b.x + b.w / 2, b.y + b.h / 2); return { x: cx - b.w / 2, y: cy - b.h / 2, w: b.w, h: b.h }; };
export function cropped(s: Sheet, b: Box) { const x = Math.max(0, Math.round(b.x)), y = Math.max(0, Math.round(b.y)), w = Math.max(1, Math.min(s.base.width - x, Math.round(b.w))), h = Math.max(1, Math.min(s.base.height - y, Math.round(b.h))), c = canvasOf(w, h); c.getContext("2d")!.drawImage(s.base, -x, -y); return carried(s, c, s.items.map((i) => move(i, -x, -y)), (q) => ({ ...q, x: q.x - x, y: q.y - y })); }
export function turned(s: Sheet, how: "left" | "right" | "x" | "y") {
  const W = s.base.width, H = s.base.height, side = how === "left" || how === "right", c = canvasOf(side ? H : W, side ? W : H), g = c.getContext("2d")!;
  if (how === "right") { g.translate(H, 0); g.rotate(Math.PI / 2); } else if (how === "left") { g.translate(0, W); g.rotate(-Math.PI / 2); } else if (how === "x") { g.translate(W, 0); g.scale(-1, 1); } else { g.translate(0, H); g.scale(1, -1); } g.drawImage(s.base, 0, 0);
  const f = (x: number, y: number): [number, number] => (how === "right" ? [H - y, x] : how === "left" ? [y, W - x] : how === "x" ? [W - x, y] : [x, H - y]); return carried(s, c, s.items.map((i) => mapped(i, f)), (b) => { const [a, d] = f(b.x, b.y), [e, q] = f(b.x + b.w, b.y + b.h); return boxOf(a, d, e, q); });
}
export function resized(s: Sheet, w: number, h: number) {
  const kx = w / s.base.width, ky = h / s.base.height; let from = s.base; while (from.width > w * 2 && from.height > h * 2) { const n = canvasOf(from.width / 2, from.height / 2); n.getContext("2d")!.drawImage(from, 0, 0, n.width, n.height); from = n; }
  const c = canvasOf(w, h), g = c.getContext("2d")!; g.imageSmoothingQuality = "high"; g.drawImage(from, 0, 0, w, h); return carried(s, c, s.items.map((i) => mapped(i, (x, y) => [x * kx, y * ky], Math.sqrt(kx * ky))), (b) => ({ x: b.x * kx, y: b.y * ky, w: b.w * kx, h: b.h * ky }));
}
