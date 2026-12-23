# 0001. Onboarding Hub

- Status: accepted (Kunal, 23 December 2026: "Build, and upgrade the current section")
- Scope: `client_onboarding`, `vendor_onboarding`, `onboarding_connections`

## Context

Organisations collect new clients and vendors with their own forms, such as the Frequent Research onboarding portal. SampBidX already had an onboarding section with its own form, a share link and a small signed API. It kept only the fields it knew, and approval created the company at once. The Hub has to receive finished submissions from any form, keep every answer and document, and let a team review them before anything reaches the directory.

## Decisions

1. **The existing section becomes the Hub.** There is one list, not two. The migration converts old records; the own form, share links and the old signed API keep working and feed the Hub. `/onboarding/<id>` still opens the record.
2. **One table per concept, with a `kind`.** Clients and vendors share `OnboardingSubmission`, `OnboardingIntegration`, `OnboardingDelivery`, `OnboardingDocument`, `OnboardingNote` and `OnboardingActivity`. Every query filters by organisation and kind, and `HubService.where` is the only place that builds the record filter.
3. **Log first, then store.** A delivery is written, encrypted, before it is processed. If storing fails the sender gets 202, the delivery stays `FAILED`, and the API retries it. The payload is removed once stored, and is never kept for refused deliveries.
4. **Idempotency by form reference.** A PostgreSQL advisory lock per organisation, kind and reference makes simultaneous repeats safe. Same content answers `duplicate`; changed content updates the record. Fields a person edited keep the person's value, and the form's value stays visible beside it.
5. **Originals are never changed.** The payload's answers, the form's own profile values and unmapped answers are stored with AES-256-GCM. Tax and bank fields are also encrypted and masked below full access.
6. **Permissions.** View = view, edit = work, full = approve, reject and add. Adding also needs edit access to Clients or Vendors. Forms, secrets, imports and logs need the separate `onboarding_connections` feature at full level, and are never available to Bid Executives. Executives see only what is assigned to them.
7. **Add to Clients or Vendors goes through `CompaniesService`**, the same code as the Clients page. An atomic update from `APPROVED` to `ADDED` in the same transaction makes a second add answer 409, and a refused company puts the record back to `APPROVED`. An existing company with the same website, name or tax number is linked and not overwritten. Vendors go to the existing company list with type `VENDOR`, or `BOTH`.
8. **No new worker.** Retries, pulls and follow-up reminders use the API's timer, as other modules do.
9. **Outbound pull.** https only. The address is checked when it is saved and again at connection time, on the resolved IP, so a name that changes to an internal address is refused. Redirects are refused; the time limit is 30 seconds.
10. **Files.** 15 MB each, 75 MB per submission and 110 MB per request, on onboarding routes only. The type is decided by content. Files are served by a dedicated route with a sandboxing CSP, and each download is audited.

## Consequences

- There is **no virus scanner**. Files are checked by type only.
- Files are stored in PostgreSQL like all other SampBidX attachments, so large volumes grow the database and its backups.
- The reverse proxy must allow 115 MB on the onboarding routes. `docker/nginx/conf.d/sampbidx.conf` does; another proxy in front of it needs the same setting.
- Adding is final. A wrongly added company is archived in the directory.
- The API timer assumes one API process at a time does the background work; delivery claims are atomic, so a second process does not store twice.
