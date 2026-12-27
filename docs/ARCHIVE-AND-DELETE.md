# Archive and permanent deletion

Every record can be archived and, from the archive, deleted for good. The same window, the same archive list and the same rules are used everywhere.

## How it works

1. **Archive or delete** on a record, or on everything ticked in a list, opens one window with two choices.
2. **Move to archive**: the record leaves every list, dashboard and report. Restoring it brings it back.
3. **Delete permanently**: the record goes to the archive first. The window then shows what is deleted with it and what stays, and asks for a reason, the name of the record (or `delete 3 bids` for several), and for clients, vendors, bids and people also the person's own password. Whoever stops here leaves the record in the archive.

The archive of a page is under **Archived** on that same page. There is no new menu entry. It shows who archived a record, when and why, and can restore or delete several at once (up to 200).

| Records | Where | Needed to archive and restore |
| --- | --- | --- |
| Clients | Clients | Full on Clients |
| Vendors | Vendor directory, vendor page | Full on Vendors |
| Bids and requests | All bids, RFQ management, bid page | Full on both bid rights, and the bid must be one the person may change |
| People: Members, Admins, Super Admins | People | Edit on users, and only people the person may manage |
| Teams | Teams | Super Admin |
| Rate cards, clauses, text templates, saved reports | Their pages | Edit (Full for mandatory clauses) |
| Contracts, workflows, onboarding forms | Their pages | Full |
| Vendor requests, purchase orders | Vendor RFQs, Purchase orders | Edit on Procurement, for orders also purchase costs |
| E-mail templates, business documents, themes, shared parts | Templates & Design Studio | As before in the studio |
| Entries of Master Data | Master Data, "Show removed" | Full on Master Data |

**Permanent deletion** needs the right **Permanent Delete** on top. Super Admins always have it. A Super Admin can give it to an Admin under **Roles and access** or for one person. Members cannot get it, and no ready-made role contains it.

Somebody whose single actions leave out **Delete** for a part of the application can neither archive nor delete there, whatever their level. The table is `RECORD_ACTIONS` in `packages/core/src/records.ts`.

## People

Nobody can archive or delete their own account, the primary Super Admin, or somebody they may not manage. When a person is deleted, the window asks who takes over the open bids, follow-ups and tasks. Without a choice, requests go back to "not assigned" and the rest moves to whoever deletes. Past work keeps the name of the person; everything else about the account is erased and the e-mail address can be used again.

People whose access came from an archived or deleted administrator move one step up and keep exactly the access they had.

## What goes and what stays

- **Bid**: goes with its countries, prices, quotation versions, PDFs, files, vendor requests and quotations, chats, follow-ups, planned e-mails and drafts. Purchase orders, sent and received e-mails and projects already in SampTrek stay without the link.
- **Client**: goes with contacts, documents and own templates and terms. A client with bids can only be deleted together with them, after an extra tick.
- **Vendor**: goes with its contacts, quotations, orders and invoices. The preview names the numbers.
- An archived bid sends nothing: planned e-mails and follow-ups are paused and stay paused after a restore, so that a person starts them again on purpose.
- Predefined entries of Master Data can be removed from the lists but not deleted.

The preview is a real run in the database that is rolled back, so its numbers are the ones of the deletion. The deletion is one transaction: everything goes or nothing does.

## Traces

`AuditLog` records archive, restore, deletion and refused deletions. `DeletedRecord` keeps the name, number, reason, person, time and counts; the database refuses to change or remove its rows. It also remembers the SampForce or form number, so that the next sync does not bring a deleted record back.

## For developers

- `packages/core/src/records.ts`: kinds, words and the confirmation phrase.
- `apps/api/src/records/kinds.ts`: rights and rules per kind. `removal.ts`: what goes with a record. `records.service.ts`: the flow. A new kind needs an entry in these files and in `components/features/records/rights.ts`.
- `/api/records/archived`, `/archived/counts`, `/preview`, `/archive`, `/restore`, `/delete`.
- Web: `WithArchive`, `RecordActions`, `BulkRemove`, `ArchivedBanner` and `ArchivedList` in `components/features/records`.
- Migration `20261227180000_archive_and_delete`, with a rollback.

Not covered: support tickets and SampTrek projects (they belong to other systems or are the record of a conversation), and the Console, which has its own archive for organisations.
