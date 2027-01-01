# Testing report

| Suite | Command | Result |
| --- | --- | --- |
| Core engines (pricing, allocation, multi-country, extraction, formulas, permissions) | `pnpm --filter @sampbidx/core test` | 269 passed (26 December 2026) |
| API end to end, against a real PostgreSQL `_test` database | `pnpm --filter @sampbidx/api test` | 590 passed (26 December 2026) |
| Type checks for API and web | `pnpm typecheck` | Clean |
| Web production build | `pnpm --filter @sampbidx/web build` | Clean |

The API tests cover:

- **Sign-in and accounts:** console-only sign-in, CSRF, forced password change, lockout and two-step sign-in.
- **Console:** feature create, rename and delete; plans; client creation with credentials.
- **Limits and inheritance:** capacity limits, grant validation, a Console disable cascading down, and a Super lock.
- **Access control:** executives blocked from management APIs, Console accounts blocked from client data, and tenant isolation.
- **Bid work:** RFQ extraction and assignment; multi-country apply, lock and undo; cost redaction; approvals, cancelling an approval and self-approval.
- **Imports** (`imports.e2e.test.ts`, 15 tests): the four kinds, columns, duplicates, corrections, rights, history, reports, the same file twice and saving all or nothing.
- **Analytics & Business Intelligence** (`analytics.e2e.test.ts`, 12 tests): every figure against its list, currencies, dates, rights, reasons, files and schedules.
- **Follow-Up Center** (`follow-up-center.e2e.test.ts`, 26 tests, with a small mail server): automatic planning, threading headers, both chain options, no duplicates, replies, closed bids, policy versions, rights, calendar days, templates.
- **Platform rules:** level dashboards, signing users out on suspend, and an immutable audit log.
- **Role dashboards** (`role-dashboards.e2e.test.ts`): tiles and figures disappear with their right, stay inside the organisation, and a saved layout opens nothing.
- **Bid workspaces** (`bid-workspaces.e2e.test.ts`, 40 tests): intake, duplicates and import; assignment, sharing and isolation; the editing lock and takeover; the whole way from RFQ to won and lost; approval limits and escalation; follow-ups and files; dashboard numbers against the lists behind them; permissions changed while people work.

## Menu with eight sections (27 December 2026)

- Core: 704 tests passed. API: 1,189 tests passed, and the 128 that touch rights, the Control Center, the menu, analytics, the guide and the workspaces once more at the end.
- Migration `20270112090000_menu_eight_sections`: 120 random sets of Console rules, 103,680 comparisons of a page before and after. No page became more open. One became stricter: a single feedback now follows *My Feedback*. The rollback restores every rule.
- Browser: every menu page (175) opened as Super Admin, Admin and Member with the right entry highlighted; 17 old addresses forward; an old personal order, moving by keyboard and reset work.
- Layout: 209 pages in 3 sizes and the 9 changed pages in 10 sizes without a finding, German and Arabic on 4 pages. Colours: all 64 looks, nothing below 3:1. Windows: 382 buttons on 9 pages; four reports about one Close button on a phone were looked at by hand, the button can be pressed and closes the window.
- Not tested: Safari, Firefox, a real phone; 18 pages of single records without test data.

## Manual run

The full stack was run in a browser. One script used the real API to create plans and clients, then worked through:

- creating workspaces and people;
- RFQ extraction and assignment;
- bids with country splits and pricing;
- submission, approval, and moving bids to won and lost.

Screenshots were taken of all four workspace levels with no browser console errors.

### Bid workspaces (23 December 2026)

A Bid Manager and a Bid Executive were signed in side by side in a browser: pasted e-mail, assignment, reserved editing and takeover, requirement review, vendor price, clarification, bid, cost sheet, approval, submission, follow-up, won, import, bulk assignment, workload, dashboard figure to list, lost connection, and manager pages refused to the executive. Every menu link in the three workspaces was opened by clicking. The main screens were also checked in dark mode and at phone width.

### Bid workspaces and Onboarding Hub together (23 December 2026)

After both were combined, a production build was driven in Chromium with a fresh database:

- Console setup, first sign-in of every level, and every menu link clicked in all four workspaces (98 links), the remaining pages opened by address, and the main pages at phone width.
- Pasted e-mail to Won between a Bid Manager and a Bid Executive, including reserved editing, approval and submission.
- A signed form delivery to approved client, then the client's window (registered address and history) and a new RFQ for that client.
- Client request link, own onboarding form, vendor request with the vendor's quotation, report export, plan change, sign-out and password pages.
- Fifteen main screens in dark mode, checked by eye and for text contrast.
- Databases filled by the previous version were upgraded with both migrations: no rows lost and no schema drift. A backup was created and restored.

### SAMPCONNECT (23 December 2026)

`apps/api/test/sampconnect.e2e.test.ts` (23 tests) runs against a stand-in that answers like SAMPCONNECT's module API. The same flow was then driven in Chromium against the real SAMPCONNECT application (its `main` at 268710e, started locally with MongoDB and Redis, unchanged except that the web build skipped type checking, which fails there): wrong key, a key of another module, connecting, confirming private channels, user sync, opening bid, RFQ and client chats already signed in, a message logged without its text, refusal without record access or without an account, privacy for other members, the link back, and a replaced key. Not tested: a live SAMPCONNECT installation over HTTPS.

### SampConnect inside SampBidX (26 December 2026)

- `apps/api/test/sampconnect-partner.e2e.test.ts` (45 tests) runs against a stand-in with the partner API: the key, automatic organisations and people, failures and retries, plan dates, one-time codes, access per person, Console chat, sign-out, security headers, and Help and support as one chat per client.
- In Chromium with the stand-in: sizes and positions on desktop, tablet and phone, cards, unread count, messages from wrong windows and addresses, keyboard, reduced motion, camera inside the frame, a blocked tab, direct chat and switching a person off.
- In Chromium with the real SampConnect code (with the `sampbidx` partner product, production build, MongoDB and Redis on the test machine): both clients and all accounts were made automatically, two colleagues exchanged messages with card and count, the count cleared after reading, a chat opened from People, the Console joined as a guest, plan dates arrived, and the slow, error, dark, Arabic and locked states were checked.
- Not tested: live servers with a live key, and calls between two people inside the frame.

## Onboarding Hub

`apps/api/test/onboarding-hub.e2e.test.ts` (37 tests) covers signatures and replay, repeats and changed copies, side and organisation isolation, encryption, masking, file checks, retries, mapping, pull refusals, import, workflow, merge and adding to the directory. A browser run then went from the Console's approval to the client appearing in the list, for the Super Workspace, a Bid Manager and a Bid Executive, on a phone size and in Arabic, with no console errors.

Not tested, because it needs systems outside this repository:

- A delivery from the live onboarding portal. The tests use signed samples in the format the build brief describes.
- The scheduled pull against a real form server.
- The largest uploads through the production reverse proxy. The nginx change has not run on a server.
- Viruses in documents: there is no scanner.

### Four roles, invitations and email design (24 December 2026)

- `universal-roles.e2e.test.ts` (27) uses several organisations: who may do what, escalation attempts, capacity, isolation, archive, ownership. `invitations.e2e.test.ts` (22) covers links, expiry, resend, withdraw, refused and unreachable mail servers. All 365 API and 143 rule tests pass.
- Both migrations ran forward and back on ten databases of the previous version, including archived workspaces, suspended people and saved policies: the same records before and after.
- In a browser: Console setup, a wrong and a right SMTP password, new client, invitation, activation, sign-in, adding each role, resend, password reset. All 103 menu pages of the four roles were opened from the menu without errors. Dark mode, phone width and five languages were spot-checked.
- Not tested: a live mailbox (Gmail, Microsoft 365), rendering in the Outlook desktop program, Docker on a server.

### Subscription end (24 December 2026)

- `subscription.e2e.test.ts` (13) moves the server clock over two organisations with different rules and a trial: 31, 30 and 1 days before, expired, grace, read-only and full lock, unlock, renewal, double clicks, audit log.
- In Chromium with nine organisations at different stages: every banner, the card for each role, both kinds of lock, renewal from request to open workspace, animations play once and stop, none with reduced motion, a wrong device clock changes nothing, phone widths 390 and 320, and the e-mails at 375 pixels.
- Not tested: a live mailbox, a real low-end phone, a live SAMPCONNECT chat address.

### Everything together (24 December 2026)

- After joining roles, email design, subscription end and the chat directory: 390 API tests in 17 suites and 149 core tests pass, type checks and the web build pass, and all 105 menu pages of the four roles open from the menu without errors.

## Predefined lists
- `predefined-lists.e2e.test.ts` (14): loading once, no duplicates in another spelling, existing entries untouched, search in large lists, places added, renamed and removed by one organisation only, and what a shared onboarding form may show.
- All 456 API tests and 208 core tests passed. In Chromium: Master Data, the client form, the bid form's client dialog and the shared onboarding form, also in dark mode, in Arabic and at phone size.
- Not tested: Safari, Firefox, Docker on a server. The edit view of an onboarding record was covered by API tests only.

## Templates & Design Studio (26 December 2026)

- `design-studio.e2e.test.ts` (28) and `designStudio.test.ts` (18): designs, placeholders, publishing, versions, themes, dates and time zones, clashes, schedules, automatic e-mails against a local SMTP server, documents, rights. All 549 API tests passed with the studio; after the last changes the design, e-mail, navigation and role tests (93) and all 269 core tests passed again.
- The migration was rolled back and applied again.
- In Chromium: the editor with drag and drop, test mail, sending from the composer, personal theme, Diwali by hand, Christmas by date, own event, signature, shared part, schedule, rule, PDF and Word download; as Super Admin, Admin and Member; dark mode and phone size.
- Not tested: Gmail and Outlook, Microsoft Word, Safari, Firefox, Docker on a server.

## Archive and permanent deletion (26 December 2026)

- `records.e2e.test.ts` (17) and `records.test.ts`: archive, restore, preview and deletion of every kind of record, rights and hierarchy, nothing left behind in any table, traces that survive, refused deletions, and no return of deleted records by a SampForce sync.
- All 567 API tests and 272 core tests passed. With three test runs at the same time on a small machine, one long test of the bid lists went over its 30 seconds; alone it passes.
- In Chromium: archive, restore and delete for clients, vendors, bids, people, teams, rate cards, contracts, forms and Master Data, several at once, as Super Admin and as an Admin without the right, dark mode, Hindi and phone size.
- Not tested: Safari, Firefox, a real phone, a real SampForce connection, Docker on a server.

## Open menu (26 December 2026)

- `menuArrange.test.ts` (3) and three new cases in `navigation.e2e.test.ts`: own order saved per person, wrong input refused, other settings kept. All 553 API tests and 272 core tests passed.
- In Chromium: every menu link as Super Admin, Admin and Member; dragging sections and entries with the mouse, moving them with the keyboard, the same order on a phone, reset, another person's menu unchanged; light, glass, dark and festival themes; six languages with Arabic from right to left; phone, tablet and low screens; reduced motion; Console menu unchanged.
- Not tested: Safari, Firefox, a real phone.

## Sign-in, sign-up and trials (26 December 2026)
- API: `apps/api/test/auth-portals.e2e.test.ts` covers separate sign-ins of the Console and the application in one browser, correct sign-ins that never count as attempts, free accounts from sign-up to the first dashboard, trial length, one client's trial, a failing mail server and refused privilege tricks.
- Browser: `node scripts/check-sign-in.mjs` repeats the situations in which correct details used to fail (see the head of the file). It needs a running test system and Playwright.

## User & Access Management (26 December 2026)

- `access-management.e2e.test.ts` (29) and `accessManagement.test.ts` (10). One case walks every address of the API and checks that it needs the right feature and action. Others cover the chain of administrators, changes reaching people below, single actions, temporary access, templates, requests, suspend, terminate, restore, forced sign-out, limits of the Console, change of owner, a history that cannot be edited, and refused attempts.
- All 582 API tests passed, together with the open menu. The migration was rolled back and applied again on data with a second Super Admin.
- In Chromium with a sample organisation: menu clicks, changing one person's modules with the check before saving (the open session of that person got a 403 at once), restoring from the history, selecting several people, the Console's pages, phone (390) and tablet (820) widths.
- Not tested: Safari, Firefox, a real phone, organisations with thousands of people.

## All open work together (26 December 2026)

- PR 24 to 30 in one branch: all 661 API tests and 288 core tests passed, with 3 new cases for archive and deletion under User & Access Management.
- In Chromium: every menu page as Super Admin, Admin and Member; archive, restore and delete for people; a client import from upload to history; the SampConnect panel, the chat directory and Help and Support against a stand-in server; the Console pages for support, users and permissions.
- Not tested: Safari, Firefox, a real phone, Docker, real SampForce, SampTrek and SampConnect servers.

## Integrations hub (26 December 2026)

- `integration-hub.e2e.test.ts` (24): SampForce requests to bids, chosen and automatic, a document that failed first, the status told back; won bid to SampTrek once, with approval, release and retry; both onboarding forms from submission to the client and vendor lists; keys for other systems; mapping; logs without secrets; health; disconnecting keeps every record. All 573 API tests and 284 core tests passed.
- In Chromium: the two real form files were connected through the hub, filled in, signed, sent, approved and added to the lists. All ten pages at desktop, tablet and phone size, in German and Arabic, as Super Admin and Member.
- After joining PR 24 to 30 and 32 to 34: all 736 API tests in four parallel parts and all 319 core tests passed. New cases: a request whose bid was deleted for good is deleted with it and does not come back, and two applications may use the same request number.
- SampForce and SampTrek were simulated servers that follow the published SampForce API and the SampTrek document. Not tested: real SampForce, SampTrek or SampConnect servers, the forms on a public website, Safari, Firefox, Docker on a server.

## Team Status and My Profile (26 December 2026)

- `team-status-profile.e2e.test.ts` (23) and `profile.test.ts`: online, away and offline from real sessions, several sessions, status by hand with an end time, numbers per role, limits per team, other organisations refused, pictures and certificates checked by content, private lines never sent, e-mail change by code, phone change by password, two editors at once. The whole API suite passed (575); the one test added afterwards passes with its file. All 282 core tests passed.
- The migration was rolled back and applied again.
- In Chromium with 24 invented people: two browsers side by side (one signs in, turns busy, writes a message, changes the name, leaves), a second tab, search and filters, cropping pictures, the whole editor with preview and publishing, a colleague who sees no private line, the page while the server is stopped and after it is back, dark mode, Arabic from right to left, German, phone width 390.
- Not tested: Safari, Firefox, a real phone, a live mailbox for the e-mail code.

### Team Status and My Profile joined with the combined version (26 December 2026)

- After joining PR 24 to PR 30: all 686 API tests in four parallel parts and all 298 core tests passed, type checks and the web build pass. New cases: a phone number the person entered stays out of SampConnect until it is shared, and permanent deletion erases profile, pictures and status.

## Employee Work Status (26 December 2026)

- `work-status.e2e.test.ts` (19) and `work.test.ts` (12): each figure from real records, one bid with several quotations counted once, a bid of two people counted once in a total, refused and automatic e-mails, time zone of the organisation, targets with leave, alerts once a day and never during leave, filters, exports, the four roles and other organisations refused.
- All 705 API tests in three parallel parts and all 310 core tests passed; type checks and the web build pass. The migration was rolled back and applied again.
- Leave, meetings and lists of records are shown and entered in the time zone of the organisation.
- With 1,050 invented employees, 39,000 bids and 480,000 log entries in one organisation: live page about 1.2 seconds when nothing is shared yet and 0.2 to 0.4 seconds after that, comparison and person about 1 to 2 seconds, monthly report about 2.5 seconds, timeline under 0.1 seconds. Twenty requests for the whole organisation at the same moment took 5 seconds together.
- In Chromium with 13 invented people: every page for the roles, phone (390), tablet (820), dark mode, German, Arabic and Hindi.
- Not tested: Safari, Firefox, a real phone, a live mailbox. The long definitions of the figures are still English in the other languages.
- After joining PR 24 to 38: all 825 API tests in three parallel parts and all 526 core tests passed, type checks and the web build pass, and the migrations equal the schema. In Chromium the pages of the roles, the Console and a phone width were looked at again.

## New sign-in portals with all of the above (26 December 2026)

- PR 24 to 30, 32, 33 and 34 in one branch: all 712 API tests and 304 core tests passed.
- In Chromium: all 16 checks of `scripts/check-sign-in.mjs`, a complete sign-up on desktop and phone, every menu page as Console Admin and Super Admin, and the sign-in pages in 77 combinations of page and screen size.
- Not tested: Safari, Firefox, a live mail server, a real captcha, Docker on a server.

## Client and vendor intelligence (26 December 2026)

- `partners.test.ts` (16) and `partners.e2e.test.ts` (16): classes from real records, 20 requests without an award, the cheapest vendor, missing exchange rates, missing data, approved evaluations only, up and down with waiting times, classes set by hand, rules with preview, exports, and rights with other organisations and Members. All 677 API tests and 304 core tests passed, together with PR 24 to 30.
- In Chromium with a sample organisation of 12 clients and 9 vendors: every new page on desktop and phone size, dark mode and Arabic; tooltip, filters, clickable figures, comparison, preview of changed rules, Excel and PDF downloads, and the same pages as a Member.
- Not tested: Safari, Firefox, a real phone, real SampForce and SampTrek data, organisations with thousands of clients in the browser.
- After joining PR 24 to 35 (integrations, role designs, team status, sign-in portals, QuickCalc): all 757 API tests in four parallel parts and all 479 core tests passed, type checks and the web build pass, and the two older migrations were applied to a database that already had the newest one.

## Company Setup (26 December 2026)

- `company-setup.e2e.test.ts` (24) and `companySetup.test.ts`: rights of the four roles, separation of companies, every limit kept by the database, own limits of one company, warnings, invoices and receipts, requests and answers, time zone in pages and files, setup steps, history.
- All 685 API tests and 300 core tests passed on top of PR 24 to 30. The migration was rolled back and applied again.
- In Chromium with invented data: the eight steps from start to finish with logo, banner, office and time zone, the first page after signing in, a new invoice, payment, limits, answering a request, editing a plan and the warning levels in the Console. Desktop, tablet (820) and phone (390), light and dark, Arabic from right to left.
- Not tested: Safari, Firefox, a real phone, Docker on a server.
- After joining PR 24 to 36: all 781 API tests in three parallel parts and all 491 core tests passed, type checks and the web build pass. Signing in on the new portal opens the chosen first page, and the home pages of the roles and Team Status use the time zone and number format of the company.
- After joining PR 37 (Revenue & Performance Hub): all 806 API tests in three parallel parts and all 514 core tests passed, type checks and the web build pass. In Chromium: the overview, revenue and targets of the hub in the date format of the company, the home page, Company Setup and the Console.

## Client Dashboard, Client 360 and Vendor 360 (26 December 2026)

- `profile360.e2e.test.ts` and `profile360.test.ts`: figures against known records, money kinds kept apart, currencies, periods, versions of terms and documents, alerts, exports, rights of the roles, separation of companies, bank details and their log.
- All 908 API tests in four parallel parts and all 553 core tests passed on top of PR 24 to 42; type checks and the web build pass. The migration was rolled back and applied again.
- In Chromium with invented data: every tab of both profiles and both dashboards, records behind a figure and their Excel, CSV and PDF export, reports, logo crop, covers, terms, new document and new version, bank details, quick actions, old addresses, the Member view, phone (390), dark mode and Arabic.
- Not tested: Safari, Firefox, a real phone, real SampForce and SampTrek data, clients with thousands of bids. Longer explanations are still English in the other languages.

## Industries, services and the Console catalogue (26 December 2026)

- `catalogue.e2e.test.ts` (20) and `catalogue.test.ts` in core: a bid of each main industry, all seven SaaS products, several services, new industry, service and field without code, card matching with product, unit, country and quantity, no price without a card, access taken away during an open session, direct API calls, old bids unchanged, own column headings.
- After joining PR 24 to 48: all 1002 API tests in three parallel parts and all 616 core tests passed, type checks and the web build pass.
- In Chromium with invented data: market research, digital marketing, IT, finance and SaaS bids from the industry card to the price step, the digital marketing and SaaS bids to the PDF; every Console page; a client with market research only; keyboard; desktop, tablet and phone size.
- Not tested: Safari, Firefox, a real phone.

## 360° dashboard of a bid (26 December 2026)

- `bid-360.e2e.test.ts` with a small mail server that takes or refuses messages: a refused e-mail is never shown as sent, a returned one is; each step of a quotation is credited to the person who did it; 13 steps; activity filters, also after the log archive moved old entries; documents and who has them; prices, costs and margins hidden by the API; every part switched off by itself; other organisations and other Members get "not found"; summary as PDF, Excel and CSV. `bid360.test.ts` covers the steps and the e-mail states.
- All 921 API tests in four parallel parts and all 562 core tests on top of PR 24 to 44; type checks and the web build pass.
- In Chromium with invented data: note, client response, follow-up, upload, status, reassign, send dialog and summary from the quick actions, preview, filters, a new, an overdue, a revised and a won bid, as Super Admin, Admin and Member, at 390, 820, 1100, 1280, 1440 and 1920 pixels, dark mode, German, right to left. A script compared the borders of all cards and texts: no overlap, nothing cut off, nothing outside the page.
- Not tested: Safari, Firefox, a real phone, a real mail provider with delivery reports, bids with thousands of activities. Longer explanations in the Console are English only.

## Control Center (26 December 2026)

- `feature-control.e2e.test.ts` (29): the registry matches the program and every running address, features for everyone, a plan, a role, a company, a workspace and a person, dependencies and confirmation, times, background jobs, API keys, pages, menu, fields, forms, own fields, lists and entries, history that cannot be altered, taking back, and the preview. `controls.test.ts` (15): which rule counts, field checks, dependencies, and that the registry is up to date.
- On top of PR 24 to 46: all 968 API tests in four parallel parts and all 588 core tests passed, type checks and the web build pass. The migration was rolled back and applied again, and equals the schema.
- In Chromium with three invented companies: a field hidden, one renamed and a form closed while the page was open; a menu section hidden, renamed and moved; an entry locked; a closed page opened by its address; a read-only page that refuses saving; the other company unchanged each time; every tab of the Control Center, also at 390 pixels.
- Not tested: Safari, Firefox, a real phone, several servers behind one another, hundreds of companies.

## Employee Productivity & Performance (26 December 2026)

- `employee-performance.e2e.test.ts` (15) and `productivity.test.ts` (15): the three owners kept apart, reassignment history, finished only with a recorded sending, late because of others, leave and holidays, one count per bid in a team, weights, too few cases, kept results, appraisal steps, confidential comments, alerts, rights of the roles and the limits of the Console.
- On top of PR 24 to 47: all 983 API tests in three parallel parts and all 603 core tests passed, type checks and the web build pass. The migration was rolled back and applied again, and equals the schema.
- In Chromium with five invented employees and 420 bids: every page as Super Admin, Admin, Member and Console Admin, dark mode and 390 pixels wide; filters, comparison, reports, giving a responsibility, explaining and declining a delay, an appraisal from self-evaluation to the answer of the employee, weights that do not add up to 100. PDF files were looked at; Excel files were only opened by a program.
- With 1,000 invented people and 40,000 bids, before the last changes: overview about 4 to 8 seconds without the cache, alerts check about 1 second. Not measured again afterwards, and the yearly report was not repeated at that size.
- Not tested: Safari, Firefox, a real phone, a real mail server.

## Welcome experience (26 December 2026)

- `welcome.e2e.test.ts` (12) and `welcome.test.ts` (10): steps and messages by rights, feature and look switched off, locked subscription, draft and publish, one workspace off, own choice and its limits, uploaded pictures, words, timing.
- On top of PR 24 to 51: all 1,063 API tests in three parallel parts and all 653 core tests passed, type checks and the web build pass. The migration was rolled back and applied again.
- In Chromium with invented data: the four roles, light and dark, 1440, 1280, 1024, 820, 390 and 844 x 390 pixels, a long name, festival look, Arabic, German and Hindi, reduced motion, skip with Escape and button, refresh, other page, second tab, return after a break, own choice, Console page with preview, draft and publish. `scripts/check-sign-in.mjs` passes all 16 checks.
- Not tested: Safari, Firefox, a real phone or tablet, slow devices.

## Feedback & Suggestions Centre (26 December 2026)

- `feedback.e2e.test.ts` (19): sending once, required answers, secrets taken out, files checked by content and closed to others, nobody sees somebody else's feedback, the workflow, internal notes, reopening, withdrawing, anonymous feedback, a company that looks after its own feedback, settings, figures against records, exports and retention. `feedback.test.ts` (9): settings, fields, similar words.
- On top of PR 24 to 52: all 1,082 API tests in four parallel parts and all 662 core tests passed, type checks and the web build pass. All migrations applied to an empty database equal the schema; this one was also rolled back and applied again.
- In Chromium with two invented companies: every step from the form (with a file and a screen recording made while moving to another page) to assigning, asking, answering, resolving, reopening and withdrawing; the settings, a new category with its own field, anonymous feedback, downloads, hiding the button; light and dark, 1440, 820 and 390 pixels, Arabic, German and Hindi.
- Not tested: Safari, Firefox, a real phone, a live mail server, the button beside a live SampConnect chat.

## Layout of every page (26 December 2026)

- `scripts/check-layout.mjs`: all 253 addresses of the application in ten sizes from 320 x 568 to 1920 x 1080 as Super Admin and Console Admin, the public website and the links for clients and vendors. Again as Admin in dark mode and as Member in two sizes, in German and in Arabic, and with every third field and tile switched off in the Control Center.
- `scripts/check-windows.mjs`: every button of every page on a phone and a desktop, every window, menu and list that opens, the lists inside it, the empty form, and Escape.
- `scripts/check-themes.mjs`: the contrast of every text in all 42 palette looks and 22 studio themes.
- `feature-control.e2e.test.ts` has one case more: a hidden name in the company profile no longer empties the list of features.
- Found by looking at pictures, not by the checks: text on the drawing behind a long client name, and dark text for a moment in dark mode when a device asks for less motion.
- Not tested: Safari, Firefox, a real phone, a live SampConnect chat beside the floating bars, French, Spanish and Hindi, print.

## Quick Notes (27 December 2026)
- `quick-notes.e2e.test.ts` (5): everybody signed in and nobody else, one note for a repeated request, changes from two pages, privacy between people and from the Console, limits. `quickNotes.test.ts` (4): titles, search, order.
- In Chromium with a production build: saving while typing, reload in the middle of a word, lost connection, a change from a second device, search, pin, delete and undo, shortcut, command palette; beside QuickCalc and the SampConnect button and panel; header and notepad in 18 widths from 320 to 1280, in the application and the Console, English and Arabic, dark.
- Not tested: Safari, Firefox, a real phone with its keyboard, live SampConnect.

## My Notes (27 December 2026)
- `quick-notes.e2e.test.ts` (14): saving, privacy between people, from administrators and from the Console, folders, links, sharing to read and to edit, reminders, files, versions, recycle bin, search, filters, limits. `quickNotes.test.ts` (5).
- In Chromium with a production build: the notepad stays open with its text through five modules and a reload, lost connection, note from a client page, a second person writing in the same note, view only, access taken back, earlier version, dragging into a folder, own order, reminder, file, recycle bin; notepad and pages at 320, 390, 768, 1024, 1440 and 1920 pixels, light and dark, Arabic and German.
- Not tested: Safari, Firefox, a real phone with its keyboard, the live SampConnect panel.

## Workflow & Process Guide (27 December 2026)
- `process.test.ts` (18): states from records, side-by-side stages, revisions, gates, versions, scope, problems of a workflow. `process-guide.e2e.test.ts` (19): figures from accounts, reporting lines, the way of a bid through return, approval, revision and cancellation, versions and moves, access of every role, other organisations, first steps, escalation.

## Vendor quotations and pricing analysis (27 December 2026)

- `apps/api/test/vendor-quotations.e2e.test.ts` (27 tests) and `packages/core/src/quoteSpace.test.ts` (9 tests): links, codes, registration, limits, form, revisions, comparison, selection, export, rights, and what vendors must never see.
- By hand in Chromium with invented companies: public link on a 390 px phone from the code to the confirmation, e-mails to several vendors, approval of a new vendor, selection. `scripts/check-layout.mjs` on every tab and both public pages in five sizes.
- Not tested: Safari, Firefox, a real phone, a real mail server, WhatsApp and Telegram themselves (only their addresses).

## Client and Vendor Workspaces

- `external.test.ts` (7 cases): states, permissions, usernames, release rule. `external-workspaces.e2e.test.ts` (31 cases): two client and two vendor workspaces, several people, first sign-in, wrong passwords, release and approval, versions, answers, award, suspended and expired workspaces, and attempts to read or change something of another company from both sides.
- In Chromium with invented companies: the whole way of a client and of a vendor. `scripts/check-layout.mjs` in ten sizes and `scripts/check-windows.mjs` in two, for the portals (`CLIENT_WORKSPACE`, `VENDOR_WORKSPACE`) and the pages under `/app/external`.
- The migration was rolled back and applied again on a database with data.
- Not tested: Safari, Firefox, a real phone, a real mail server.

## SampConnect connection code and new launcher (28 December 2026)

- Core: 704 tests passed. API: 1,201 tests passed in parallel parts, 93 of them for SampConnect. One time limit (3,000 vendors in under 3 seconds) was missed while three parts ran together and passed alone.
- New cases: valid, incomplete and foreign codes, a refused code, older SampConnect without the address route, proved and unproved e-mails, every organisation sent once more, an organisation put together with an existing one, a hand-made connection made automatic, no way for a Super Admin to connect.
- In Chromium with a production build and the stand-in: sizes and places of the launcher and panel, bursts only, no movement with reduced motion, cards, foreign messages ignored, Escape, chat on a person, the same chat in the full application, the notice after 20 seconds.
- Not tested: a live SampConnect with a real code, calls, Safari, Firefox, a real phone.

## Capture & Record (30 December 2026)

- `capture.test.ts` (5) and `captureStitch.test.ts` (3): names, rules, private data, cutting, joining scrolled pictures. `captures.e2e.test.ts` (11): parts and lost parts, real file type, limits, privacy between people and from administrators, collections, links with password, end date and closing, Console rules, removed accounts.
- Core: 713 tests passed. API: 1,217 tests passed in four parts. The migration was rolled back and applied again and gave the same tables.
- In Chromium with the test camera and screen of the browser: every way to take a picture, the editor, text reading, hiding, comparing, PDF, recording with microphone, camera and area, pause, restart, cutting, moving picture, refused permission, two lost connections while saving, a recording interrupted by a closed tab, links on a phone, own shortcuts, Console and Member, 320 to 1920 pixels, dark, Arabic, 64 looks.
- `scripts/check-layout.mjs` in ten sizes: no findings. `scripts/check-windows.mjs`: "Capture & Record" and "Add another capture" replace the window they are in, as meant.
- Not tested: Safari, Firefox, a real phone, a real screen with several monitors, sound of a real computer, writing MP4 (the test browser cannot), a real mail server, live SampConnect.

## Website, film, welcome and search engines (1 January 2027)

- Core: 718 tests passed. API: 1,250 tests passed in three parallel parts. New: `siteSeo.test.ts`, demo requests, redirects when an address changes, the SEO check of the built-in website, analytics codes, the one-time move to the new design.
- In Chromium with a production build and an invented company: `check-layout.mjs` for every public page, sign-in, sign-up, Console > Public website and Welcome in ten sizes, `check-windows.mjs` with 465 buttons: no findings. axe-core (WCAG 2.1 AA): no findings on five pages in all seven themes and on nine more in three.
- By hand: film with sound, full screen, closing; gallery and zoom; demo form empty and complete, then in the Console; cookie notice (nothing from Google before "Yes"); welcome as Super Admin, Admin and Member, light, dark and phone; reduced motion.
- Crawl of all public pages: every address of the sitemap answers, no broken link, one H1, own title and description, canonical address, valid JSON-LD.
- Lighthouse in the test environment: search engines 100, accessibility 100, best practices 100; speed 98 on a computer, 86 to 92 on a simulated phone. Layout shift 0.
- Not tested: Safari, Firefox, a real phone, a live mail server, live Search Console and Analytics, Google's own Rich Results Test, and the music by ear.
