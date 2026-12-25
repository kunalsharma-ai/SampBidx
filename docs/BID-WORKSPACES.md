# Bid work of Admins and Members

They work in the same application, API, database and sign-in as the rest of SampBidX. Every rule below is enforced by the API; the screens only reflect it. Nothing here uses AI or an outside bidding service: e-mail reading, duplicate scores and assignment suggestions are written rules in `packages/core/src/bidOps.ts`.

> Since 25 December 2026 the screens say **bid** instead of RFQ, and both are one record for people. See [ONE-BID.md](ONE-BID.md). "RFQ" below is the request record behind a bid.

## RFQ lifecycle

`RFQ received` → `RFQ registered` → `Under initial review` → `Unassigned` → `Assigned to executive` → `Requirement analysis` → `Vendor coordination` → `Awaiting vendor quotation` → `Costing preparation` → `Quotation preparation` → `Awaiting manager approval` → `Approved for submission` → `Bid submitted` → `Awaiting client response` → `Negotiation` → `Won` / `Lost`. An RFQ can also become `Cancelled`, `No bid` or `On hold`.

- People pick the working stages by hand. The stages from *Awaiting manager approval* to *Won* and *Lost* follow the bid, so nobody can mark an RFQ approved or submitted without doing it.
- A Super Admin can rename every stage, switch off the optional ones (initial review, vendor coordination, awaiting vendor, costing, negotiation, on hold) and set after how many hours a stage raises an alert: **System > Bidding rules**.
- Every move is written to `RfqStageHistory`, which the database refuses to change or delete.

## Receiving RFQs

| Way in | What happens |
| --- | --- |
| Paste an e-mail or open an `.eml` file | Subject, sender, date, sample, LOI, IR, countries and more are read into the form. The original text is kept with the RFQ. |
| **Create RFQ** on a message in the connected inbox | The same, with the message and its attachments. |
| Form | Typed by hand. |
| Excel or CSV import | Preview with errors and duplicates per row. Existing RFQs are never overwritten. |

Before saving, the RFQ is compared with earlier ones (same text, sender, client, title, countries, sample). A likely duplicate is shown with its owner, and saving it anyway needs a confirmation. Two people saving the same request at the same moment are caught too.

## Ownership and locking

- An RFQ has one **owner**. Admins can add collaborators, a backup and viewers. The database allows only one current owner.
- A Member sees their own RFQs, those shared with them and unassigned ones. The Super Admin can let Members read the whole desk (**share records** on the team); this never lets them change other people's work.
- Starting to type reserves the RFQ **and its bids** for that person. Everyone else can read but not save, submit or send. The reservation ends when they finish, or by itself three minutes after they leave the page.
- An Admin (feature `rfq_override`) can take over with a reason. The first editor is told and the takeover is recorded.
- A save based on older data is refused, so nothing is overwritten silently.
- `OwnershipGuard` checks every change under `/rfqs/:id` and `/bids/:id`, including the older routes; the document sender and scheduler use the same service.

## Assignment

1. An Admin assigns from the RFQ, in bulk from the list, or from **Workload**, with internal deadline, priority and instructions.
2. Suggestions rank people by open work points (critical, high and near-deadline RFQs count more), project category and earlier work for the client. The reasons are shown and the Admin decides.
3. The Member is notified and the RFQ appears in **My tasks**.
4. Reassigning needs a reason, moves the open bids and keeps the history. A Member can take an unassigned RFQ; only the first one gets it.

## Approval and submission

1. The Member prepares pricing and, where it is switched on, the internal cost sheet, then submits for approval.
2. The approval policy decides who must agree: an Admin up to a set value, the Super Admin above it. Approval can also be required only above a value or outside price and margin limits; an automatic approval is recorded as such.
3. In the **Approval and review center** the request is approved, returned for changes, rejected, escalated or commented on. Nobody can approve a quotation they submitted themselves, and `ApprovalEvent` rows cannot be changed.
4. Changing approved values cancels the approval. A revision is a new version with its own approval.
5. Only the approved version can be submitted, once. The submission keeps method, recipient, time and the client's answer. Sending or scheduling from SampBidX records the submission by itself.

## Figures

Each dashboard number and the list it opens use the same condition (`METRICS` in `apps/api/src/ops/query.ts`), within what the person may see. Win rate is won ÷ (won + lost) × 100; cancelled and undecided bids are not counted.

## Permissions

| Feature | Default for Admins | Default for Members |
| --- | --- | --- |
| `rfq_override` take over a reserved RFQ | Full | Not available |
| `workload`, `lost_analysis` | View | Not available |
| `bulk_operations` import, export, bulk changes | Edit | Not available |
| `follow_up_tasks`, `submissions` | Full | Edit |
| `vendor_coordination`, `costing` | Full | Edit in new workspaces; in existing ones only where costs were already visible |
| `client_history` | View | View |
| `vendor_rate_history` | Off until "See purchase costs" is granted | Off until "See purchase costs" is granted |

The Super Admin changes these per role or person, inside what the Console allocated to the client. Console controls are not reachable from the application.

## Reminders

A job in the API runs every 15 minutes: RFQ deadlines, overdue RFQs, stages past their alert time, follow-ups and approvals that wait too long. Each person gets one of a kind per record and day.

## API

All routes are under `/api/ops`, except the existing `/api/rfqs` and `/api/bids`.

| Area | Routes |
| --- | --- |
| Lists and lookups | `GET lookups`, `GET rfqs`, `GET rfqs/export`, `GET/POST/DELETE saved-filters` |
| Intake | `POST rfqs/parse-email`, `rfqs/check-duplicates`, `rfqs/from-inbox/:messageId`, `rfqs/import` |
| RFQ | `GET rfqs/:id/workspace`, `rfqs/:id/audit`; `PUT rfqs/:id/team`, `rfqs/:id/review`; `POST rfqs/:id/claim`, `rfqs/:id/stage`, `rfqs/:id/notes`, `rfqs/:id/attachments`, `rfqs/bulk`, `remind/:rfqId` |
| Lock | `GET/POST/DELETE rfqs/:id/lock` and `bids/:id/lock`, `POST .../lock/override` |
| Commercial | `rfqs/:id/vendors`, `bids/:id/costing`, `bids/:id/quotation`, `bids/:id/submissions`, `GET submissions`, `GET vendor-rates` |
| Decisions | `GET approval-center`, `POST reviews`, `reviews/:id/decide`, `bids/:id/escalate`, `bids/:id/approval-comment` |
| Follow-ups and tasks | `GET/POST follow-ups`, `PATCH follow-ups/:id`, `GET tasks` |
| Management | `GET dashboard`, `analytics`, `analytics/export`, `workload`, `team`, `team/:id`, `lost-analysis`, `clients/:id/history`; `PATCH team/:id`; `GET/PUT settings` |

## Database

Migration `20261223150000_bid_workspaces` adds columns to `Rfq`, `Bid`, `User`, `AuditLog`, `Approval` and `Workspace` and twelve tables: `RfqAssignment`, `RfqStageHistory`, `RfqNote`, `WorkLock`, `SavedFilter`, `RfqVendor`, `CostSheet`, `QuoteVersion`, `ApprovalEvent`, `ReviewRequest`, `BidSubmission` and `FollowUpTask`. It deletes nothing. Existing RFQs get a lifecycle stage from their bids or earlier status and an owner from their assignee, and plans that already include RFQs get the new features.
