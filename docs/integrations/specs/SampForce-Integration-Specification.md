<img src="img/logo-sampforce.png" alt="SampForce" height="56">&nbsp;&nbsp;<img src="img/logo-sampbidx.png" alt="SampBidx" height="56">

# SampForce and SampBidx: Integration Specification

Version 1.1 · 26 December 2026. New: the work of salespeople (items 7 to 10, part 8 and tests 11 to 16)

For the SampForce development team. SampForce already offers an API for SampBidx, and SampBidx uses it as published. This document describes the whole connection and marks the few things SampForce still has to build.

**What we need from you**

| No. | To build in SampForce | Why |
|---|---|---|
| 1 | `sales_rep` with name and e-mail on each request | The bid shows who the request came from |
| 2 | `contact` with name, e-mail and phone on each request | Today the bid only knows the client |
| 3 | `communication_history` on each request | The bid team sees what was agreed before |
| 4 | `estimated_budget` and `currency`, if the client named one | It is always empty today |
| 5 | `POST /api/v1/sampbidx/rfqs/{id}/status` | Sales sees the state of the bid in SampForce |
| 6 | All active clients in the client list, not only won ones | Otherwise clients are missing in SampBidx |
| 7 | `id` inside `sales_rep`: the number of the user, which never changes | SampBidx recognises the salesperson, also after a new name or e-mail address |
| 8 | The same `sales_rep` on each client | A shared client counts for the person who brought it |
| 9 | `sent_at`, and `sent_by` if somebody else pressed Send | The work appears on the right day and under the right name |
| 10 | The new message `activity.upserted` | Calls, meetings, notes, follow-ups and documents appear in SampBidx too |

Until these exist, SampBidx works without them: the fields stay empty, and the bid status travels with the quotation. The connection was tested against a simulated server that follows your published API. It has not been tested with a real SampForce yet.

## 1. Architecture overview

SampForce is the CRM and owns the sales side of clients and requests. SampBidx is the bidding application and owns bids, prices, costs and approvals. The two talk over HTTPS: SampBidx reads lists and sends results, SampForce sends a signed message for each change.

A new request in SampForce becomes exactly one bid in SampBidx, with its own Bid ID, the SampForce request number, the sales representative, the date and the source "SampForce CRM".

## 2. Application responsibilities

| Data | Owner | What the other side does |
|---|---|---|
| Client and contacts | SampForce and SampBidx | SampBidx completes a client. A value a person wrote in SampBidx stays, and the SampForce value is shown next to it |
| Request, files, deadline | SampForce | SampBidx may correct the bid. Changed fields stay, all others follow SampForce |
| Request status in the CRM | SampForce | Shown in SampBidx for information. It never moves a bid |
| Bid status | SampBidx | SampForce shows it and does not change it |
| Salespeople and what they did | SampForce | SampBidx shows it on their performance page. Who gets the credit for a bid is decided in SampBidx |
| Prices, costs, margins, vendors | SampBidx | Costs, margins and vendors are never sent. A price goes out only when a person sends an approved quotation |

## 3. Data flow diagrams

![SampForce to SampBidx to Bid team: the normal course](img/sampforce-request.png)

If the organisation switched automatic intake off, a new request waits under Incoming requests until a person makes it a bid. One, several or all can be chosen.

## 4. API endpoints

All paths start with the address of the client's SampForce.

| Purpose | Method and path | State |
|---|---|---|
| Connection test | `GET /api/v1/sampbidx/health` | **Built** |
| Requests changed since | `GET /api/v1/sampbidx/rfqs?updated_since=…` | **Built**, fields 1 to 4, 7 and 9 to add |
| Clients changed since | `GET /api/v1/sampbidx/clients?updated_since=…` | **Built**, items 6 and 8 to change |
| Company profiles changed since | `GET /api/v1/sampbidx/company-profiles?updated_since=…` | **Built** |
| Create or update a client | `POST /api/v1/sampbidx/clients` | **Built** |
| Create or update a company profile | `POST /api/v1/sampbidx/company-profiles` | **Built** |
| Receive bid information | `POST /api/v1/sampbidx/bids` | **Built** |
| Receive a quotation | `POST /api/v1/sampbidx/documents` | **Built** |
| Receive the bid status of a request | `POST /api/v1/sampbidx/rfqs/{id}/status` | **To build** |

Lists answer `{"data": […], "next_cursor": "…", "has_more": true}`, oldest change first. SampBidx follows `next_cursor` until `has_more` is false. The limit is 120 calls a minute for each key.

## 5. Authentication

`Authorization: Bearer sbxk_…`. One key for each client organisation, made in SampForce under Integrations, SampBidx, and shown once. A test key answers with fixed sample data and `"sandbox": true`; SampBidx then shows "test environment".

SampBidx shows Connected only when the health call answers with status `ok` and service `SampForce`. A withdrawn key must answer 401. SampBidx then shows "Connection expired".

## 6. Webhook events

| Event | Send it when | `data` |
|---|---|---|
| `rfq.created` | A request is created or shared | The whole request, as in the list |
| `rfq.updated` | Any field or file of it changes | The whole request |
| `client.upserted` | A client is created or changed | The whole client |
| `company_profile.upserted` | A profile is created or changed | The whole profile |
| `activity.upserted` | A salesperson adds, changes or deletes a call, meeting, note, follow-up, e-mail or document of a shared request or client | One activity, see part 7. **To build** |
| `sampforce.ping` | Somebody presses Send a test | Anything. Nothing is stored |

Every message is a `POST` with the JSON body `{"event": "...", "data": {...}}` and three headers.

| Header | Value |
|---|---|
| `X-Samp-Timestamp` | Unix time in seconds. More than 5 minutes away is refused |
| `X-Samp-Event-Id` | One number for each event. A repeat keeps the same number |
| `X-Samp-Signature` | `sha256=` and the hex HMAC-SHA256 of `<timestamp>.<raw body>`, made with the signing secret |

Address: `https://<sampbidx address>/api/hooks/sampforce/<organisation>`. A Super Admin copies it from API & Webhook Management. The signing secret: SampBidx shows it once to the Super Admin.

```js
const crypto = require("node:crypto");
const body = JSON.stringify({ event, data });              // sign exactly the bytes you send
const ts = Math.floor(Date.now() / 1000).toString();
const mac = crypto.createHmac("sha256", process.env.SAMPBIDX_WEBHOOK_SECRET).update(ts + "." + body).digest("hex");
await fetch(process.env.SAMPBIDX_WEBHOOK_URL, { method: "POST", body, headers: {
  "Content-Type": "application/json", "X-Samp-Timestamp": ts,
  "X-Samp-Event-Id": eventId, "X-Samp-Signature": "sha256=" + mac } });
```

| Answer | Meaning | What to do |
|---|---|---|
| 200 `{"ok":true}` | Stored. `duplicate` means it was known, `ignored` that the event is not used | Nothing |
| 400 | The data cannot be used, the reason is in `message` | Correct it and send again |
| 403 | Wrong signature or an old time | Check the secret and the clock |
| 404 | Unknown address or connection switched off | Ask the Super Admin |
| 5xx or no answer | Temporary | Repeat after 1, 5, 15 and 60 minutes with the same event number and a new signature |

## 7. Request and response examples

**One request** (`GET …/rfqs`, and `data` of `rfq.created`)

```json
{
  "id": "5b0e3c1a-0000-4000-8000-000000000042",
  "reference_number": "RFQ-0042",
  "title": "Coffee habits in Northern Europe",
  "client": {
    "id": "c1f0…",
    "name": "Example Foods"
  },
  "contact": {
    "name": "Ada Example",
    "email": "ada@example.com",
    "phone": "+49 30 0000000"
  },
  "sales_rep": {
    "id": "u-118",
    "name": "Sam Example",
    "email": "sam@example.com"
  },
  "sent_by": {
    "id": "u-207",
    "name": "Hal Helper",
    "email": "hal@example.com"
  },
  "sent_at": "2027-01-04T09:20:00Z",
  "received_at": "2027-01-04T09:00:00Z",
  "due_at": "2027-01-08T17:00:00Z",
  "status": "RECEIVED",
  "description": "Usage and attitudes, 15 minutes online.",
  "countries": [
    "DE",
    "SE"
  ],
  "sample_size": 1000,
  "methodology": "CAWI",
  "estimated_budget": 25000,
  "currency": "EUR",
  "attachments": [
    {
      "name": "brief.pdf",
      "url": "https://…",
      "content_type": "application/pdf",
      "size_bytes": 48213,
      "expires_at": "2027-01-11T09:00:00Z"
    }
  ],
  "communication_history": [
    {
      "at": "2027-01-03T15:20:00Z",
      "from": "Ada Example",
      "channel": "email",
      "text": "Please include Sweden."
    }
  ],
  "updated_at": "2027-01-04T09:00:00Z"
}
```

**One activity** (`data` of `activity.upserted`, to build)

```json
{
  "id": "a77c1e02-0000-4000-8000-000000000009",
  "type": "call",
  "title": "Call about the sample size",
  "text": "400 completes per country are enough.",
  "at": "2027-01-04T14:05:00Z",
  "sales_rep": {
    "id": "u-118",
    "name": "Sam Example",
    "email": "sam@example.com"
  },
  "rfq_id": "5b0e3c1a-0000-4000-8000-000000000042",
  "client_id": "c1f0…"
}
```

`type` is `call`, `meeting`, `note`, `follow_up`, `email` or `document`. Any other word is shown as "Other activity". `id`, `type`, `title`, `at` and `sales_rep` are required; `text` (up to 2,000 characters), `rfq_id` and `client_id` are optional. Send the same `id` again after a change. After a deletion send `{"id": "…", "archived": true}`. Send only activities of requests and clients that are shared with SampBidx, and nothing private.

**Status of a request** (to build). SampBidx sends:

```json
{
  "status": "BID_SUBMITTED",
  "bid_ref": "BID-2027-0042",
  "sampbidx_bid_id": "8cf77b18-5d0e-4c1c-9b8e-0f3a6a1d2c44",
  "changed_at": "2027-01-07T11:05:00Z"
}
```

Answer 200:

```json
{
  "id": "5b0e3c1a-0000-4000-8000-000000000042",
  "status": "BID_SUBMITTED"
}
```

| Status | Meaning |
|---|---|
| `RFQ_RECEIVED` | Received, not started |
| `UNDER_REVIEW` | First review |
| `BID_IN_PROGRESS` | Being prepared or priced |
| `AWAITING_APPROVAL` | Waits for an internal approval |
| `BID_APPROVED` | Approved, not sent yet |
| `BID_SUBMITTED` | With the client |
| `NEGOTIATION` | Being negotiated |
| `BID_WON`, `BID_LOST` | The result |
| `NO_BID`, `CANCELLED`, `ON_HOLD` | Declined, cancelled, paused |

Show it as the bid status and leave your own request status alone. Accept words you do not know yet.

## 8. Field mapping

**Request to bid.** A Super Admin can change this under SampForce, Field mapping.

| SampForce field | Field on the bid |
|---|---|
| `title` | Project name |
| `reference_number` | Request number there |
| `contact.name` | Contact person |
| `contact.email` | Contact email |
| `contact.phone` | Contact phone |
| `contact_person` | Contact person |
| `contact_email` | Contact email |
| `contact_phone` | Contact phone |
| `client.name` | Client name |
| `client_name` | Client name |
| `client.contact_person` | Contact person |
| `client.email` | Contact email |
| `client.phone` | Contact phone |
| `sales_rep.name` | Sales representative |
| `sales_rep.email` | Sales representative's email |
| `owner.name` | Sales representative |
| `owner.email` | Sales representative's email |
| `received_at` | Received on |
| `publication_date` | Received on |
| `due_at` | Submission deadline |
| `priority` | Priority |
| `description` | Description |
| `special_instructions` | Special instructions |
| `instructions` | Special instructions |
| `countries` | Countries |
| `industry` | Industry |
| `service_category` | Project category |
| `sample_size` | Sample size |
| `target_audience` | Target audience |
| `audience` | Target audience |
| `methodology` | Methodology |
| `incidence_rate` | Incidence rate (%) |
| `length_of_interview` | Length of interview (minutes) |
| `target_completes` | Completes per country or group |
| `languages` | Languages |
| `timeline` | Timeline |
| `scope_of_work` | Scope of work |
| `project_start_date` | Project start |
| `project_duration` | Project duration |
| `estimated_budget` | Client budget |
| `currency` | Currency |
| `status` | Status there |

Every other field you send is kept and shown on the bid as additional information. Nothing is dropped.

**Client**

| SampForce field | Field of the client |
|---|---|
| `name` | Company name |
| `website` | Website |
| `industry` | Industry |
| `country` | Country |
| `state` | State or province |
| `city` | City |
| `time_zone` | Time zone |
| `business_category` | Business category |
| `company_type` | Company type |
| `company_size` | Company size |
| `address` | Registered address |
| `billing_address` | Billing address |
| `registration_number` | Registration number |
| `tax_id` | Tax ID |
| `gstin` | GSTIN |
| `pan` | PAN |
| `currency` | Currency |
| `payment_terms` | Payment terms |
| `contact_person` | Contact person |
| `email` | Contact email |
| `phone` | Contact phone |
| `designation` | Designation |
| `department` | Department |
| `code` | Client number there |
| `relationship` | Relationship |

`contacts` may hold a list of people with `name`, `email`, `phone` and `designation`.

**Salesperson**

| SampForce field | What SampBidx does with it |
|---|---|
| `sales_rep.id` | Recognises the person. It must never be given to anybody else |
| `sales_rep.email` | Proposes the person of the Relationship Owner Directory with the same address. Used to recognise the person only while no `id` is sent |
| `sales_rep.name` | Shown. SampBidx never matches people by name |
| `owner` | Used in place of `sales_rep`, if that is missing |
| `sent_by` | Shown as "Entered by". Gets no credit, unless neither `sales_rep` nor `owner` is there |
| `sent_at` | The day of the activity. Without it: `created_at`, then `received_at`, then the day of arrival |

A person in SampBidx links each SampForce user with the directory once. New bids of a linked user then belong to that Business Relationship Owner. Requests of a user nobody has linked still become bids and wait without an owner. If `sales_rep` changes later, the credit stays and SampBidx shows the change to a person, who decides.

## 9. Database references

No application reads the database of the other. These identifiers connect the records and must never change or be used again.

| SampForce | SampBidx table and column |
|---|---|
| Request `id` | `IncomingRfq.externalId`, `Rfq.externalId`, unique within an organisation and source |
| Request `reference_number` | `IncomingRfq.externalRef` |
| Client `id` | `Company.externalId` with `externalSource = SAMPFORCE` |
| User `id` | `SalesSender.externalId` |
| Activity `id` | `SenderActivity.externalId`, unique for each kind |
| Bid received | `Bid.id` (`sampbidx_bid_id`) and `Bid.ref` (`BID-…`) |

## 10. Synchronization frequency

| What | When |
|---|---|
| Changes from SampForce | Within seconds, by signed message |
| Safety reading of the lists | Every 15 minutes to 24 hours, chosen by the Super Admin, or by hand with Sync now |
| Status back to SampForce | Within one minute of the change |
| Files of a request | At once. The links should work for at least 7 days |
| Connection check | Automatically in the background |

## 11. Error handling

Answer errors in this form:

```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "The request contains invalid fields.",
    "requestId": "req_7f3a",
    "details": [
      {
        "path": "title",
        "message": "Required"
      }
    ]
  }
}
```

| Situation | What SampBidx does |
|---|---|
| Request without a title | Keeps it under "Not usable yet" with the reason, and creates no bid |
| Unknown country or unclear date | Creates the bid, leaves the field empty and shows the value as it was sent |
| Salesperson nobody has linked | Creates the bid without an owner and tells the Super Admin |
| Activity without an `id` or `sales_rep` | Answers 400 with the reason and stores nothing |
| A file cannot be fetched | Creates the bid and tries the file again |
| 401 or 403 | Shows Connection expired or Connection error and tells the Super Admin |
| 404 on the status address | Takes it as "not offered yet" and sends the status with the quotation |

## 12. Retry mechanism

SampBidx waits 15 seconds for an answer. After 429 it waits as long as `Retry-After` says (at most 30 seconds) and tries once more. After a temporary failure it tries again after 2, 4, 8, 16, 32, 64 and 128 minutes, eight tries in all. After that the entry stays under Integration Logs & Error Monitoring, where a person can press Retry. A refusal such as 400 or 403 is not repeated by itself.

## 13. Duplicate prevention

- A request is recognised by its `id`. The same request arriving twice, or as a message and in a list at the same moment, gives one bid.
- A message is recognised by `X-Samp-Event-Id`.
- A client is recognised by `id`, then by tax number, website, e-mail address and name. A likely match is completed and not copied.
- SampBidx sends an `Idempotency-Key` with every `POST`. Please answer a repeated key with the first result.

## 14. Security requirements

| Subject | Rule |
|---|---|
| Transport | HTTPS with TLS 1.2 or later. SampBidx follows no redirects and calls no private network addresses |
| Keys and secrets | One per organisation. SampBidx stores them encrypted (AES-256-GCM) and never shows them again. Keep yours in a secret store, never in a web page, an app or a log |
| Exchange | Through a password manager or another secure channel, never by e-mail or chat |
| Separation | A key only ever reaches one organisation's records |
| Logs | SampBidx hides keys, passwords, bank and tax numbers in its logs. Please do the same |
| Rights | Only a Super Admin connects, changes or disconnects |

## 15. Testing requirements

| No. | Test | Expected |
|---|---|---|
| 1 | Connect with a wrong and then the right key | Clear refusal, then Connected |
| 2 | Create a request with two files | One bid with both files, sales representative and source |
| 3 | Send the same event twice | Still one bid |
| 4 | Change the deadline in SampForce | The bid follows, unless a person changed it |
| 5 | Change the request status in SampForce | The bid status stays |
| 6 | Move the bid to submitted and won | SampForce shows both states |
| 7 | Create a client that exists in SampBidx | One client, completed |
| 8 | Wrong signature, and a message 10 minutes old | 403, nothing stored |
| 9 | Switch SampForce off for 10 minutes | Everything arrives afterwards, nothing twice |
| 10 | Disconnect in SampBidx | All bids and clients stay |
| 11 | A user nobody has linked sends a request | One bid without an owner, and the user appears under SampForce activity, Accounts |
| 12 | Link the user, then send another request and a client | Both belong to that Business Relationship Owner |
| 13 | An assistant sends a request for a salesperson | It counts for the salesperson and shows who entered it |
| 14 | Change the e-mail address of a user | Still the same person in SampBidx |
| 15 | Add, change and delete a call | It appears once, changes, and disappears |
| 16 | Give a sent request to another salesperson | The credit stays, and the change waits under Accounts |

## 16. Go-live checklist

**SampForce team**

- [ ] Test address and test key delivered to the Super Admin
- [ ] Items marked "to build" are live in the test environment
- [ ] All tests of part 15 passed together, with dates and names noted
- [ ] Production address and key delivered, test key withdrawn
- [ ] Named contact for technical questions

**SampBidx side**

- [ ] Connection test passed, card shows Connected
- [ ] Signing secret created and stored by the SampForce team
- [ ] First synchronization or first submission checked against the source
- [ ] Integration Logs & Error Monitoring shows no open failure after one day
