import { describe, expect, it } from "vitest";
import { scrolledBy, stitchRows, type StitchFrame } from "./captureStitch";
/** A long page with rows of "text" and gaps, seen through a window with a fixed header */
const W = 300, H = 240, mix = (n: number) => { n = Math.imul(n ^ (n >>> 15), 2246822519); n = Math.imul(n ^ (n >>> 13), 3266489917); return (n ^ (n >>> 16)) >>> 24; }, line = (y: number, x: number) => (y % 18 > 11 ? 255 : mix(Math.floor(y / 18) * 1000 + Math.floor(x / 9) + 1) > 120 ? 30 : 250);
const view = (scroll: number, head: number): StitchFrame => { const data = new Uint8ClampedArray(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = y < head ? (x % 40 < 20 ? 60 : 200) : line(y + scroll, x), i = (y * W + x) * 4; data[i] = data[i + 1] = data[i + 2] = v; data[i + 3] = 255; } return { w: W, h: H, data }; };
describe("Joining pictures of a scrolled window", () => {
  const r = (s: number, head = 0) => stitchRows(view(s, head));
  it("finds how far the page scrolledBy", () => { for (const by of [1, 7, 60, 133]) expect(scrolledBy(r(100), r(100 + by), H)?.by, String(by)).toBe(by); expect(scrolledBy(r(50), r(50), H)?.by).toBe(0); });
  it("recognises a header that stays", () => { const m = scrolledBy(r(100, 40), r(170, 40), H)!; expect(m.by).toBe(70); expect(m.top).toBeGreaterThanOrEqual(38); expect(m.top).toBeLessThanOrEqual(42); });
  it("says when two pictures have nothing in common", () => expect(scrolledBy(r(0), r(4000), H)).toBeNull());
});
