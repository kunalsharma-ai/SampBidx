# Feature matrix

This file reflects the code in this repository. **Built** means the feature works end to end: database, API, permission checks and screens. **Configuration only** means the Console can name it, price it and allocate it, but no screen does the work yet. Workspaces see such features labelled "Coming" instead of a button that does nothing.

## Platform and workspaces

| Area | Status | Notes |
| --- | --- | --- |
| Console sign-in limited to `bids@frequentresearch.com`, temporary password, forced password change | Built | Temporary password printed once in the server log, or reissued with the CLI |
| Two-step sign-in (TOTP), session list, sign out everywhere, lockout after 5 failures | Built | All levels |
| Console dashboard: clients, workspaces, users, plan mix, MRR, renewals, feature use, health, activity | Built | Storage usage shows "not measured" because file storage is not connected yet |
| Feature library: create, rename, describe, icon, module, reorder, enable, lock, levels, highest access, dependencies, delete with typed confirmation, restore | Built | New features are configuration only until their screen is built |
| Modules: create, rename, icon, delete when empty | Built | |
| Plans: price, currency, billing cycle (monthly, quarterly, annual, custom), trial days, discount, features, limits, duplicate, activate or deactivate | Built | |
| Clients: create with Super Workspace and administrator credentials, plan change, validity and extension, trial end, capacity overrides, per-client feature additions and removals, suspend, deactivate, reactivate, add administrators, reset passwords | Built | Suspending or deactivating signs every user of that client out at once |
| Global settings and the Console audit log with sign-in history | Built | |
| Super Workspace: capacity rings, create, rename and archive Bid Manager and Bid Executive workspaces within limits | Built | Limits enforced by the API |
| Feature distribution matrix: Off, View, Edit or Full per workspace, plus shown, shown but locked, or hidden | Built | The server rejects anything the plan does not include |
| People: add, temporary passwords, reset, suspend, reactivate, unlock, sign out everywhere | Built | Bid Managers can manage people in their own team only |
| Branding (display name, accent colour, logo link) and commercial guardrails (minimum margin, maximum discount, validity) | Built | |
| Activity log per organisation | Built | Append-only, enforced by a database trigger |

## Bid operations

| Area | Status | Notes |
| --- | --- | --- |
| RFQ inbox, paste and extract (sample, LOI, IR, countries, age, gender, methods, category, deadline, budget) with source snippets and confidence | Built | Rule-based, runs inside SampBidX. No external AI service is called |
| RFQ duplicate detection, priority, deadline, status, assignment to workspaces and people | Built | |
| Bids in four categories, created from RFQs with extracted values carried over | Built | |
| Multi-country specification: master spec, apply to all, empty fields, ticked countries or a region, per-country overrides, locks, undo last bulk apply | Built | |
| Sample split across countries | Built | Equal split in the screen; weighted, minimum, maximum and fixed splits are in the API and engine |
| Pricing: markup, margin, profit per unit, manual price; discounts, extra charges, taxes, minimum charge; live preview; warnings | Built | Costs and margins are removed by the server for people who may not see them |
| Approval: submit, approve, return, reject; exceptions must be acknowledged; no self-approval; any change after approval cancels it | Built | |
| Lifecycle: 19 stages with enforced transitions, reasons for lost, no-bid and cancelled, awarded value for won | Built | |
| Client-facing quotation view (no costs or margins) with approval fingerprint | Built | Quotation PDF built in round 3, with a public verification page by reference |
| Clients and vendors directory with contacts and duplicate checks | Built | |
| Dashboards for Super, Manager and Executive levels | Built | Every figure is calculated from records in the person's scope |
| Reports and exports | Configuration only | |
| Rate card intelligence | Configuration only | |
| Vendor procurement (sanitised RFQs to vendors, quote comparison) | Configuration only | |
| Quotation email through the client's SMTP server | Built | Follow-up sequences built in round 3 |
| Integration centre (SAMPFORCE, SAMPTREK, SAMPCONNECT) | Built, awaiting partner APIs | Shows Connected only after a real authenticated test |
| File and document storage | Built for chat, support, onboarding and email attachments | 8 MB per file, stored in the database |

## Round 2 (December 2026)

| Area | Status | Notes |
| --- | --- | --- |
| Header theme: light, dark, system; 10 palettes plus custom colours; preview, reset, contrast check | Built | Console controls which palettes and languages are offered and whether users may customise |
| Languages: English, Hindi, French, Spanish, Arabic (right to left), German | Built | App frame from lib/i18n; page text from static phrase lists in apps/web/public/i18n/<lang>.json (1,765 phrases each), applied by components/PageTranslator.tsx. Dates follow the language. Public pages (client portal, vendor portal, onboarding forms, sign-in) have their own language picker. Names, numbers, prices and anything people typed (chat, remarks, terms) are never translated. New English text added later stays English until its phrase is added to the lists. |
| Notification bell: unread count, history, mark read, 14 categories, preferences, sound, real-time | Built | Server-sent events; instant and digest email once SMTP is connected |
| SAMPBIDX Help & Support (Console and Super Workspace only) | Built | Ticket IDs, priority, status, assignment, attachments, read receipts, resolve and reopen |
| SAMPBIDX Workspace Chat (Super, Manager, Executive) | Built | Direct, group, bid and project chats; replies, forwarding, files, receipts, typing, presence, search; Super Workspace sets the chat rules |
| SMTP configuration, test connection, test email, composer, delivery log | Built | Password encrypted with AES-256-GCM; TLS 1.2 or later with certificate validation. Gmail and Microsoft 365 can also send through OAuth sign-in with the organisation's own app registration; client secret and refresh token encrypted; connected only after a successful test |
| SAMPFORCE: pull RFQs, clients, profiles; push clients, profiles, bids, quotation documents; signed webhooks | Built to the published SampForce SampBidX API (health, cursor sync, idempotent sends, kept values, ping, rate limits); awaiting a key to test against | See docs/integrations/SAMPFORCE-SETUP.md |
| SAMPTREK: send won bids; receive status, progress, payment, closure; Projects tracking dashboard | Built, awaiting SAMPTREK API | |
| SAMPCONNECT: chat and call links, user sync | Built, awaiting SAMPCONNECT API | |
| Client and vendor onboarding: forms, drafts, validation, duplicates, documents, review, approval, auto IDs, history | Built | Tax and bank details encrypted; revealing them requires full access and is audited |
| Onboarding intake: shareable link, embed code, signed API with field mapping, intake log | Built | Links are closed until the Super Workspace opens them |
| Console Feature & Integration Permissions: global switches, client-by-feature matrix, integration health and logs, announcements | Built | Console sees connection status only, never credentials or client records |

## Round 3 (spec phases 4, 5, 8 and the remaining sections)

| Area | Status | Notes |
|---|---|---|
| Vendor procurement: vendor RFQs from a bid, invitations, vendor portal, quotes with versions, decline | Built | Vendor links are single-purpose tokens, stored hashed and encrypted |
| Vendor comparison with transparent weighted scoring, primary and backup selection, apply costs to the bid | Built | Rule-based scoring with visible weights; no external AI |
| Negotiation (internal notes and vendor-visible counters), price rank feedback without other vendors' names or prices | Built | |
| Purchase orders, vendor acceptance, delivery, invoices, approval and payment status | Built | Invoices above the PO value are refused |
| Client and vendor rate cards: slabs by country and LOI, conflict checks, approval, versions, CSV/XLSX import | Built | |
| Template and signature studio, terms library, quotation PDF, Smart Mailer, scheduled quotation sends | Built | Scheduled sends are blocked if the approved quotation changes |
| Report library (40 reports), custom report builder with formulas, exports (CSV, XLSX, PDF), schedules with approval | Built | Cost and margin columns are removed server-side for people without cost access |
| Client follow-ups (auto, semi, manual), opportunities, bulk follow-ups, client replies and remarks | Built | Reply classification is rule-based; replies are recorded by hand, through the portal, or read from the mailbox over IMAP (TLS only) and matched to the bid by message thread or bid reference; unmatched replies wait for review |
| Industry studio: custom pricing fields and formulas, validation, preview, publish | Built | |
| Product and service catalog with tiers, CSV import | Built | Cost prices hidden without cost access |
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
