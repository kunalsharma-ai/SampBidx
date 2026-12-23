# Connecting an onboarding form

How a form sends finished submissions to the Onboarding Hub. The same text, with the real address filled in, is in SampBidX under **Onboarding Hub > Form settings > For your developer**; both come from `packages/core/src/onboardingBrief.ts`.

## Set it up

1. The Console allows Client Onboarding or Vendor Onboarding for the organisation.
2. In the Super Workspace, open **Onboarding Hub**, choose New Clients or New Vendors, then **Form settings > Connect a form**.
3. Copy the address and the secret. The secret is shown once. If it is lost, rotate it.
4. Put both on the server of the form (`SAMPBIDX_ONBOARDING_URL` and `SAMPBIDX_ONBOARDING_SECRET`), never in a web page.
5. Choose **Send a test**, then submit the form once and check **Logs** and **Field mapping**.

Client and vendor forms are separate connections, each with its own address and secret.

## Frequent Research onboarding portal, client form

Send one signed copy of each finished submission. The form itself does not change.

### Address

`POST https://<your SampBidX address>/api/v1/hooks/onboarding/<connection id>`

Content type: `application/json`. Sign exactly the bytes you send.

### Proof of sender

Header `X-FR-Onboarding-Signature: t=<unix seconds>,v1=<signature>`. The signature is the hex HMAC-SHA256, made with the secret, of the text `<t>.<body>`. The timestamp must be within 5 minutes.

The secret was shown once when the connection was created. Keep it on your server only, never in a web page.

### Sample body

```json
{
  "ref": "FR-MSA-000123",
  "submittedAt": "2026-12-23T10:00:00Z",
  "company": {
    "name": "Example Research Ltd",
    "website": "https://www.example.com",
    "type": "Private limited"
  },
  "address": {
    "line1": "1 Example Street",
    "city": "London",
    "postcode": "EC1A 1AA",
    "country": "United Kingdom"
  },
  "contacts": {
    "primary": {
      "name": "Alex Example",
      "designation": "Research Director",
      "email": "alex@example.com",
      "phone": "+44 20 0000 0000"
    }
  },
  "commercial": {
    "currency": "GBP",
    "paymentTerms": "Net 30"
  },
  "extra": {
    "servicesRequired": [
      "Online survey",
      "CATI"
    ]
  },
  "files": [
    {
      "field": "registration",
      "name": "registration.pdf",
      "type": "application/pdf",
      "size": 48213,
      "sha256": "<hex SHA-256 of the file>",
      "data": "<base64 of the file>"
    }
  ]
}
```

References start with FR-MSA-. FR-VEN- references are refused here.

### Sample code (Node.js)

```js
const crypto = require('node:crypto');
const URL = process.env.SAMPBIDX_ONBOARDING_URL;
const SECRET = process.env.SAMPBIDX_ONBOARDING_SECRET;

async function sendToSampBidX(submission) {
  if (!URL || !SECRET) return;
  const body = JSON.stringify(submission);
  const t = Math.floor(Date.now() / 1000);
  const v1 = crypto.createHmac('sha256', SECRET).update(`${t}.${body}`).digest('hex');
  const proof = `t=${t},v1=${v1}`;
  const res = await fetch(URL, { method: 'POST', headers: { 'content-type': 'application/json', 'X-FR-Onboarding-Signature': proof }, body });
  if (res.status === 429 || res.status >= 500) throw new Error('Try again later'); // retry with a new signature
}
// Call it after your other deliveries. A failure must never block the person filling in the form.
```

### Answers

- **201** Stored as a new submission.
- **200** Already stored (duplicate), updated an earlier one, or a test.
- **202** Received and kept. Storing is tried again automatically; do not send it again.
- **401** The signature or token is wrong, or the timestamp is more than 5 minutes away.
- **404** Unknown address.
- **413** The body is larger than 110 MB.
- **422** Not a submission, or the reference belongs to the other side (client or vendor).
- **429** Too many deliveries in a minute. Wait and send again.
- **503** The connection is paused. Send again later.

### Limits

- The whole body can be 110 MB. Files inside JSON are base64, which makes them about a third larger.
- Each file can be 15 MB and the files of one submission 75 MB together. Send a larger file without data (keep name, size and sha256); it is listed as not received.
- PDF, JPEG, PNG, WebP, GIF, HEIC, Word, Excel, PowerPoint, CSV, text and ZIP files are accepted. The content is checked, not the file name. Programs, scripts, HTML, SVG and Office files with macros are refused.
- Send the form's own reference in ref every time. The same reference updates the same record.

### Testing

Add `"test": true` to a signed body. It appears in Logs as a test and is not stored as a submission.

The vendor form is the same with `FR-VEN-` references and its own connection.

## Any other form

Any JSON structure is accepted, and so is a form post without files. The sender proves itself in one of three ways, chosen on the connection:

- **Signature with timestamp (recommended):** `t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">` in the chosen header (default `X-Onboarding-Signature`).
- **Signature of the body:** HMAC-SHA256 of the body as hex, `sha256=<hex>` or base64. It has no protection against replay, so repeats rely on the reference.
- **Secret as a token:** `Authorization: Bearer <secret>`, or the secret in a header of your choice.

Known answers are matched to profile fields automatically. Everything else is kept under Additional information, and each answer can be mapped by hand.

## Other ways in

- **Scheduled pull:** SampBidX reads a JSON list from a public https address every 5 to 1440 minutes.
- **Import:** a JSON file with one submission, a list, or an object that holds the list.
- **Add by hand**, or SampBidX's own form and share link.

## Sample for the portal's server

A dependency-free module to call after the portal's other deliveries: [sampbidx-onboarding-sender.js](integrations/sampbidx-onboarding-sender.js).
