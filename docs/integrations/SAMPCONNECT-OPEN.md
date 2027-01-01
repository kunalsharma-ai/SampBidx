# Opening SampBidx from SampConnect with one click

A person signed in to SampConnect clicks SampBidx under **My applications** and lands in their own SampBidx account. There is nothing to set up: it uses the connection code the Console Admin already pasted ([SAMPCONNECT-SETUP.md](SAMPCONNECT-SETUP.md)). The login page stays as it is.

## The way in

1. SampConnect's page sends a form `POST /sampconnect/open` with a one-time `code`.
2. SampBidx compares the `Origin` header with SampConnect's web address (`webUrl` of `GET /v1/partner/me`) and exchanges the code on the server: `POST /v1/partner/open/exchange`, once, at most 10 seconds.
3. It finds the account by `externalOrgId` and `externalUserId` only. The e-mail is only written to the audit log. No account is ever created.
4. The result waits 60 seconds in `SampConnectOpening`. The browser gets a single-use reference in the cookie `sbx_sc_open` and goes to `GET /sampconnect/open/finish`, where its own session cookie is sent along.
5. The normal session starts (method `sampconnect`, 12 hours, in the list of devices) and the home page opens.

| Situation | What happens |
|---|---|
| The same person is signed in | Their session stays |
| Somebody else is signed in | A question. Only Yes ends the old session and starts the new one. It waits 60 seconds |
| Two-step verification is on here, `twoStep` is false | SampBidx asks for its own code |
| `twoStep` is true | No second code |
| The organisation's subscription has ended | As after any sign-in: the person sees the renewal page |

An account belongs to exactly one organisation in SampBidx, so "the same person in another company" cannot happen. An ID from another company is refused.

## Who is refused

| Message | Reasons in the audit log |
|---|---|
| This link has expired. Go back to SampConnect and click the app again. | `code_refused`, `no_code`, `wrong_origin`, `reference_expired`, `signed_in_person_changed` |
| Your account here is not active. Ask your admin. | `person_inactive`, `not_activated` (invitation not used yet), `company_inactive` |
| We couldn't find your account here. Ask your admin to add you. | `company_not_found`, `person_not_found`, `console_account` |
| Couldn't check your sign-in. Try again, or sign in here. | `sampconnect_not_available`, `exchange_failed`, `unreadable_answer`, or more than 30 failed attempts in 10 minutes from one address |

The audit log has `sampconnect.opened`, `sampconnect.open_refused` and `sampconnect.open_declined` with person, company, time and reason. The code and the key are never written down.

## Telling SampConnect

SampBidx sends its address (`WEB_ORIGIN` + `/sampconnect/open`) with `PUT /v1/partner/me/open` when the connection is saved or tested and within seconds after the server starts. An older SampConnect answers 404: SampBidx notes it in the server log and asks again every hour. The chat does not depend on it.

## Running it

- Migration `20270125090000_sampconnect_opening` (one small table), rollback in `apps/api/prisma/rollback`.
- `WEB_ORIGIN` must be the public https address. The cookie needs https.
- The gateway sends both addresses straight to the API (`docker/nginx/conf.d/sampbidx.conf`), so update the gateway image too. With an older gateway the web server passes them on, but the log may show the gateway's address instead of the person's.
- SampConnect's page must not use the referrer policy `no-referrer` or `same-origin`: browsers then send `Origin: null`, which is refused.

Code: `apps/api/src/sampconnect/open.controller.ts`, `open.service.ts`; page `apps/web/app/sampconnect/page.tsx`; tests `apps/api/test/sampconnect-open.e2e.test.ts`.
