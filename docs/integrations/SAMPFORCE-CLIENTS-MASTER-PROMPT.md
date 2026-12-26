# SampForce master prompt: client sharing with SampBidX

SampForce holds our clients, and SampBidX needs them for every bid. This prompt asks the SampForce team to share the full client list safely, so that nobody types a client twice.

## Your mission

You are the SampForce development team. Build a secure client sharing service, so that a client added or changed in SampForce appears in SampBidX by itself, complete and only once.

The result people should notice: a bid manager opens SampBidX, and the client is already there with the right contact, country and payment terms.

**Ground rules**

1. **Audit first.** An earlier SampForce document describes an API under `/api/v1/sampbidx`. SampBidX has never tested it against a live SampForce. Check what really exists in your code, and report each part as working, partly built or missing before you write anything.
2. **Reuse what works.** Extend existing screens, permissions and tables. Do not build a second client module.
3. **Break nothing.** Existing clients, keys and integrations keep working. Every database change has a rollback.
4. **Show the truth.** A connection is "Connected" only after a real, authenticated call has succeeded. No sample numbers in production.
5. **Ask when it matters.** If a business rule is unclear, ask the product owner instead of guessing.

**Order of work**

1. Audit report and list of gaps
2. Client selection and the client API
3. Admin screen with keys, test and log
4. Signed messages on every change
5. Sandbox, tests and handover

## Who builds what

| SampForce builds | SampBidX has built, and waits for a sandbox key |
| --- | --- |
| Client selection: an admin decides what is shared | One client list, also fed by files and the client form |
| Client API and keys: pages, and changes since a time | Reading and matching: recognises known clients |
| Signed messages on every change | Message check: verifies each signature |

SampBidX asks regularly for changes, and SampForce reports each change at once. If a message is lost, the next regular read brings the client anyway.

## What to build in SampForce

### 1. Let the admin choose which clients are shared

The earlier document shares only won clients, companies that sent an RFQ, and companies that came from SampBidX. SampBidX needs the client list itself.

- Add the setting **Clients shared with SampBidX** with three choices: all active clients (default), clients with chosen tags or owners, or only won clients.
- Show how many clients the choice covers before it is saved.
- Never share raw leads, private notes, deal values or call logs.
- When a client enters the selection later, send it like a changed client.

### 2. Client API

Base path `/api/v1/sampbidx`, JSON over HTTPS, header `Authorization: Bearer <key>`.

| Call | Purpose |
| --- | --- |
| `GET /health` | Proves the key works. Answers `status: "ok"`, `service: "SampForce"`, the organisation name and whether it is a sandbox |
| `GET /clients` | The client list, page by page |
| `GET /clients?updated_since=<ISO time>` | Only clients changed since that time, including changed contacts and archived or merged clients |
| `GET /company-profiles` | Longer profile details, with the same paging |
| `POST /clients` | Creates or completes a client sent from SampBidX |

Rules for lists:

- Answer with `data`, `next_cursor` and `has_more`. Send 500 records per page by default and 1,000 at most.
- Sort by change time, then by id, so that no record is skipped or repeated while people work.
- A change to a contact also changes the client's `updated_at`.
- Over the limit of 120 calls a minute, answer `429` with `Retry-After`.

Rules for `POST /clients`:

- Read the `Idempotency-Key` header. The same key and content must never create a second client.
- Look for an existing client by website, tax ID, registration number and name before creating one.
- Fill empty fields only. List what you left alone in `kept`, what you added in `filled`, and return the SampForce `id`.

Every error uses one shape: `{"error":{"code":"…","message":"…","requestId":"…"}}`.

### 3. Messages on every change

Send `client.upserted` when a shared client is created, changed, archived or merged. Send `company_profile.upserted` for profile changes and `sampforce.ping` from the test button.

- The address and the secret come from SampBidX, under Integrations, SampForce, Configuration.
- Body: `{"event":"client.upserted","data":{ the client record }}`.
- Headers: `X-Samp-Timestamp` (Unix seconds), `X-Samp-Event-Id` (unique, the same on every retry) and `X-Samp-Signature`.
- Signature: `sha256=` plus the hex HMAC-SHA256 of `<timestamp>.<raw body>`, made with the secret.
- SampBidX refuses messages older than 5 minutes, so make a new timestamp and signature for each retry.
- Retry after 1, 5, 15 and 60 minutes. Then show the message as failed, with a button to send it again.

### 4. Integrations screen: SampBidX

Give the admin one clear, attractive screen that works on a phone and in dark mode:

- **Status card:** Not connected, Sandbox or Connected, with the time of the last successful call.
- **Keys:** create, name, replace and revoke. A key is shown once.
- **Clients shared:** the setting from part 1, with its live count.
- **Messages:** address, secret and a **Send test message** button.
- **Activity:** time, direction, client, result and a readable reason for each failure.
- **On each client:** a small "Shared with SampBidX" label with the last time it was sent or read.

## The client record

Only `id` and `name` are required. Leave a field empty when SampForce does not know it, and never send placeholders such as "N/A".

| Field | Meaning |
| --- | --- |
| `id` | Permanent SampForce id. It never changes and is never used again |
| `name` | Company name, up to 200 characters |
| `website` | Best way to recognise a company, so send it whenever it is known |
| `industry`, `business_category`, `company_type`, `company_size` | Company details as plain text |
| `country`, `state`, `city`, `time_zone` | Place. Country as a name or a two-letter code, time zone such as `Asia/Kolkata` |
| `address`, `billing_address` | Full addresses |
| `tax_id`, `registration_number`, `gstin`, `pan` | Official numbers |
| `currency`, `payment_terms` | Three-letter currency such as `USD`, and terms such as `Net 30` |
| `contacts` | List of `name`, `email`, `phone`, `designation`, `department`. Put the main contact first |
| `code`, `relationship`, `owner` | SampForce client code, relationship, and the owner's `name` and `email` |
| `archived` | `true` when the client is archived in SampForce |
| `merged_ids` | Old ids that were merged into this client |
| `updated_at` | Time of the last change, in UTC |

Example with invented data:

```json
{
  "data": [
    {
      "id": "sf_10482",
      "name": "Bluepeak Retail Group",
      "website": "https://bluepeak.example",
      "industry": "Retail",
      "company_size": "201-500 Employees",
      "country": "United States",
      "state": "Texas",
      "city": "Austin",
      "time_zone": "America/Chicago",
      "currency": "USD",
      "payment_terms": "Net 30",
      "tax_id": null,
      "contacts": [
        {
          "name": "Maya Torres",
          "email": "maya@bluepeak.example",
          "phone": "+1 512 555 0142",
          "designation": "Insights Manager",
          "department": "Research"
        }
      ],
      "owner": { "name": "Nadia Verma", "email": "nadia@sales.example" },
      "archived": false,
      "merged_ids": [],
      "updated_at": "2026-12-26T09:30:00Z"
    }
  ],
  "next_cursor": null,
  "has_more": false
}
```

### What SampBidX does with it

This side is built and tested against a simulated SampForce. It still needs a real sandbox key.

- It recognises a client by SampForce id, then website, tax ID, registration number and name.
- It fills empty fields and follows later changes to values that came from SampForce.
- It never replaces a value a person typed in SampBidX. It shows the SampForce value beside it, and a person decides.
- It never empties a field because SampForce sent nothing.
- It shows an archived client as archived in SampForce, and does not archive it by itself.

## Security

- Store keys as hashes and message secrets encrypted. Never write either to a log.
- Tie each key to one organisation. A key must never read another organisation's clients, even with a guessed id.
- Give keys only the rights they need: read clients, write clients, or both.
- Allow only admins to manage keys and the client selection, and record who changed what.
- Accept HTTPS only. Block private network addresses as message targets.

## Done means

- [ ] The audit report lists what existed, what was extended and what is new
- [ ] A wrong or revoked key gets `401`, and a valid key passes `GET /health`
- [ ] 2,500 test clients arrive over several pages, each exactly once
- [ ] A changed contact appears in the next `updated_since` call
- [ ] The same `POST /clients` sent twice creates one client
- [ ] An archived client and a merged client are sent with `archived` and `merged_ids`
- [ ] SampBidX accepts a signed test message and refuses one with a wrong signature
- [ ] A failed message is retried, shown in the activity list and can be sent again
- [ ] A key of organisation A cannot see any client of organisation B
- [ ] The screen works on phone and desktop, in light and dark mode
- [ ] All existing SampForce tests still pass

## Hand back to SampBidX

1. The audit report and the updated API document
2. The base address, and a **sandbox key** sent through a safe channel, never by chat or in code
3. A sandbox with at least 25 invented clients, including one archived, one merged and two that look alike
4. The name of one person for the joint test

The joint test runs in the sandbox first. The production key follows only when every point above is ticked.
