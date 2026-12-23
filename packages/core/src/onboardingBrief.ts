import type { OnboardingKind } from "./onboarding";

/** The brief a form's developer needs. The app shows it on "For your developer"; docs/ONBOARDING-INTEGRATION.md has the same content. */
export type HubProvider = "FR_PORTAL" | "GENERIC";
export type HubAuthMode = "HMAC_TIMESTAMP" | "HMAC_BODY" | "TOKEN";
export const FR_SIGNATURE_HEADER = "X-FR-Onboarding-Signature";
export const HUB_AUTH_LABEL: Record<HubAuthMode, string> = { HMAC_TIMESTAMP: "Signature with timestamp (recommended)", HMAC_BODY: "Signature of the body", TOKEN: "Secret as a token" };

export function sampleSubmission(kind: OnboardingKind, ref = kind === "CLIENT" ? "FR-MSA-000123" : "FR-VEN-000123") {
  return {
    ref, submittedAt: "2026-12-23T10:00:00Z",
    company: { name: "Example Research Ltd", website: "https://www.example.com", type: "Private limited" },
    address: { line1: "1 Example Street", city: "London", postcode: "EC1A 1AA", country: "United Kingdom" },
    contacts: { primary: { name: "Alex Example", designation: "Research Director", email: "alex@example.com", phone: "+44 20 0000 0000" } },
    commercial: { currency: "GBP", paymentTerms: "Net 30" },
    extra: kind === "CLIENT" ? { servicesRequired: ["Online survey", "CATI"] } : { servicesOffered: ["Online panel", "CATI"] },
    files: [{ field: "registration", name: "registration.pdf", type: "application/pdf", size: 48213, sha256: "<hex SHA-256 of the file>", data: "<base64 of the file>" }],
  };
}

export const HUB_ANSWER_CODES: [string, string][] = [
  ["201", "Stored as a new submission."],
  ["200", "Already stored (duplicate), updated an earlier one, or a test."],
  ["202", "Received and kept. Storing is tried again automatically; do not send it again."],
  ["401", "The signature or token is wrong, or the timestamp is more than 5 minutes away."],
  ["404", "Unknown address."],
  ["413", "The body is larger than 110 MB."],
  ["422", "Not a submission, or the reference belongs to the other side (client or vendor)."],
  ["429", "Too many deliveries in a minute. Wait and send again."],
  ["503", "The connection is paused. Send again later."],
];
export const HUB_LIMITS = [
  "The whole body can be 110 MB. Files inside JSON are base64, which makes them about a third larger.",
  "Each file can be 15 MB and the files of one submission 75 MB together. Send a larger file without data (keep name, size and sha256); it is listed as not received.",
  "PDF, JPEG, PNG, WebP, GIF, HEIC, Word, Excel, PowerPoint, CSV, text and ZIP files are accepted. The content is checked, not the file name. Programs, scripts, HTML, SVG and Office files with macros are refused.",
  "Send the form's own reference in ref every time. The same reference updates the same record.",
];

export function developerBrief(o: { kind: OnboardingKind; provider: HubProvider; authMode: HubAuthMode; header: string; url: string }): string {
  const h = o.header, side = o.kind === "CLIENT" ? "client" : "vendor";
  const how = {
    HMAC_TIMESTAMP: `Header \`${h}: t=<unix seconds>,v1=<signature>\`. The signature is the hex HMAC-SHA256, made with the secret, of the text \`<t>.<body>\`. The timestamp must be within 5 minutes.`,
    HMAC_BODY: `Header \`${h}: sha256=<signature>\`. The signature is the HMAC-SHA256 of the body, made with the secret, as hex (with or without \`sha256=\`) or base64.`,
    TOKEN: /^authorization$/i.test(h) ? "Header `Authorization: Bearer <secret>`." : `Header \`${h}: <secret>\`.`,
  }[o.authMode];
  const sign = {
    HMAC_TIMESTAMP: `  const t = Math.floor(Date.now() / 1000);\n  const v1 = crypto.createHmac('sha256', SECRET).update(\`\${t}.\${body}\`).digest('hex');\n  const proof = \`t=\${t},v1=\${v1}\`;`,
    HMAC_BODY: `  const proof = 'sha256=' + crypto.createHmac('sha256', SECRET).update(body).digest('hex');`,
    TOKEN: /^authorization$/i.test(h) ? "  const proof = `Bearer ${SECRET}`;" : "  const proof = SECRET;",
  }[o.authMode];
  return `# Send ${side} onboarding submissions to SampBidX

Send one signed copy of each finished submission. The form itself does not change.

## Address

\`POST ${o.url}\`

Content type: \`application/json\`${o.provider === "GENERIC" ? " (or `application/x-www-form-urlencoded` for a form without files)" : ""}. Sign exactly the bytes you send.

## Proof of sender

${how}

The secret was shown once when the connection was created. Keep it on your server only, never in a web page.

## Sample body

\`\`\`json
${JSON.stringify(sampleSubmission(o.kind), null, 2)}
\`\`\`
${o.provider === "GENERIC" ? "\nAny JSON structure works: every answer is kept and can be matched to a field in SampBidX. Only `ref` and `files` have a fixed form.\n" : `\nReferences start with ${o.kind === "CLIENT" ? "FR-MSA-" : "FR-VEN-"}. ${o.kind === "CLIENT" ? "FR-VEN-" : "FR-MSA-"} references are refused here.\n`}
## Sample code (Node.js)

\`\`\`js
const crypto = require('node:crypto');
const URL = process.env.SAMPBIDX_ONBOARDING_URL;
const SECRET = process.env.SAMPBIDX_ONBOARDING_SECRET;

async function sendToSampBidX(submission) {
  if (!URL || !SECRET) return;
  const body = JSON.stringify(submission);
${sign}
  const res = await fetch(URL, { method: 'POST', headers: { 'content-type': 'application/json', '${h}': proof }, body });
  if (res.status === 429 || res.status >= 500) throw new Error('Try again later'); // retry with a new signature
}
// Call it after your other deliveries. A failure must never block the person filling in the form.
\`\`\`

## Answers

${HUB_ANSWER_CODES.map(([c, t]) => `- **${c}** ${t}`).join("\n")}

## Limits

${HUB_LIMITS.map((l) => `- ${l}`).join("\n")}

## Testing

Add \`"test": true\` to a signed body. It appears in Logs as a test and is not stored as a submission.
`;
}
