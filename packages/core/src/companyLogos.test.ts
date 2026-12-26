import { describe, expect, it } from "vitest";
import { guessSites, logoSite, mailSite, namesCompany } from "./companyLogos";

describe("company logos", () => {
  it("reads the website first, then a business e-mail, never a free mailbox or a shared page", () => {
    expect(logoSite({ name: "Acme", website: "acme.example/en#top", emails: ["a@other.example"] })).toEqual({ url: "https://acme.example/en", from: "WEBSITE" });
    expect(logoSite({ name: "Acme", website: "http://www.acme.example" })?.url).toBe("http://www.acme.example/");
    expect(logoSite({ name: "Acme", website: "https://de.linkedin.com/company/acme", emails: ["x@gmail.com", "y@acme.example"] })).toEqual({ url: "https://acme.example/", from: "EMAIL" });
    for (const e of ["a@gmail.com", "a@yahoo.co.in", "a@outlook.com", "a@hotmail.fr", "a@rediffmail.com", "a@proton.me", "a@web.de", "", null, "nonsense"]) expect(mailSite(e)).toBeNull();
    expect(mailSite("a@webhelp.com")).toBe("webhelp.com");
    expect(logoSite({ name: "Acme", emails: ["me@ours.example"], own: ["ours.example"] })).toBeNull();
  });
  it("only guesses from a plain name and accepts a page that names the company", () => {
    expect(guessSites("Acme Research Pvt. Ltd.", "IN")).toEqual(["https://acmeresearch.com/", "https://acmeresearch.in/", "https://acmeresearch.co.in/"]);
    expect(guessSites("株式会社", "JP")).toEqual([]);
    expect(namesCompany(["Home | Acme Research"], "ACME Research Ltd")).toBe(true);
    expect(namesCompany(["acmeresearch.com is for sale", "Acme Research Tools", null], "Acme Research")).toBe(false);
  });
});
