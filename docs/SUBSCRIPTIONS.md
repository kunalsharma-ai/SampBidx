# Subscription end

What happens when a client's `validUntil` (or trial end) comes near and passes. Everything is decided on the server, by the server's clock.

| Stage | When | Client sees | System does |
| --- | --- | --- | --- |
| Reminder | 30, 15, 7, 3 and 1 days before | Banner with countdown ring | Notification to everyone, e-mail to Super Admins |
| Grace | From the end date, 7 days | Expiry card once, then a banner. Work continues | Notification and e-mail to everyone |
| Locked | After the grace days | Expiry card (fully locked) or a banner (read-only) | API answers 402; account, renewal and support stay open |
| Renewed | New end date saved | "Welcome back!" once | Opens at once, notification and e-mail, closes the renewal request |

- **Rules:** Console > Subscription end > Default rules. Each client can have its own; only the differences are stored (`SubscriptionState.overrides`), so later changes to the defaults still reach that client.
- **Automatic run:** `SubscriptionService` checks every minute. A compare-and-set on the state and one `SubscriptionNotice` per stage and end date stop doubles, also with several API servers. A reminder missed while the server was off is not sent late; only the current one is sent.
- **Lock:** `SubscriptionAccess.locked` is asked on every request by `AuthGuard`, so access never waits for the minute check. Routes marked `@AllowWhenLocked()` stay open.
- **By hand:** Extend, Renew, Unlock, Lock now and Message client. Each one, and each automatic step, is in the audit log.
- **Renew button:** there is no online payment. It sends a request to the Console Admin, and a line to the support chat, whose Renew starts the next period.
- **Price, invoices, limits:** see [COMPANY-SETUP.md](COMPANY-SETUP.md). A company sees them under Company Setup > Plan and payments.
- **Chat with Support:** opens the client's SampConnect chat with the SampBidx team. Clients without SampConnect get the address in the rules or the support e-mail.
- **Migration:** `20261224190000_subscription_expiry` adds two tables. Clients already past their end date stay locked: no new grace period and no late e-mail.

Dates end at 00:00 UTC of the chosen day, as before.

Rollback: `apps/api/prisma/rollback/20261224190000_subscription_expiry.sql`.
