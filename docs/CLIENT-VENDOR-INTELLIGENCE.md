# Client Relationship Intelligence and Vendor Performance Intelligence

Every client and vendor gets a class from recorded business. Nothing is typed in by default, and nothing is guessed: a figure without a source stays empty.

## Pages

| Page | Address | What it does |
|---|---|---|
| Clients | `/app/dashboards/clients?tab=clients` | Labels on every card and row, filters, export, import |
| Client intelligence | `/app/clients/intelligence` | Dashboard, ranking and list (`?view=list`), comparison (`?view=compare&compare=id,id`) |
| Classification rules | `/app/clients/rules` | Classes and conditions for clients |
| Client profile | `/app/clients/:id` | The Client 360 dashboard, see [PROFILE-360.md](PROFILE-360.md); the class with its reasons is the tab Classification |
| Vendor directory | `/app/vendors` | Labels, filters, export, import |
| Vendor intelligence | `/app/vendors/intelligence` | As for clients, with the score out of 100 |
| Evaluations | `/app/vendors/evaluations` | Ratings waiting for a decision, approved and refused |
| Classes and score rules | `/app/vendors/rules` | Classes, conditions and weights |

The labels also stand in the bid and request lists, on bids, on the Bid and Vendor Dashboards and in the tables of Analytics.

## How a class is found

Classes are read from top to bottom, and the first one whose conditions hold is given. A figure nobody recorded never fulfils a condition. Classes marked with *history* need the minimum number of requests first.

### Clients, standard rules

Activity period 12 months, at least 2 requests, amounts in the reporting currency.

| Class | Short | Conditions |
|---|---|---|
| Dormant Client | Inactive | No activity for 180 days |
| New Client | New | Known for up to 90 days, at most 2 requests |
| Platinum Partner | Premium | 250,000 awarded, 5 projects, 1 of them in the period, 70% collected |
| Strategic Partner | Strategic | 100,000 awarded, 3 projects, 1 in the period, 4 requests in the period |
| Gold Partner | Regular | 40,000 awarded, 3 projects, 1 in the period |
| Silver Partner | Regular | 10,000 awarded, 1 project, 1 request in the period |
| Emerging Client | Growing | First request within a year, 2 requests, 1 project |
| Active Client | Active | 3 requests in the period, the last within 90 days |
| Occasional Client | Occasional | 1 request in the period, the last within 120 days |
| Low Engagement | Low activity | Any request |

A client with 20 requests and no award is an Active Client. The collected share counts only when SampTrek reported payments.

### Vendors, standard rules

| Class | Short | Conditions |
|---|---|---|
| Inactive Vendor | Inactive | Switched off, or no activity for 180 days |
| Improvement Required | Improve | Score below 50 |
| Elite Partner | Exceptional | Score 88, 5 completed orders, quality 85, delivery 90 |
| Preferred Partner | Preferred | Score 75, 3 completed orders, delivery 80 |
| Premium Vendor | Quality | Quality 85, 2 completed orders, score 65 |
| Reliable Vendor | Reliable | Score 65, delivery 75, communication 70 |
| Competitive Vendor | Value | Cost 90, 3 quotations |
| Emerging Vendor | Rising | Known for up to 180 days, 1 quotation, 60% answered |
| Active Vendor | Active | 2 answers, activity within 90 days |
| Under Evaluation | Review | Everybody else |

### The vendor score

Quality 25, on-time delivery 25, response time 15, cost 15, completion 10, communication and reliability 10. Parts without data are left out and the rest is weighed again. Below 3 records, or with less than 60% of the weights covered, the page says *Insufficient data*.

- Quality comes only from evaluations that a person with the right approved. A quality number typed into the vendor form does not count.
- Cost compares quotations for the same request in the same currency. A low price can never lead to Elite, Preferred, Premium or Reliable by itself.
- The older *ranking value* under Vendor Management > Performance & history > Ranking rules still exists, and only drives the automatic priority.

## Changes of a class

An upgrade counts at once, a downgrade after 14 days (both can be changed). The history keeps every change with time, old and new class and the reason. A class set by hand needs a reason and stays until somebody returns it to automatic. Owners and Super Admins get a notification.

## Money

Potential, awarded, confirmed, invoiced, collected and pending stay separate figures. Potential is an estimate from open quotations. Confirmed comes from SampTrek. Invoiced and collected come from the entries of the Revenue & Performance Hub, which include payments reported by SampTrek. No invoicing system is connected. Amounts are converted only with a stored exchange rate; without one they are left out and the currency is named.

## Rights

| Right | Feature |
|---|---|
| See classes and dashboards of clients / vendors | `client_intelligence`, `vendor_performance` |
| See client value | `client_value` and `view_selling` |
| See the value of vendor orders | `view_costs` |
| Export | `client_export`, `vendor_export` |
| Set the Business Relationship Owner (a person of the directory, see [PERFORMANCE-HUB.md](PERFORMANCE-HUB.md)) | `client_ownership` |
| Evaluate / approve and adjust | `vendor_ratings` Edit / Full |
| Set a class by hand | `partner_classes` |
| See / change the rules | `partner_rules` View / Edit |

The API checks each of them, leaves out amounts a person may not see, also in reasons and files, and writes changes and downloads to the audit log.

## In the code

`packages/core/src/partnerRules.ts` (figures, classes, score) and `partnerFacts.ts` (figures from records), `apps/api/src/partners` (snapshot, history, addresses, nightly job), `apps/web/components/features/partners`. Tables: `PartnerStanding`, `PartnerEvent`, `VendorEvaluation`. Migration `20261228090000_partner_intelligence`, with a rollback.
