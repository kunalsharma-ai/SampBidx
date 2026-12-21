import { describe, it, expect } from "vitest";
import { renderMailTemplate, extractPlaceholders, htmlToText, classifySmtpError, effectiveEmailMode, emailFeatures, attachmentAllowed, splitEmails, DEFAULT_MAIL_TEMPLATES, MAIL_PLACEHOLDER_KEYS, providerPreset } from "./mail";

describe("mail templates", () => {
  it("fills placeholders and escapes values in the body", () => {
    const r = renderMailTemplate("Bid {{bid_id}}", "<p>Hi {{user_name}}</p>", { bid_id: "BID-1", user_name: "<b>Ann</b>" });
    expect(r.subject).toBe("Bid BID-1");
    expect(r.html).toBe("<p>Hi &lt;b&gt;Ann&lt;/b&gt;</p>");
    expect(r.missing).toEqual([]);
    expect(r.unknown).toEqual([]);
  });
  it("reports unknown and missing placeholders instead of sending them blank", () => {
    const r = renderMailTemplate("{{rfq_title}}", "{{user_name}} {{made_up}}", { user_name: "Ann" });
    expect(r.missing).toEqual(["rfq_title"]);
    expect(r.unknown).toEqual(["made_up"]);
    expect(r.subject).toBe("{{rfq_title}}");
  });
  it("every built-in template uses only known placeholders", () => {
    for (const t of DEFAULT_MAIL_TEMPLATES) for (const k of extractPlaceholders(t.subject, t.html)) expect(MAIL_PLACEHOLDER_KEYS.has(k), `${t.key}: ${k}`).toBe(true);
    for (const k of ["user_name", "company_name", "workspace_name", "bid_id", "rfq_title", "assigned_manager", "deadline", "login_url", "reset_password_url"]) expect(MAIL_PLACEHOLDER_KEYS.has(k)).toBe(true);
  });
  it("makes a readable text part", () => {
    expect(htmlToText('<p>Hello</p><ul><li>One</li></ul><a href="https://x.io">site</a>')).toBe("Hello\n\n• One\nsite (https://x.io)");
  });
});

describe("smtp errors and policy", () => {
  it("classifies failures", () => {
    expect(classifySmtpError({ code: "EAUTH", responseCode: 535 })).toBe("auth");
    expect(classifySmtpError({ code: "ECONNECTION" })).toBe("transient");
    expect(classifySmtpError({ responseCode: 451 })).toBe("transient");
    expect(classifySmtpError({ responseCode: 550, code: "EENVELOPE" })).toBe("permanent");
  });
  it("resolves the SMTP mode with the platform and person overrides", () => {
    expect(effectiveEmailMode({ level: "manager", policyMode: "PERSONAL", personalAllowedByPlatform: true })).toBe("PERSONAL");
    expect(effectiveEmailMode({ level: "manager", policyMode: "PERSONAL", personalAllowedByPlatform: false })).toBe("ORG_ONLY");
    expect(effectiveEmailMode({ level: "executive", policyMode: "ORG_ONLY", override: { mode: "CHOOSE" }, personalAllowedByPlatform: true })).toBe("CHOOSE");
    expect(effectiveEmailMode({ level: "executive", policyMode: "CHOOSE", override: { mode: "INHERIT" }, personalAllowedByPlatform: true })).toBe("CHOOSE");
    expect(effectiveEmailMode({ level: "super", policyMode: "CHOOSE", personalAllowedByPlatform: true })).toBe("ORG_ONLY");
  });
  it("feature switches default per level", () => {
    expect(emailFeatures({}, "executive").templates).toBe(false);
    expect(emailFeatures({ manager: { schedule: false } }, "manager")).toMatchObject({ schedule: false, compose: true });
  });
  it("attachments and addresses", () => {
    expect(attachmentAllowed("q.PDF")).toBe(true);
    expect(attachmentAllowed("x.exe")).toBe(false);
    expect(attachmentAllowed("a.zip", ["zip"])).toBe(false);
    expect(splitEmails("A@x.com; b@y.com,a@x.com")).toEqual(["a@x.com", "b@y.com"]);
    expect(providerPreset("SENDGRID").host).toBe("smtp.sendgrid.net");
    expect(providerPreset("nope").key).toBe("CUSTOM");
  });
});
