# Analytics & Business Intelligence

Eleven pages. The overview, bids, won and lost, revenue, costing, efficiency and reports are in the section **Reports & Analytics**. The page about clients is in **Clients > Client intelligence**, the one about vendors in **Vendors > Vendor performance**, the one about employees in **Team & Performance > Productivity & Performance**, the one about projects in **Bids & Projects > PM Dashboard & projects**. They replace the separate Analytics, Lost bids and Reports pages. The operational pages (Bid, Vendor and PM Dashboard, bids, vendors, costing, TAT management) stay where they are; every figure links back to their records.

## Pages

| Page | Address | Right |
| --- | --- | --- |
| Executive Overview | `/app/analytics` | `bi_overview` |
| Bid Analytics | `/app/analytics/bids` | `bi_bids` |
| Lost & Won Bid Analysis | `/app/analytics/won-lost` | `lost_analysis` |
| Vendor Performance Analytics | `/app/analytics/vendors` | `bi_vendors` |
| Costing & Profitability | `/app/analytics/costing` | `bi_costing` |
| Revenue & Turnover | `/app/analytics/revenue` | `bi_revenue` |
| PM & Project Analytics | `/app/analytics/projects` | `bi_projects` |
| TAT & Operational Efficiency | `/app/analytics/efficiency` | `bi_tat` |
| Employee Analytics | `/app/analytics/employees` | `bi_people` |
| Client & Business Analysis | `/app/analytics/clients` | `bi_clients` |
| Custom Reports & Data Export | `/app/analytics/reports` | `reports` |

`/app/reports` and `/app/lost-bids` lead to the new pages, so old links and e-mails still work.

## How a figure is made

- **One bid is one record.** Revisions, reopened bids, several countries or several vendor requests never make it two.
- **Each figure uses the date of its own event:** receipt, submission or decision. "This year" is counted in the organisation's time zone.
- **Figures, charts, lists, exports and scheduled reports use the same definitions** (`packages/core/src/bi.ts`). The list behind a figure has exactly as many rows as the figure says. A test checks this on every page.
- The question mark beside each figure and chart shows its definition. If something is not recorded, the page shows a dash or says so.

| Figure | Definition |
| --- | --- |
| Win rate | Won / (won + lost), by decision date. Open, cancelled and rejected bids are not counted |
| Won | Includes partial awards and bids that became projects |
| Bids processed | First quotation sent, or closed without a quotation |
| TAT compliance | Finished in time / all measured. Cancelled and rejected bids are not measured. This is the client's clock, never a vendor's timer |
| Vendor response rate | Requests answered (costing or decline) / requests sent |
| Project closure rate | Projects created in the dates that are completed or closed by now / projects created |
| Estimated gross profit | Awarded value without tax minus the cost sheet; a partial award carries its share of the cost |
| Actual gross profit | Only when the project is finished and the vendors have invoiced |

## Money

- Every amount says what it is: Quoted, Confirmed (not invoiced), Lost, Estimated, Ordered, Actual, Collected or Outstanding. Received or submitted bids are never revenue.
- Currencies are added only after conversion with the organisation's exchange rates, and the original amounts stand below the total. A currency without a rate is left out of the total and named.
- **Invoiced revenue is not shown**, because no invoicing system is connected. Collected and outstanding amounts come from SAMPTREK.

## Vendor ranking

Eight criteria: answers, answers in time, costings sent, price, feasibility, completed orders, selection and quality. The person sets the weights on the page. A vendor needs at least three requests in the chosen dates (adjustable) to be ranked. Price alone never decides, and no vendor is chosen automatically.

## Access

- The pages need `bi` and the right of the page. Super Admins set both under People, teams & access.
- Everybody sees only records they may open anyway. Members see only themselves in Employee Analytics.
- Selling prices, purchase costs and margins need their own rights. The server leaves hidden values out of pages, lists, files and schedules, and the page names what is missing.
- Files need the dashboard export right.
- The activity log records exports, changed win and loss reasons, and views of Costing, Revenue, Vendors and Employees (once an hour per person and page).

By default, Super Admins and Admins have all pages. Members have Bid Analytics, Operational Efficiency and Employee Analytics (their own).

## Reports, files and schedules

- Every page exports to PDF and Excel, every list to CSV and Excel, and every chart to PNG and SVG.
- A page can be saved with its dates and filters, shared in the organisation, and sent daily, weekly or monthly. Each recipient gets a file made with their own rights.
- The custom report builder has the same filters: client, vendor, Bid ID, country, methodology, study type, employee, project status, financial status and TAT status.

## API

`GET /bi/sections`, `/bi/options`, `/bi/pages/:key`, `/bi/pages/:key/export`, `/bi/records`, `/bi/records/export`; `GET` and `PATCH /bi/bids/:id/reason`.

Migration `20261226180000_analytics_bi` gives existing organisations the new rights. Rollback: `apps/api/prisma/rollback`.

## Limits

- SAMPTREK was tested only against a simulated server.
- Definitions behind the question marks and the sentences under "What stands out" are English only. Page labels are translated.
