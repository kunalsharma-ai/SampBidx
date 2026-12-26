<img src="img/logo-samptrek.png" alt="SampTrek" height="56">&nbsp;&nbsp;<img src="img/logo-sampbidx.png" alt="SampBidx" height="56">

# SampTrek and SampBidx: Integration Specification

Version 1.0 · 26 December 2026

For the SampTrek development team. A bid that is won and approved in SampBidx becomes one project in SampTrek. SampTrek reports status, dates and progress back, and SampBidx shows them in its PM Dashboard, read-only.

**What we need from you:** we do not know of a published SampTrek API, so every address in part 4 is a proposal and has to be built or matched by you. If you already have different paths, send them to us: a Super Admin can enter them without a code change. So far SampBidx was tested against a simulated SampTrek only.

This document extends "SampBidX SAMPTREK PM Dashboard API, version 2". The addresses and fields are the same.

## 1. Architecture overview

SampBidx is the system of record up to the award. SampTrek is the system of record from the project on. There is one handover per bid, and after it information flows only from SampTrek to SampBidx. SampBidx offers no way to edit a project.

## 2. Application responsibilities

| Data | Owner | What the other side does |
|---|---|---|
| Won bid, value, client, dates | SampBidx until the handover | SampTrek creates one project from it |
| Project, tasks, team, budget, closure | SampTrek | SampBidx shows status, progress and dates |
| Link between bid and project | Both store it | SampTrek returns `sampbidx_bid_id` and `bid_ref` in every answer |
| Overdue and approaching deadline | SampBidx works them out | From `expected_completion_date` of open projects |

## 3. Data flow diagrams

![Bid team to SampBidx to SampTrek: the normal course](img/samptrek-handover.png)

| Setting in SampBidx | Effect |
|---|---|
| Send won bids automatically | Approved bids go out as soon as they are won. A won bid without an approval waits for a person |
| A release is needed | Every bid waits until a Super Admin or an Admin presses Transfer |

## 4. API endpoints

| No. | Purpose | Method and path | State |
|---|---|---|---|
| 1 | Connection test | `GET /api/v1/integration/health` | **To build** |
| 2 | Create a project from a won bid | `POST /api/v1/projects` | **To build** |
| 3 | List all projects | `GET /api/v1/projects?limit=200&cursor=…` | **To build** |
| 4 | List changed projects | `GET /api/v1/projects/updated-since?since=…` | **To build** |
| 5 | Read one project | `GET /api/v1/projects/{project_id}` | **To build** |
| 6 | Numbers per status (optional) | `GET /api/v1/projects/status-summary` | **To build** |
| 7 | Token, only for OAuth 2.0 | `POST /oauth/token` | **To build** |

Lists answer `{"data": […], "next_cursor": "…", "has_more": true}`. The order must stay the same while pages are read.

## 5. Authentication

Choose one: a bearer token, a key in `X-API-Key`, or OAuth 2.0 client credentials. One credential for each client organisation. The health call must check the credential, not only that the server runs. SampBidx shows Connected only after a 2xx answer with JSON.

## 6. Webhook events

| Event | Send it when |
|---|---|
| `project.created` | A project is created, also by hand |
| `project.updated` | Any field of part 8 changes |
| `project.status_changed` | Only the status changes |
| `project.progress_updated` | Only the progress changes |
| `project.payment_updated` | The payment status changes (optional) |
| `project.closed` | The project is closed |

`project.created` and `project.updated` are enough. `data` holds the project as in part 7, always with `project_id` and `updated_at`.

Every message is a `POST` with the JSON body `{"event": "...", "data": {...}}` and three headers.

| Header | Value |
|---|---|
| `X-Samp-Timestamp` | Unix time in seconds. More than 5 minutes away is refused |
| `X-Samp-Event-Id` | One number for each event. A repeat keeps the same number |
| `X-Samp-Signature` | `sha256=` and the hex HMAC-SHA256 of `<timestamp>.<raw body>`, made with the signing secret |

Address: `https://<sampbidx address>/api/hooks/samptrek/<organisation>`. A Super Admin copies it from API & Webhook Management. The signing secret: SampBidx shows it once to the Super Admin.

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

**Won bid from SampBidx** (`POST /api/v1/projects`, header `Idempotency-Key: sbx-project-<bid id>`)

```json
{
  "sampbidx_bid_id": "8cf77b18-5d0e-4c1c-9b8e-0f3a6a1d2c44",
  "bid_ref": "BID-2027-0042",
  "rfq_ref": "BID-2027-0042",
  "rfq_external_id": "5b0e3c1a-0000-4000-8000-000000000042",
  "client_id": "…",
  "client_name": "Example Foods",
  "client_external_id": "c1f0…",
  "project_name": "Coffee habits in Northern Europe",
  "project_description": null,
  "awarded_contract_value": "24500.00",
  "currency": "EUR",
  "project_start_date": "2027-01-15",
  "expected_completion_date": "2027-02-28",
  "project_owner": {
    "sampbidx_user_id": "…",
    "name": "Rita Example",
    "email": "rita@example.com"
  },
  "project_location": "DE, SE",
  "category": "quantitative",
  "industry": "Food and beverages",
  "countries": [
    {
      "country": "DE",
      "spec": {
        "sample": 500
      }
    }
  ],
  "documents": [
    {
      "type": "contract",
      "url": "https://…"
    }
  ],
  "quotation_url": "https://bidx.example.com/bids/8cf77b18-…"
}
```

**Answer 201** (`project_id` is required)

```json
{
  "project_id": "TRK-1042",
  "project_code": "P-27-042",
  "project_url": "https://app.samptrek.example/projects/TRK-1042"
}
```

`rfq_external_id` is the request in SampForce, so Bid ID, SampForce request and SampTrek project stay connected.

**One project** (lists, single project and messages)

```json
{
  "project_id": "TRK-1042",
  "project_code": "P-27-042",
  "project_name": "Coffee habits in Northern Europe",
  "client_name": "Example Foods",
  "sampbidx_bid_id": "8cf77b18-5d0e-4c1c-9b8e-0f3a6a1d2c44",
  "bid_ref": "BID-2027-0042",
  "project_manager": {
    "name": "Mei Example"
  },
  "created_at": "2027-01-11T09:30:00Z",
  "start_date": "2027-01-15",
  "expected_completion_date": "2027-02-28",
  "actual_completion_date": null,
  "status": "in_progress",
  "completion_percent": 45,
  "closure_date": null,
  "project_url": "https://app.samptrek.example/projects/TRK-1042",
  "updated_at": "2027-01-20T10:15:00Z"
}
```

## 8. Field mapping

| SampTrek field | Needed | Shown in SampBidx as |
|---|---|---|
| `project_id` | Required | Key of the project, never changes |
| `project_code` or `project_number` | Recommended | Project ID |
| `project_name` | Required | Project |
| `client_name` | Recommended | Client |
| `sampbidx_bid_id`, `bid_ref` | Required for handed-over projects | Bid |
| `project_manager` | Recommended | Project Manager |
| `start_date`, `created_at` | Recommended | Start, and the monthly trend |
| `expected_completion_date` | Recommended | Expected completion, Overdue |
| `actual_completion_date` | Recommended | Completed on, on time or late |
| `status` | Required | Status |
| `completion_percent` | Recommended | Completion |
| `closure_date` | Recommended | Closed, closure figures |
| `project_url` | Recommended, https only | View in SampTrek |
| `updated_at` | Required | Order of changes |

| Status you may send | Group in the PM Dashboard |
|---|---|
| `new`, `created`, `not_started`, `planned` | Newly created |
| `in_progress`, `fieldwork`, `active` | In progress |
| `on_hold`, `paused`, `suspended` | On hold |
| `awaiting_client`, `pending_approval`, `blocked` | Awaiting action |
| `completed`, `delivered` | Completed |
| `closed`, or a `closure_date` | Closed |
| `cancelled`, `terminated` | Cancelled |

Any other word counts as In progress. Please send your complete list. A field you leave out keeps its value, a date sent as `null` is cleared.

## 9. Database references

| SampTrek | SampBidx table and column |
|---|---|
| `project_id` | `ProjectTracking.externalId`, `externalKey`, unique within an organisation |
| `project_code` | `ProjectTracking.externalRef` |
| `sampbidx_bid_id` | `ProjectTracking.bidId`, one project for each bid |
| `rfq_external_id` | `Rfq.externalId` (the SampForce request) |

Please store `sampbidx_bid_id` with a unique index, together with `bid_ref`.

## 10. Synchronization frequency

| What | When |
|---|---|
| Won bid to SampTrek | At once after winning, or when a person presses Transfer |
| Changes from SampTrek | Within seconds, by signed message |
| Safety reading of changes | Every 5 minutes to 24 hours, chosen by the Super Admin, or Sync now |

If the connection is lost, the PM Dashboard keeps the last state and shows the time of the last successful synchronization.

## 11. Error handling

| Status | Use it for | What SampBidx does |
|---|---|---|
| 400 or 422 | Wrong data | Shows your `message` on the bid's transfer and waits for a person |
| 401, 403 | Wrong or expired credential | Shows Connection expired or Connection error |
| 409 | The bid already has a project | Shows the message. Better: answer 200 with the existing project |
| 429 | Too many calls | Waits for `Retry-After` |
| 5xx | Temporary | Tries again |

```json
{
  "error": {
    "code": "invalid_since",
    "message": "since must be an ISO 8601 time",
    "request_id": "req_7f3a"
  }
}
```

## 12. Retry mechanism

SampBidx waits 15 seconds for an answer. After 429 it waits as long as `Retry-After` says (at most 30 seconds) and tries once more. After a temporary failure it tries again after 2, 4, 8, 16, 32, 64 and 128 minutes, eight tries in all. After that the entry stays under Integration Logs & Error Monitoring, where a person can press Retry. A refusal such as 400 or 403 is not repeated by itself.

## 13. Duplicate prevention

- SampBidx sends the same `Idempotency-Key` for every try of the same bid. SampTrek must answer a repeated key with the first project and must not create a second one, also when its first answer was lost.
- A bid that has a project is refused a second transfer in SampBidx.
- A project is recognised by `project_id`. An older `updated_at` never replaces a newer state.
- If two projects name the same bid, the first keeps the link and the second is noted in the log.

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
| 1 | Connect with a wrong and then the right credential | Clear refusal, then Connected |
| 2 | Win an approved bid | One project, linked both ways |
| 3 | Win a bid without an approval | Nothing is sent until a person presses Transfer |
| 4 | Create the project but drop the answer | The repeat returns the same project |
| 5 | Change status, progress and dates | The PM Dashboard follows |
| 6 | Send an older message after a newer one | The newer state stays |
| 7 | Put a project on hold, close another | On hold and Closed count them |
| 8 | Expected completion in the past | Overdue counts it |
| 9 | Wrong signature, message 10 minutes old | 403, nothing changes |
| 10 | Switch SampTrek off for 10 minutes | Old state with its time, then it catches up |
| 11 | Credential of another organisation | No foreign project appears |

## 16. Go-live checklist

**SampTrek team**

- [ ] Test address and test key delivered to the Super Admin
- [ ] Items marked "to build" are live in the test environment
- [ ] All tests of part 15 passed together, with dates and names noted
- [ ] Production address and key delivered, test key withdrawn
- [ ] Named contact for technical questions

**SampBidx side**

- [ ] Connection test passed, card shows Connected
- [ ] Signing secret created and stored by the SampTrek team
- [ ] First synchronization or first submission checked against the source
- [ ] Integration Logs & Error Monitoring shows no open failure after one day
- [ ] SampTrek status list compared with part 8
