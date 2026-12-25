# One bid, Master Data and segment-wise rate cards

## One bid
- People see only **Bids**. A new bid takes its number (`BID-year-0001`) first, then client, project, countries and files, all on one page (`/app/bids/new`).
- In the database a bid keeps a request record (`Rfq`) with the same number: stage, owner, lock, team, history and vendor lists live there. Title, client, industry and deadline are kept the same on both.
- A request from the client portal, the inbox, an import or SAMPFORCE waits in the bid list as **New request**. *Prepare bid* opens the form filled in and keeps the number.
- Records made before this change keep their old number (`RFQ-…`). Nothing is deleted.
- Pasted text is read by fixed rules (`requestDetails`, `segmentInText`). A segment is filled in only when exactly one fits.
- *Apply to…* under each column sets a value for all countries, selected countries or only empty cells. Locked countries are skipped.

## Master Data
- `MasterItem` holds the closed lists (`packages/core/src/masterData.ts`). Everyone who may edit bids, requests or clients can add an entry from any dropdown; Admins and Super Admins rename, remove and restore.
- The first time an organisation opens the lists, its existing values are brought in: Industry studio names, industries used on bids and clients, catalog items (name, SKU, unit, selling price, currency), contact designations and project categories.
- The Industries and Catalog pages are gone and their addresses lead to Master Data. Their tables stay in the database, including purchase costs, tiers and stock, which Master Data does not show.

## Rate cards
- A card holds segments (panel, name, LOI bands, IR bands, prices, feasibility) and country multipliers. Price = segment price × country multiplier.
- Upload a whole card or one segment as HTML, Word (.docx), Excel (.xlsx) or CSV. Tables use the columns Panel, Segment, LOI and one column per IR band. In Word and HTML, a table without a Segment column takes its name from the heading above it ("Panel / Segment"). *Download* gives the same layout back.
- Every change starts a new draft. The approved version prices bids until the draft is approved.
- A price that comes from the card is marked on the bid and follows LOI, IR, country and sample. The price and feasibility stand next to LOI and IR on the country list. Typing another price there keeps it as the bid's own price until *Use card price* is chosen.
- Everything on a card is changed on the screen: prices, feasibility, segment names, LOI and IR bands, countries, name and currency. Changes are a new draft; *Approve and use in bids* puts them into use, and *Versions* brings an earlier one back. No files on the server and no code change are needed.
- A customer's real rate card must never be committed to this repository.

## Fees, tax, advance payment and terms
- A Super Admin sets the defaults once under **System > Bidding rules**: project minimum fee (PMF), project setup fee, advance payment and tax rates by country. No rate is built in. They are stored in `tenant.settings.bidOps.quoteDefaults`.
- A bid takes these defaults when it gets its first price. Afterwards they are changed on the bid's **Pricing** tab. The tax is the one of the **client's** country; the tab offers it again when it differs.
- The minimum fee counts for the **full project** or **per country**. It is compared with the price after discounts, before setup fee, other charges and tax. Per country, single countries can have a fee of their own.
- Tax = rate × (price after discounts + minimum fee adjustment + charges marked *Taxed*). The advance payment is a share of the grand total or a fixed amount, and the balance is printed under it.
- **Terms**: by default all approved clauses that fit the bid are printed. On the **Quotation** tab people can choose clauses; mandatory ones always stay. A change after approval needs a new approval.

## Feasibility
- The Feasibility column takes a number, **Best efforts** or **Pass**.
- **Pass** or **0**: the country stays on the quotation as not quoted. It counts as zero and needs no price or cost, and no minimum fee is added for it.
- **Best efforts** is printed next to the country and is priced on the full sample. A number below the sample shows a warning and does not change the price.
