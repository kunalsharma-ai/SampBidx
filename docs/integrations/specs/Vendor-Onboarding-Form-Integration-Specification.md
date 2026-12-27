<img src="img/logo-sampbidx.png" alt="SampBidx" height="56">

# Vendor Onboarding Form and SampBidx: Integration Specification

Version 1.0 · 26 December 2026

For the team that looks after the vendor onboarding form (vendor-onboarding-full.html).

**The most important point:** the form as it is now sends nothing. Its submit address is empty, so it runs in demonstration mode: it shows "Thank you" and the answers stay in the visitor's browser. It works as soon as it knows the address SampBidx gives it. That is one line, and the design does not change.

**What we need from you**

1. Get the prepared file from the SampBidx Super Admin, or add the line in part 4 yourself.
2. Put the file on your website, under HTTPS.
3. Tell the Super Admin on which website it is, for example `https://www.example.com`.
4. Send one test submission together.

The real form file was connected, filled in, signed and sent in a browser. All answers, the signed agreements and the documents arrived in SampBidx. This was done on a test system, not yet on your public website.

## 1. Architecture overview

The form runs in the visitor's browser. When the visitor signs, the browser sends all answers, the signed agreements and the documents directly to an address in SampBidx that belongs to this form only. No server of yours is needed.

The submission waits for review in SampBidx. After approval the vendor can be used at once in vendor requests, costings and bids.

## 2. Application responsibilities

| Part | Responsible |
|---|---|
| Questions, design, agreements as PDF, signature | Form team |
| Website that hosts the file, HTTPS | Form team |
| Receiving, checking, storing and mapping | SampBidx |
| Review, approval, refusal, questions to the vendor | Reviewers in SampBidx |
| Original answers | Kept unchanged in SampBidx, also after a reviewer corrects something |

## 3. Data flow diagrams

![Vendor to Form on website to SampBidx to Reviewer: the normal course](img/vendor-form.png)

## 4. API endpoints

| Purpose | Method and path | State |
|---|---|---|
| Receive a submission | `POST https://<sampbidx address>/api/v1/hooks/onboarding/vendor-form/<token>` | Built |
| Browser permission check | `OPTIONS` on the same address | Built |

The Super Admin creates the address under Integrations & Connected Applications, Vendor Onboarding Form. The client form has another address, and neither accepts the other's submissions.

**The line that connects the form.** Put it directly after `<head>`:

```html
<script>window.FR_CONFIG=Object.assign(window.FR_CONFIG||{},{submitEndpoint:"https://<sampbidx address>/api/v1/hooks/onboarding/vendor-form/<token>"});</script>
```

SampBidx can do this for you: choose the form file on the page, and the prepared file is downloaded. The file is not uploaded for that.

**If you prefer to send from your own server,** SampBidx also offers an address with a signature: `POST /api/v1/hooks/onboarding/<connection id>` with JSON and the header `X-FR-Onboarding-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">`. Use one of the two ways, not both.

## 5. Authentication

A web page cannot keep a secret, so the form holds none. Instead, SampBidx checks:

- the long, random token in the address,
- the website the submission comes from (`Origin`), against the list of the Super Admin,
- the header `X-FR-Portal: 1`, which the form already sends,
- that it is a submission of this form.

For this reason a submission is never trusted by itself: it always waits for a person. The Super Admin can make a new address at any time, and the old one stops at once.

## 6. Webhook events

The submission itself is the event. There is no second message to set up. SampBidx sends nothing back to the form after the answer. The vendor hears about the decision from your team, or by e-mail when a reviewer sends one from SampBidx.

## 7. Request and response examples

**Request:** `multipart/form-data`, header `X-FR-Portal: 1`

| Part | Content |
|---|---|
| `payload` | All answers as JSON |
| `agreement_…` | One PDF for each signed agreement |
| `logo`, `signature` | Images |
| `doc_…` | Uploaded documents |

`payload`, shortened, with invented data:

```json
{
  "version": 1,
  "ref": "FR-VEN-2026-XYZ789",
  "submittedAt": "2026-12-26T10:00:00Z",
  "kind": "vendor",
  "types": [
    "sample",
    "freelance"
  ],
  "region": "INTL",
  "company": {
    "country": "DE",
    "legalName": "Example Foods GmbH",
    "tradeName": "Example Foods",
    "entityType": "Corporation",
    "website": "www.example.com"
  },
  "commercial": {
    "paymentTerms": "90",
    "currency": "EUR",
    "effectiveDate": "2027-01-01"
  },
  "sign": {
    "name": "Ada Example",
    "consent": true
  }
}
```

**Answer 200**

```json
{
  "ok": true,
  "reference": "VEN-000001"
}
```

**Refused**

```json
{
  "ok": false,
  "message": "This is a client submission. Use the address for the client form."
}
```

## 8. Field mapping

The questions of the form are matched already. A Super Admin can change where an answer goes under Field mapping. An answer without a field of its own is kept and shown under Additional information. Nothing is dropped.

The table was made from a complete submission of the form with invented data. Answers that were empty in it are read in the same way.

| Answer sent by the form | Path in `payload` | Place in SampBidx |
|---|---|---|
| Other services offered | `caps.custom` | Services offered |
| Signed agreement 1 | `agreements.0` | Contract details |
| Signed agreement 1 · Covers | `agreements.0.services` | Additional information |
| Region of the form | `region` | Additional information |
| Contact at our side · Code | `poc.id` | Additional information |
| Contact at our side | `poc.name` | Additional information |
| Legal name | `company.legalName` | Company name |
| Trade name | `company.tradeName` | Trade or brand name |
| Type of entity | `company.entityType` | Type of entity |
| Registration number | `company.regNo` | Registration number |
| Date of incorporation | `company.incDate` | Date of incorporation |
| Years in business | `company.years` | Additional information |
| Employees | `company.employees` | Company size |
| Website | `company.website` | Website |
| About the company | `company.about` | Business description |
| Country of incorporation | `company.country` | Additional information |
| Registered address · Address line 1 | `address.registered.line1` | Address line 1 |
| Registered address · City | `address.registered.city` | City |
| Registered address · State | `address.registered.state` | State |
| Registered address · Postal code | `address.registered.postal` | Postal code |
| Registered address · Country | `address.registered.country` | Country |
| Billing address · Country | `address.billing.country` | Additional information |
| Billing address | `address.billingSame` | Billing address |
| Company phone | `address.phone` | Additional information |
| Company email | `address.email` | General company email |
| Tax ID | `tax.taxId` | Tax or GST number |
| D-U-N-S number | `tax.duns` | Additional information |
| Main contact · Name | `contacts.management.0.name` | Contact person |
| Main contact · Designation | `contacts.management.0.designation` | Designation |
| Main contact · Email | `contacts.management.0.email` | Business email |
| Main contact · Phone | `contacts.management.0.phone` | Phone |
| Second contact · Name | `contacts.management.1.name` | Alternative contact |
| Second contact · Designation | `contacts.management.1.designation` | Alternative contact |
| Second contact · Email | `contacts.management.1.email` | Alternative contact |
| Second contact · Phone | `contacts.management.1.phone` | Alternative contact |
| Accounts contact · Name | `contacts.finance.name` | Accounts and finance contact |
| Accounts contact · Designation | `contacts.finance.designation` | Accounts and finance contact |
| Accounts contact · Email | `contacts.finance.email` | Accounts and finance contact |
| Accounts contact · Phone | `contacts.finance.phone` | Accounts and finance contact |
| Invoice email | `contacts.invoiceEmail` | Invoice email |
| Signatory taken from | `contacts.signatorySource` | Additional information |
| Currency | `commercial.currency` | Currency |
| Effective date | `commercial.effectiveDate` | Contract details |
| Payment terms | `commercial.paymentTerms` | Payment terms |
| Terms · Read | `terms.viewed` | Additional information |
| Terms · Accepted | `terms.accepted` | Additional information |
| Terms · Details are correct | `terms.accuracy` | Additional information |
| Terms · Privacy notice accepted | `terms.privacy` | Additional information |
| Signed by · Name | `sign.name` | Authorised signatory |
| Signed by · Designation | `sign.designation` | Authorised signatory |
| Signed by · Email | `sign.email` | Authorised signatory |
| Signed by · Place | `sign.place` | Additional information |
| Signed by · Typed name | `sign.typedName` | Additional information |
| Signed by · Consent to sign electronically | `sign.consent` | Additional information |
| Type of vendor | `types` | Business category |
| Terms · Code of conduct accepted | `terms.conduct` | Additional information |
| Invoice frequency | `commercial.invoiceFrequency` | Contract details |
| Panel · Countries | `caps.sample.countries` | Countries or regions covered |
| Panel · Audiences | `caps.sample.audiences` | Additional information |
| Panel · Methods | `caps.sample.methods` | Services offered |
| Panel · Size | `caps.sample.panelSize` | Capacity or panel size |
| Panel · Recruitment sources | `caps.sample.sources` | Additional information |
| Panel · Quality and certifications | `caps.sample.quality` | Certifications and memberships |
| Panel · Integration | `caps.sample.integration` | Additional information |
| Panel · ESOMAR 37 answers | `caps.sample.esomar37` | Additional information |
| Panel · Notes | `caps.sample.notes` | Additional instructions |
| Freelance · Skills | `caps.freelance.skills` | Services offered |
| Freelance · Languages | `caps.freelance.languages` | Additional information |
| Freelance · Experience | `caps.freelance.experience` | Additional information |
| Freelance · Availability | `caps.freelance.availability` | Additional information |
| Freelance · Rate | `caps.freelance.rate` | Rates or rate card |
| Bank · Account holder | `commercial.bank.holder` | Bank account holder |
| Bank · Name | `commercial.bank.bankName` | Bank name |
| Bank · Account number | `commercial.bank.accountNo` | Bank account number |
| Bank · Account type | `commercial.bank.accountType` | Additional information |
| Bank · SWIFT | `commercial.bank.swift` | IFSC or SWIFT code |
| Bank · IBAN | `commercial.bank.iban` | Additional information |
| Bank · Branch | `commercial.bank.branch` | Bank branch |
| Reference 1 · Company | `contacts.references.0.company` | Additional information |
| Reference 1 · Name | `contacts.references.0.person` | Additional information |
| Reference 1 · Email | `contacts.references.0.email` | Additional information |
| Reference 1 · Phone | `contacts.references.0.phone` | Additional information |
| Ref | `ref` | Additional information |
| Submitted at | `submittedAt` | Additional information |
| Sign · Signed at iso | `sign.signedAtIso` | Additional information |
| Sign · Tz | `sign.tz` | Additional information |
| Meta · Tz | `meta.tz` | Additional information |
| Meta · Ua | `meta.ua` | Additional information |
| Vendor · Name | `vendor.name` | Additional information |

**Documents**

| Upload field | Kind of document |
|---|---|
| `doc_gst`, `doc_gstdecl`, `doc_pan`, `doc_tax`, `doc_taxform`, `doc_taxreg`, `doc_lowtds`, `doc_trc` | Tax |
| `doc_coi`, `doc_msme`, `doc_moa`, `doc_goodstanding` | Registration |
| `doc_address` | Address |
| `doc_id` | Identity |
| `doc_profile`, `doc_fieldprofile`, `doc_cv` | Company profile |
| `doc_catalogue`, `doc_panelbook` | Presentation |
| `doc_bank`, `doc_cheque`, `doc_ratecard`, `doc_iso`, `doc_esomar37`, `doc_auth` | Other |
| `agreement_…` | Signed agreement |
| `logo`, `signature` | Logo, signature |

A field with another name is kept as a document without a kind.

If you add a question, it arrives without any change in SampBidx and appears under Additional information until somebody maps it. If you rename the key of a question, please tell us, because its mapping belongs to the key.

## 9. Database references

| In the form | SampBidx table and column |
|---|---|
| `ref` (`FR-VEN-…`) | `OnboardingSubmission.formRef`, one submission for each reference |
| All answers as sent | `OnboardingSubmission.originalEnc`, encrypted |
| Mapped answers | `OnboardingSubmission.profile`, bank and tax numbers encrypted in `sensitiveEnc` |
| Additional information | `OnboardingSubmission.extraEnc`, encrypted |
| Files | Attachments of the submission |
| The vendor after approval | `Company`, linked by `OnboardingSubmission.companyId` |

## 10. Synchronization frequency

Each submission arrives at once. There is no schedule and nothing to fetch. If a visitor corrects something and sends again with the same reference before the decision, the submission is updated.

## 11. Error handling

| Status | Meaning | What the form should do |
|---|---|---|
| 200 | Stored | Show the thank-you page |
| 403 | The website is not on the list | Ask the Super Admin to add it |
| 404 | The address does not exist any more | Put the new address into the file |
| 409 | Already decided under this reference | Start a new submission |
| 413 | Larger than 110 MB, or more than 60 files | Use smaller files |
| 415, 422 | Not a submission of this form | Check the file and the address |
| 429 | Too many submissions in a short time | Wait a few minutes |
| 503 | Paused or busy | Try again later |

Each file may have 15 MB and all files together 75 MB. PDF, images, Word, Excel, PowerPoint, CSV, text and ZIP are accepted. Programs, scripts, HTML, SVG and files with macros are not stored: the submission still arrives, and the refused file is listed with the reason.

## 12. Retry mechanism

**In the browser:** the form shows an error and keeps the answers, and the visitor can press the button again. Because the reference stays the same, this gives no second submission. We recommend that the form also offers a download of the answers if sending fails twice.

**In SampBidx:** a submission that was received but could not be stored completely is kept and tried again automatically. The visitor does not have to do anything.

## 13. Duplicate prevention

- The same reference (`FR-VEN-…`) gives one submission. An identical repeat changes nothing.
- SampBidx compares company name, tax number, website and e-mail address with the vendors it has and with other submissions. A likely match is shown to the reviewer, who decides whether to merge.
- Adding an approved submission twice is not possible.

## 14. Security requirements

| Subject | Rule |
|---|---|
| Transport | HTTPS with TLS 1.2 or later. SampBidx follows no redirects and calls no private network addresses |
| Keys and secrets | The form holds no key. SampBidx stores the original answers, bank and tax numbers encrypted (AES-256-GCM) and never shows them again. Keep yours in a secret store, never in a web page, an app or a log |
| Exchange | Through a password manager or another secure channel, never by e-mail or chat |
| Separation | A key only ever reaches one organisation's records |
| Logs | SampBidx hides keys, passwords, bank and tax numbers in its logs. Please do the same |
| Rights | Only a Super Admin connects, changes or disconnects |
| Website | The page that holds the form should be under your control. Anyone who can change it can read what visitors type |
| Limits | 20 submissions in 10 minutes from one internet address, 60 a minute for the form |

## 15. Testing requirements

| No. | Test | Expected |
|---|---|---|
| 1 | Open the form on the website and send it complete | Reference VEN-000001 style, submission visible within seconds |
| 2 | Compare every answer with the submission | All there, unmapped ones under Additional information |
| 3 | Open each agreement and document | Readable, right kind |
| 4 | Send again with a correction | The same submission, updated |
| 5 | Send from a website that is not on the list | Refused, reason in the log |
| 6 | Put the address of the client form in | Refused with a clear sentence |
| 7 | Upload a file above 15 MB | The submission arrives, the file is listed as refused |
| 8 | Send from a phone and from Safari and Firefox | Works as in Chrome |
| 9 | Approve and add the vendor | One vendor, usable in requests and costings |
| 10 | Send it once as agency, panel, freelancer and technology vendor | The right questions of each kind arrive |

## 16. Go-live checklist

**Form team**

- [ ] Prepared file on the website under HTTPS
- [ ] Demonstration buttons (`?demo`) removed or not linked
- [ ] All tests of part 15 passed
- [ ] Privacy notice names SampBidx as the place where answers are stored

**SampBidx side**

- [ ] Address created, website on the list, "opened as a file" switched off
- [ ] Reviewers chosen and informed
- [ ] Test submissions removed
- [ ] First real submission checked together
