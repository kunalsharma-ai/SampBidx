# Clients: one list, several ways in

Clients live in one list, **Clients > All clients & contacts**, `/app/clients` (the old address `/app/dashboards/clients?tab=clients` leads there). Every client shows where it came from: SampForce, a file import,
the client form, or added by hand. A client that arrives from two places stays one client with two labels.

| Page | What it does | Needs |
|---|---|---|
| `/app/dashboards/clients` | The list, forms waiting for approval, filters, archive | View on Clients |
| `/app/clients/new` | Add or edit a client in four short steps, with a live card | Edit on Clients |
| `/app/clients/:id?tab=contacts` | Contact Directory of one client, see [CLIENT-CONTACTS.md](CLIENT-CONTACTS.md) | View on Client Contacts |
| `/app/clients/import` | Excel or CSV import, see [IMPORTS.md](IMPORTS.md) | Import Clients and Edit on Clients |
| `/app/dashboards/clients?tab=sources` | The state of each source and how to connect it | View on Clients |

Rights are checked by the API, not only hidden on the page.

## How a client is recognised

In this order: SampForce id, website, tax ID, registration number, name (without endings such as Ltd or GmbH).
The rules are in `packages/core/src/clients.ts` and are the same for all sources.

## SampForce

- Runs when a Super Admin presses "Read now", every 15 minutes to 24 hours when automatic sync is on, and on signed webhooks.
- Empty fields are filled. A value SampForce sent earlier is updated when SampForce changes it.
- A value a person wrote in SampBidX is never replaced. The client page shows the other value with "Use this value".
- Nothing is emptied because SampForce sent an empty field. Contacts a person removed do not come back.
- `merged_ids` lets SampBidX follow two SampForce clients that were merged. `archived` is shown and does not archive the client here.
- SampForce shows as connected only after a real, authenticated test has passed. See `integrations/SAMPFORCE-SETUP.md`.
- What the SampForce team has to build: `integrations/SAMPFORCE-CLIENTS-MASTER-PROMPT.md`.

## File import

Up to 5,000 rows and 8 MB per file. Column names are recognised and can be changed.
Several rows with the same company add several contacts; contact type, alternative e-mail, second phone, WhatsApp,
location and notes have their own columns. Nothing is saved before the check
step. Rows that match a client can complete its empty fields, create a separate client, or be left out. A report with
the result of each row can be downloaded, and the history keeps who imported what.

## Client form

The public form (`/f/<token>`) saves an onboarding record, not a client. It joins the list when a person approves it,
as a new client or linked to one that exists. Unsent answers are kept in the visitor's browser tab, without tax and bank
details. Only `/f/…` may be embedded in another website; every other page refuses to be framed.

## Database

Migration `20261226150000_client_sources` adds the source columns on `Company` and the table `ClientImport`.
It labels existing clients from what is already recorded about them. The rollback is in `apps/api/prisma/rollback`.
