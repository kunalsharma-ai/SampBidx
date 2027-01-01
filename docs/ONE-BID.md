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
- **Predefined lists** (industries, business categories, company types, company sizes, departments, designations, time zones, email patterns) are in `apps/api/assets/master/predefined.json`. Every organisation gets them once, the first time it opens its lists after an update. An entry that exists already, also in another spelling ("Food & Beverage" and "Food and Beverages"), stays as it is and is not added again. Entries that the source marks inactive arrive as removed and can be restored.
- **Designations follow the department.** A form offers only the designations of the chosen department; search, count and "Add new" stay inside it. Without a department the field waits ("Select department first"), and another department clears the designation. Saved contacts keep what they have. A title that exists already is added to one more department by typing it there. Pass `department` to `MasterOne` in every form that has both fields, and clear the designation where the department changes.
- To ship more predefined entries, extend the file and raise `EDITION` in `apps/api/src/master/master.ts`. `tenant.masterListsVersion` holds the edition an organisation already has.
- **States and cities** are one shared table (`Place`), filled from `places.tsv.gz` when the API starts for the first time. An organisation only stores what it adds, renames or removes. Choosing a city fills in state, country and time zone.
- Designations, states and cities have thousands of entries, so dropdowns search them on the server (`GET /master/:list/items`).
- **Shared onboarding forms** offer the predefined entries, the program's own defaults and the shared places. Entries an organisation added itself or that came from its records are never shown there, because they can name clients. People type their own value with *Use your own*; it stays in that form.
- Removing an entry only takes it out of the dropdowns. The page first shows how many records use it, and those records keep it.
- Currencies are a list too. Existing organisations get it once, together with the currencies they already use.
- A list can be filled from Excel or CSV, see [IMPORTS.md](IMPORTS.md).
- Countries are part of the program (`packages/core/src/countries.ts`) and are only shown in Master Data.
- The place files were supplied by the customer. Before the data is published elsewhere, check its licence with the supplier.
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
- **Terms**: by default all approved clauses that fit the bid are printed, on a page of their own. While an organisation has not approved any, the built-in clauses are used (`standardTerms`); a payment clause is left out when the bid has its own payment terms or an advance payment. On the **Quotation** tab people can choose clauses; mandatory ones always stay. A change after approval needs a new approval.

## Feasibility
- The Feasibility column takes a number, **Best efforts** or **Pass**.
- **Pass** or **0**: the country stays on the quotation as not quoted. It counts as zero and needs no price or cost, and no minimum fee is added for it.
- **Best efforts** is printed next to the country and is priced on the full sample. A number below the sample shows a warning and does not change the price.

## Quotation PDFs, e-mails and ready-made texts
- Eleven PDF designs (`PDF_THEMES` in `packages/core/src/documents.ts`, drawn in `apps/api/src/documents/pdf.ts`). Everything except the logos is vector drawing with embedded font subsets, so a PDF stays around 50 KB.
- Header: the organisation's logo on the left, the client's on the right. Without a logo the name is printed. Logos are uploaded under **System > Branding**, on the client, or right where the PDF is made. The browser shrinks them; the API takes PNG or JPEG up to 300 KB. A logo that is only a web address is shown in e-mails but not printed: the server never loads pictures from other addresses.
- The grand total is also written in English words (`amountInWords`): under the total in the PDF, in quotation and follow-up e-mails, on the quotation and in the client portal. INR, PKR, BDT, NPR and LKR use lakh and crore. Own templates can use `{{grand_total_words}}`.
- The footer prints the company details from **Branding**. The default design is set there too; each quotation can use another one.
- Quotation e-mails show the approved price table and both logos. *Show the price table in the e-mail* can be switched off. Small logos travel inside the message.
- `packages/core/src/mailTexts.ts` holds the ready-made sentences and follow-up messages. They are fixed texts and can be edited before sending.
- Follow-up steps can show the price table and attach the PDF (`prices`, `attachPdf`, `visual`). Both are left out when the sender may not see prices or the quotation is no longer the approved one. Follow-ups that were started earlier stay plain until somebody switches the table on.
- The pictures in `apps/web/public/pdf-designs` show a sample quotation with invented figures. Run `node scripts/pdf-designs.cjs` in `apps/api` after a design or the typeface changes.

## The bid follows the service

The service or methodology of a bid decides what the form asks and what the client reads. `packages/core/src/bidFormats.ts` is the only place that describes the services; the form, the price lines, the PDF, the e-mails, the client portal and the vendor request read it from there.

| Service | Counted in | Fields of its own |
| --- | --- | --- |
| Online, telephone, face-to-face and paper surveys, sample only | completes | segment, LOI, IR |
| Focus group (FGD) | groups | people per group, duration, setting, recruitment, incentive, deliverables |
| In-depth interview (IDI) | interviews | duration, setting, recruitment, incentive, deliverables |
| Online community, diary study | participants | days, tasks per person |
| Ethnography, mystery shopping | visits | duration or cities |
| Transcription, translation, reporting and other services | hours, words or units | language, deliverables |

A methodology added in Master Data that nobody foresaw gets the general format of the study type. Changing the service removes figures that are counted differently, so 300 completes never become 300 groups. "Use the text for this service" on the Quotation tab writes a scope and a methodology text, which can be edited.

## Target groups

A bid can hold several target groups. Each has a name, industry, service, countries, sample, feasibility and price of its own. The first group stays in the values of the country; the others are under `values.groups.g2`, `g3` and so on, and `values.off` marks a country that is only in the later groups. Price lines carry the group. A bid with one group looks and works as before. A study with both quantitative and qualitative work starts with one group for each.

## A rate card for every service

Pricing > Rate cards shows every service with its card, an upload button and an Excel template. Surveys share the segment-wise card unless a survey has a card of its own. All other services have a price list with one price per row (country, audience, range of duration and quantity, price, feasibility). The newest approved card of the service prices the bid. Without a card, or when no row fits, price and feasibility are entered by hand on the bid; a price of another service is never used.

## Drafts, client logo, dates and simple pricing

- **Drafts.** The new bid form saves itself on the server a second after each change and when the page is left (`BidDraft`, `/bid-form/drafts`). Drafts are listed on the Bids page and above a new bid. Only their author sees them, at most 50 each. A draft is deleted when its bid is created. An untouched form leaves no draft.
- **Unsaved changes on an existing bid** (Details, Countries and sample, Pricing) stay in the browser tab until they are saved or discarded. They are not brought back when somebody saved something newer.
- **Client logo.** It can be uploaded while adding a client or next to the chosen client in the bid form. Anyone who may add clients can add a missing logo; replacing or removing one needs the right to change clients.
- **Dates.** Received is now and the submission deadline is the end of today until something else is chosen. A new bid, a changed deadline and a submission cannot be dated back. The server allows one day of room for time zones. Imports and incoming e-mails keep their real dates.
- **Pricing.** The default view asks for quantity and price. "Work out from cost" adds cost and profit, only for people who may see costs. Discount, fees, minimum fee, tax and advance payment are folded lines.
- Project start and Project duration are no longer in the forms. Values already saved stay in the database.

## Five steps from a new bid to the client

1. **Client and project** and 2. **Countries** are the new bid form (`/bids/new`). "Next" on step 2 creates the bid.
3. **Price**, 4. **Check the PDF** and 5. **Send to client** belong to the bid (`/bids/:id/send?step=…`). Steps 1 and 2 can be opened again there. The page of a bid shows its next step with one button.

- **PDF preview.** `GET /bids/:id/documents/preview` draws the present figures without storing a document or using a number. The pages are drawn on the screen with pdf.js, because phones have no viewer inside a page.
- **Confirming the PDF is the approval.** A Super Admin confirms their own quotation in step 4. It is recorded in the approval history and the audit log (`ownQuotation`). "Super Admins approve their own quotations" in Bidding rules switches this off. Admins and Members always need a second person, and step 4 then sends the request and waits.
- **Changing anything after step 4** cancels the confirmation, so the client only ever gets the confirmed figures.
- **E-mail.** It is addressed to the contact chosen on the bid. A failed send stays on the page with its reason. "Send it another way" offers the PDF and "Mark as sent".

## What the PDF takes from the form, and the Word file
- `apps/api/src/documents/project.ts` puts the project category, industries, service, target audience, fieldwork timeline, target completes, description and other requirements into the PDF, and writes the scope of work for the service. Texts typed on the Quotation tab win. The client's budget, the priority and the dates of the request never leave the team. A description that is the client's own pasted e-mail is not printed.
- A PDF of the approved figures is used again only while its texts and terms are the same (`QuoteDocument.contentHash`).
- Service and target audience are asked for once per target group. "Service or audience differs by country" turns them into columns.
- **Word.** `GET /bids/:id/documents/download?format=pdf|docx`, offered in step 4. While the PDF is drawn, every text, box and table row is written down with its place (`WordLayout`), and `word.ts` builds the document from that list: same page breaks, column widths and line heights, real headings and tables, Source Sans 3 embedded. The curved headers are pictures in `apps/api/assets/word`; run `node scripts/word-art.mjs` in `apps/api` after a design was changed. Files of quotations that are not approved are marked "Preview".

## Changing a client and its contacts
People with the edit right for clients change the details and add, change or remove contacts on **Clients** (open a client, then "Edit details" or "Add contact") and with the pencil beside the company on the bid form. Both use `CompanyForm.tsx` and `PATCH /companies/:id`. The form names the contacts it removes (`removedContactIds`), so a contact that a colleague added in the meantime stays.

## Bids without a rate card
Rate cards only save typing; no step needs one. Segment, price and feasibility can be typed on every country row, print in the PDF and Word file as entered, and a typed segment is offered on later bids (`GET /bid-form/segments` marks it `typed`). While a client has no card at all, `POST /bid-form/rates` answers `by_hand` and the form asks for the price instead of a segment.

## Papers and terms of a client
`ClientDocument` holds a client's terms, NDA, MSA, agreements and other files (**Clients**, open a client). The text of the terms is read from Word on the server (`wordText`) and from PDF in the browser, checked by the person, and stored as text. `bidTerms` puts it first and drops the general clauses, except mandatory ones; `render` adds it as a note below the signature of the quotation e-mail, but not to follow-up letters. A new wording archives the one before. The other files follow the rights for clients and are never sent.

## Phone numbers and recipients
`PhoneInput.tsx` puts the country code and flag in front of a number and stores one text, "+91 98765 43210" (`splitPhone`, `joinPhone`). The flags in `apps/web/public/flags` come from country-flag-icons (MIT). `components/ui/CountryFlag.tsx` shows them everywhere: `CountryFlag` for a country (a globe when there is no flag), `RegionFlags` for a region of `COUNTRY_GROUPS`. A `Picker` option shows its picture through `mark`.

`Recipients.tsx` lists the contacts of the client in the e-mail step with To, CC and BCC. A typed address joins the list with Enter, "+" or on leaving the field, and counts as a recipient before that (`withTyped`), so "Send to client" works right away. The first one goes to To, later ones to CC. `typedAddresses` in core reads the text with the same rule as the server. Without a conversation the list starts with the people chosen on the bid. An address outside the directory needs the right to add client contacts, or Full on the mailer.
