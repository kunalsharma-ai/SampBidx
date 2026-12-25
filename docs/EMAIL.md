# Email and SMTP

One email service (`apps/api/src/smtp`) sends everything: sign-in and password emails, notifications, RFQ and bid emails, follow-ups, reports and emails people write in the composer. There is no second mail path.

## Connections

| Scope | Who manages it | Used for |
|---|---|---|
| Organisation (`ORG`) | Super Admin (full Email access) | Everything in the organisation. One is the default; others with a backup order are tried in order when it fails. |
| Team (`WORKSPACE`) | Super Admin | That team and the teams under it, before the organisation default. |
| Personal (`USER`) | The person, when the policy allows | Their own composed email. The organisation chain is the backup. The Super Admin sees the state and can switch it off or delete it, never the account or password. |
| Platform (`PLATFORM`) | Console Admin | Console sign-in and password emails, invitations of primary Super Admins, requests for new organisations, and (if the Console allows) a client's account emails while the client's SMTP is down. |

Passwords, OAuth client secrets, refresh tokens and webhook tokens are encrypted with AES-256-GCM (`MASTER_KEY`) and never returned by any API. A connection shows **Connected** only after a real SMTP sign-in (test, test email or a send) succeeded. A refused recipient does not change the connection's state.

Statuses: Pending verification, Connected, Connection failed, Authentication failed, Disconnected, Temporarily suspended (plus Switched off when deactivated).

## Which connection sends

* Account emails (codes, reset links, invitations) and notifications: organisation chain, then the platform connection if allowed.
* Super Admin: organisation chain (or the connection picked in the composer).
* Admins and Members, by the Super Admin policy (per level, overridable per person): organisation only; own SMTP with the organisation as backup; or choose per email / by default.

The policy is read at send time, so revoking or pausing applies to the next email, including scheduled and queued ones.

## Queue, retries and limits

Every email is stored first (`EmailLog`) and claimed atomically before sending, so it cannot go out twice; the composer sends an idempotency key. Temporary failures retry after 1, 5, 15, 60, 180 and 360 minutes; permanent refusals fail at once. Due and scheduled emails are picked up every 15 seconds.

Limits (0 = none): organisation per day and month, per person per day, per team per day, per minute, recipients per email, attachment MB, scheduled emails waiting; plus each connection's provider daily and per-minute limits (SampBidX waits instead of going over them) and the Console's platform ceilings. Sign-in and password emails are never blocked by limits or pauses.

## Delivery evidence

* **Accepted**: the SMTP server accepted the message (`sentAt`).
* **Delivered / Bounced / Opened**: only from provider events posted to the connection's webhook (`/api/public/mail-events/<secret>`; SendGrid, Mailgun, Brevo, Amazon SES via SNS, or a generic JSON format) or from bounce messages found in the connected IMAP inbox. Without that evidence the dashboard shows no delivery or bounce rate.

## Invitations and activation

Adding a Super Admin, Admin or Member, or creating a client, makes an account without a password and emails a personal activation link. Opening it confirms the address, and the person chooses their own password. No password is ever emailed, and the administrator never sees the link.

* Only a hash of the link is stored. It works once and for 7 days (**Console > Global Settings**, 1 to 30). Password links made by an administrator work for 24 hours.
* **Send again** makes a new link and retires the old one, at most once a minute. **Withdraw** makes the account inactive and frees the place.
* **People** and the Console show whether the email is waiting, accepted, delivered (only with provider feedback), refused or expired.
* The primary Super Admin's emails always use the platform connection. Everyone else's use the organisation's, with the platform as backup when the Console allows it.

## Design

Every email uses one design (`packages/core/src/mailDesign.ts`): the organisation's logo or initials, a coloured header with a picture, one clear button and details in cards. Messages people write themselves go out on the organisation's letterhead. The organisation's colour replaces the default one, except where the colour has a meaning (green, amber, red), and is darkened when white text would be hard to read.

The pictures travel inside the message, so they show without loading anything from a server. They are drawn by `apps/api/scripts/mail-art.cjs`. Texts are edited under **Email > Templates**, where **Preview** shows the finished email. Quotations made in the visual mailer keep the theme chosen there.

## When a connection fails

| Message | What to change |
| --- | --- |
| The encryption setting does not fit this port | Port 465: SSL/TLS. Port 587, 25 or 2525: STARTTLS. The form sets this by itself |
| Authentication failed (Google) | Use an app password, or Sign in with Google |
| Authentication failed (Microsoft 365) | Allow SMTP AUTH for the mailbox, or Sign in with Microsoft |
| Authentication failed with `535 5.7.8 Authentication credentials invalid` (Stalwart Mail Server) | The connection and encryption work; the mail server refused the sign-in. Use the mailbox's main address, not an alias, with its own password or an app password made in Stalwart. The mail server's log names the exact reason. To check outside SampBidX: `curl -v smtps://HOST:465 --user USERNAME` (it asks for the password) shows 235 when the sign-in works and 535 when it does not |
| The server cannot be reached | Host name, port, and whether the hosting provider blocks outgoing mail ports (587 is usually open, 25 often is not) |
| The sender is refused | The sender address must belong to the signed-in mailbox or a verified domain |
| The saved password can no longer be read | `MASTER_KEY` changed. Enter the password again |

**Console > Email > Delivery log** lists platform emails with the server's answer and the next attempt, and can send failed ones again.

## Password reset

The forgot-password email has a 6-digit code and a link `/reset-password?ws=<workspace>&token=…`. Both expire after 10 minutes, work once, and a newer request cancels older ones. Changing the password signs out every session and sends a confirmation email.

## Local testing

`SMTP_ALLOW_PLAINTEXT=true` lets the API talk to a local test SMTP server without TLS (never set it in production). `apps/api/test/email.e2e.test.ts` runs the scenarios against local SMTP servers.
