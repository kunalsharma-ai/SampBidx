# SampForce API for SampBidX

Answer to "SampBidX and SAMPFORCE integration specification" v1.0 (16 December 2026). Everything below is built and
tested in SampForce (ADR 0171). The connection SampForce already makes to SampBidX (sending RFQs, RFQ emails, clients
and deals to SampBidX's `/v1/...` API, ADR 0061/0137) is unchanged and keeps working beside this.

## 1. Your 12 items

| # | Item | SampForce's answer |
|---|------|--------------------|
| 1 | Base URL | The client's SampForce address, for example `https://crm.example.com`. Each client's Super Workspace admin sees it on **Integrations > SampBidx > SampBidX connects to SampForce** and copies it. HTTPS. |
| 2 | Authentication | Bearer token: `Authorization: Bearer sbxk_…`. `X-API-Key: sbxk_…` also works. One key per SampBidX client organisation, made by that client in SampForce and shown once. It only ever sees that organisation's data. |
| 3 | Sandbox | The same screen makes a **sandbox key**. It reads fixed sample data (3 clients, 3 RFQs, one of them a duplicate by title and client) and answers every POST as the real API would, without storing anything. Same base URL and paths. |
| 4 | Health endpoint | `GET /api/v1/sampbidx/health` → `200 {"status":"ok","service":"SampForce","api_version":"1.0","organisation":{"id","name"},"sandbox":false,"key":{"name","prefix"},"server_time"}`. A wrong or revoked key gets 401. |
| 5 | Endpoint paths | Please change your defaults to the paths in section 2 (they all start `/api/v1/sampbidx/`). SampForce's own `/api/v1/rfqs` and `/api/v1/health` already exist for its web app. |
| 6 | Rate limits | 120 requests a minute per key. Beyond that: `429` with `Retry-After: <seconds>`. Every answer has `X-RateLimit-Limit` and `X-RateLimit-Remaining`. |
| 7 | Pagination | Cursor. Lists answer `{"data":[…],"next_cursor":"…"|null,"has_more":true|false}`, oldest change first. Default page 500, `limit` up to 1000. Pass `cursor=<next_cursor>` with the same `updated_since` until `has_more` is false. **Please follow `next_cursor`**: a first sync can be bigger than one page. |
| 8 | Error format | `{"error":{"code":"VALIDATION_FAILED","message":"The request contains invalid fields.","requestId":"…","details":[{"path":"type","message":"type must be CLIENT, VENDOR or BOTH."}]}}`. `message` is written for administrators; `code` is stable for machines. |
| 9 | Outbound IP addresses | Webhooks come from the SampForce server's own address. Kunal will confirm it. |
| 10 | Technical contact | Kunal will name the engineer and escalation contact. |
| 11 | Change filter | `updated_since=<ISO 8601 UTC>` on every list. `1970-01-01T00:00:00Z` returns everything the key may see. A company that got its first RFQ since then counts as changed. |
| 12 | Record IDs | Every RFQ, client and company profile `id` is SampForce's stable UUID. It never changes and is never reused. A client and its company profile share the same id. |

## 2. Endpoints

| Purpose | Method | Path |
|---------|--------|------|
| Health check (Test connection) | GET | `/api/v1/sampbidx/health` |
| RFQs changed since | GET | `/api/v1/sampbidx/rfqs?updated_since={since}` |
| Clients changed since | GET | `/api/v1/sampbidx/clients?updated_since={since}` |
| Company profiles changed since | GET | `/api/v1/sampbidx/company-profiles?updated_since={since}` |
| Create or update a client | POST | `/api/v1/sampbidx/clients` |
| Create or update a company profile | POST | `/api/v1/sampbidx/company-profiles` |
| Send bid information | POST | `/api/v1/sampbidx/bids` |
| Send a quotation document | POST | `/api/v1/sampbidx/documents` |

Each call takes well under your 15-second timeout. Redirects are never used.

### Which records a key sees

Only the organisation's RFQs, and only companies that are **won clients**, **have sent an RFQ**, or **came from
SampBidX**. Other leads in SampForce are never shared.

### RFQ object (3.1)

Fields as in your spec. Notes:

- `title` = SampForce project name; `reference_number` = SampForce RFQ number (`RFQ-0042`).
- `client` is always an object `{id, name}`; `client_id` and `client_name` are filled too.
- `countries` are ISO alpha-2 codes taken from the RFQ's market and each country line.
- `scope_of_work` is one line per country and target group, for example `DE · Oncologists · 10 completes · LOI 45 min`.
- `service_category` is `QUANTITATIVE · CAWI` style. `status` is SampForce's RFQ status (`RECEIVED`, `PRICING`,
  `QUOTATION_SUBMITTED`, `WON`...), for reference.
- `estimated_budget` is always `null` (SampForce keeps no client budget). `priority` is not sent (SampForce has none),
  so you will use NORMAL. `required_documents` is empty.
- `attachments`: `{name, url, content_type, size_bytes, expires_at}`. The `url` opens without signing in for 7 days.
  A later sync gives a fresh link.

### Client (3.2) and company profile (3.3)

Fields as in your spec, plus `code` (SampForce's lead number) and `relationship` (`WON`, `RFQ`, `SAMPBIDX`).
`gstin`, `pan`, `tax_id` and `registration_number` are filled when the company has them under More details.
`contact_person`, `email`, `phone` and `designation` are the person on the company's latest RFQ, or else its first
employee. A profile's `documents` are the company's files that belong to no RFQ (signed links as above).
`portfolio` is empty for now.

## 3. What you send (section 4)

All four POSTs are create-or-update and honour `Idempotency-Key`: the same key on a retry gets the first answer again
(header `Idempotent-Replayed: true`) and changes nothing twice. Reusing a key for a different path is refused with
`400 IDEMPOTENCY_KEY_REUSED`.

### Clients and company profiles

The body is your spec's. SampForce finds the company in this order: `external_id` (the id it gave you), an earlier
`sampbidx_id`, a company SampForce itself sent you before, the same name, the same website. If none matches, the
company is created.

**SampForce never overwrites a value it already has.** Your values fill empty fields only. Each value that differs
comes back under `kept`, so you can show it:

```json
{
  "id": "6f1c…",
  "created": false,
  "matched_by": "NAME",
  "filled": ["industry"],
  "kept": [{ "field": "website", "sampforce": "https://acmepanels.example", "sampbidx": "https://other.example" }],
  "contacts_added": 1
}
```

Store `id` as the external id. Contacts SampForce does not have yet (matched by email, then by name) are added to the
company.

### Bids and quotations

Kept in SampForce exactly as sent and shown on the SampBidx settings page. A bid is linked to the company
(`client.external_id`, else `client.sampbidx_id`) and the RFQ (`rfq.external_id`). The same `sampbidx_bid_id` sent
again updates the bid. A quotation with the same `url` (or `approved_at`) updates the earlier one. A bid never changes
an RFQ's status, a deal or revenue in SampForce. Answer:

```json
{ "id": "…", "created": true, "client_id": "…" , "rfq_id": "…", "quotation_id": "…" }
```

`client_id` and `rfq_id` are `null` when nothing matched; the bid is kept anyway.

## 4. Webhooks to you (section 5)

As in your spec: `POST` to the URL you show, body `{"event","data"}`, headers `X-Samp-Timestamp`, `X-Samp-Event-Id`,
`X-Samp-Signature: sha256=<HMAC-SHA256(secret, "<timestamp>.<raw body>")>`, exact bytes signed.

- Asked for, not published yet: `activity.upserted` and the user number in `sales_rep` (see specs/SampForce-Integration-Specification.md).
- Events: `rfq.created`, `rfq.updated`, `client.upserted`, `company_profile.upserted` (only for companies with profile
  content). `data` is the same object as the lists return.
- They are sent within about 10 seconds of a change. Webhooks start from the moment the client switches them on;
  older records come with your first full sync.
- A change you made through the API is not sent back to you.
- 5xx, 429 and timeouts are retried after 1, 5, 15 and 60 minutes with the same event id. 400, 403 and 404 are not
  retried by themselves; the client's admin sees the reason and can send again (same event id).
- The admin's **Send a test** posts `{"event":"sampforce.ping",…}`. Please keep answering `200 {"ignored":true}`.

## 5. Logs

SampForce logs every call you make and every webhook it sends (time, call, status, duration, record count, error,
your `Idempotency-Key` or the event id) and keeps them 90 days. The client's admin sees them on the same screen.

## 6. Go-live checklist (your section 8)

1. Client admin in SampForce: Integrations > SampBidx > **Make a key for SampBidX** with **Sandbox key** ticked.
   Shares base URL + key with you securely.
2. In SampBidX: enter them, change the paths to section 2, **Test connection** → Connected (`"sandbox": true`).
3. **Sync now** against the sandbox: 3 clients, 3 company profiles, 3 RFQs (`RFQ-SBX-0003` duplicates
   `RFQ-SBX-0001` by title and client).
4. Client admin pastes your webhook URL + secret in SampForce, ticks **Send live updates**, presses **Send a test**.
5. Send one client and one approved quotation from SampBidX; the sandbox answers with stable ids and stores nothing.
6. Client admin makes a normal (production) key; swap it in, test again, sync, and check both logs match.
7. Revoke the sandbox key when done.
