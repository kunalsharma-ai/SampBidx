# Client Dashboard, Client 360 and Vendor 360

Everything about clients is in the section **Clients**, everything about vendors in the section **Vendors**. Opening one company from any list leads to its own dashboard.

| Page | Address |
|---|---|
| Client Dashboard: overview, form submissions, SampForce and imports, agreements, opportunities, alerts | `/app/dashboards/clients` |
| All clients, and the contacts of all clients | `/app/clients`, `/app/clients/contacts` |
| One client | `/app/clients/:id` |
| Vendor Dashboard, with dependency, agreements and compliance, alerts | `/app/dashboards/vendors` |
| One vendor | `/app/dashboards/vendors/:id` |

Nothing is entered twice. The pages read the bids, requests to vendors, orders, invoices, contacts, follow-ups, mails and evaluations that exist already, and the buttons open the forms that exist already.

## Figures

`packages/core/src/profile360.ts` defines each figure once: what is counted, which date decides about the period, and the records behind it. The figure, its chart, the list that opens and the export all use that definition, so they always agree.

- Quoted, awarded, invoiced, received and outstanding money are separate and are never added together. Awarded business is never the sum of submitted quotations.
- Amounts stay in their own currency; the total in the reporting currency uses the latest exchange rate. A currency without a rate is named and left out.
- Missing data shows a dash and the reason, never zero.
- Service category, methodology, project type and commercial specification are separate groups and filters.
- Somebody who may open only their own bids sees figures of those bids, and the page says so.
- **Client lifetime value** = awarded so far + the next 12 months at the pace of the last two years. It appears after two won bids and half a year of history.
- **Vendor Reliability Index** weighs quotation response, delivery punctuality, quality acceptance, pricing accuracy and compliance. Parts without data are left out and the share of weights with data is shown.
- **Opportunities and dependency** shows how much depends on one client or vendor, who else could do the work, and who has become quiet.

## Commercial terms, documents, bank details

- Terms are versions with a start date. A new version never changes an earlier one, and each bid or order shows the terms that were valid on its day. Special arrangements for certain projects stand beside the standard terms.
- Documents keep every version, with signing status and dates. Reminders appear before they end.
- Bank details of vendors are encrypted and hidden until opened. Every opening and change is logged with person and time. They are never part of a report.

## Alerts

Rules, limits and required documents are set under Reports and settings. Alerts are refreshed when a page is opened and by the regular job.

## Rights

All checks are made by the API; an action somebody may not use is also absent from the page.

| Feature | Opens |
|---|---|
| `client_terms`, `vendor_terms` | Tax, payment and billing terms |
| `client_documents`, `vendor_documents` | Agreements and documents |
| `vendor_bank` | Bank details (given on purpose, not part of a level) |

Money, contacts, intelligence and exports follow the features that exist already.

## Not available

- There is no accounting system. Invoices and payments are the ones recorded here or reported by SampTrek; advances and part payments to vendors do not exist as data.
- The mailbox is never read. Replies count when somebody records them or they arrive through a portal.
- Meetings and calls appear when they are recorded as a follow-up or note.

## Database

Migration `20261229090000_profile_360`, rollback in `apps/api/prisma/rollback/`.
