# Connection to the Master Samp Console

The Master Samp Console is a separate application that looks after all Samp applications from one place. This connection gives it the sections of the SampBidX Console Admin, with the changes they allow, the e-mail setup, and a way to open the Console already signed in. The Console Admin itself, its accounts, its sign-in and its pages are not changed by it.

It is **off** until a key is set. Until then every address below answers 404.

## Switch it on

1. In the Master Console, add the application with the key `sampbidx` the API address `https://<SampBidX address>/api`, and the Console Admin address (`https://<SampBidX address>/console`, or the one of `CONSOLE_HOST`). Without the right Console Admin address the Console cannot be opened from there. It shows one line that looks like `k_1a2b3c=MCowBQYDK2VwAyEA...`. This is a public key, not a secret.
2. Put the line into `MASTER_CONSOLE_KEYS` in the `.env` file of the SampBidX server and restart the API.
3. If `CONSOLE_ALLOWED_IPS` is set, add the address of the Master Console's server. The limit counts for this connection too.
4. Test the connection in the Master Console, approve the parts it may read, and switch it on. After that approve the parts it may change.
5. Under Console Admin, link each Master admin to their own SampBidX Console account. Then "Open SampBidX console" opens it without a second sign-in.

To replace the key, put both lines in, separated by a comma, and remove the old one afterwards. To switch the connection off, empty the setting and restart. A mistake in the setting leaves the connection off and writes an error to the log; SampBidX starts anyway.

## What it offers

`GET /api/master/v1/manifest` lists every section, form and scope. The code is in `apps/api/src/masterconsole/sections`, one file per group:

| Group | Sections |
| --- | --- |
| Clients | Clients, subscriptions, payments, new company requests, announcements |
| People and access | Users, Console Admin accounts (shown, never changed), who is online, working time |
| Plans and features | Plans, features, modules |
| Control | Control centre, rules in force, history, own fields, lists to choose from |
| Catalogue | The catalogue, and what each client uses of it |
| Website | Content and settings of the public website |
| Support | Account requests, website enquiries, spam, feedback, its archive and topics |
| Settings | The settings pages, performance alerts |
| Integrations, System | SampGuard records, SampConnect, connections, e-mails sent, backups, storage, audit log, sign-ins |

Each part has its own scope, and the Master Console gets only those a Master Owner approves.

**Changes** (`POST /commands`) go through the controllers of the Console Admin (`desk.ts`), so its rules, e-mails and audit entries are the same. A change is shown first and then made. The version of the record travels along, so a newer edit is never overwritten, and the table `MasterCommand` keeps the answer to each id, so nothing is made twice. If SampBidX stops in the middle of a change, its end is unknown: it is not tried again, and the Master Console says so. The audit log names "Master Console: <name>".

**E-mail setup** (`/email`) reads and writes the one platform connection that "Email setup" in the Console uses. The password is never sent back, and the saved one is only used with the server and account it was entered for. The automatic invitation is the one SampBidX always sent to a new client.

**Opening the Console** (`POST /launch`): the Master Console asks for a code for one active Console Admin account. Only its hash is stored (`MasterLaunch`), it works once within 60 seconds and stands after `#` in the address, so no log sees it. The page `/console/open` trades it for the normal session of that account. Two-step sign-in was done in the Master Console and is not asked again. Both steps are in the audit log.

**Free trials** (`/trial`, `/trial/start`): a visitor of the Sampledge website asks for a trial, the Master Console confirms the address and asks SampBidX to open it. `trial.service.ts` uses the code that approves a request (`openOrganisation`) and the invitation of SampBidX.

- Length, plan, features and limits are kept in `MasterTrialOffer`, apart from the sign-up page, its rules and its approvals. Those stay as they are. Until something is saved, a trial is like a free account.
- Added or removed features and own limits are put on top of the plan of the new company only. A feature or limit that was not chosen follows the plan. Running trials do not change.
- The company, its first Super Admin without a password, the contents and the audit entry are one transaction. `MasterTrial` keeps the answer to each id. The e-mail goes out right after it, once. If SampBidX stops in between, it goes out when the Master Console asks again.
- A feature that needs another one is refused without it, so nothing is shown as included that would not work.
- No trial starts while the platform has no mail connection or the chosen plan is not active. When a trial ends, the rules of SampBidX apply.
- The monthly limit for requests is not shown here. It follows the plan.

**Plans and prices** (`/plan-catalogue`): the Master Console adds and changes plans, their price, features, limits, selling points and order, and decides which ones the websites show. They are the plans of the Console Admin, saved by its own code, so a change in either place shows in both. Plans are never deleted from here.

- A plan has one price, for one currency and one period. Instead of it a text such as "On request" can be shown.
- `GET /api/public/site/plans` gives the plans to show, without sign-in. The home and pricing pages of SampBidX read the same plans. A change shows within about a minute.

**One Sampledge account** (`/oidc`, `/identity`): see `docs/SAMPLEDGE-ACCOUNT.md`.

## What it never shows, and what stays in the SampBidX console

**RFQs, bids, quotations, prices of bids and the clients and vendors of a company** are never shown, not even how many there are. The Console Admin cannot open them, so the Master Console cannot either. Passwords, two-step secrets, keys and connection codes are never shown.

Only in the SampBidX console: deleting a client for good (asks for the password), secrets of SampGuard and the SampConnect code, pictures, icons and the order of website entries, texts over 4,000 characters, the welcome designer, the builder of the feedback form, control rules for single teams, assigning feedback, the teams of a user, performance rules of one client, and the monthly limit for requests. Support chats are in SampConnect.

There is no count of "new registrations": SampBidX only knows whether a request is waiting, and that is sent as "awaiting approval".

## How a request is checked

The Master Console signs every request with its private key (Ed25519). `apps/api/src/masterconsole/signing.ts` is a copy of the file in the SampConsole repository; change it there first. SampBidX checks the key, that the request is for SampBidX, this exact address and this minute, and that it was not used before (table `MasterRequest`). The signature opens nothing outside `/api/master/v1`.

For a request with content the signature covers the content too.

## Take it back

Empty `MASTER_CONSOLE_KEYS`. The five migrations only add tables and columns; `apps/api/prisma/rollback` has a file for each.
