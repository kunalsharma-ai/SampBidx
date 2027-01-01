/** Draws a chart of the analytics pages as plain shapes, so a downloaded picture and a PDF show the same chart as the screen. */
import { biFormat, type BiChart } from "./bi";

export type Shape =
  | { k: "rect"; x: number; y: number; w: number; h: number; r?: number; fill: string }
  | { k: "line"; x1: number; y1: number; x2: number; y2: number; stroke: string }
  | { k: "path"; d: string; fill?: string; stroke?: string; width?: number }
  | { k: "text"; x: number; y: number; t: string; size: number; fill: string; bold?: boolean; anchor?: "start" | "middle" | "end"; w?: number };
const INK = "#1f2338", MUTED = "#5f6480", GRID = "#e3e5ee", TRACK = "#f0f1f7";
/** The light colours of the design, because paper and pictures are white. */
export const CHART_HEX: Record<string, string> = { "var(--v0)": "#9aa1b5", "var(--v1)": "#257de0", "var(--v2)": "#f47230", "var(--v3)": "#00b894", "var(--v4)": "#f2a600", "var(--v5)": "#ee7fac", "var(--v6)": "#008a17", "var(--v7)": "#6a4ce2", "var(--v8)": "#ec4647", "var(--win)": "#00a383", "var(--loss)": "#d93a3c", "var(--tat-ok)": "#0e8f5b", "var(--tat-over)": "#7f1d1d", "var(--tat-warn)": "#c97a06" };
const hex = (c: string, accent: string) => CHART_HEX[c] ?? (c.startsWith("#") ? c : accent);
/** Highest value of the scale: a round number that divides into halves. */
export const niceMax = (m: number) => { if (m <= 0) return 1; const p = 10 ** Math.floor(Math.log10(m)); for (const f of [1, 2, 4, 5, 8, 10]) if (f * p >= m) return f * p; return 10 * p; };
const cut = (t: string, n: number) => (t.length > n ? `${t.slice(0, Math.max(1, n - 1))}…` : t);

export function drawChart(c: BiChart, W: number, currency = "", accent = "#4f46e5"): { width: number; height: number; shapes: Shape[] } {
  const out: Shape[] = []; const text = (x: number, y: number, t: string, o: Partial<Extract<Shape, { k: "text" }>> = {}) => out.push({ k: "text", x, y, t, size: 10, fill: INK, ...o }); const fmt = (v: number | null) => biFormat(v, c.unit, "", true); const col = (i: number) => hex(c.series[i]?.color ?? "", accent);
  text(0, 14, cut(c.title, Math.floor(W / 7)), { size: 13, bold: true }); if (c.unit === "money") text(W, 14, currency, { size: 9, fill: MUTED, anchor: "end" });
  let y = 26; if (c.series.length > 1 && c.form !== "pie") { let x = 0; for (const [i, s] of c.series.entries()) { const w = 20 + s.name.length * 5.4; if (x + w > W) { x = 0; y += 14; } out.push({ k: "rect", x, y: y - 1, w: 8, h: 8, r: 2, fill: col(i) }); text(x + 12, y + 7, s.name, { size: 9, fill: MUTED }); x += w; } y += 18; }
  if (!c.rows.length || !c.rows.some((r) => r.values.some((v) => v))) { text(0, y + 16, c.empty ?? "No data for this choice", { fill: MUTED }); return { width: W, height: y + 28, shapes: out }; }
  if (c.form === "pie") {
    const rows = c.rows.filter((r) => (r.values[0] ?? 0) > 0), total = rows.reduce((a, r) => a + r.values[0]!, 0); const R = 58, r = 36, cx = 64, cy = y + 62; let at = -Math.PI / 2; const pal = ["--v1", "--v2", "--v3", "--v4", "--v5", "--v6", "--v7", "--v8", "--v0"].map((k) => CHART_HEX[`var(${k})`]);
    const fill = (i: number, row: (typeof rows)[number]) => (row.note?.startsWith("var(") ? hex(row.note, accent) : pal[Math.min(i, 8)]);
    rows.forEach((row, i) => {
      const a = (row.values[0]! / total) * Math.PI * 2 * 0.99999, b = at + a, big = a > Math.PI ? 1 : 0; const p = (ang: number, rad: number) => `${(cx + Math.cos(ang) * rad).toFixed(2)},${(cy + Math.sin(ang) * rad).toFixed(2)}`;
      out.push({ k: "path", d: `M${p(at, R)} A${R},${R} 0 ${big} 1 ${p(b, R)} L${p(b, r)} A${r},${r} 0 ${big} 0 ${p(at, r)} Z`, fill: fill(i, row) }); at = b;
      const ly = y + 6 + i * 15; out.push({ k: "rect", x: 142, y: ly - 7, w: 8, h: 8, r: 2, fill: fill(i, row) }); text(155, ly, cut(row.label, Math.floor((W - 250) / 5.4)), { size: 9.5 }); text(W, ly, `${fmt(row.values[0])}  ${Math.round((row.values[0]! / total) * 100)}%`, { size: 9.5, bold: true, anchor: "end" });
    });
    return { width: W, height: Math.max(cy + R + 8, y + rows.length * 15 + 10), shapes: out };
  }
  if (c.form === "bars" || c.form === "funnel") {
    const max = Math.max(...c.rows.map((r) => Math.abs(r.values[0] ?? 0)), 1); for (const r of c.rows) { text(0, y + 9, cut(r.label, Math.floor(W / 7)), { size: 9.5 }); text(W, y + 9, `${fmt(r.values[0])}${r.note && !r.note.startsWith("var(") ? `  (${r.note})` : ""}`, { size: 9.5, bold: true, anchor: "end" }); out.push({ k: "rect", x: 0, y: y + 13, w: W, h: 6, r: 3, fill: TRACK }); const w = (Math.abs(r.values[0] ?? 0) / max) * W; if (w > 0) out.push({ k: "rect", x: 0, y: y + 13, w: Math.max(2, w), h: 6, r: 3, fill: (r.values[0] ?? 0) < 0 ? CHART_HEX["var(--loss)"] : col(0) }); y += 25; }
    return { width: W, height: y + 4, shapes: out };
  }
  const H = 130, L = 46, base = y + H, n = c.rows.length, step = (W - L) / n; const tops = c.rows.map((r) => (c.form === "stacked" ? r.values.reduce<number>((a, v) => a + Math.max(0, v ?? 0), 0) : Math.max(...r.values.map((v) => v ?? 0)))); const low = Math.min(0, ...c.rows.flatMap((r) => r.values.map((v) => v ?? 0))); const max = c.unit === "percent" && low >= 0 && Math.max(...tops) <= 100 ? 100 : niceMax(Math.max(...tops, 0)), min = low < 0 ? -niceMax(-low) : 0; const Y = (v: number) => base - ((v - min) / (max - min)) * H;
  for (const v of min < 0 ? [min, 0, max] : [0, max / 2, max]) { out.push({ k: "line", x1: L, y1: Y(v), x2: W, y2: Y(v), stroke: GRID }); text(L - 5, Y(v) + 3, fmt(v), { size: 8, fill: MUTED, anchor: "end" }); }
  const every = Math.max(1, Math.ceil(44 / step)); const lab = c.time ? 8 : Math.floor((step * every) / 5); c.rows.forEach((r, i) => i % every === 0 && text(L + step * (i + 0.5), base + 13, cut(r.label, Math.max(3, lab)), { size: 8, fill: MUTED, anchor: "middle" }));
  if (c.form === "lines" || c.form === "area") c.series.forEach((_, s) => { let d = "", pen = false; c.rows.forEach((r, i) => { const v = r.values[s]; if (v === null || v === undefined) { pen = false; return; } const x = L + step * (i + 0.5); d += `${pen ? "L" : "M"}${x.toFixed(1)},${Y(v).toFixed(1)} `; if (n === 1 || (!pen && (c.rows[i + 1]?.values[s] ?? null) === null)) out.push({ k: "rect", x: x - 2.5, y: Y(v) - 2.5, w: 5, h: 5, r: 2.5, fill: col(s) }); pen = true; }); if (d) out.push({ k: "path", d: d.trim(), stroke: col(s), width: 2 }); });
  else c.rows.forEach((r, i) => {
    const x0 = L + step * i;
    if (c.form === "stacked") { const w = Math.min(28, step * 0.62), x = x0 + (step - w) / 2; let at = 0; r.values.forEach((v, s) => { if (!v || v < 0) return; const top = Y(at + v), h = Y(at) - top; out.push({ k: "rect", x, y: top, w, h: Math.max(1, h - (at ? 1.5 : 0)), fill: col(s) }); at += v; }); return; }
    const k = c.series.length, w = Math.min(k === 1 ? 28 : 16, (step * 0.72) / k), x = x0 + (step - w * k - (k - 1) * 1.5) / 2; r.values.forEach((v, s) => { if (!v) return; const a = Y(Math.max(0, v)), b = Y(Math.min(0, v)); out.push({ k: "rect", x: x + s * (w + 1.5), y: a, w, h: Math.max(1, b - a), r: 2, fill: v < 0 && k === 1 ? CHART_HEX["var(--loss)"] : col(s) }); });
  });
  return { width: W, height: base + 22, shapes: out };
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
export function chartSvg(c: BiChart, currency = "", accent?: string, foot = ""): string {
  const P = 20, d = drawChart(c, 640, currency, accent), h = Math.ceil(d.height) + P * 2 + (foot ? 16 : 0), w = d.width + P * 2;
  const one = (s: Shape) => s.k === "rect" ? `<rect x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" rx="${s.r ?? 0}" fill="${s.fill}"/>` : s.k === "line" ? `<line x1="${s.x1}" y1="${s.y1}" x2="${s.x2}" y2="${s.y2}" stroke="${s.stroke}"/>` : s.k === "path" ? `<path d="${s.d}" fill="${s.fill ?? "none"}"${s.stroke ? ` stroke="${s.stroke}" stroke-width="${s.width ?? 1}" stroke-linejoin="round" stroke-linecap="round"` : ""}/>` : `<text x="${s.x}" y="${s.y}" font-size="${s.size}" fill="${s.fill}"${s.bold ? ' font-weight="700"' : ""} text-anchor="${s.anchor ?? "start"}">${esc(s.t)}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="Source Sans 3 Variable, Segoe UI, Arial, sans-serif"><rect width="${w}" height="${h}" fill="#ffffff"/><g transform="translate(${P},${P})">${d.shapes.map(one).join("")}${foot ? `<text x="0" y="${d.height + 14}" font-size="9" fill="${MUTED}">${esc(foot)}</text>` : ""}</g></svg>`;
}
