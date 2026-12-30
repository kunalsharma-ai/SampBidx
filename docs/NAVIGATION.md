# Navigation

The application menu has eight sections, one per subject. Everything about clients is in **Clients**, everything about vendors in **Vendors**, dashboards, analytics and workspaces included. The list is `MENU` in `apps/web/components/shells/menu.tsx`; its labels are in `apps/web/lib/i18n-groups.ts` (sections and entries that hold several pages) and `i18n-menu.ts` (six languages). The Console has its own menu and is not part of this.

## How the menu looks and works

- **Always open.** Every section shows its entries right below its name. There are no dropdowns. A section name is a heading with one line that says what is in it; only Templates & Design Studio has a start page behind it.
- **Section icons on top** jump to a section of the list. The section and the entry of the open page are highlighted and scrolled into view.
- **Colours.** Each section has a pair (`tone` in `menu.tsx`). The menu takes the pair of the open section; themes and festivals change the ground, not the pairs. The first colour needs a contrast of at least 7 with the dark ink of the highlighted name, and neighbouring sections must not look alike.
- **Minimized** the menu shows one icon per section, with its name and entries beside it on pointing, focus or tap. The choice is remembered per person on the device.
- **Rearrange menu** changes the order of sections, and of entries inside their section, by dragging, with the arrow buttons or the arrow keys. It is saved per person on the server (`preferences.menu`, `PUT /auth/preferences/menu`) and applies on all their devices. Only names are saved: access, addresses, the phone's quick bar and the start page stay the same. Entries added later appear behind their usual neighbour.
- Animations stop when the person or the device asks for less motion.

Code: `AppSidebar.tsx` (menu), `MenuArrange.tsx` (rearranging), `packages/core/src/menuArrange.ts` (order), `.side*` and `.arr*` in `globals.css`.

## Rules for new features

1. Ask what a new feature is about. It becomes a page behind an entry of that subject, or an entry when nothing fits. Never add another section.
   Something about clients goes to Clients and something about vendors to Vendors, also when it is a report, a rule or a dashboard.
2. Pages of one subject share one entry. They appear as a row of links above the page.
3. Do not add entries per bid status, vendor category or report. Use filters inside the page.
4. Give every page its feature key. The menu, the direct address and the API follow the same access; the API is what protects the data.
5. An address that moves keeps working: leave a redirect behind.

## The sections

| Section | Entry | Pages behind it |
|---|---|---|
| Home | Main dashboard | `/app` |
|  | My tasks & activity | My tasks `/app/tasks`, Recent activity `/app/activities` |
|  | Messages | Email Center `/app/email`, Inbox replies `/app/settings/inbox`, Chat directory `/app/chat-directory` |
|  | Notifications | `/app/notifications` |
|  | My Notes | All Notes `/app/notes`, Shared Notes `/app/notes/shared`, Note Reminders `/app/notes/reminders`, Archive & Recycle Bin `/app/notes/bin` |
|  | Capture History | `/app/captures`, a capture that a colleague shared `/app/captures/shared/:token`; opened from the header button Capture & Record on every page |
|  | My Profile | `/app/profile`, My access `/app/access/mine` |
|  | Workflow & Process Guide | Organization overview `/app/guide`, Getting started `/app/guide/start`, How SampBidx works `/app/guide/how`, RFQ to project workflow `/app/guide/workflow`, Follow a bid `/app/guide/bids`, Where is my work? `/app/guide/work`, My work journey `/app/guide/journey`, Organization live map `/app/guide/people`, Roles & responsibilities `/app/guide/roles`, Team coordination `/app/guide/coordination`, Workflow analytics `/app/guide/analytics` |
|  | Help & Feedback | Help and support `/app/support`, Feedback & Suggestions `/app/feedback`, My Feedback `/app/feedback/mine`, Manage Feedback `/app/feedback/desk` |
| Bids & Projects | Bid Dashboard | `/app/dashboards/bids` |
|  | All bids | `/app/bids` |
|  | Add new bid | `/app/bids/new` |
|  | RFQ management | `/app/bids/requests` |
|  | Workload & assignment | `/app/workload` |
|  | Approvals | `/app/approvals` |
|  | Rate cards | `/app/rate-cards` |
|  | Submission & tracking | Submissions `/app/submissions`, Scheduled sends `/app/schedule` |
|  | Follow-Up Center | `/app/follow-up-center`, Client follow-ups `/app/follow-up-tasks`, Follow-up emails `/app/follow-ups` |
|  | PM Dashboard & projects | Project status `/app/dashboards/projects`, Won bids in SampTrek `/app/projects`, Project analytics `/app/analytics/projects` |
| Clients | Client Dashboard | `/app/dashboards/clients` |
|  | All clients & contacts | All clients `/app/clients`, Client contacts `/app/clients/contacts` |
|  | Add & onboard clients | New client `/app/clients/new`, Import clients `/app/clients/import`, Client onboarding `/app/onboarding/clients` |
|  | Client Workspaces | `/app/external/clients`, Approve and release `/app/external/releases` |
|  | Client intelligence | `/app/clients/intelligence`, Client analytics `/app/analytics/clients`, Classification rules `/app/clients/rules` |
|  | Contracts | `/app/contracts` |
| Vendors | Vendor Dashboard | `/app/dashboards/vendors` |
|  | Vendor directory | `/app/vendors` |
|  | Add & onboard vendors | Add vendors `/app/vendors/add`, Import vendors `/app/vendors/import`, Vendor onboarding `/app/onboarding/vendors` |
|  | Vendor requests & orders | Requests `/app/vendors/requests`, Purchase orders `/app/vendors/orders` |
|  | Vendor Quotations & Pricing Analysis | Quotations & analysis `/app/vendors/quotations`, Compare costings `/app/vendors/compare`, Rate history `/app/vendors/rates` |
|  | Vendor Workspaces | `/app/external/vendors` |
|  | Vendor performance | Vendor intelligence `/app/vendors/intelligence`, Answers & delivery `/app/vendors/performance`, Vendor analytics `/app/analytics/vendors`, Evaluations `/app/vendors/evaluations`, Classes and score rules `/app/vendors/rules`, Ranking rules `/app/vendors/ranking` |
| Team & Performance | Team Status | `/app/team-status` |
|  | Employee Work Status | Live overview `/app/work`, Employees `/app/work/employees`, Work details `/app/work/details`, Timeline `/app/work/timeline`, Comparison `/app/work/compare`, Reports `/app/work/reports`, Targets `/app/work/targets`, Leave `/app/work/leave`, Alerts & rules `/app/work/alerts` |
|  | Productivity & Performance | Dashboard `/app/productivity`, Team performance `/app/team`, Employee analytics `/app/analytics/employees`, Comparison `/app/productivity/compare`, Reports `/app/productivity/reports`, Delay alerts `/app/productivity/alerts`, Reasons for delays `/app/productivity/delays`, Appraisals `/app/productivity/appraisals`, History `/app/productivity/history` |
|  | Revenue & Performance Hub | Performance overview `/app/performance`, My business performance `/app/performance/me`, Business by employee `/app/performance/people`, Performance reports `/app/performance/reports` |
|  | Relationship Owners | Relationship Owner Directory `/app/performance/directory`, Business ownership `/app/performance/ownership`, SampForce activity `/app/performance/sampforce` |
|  | Revenue, commission & rewards | Revenue & business tracking `/app/performance/revenue`, Commission management `/app/performance/commissions`, Incentives & rewards `/app/performance/incentives` |
|  | Targets & leaderboard | Targets & goals `/app/performance/targets`, Leaderboard `/app/performance/leaderboard`, Champions & badges `/app/performance/champions`, Ranking settings `/app/performance/settings` |
| Reports & Analytics | Executive overview | `/app/analytics` |
|  | Bids, won & lost | Bid analytics `/app/analytics/bids`, Won & lost bids `/app/analytics/won-lost` |
|  | Revenue & profitability | Revenue & turnover `/app/analytics/revenue`, Costing & profitability `/app/analytics/costing` |
|  | Operational efficiency | `/app/analytics/efficiency` |
|  | Reports & exports | `/app/analytics/reports` |
| Templates & Design Studio | (the section itself) | `/app/studio` |
|  | Email templates | Email Template Library `/app/studio/emails`, Email Design Studio `/app/studio/editor`, Text templates `/app/templates`, Automatic emails `/app/studio/automatic-emails` |
|  | Documents & terms | Document & Business Templates `/app/studio/documents`, Terms `/app/terms` |
|  | Themes & effects | Application Theme Gallery `/app/studio/themes`, Application Theme Customizer `/app/studio/customizer`, Festival & Special Event Themes `/app/studio/festivals`, Animation & Visual Effects Studio `/app/studio/effects` |
|  | Organization Branding Studio | Branding `/app/branding`, Signatures & shared parts `/app/studio/branding`, Who may do what `/app/studio/rules` |
|  | Schedule & history | Template & Theme Scheduler `/app/studio/schedule`, Design History & Version Management `/app/studio/history` |
| Administration | Company Setup | Overview `/app/company`, Guided setup `/app/company/setup`, Company profile `/app/company/profile`, Plan and payments `/app/company/plan`, Features and limits `/app/company/features`, Usage `/app/company/usage`, People and hierarchy `/app/company/people`, Regional settings `/app/company/regional`, Preferences `/app/company/preferences`, Notices `/app/company/notices`, History `/app/company/history` |
|  | Users & members | Overview `/app/people/overview`, All users `/app/people`, Super Admins `/app/people/super-admins`, Admins `/app/people/admins`, Members `/app/people/members`, Suspended & deactivated `/app/people/suspended`, Teams `/app/teams`, Sign-up codes `/app/invitations` |
|  | Roles & permissions | Roles & templates `/app/access`, Module allocation `/app/access/modules`, Restrictions & revocation `/app/access/restrictions`, Access requests `/app/access/requests`, Sign-in & activity `/app/access/sign-ins`, Permission history `/app/access/history` |
|  | Master Data | `/app/master-data`, Import `/app/master-data/import` |
|  | Bidding, TAT & workflow rules | Bidding rules `/app/settings/bidding`, TAT configuration `/app/dashboards/tat`, Currency `/app/settings/currency`, Escalations `/app/settings/escalations`, Workflows `/app/workflows`, Workflow settings `/app/guide/settings` |
|  | External Workspace Management | `/app/external` |
|  | Integrations & Connected Applications | Integration Overview `/app/integrations`, Connected Applications `/app/integrations/apps`, SampForce `/app/integrations/sampforce`, SampTrek `/app/integrations/samptrek`, SampConnect `/app/integrations/sampconnect`, Client Onboarding Form `/app/integrations/client-form`, Vendor Onboarding Form `/app/integrations/vendor-form`, Data Import & Synchronization `/app/integrations/data`, API & Webhook Management `/app/integrations/api`, Integration Logs & Error Monitoring `/app/integrations/logs` |
|  | Logs & storage | Activity log `/app/activity`, Log archive `/app/system/archive`, Storage `/app/system/storage` |

Single records (`/app/bids/:id`, `/app/clients/:id`, `/app/dashboards/vendors/:id` and so on) belong to the entry of their list.

## Before and after

The menu had eleven sections until 27 December 2026. No page was removed.

| Former place | Page | Address | New place |
|---|---|---|---|
| Overview | Main dashboard | `/app` | Home > Main dashboard |
| Overview > Activities | My tasks | `/app/tasks` | Home > My tasks & activity > My tasks |
| Overview > Activities | Recent activity | `/app/activities` | Home > My tasks & activity > Recent activity |
| Overview > Activities | My access | `/app/access/mine` | Home > My Profile > My access |
| Overview | Team Status | `/app/team-status` | Team & Performance > Team Status |
| Overview > Employee Work Status | Live overview | `/app/work` | Team & Performance > Employee Work Status > Live overview |
| Overview > Employee Work Status | Employees | `/app/work/employees` | Team & Performance > Employee Work Status > Employees |
| Overview > Employee Work Status | Work details | `/app/work/details` | Team & Performance > Employee Work Status > Work details |
| Overview > Employee Work Status | Timeline | `/app/work/timeline` | Team & Performance > Employee Work Status > Timeline |
| Overview > Employee Work Status | Comparison | `/app/work/compare` | Team & Performance > Employee Work Status > Comparison |
| Overview > Employee Work Status | Reports | `/app/work/reports` | Team & Performance > Employee Work Status > Reports |
| Overview > Employee Work Status | Targets | `/app/work/targets` | Team & Performance > Employee Work Status > Targets |
| Overview > Employee Work Status | Leave | `/app/work/leave` | Team & Performance > Employee Work Status > Leave |
| Overview > Employee Work Status | Alerts & rules | `/app/work/alerts` | Team & Performance > Employee Work Status > Alerts & rules |
| Overview > Productivity & Performance | Dashboard | `/app/productivity` | Team & Performance > Productivity & Performance > Dashboard |
| Overview > Productivity & Performance | Comparison | `/app/productivity/compare` | Team & Performance > Productivity & Performance > Comparison |
| Overview > Productivity & Performance | Reports | `/app/productivity/reports` | Team & Performance > Productivity & Performance > Reports |
| Overview > Productivity & Performance | Delay alerts | `/app/productivity/alerts` | Team & Performance > Productivity & Performance > Delay alerts |
| Overview > Productivity & Performance | Reasons for delays | `/app/productivity/delays` | Team & Performance > Productivity & Performance > Reasons for delays |
| Overview > Productivity & Performance | Appraisals | `/app/productivity/appraisals` | Team & Performance > Productivity & Performance > Appraisals |
| Overview > Productivity & Performance | History | `/app/productivity/history` | Team & Performance > Productivity & Performance > History |
| Overview | My Profile | `/app/profile` | Home > My Profile |
| Overview | Notifications | `/app/notifications` | Home > Notifications |
| Overview | Feedback & Suggestions | `/app/feedback` | Home > Help & Feedback > Feedback & Suggestions |
| Overview > Feedback & Suggestions | My Feedback | `/app/feedback/mine` | Home > Help & Feedback > My Feedback |
| Overview > Feedback & Suggestions | Manage Feedback | `/app/feedback/desk` | Home > Help & Feedback > Manage Feedback |
| Overview > Messages | Email Center | `/app/email` | Home > Messages > Email Center |
| Overview > Messages | Inbox replies | `/app/settings/inbox` | Home > Messages > Inbox replies |
| Overview > Messages | Chat directory | `/app/chat-directory` | Home > Messages > Chat directory |
| Overview > Messages | Help and support | `/app/support` | Home > Help & Feedback > Help and support |
| Workflow & Process Guide | Organization overview | `/app/guide` | Home > Workflow & Process Guide > Organization overview |
| Workflow & Process Guide | How SampBidx works | `/app/guide/how` | Home > Workflow & Process Guide > How SampBidx works |
| Workflow & Process Guide | RFQ to project workflow | `/app/guide/workflow` | Home > Workflow & Process Guide > RFQ to project workflow |
| Workflow & Process Guide | Follow a bid | `/app/guide/bids` | Home > Workflow & Process Guide > Follow a bid |
| Workflow & Process Guide | Organization live map | `/app/guide/people` | Home > Workflow & Process Guide > Organization live map |
| Workflow & Process Guide | Roles & responsibilities | `/app/guide/roles` | Home > Workflow & Process Guide > Roles & responsibilities |
| Workflow & Process Guide | Team coordination | `/app/guide/coordination` | Home > Workflow & Process Guide > Team coordination |
| Workflow & Process Guide | My work journey | `/app/guide/journey` | Home > Workflow & Process Guide > My work journey |
| Workflow & Process Guide | Where is my work? | `/app/guide/work` | Home > Workflow & Process Guide > Where is my work? |
| Workflow & Process Guide | Workflow analytics | `/app/guide/analytics` | Home > Workflow & Process Guide > Workflow analytics |
| Workflow & Process Guide | Getting started | `/app/guide/start` | Home > Workflow & Process Guide > Getting started |
| Workflow & Process Guide | Workflow settings | `/app/guide/settings` | Administration > Bidding, TAT & workflow rules > Workflow settings |
| My Notes | All Notes | `/app/notes` | Home > My Notes > All Notes |
| My Notes | Shared Notes | `/app/notes/shared` | Home > My Notes > Shared Notes |
| My Notes | Note Reminders | `/app/notes/reminders` | Home > My Notes > Note Reminders |
| My Notes | Archive & Recycle Bin | `/app/notes/bin` | Home > My Notes > Archive & Recycle Bin |
| Capture & Record | Capture History | `/app/captures` | Home > Capture History |
| Dashboards | Bid Dashboard | `/app/dashboards/bids` | Bids & Projects > Bid Dashboard |
| Dashboards | Client Dashboard | `/app/dashboards/clients` | Clients > Client Dashboard |
| Dashboards > Client Dashboard | Import clients | `/app/clients/import` | Clients > Add & onboard clients > Import clients |
| Dashboards > Client Dashboard | Client onboarding | `/app/onboarding/clients` | Clients > Add & onboard clients > Client onboarding |
| Dashboards > Client Dashboard | Client intelligence | `/app/clients/intelligence` | Clients > Client intelligence |
| Dashboards > Client Dashboard | Classification rules | `/app/clients/rules` | Clients > Client intelligence > Classification rules |
| Dashboards > Client Dashboard | Contracts | `/app/contracts` | Clients > Contracts |
| Dashboards | Vendor Dashboard | `/app/dashboards/vendors` | Vendors > Vendor Dashboard |
| Dashboards > PM Dashboard | Project status | `/app/dashboards/projects` | Bids & Projects > PM Dashboard & projects > Project status |
| Dashboards > PM Dashboard | Won bids in SampTrek | `/app/projects` | Bids & Projects > PM Dashboard & projects > Won bids in SampTrek |
| Bidding Management | All bids | `/app/bids` | Bids & Projects > All bids |
| Bidding Management | Add new bid | `/app/bids/new` | Bids & Projects > Add new bid |
| Bidding Management | RFQ management | `/app/bids/requests` | Bids & Projects > RFQ management |
| Bidding Management > Bid assignment | Workload | `/app/workload` | Bids & Projects > Workload & assignment |
| Bidding Management > Bid assignment | Team | `/app/team` | Team & Performance > Productivity & Performance > Team performance |
| Bidding Management > Costing & quotation | Approvals | `/app/approvals` | Bids & Projects > Approvals |
| Bidding Management | Rate cards | `/app/rate-cards` | Bids & Projects > Rate cards |
| Bidding Management > Submission & tracking | Submissions | `/app/submissions` | Bids & Projects > Submission & tracking > Submissions |
| Bidding Management > Submission & tracking | Scheduled sends | `/app/schedule` | Bids & Projects > Submission & tracking > Scheduled sends |
| Bidding Management | Follow-Up Center | `/app/follow-up-center` | Bids & Projects > Follow-Up Center |
| Bidding Management > Follow-Up Center | Client follow-ups | `/app/follow-up-tasks` | Bids & Projects > Follow-Up Center > Client follow-ups |
| Bidding Management > Follow-Up Center | Follow-up emails | `/app/follow-ups` | Bids & Projects > Follow-Up Center > Follow-up emails |
| Vendor Management | Vendor directory | `/app/vendors` | Vendors > Vendor directory |
| Vendor Management > Vendor directory | Import vendors | `/app/vendors/import` | Vendors > Add & onboard vendors > Import vendors |
| Vendor Management | Vendor intelligence | `/app/vendors/intelligence` | Vendors > Vendor performance > Vendor intelligence |
| Vendor Management > Vendor intelligence | Evaluations | `/app/vendors/evaluations` | Vendors > Vendor performance > Evaluations |
| Vendor Management > Vendor intelligence | Classes and score rules | `/app/vendors/rules` | Vendors > Vendor performance > Classes and score rules |
| Vendor Management | Add or import vendors | `/app/vendors/add` | Vendors > Add & onboard vendors > Add vendors |
| Vendor Management > Add or import vendors | Vendor onboarding | `/app/onboarding/vendors` | Vendors > Add & onboard vendors > Vendor onboarding |
| Vendor Management | Vendor Quotations & Pricing Analysis | `/app/vendors/quotations` | Vendors > Vendor Quotations & Pricing Analysis > Quotations & analysis |
| Vendor Management > Vendor RFQs | Requests | `/app/vendors/requests` | Vendors > Vendor requests & orders > Requests |
| Vendor Management > Vendor RFQs | Purchase orders | `/app/vendors/orders` | Vendors > Vendor requests & orders > Purchase orders |
| Vendor Management > Costing & comparison | Compare costings | `/app/vendors/compare` | Vendors > Vendor Quotations & Pricing Analysis > Compare costings |
| Vendor Management > Costing & comparison | Rate history | `/app/vendors/rates` | Vendors > Vendor Quotations & Pricing Analysis > Rate history |
| Vendor Management > Performance & history | Performance | `/app/vendors/performance` | Vendors > Vendor performance > Answers & delivery |
| Vendor Management > Performance & history | Ranking rules | `/app/vendors/ranking` | Vendors > Vendor performance > Ranking rules |
| External Workspace Management | Workspaces overview | `/app/external` | Administration > External Workspace Management |
| External Workspace Management | Client Workspace Management | `/app/external/clients` | Clients > Client Workspaces |
| External Workspace Management | Vendor Workspace Management | `/app/external/vendors` | Vendors > Vendor Workspaces |
| External Workspace Management | Approve and release | `/app/external/releases` | Clients > Client Workspaces > Approve and release |
| Analytics & Business Intelligence | Executive overview | `/app/analytics` | Reports & Analytics > Executive overview |
| Analytics & Business Intelligence | Bid analytics | `/app/analytics/bids` | Reports & Analytics > Bids, won & lost > Bid analytics |
| Analytics & Business Intelligence | Won & lost bids | `/app/analytics/won-lost` | Reports & Analytics > Bids, won & lost > Won & lost bids |
| Analytics & Business Intelligence | Vendor performance | `/app/analytics/vendors` | Vendors > Vendor performance > Vendor analytics |
| Analytics & Business Intelligence | Costing & profitability | `/app/analytics/costing` | Reports & Analytics > Revenue & profitability > Costing & profitability |
| Analytics & Business Intelligence | Revenue & turnover | `/app/analytics/revenue` | Reports & Analytics > Revenue & profitability > Revenue & turnover |
| Analytics & Business Intelligence | PM & projects | `/app/analytics/projects` | Bids & Projects > PM Dashboard & projects > Project analytics |
| Analytics & Business Intelligence | Operational efficiency | `/app/analytics/efficiency` | Reports & Analytics > Operational efficiency |
| Analytics & Business Intelligence | Employee performance | `/app/analytics/employees` | Team & Performance > Productivity & Performance > Employee analytics |
| Analytics & Business Intelligence | Clients & business | `/app/analytics/clients` | Clients > Client intelligence > Client analytics |
| Analytics & Business Intelligence | Reports & exports | `/app/analytics/reports` | Reports & Analytics > Reports & exports |
| Revenue & Performance Hub | Performance overview | `/app/performance` | Team & Performance > Revenue & Performance Hub > Performance overview |
| Revenue & Performance Hub | My business performance | `/app/performance/me` | Team & Performance > Revenue & Performance Hub > My business performance |
| Revenue & Performance Hub | Employee performance | `/app/performance/people` | Team & Performance > Revenue & Performance Hub > Business by employee |
| Revenue & Performance Hub | Business ownership | `/app/performance/ownership` | Team & Performance > Relationship Owners > Business ownership |
| Revenue & Performance Hub | Relationship Owner Directory | `/app/performance/directory` | Team & Performance > Relationship Owners > Relationship Owner Directory |
| Revenue & Performance Hub | SampForce activity | `/app/performance/sampforce` | Team & Performance > Relationship Owners > SampForce activity |
| Revenue & Performance Hub | Revenue & business tracking | `/app/performance/revenue` | Team & Performance > Revenue, commission & rewards > Revenue & business tracking |
| Revenue & Performance Hub | Commission management | `/app/performance/commissions` | Team & Performance > Revenue, commission & rewards > Commission management |
| Revenue & Performance Hub | Incentives & rewards | `/app/performance/incentives` | Team & Performance > Revenue, commission & rewards > Incentives & rewards |
| Revenue & Performance Hub | Targets & goals | `/app/performance/targets` | Team & Performance > Targets & leaderboard > Targets & goals |
| Revenue & Performance Hub | Leaderboard | `/app/performance/leaderboard` | Team & Performance > Targets & leaderboard > Leaderboard |
| Revenue & Performance Hub | Champions & badges | `/app/performance/champions` | Team & Performance > Targets & leaderboard > Champions & badges |
| Revenue & Performance Hub | Performance reports | `/app/performance/reports` | Team & Performance > Revenue & Performance Hub > Performance reports |
| Revenue & Performance Hub | Ranking settings | `/app/performance/settings` | Team & Performance > Targets & leaderboard > Ranking settings |
| Templates & Design Studio | Email Template Library | `/app/studio/emails` | Templates & Design Studio > Email templates > Email Template Library |
| Templates & Design Studio > Email Template Library | Text templates | `/app/templates` | Templates & Design Studio > Email templates > Text templates |
| Templates & Design Studio | Email Design Studio | `/app/studio/editor` | Templates & Design Studio > Email templates > Email Design Studio |
| Templates & Design Studio | Application Theme Gallery | `/app/studio/themes` | Templates & Design Studio > Themes & effects > Application Theme Gallery |
| Templates & Design Studio | Application Theme Customizer | `/app/studio/customizer` | Templates & Design Studio > Themes & effects > Application Theme Customizer |
| Templates & Design Studio | Festival & Special Event Themes | `/app/studio/festivals` | Templates & Design Studio > Themes & effects > Festival & Special Event Themes |
| Templates & Design Studio > Organization Branding Studio | Branding | `/app/branding` | Templates & Design Studio > Organization Branding Studio > Branding |
| Templates & Design Studio > Organization Branding Studio | Signatures & shared parts | `/app/studio/branding` | Templates & Design Studio > Organization Branding Studio > Signatures & shared parts |
| Templates & Design Studio > Organization Branding Studio | Who may do what | `/app/studio/rules` | Templates & Design Studio > Organization Branding Studio > Who may do what |
| Templates & Design Studio | Animation & Visual Effects Studio | `/app/studio/effects` | Templates & Design Studio > Themes & effects > Animation & Visual Effects Studio |
| Templates & Design Studio | Document & Business Templates | `/app/studio/documents` | Templates & Design Studio > Documents & terms > Document & Business Templates |
| Templates & Design Studio > Document & Business Templates | Terms | `/app/terms` | Templates & Design Studio > Documents & terms > Terms |
| Templates & Design Studio | Template & Theme Scheduler | `/app/studio/schedule` | Templates & Design Studio > Schedule & history > Template & Theme Scheduler |
| Templates & Design Studio > Template & Theme Scheduler | Automatic emails | `/app/studio/automatic-emails` | Templates & Design Studio > Email templates > Automatic emails |
| Templates & Design Studio | Design History & Version Management | `/app/studio/history` | Templates & Design Studio > Schedule & history > Design History & Version Management |
| Administration & Integrations > Company Setup | Overview | `/app/company` | Administration > Company Setup > Overview |
| Administration & Integrations > Company Setup | Guided setup | `/app/company/setup` | Administration > Company Setup > Guided setup |
| Administration & Integrations > Company Setup | Company profile | `/app/company/profile` | Administration > Company Setup > Company profile |
| Administration & Integrations > Company Setup | Plan and payments | `/app/company/plan` | Administration > Company Setup > Plan and payments |
| Administration & Integrations > Company Setup | Features and limits | `/app/company/features` | Administration > Company Setup > Features and limits |
| Administration & Integrations > Company Setup | Usage | `/app/company/usage` | Administration > Company Setup > Usage |
| Administration & Integrations > Company Setup | People and hierarchy | `/app/company/people` | Administration > Company Setup > People and hierarchy |
| Administration & Integrations > Company Setup | Regional settings | `/app/company/regional` | Administration > Company Setup > Regional settings |
| Administration & Integrations > Company Setup | Preferences | `/app/company/preferences` | Administration > Company Setup > Preferences |
| Administration & Integrations > Company Setup | Notices | `/app/company/notices` | Administration > Company Setup > Notices |
| Administration & Integrations > Company Setup | History | `/app/company/history` | Administration > Company Setup > History |
| Administration & Integrations > Users & members | Overview | `/app/people/overview` | Administration > Users & members > Overview |
| Administration & Integrations > Users & members | All users | `/app/people` | Administration > Users & members > All users |
| Administration & Integrations > Users & members | Super Admins | `/app/people/super-admins` | Administration > Users & members > Super Admins |
| Administration & Integrations > Users & members | Admins | `/app/people/admins` | Administration > Users & members > Admins |
| Administration & Integrations > Users & members | Members | `/app/people/members` | Administration > Users & members > Members |
| Administration & Integrations > Users & members | Suspended & deactivated | `/app/people/suspended` | Administration > Users & members > Suspended & deactivated |
| Administration & Integrations > Users & members | Teams | `/app/teams` | Administration > Users & members > Teams |
| Administration & Integrations > Users & members | Sign-up codes | `/app/invitations` | Administration > Users & members > Sign-up codes |
| Administration & Integrations > Roles & permissions | Roles & templates | `/app/access` | Administration > Roles & permissions > Roles & templates |
| Administration & Integrations > Roles & permissions | Module allocation | `/app/access/modules` | Administration > Roles & permissions > Module allocation |
| Administration & Integrations > Roles & permissions | Restrictions & revocation | `/app/access/restrictions` | Administration > Roles & permissions > Restrictions & revocation |
| Administration & Integrations > Roles & permissions | Access requests | `/app/access/requests` | Administration > Roles & permissions > Access requests |
| Administration & Integrations > Roles & permissions | Sign-in & activity | `/app/access/sign-ins` | Administration > Roles & permissions > Sign-in & activity |
| Administration & Integrations > Roles & permissions | Permission history | `/app/access/history` | Administration > Roles & permissions > Permission history |
| Administration & Integrations | TAT configuration | `/app/dashboards/tat` | Administration > Bidding, TAT & workflow rules > TAT configuration |
| Administration & Integrations > Integrations & Connected Applications | Integration Overview | `/app/integrations` | Administration > Integrations & Connected Applications > Integration Overview |
| Administration & Integrations > Integrations & Connected Applications | Connected Applications | `/app/integrations/apps` | Administration > Integrations & Connected Applications > Connected Applications |
| Administration & Integrations > Integrations & Connected Applications | SampForce | `/app/integrations/sampforce` | Administration > Integrations & Connected Applications > SampForce |
| Administration & Integrations > Integrations & Connected Applications | SampTrek | `/app/integrations/samptrek` | Administration > Integrations & Connected Applications > SampTrek |
| Administration & Integrations > Integrations & Connected Applications | SampConnect | `/app/integrations/sampconnect` | Administration > Integrations & Connected Applications > SampConnect |
| Administration & Integrations > Integrations & Connected Applications | Client Onboarding Form | `/app/integrations/client-form` | Administration > Integrations & Connected Applications > Client Onboarding Form |
| Administration & Integrations > Integrations & Connected Applications | Vendor Onboarding Form | `/app/integrations/vendor-form` | Administration > Integrations & Connected Applications > Vendor Onboarding Form |
| Administration & Integrations > Integrations & Connected Applications | Data Import & Synchronization | `/app/integrations/data` | Administration > Integrations & Connected Applications > Data Import & Synchronization |
| Administration & Integrations > Integrations & Connected Applications | API & Webhook Management | `/app/integrations/api` | Administration > Integrations & Connected Applications > API & Webhook Management |
| Administration & Integrations > Integrations & Connected Applications | Integration Logs & Error Monitoring | `/app/integrations/logs` | Administration > Integrations & Connected Applications > Integration Logs & Error Monitoring |
| Administration & Integrations | Master Data | `/app/master-data` | Administration > Master Data |
| Administration & Integrations > Master Data | Import | `/app/master-data/import` | Administration > Master Data > Import |
| Administration & Integrations > System configuration | Bidding rules | `/app/settings/bidding` | Administration > Bidding, TAT & workflow rules > Bidding rules |
| Administration & Integrations > System configuration | Currency | `/app/settings/currency` | Administration > Bidding, TAT & workflow rules > Currency |
| Administration & Integrations > System configuration | Escalations | `/app/settings/escalations` | Administration > Bidding, TAT & workflow rules > Escalations |
| Administration & Integrations > System configuration | Workflows | `/app/workflows` | Administration > Bidding, TAT & workflow rules > Workflows |
| Administration & Integrations > System configuration | Storage | `/app/system/storage` | Administration > Logs & storage > Storage |
| Administration & Integrations > Audit logs | Activity log | `/app/activity` | Administration > Logs & storage > Activity log |
| Administration & Integrations > Audit logs | Log archive | `/app/system/archive` | Administration > Logs & storage > Log archive |

Addresses that only forward: `/app/dashboards/clients?tab=clients` and `?tab=contacts` (now `/app/clients` and `/app/clients/contacts`), `/app/clients/sources`, `/app/clients/:id/contacts`, `/app/clients?kind=vendors`, `/app/procurement`, `/app/vendor-rates`, `/app/dashboards/vendors?tab=…`, `/app/rfqs`, and the old analytics addresses. `/app/procurement/:id` and `/app/dashboards/vendors/:id` still open a single request or vendor.

**My access** (`/app/access/mine`) is a page of Home > My Profile for everybody. The Console has its own entry, **Users & access** (`/console/users`).

## Industries and services

- Bids > New bid: step 1 is *Industry and services*. The six steps after saving are at `/app/bids/:id/send?step=scope`.
- Master Data has a tab *Industries and services* (`/app/master-data?view=services`).
- Console: *Industries and services* (`/console/master-data`) and the tab *Industries and services* of a client (`/console/clients/:id?tab=catalogue`).


## Public website

`/` and the pages listed in [WEBSITE.md](WEBSITE.md) are open to everybody and have a menu of their own, managed under Console > Public website. The application menu does not change.

## External Workspace Management

- Administration > External Workspace Management `/app/external` is the overview of both sides. The workspaces of clients (`/app/external/clients`) and *Approve and release* (`/app/external/releases`) are in Clients, those of vendors (`/app/external/vendors`) in Vendors.
- On a bid: the card *Client Workspace*. On the vendor quotations of a bid: the tab *Workspaces and award*.
- The portals `/client-workspace/<address>` and `/vendor-workspace/<address>` have a menu and a sign-in of their own, see [EXTERNAL-WORKSPACES.md](EXTERNAL-WORKSPACES.md).

## Rules of the Console Admin and own arrangements

- Rules of the Control Center are kept by the key of a section, entry or page. The migration `20270112090000_menu_eight_sections` writes rules of sections and entries that changed down for their pages, so the same pages stay closed. Names of sections and entries that still exist stay; a place in the old order is dropped. The history names every change. Rollback beside it.
- An own order of a person (`preferences.menu`) stays as far as sections and entries still exist. "Reset" gives the usual order.
- An address that moves to another entry needs the same care: a rule on the old entry has to follow the page.
