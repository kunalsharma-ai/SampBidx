import { describe, expect, it } from "vitest";
import { DIAL_CODES, joinPhone, splitPhone } from "./registration";
import { renderBlocksHtml, themeByKey, withIds } from "./documents";

describe("phone numbers with a country code", () => {
  it("takes a number apart and puts it together again", () => {
    expect(splitPhone("+91 98765 43210")).toEqual({ code: "IN", dial: "+91", number: "98765 43210" });
    expect(splitPhone("+919876543210").number).toBe("9876543210"); expect(splitPhone("+9 1 98765").code).toBe("IN"); expect(splitPhone("0044 20 1234")).toMatchObject({ code: "GB", number: "20 1234" });
    expect(joinPhone("IN", "98765 43210")).toBe("+91 98765 43210"); expect(joinPhone("IN", "")).toBe("");
  });
  it("keeps the chosen country when two share a code", () => {
    expect(splitPhone("+1 555 0100").code).toBe("US"); expect(splitPhone("+1 555 0100", "CA").code).toBe("CA"); expect(splitPhone("+44 20", "CA").code).toBe("GB");
  });
  it("leaves numbers alone that have no known code, and takes a pasted code over", () => {
    expect(splitPhone("098765 43210")).toEqual({ code: null, dial: "", number: "098765 43210" }); expect(splitPhone("+999 12").number).toBe("+999 12"); expect(joinPhone(null, "098765")).toBe("098765");
    expect(joinPhone("IN", "+49 30 1234")).toBe("+49 30 1234"); expect(splitPhone(null).number).toBe("");
  });
  it("has no code that is the beginning of another one", () => {
    const d = [...new Set(DIAL_CODES.map((c) => c.dial))]; expect(d.filter((a) => d.some((b) => a !== b && b.startsWith(a)))).toEqual([]);
  });
});

it("prints the client's terms as a note after the signature", () => {
  const html = renderBlocksHtml(withIds([{ type: "paragraph", text: "Hello" }, { type: "signature" }]), { snapshot: null, theme: themeByKey("modern_corporate"), signatureHtml: "<b>Sig</b>", note: "Pay in 45 days\n<script>x</script>" });
  expect(html.indexOf("Hello")).toBeLessThan(html.indexOf("Sig")); expect(html.indexOf("Sig")).toBeLessThan(html.indexOf("Note: Terms and conditions"));
  expect(html).toContain("Pay in 45 days<br>&lt;script&gt;"); expect(html).not.toContain("<script>");
});
