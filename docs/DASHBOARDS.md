# Bid, Vendor and PM Dashboard, and TAT

The Bid, Client, Vendor and PM Dashboard. Each stands in the section of its subject ([NAVIGATION.md](NAVIGATION.md)). The dashboards use the bids, vendors, requests and orders that already exist. Nothing is stored twice.

| Entry | Address | Needs |
| --- | --- | --- |
| Bid Dashboard | `/app/dashboards/bids` | `bid_dashboard` |
| PM Dashboard | `/app/dashboards/projects` | `pm_dashboard` |
| Vendor Dashboard | `/app/dashboards/vendors` | `vendor_dashboard`, `procurement` or `vendor_rate_history` |
| TAT management | `/app/dashboards/tat` | `tat` |

**Procurement and Vendor rate history are pages of the section Vendors** (`/app/vendors/requests`, `/orders`, `/compare`, `/rates`). `/app/procurement`, `/app/vendor-rates` and the old `?tab=` addresses lead there, and links to a single request (`/app/procurement/:id`) work as before. Rate history still needs "See purchase costs". TAT management is under Administration & Integrations, same address.

## Bid Dashboard

- It shows no TAT. The clock of a bid is on the bid and in TAT management, which also lists the approaching and overdue bids.
- **Cards.** Received, submitted, won, lost and cancelled follow the chosen period and show the change against the period before. For "All time" the change compares the last 30 days with the 30 days before. New, under review, awaiting costing and pending describe the present. "Pending" means open without a result, "Awaiting costing" covers vendor and internal costing, "Cancelled" includes bids that were declined.
- **Every number is a list.** `OpsQuery` counts and lists with the same condition, so a card, a chart part or a tab opens exactly the bids it counted. Days chosen in a chart (`receivedFrom`, `submittedFrom`, `closedFrom`) take the place of the period of the page.
- **Money** needs the right to see selling prices, otherwise the API leaves it out. Values are added up in the currency of the organisation with its exchange rates. Currencies without a rate are named on the page and not included.
- **Bids that matter now** (`GET /desk/bids/spotlight`): needs attention (no owner, a deadline passed or ending within a day), high priority, just received, high value, waiting for an answer, just submitted.
- **Recent activity** (`GET /desk/bids/activity?kind=`): built from the stage history, assignments, vendor costings and the audit log, only for bids the reader may open. Vendor names need vendor access; amounts are never part of an entry.
- **Row and quick actions** lead to the existing pages and dialogs and only show when the person may use them.

## Turnaround time

- The client's TAT starts when the bid was received and ends when it is submitted or closed. Nothing resets it. Only an extension moves the deadline, with a reason, and the first deadline stays on record.
- Rules are read from the top and the first that fits is used. Quantitative 30 minutes, Qualitative 1 hour and Complex Qualitative 2 hours are on. Healthcare, B2B, Multi-country and CATI exist but are off until someone sets their time.
- Elapsed time by default. A rule or the whole organisation can count working hours, with days, holidays and time zone.
- Colours: up to 50% green, to 75% blue, to 90% amber, to 100% red, after that dark red. Always with an icon and words.
- Reminders at 50, 75, 90 and 100% and repeatedly after the deadline. The Admin is told from 90%, the Super Admin from 100%. Each step is sent once.
- Vendors have their own clocks. They never pause or change the client's TAT.
- Bids from before this version have no TAT. It can be set on the bid. Imports and SAMPFORCE rows older than 24 hours get none either.
- Bids closed without a quotation (No bid, Cancelled) are not counted in the compliance.

## Vendors

- Priority 1 Strategic, 2 Preferred, 3 Regular, 4 Backup. A priority set by hand is locked. The automatic ranking is off by default and never touches locked vendors.
- The ranking value, which drives the automatic priority, uses only what happened: answers, punctuality, costings, selections, finished orders and quality score. Criteria without data are left out.
- SampBidX compares costings but never selects a vendor.
- Imports are checked row by row before anything is saved. Known vendors are skipped unless updating is chosen, and empty cells never delete anything.

## PM Dashboard

Reads projects from SAMPTREK and cannot change them. Interface: [SAMPTREK-PM-DASHBOARD-API.md](integrations/SAMPTREK-PM-DASHBOARD-API.md). Without a connection the page says so and shows no invented figures.

## Rights

| Feature | View | Edit | Full |
| --- | --- | --- | --- |
| `bid_dashboard`, `vendor_dashboard` | Open it | | |
| `pm_dashboard` | Projects of the bids the person can open | | All projects, sync, link |
| `tat` | Timers and report | Set and extend a TAT | Rules, working hours, reminders |
| `vendor_import` | | Import and bulk changes | |
| `dashboard_export` | Excel, CSV and PDF | | |

Sending requests to vendors follows `procurement`, seeing costings follows `view_costs`. Client names are never sent to vendors.
