# Industries, products and services

A new bid starts with the industry. Products (SaaS), services, project questions and rate cards follow from it. All of this is data: nothing on these pages is a fixed list in the web app.

## Two catalogues
- **Global catalogue** (`CatalogueEntry`): one repository of industries, categories, products, services, sub-services and fields, kept by the Console. The first edition is `apps/api/assets/catalogue/catalogue.json`; raise its `edition` to ship more entries.
- **What a client may use**: grants per client. Industries, products and services must be shared one by one or as a package. Categories, sub-services and fields follow what they belong to, unless the Console switches them off for this client.
- The **client's own switches** come on top. A Super Admin can switch off what the Console shared and add services of the organisation. They can never switch on, see or search something that was not shared.
- Existing and new clients start with **Market Research** only. Change it for new clients in *Industries and services > Sharing with clients > Package for new clients*, and for one client on its page, tab *Industries and services* (*Share everything* does it in one click).
- Common lists (languages, units, currencies and so on) are opened, locked and closed in the Control Center, see [FEATURE-CONTROL.md](FEATURE-CONTROL.md). There is no second switch here. A methodology disappears together with the services that stand for it.

`CatalogueService.enabled(tenantId)` is the one place that answers "what may this client use". It is read from the database on every call, so a change counts at the next click, also in open sessions and for direct API calls. Use it for every new feature that offers industries or services.

## On a bid
- `industryKey`, `productKeys` and `serviceKeys` hold the choice; `scope` holds the names and answers of the day, so an old bid reads the same after a rename or after access is taken away.
- What is already on a bid may stay when it is no longer shared. It cannot be added again.
- Market Research keeps its own form (target groups, sample, LOI, IR). Other industries use service lines: service, product, country, unit and quantity.
- Fields: 14 types, options, defaults, mandatory, follow-up fields, order, who fills them in, and whether they are for the team only (never in the PDF).

## Rate cards
- The key of a card is `cat:<service>` or `cat:<service>@<product>`. A card for the product wins over a general one.
- Unit, country and quantity must fit. The bid says why a price was taken. Without a fitting card it says so and leaves the price empty; a price is then typed in or asked from a vendor.
- Files: Excel or CSV. Columns are matched by name and can be changed by hand before saving.

## Rules
- Addresses: `/catalogue` (client) and `/console/catalogue` (Console). The first is in `route-access.ts`; both are in the registry of the Control Center.
- Clients and vendors are imported and exported in their own sections, never in Master Data.
- An entry can be deleted only while nothing uses it. Otherwise deactivate it.
- Every change by the Console is in its audit log.
- Never put real prices or a customer's rate card into this repository.

Migration `20261228200000_catalogue`; rollback in `apps/api/prisma/rollback`.
