# Bid pricing: rate cards and vendor quotations

Step 3 of a bid asks **How would you like to prepare your bid pricing?**

| Way | What happens |
| --- | --- |
| Manual Pricing | SampBidX calculates the price from the approved rate cards. No vendor is needed. |
| Vendor-Assisted Pricing | Vendors are asked for a quotation, and the price is built on the one a person chooses. |

Both lead to the same steps: cost, internal expenses, profit, "Use this price for the bid", check of the PDF (approval), e-mail to the client. What was entered in one way stays when the other is chosen. Replacing a price that is in use asks first. Prices can still be typed by hand.

## How a rate card is found

`packages/core/src/bidCosting.ts` compares every active, approved card with the bid: service, country, region, currency, client category, project type, business unit, LOI, IR, sample and dates. The order that decides between several fitting cards is set in Settings, Bidding rules. "Why this rate card" on each line shows the reasons.

- Bids of other industries are priced per unit (hour, month, project). A card for one product comes before the card of its service, and a price of another unit is never used. See `CATALOGUE.md`.
- Expired, switched off, archived and draft cards are never used.
- Without a fitting rate the page says "No applicable rate card found." Nothing is estimated. The user can enter a rate with a reason, ask an Admin for a card, or ask vendors.
- A bid keeps the version it was priced with. A newer card only shows a notice with the difference; "Recalculate with the latest card" is a decision of the user.
- Files: .xlsx, .xls, .csv, .docx, .html and PDF with real text. A scanned PDF is refused. The original file is kept with the version.
- **Prices of a real organisation never belong in this repository.** Tests use invented figures.

## Vendors

Shared links, the quotation page, comparison and selection: [VENDOR-QUOTATIONS.md](VENDOR-QUOTATIONS.md).

- Several vendors can be asked at once. Each gets an e-mail of its own with a personal link. The same request is never sent twice.
- Before sending, the text is checked for the name and addresses of the client and for the names of other vendors.
- A quotation comes in through the vendor's link, by hand, or from a saved e-mail (.eml). SampBidX does not read any mailbox.
- Every version of a quotation is kept. The comparison never chooses a vendor by itself.
- E-mails to vendors are not part of the client's correspondence: the bid dashboard shows them as vendor activities, only to people who may see vendor quotations.

Calculation: chosen quotations (100,000) + own expenses (10,000) = 110,000; markup 20% = 22,000; price before tax 132,000.

## What the client gets

Only services, quantities and prices. Vendor, cost, markup, margin, rate card and notes stay on the server for everybody without the right to see them, and are never part of a quotation, its PDF or an e-mail. Lines are rounded so that their sum is exactly the price, so a price per unit can have up to five decimals. "Show the client one price for the whole project" avoids that.

## E-mails

- One list of templates for all business e-mails (Email Center, Templates), grouped by client, vendor, follow-up and own categories. Built-in templates can be changed or duplicated.
- "Logo and company design" can be switched off for each e-mail.
- **The quotation PDF is attached by default to every e-mail about a price**: quotation, composer and follow-up. It can be switched off for one e-mail.
- An e-mail with an unfilled placeholder or the sample sentence is not sent.
- A draft of the quotation e-mail is kept with the bid until it is sent.

## Rights

| Right | Allows |
| --- | --- |
| Manual Pricing (rate card) | Price from rate cards; edit: change a rate by hand with a reason |
| Vendor-Assisted Pricing | See vendor quotations; ask one or several vendors, send, record |
| Compare Vendor Quotations | Compare; edit: choose or reject |
| Markup and Profit on Bids | Decide markup, margin and contingency |

They are checked by the API (`common/route-access.ts` and inside `costing/`). Limits for changes by hand are in Settings, Bidding rules.

## Database

Migrations `20261229090000_bid_costing` and `20261229100000_quotation_draft`. Existing bids and rate cards stay as they are.

## Not covered

No mailbox reading (IMAP). The text of the ready templates is English. Not tried with a live Gmail or Outlook account, Safari, Firefox or a real phone.
