# SAMPTREK and SampBidX: PM Dashboard integration

Technical document for the SAMPTREK engineering team. Version 2.0, 26 December 2026. It extends the integration specification 1.0 of 16 December 2026, which stays valid for sending won bids and for payment updates.

SampBidX has a new PM Dashboard that shows the status of projects run in SAMPTREK. The SampBidX side is built and was tested against a simulated SAMPTREK that answers exactly as this document describes. It has not been tested against the real SAMPTREK. **The SAMPTREK endpoints below are proposals: we do not assume that any of them exists today.** Where your API differs, tell us. Paths can be changed in SampBidX by configuration, field names cannot, so differing names need a mapping on one side.

## 1. Who builds what

| Part | SAMPTREK must develop | SampBidX has implemented |
| --- | --- | --- |
| Sign-in | A token endpoint for OAuth 2.0 client credentials, or an API key or bearer token | All of these methods, encrypted storage, token renewal |
| Health | An authenticated health endpoint | The Test connection button and an honest status |
| Reading projects | List all projects, list changed projects, read one project, optional status summary | First sync, scheduled sync, manual sync, paging, retry |
| Real time | Signed messages when a project is created or changes | The receiving address, signature check, protection against duplicates and late messages |
| Linking | Store the SampBidX bid ID on the project and return it | Matching projects to bids, and a manual link for the rest |
| Display | A web address for each project, if people should open it in SAMPTREK | The PM Dashboard: figures, table, filters, charts, export |
| Rights | Limit each credential to one client organisation, read-only | Roles, record access, audit trail |

**SampBidX only reads projects.** Nobody can change a project, its status or its dates from the PM Dashboard. The only write call is the existing creation of a project from a won bid (specification 1.0), which each client can switch off.

**Please do not send** internal project tasks, detailed budgets, timesheets, employee activity or project documents. SampBidX does not store or show fields that are not listed in section 5.

## 2. Architecture

![Data flow between SampBidX and SAMPTREK](samptrek-architecture.png)

| Flow | Direction | When |
| --- | --- | --- |
| A. Won bid becomes a project | SampBidX to SAMPTREK | A bid is marked Won or Partially won (specification 1.0) |
| B. First sync | SampBidX reads SAMPTREK | Once, after the connection is set up |
| C. Scheduled sync | SampBidX reads SAMPTREK | Every 15 minutes by default, adjustable from 5 to 1,440 |
| D. Webhooks | SAMPTREK to SampBidX | At once, when something changes |
| E. Manual sync | SampBidX reads SAMPTREK | An authorised person presses Sync now |

Webhooks make the dashboard fast. The scheduled sync makes it correct, because it picks up anything a webhook missed. Please offer both. If webhooks come later, the integration already works with flows B, C and E.

Each client organisation has its own connection: its own base URL, credentials, webhook address and webhook secret.

## 3. Authentication

SampBidX supports four methods. We recommend the first.

| Method | Header sent by SampBidX |
| --- | --- |
| OAuth 2.0 client credentials (recommended) | `Authorization: Bearer <access token>` |
| Bearer token | `Authorization: Bearer <token>` |
| API key | `X-API-Key: <key>` |
| Basic | `Authorization: Basic <base64 of user:password>` |

### 3.1 Token request (OAuth 2.0)

```http
POST /oauth/token HTTP/1.1
Host: api.samptrek.example
Authorization: Basic <base64 of client_id:client_secret>
Content-Type: application/x-www-form-urlencoded

grant_type=client_credentials&scope=projects.read
```

```json
{ "access_token": "eyJhbGciOi...", "token_type": "Bearer", "expires_in": 3600 }
```

SampBidX keeps the token in memory until shortly before it expires. If a call answers 401, SampBidX asks for one new token and repeats the call once. The token endpoint must be on the same host as the API. `scope` is optional and is sent only when the client has entered one.

### 3.2 Headers on every call

| Header | Value |
| --- | --- |
| `Accept` | `application/json` |
| `User-Agent` | `SampBidX-Integration/1.0` |
| `X-Samp-Source` | `sampbidx` |
| `Idempotency-Key` | A UUID. Only matters for creating projects |

## 4. Endpoints SAMPTREK must develop

All paths are proposed defaults, relative to the base URL.

| No. | Method and path | Purpose | Needed |
| --- | --- | --- | --- |
| 1 | `GET /api/v1/integration/health` | Test the connection | Required |
| 2 | `POST /oauth/token` | Access token | Only for OAuth 2.0 |
| 3 | `GET /api/v1/projects` | All projects | Required |
| 4 | `GET /api/v1/projects/updated-since?since=` | Projects changed since a time | Required |
| 5 | `GET /api/v1/projects/{project_id}` | One project | Recommended |
| 6 | `GET /api/v1/projects/status-summary` | Number of projects per status | Optional |
| 7 | `POST /api/v1/projects` | Create a project from a won bid | Specification 1.0 |

SampBidX calls endpoints 1 to 4 and 7 today. Endpoints 5 and 6 are reserved for support checks and for comparing totals; the PM Dashboard does not depend on them.

### 4.1 Health

Checks the credential, not only that the server is up. A 2xx answer with JSON marks the connection as Connected. Anything else shows the reason to the administrator. Specification 1.0 named this path `/api/v1/health`. If you already offer that one, tell us and we enter it instead.

```json
{ "status": "ok", "organisation": "Northwind Insights", "api_version": "1.0" }
```

### 4.2 List all projects

`GET /api/v1/projects?limit=200&cursor=<cursor>`

| Parameter | Meaning |
| --- | --- |
| `limit` | Items per page. SampBidX sends 200. A smaller maximum on your side is fine |
| `cursor` | Left out on the first page, then the `next_cursor` of the page before |

```json
{
  "data": [
    {
      "project_id": "TRK-1042",
      "project_number": "P-27-042",
      "project_name": "Snack usage study 2027",
      "client_name": "Meridian Foods",
      "sampbidx_bid_id": "8cf77b18-5d0e-4c1c-9b8e-0f3a6a1d2c44",
      "bid_ref": "BID-2027-0042",
      "project_manager": { "name": "Mei Chen" },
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
  ],
  "next_cursor": "eyJpZCI6MTA0Mn0",
  "has_more": true
}
```

The last page answers `"next_cursor": null, "has_more": false`. Keep the order stable while paging, for example by project ID, so that no project is skipped. Return only projects of the organisation that the credential belongs to.

### 4.3 List changed projects

`GET /api/v1/projects/updated-since?since=2027-01-20T10:00:00.000Z&limit=200&cursor=<cursor>`

Same answer as 4.2, with the projects whose `updated_at` is at or after `since`. Every change to a field in section 5 must move `updated_at`. SampBidX asks with a small overlap, so the same project may be asked for twice. An empty result is `{ "data": [], "next_cursor": null, "has_more": false }` with status 200.

### 4.4 Read one project

`GET /api/v1/projects/TRK-1042` answers one project object with the fields of 4.2. An unknown ID answers 404.

### 4.5 Status summary

```json
{ "data": [ { "status": "in_progress", "count": 18 }, { "status": "on_hold", "count": 3 } ], "total": 21 }
```

## 5. Field mapping

| SAMPTREK field | Type | Needed | Shown in the PM Dashboard as |
| --- | --- | --- | --- |
| `project_id` | Text | Required | Internal key. It must never change |
| `project_number` or `project_code` | Text | Recommended | Project ID |
| `project_name` | Text | Required | Project name |
| `client_name` | Text | Recommended | Client |
| `sampbidx_bid_id` | Text | Recommended | Bid (link) |
| `bid_ref` | Text | Recommended | Bid ID |
| `project_manager` | Text or `{ "name": … }` | Recommended | Project Manager |
| `created_at` | Date and time | Recommended | Created |
| `start_date` | Date | Recommended | Start |
| `expected_completion_date` | Date | Recommended | Expected completion, Overdue, Approaching deadline |
| `actual_completion_date` | Date or null | Recommended | Actual completion |
| `status` | Text | Required | Status, see 5.1 |
| `completion_percent` | Number 0 to 100 | Recommended | Completion |
| `closure_date` | Date or null | Recommended | Closed |
| `project_url` | https address | Optional | Open in SAMPTREK |
| `updated_at` | Date and time | Required | Last update, and the order of changes |

Rules:

- Dates are `YYYY-MM-DD`. Times are ISO 8601 with a time zone, preferably UTC.
- A field that is left out keeps its stored value. A date sent as `null` is cleared.
- A `project_url` that does not start with `https://` is ignored. SAMPTREK still checks its own sign-in and rights when the page is opened.

### 5.1 Status

SampBidX stores your status text unchanged, shows it in the project details, and groups it for the figures and charts. Capital letters, spaces and underscores make no difference.

| Send for example | Group in the PM Dashboard |
| --- | --- |
| `new`, `created`, `not_started`, `planned` | Newly created. In progress once the completion is above 0 |
| `in_progress`, `fieldwork`, `active` | In progress |
| `on_hold`, `paused`, `suspended` | On hold |
| `awaiting_client`, `pending_approval`, `blocked` | Awaiting action |
| `completed`, `delivered` | Completed |
| `closed`, or any project with a `closure_date` | Closed |
| `cancelled`, `terminated` | Cancelled |

Any other text counts as In progress. Please send us your complete list of statuses so that we can confirm each group. *Overdue* and *Approaching deadline* (7 days) are worked out by SampBidX from the expected completion date of open projects.

## 6. Linking a bid to its project

| Case | What happens |
| --- | --- |
| The project came from a won bid (flow A) | SAMPTREK received `sampbidx_bid_id` and `bid_ref`, stores both and returns them in every answer. The link is automatic |
| The project was created by hand in SAMPTREK | Offer a field for the BID- number, for example BID-2027-0042, and return it as `bid_ref`. The link is automatic |
| No bid is given | The project is stored without a bid. An authorised person can link it in SampBidX |
| Two projects name the same bid | The first keeps the link. The second is stored without a bid and noted in the integration log |

One project belongs to at most one bid, and one bid to at most one project. A link is never moved by a later sync. Members see only the projects of bids they may open. Projects without a bid are visible to authorised managers only.

## 7. Sync workflow

1. **First sync.** SampBidX reads every page of `GET /projects` and stores each project under its `project_id`.
2. **Next syncs.** SampBidX reads `updated-since` from the start of the last complete run, with a small overlap.
3. **No duplicates.** The same `project_id` always updates the same record, also when a webhook and a sync arrive together.
4. **No step back.** A record with an older `updated_at` than the stored one changes nothing.
5. **Partial failure.** One unusable project is logged and the rest continues. The run is marked Partial, and the next run starts from the same point again.
6. **Complete failure.** The next tries follow after 5, 15 and then 60 minutes. The dashboard keeps the last known data and shows when it was last updated.
7. **One at a time.** A second sync of the same organisation cannot start while one is running.
8. **Deleted projects.** SampBidX never deletes a project by itself. Please send the status `cancelled` instead of removing the project.

## 8. Webhooks SAMPTREK must send

`POST https://<sampbidx-host>/api/hooks/samptrek/<organisation>`

The administrator of the client copies the exact address and the secret from SampBidX (Integrations, SAMPTREK). The secret is shown once and can be renewed at any time.

| Event | Send it when | `data` |
| --- | --- | --- |
| `project.created` | A project is created | All fields of section 5 |
| `project.updated` | Any field of section 5 changes | All fields of section 5 |
| `project.status_changed` | Only the status changes (specification 1.0) | `project_id`, `status`, `updated_at` |
| `project.progress_updated` | Only the progress changes (specification 1.0) | `project_id`, `completion_percent`, `updated_at` |
| `project.closed` | The project is closed (specification 1.0) | `project_id`, `closure_date`, `updated_at` |

`project.created` and `project.updated` are enough for the PM Dashboard.

### 8.1 Headers and signature

| Header | Value |
| --- | --- |
| `Content-Type` | `application/json` |
| `X-Samp-Timestamp` | Unix time in seconds. More than 5 minutes off is refused |
| `X-Samp-Event-Id` | A unique ID of the event. Use the same ID when you try again |
| `X-Samp-Signature` | `sha256=` and the hex HMAC-SHA256 of `<timestamp>.<raw body>` with the secret |

```json
{
  "event": "project.updated",
  "data": {
    "project_id": "TRK-1042",
    "project_name": "Snack usage study 2027",
    "bid_ref": "BID-2027-0042",
    "status": "completed",
    "completion_percent": 100,
    "actual_completion_date": "2027-02-26",
    "updated_at": "2027-02-26T16:40:00Z"
  }
}
```

```js
const crypto = require("crypto");
const body = JSON.stringify({ event, data });           // send exactly these bytes
const ts = Math.floor(Date.now() / 1000).toString();
const signature = crypto.createHmac("sha256", SECRET).update(ts + "." + body).digest("hex");
await fetch(WEBHOOK_URL, { method: "POST", body, headers: {
  "Content-Type": "application/json", "X-Samp-Timestamp": ts,
  "X-Samp-Event-Id": eventId, "X-Samp-Signature": "sha256=" + signature } });
```

### 8.2 Answers of SampBidX

| Status | Body or meaning | What SAMPTREK should do |
| --- | --- | --- |
| 200 | `{"ok":true}`. `{"duplicate":true}` is added if the event was already handled, `{"ignored":true}` stands for an unknown event | Nothing |
| 400 | The message is valid but the data cannot be used. The reason is in `message` | Correct the data, then send it again with the same event ID |
| 403 | Signature wrong, or the time is outside 5 minutes | Check the secret and the clock. Do not repeat unchanged |
| 404 | Unknown address, or the integration is switched off | Check the address with the client |
| 5xx or no answer | Temporary problem | Try again after 1, 5, 15 and 60 minutes with the same event ID |

Sign again with a new timestamp for every try. Keep the event ID.

## 9. Error handling on the SAMPTREK side

| Status | Use it for | SampBidX reaction |
| --- | --- | --- |
| 400 or 422 | Wrong parameter | The run fails and the reason is shown |
| 401 | Token expired or wrong | One new token (OAuth 2.0), otherwise the run fails |
| 403 | No right to read projects | The run fails and the administrator is told |
| 404 | Unknown path or project | The run fails |
| 429 | Too many calls, with `Retry-After` in seconds | Waits up to 30 seconds and tries once more |
| 5xx | Temporary problem | Tries again after 5, 15 and 60 minutes |

```json
{ "error": { "code": "invalid_since", "message": "since must be an ISO 8601 time", "request_id": "req_7f3a" } }
```

Each call must answer within 15 seconds. SampBidX does not follow redirects. Sizing guide: a client with 5,000 projects needs 25 calls for the first sync, and normally one call every 15 minutes after that.

## 10. Security

| Topic | SAMPTREK | SampBidX |
| --- | --- | --- |
| Transport | HTTPS, TLS 1.2 or later, publicly trusted certificate | Refuses redirects and private network addresses |
| Credentials | One per client organisation, read-only for projects, can be replaced without downtime | Stored encrypted (AES-256-GCM), never shown again |
| Webhook secret | Kept in a secret store, never in code or logs | Created by SampBidX, shown once, renewable |
| Separation | A credential never returns projects of another organisation | Every record belongs to one organisation |
| Data | Only the fields of section 5 | Everything else is ignored |
| Rights | Own sign-in for the project page | PM Dashboard per role and person, members see projects of their bids only |
| Traceability | Log of calls and webhooks with request IDs | Integration log, sync history, audit log |

Exchange credentials through a secure channel, never in a plain e-mail.

## 11. Test scenarios

Run these together in a sandbox before go-live.

| No. | Test | Expected result |
| --- | --- | --- |
| 1 | Test connection with a right and a wrong secret | Connected, then a clear error |
| 2 | First sync with more projects than one page holds | Every project appears once, the totals agree |
| 3 | Second sync without changes | Nothing new, nothing changed |
| 4 | Change status and progress, then sync | The dashboard shows the new values |
| 5 | Withdraw the token during a sync | SampBidX renews it and the run finishes |
| 6 | Win a bid in SampBidX | A project is created in SAMPTREK and linked to the bid |
| 7 | Create a project with a BID- number by hand | It is linked automatically |
| 8 | Create a project without a bid | It appears under Without a bid |
| 9 | Two projects with the same bid | The second stays without a bid and is logged |
| 10 | Webhook with the right signature | 200, the change is visible at once |
| 11 | Webhook with a wrong signature, or 10 minutes old | 403, nothing changes |
| 12 | Same webhook twice | The second answers `duplicate`, nothing changes |
| 13 | An older webhook after a newer one | The newer values stay |
| 14 | SAMPTREK switched off for 10 minutes | Old data stays visible, the next sync catches up |
| 15 | Expected completion in the past, project open | Shown as overdue |
| 16 | Credential of organisation A | No project of organisation B is returned |

## 12. Go-live checklist

**SAMPTREK team**

- [ ] Sandbox and production base URL
- [ ] Endpoints 1 to 4 of section 4 live in the sandbox
- [ ] Bid ID and BID- number stored on projects and returned
- [ ] Complete list of project statuses sent to SampBidX
- [ ] Webhooks `project.created` and `project.updated`, signed and repeated after errors
- [ ] Rate limits and maximum page size confirmed
- [ ] One read-only credential per client organisation
- [ ] Contact for technical questions and for incidents

**SampBidX team**

- [ ] Status groups confirmed against the list
- [ ] Changed paths entered, if any
- [ ] Version with the PM Dashboard deployed

**Client administrator (Super Admin)**

- [ ] Integrations, SAMPTREK: base URL and credentials entered, Test connection passed
- [ ] Webhook address and secret handed to SAMPTREK through a secure channel
- [ ] First sync run and totals compared with SAMPTREK
- [ ] PM Dashboard access set for Admins and Members

## 13. Questions for the SAMPTREK team

1. Which of the endpoints in section 4 exist already, and under which paths?
2. Which sign-in method do you prefer?
3. Which statuses does a project have?
4. Can a project store the SampBidX bid ID and the BID- number?
5. Can you send webhooks, and from when?
6. Do project pages have a stable web address?
