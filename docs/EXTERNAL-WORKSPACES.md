# Client and Vendor Workspaces

Two portals for people outside the organisation. A client sends requests and answers quotations, a vendor receives requests and sends quotations. Both work on the records SampBidx already has: a request of a client **is** a bid, a quotation of a vendor **is** a vendor quotation. Nothing is copied.

| | Address | Look |
|---|---|---|
| Management | `/app/external`, `/clients`, `/vendors`, `/releases` below it | the internal application |
| Client Workspace | `/client-workspace/<address>` | navy and royal blue, menu at the top |
| Vendor Workspace | `/vendor-workspace/<address>` | deep teal and emerald, menu at the side |

The address is the company name and ten random characters. It opens a sign-in page and says nothing else about the company than its name and logo.

## Accounts

- People outside are **not** SampBidx users and not a fifth role. They have tables (`ExternalUser`, `ExternalSession`, `ExternalToken`), a cookie and a sign-in of their own. A session of one world is worth nothing in the other.
- One workspace belongs to one company and has several people, each with an own username, password and permissions. Whoever may manage the team gives nobody more than they have themselves.
- Passwords are stored as Argon2 hashes. A password that was made or typed by us is shown once, has to be replaced at the first sign-in and expires. E-mails carry the address, the username and a link that works once, never a password.
- Forgotten password, pause after five wrong ones, lock, suspend, revoke, expiry date (counts to the end of that day, UTC), optional or required second factor (TOTP), sessions and sign-in history.
- The language of the portal is chosen by the person, like on the other public pages.

## Keeping companies apart

Every address of a portal is `/api/ext/<address>/…`. `ExternalGuard` finds the session, compares its workspace with the address, and checks workspace, account, dates, features of the organisation, side and permission on every request. The services get only this checked person (`ExtUser`) and name tenant, workspace and company in every query. An id of somebody else answers 404. Files are checked in the same way. `apps/api/test/external-workspaces.e2e.test.ts` tries to reach other workspaces from both sides.

| Never leaves the house | How |
|---|---|
| Cost, markup, margin, rate card, vendor names | a client reads a frozen copy (`ExternalRelease.data`) that is made without them |
| Internal stages, approvals, notes | states come from `clientState` and `vendorState` in `packages/core/src/external.ts` |
| Other vendors, their prices, scores, rank, purchase costs | the vendor view leaves them out |
| The client's name | requests and awards that name the client are refused before they are sent |

## From a request to an award

1. The client sends a request. It becomes a bid with the source `CLIENT_WORKSPACE`, owned by the account manager, and Bid Managers get a notice. Drafts are saved while the client writes.
2. The bid is prepared as always. The card **Client Workspace** on the bid releases the quotation. It goes out at once when a person approved these prices or the sender may approve; otherwise it waits under **Approve and release**. The setting is per workspace.
3. The client accepts, rejects, puts on hold or asks for a revision. Name, time, version and total are recorded and the bid moves. An answer to an old version is refused.
4. The tab **Workspaces and award** on the vendor quotations of a bid sends the request to workspaces, in addition to the other ways in [VENDOR-QUOTATIONS.md](VENDOR-QUOTATIONS.md). The vendor accepts, declines, asks, saves drafts and sends versions; all versions stay.
5. **Award project to vendor** selects the quotation, gives a reference `AWD-YYYY-NNNN`, freezes requirements, price and terms, and tells the vendor, who confirms. Other quotations stay and are marked. Withdrawing the selection withdraws the award.

## Who may do what inside

Features `client_workspaces`, `vendor_workspaces` and `external_release`. The Console Admin decides which organisation has them, a Super Admin manages everything and gives rights to Managers and Executives. See [ACCESS-MANAGEMENT.md](ACCESS-MANAGEMENT.md) and [FEATURE-CONTROL.md](FEATURE-CONTROL.md). Switching a feature off closes the portals of that side at the next request; the data stays.

Fields of the portals are part of the registry, but rules for single fields work only inside the application, as on the other public pages. For the portals use the modules and permissions of the workspace.

## In the code

- Rules without a database: `packages/core/src/external.ts`
- API: `apps/api/src/external` (`auth.service`, `external.guard`, `client.service`, `vendor.service`, `release.service`, `sourcing.service`, `accounts.service`, `admin.service`, `messages.service`, `news.service`)
- Pages inside: `apps/web/components/features/external`, the portals: its folder `portal`, colours in `apps/web/app/external.css`
- Migration `20270110090000_external_workspaces` with a rollback beside it
- Layout check with portals: `CLIENT_WORKSPACE=address:username:password VENDOR_WORKSPACE=… node scripts/check-layout.mjs`

## Not there

- No sign-in with Google or Microsoft, no text messages as second factor.
- Purchase orders are read only in the Vendor Workspace; deliveries and invoices stay on the vendor's personal link.
- A company has one workspace per side.
