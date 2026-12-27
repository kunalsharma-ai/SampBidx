# Navigation

The application menu has ten sections: six, and four the owner asked for by name (Workflow & Process Guide, My Notes, Templates & Design Studio, Revenue & Performance Hub). The list is `MENU` in `apps/web/components/shells/menu.tsx`; its labels are in `apps/web/lib/i18n-menu.ts` (six languages). The Console has its own menu and is not part of this.

## How the menu looks and works

- **Always open.** Every section shows its entries right below its name. There are no dropdowns. A section name is a heading; only Templates & Design Studio has a start page behind it.
- **Section icons on top** jump to a section of the list. The section and the entry of the open page are highlighted and scrolled into view.
- **Colours.** Each section has a pair (`tone` in `menu.tsx`). The menu takes the pair of the open section; themes and festivals change the ground, not the pairs. Both colours need a contrast of at least 7 with the dark ink of the highlighted name.
- **Minimized** the menu shows one icon per section, with its name and entries beside it on pointing, focus or tap. The choice is remembered per person on the device.
- **Rearrange menu** changes the order of sections, and of entries inside their section, by dragging, with the arrow buttons or the arrow keys. It is saved per person on the server (`preferences.menu`, `PUT /auth/preferences/menu`) and applies on all their devices. Only names are saved: access, addresses, the phone's quick bar and the start page stay the same. Entries added later appear behind their usual neighbour.
- Animations stop when the person or the device asks for less motion.

Code: `AppSidebar.tsx` (menu), `MenuArrange.tsx` (rearranging), `packages/core/src/menuArrange.ts` (order), `.side*` and `.arr*` in `globals.css`.

## Rules for new features

1. A new feature becomes an entry of one of the sections, or a page behind an existing entry. Never add another section without the owner asking for it.
2. Pages of one subject share one entry. They appear as a row of links above the page.
3. Do not add entries per bid status, vendor category or report. Use filters inside the page.
4. Give every page its feature key. The menu, the direct address and the API follow the same access; the API is what protects the data.
5. An address that moves keeps working: leave a redirect behind.

## The sections

| Section | Entry | Pages behind it |
|---|---|---|
| Overview | Main dashboard | `/app` |
| | Activities | My tasks `/app/tasks`, Recent activity `/app/activities` |
| | Team Status | `/app/team-status`, a colleague's profile `/app/profile/:id` |
| | Feedback & Suggestions | `/app/feedback`, with `/mine`, one submission `/:id`, and for people with Feedback Management `/desk`, `/desk/items`, `/desk/insights` |
| | Employee Work Status ("My work" for Bid Executives) | `/app/work`, with `/employees`, `/details`, `/timeline`, `/compare`, `/reports`, `/targets`, `/leave`, `/alerts`, one person `/app/work/people/:id` |
| | Productivity & Performance ("My performance" for Members) | `/app/productivity`, with `/compare`, `/reports`, `/alerts`, `/delays`, `/appraisals`, `/history`, one person `/app/productivity/people/:id`, one bid `/app/productivity/bids/:id` |
| | My Profile | `/app/profile` |
| | Notifications | `/app/notifications` |
| | Messages | Email, Inbox replies, Chat directory, Help & support |
| Workflow & Process Guide | Organization overview | `/app/guide` |
| | How SampBidx works | `/app/guide/how` |
| | RFQ to project workflow | `/app/guide/workflow` |
| | Follow a bid | `/app/guide/bids`, one bid `/app/guide/bids/:id` |
| | Organization live map | `/app/guide/people` |
| | Roles & responsibilities | `/app/guide/roles` |
| | Team coordination | `/app/guide/coordination` |
| | My work journey | `/app/guide/journey` |
| | Where is my work? | `/app/guide/work` |
| | Workflow analytics | `/app/guide/analytics` |
| | Getting started | `/app/guide/start` |
| | Workflow settings | `/app/guide/settings` (people with Workflow Settings) |
| My Notes | All Notes | `/app/notes`, one note `/app/notes/:id`; Recent, Pinned, Starred, folders, categories and tags are views inside the page |
| | Shared Notes | `/app/notes/shared` |
| | Note Reminders | `/app/notes/reminders` |
| | Archive & Recycle Bin | `/app/notes/bin` |
| Dashboards | Bid Dashboard | `/app/dashboards/bids` |
| | Client Dashboard | `/app/dashboards/clients`, Import clients, Client onboarding, Client intelligence, Classification rules, Contracts; one client `/app/clients/:id` |
| | Vendor Dashboard | `/app/dashboards/vendors`; one vendor `/app/dashboards/vendors/:id` |
| | PM Dashboard | Project status `/app/dashboards/projects`, Won bids in SAMPTREK `/app/projects` |
| Bidding Management | All bids | `/app/bids` |
| | Add new bid | `/app/bids/new` |
| | RFQ management | `/app/bids/requests` (requests without a quotation yet) |
| | Bid assignment | Workload, Team |
| | Costing & quotation | Approvals |
| | Rate cards | `/app/rate-cards` |
| | Submission & tracking | Submissions, Scheduled sends |
| | Follow-Up Center | `/app/follow-up-center` (calendar, performance, templates, policy), Client follow-ups, Follow-up emails |
| Vendor Management | Vendor directory | `/app/vendors` |
| | Add or import vendors | `/app/vendors/add`, Vendor onboarding |
| | Vendor Quotations & Pricing Analysis | `/app/vendors/quotations`; one request `/app/vendors/quotations/:id` |
| | Vendor RFQs | Requests `/app/vendors/requests`, Orders `/app/vendors/orders` |
| | Costing & comparison | Compare `/app/vendors/compare`, Rate history `/app/vendors/rates` |
| | Performance & history | Performance `/app/vendors/performance`, Ranking rules `/app/vendors/ranking` |
| Analytics & Business Intelligence | 11 entries | `/app/analytics` and the pages below it |
| Revenue & Performance Hub | Performance overview | `/app/performance` |
| | My business performance | `/app/performance/me` |
| | Employee performance | `/app/performance/people`, one person `/app/performance/people/:id` |
| | Business ownership | `/app/performance/ownership` |
| | Relationship Owner Directory | `/app/performance/directory` |
| | SampForce activity | `/app/performance/sampforce` |
| | Revenue & business tracking | `/app/performance/revenue` |
| | Commission management | `/app/performance/commissions` |
| | Incentives & rewards | `/app/performance/incentives` |
| | Targets & goals | `/app/performance/targets` |
| | Leaderboard | `/app/performance/leaderboard` |
| | Champions & badges | `/app/performance/champions` |
| | Performance reports | `/app/performance/reports` |
| | Ranking settings | `/app/performance/settings` |
| Templates & Design Studio | (the section itself) | `/app/studio` |
| | Email Template Library | `/app/studio/emails`, Text templates `/app/templates` |
| | Email Design Studio | `/app/studio/editor` |
| | Application Theme Gallery | `/app/studio/themes` |
| | Application Theme Customizer | `/app/studio/customizer` |
| | Festival & Special Event Themes | `/app/studio/festivals` |
| | Organization Branding Studio | Branding `/app/branding`, Signatures & shared parts `/app/studio/branding`, Who may do what `/app/studio/rules` |
| | Animation & Visual Effects Studio | `/app/studio/effects` |
| | Document & Business Templates | `/app/studio/documents`, Terms `/app/terms` |
| | Template & Theme Scheduler | `/app/studio/schedule`, Automatic emails `/app/studio/automatic-emails` |
| | Design History & Version Management | `/app/studio/history` |
| Administration & Integrations | Company Setup | Overview `/app/company`, Guided setup, Company profile, Plan and payments, Features and limits, Usage, People and hierarchy, Regional settings, Preferences, Notices, History (`/app/company/...`) |
| | Users & members | Overview `/app/people/overview`, All users `/app/people`, Super Admins, Admins, Members, Suspended & deactivated (`/app/people/...`), Teams, Sign-up codes |
| | Roles & permissions | Roles & templates `/app/access`, Module allocation, Restrictions & revocation, Access requests, Sign-in & activity, Permission history (`/app/access/...`) |
| | TAT configuration | `/app/dashboards/tat` |
| | Integrations & Connected Applications | `/app/integrations`, with ten pages: Overview, Connected Applications `/apps`, SampForce, SampTrek, SampConnect, `/client-form`, `/vendor-form`, `/data`, `/api`, `/logs` |
| | Master Data | Lists `/app/master-data`, Import `/app/master-data/import` (Master Data only; clients, vendors and bids are imported from their own lists) |
| | System configuration | Bidding rules, Currency, Escalations, Workflows, Storage |
| | Audit logs | Activity log, Log archive |

## Before and after

| Old entry | Address | New place |
|---|---|---|
| Bid Dashboard | `/app/dashboards/bids` | Dashboards |
| PM Dashboard | `/app/dashboards/projects` | Dashboards |
| Vendor Dashboard | `/app/dashboards/vendors` | Dashboards (overview); its tabs are pages of Vendor Management |
| TAT management | `/app/dashboards/tat` | Administration > TAT configuration |
| Overview / Today | `/app` | Overview > Main dashboard |
| My tasks | `/app/tasks` | Overview > Activities |
| Reports | `/app/reports` | Analytics > Reports |
| Bidding analytics | `/app/analytics` | Analytics > Executive overview |
| Bids | `/app/bids` | Bidding Management > All bids |
| Approvals | `/app/approvals` | Bidding Management > Costing & quotation |
| Submissions | `/app/submissions` | Bidding Management > Submission & tracking |
| Follow-up tasks | `/app/follow-up-tasks` | Bidding Management > Follow-Up Center |
| Lost bids | `/app/lost-bids` | Analytics > Won & lost |
| Rate cards | `/app/rate-cards` | Bidding Management > Rate cards |
| Master Data | `/app/master-data` | Administration > Master Data |
| Contracts | `/app/contracts` | Dashboards > Client Dashboard |
| Clients | `/app/dashboards/clients?tab=clients` | Dashboards > Client Dashboard |
| Won bids in SAMPTREK | `/app/projects` | Dashboards > PM Dashboard |
| Onboarding Hub | `/app/onboarding` | Client Dashboard > Client onboarding, and Add or import vendors > Vendor onboarding |
| People, Teams, Sign-up codes | `/app/people`, `/app/teams`, `/app/invitations` | Administration > Users & members |
| Access | `/app/access` | Administration > Roles & permissions |
| Team, Workload | `/app/team`, `/app/workload` | Bidding Management > Bid assignment |
| Chat directory, Support | `/app/chat-directory`, `/app/support` (the old `/app/chat` leads to the Chat directory) | Overview > Messages |
| Email, Inbox | `/app/email`, `/app/settings/inbox` | Overview > Messages |
| Templates, Terms | `/app/templates`, `/app/terms` | Templates & Design Studio |
| Schedule, Follow-ups | `/app/schedule`, `/app/follow-ups` | Bidding Management > Submission & tracking, Follow-Up Center |
| Escalations, Workflows | `/app/settings/escalations`, `/app/workflows` | Administration > System configuration |
| Integrations | `/app/integrations` | Administration > Integrations & Connected Applications |
| Currency, Bidding rules, Storage | `/app/settings/currency`, `/app/settings/bidding`, `/app/system/storage` | Administration > System configuration |
| Branding | `/app/branding` | Templates & Design Studio > Organization Branding Studio |
| Activity, Log archive | `/app/activity`, `/app/system/archive` | Administration > Audit logs |

Addresses that only forward: `/app/clients`, `/app/clients/sources`, `/app/clients/:id/contacts`, `/app/clients?kind=vendors`, `/app/procurement`, `/app/vendor-rates`, `/app/dashboards/vendors?tab=…`, `/app/rfqs`, and the old analytics addresses. `/app/procurement/:id` and `/app/dashboards/vendors/:id` still open a single request or vendor.

**My access** (`/app/access/mine`) is a page of Overview > Activities for everybody. The Console has its own entry, **Users & access** (`/console/users`).

## Client and vendor intelligence

- Dashboards > Client Dashboard > **Client intelligence**: `/app/clients/intelligence`, Classification rules `/app/clients/rules`. Import clients is a page of Clients: `/app/clients/import`.
- Vendor Management > **Vendor intelligence**: `/app/vendors/intelligence`, Evaluations `/app/vendors/evaluations`, Classes and score rules `/app/vendors/rules`. Import vendors is a page of the Vendor directory: `/app/vendors/import`.
- The client dashboard is here and not in Dashboards, because that section holds only the Bid, Vendor and PM Dashboards.

## Industries and services

- Bids > New bid: step 1 is *Industry and services*. The six steps after saving are at `/app/bids/:id/send?step=scope`.
- Master Data has a tab *Industries and services* (`/app/master-data?view=services`).
- Console: *Industries and services* (`/console/master-data`) and the tab *Industries and services* of a client (`/console/clients/:id?tab=catalogue`).

- Everything about clients is in the Client Dashboard and everything about vendors in the Vendor Dashboard, see [PROFILE-360.md](PROFILE-360.md).

## Public website

`/` and the pages listed in [WEBSITE.md](WEBSITE.md) are open to everybody and have a menu of their own, managed under Console > Public website. The application menu does not change.

## External Workspace Management

- A section of its own: Workspaces overview `/app/external`, Client Workspace Management `/app/external/clients`, Vendor Workspace Management `/app/external/vendors`, Approve and release `/app/external/releases`.
- On a bid: the card *Client Workspace*. On the vendor quotations of a bid: the tab *Workspaces and award*.
- The portals `/client-workspace/<address>` and `/vendor-workspace/<address>` have a menu and a sign-in of their own, see [EXTERNAL-WORKSPACES.md](EXTERNAL-WORKSPACES.md).
