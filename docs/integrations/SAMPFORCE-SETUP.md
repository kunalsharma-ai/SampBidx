# Connecting SampBidX to SampForce

`SAMPFORCE-API-FOR-SAMPBIDX.md` in this folder is the API the SampForce team published for SampBidX.
This page says how SampBidX uses it and how a Super Admin connects. The older Word spec
(`SampBidX-SAMPFORCE-Integration-Spec.docx`) was our proposal before that API existed; where the two differ,
the SampForce API wins and SampBidX follows it.

## What SampBidX does with the API

| API feature | SampBidX behaviour |
|---|---|
| Paths under `/api/v1/sampbidx/` | Default endpoints. Connections saved with the older default paths are moved to the new ones automatically; custom paths are left alone. |
| Bearer key (`sbxk_…`) | Default authentication is Bearer. X-API-Key also works. The key is encrypted at rest and never shown again. |
| `GET /health` | Test connection passes only when the answer says `status: "ok"` and `service: "SampForce"`. Anything else stays Not connected, with the reason. Sandbox flag, organisation, key name and prefix and API version are stored and shown on the Overview tab. |
| Sandbox key | Shown as a "Sandbox, test data only" badge, so nobody mistakes sample data for live data. |
| `updated_since` + cursor pagination | Sync follows `next_cursor` until `has_more` is false, with the same `updated_since` on every page (safety stop at 500 pages). |
| Create-or-update POSTs + `Idempotency-Key` | Every send carries a key derived from the record and its content, so a retry or a resend of unchanged data is replayed by SampForce and changes nothing twice. "Replayed, no change" is shown after the send. |
| `kept` / `filled` / `matched_by` | Shown after each client or profile send, and a `KEPT` entry is written to the integration log. |
| `client_id` / `rfq_id` null on bids | Shown as a warning, and logged, so the user sends the client first. |
| Signed webhooks + `sampforce.ping` | Signatures are verified with the stored webhook secret; ping is logged and acknowledged. |
| 429 + `Retry-After` | SampBidX waits (up to 30 seconds) and retries once with the same key. Rate-limit headers are written to the log. |
| Error body `{"error":{code,message,requestId,details}}` | Turned into one readable line with the request id, so SampForce support can find it. |

## Clients

Each kind of record (RFQs, clients, profiles) keeps its own starting point for `updated_since`, so a failure in one does
not skip records of another. How clients are recognised, filled and never overwritten is described in `../CLIENTS.md`.
The published API shares only some clients (won clients, RFQ senders, companies that came from SampBidX). The request to
the SampForce team for the full client list is `SAMPFORCE-CLIENTS-MASTER-PROMPT.md`.

## Steps for a Super Admin

1. Ask the client's SampForce admin for the base URL and a **sandbox** key (Integrations > SampBidx in SampForce).
2. In SampBidX: Integrations > SAMPFORCE > Configuration. Enter the base URL, choose Bearer, paste the key, save.
   The base URL can be the bare server address (`https://sampforce.example`) or the address ending in
   `/api/v1/sampbidx`, as the SampForce screen shows it. SampBidX joins it with the endpoint paths without
   doubling `/api/v1/sampbidx`, and keeps any hosting prefix such as `https://host/crm`.
3. Run **Test connection**. It must show Connected and the Sandbox badge.
4. Actions > **Sync now**. The sandbox has 3 clients, 3 profiles and 3 RFQs; one RFQ is flagged as a duplicate.
5. Send one client and one approved quotation. The sandbox answers without storing anything.
6. Swap in the production key, test again, sync, and compare the two logs.
7. Paste the webhook URL and secret from Configuration into SampForce if they want push notifications.

Until step 3 passes, SAMPFORCE shows "Not connected". SampBidX never shows it as connected without a real, successful test.
