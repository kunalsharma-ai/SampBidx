# Sign-in, sign-up and free accounts

## Two portals
| | Console Admin | Organisations |
|---|---|---|
| Address | `/console/login` | `/login`, `/signup` |
| Who | Console Admins only | Super Admins, Admins and Members. The server decides role and dashboard |
| Cookie | `sbx_console` | `sbx_session` |
| Design | `components/auth/ConsoleWorld.tsx`, class `.cc` | `components/auth/MarketWorld.tsx`, class `.mk` |

Each portal has its own session cookie, so signing in to one never signs the other out. The web app names the portal in the `x-sbx-portal` header. The header only selects a cookie; rights always come from the session itself. Console sessions from before this change stay valid.

The Console field "Username" takes the email chosen at Console setup, or a username set under My account. The design of each portal (mode, colours, background, illustration, movement, position, surface) is kept on the device, separately per portal. Defaults are in `components/auth/look.ts`. A theme or festival of an organisation still dresses the organisations' page.

After a successful sign-in the next page is loaded in full. Do not replace this with a client-side route change: the old page still remembers "not signed in" and would send the person back.

## Free accounts
1. `/signup` asks for the fields set under Console, Sign-in and sign-up.
2. A 6-digit code confirms the email. Nothing exists before that.
3. One transaction creates the organisation, its plan, its trial and the first Super Admin. Plan, role, dates and trial come from the server only.
4. The welcome e-mail holds username, address, plan, trial dates and a link to set a new password (once, 24 hours). It never holds a password. Its real state shows under Console, New organisations, where it can be sent again.

If automatic opening cannot finish, nothing is half created and the request waits for approval in the Console.

**Settings** (Console, Sign-in and sign-up): public sign-up, automatic opening, throw-away mailboxes, trial on or off, trial length from 1 to 365 days (15 by default), and the plan of new accounts. Changes count for new accounts. One client's trial is changed under Subscription end, Change trial. Everything is in the audit log.

The plan "Free" is created on the first start with 5 people and 2 GB. Change it like any other plan.

**Human check (optional).** Set `SIGNUP_CAPTCHA_PROVIDER` (`turnstile` or `hcaptcha`), `SIGNUP_CAPTCHA_SITE_KEY` and `SIGNUP_CAPTCHA_SECRET`. Without them only the built-in limits apply: attempts per network, 10 opened accounts per network and day, a hidden field and the list of throw-away mailboxes.
