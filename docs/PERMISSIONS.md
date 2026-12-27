# Permissions and inheritance

## Roles

| Role | Decided by | May do |
| --- | --- | --- |
| Console Admin | `/console/setup` | Clients, plans, total capacity, capabilities, archive and platform mail. Sees and manages the people of every client and how far each module goes (**Users & access**), never RFQs, bids or prices |
| Super Admin | Console Admin (the first one), the primary Super Admin, Super Admins who may manage Super Admins | Everything the plan includes, unless the primary Super Admin takes a module away: people, teams, access, settings, activity |
| Admin | Super Admin | Manages Members of the teams they look after, or of the whole organisation. May manage Admins only when a Super Admin allows it, and never Super Admins |
| Member | Super Admin or Admin | Their own work and profile |

The **primary Super Admin** owns the organisation. The account cannot be demoted, deactivated or archived, neither in the app nor in the database, until the owner passes ownership on (needs their password).

**Teams** (departments, work areas) are optional, can be nested and never give rights. They only decide which people and records an Admin looks after.

## How access is calculated

`effectiveAccess` in `packages/core/src/permissions.ts` runs on every request, so a change applies at once:

1. A capability switched off in the Console is hidden for everyone.
2. Client allocation = plan + client additions − client removals. Anything outside it is hidden.
3. The limits the Console set for this client apply. What is left is what the primary Super Admin has. Other Super Admins start with all of it; settings on their account can only take away.
4. Admins and Members start with the access of their role (**Roles & templates**). Settings for one person come on top.
5. The result is cut to what every administrator above the person has. Nobody can give more than they have themselves, nor more than the capability allows.
6. A capability that needs another one is off when that one is off.

Every address names the feature and the single action it needs (`apps/api/src/common/route-access.ts`); a test fails when one does not. The chain, single actions, temporary access, templates and the history are described in [ACCESS-MANAGEMENT.md](ACCESS-MANAGEMENT.md).

## Who counts as a user

| State | Uses a place |
| --- | --- |
| Active, including people who have not activated their account yet | Yes |
| Inactive, archived | No |
| A sign-up code nobody has used | No |

There is one number for the whole organisation. When it is reached, adding, reactivating and restoring people is refused until someone is deactivated or the plan grows. A smaller plan never signs anyone out. The Console can also set a maximum for Super Admins and Admins inside that number; both are empty unless somebody sets them ([COMPANY-SETUP.md](COMPANY-SETUP.md)).

## Archive

Archiving a client or a person signs them out and keeps everything; who, when and why is recorded. Restoring brings it back. A client can be deleted for good only from the archive, with the Console password (and two-step code), the typed address of the client and a reason.

Inside an organisation every record can be archived, and deleted for good from the archive with the separate right **Permanent Delete** (`permanent_delete`). Super Admins have it, an Admin can be given it, a Member cannot. See [ARCHIVE-AND-DELETE.md](ARCHIVE-AND-DELETE.md).

## Commercial visibility

| Feature | Without it |
| --- | --- |
| See selling prices | Values, totals and pricing screens are removed from API responses |
| See purchase costs | Unit costs are replaced with "hidden"; the person cannot set costs, and previous values are kept |
| See margins and profit | Margin, markup, cost and profit figures are removed, including from approval warnings |

## Records inside a team

Feature rights decide what a person may do; ownership decides on which RFQs. A Member sees their own, shared and unassigned RFQs, and changes only those they own or were added to as collaborator or backup. Admins see the teams they look after. See [BID-WORKSPACES.md](BID-WORKSPACES.md) for ownership, locking and the approval rules.

## Onboarding Hub

| Level | Client Onboarding / Vendor Onboarding |
| --- | --- |
| View | Read submissions, documents and history. Tax and bank details are masked |
| Edit | Also edit, assign, change status, add notes, documents and pending actions, and add by hand |
| Full | Also see tax and bank details, approve, reject, merge and archive. Adding to the directory also needs edit access to Clients or Vendors |

Members see only submissions assigned to them. **Onboarding forms and connections** is a separate feature for connecting forms, rotating secrets, mapping, import and logs; it cannot be given to Members. A side the Console has not allowed is shown locked with the reason. The Console sees no submission, document or secret.

## Dashboards and TAT

See the table in [DASHBOARDS.md](DASHBOARDS.md#rights). Members start with View on the three dashboards and the TAT, without export and import. A Super Admin changes this per role or per person.

## Clients

View on Clients opens the list and the sources. Edit is needed to add, change or link a client, Full to archive one; a file also needs Import Clients. Approving a client form also needs Full on Client Onboarding.

## Imports and Master Data

Import Clients, Import Vendors, Import Bids and Import Master Data are four separate rights, see [IMPORTS.md](IMPORTS.md#rights). Master Data has its own right: View chooses entries and opens the lists, Edit adds entries (also from inside a form), Full renames, deactivates and restores them.

## Analytics & Business Intelligence

The section (`bi`) and each of its pages are separate rights. Money, purchase costs, margins and exports follow the rights above on every page, list and file. See [ANALYTICS.md](ANALYTICS.md).

## Templates & Design Studio

Feature `design_studio`: Admins edit, Members view by default. Eight rights for Admins and Members (see, use, create personal templates, change assigned ones, send tests, fill in fields, personal theme, personal signature) are set by a Super Admin. Organisation themes, events, schedules, automatic e-mails and shared parts are for Super Admins only, and the API checks it.

## Client and vendor intelligence

`client_intelligence`, `client_value`, `client_export`, `client_ownership`, `vendor_performance`, `vendor_ratings`, `vendor_export`, `partner_classes` and `partner_rules` are separate rights, see [CLIENT-VENDOR-INTELLIGENCE.md](CLIENT-VENDOR-INTELLIGENCE.md#rights).
By default Members see classes and may write evaluations; they see no amounts, rules or exports. Admins may do everything except change the rules.

## Company Setup

`company_setup`: View opens the pages, Edit changes the profile, Full changes regional settings and preferences and shows prices and invoices. Super Admins have Full, Admins View, Members nothing.
