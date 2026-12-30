# Feature matrix

This file reflects the code in this repository. **Built** means the feature works end to end: database, API, permission checks and screens. **Configuration only** means the Console can name it, price it and allocate it, but no screen does the work yet. Workspaces see such features labelled "Coming" instead of a button that does nothing.

## Platform and workspaces

| Area | Status | Notes |
| --- | --- | --- |
| Console sign-in with the email chosen at first-run setup (no built-in email), optional two-step in Console Settings, fresh-start reset | Built | `/console/setup` takes a one-time code from the API log (or `console:setup-code`) plus the admin's own email, name and password; closes once the Console Admin exists; `console:reset` or `CONSOLE_RESET_TOKEN` reopens it |
| Forgot password and Remember me on every sign-in page | Built | Console, common workspace sign-in and branded `/w/<slug>` sign-in |
| Two-step sign-in (TOTP), session list, sign out everywhere, lockout after 5 failures | Built | All levels |
| Console dashboard: clients, workspaces, users, plan mix, MRR, renewals, feature use, health, activity | Built | Storage usage shows "not measured" because file storage is not connected yet |
| Feature library: create, rename, describe, icon, module, reorder, enable, lock, levels, highest access, dependencies, delete with typed confirmation, restore | Built | New features are configuration only until their screen is built |
| Modules: create, rename, icon, delete when empty | Built | |
| Plans: price, currency, billing cycle (monthly, quarterly, annual, custom), trial days, discount, features, limits, duplicate, activate or deactivate | Built | |
| Clients: create with Super Admin and administrator credentials, plan change, validity and extension, trial end, capacity overrides, per-client feature additions and removals, suspend, deactivate, reactivate, add administrators, reset passwords | Built | Suspending or deactivating signs every user of that client out at once |
| Global settings and the Console audit log with sign-in history | Built | |
| Super Admin: capacity rings, create, rename, nest and archive teams | Built | Teams are optional; only the total number of users is limited |
| Feature distribution matrix: Off, View, Edit or Full per role and per person, plus shown, shown but locked, or hidden | Built | The server rejects anything the plan does not include |
| People: add, invitation by email, reset, suspend, reactivate, unlock, sign out everywhere | Built | Admins manage the Members of the teams they look after |
| Branding (display name, accent colour, logo link) and commercial guardrails (minimum margin, maximum discount, validity) | Built | |
| Activity log per organisation | Built | Append-only, enforced by a database trigger |

## Bid operations

| Area | Status | Notes |
| --- | --- | --- |
| RFQ inbox, paste and extract (sample, LOI, IR, countries, age, gender, methods, category, deadline, budget) with source snippets and confidence | Built | Rule-based, runs inside SampBidX. No external AI service is called |
| RFQ duplicate detection, priority, deadline, status, assignment to workspaces and people | Built | |
| Bids in four categories, created from RFQs with extracted values carried over | Built | |
| Bids for every industry: industry, products, services and project questions from a catalogue the Console shares per client, rate cards per service | Built | See docs/CATALOGUE.md |
| Multi-country specification: master spec, apply to all, empty fields, ticked countries or a region, per-country overrides, locks, undo last bulk apply | Built | |
| Sample split across countries | Built | Equal split in the screen; weighted, minimum, maximum and fixed splits are in the API and engine |
| Pricing: markup, margin, profit per unit, manual price; discounts, extra charges, taxes, minimum charge; live preview; warnings | Built | Costs and margins are removed by the server for people who may not see them |
| Approval: submit, approve, return, reject; exceptions must be acknowledged; no self-approval; any change after approval cancels it | Built | |
| Lifecycle: 19 stages with enforced transitions, reasons for lost, no-bid and cancelled, awarded value for won | Built | |
| Client-facing quotation view (no costs or margins) with approval fingerprint | Built | Quotation PDF built in round 3, with a public verification page by reference |
| Clients and vendors directory with contacts and duplicate checks | Built | |
| One client list fed by SampForce, Excel or CSV import and the client form, with source labels and duplicate prevention | Built; SampForce awaits a key to test against | See docs/CLIENTS.md |
| Import of clients, vendors, bids and Master Data from Excel or CSV: column matching, checks row by row, duplicates, corrections, history, reports and separate rights | Built | See docs/IMPORTS.md |
| Dashboards for Super, Manager and Executive levels | Built | Every figure is calculated from records in the person's scope |
| Reports and exports | Built | See round 3 |
| Rate card intelligence | Built | See round 3 |
| Vendor procurement (sanitised RFQs to vendors, quote comparison) | Built | See round 3 |
| Quotation email through the client's SMTP server | Built | Follow-up sequences built in round 3 |
| Integration centre (SAMPFORCE, SAMPTREK, SAMPCONNECT) | Built; SAMPFORCE awaits a key, SAMPTREK awaits its API | Shows Connected only after a real authenticated test |
| File and document storage | Built | Onboarding, email, procurement, portal and contract files; 8 MB per file, stored in the database |

## Round 2 (December 2026)

| Area | Status | Notes |
| --- | --- | --- |
| Header theme: light, dark, system; 10 palettes plus custom colours; preview, reset, contrast check | Built | Console controls which palettes and languages are offered and whether users may customise |
| Languages: English, Hindi, French, Spanish, Arabic (right to left), German | Built | App frame from lib/i18n; page text from static phrase lists in apps/web/public/i18n/<lang>.json (1,765 phrases each), applied by components/PageTranslator.tsx. Dates follow the language. Public pages (client portal, vendor portal, onboarding forms, sign-in) have their own language picker. Names, numbers, prices and anything people typed (chat, remarks, terms) are never translated. New English text added later stays English until its phrase is added to the lists. |
| Capture & Record: screenshots, editor, screen recording, Capture History, links | Built | In the header of every page; private until shared; text reading and video work happen in the browser. AI summaries are not built (no external AI at run time). See docs/CAPTURE-RECORD.md |
| Notification bell: unread count, history, mark read, 14 categories, preferences, sound, real-time | Built | Server-sent events; instant and digest email once SMTP is connected |
| Help & Support: one SampConnect chat per client with the SampBidx team | Built | All Super Admins and Console Admins are in it; a Super Admin adds Admins or others; open after the plan has ended; Console list with unread counts. The old ticket desk is removed, its tickets can be downloaded |
| Team Chat | Removed (December 26, 2026) | All chat is in SampConnect. Old messages stay stored; each person can download their own in the Chat directory. Super Admins set the chat rules there |
| Universal SMTP and email (round 9): organisation, team, personal and platform connections; default and backup order with automatic fallback; Super Admin policy (organisation only / own SMTP / choose, edit and delete rights, features per level, per-person and per-workspace overrides, pauses); quotas and provider limits; queue with retries and duplicate-send protection; rich composer with attachments, inline images, templates with checked placeholders, signatures, drafts and scheduling; history and delivery logs with retry, resend, duplicate, cancel; template library; analytics; Console module, plan entitlements, platform rules and platform connection; single-use reset links | Built | See docs/EMAIL.md. Passwords AES-256-GCM, never returned. "Accepted" = SMTP accepted; delivered, bounced and opened only from provider webhooks or bounce messages. Gmail and Microsoft 365 can use OAuth with the organisation's own app |
| SAMPFORCE: pull RFQs, clients, profiles; push clients, profiles, bids, quotation documents; signed webhooks | Built to the published SampForce SampBidX API (health, cursor sync, idempotent sends, kept values, ping, rate limits); awaiting a key to test against | See docs/integrations/SAMPFORCE-SETUP.md |
| SAMPTREK: send won bids; receive status, progress, payment, closure; Projects tracking dashboard | Built, awaiting SAMPTREK API | |
| SampConnect as the chat of SampBidX: launcher and panel on every page, automatic organisations and accounts, cards and unread count, direct chats, plan dates, Console settings | Built; run against its real code locally, not yet against a live installation | Needs the `sampbidx` partner product in SampConnect and one key in the Console. See docs/integrations/SAMPCONNECT-SETUP.md |
| SAMPCONNECT: one chat per bid, RFQ and client opened already signed in; user links by email; signed notices of new messages without the text | Built on the API SAMPCONNECT has; run against its real code locally, not yet against a live installation | Call links are not possible without changes in SAMPCONNECT. See docs/integrations/SAMPCONNECT-SETUP.md |
| Onboarding Hub for clients and vendors: dashboard, new submissions, lists, profile, documents with versions, status board, duplicates, merge, history, Excel and CSV export | Built | Tax and bank details encrypted and masked; revealing them needs full access and is audited. Files are checked by content; there is no virus scanner |
| Add to Clients or Vendors from an approved record | Built | Through the same service as the Clients page; links an existing company instead of adding it twice. Creates no workspace and no user |
| Onboarding intake: connected forms with a signature or token, delivery log with retries, field and document mapping, scheduled pull, JSON import, add by hand, SampBidX's own form and share link | Built, live portal not connected | Tested with signed samples. The portal still needs its second-copy change; see docs/ONBOARDING-INTEGRATION.md |
| Console Feature & Integration Permissions: global switches, client-by-feature matrix, integration health and logs, announcements | Built | Console sees connection status only, never credentials or client records |

## Round 3 (spec phases 4, 5, 8 and the remaining sections)

| Area | Status | Notes |
|---|---|---|
| Vendor procurement: vendor RFQs from a bid, invitations, vendor portal, quotes with versions, decline | Built | Vendor links are single-purpose tokens, stored hashed and encrypted |
| Bid, Vendor and PM Dashboard and TAT management at the top of the menu | Built | [DASHBOARDS.md](DASHBOARDS.md). Procurement and Vendor rate history are tabs of the Vendor Dashboard |
| PM Dashboard reading projects from SAMPTREK | Built, not connected | Tested against a simulated SAMPTREK only; SAMPTREK must build its side, see [the interface](integrations/SAMPTREK-PM-DASHBOARD-API.md) |
| Vendor comparison with transparent weighted scoring, primary and backup selection, apply costs to the bid | Built | Rule-based scoring with visible weights; no external AI |
| Negotiation (internal notes and vendor-visible counters), price rank feedback without other vendors' names or prices | Built | |
| Purchase orders, vendor acceptance, delivery, invoices, approval and payment status | Built | Invoices above the PO value are refused |
| Client and vendor rate cards: slabs by country and LOI, conflict checks, approval, versions, CSV/XLSX import | Built | |
| Template and signature studio, terms library, quotation PDF, Smart Mailer, scheduled quotation sends | Built | Scheduled sends are blocked if the approved quotation changes |
| Report library (40 reports), custom report builder with formulas, exports (CSV, XLSX, PDF), schedules with approval | Built | Cost and margin columns are removed server-side for people without cost access |
| Follow-Up Center, company follow-up policy, e-mail chains, Email Center | Built | SMTP sending only; client replies are recorded by a person. See FOLLOW-UPS.md |
| Client follow-ups (auto, semi, manual), opportunities, bulk follow-ups, client replies and remarks | Built | Reply classification is rule-based; replies are recorded by hand, through the portal, or read from the mailbox over IMAP (TLS only) and matched to the bid by message thread or bid reference; unmatched replies wait for review |
| Industries | Replaced by Master Data | See [ONE-BID.md](ONE-BID.md) |
| Products and services with SKU and price | Built in Master Data | Tiers and stock are no longer shown |
| One bid form, Master Data lists, segment-wise rate cards | Built | See [ONE-BID.md](ONE-BID.md) |
| Feasibility per bid | Built | |
| Client portal: quotation view, PDF, accept, partial, reject, revision, feedback, PO upload, RFQ intake link | Built | Only client-facing prices; client confirms with an e-mail on file |
| Change orders on awarded bids with repricing, second approver and client acceptance | Built | Sync to SAMPTREK only when SAMPTREK is connected |
| Contracts (MSA, NDA, SOW and others) with approval, acceptance link, expiry alerts, termination | Built | |
| Activity monitoring, log archive with retention, recycle bin, legal hold and password-confirmed purge | Built | Audit log stays append-only |
| Storage dashboard (client) and storage overview (Console, usage only) | Built | |
| Workflow builder: triggers, conditions, notifications, delays, test mode, run log, versions and rollback | Built | |
| Page text translation in all workspaces and public pages | Built | See the Languages row above |
| Currency conversion | Built | Dated exchange rates (manual or ECB daily import) convert dashboard and report totals to the reporting currency; a missing rate is shown, never guessed |
| Awaiting partners | | Supply360 and SampleAudience show awaiting configuration |

## Round 6: sign-in, sign-up and SampGuard (17 December 2026)

| Feature | Status | Notes |
| --- | --- | --- |
| Separate Console sign-in address, common workspace sign-in with role redirect | Built | `/console/login` and `/login`; optional `CONSOLE_HOST` and `CONSOLE_ALLOWED_IPS` |
| Four animated sign-in, sign-up and password-reset designs | Built | Console, Super, Admin and Member each have their own layout and scene |
| Light, dark, system and 22 colour palettes on sign-in pages; 6 languages | Built | Choice carries into the account on first sign-in |
| Email and password, username and password, email code sign-in, Remember me, forgot password | Built | Codes need a mail server (`SYSTEM_SMTP_*` or the organisation's own) |
| Full sign-up with configurable fields (required, optional, hidden) | Built | Console sets platform defaults; each Super Admin sets its invitation form |
| Super Admin requests with Console approval; invitations for Admins and Executives | Built | |
| Animated welcome after signing in, in all four workspaces | Built | Logo, story of a bid by rights, personal greeting; Console page with draft, preview and publish; own choice. See WELCOME.md |
| SampGuard OIDC single sign-on | Built, waiting | Tested against a local standards-compliant OIDC provider; needs SampGuard's issuer, client ID and secret to go live |
| Sampledge enquiries and registrations through SampGuard; SampGuard Console section | Built, waiting | Signed events, duplicates ignored, records, logs, CSV export; needs SampGuard to start sending |
| Integration documents | Done | `docs/integrations/SampGuard-SampBidX-OIDC-Integration-Specification.docx`, `docs/integrations/Sampledge-SampGuard-Website-Integration-Specification.docx` |

## Round 10: teams (23 December 2026)

Details in [BID-WORKSPACES.md](BID-WORKSPACES.md).

| Area | Status | Notes |
| --- | --- | --- |
| Manager and executive dashboards with live, clickable figures | Built | Numbers and lists share one condition |
| E-mail transfer, `.eml`, inbox to RFQ, import, duplicate detection | Built | Fixed rules, no AI |
| Assignment, sharing, bulk assignment, workload balancing | Built | Suggestions show their reasons |
| Ownership, editing lock and manager takeover | Built | Covers older routes and the mailer |
| RFQ lifecycle with configurable stages | Built | System > Bidding rules |
| Vendor coordination, cost sheet, quotation versions, submissions, follow-ups | Built | |
| Approval and review center with limits and escalation | Built | |
| Analytics, lost bid analysis, client history, vendor rate history | Built, now part of [ANALYTICS.md](ANALYTICS.md) | Vendor rates need "See purchase costs" |
| Translations of the new screens | Partly built | Labels and messages; longer help texts are English |

## V3 spec, section by section (updated 16 December 2026, round 5)

Done = built end to end. Partly = the core is built, the listed parts are not. Waiting = built on our side, needs a partner's API or key. Process = instructions to the developer, not a feature.

| Section | Status | What is missing |
|---|---|---|
| 1 to 3 Role, repository inspection, product vision | Process | |
| 4 Independent Super Console (hierarchy, features, tenant isolation) | Done | |
| 5 Tenant administration console | Done | |
| 6 Roles and permissions | Done | |
| 7 Account setup and login | Done | |
| 8 No-code integration centre | Done | |
| 9 Design system and theme library | Done | |
| 10 Information icon system | Done | Every page title has an ⓘ panel (what, where, how, why, example, who, impact), searchable in the Help Center; guided tour per workspace. Not done: video tutorials (no videos exist yet); individual fields have icons only on key settings; help panel text is in English |
| 11 Command centre dashboards | Done | Drag-and-drop widget order and hide/show saved per person; rule-based "Recommended next steps" widget |
| 12 Client and vendor directory and 360 view | Done | |
| 13 SAMPFORCE CRM | Waiting | Needs a SampForce sandbox key to test live |
| 14 Smart RFQ inbox | Done | Rule-based extraction; no OCR of scanned images |
| 15 to 19 Quantitative, qualitative, mixed and universal bidding | Done | |
| 20 Industry configuration studio | Done | |
| 21 Product and service catalog | Now a Master Data list | |
| 22 Multi-country setup | Done | |
| 23 Sample allocation engine | Done | |
| 24 Private proprietary AI | Partly | Added: win-chance estimate and usual price range per country from your own past bids, unusual-price flags, and won/lost reasons suggested from client messages, all marked as estimates. Still no trained models, no AI administration console and no OCR of scanned images |
| 25 Quotation generation | Done | |
| 26 Client rate card intelligence | Done | |
| 27 Shared rate cards and multi-client assignment | Done | |
| 28 Vendor rate cards | Done | |
| 29 Feasibility | Done | Rule-based |
| 30 to 33 Vendor procurement, portal, comparison, negotiation | Done | |
| 34 to 36 Pricing, margin, discount and minimum billing | Done | |
| 37 Tax and currency | Done | Currency conversion added in round 4 |
| 38 Approval centre | Done | |
| 39 to 45 Templates, proposal and email studio, signatures, Smart Mailer, quotation tables, PDF, terms | Done | |
| 46 Bid scheduling | Done | |
| 47 to 49 Follow-ups (client, bulk, vendor and internal) | Done | Client replies now also read from the mailbox (round 4) |
| 50 Lifecycle | Done | |
| 51 Client feedback and remarks | Done | |
| 52 Won, lost and partial award intelligence | Done | Main and other reasons from the spec lists, custom reason, not disclosed, competitor, client words, internal analysis; partial awards by country with quoted and awarded sample and value |
| 53 Client portal | Done | |
| 54 SAMPTREK project conversion | Waiting | Won bids are sent to SAMPTREK; the full handover package, PM assignment and PM acceptance steps need the SAMPTREK API |
| 55 Change orders | Done | |
| 56 Purchase orders | Done | |
| 57 Contracts | Done | |
| 58 to 63 Reporting, report library, exports, builder, schedules | Done | |
| 64 to 66 Activity monitoring, log archiving, archive management | Done | |
| 67 Storage and performance | Done | |
| 68 Notifications and escalation | Done | Escalation rules (5 triggers, audiences, priority, once per record) and quiet hours per person with urgent override |
| 69 Workflow builder | Done | |
| 70 Sampledge ecosystem | Partly | SAMPCONNECT is connected; Supply360 and SampleAudience need partner APIs |
| 71 Security architecture | Done | See docs/SECURITY.md |
| 72 Backup and disaster recovery | Done | Encrypted (AES-256-GCM) pg_dump backups, daily schedule, retention, integrity checks, restore CLI, docs/DISASTER-RECOVERY.md with RPO 24 h and RTO 2 h. Off-site copies are left to the host |
| 73 to 75 Technology, database and event architecture | Done | Live events shared between API instances through PostgreSQL LISTEN/NOTIFY; no separate message broker |
| 76 Navigation | Done | Left-hand menu in all four workspaces |
| 77 Performance and scalability | Done | Load-tested with 3,000 bids and 50 concurrent clients; slow queries fixed; several API instances supported. Results and limits in docs/PERFORMANCE.md |
| 78 to 79 Testing and acceptance scenarios | Done | 85 core and 135 end-to-end tests |
| 80 to 83 Delivery strategy, deliverables, rules | Process | Rules kept |

## Round 13: one role model, invitations and email design (24 December 2026)

| Area | Status | Notes |
| --- | --- | --- |
| Console Admin, Super Admin, Admin, Member in one application | Built | [PERMISSIONS.md](PERMISSIONS.md). Replaces the workspace levels of the earlier rounds |
| One total user capacity; archive, restore and separately confirmed deletion | Built | |
| Invitations with activation links, resend, withdraw, expiry | Built | [EMAIL.md](EMAIL.md) |
| Console email section: tested connection, delivery log, retry | Built | Tested against local mail servers, not a live mailbox |
| One design for every email | Built | 27 editable templates plus notifications, reports, follow-ups, quotations, vendor and test emails |
| Longer help texts in five languages | Partly | Some feature descriptions and page introductions are still English |

## Analytics & Business Intelligence (26 December 2026)

| Area | Status | Notes |
| --- | --- | --- |
| One section with eleven pages, own look per page, light and dark, phone | Built | [ANALYTICS.md](ANALYTICS.md) |
| Records behind every figure and chart, win and loss reasons recorded and changed there | Built | |
| PDF, Excel, CSV, chart pictures, saved, shared and scheduled pages | Built | Delivery by e-mail needs a connected mailbox |
| Invoiced revenue | Not connected | No invoicing system exists; the page says so |
| Projects, collected and outstanding money | Built | Read from SAMPTREK; tested against a simulated server only |

## Client and vendor intelligence

| Feature | State | Note |
|---|---|---|
| Classes of clients and vendors from recorded business, with reasons and history | Built | Rules can be changed on a page |
| Vendor score out of 100 with own weights | Built | Shows Insufficient data without enough records |
| Evaluations with approval, adjustments and classes by hand with a reason | Built | |
| Dashboards, ranking, comparison, profiles with charts and timeline | Built | |
| Export as Excel, CSV and PDF with chosen columns and filters | Built | |
| Invoiced value | Not connected | No invoicing system exists; the page leaves it empty |

## 360° dashboard of a bid

| Feature | State | Note |
|---|---|---|
| Banner with subject, client, amount, status, TAT countdown and people | Built | |
| Progress in 13 steps from recorded activities | Built | A step without a record is never shown as completed |
| Quotation ownership per step, versions | Built | |
| E-mail status as the mail server reported it | Built | Delivery only when the provider reports it |
| Activity log with filters, documents with preview and versions | Built | |
| Summary as PDF, Excel or CSV | Built | Holds only what the person may see |
| Each part switched by Console, role and person | Built | |
| Research and finance contact, contribution per person | Not in this part | Comes with the performance system |

## Public website

| Feature | State | Note |
|---|---|---|
| Homepage, features, solutions, workflow, product tour, plans, contact, legal texts | Built | Real screens with an invented company. English only. See [WEBSITE.md](WEBSITE.md) |
| Help & Support from published answers, FAQs, Help Centre, knowledge base, search | Built | Says that it is automatic; no live agent |
| Enquiries with files, number, notification and mail to the support address | Built | Mail needs the platform mail server and an address |
| Everything on the website managed in the Console, with drafts, preview, order and archive | Built | Console > Public website |
| Seven themes, light, dark and like the device | Built | |
| Guided demos of real screens | Built | A video replaces a demo when its address is entered |
| Recorded product videos | Not in this part | None exist yet |
