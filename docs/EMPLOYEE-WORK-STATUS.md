# Employee Work Status

An entry of **Overview**, under Team Status. Super Admins and Bid Managers see "Employee Work Status", Bid Executives "My work". The pages of the subject are the row of links above the page. The Console has its own page with numbers only.

## Online is not work

Two things are kept apart everywhere: the **status** (is the application open, is somebody on leave) and the **work** (finished steps in the bidding records). Clicks, keys and the mouse are never recorded, and no figure or alert is built from the time online. "What is tracked" on every page lists what is kept and what is not.

## Where the figures come from

- `apps/api/src/work/work.sql.ts` is the only place where work is counted. Live page, trends, comparison, targets, alerts and reports all read it, so they cannot disagree. Definitions in words: `WORK_FIGURES` in `packages/core/src/work.ts`, shown as a hint on each figure.
- There is no second list of activities. Bids, requests, approvals, e-mails and planned follow-ups are counted from their own records; the timeline reads the audit log. Only two things had no record before: who first priced or changed a costing (`CostingWork`), and the time per day in the application (`WorkDay`).
- One bid counts once, however many quotations or revisions it has. In a total, a bid that two people worked on also counts once.
- A follow-up counts when the mail server accepted it. Drafts, planned, failed and returned e-mails do not count. E-mails a sequence sends by itself are shown on their own and are not somebody's work.
- A follow-up done by hand right after the e-mail for the same bid counts once.
- Days begin and end in the organisation's time zone. Working days, hours and holidays come from TAT Management.
- A period that still runs is compared with the same part of the period before it.

## Status

`In Progress` (a bid or request is open for editing), `Busy`, `Active`, `Away`, `On leave`, `Offline`, `Inactive`. Inactive needs a number of **working** hours without sign-in and without recorded work; evenings, weekends, holidays, leave, meetings and offline work never count. The limits are under Alerts & rules.

## Who sees what

| Role | Sees |
| --- | --- |
| Bid Executive | Only the own work, targets, leave and alerts |
| Bid Manager | The people of the teams they look after |
| Super Admin | Everybody in the organisation, sets the rules and targets for all |
| Console | Numbers per organisation, and whether time in the application may be kept at all. No people, bids or prices |

The API applies this on every address, exports included. Permission: `work_status`. A bid the viewer may not open appears in a list without its number and name. No costs, margins or prices are on these pages.

## Comparison, targets and alerts

- People are listed by name. No rank is given by the number of bids. A rate needs at least three finished cases for the balanced view.
- Targets: for everyone, a role, each person of a team, one person, or a team together. The closest one applies. Leave makes weekly and monthly targets smaller; days off have none.
- Alerts are told once a day at most, never about somebody on leave. "No sign of work" and "Behind the daily target" are off until a Super Admin turns them on.

## Code

| What | Where |
| --- | --- |
| Definitions, status, targets, alert rules | `packages/core/src/work.ts` |
| Counting, API, reports, alert job, Console | `apps/api/src/work/` |
| Screens | `apps/web/components/features/work/`, `app/work.css` |
| Migration, with rollback | `20261228090000_employee_work_status` |

A new kind of work: write its audit action, add it to `WORK_ACTIONS`, and, when it is a figure, to `workEvents` and `WORK_FIGURES`. A new table with personal data must also be erased in `records/removal.ts`.

Counting is shared by all viewers of an organisation for three seconds, and open pages are told about new work less often where counting takes longer (2 to 20 seconds).
