import { describe, it, expect } from "vitest";
import { MAIL_ART_NAMES, MAIL_LOOKS, mailAppLogo, mailButton, mailCards, mailLayout, whiteContrast } from "./mailDesign";
import { noteAppName } from "./connectionHub";
import { mailTitle, renderMailTemplate, extractPlaceholders, htmlToText, classifySmtpError, cleanSmtpPassword, smtpEncryption, effectiveEmailMode, emailFeatures, attachmentAllowed, splitEmails, DEFAULT_MAIL_TEMPLATES, MAIL_PLACEHOLDER_KEYS, providerPreset } from "./mail";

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
    expect(effectiveEmailMode({ level: "admin", policyMode: "PERSONAL", personalAllowedByPlatform: true })).toBe("PERSONAL");
    expect(effectiveEmailMode({ level: "admin", policyMode: "PERSONAL", personalAllowedByPlatform: false })).toBe("ORG_ONLY");
    expect(effectiveEmailMode({ level: "member", policyMode: "ORG_ONLY", override: { mode: "CHOOSE" }, personalAllowedByPlatform: true })).toBe("CHOOSE");
    expect(effectiveEmailMode({ level: "member", policyMode: "CHOOSE", override: { mode: "INHERIT" }, personalAllowedByPlatform: true })).toBe("CHOOSE");
    expect(effectiveEmailMode({ level: "super", policyMode: "CHOOSE", personalAllowedByPlatform: true })).toBe("ORG_ONLY");
  });
  it("feature switches default per level", () => {
    expect(emailFeatures({}, "member").templates).toBe(false);
    expect(emailFeatures({ admin: { schedule: false } }, "admin")).toMatchObject({ schedule: false, compose: true });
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

describe("SMTP settings", () => {
  it("uses the encryption that the port speaks, whatever was chosen", () => {
    expect(smtpEncryption(587, "TLS")).toBe("STARTTLS");
    expect(smtpEncryption(587, "SSL")).toBe("STARTTLS");
    expect(smtpEncryption(465, "STARTTLS")).toBe("SSL");
    expect(smtpEncryption(8465, "TLS")).toBe("SSL");
    expect(smtpEncryption(8025, "STARTTLS")).toBe("STARTTLS");
  });
  it("removes the spaces of a Google app password only", () => {
    expect(cleanSmtpPassword("smtp.gmail.com", "abcd efgh ijkl mnop")).toBe("abcdefghijklmnop");
    expect(cleanSmtpPassword("smtp.gmail.com", "my own pass")).toBe("my own pass");
    expect(cleanSmtpPassword("mail.example.com", "abcd efgh ijkl mnop")).toBe("abcd efgh ijkl mnop");
  });
  it("tries another connection when the server refuses the sender, not when it refuses the recipient", () => {
    expect(classifySmtpError({ responseCode: 550, command: "MAIL FROM", message: "550 sender address rejected" })).toBe("transient");
    expect(classifySmtpError({ responseCode: 550, command: "RCPT TO", message: "550 no such user" })).toBe("permanent");
  });
});

describe("invitation e-mails", () => {
  const values = { company_name: "Meridian <b>Labs</b>", app_name: "SampBidX", user_name: "Asha Rao", user_email: "asha@meridian.test", activation_url: "https://bids.test/activate?token=abc", login_url: "https://bids.test/login", support_contact: "help@bids.test" };
  it.each(["INVITE_PRIMARY_ADMIN", "INVITE_SUPER_ADMIN", "INVITE_ADMIN", "INVITE_MEMBER", "INVITATION_RESENT"])("%s names the organisation, person, address and links and holds no password", (key) => {
    const t = DEFAULT_MAIL_TEMPLATES.find((x) => x.key === key)!;
    const r = renderMailTemplate(t.subject, t.html, { ...values, role_name: "Admin", inviter_name: "Ben Shah", expires_on: "31 December 2026" });
    expect([...r.unknown, ...r.missing]).toEqual([]);
    for (const v of ["Asha Rao", "asha@meridian.test", values.activation_url, values.login_url, "help@bids.test", "SampBidX"]) expect(r.html).toContain(v);
    expect(r.html).toContain("Meridian &lt;b&gt;Labs");
    expect(r.html).not.toMatch(/temporary password/i);
    expect(`${r.subject}${r.html}`).not.toMatch(/console admin|\{\{(company|user|app|activation|login)/i);
  });
});

describe("e-mail design", () => {
  it("every built-in message has a picture and a title, except the plain letter", () => {
    expect(DEFAULT_MAIL_TEMPLATES.filter((t) => !t.look).map((t) => t.key)).toEqual(["GENERAL", "CLIENT_CUSTOM", "VENDOR_CUSTOM"]);
    for (const l of [...DEFAULT_MAIL_TEMPLATES.flatMap((t) => (t.look ? [t.look] : [])), ...Object.values(MAIL_LOOKS)]) expect(MAIL_ART_NAMES).toContain(l.art);
  });
  it("keeps white text readable on any organisation colour", () => {
    for (const accent of ["#facc15", "#ffffff", "#22d3ee", "#0f172a"]) {
      const html = mailLayout(mailButton("https://x.test", "Go"), { brand: "Acme", accent, look: { art: "bell", tone: "violet", eyebrow: "News" } });
      const used = [...html.matchAll(/bgcolor="(#[0-9a-f]{6})" style="(?:border-radius:14px;)?background:/g)].map((m) => m[1]).filter((c) => !["#eef1f8", "#ffffff"].includes(c));
      expect(html).not.toContain("#c2410c");
      expect(whiteContrast(html.match(/class="hero" align="center" bgcolor="(#[0-9a-f]{6})"/)![1])).toBeGreaterThanOrEqual(4.5);
      expect(used.length).toBeGreaterThan(0);
    }
  });
  it("keeps the colour of a warning whatever the organisation's colour is, and escapes names", () => {
    const html = mailLayout("<p>x</p>", { brand: "A <b>", accent: "#2563eb", look: { art: "pause", tone: "red", eyebrow: "Stop" }, title: "<i>" });
    expect(html).toContain("#be123c");
    expect(html).toContain("A &lt;b&gt;");
    expect(html).toContain("&lt;i&gt;");
  });
  it("fills titles, or uses the subject when a value is missing", () => {
    const l = DEFAULT_MAIL_TEMPLATES.find((t) => t.key === "WELCOME")!.look!;
    expect(mailTitle(l, { user_name: "Ann" })).toBe("Great to have you, Ann");
    expect(mailTitle(l, {}, "The subject")).toBe("The subject");
  });
});

describe("logos of the connected applications in e-mails", () => {
  it("shows the logo of the application a notification comes from, and none otherwise", () => {
    expect(mailAppLogo(noteAppName("project.update", { name: "SampForce study" }))).toContain('cid:sbx-samptrek"');
    expect(mailAppLogo(noteAppName("integration.failure", { provider: "SampForce" }))).toContain('alt="SampForce"');
    expect(mailAppLogo(noteAppName("deadline.bid", { title: "SampTrek" }))).toBeUndefined();
    expect(mailAppLogo(noteAppName("integration.failure", { provider: '"><script>' }))).toBeUndefined();
    expect(mailCards([{ text: "Late" }])).not.toContain("<img");
  });
});
