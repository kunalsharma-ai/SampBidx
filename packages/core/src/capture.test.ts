import { describe, expect, it } from "vitest";
import { CAPTURE_KEYS, captureKeyProblem, captureName, captureRules, captureSettings, captureType, clock, keptPieces, movedTime, sensitiveParts } from "./capture";

describe("Capture & Record", () => {
  it("names files", () => {
    const d = new Date(2026, 11, 30, 16, 5, 9);
    expect(captureName("SAMpbidx_{type}_{date}_{time}", "IMAGE", d)).toBe("SAMpbidx_Screenshot_2026-12-30_16-05-09");
    expect(captureName("{page}/{type}?", "VIDEO", d, "Bids")).toBe("Bids Recording"); expect(captureName("///", "IMAGE", d)).toMatch(/^SAMpbidx_Screenshot_/);
  });
  it("finds what may be confidential and leaves the rest alone", () => {
    const f = (s: string) => sensitiveParts(s).map((x) => `${x.kind}:${x.text}`);
    expect(f("Write to ana@client.co.uk or +91 98765 43210")).toEqual(["email:ana@client.co.uk", "phone:+91 98765 43210"]);
    expect(f("Total USD 12,500.00 and ₹4.5 lakh and 300 EUR")).toEqual(["money:USD 12,500.00", "money:₹4.5 lakh", "money:300 EUR"]);
    expect(f("4111 1111 1111 1111")).toEqual(["card:4111 1111 1111 1111"]); expect(f("IBAN DE89 3704 0044 0532 0130 00")).toEqual(["account:DE89 3704 0044 0532 0130 00"]); expect(f("GST 27AAPFU0939F1ZV")).toEqual(["account:27AAPFU0939F1ZV"]);
    for (const s of ["2026-12-30", "BID-2026-0042", "30 December 2026", "1,200 interviews", "12 of 45", "v1.2.3", "10.12.2026"]) expect(f(s), s).toEqual([]);
  });
  it("cuts pieces out of a recording and moves notes along", () => {
    const k = keptPieces(60, [{ from: 0, to: 5 }, { from: 20, to: 30 }, { from: 25, to: 32 }, { from: 58, to: 99 }]); expect(k).toEqual([{ from: 5, to: 20 }, { from: 32, to: 58 }]);
    expect(movedTime(10, k)).toBe(5); expect(movedTime(40, k)).toBe(23); expect(movedTime(25, k)).toBeNull(); expect(movedTime(2, k)).toBeNull(); expect(keptPieces(10, [{ from: 0, to: 10 }])).toEqual([]);
  });
  it("accepts only sensible settings", () => {
    const s = captureSettings({ after: "x", delay: 5, keys: { area: "Alt+C", record: "Ctrl+Shift+9", menu: "S" }, sizes: [{ name: "Post", w: 1080, h: 1e9 }, null], styles: [{ color: "red" }] });
    expect(s).toMatchObject({ after: "editor", delay: 5, sizes: [{ name: "Post", w: 1080, h: 7680 }], styles: [] }); expect(s.keys).toEqual({ ...CAPTURE_KEYS, record: "Ctrl+Shift+9" });
    expect(new Set(Object.values(captureSettings({ keys: { menu: "Alt+S" } }).keys)).size).toBe(6); expect(captureKeyProblem("Alt+N")).toBeTruthy();
    expect(captureRules({ linkDays: 200, linkMaxDays: 30, personGb: "x" })).toMatchObject({ linkDays: 30, linkMaxDays: 30, personGb: 2 });
  });
  it("knows files by their content", () => { expect(captureType(new Uint8Array([0x89, 80, 78, 71]))).toBe("image/png"); expect(captureType(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3]))).toBe("video/webm"); expect(captureType(new TextEncoder().encode("<html>"))).toBeNull(); expect(clock(3725)).toBe("1:02:05"); expect(clock(65)).toBe("1:05"); });
});
