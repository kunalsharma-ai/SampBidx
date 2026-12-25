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
- Upload a whole card or one segment as HTML, Excel or CSV. Excel and CSV use the columns Panel, Segment, LOI and one column per IR band. *Download* gives the same layout back.
- Every change starts a new draft. The approved version prices bids until the draft is approved.
- A price that comes from the card is marked on the bid and follows LOI, IR, country and sample. A price typed by hand stays.
