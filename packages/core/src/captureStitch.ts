/** Joins pictures taken while somebody scrolls through another window into one long picture. Works on the brightness of rows and columns, so it runs fast enough beside a video. */
export interface StitchFrame { w: number; h: number; /** Red, green, blue, opacity */ data: Uint8ClampedArray }
const COLS = 48;
/** A row as some brightness values across its width */
export function stitchRows(f: StitchFrame): Uint8Array {
  const out = new Uint8Array(f.h * COLS), step = f.w / COLS;
  for (let y = 0; y < f.h; y++) for (let c = 0; c < COLS; c++) { const from = Math.floor(c * step), to = Math.max(from + 1, Math.floor((c + 1) * step)); let sum = 0, n = 0; for (let x = from; x < to; x += 2) { const i = (y * f.w + x) * 4; sum += f.data[i] * 3 + f.data[i + 1] * 6 + f.data[i + 2]; n++; } out[y * COLS + c] = sum / n / 10; }
  return out;
}
const same = (a: Uint8Array, ya: number, b: Uint8Array, yb: number) => { let d = 0; for (let c = 0; c < COLS; c++) { const x = Math.abs(a[ya * COLS + c] - b[yb * COLS + c]); d += x > 40 ? 40 : x; } return d / COLS; };
const plain = (a: Uint8Array, y: number) => { let lo = 255, hi = 0; for (let c = 0; c < COLS; c++) { const v = a[y * COLS + c]; if (v < lo) lo = v; if (v > hi) hi = v; } return hi - lo < 6; };

export interface ScrollMove { /** How far the content moved up, in rows; 0 when it stands still */ by: number; /** Rows at the upper and lower edge that never move, such as the header of a website */ top: number; bottom: number }
/** What happened between two pictures, or null when they have nothing in common (scrolled too fast, or another window). */
export function scrolledBy(a: Uint8Array, b: Uint8Array, h: number): ScrollMove | null {
  let top = 0, bottom = 0; while (top < h && same(a, top, b, top) < 1.5) top++; if (top >= h - 2) return { by: 0, top: 0, bottom: 0 };
  while (bottom < h - top && same(a, h - 1 - bottom, b, h - 1 - bottom) < 1.5) bottom++;
  // Empty rows look the same wherever they are; they do not belong to a fixed header
  while (top > 0 && plain(a, top - 1)) top--; while (bottom > 0 && plain(a, h - bottom)) bottom--; if (top > h * 0.4) top = 0; if (bottom > h * 0.4) bottom = 0;
  const end = h - bottom, room = end - top; let best = { by: 0, d: Infinity }; let still = 0, seen = 0; for (let y = top; y < end; y += 2) { seen++; if (same(a, y, b, y) < 2) still++; } if (still / seen > 0.985) return { by: 0, top, bottom };
  for (let by = 1; by <= room * 0.92; by++) { let d = 0, n = 0; for (let y = top; y + by < end; y++) { if (plain(b, y) && plain(a, y + by)) { d += same(a, y + by, b, y) * 0.2; n += 0.2; } else { d += same(a, y + by, b, y); n++; } if (n > 24 && d / n > best.d * 1.5 + 2) break; } if (n >= 4 && d / n < best.d) best = { by, d: d / n }; }
  return best.d < 4 ? { by: best.by, top, bottom } : null;
}
