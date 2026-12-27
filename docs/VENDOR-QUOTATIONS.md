# Vendor quotations and pricing analysis

Ask many vendors for a price, collect their quotations and decide. All quotations of a bid stand in one place, whichever way they came.

| Where | What |
|---|---|
| Bid, button "Get Pricing from Vendors" (also in the pricing step) | Choose the way: e-mail to chosen vendors, one link for chosen vendors, public link |
| Vendor Management > Vendor Quotations & Pricing Analysis, `/app/vendors/quotations` | Every request of every bid with its figures |
| `/app/vendors/quotations/:id` | One request: Go or not, Compare, Vendors, Clarifications, Invite and share, Activity, Rules |
| `/quote/:token` | Shared link. The vendor confirms an e-mail address with a code, a new company registers |
| `/v/:token` | Personal link of one vendor, without a code |

## Links

- **Personal link**: one vendor, for e-mail or WhatsApp.
- **Link for chosen vendors**: one address for all vendors of the request. Only addresses known for those vendors get in, after a six-digit code.
- **Public link**: anybody with an e-mail address. It needs a clear yes, ends with the deadline at the latest and takes at most 100 vendors unless changed. A new company becomes a vendor record in the state "Pending": it can quote, but it cannot be selected before a person approves it, joins it with a known vendor or refuses it.

There is one open link of each kind per request. "Replace link" makes the old address useless at once. Tokens are kept as a hash for finding them and encrypted for showing them again. Codes, sign-ins and registrations are limited per address and per network, and forms that are filled in too quickly are refused.

## What a vendor sees

The request, the own company details, the own quotation with its versions, the own messages. Never the client, the bid price, other vendors, scores or notes. Texts that contain the name of the client are refused before they are sent. Everything a vendor gets is built by `VendorSideService.view`.

Corrections of company details belong to the quotation. The vendor record changes only when somebody edits it.

## Quotation form

Quick, Standard or Complete, or an own choice of questions (`packages/core/src/quoteSpace.ts`, `QUOTE_FIELDS`). The questions are locked once a vendor has answered. Drafts are saved while typing. Every quotation gets a number (`VQ-2026-0001`), a time and an acknowledgement by e-mail, and is then locked. A new version needs the buyer's request, or the rule "Vendors may send new versions without asking". Old versions stay.

## Assessment

`scoreQuotes` and `vendorVerdict` work only with facts on record: price in the currency of the bid, sample covered, duration, performance and quality scores, finished orders, documents, advance payment. A criterion without facts is left out and says so. Weights come from the request, else from the standard template of the organisation, else "Balanced". Marks of colleagues replace the calculated points.

"Good to go", "Check first" and "Better not" come from fixed rules, with the reasons listed. No outside service is asked. Another currency counts only when an exchange rate is stored.

**Nothing is selected automatically.** "Select Vendor for This RFQ" needs a person and a reason. It stores the comparison of that moment and keeps all other quotations. The costing of the bid and the client quotation do not change; the price is taken over in the pricing step, by hand.

## Reminders

Set per request: first and second after some days, the last some hours before the deadline, to vendors that got the request and have not answered. "Send reminder" does it by hand, at most once an hour per vendor.

## Rights

`vendor_pricing` (ask, send), `vendor_compare` (compare, evaluate, select, scoring, export), `vendor_links` (new: see, create and close shared links). Margin needs `view_selling` and `view_margins`. The Console can switch all of them off per organisation; without `vendor_links` shared links stop at once.

## For other parts of the application

- `components/features/quotes/portal/VendorSpace.tsx`: `VendorSpaceAt({ base })` shows the whole vendor side for any address that offers the same routes as `/public/vendor/:token`.
- `VendorSideService` does the work behind it, `QuotesService.onRequestSent` tells when a vendor got a request.

Migration `20270102090000_vendor_quotations` only adds tables and columns.
