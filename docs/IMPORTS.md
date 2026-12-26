# Imports: one wizard for clients, vendors, bids and Master Data

Every list that is worth filling in bulk uses the same engine and the same screens. A new kind needs one entry in
`packages/core/src/imports.ts` and one adapter in `apps/api/src/imports/`; mapping, checks, history and reports come with it.

| Address | What it does |
|---|---|
| `/app/import` | Choose what the file contains |
| `/app/import?kind=clients` (`vendors`, `bids`, `master-data`) | The wizard for that kind. `&list=industries` chooses a Master Data list |
| `/app/import/history` | Every run: file, person, date, rows, result, report. `?kind=` narrows it, and `/app/import?run=<id>` opens one run |

The old address `/app/clients/import` leads to the wizard. Clients, Vendors, Bids and Master Data have a button that opens it.

## The steps

1. **Upload**: `.xlsx` or `.csv`, up to 8 MB. Templates with sample rows can be downloaded as Excel or CSV. If a workbook has several sheets, one is chosen.
2. **Columns**: matched by name, corrected by hand. A required field without a column stops the step.
3. **Check**: every row is shown as new, changed, possible duplicate, known, same as another row, or needing correction, with the reason. A wrong cell can be corrected on the spot.
4. **Import**: the progress is shown. Leaving the page does not stop it.
5. **Result**: added, changed, skipped, duplicate and failed rows, with a report as Excel or CSV. The report can be corrected and uploaded again.

Limits: 5,000 clients, 10,000 vendors, 1,000 bids, 10,000 Master Data entries per file.

## Rules that cannot be switched off

- Nothing is saved before the confirmation, and a run saves everything or nothing (one database transaction).
- A present value is never replaced unless the person chooses "Replace with the values of the file", which only vendors offer.
  Every other choice leaves known records out or fills only their empty fields.
- Bid imports only create new requests. They never change an existing bid. Possible duplicates use the same comparison as every other source.
- Every imported bid needs a Business Relationship Owner from the directory once the directory has an active person. A column, a default for the whole file or the owner of the client can give it; an unknown name stops the row. Estimated value and expected revenue can be imported too.
- The same file cannot be imported twice by accident: the wizard warns, and the API refuses until it is confirmed.
- A locked vendor priority, costs, prices and other restricted values follow the rights of the person, also in a file.
- A value that is not in Master Data is kept on the record. It joins the list only when a person with Edit on Master Data agrees.
- Created records carry the source label *Import*. Each run is in the audit log.

## How duplicates are found

| Kind | Rules (each can be switched off for one run) |
|---|---|
| Clients | Website, tax ID, registration number, name without endings such as Ltd or GmbH |
| Vendors | Vendor ID, email, website, tax ID, registration number, name |
| Bids | Title, client, countries, sample and deadline together |
| Master Data | The same entry in another spelling, such as "Food & Beverage" and "Food and Beverages" |

## Rights

| Right | Also needs |
|---|---|
| Import Clients (`client_import`) | Edit on Clients |
| Import Vendors (`vendor_import`) | Edit on Vendors |
| Import Bids (`bid_import`) | Edit on New Requests |
| Import Master Data (`master_import`) | Edit on Master Data |

A Super Admin grants and revokes them under Roles & Permissions, per role or per person. The API checks them on every call.
Super Admins see all runs, Admins their own and those of clients, vendors and Master Data, Members their own.

People are not imported: each person takes a seat of the plan and gets a personal invitation.

## For other parts of the program

`ImportRun` holds one row per run: `kind`, `fileName`, `createdById`, `createdAt`, `rows`, `added`, `updated`, `skipped` (known records and duplicates), `failed`, `status`.
`GET /api/imports?kind=&status=&page=` lists them, `GET /api/imports/runs/:id` opens one and `GET /api/imports/runs/:id/report?format=xlsx` gives the report.
