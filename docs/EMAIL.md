# Email and SMTP

One email service (`apps/api/src/smtp`) sends everything: sign-in and password emails, notifications, RFQ and bid emails, follow-ups, reports and emails people write in the composer. There is no second mail path per workspace.

## Connections

| Scope | Who manages it | Used for |
|---|---|---|
| Organisation (`ORG`) | Super Workspace (full Email access) | Everything in the organisation. One is the default; others with a backup order are tried in order when it fails. |
| Workspace (`WORKSPACE`) | Super Workspace | That workspace and the workspaces under it, before the organisation default. |
| Personal (`USER`) | The person, when the policy allows | Their own composed email. The organisation chain is the backup. The Super Workspace sees the state and can switch it off or delete it, never the account or password. |
| Platform (`PLATFORM`) | Console Admin | Console sign-in and password emails, new workspace requests, and (if the Console allows) a client's account emails while the client's SMTP is down. |

Passwords, OAuth client secrets, refresh tokens and webhook tokens are encrypted with AES-256-GCM (`MASTER_KEY`) and never returned by any API. A connection shows **Connected** only after a real SMTP sign-in (test, test email or a send) succeeded. A refused recipient does not change the connection's state.

Statuses: Pending verification, Connected, Connection failed, Authentication failed, Disconnected, Temporarily suspended (plus Switched off when deactivated).

## Which connection sends

* Account emails (codes, reset links, invitations) and notifications: organisation chain, then the platform connection if allowed.
* Super Workspace: organisation chain (or the connection picked in the composer).
* Managers and Executives, by the Super Workspace policy (per level, overridable per person): organisation only; own SMTP with the organisation as backup; or choose per email / by default.

The policy is read at send time, so revoking or pausing applies to the next email, including scheduled and queued ones.

## Queue, retries and limits

Every email is stored first (`EmailLog`) and claimed atomically before sending, so it cannot go out twice; the composer sends an idempotency key. Temporary failures retry after 1, 5, 15, 60, 180 and 360 minutes; permanent refusals fail at once. Due and scheduled emails are picked up every 15 seconds.

Limits (0 = none): organisation per day and month, per person per day, per workspace per day, per minute, recipients per email, attachment MB, scheduled emails waiting; plus each connection's provider daily and per-minute limits (SampBidX waits instead of going over them) and the Console's platform ceilings. Sign-in and password emails are never blocked by limits or pauses.

## Delivery evidence

* **Accepted**: the SMTP server accepted the message (`sentAt`).
* **Delivered / Bounced / Opened**: only from provider events posted to the connection's webhook (`/api/public/mail-events/<secret>`; SendGrid, Mailgun, Brevo, Amazon SES via SNS, or a generic JSON format) or from bounce messages found in the connected IMAP inbox. Without that evidence the dashboard shows no delivery or bounce rate.

## Password reset

The forgot-password email has a 6-digit code and a link `/reset-password?ws=<workspace>&token=…`. Both expire after 10 minutes, work once, and a newer request cancels older ones. Changing the password signs out every session and sends a confirmation email.

## Local testing

`SMTP_ALLOW_PLAINTEXT=true` lets the API talk to a local test SMTP server without TLS (never set it in production). `apps/api/test/email.e2e.test.ts` runs the 18 scenarios against local SMTP servers.
