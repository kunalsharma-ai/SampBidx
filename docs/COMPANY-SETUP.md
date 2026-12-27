# Company Setup

One place for everything about a company: its profile, the package it bought from the SampBidx team, its limits, its people and the way dates, times and money are shown. In the menu: **Administration & Integrations > Company Setup** (`/app/company`). The SampBidx team works with the same data under **Console > Usage and billing** and in the tab **Company, billing and usage** of a client.

## Pages

| Page | Address | What it does |
| --- | --- | --- |
| Overview | `/app/company` | Plan with countdown, people, features, limits, profile |
| Guided setup | `/app/company/setup` | Eight steps, saved one by one. Optional steps never block the end |
| Company profile | `/app/company/profile` | Names, logo, banner, colours, contact, registration, offices, documents |
| Plan and payments | `/app/company/plan` | Dates, price, agreement, invoices, receipts, other plans on offer |
| Features and limits | `/app/company/features` | Every feature: included, additional, restricted, switched off, requires upgrade |
| Usage | `/app/company/usage` | Used and left for each limit, month by month |
| People and hierarchy | `/app/company/people` | Live counts for each role and who stands under whom |
| Regional settings | `/app/company/regional` | Time zone, currency, formats, working time, holidays |
| Preferences | `/app/company/preferences` | First page for each role, uploads, e-mails about the account |
| Notices, History | `/app/company/notices`, `/history` | What changed on the account, and who changed it |

## Rights

The capability is `company_setup`. **View** opens the pages, **Edit** changes profile, offices and documents, **Full** changes regional settings and preferences and shows prices, invoices and receipts. Super Admins start with Full, Admins with View, Members with nothing. Every address is listed in `apps/api/src/common/route-access.ts`.

## Limits

- Every plan has the total number of users and the storage. The others are optional and empty by default: Super Admins, Admins, new requests, clients, vendors, uploaded files, reports and list downloads.
- A plan sets the values, one company can have its own (`PUT /console/companies/:id/limits`). An empty field follows the plan.
- The database keeps the limits (triggers that raise `sbx_limit:<key>:<number>`), so two people saving at the same moment cannot pass them. The API turns this into a readable answer with the code `limit_reached`. Somebody outside the company, for example in the client portal, learns nothing about the plan.
- Lowering a limit never removes anything. The company only cannot add more.
- Storage stops what people attach. Logos, quotation PDFs, reports, support messages and files sent by clients are never refused. Activity logs do not count.
- Monthly numbers follow the calendar month in the company's time zone and do not fall when something is deleted.
- Warnings come at 70, 85 and 95 %, and at 100 %. The Console changes the first three under **Warnings and invoice sender**. Each level is announced once.

## Time zone, dates and money

Times are stored in UTC. Until a company saves its regional settings every browser shows its own time, as before. After that there is one time zone for pages, date fields, e-mails, PDFs, Excel files, turnaround times and scheduled sending. On the web use `fmtDate`, `fmtDateTime`, `fmtMoney`, `toField` and `fromField` from `lib/format.ts`; on the server use `companyFormat` and the company clock. Never format a date by hand.

The company currency is only the starting value for new bids. Existing amounts keep their currency and are never converted, and amounts in different currencies are never added up.

## Plan, price and invoices

There is no online payment. The Console writes an invoice, marks it as paid, cancelled or paid back, and both sides download the invoice and the receipt as PDF. Numbers run as `SBI-<year>-<number>`. A plan is shown to other companies only when **Offer this plan to companies** is on. Asking for a plan, a feature or a higher limit sends a request to the SampBidx team; nothing changes until the team acts and answers.

## What the Console sees

Counts, limits, the profile, invoices and requests. Never bids, client names, vendor names or prices of a company. Every change is in the audit log and in the company's own history.

## Not available yet

Several legal entities, several workspaces for one company, own document storage, online payment and changing the plan without the SampBidx team. The overview lists them under "Coming later"; they cannot be clicked.

## Adding a limit or a feature

A new limit needs an entry in `LIMITS` (`packages/core/src/companySetup.ts`), a count in `apps/api/src/company/company.service.ts`, a text in `limits.ts` next to it and its trigger in a migration. A new feature appears by itself from the capability list; connect it to a limit in `FEATURE_METER`.

## Migration

`20261228090000_company_setup`, with a rollback in `apps/api/prisma/rollback`. It adds tables and columns and changes no existing record.
