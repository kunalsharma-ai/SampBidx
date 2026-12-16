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
| Client-facing quotation view (no costs or margins) with approval fingerprint | Built | PDF export is not built yet |
| Clients and vendors directory with contacts and duplicate checks | Built | |
| Dashboards for Super, Manager and Executive levels | Built | Every figure is calculated from records in the person's scope |
| Reports and exports | Configuration only | |
| Rate card intelligence | Configuration only | |
| Vendor procurement (sanitised RFQs to vendors, quote comparison) | Configuration only | |
| Smart mailer and follow-up centre | Configuration only | Needs a mail provider decision |
| Integration centre (SampForce, Samptrek, REST) | Configuration only | |
| File and document storage | Not started | |
