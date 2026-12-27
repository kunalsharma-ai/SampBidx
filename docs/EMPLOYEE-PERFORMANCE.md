# Employee Productivity & Performance

An entry of **Overview**, below Employee Work Status: "Productivity & Performance", for Members "My performance". Employee Work Status answers what is happening today; this answers how work was assigned, carried out and finished over a month, quarter or year, and it holds the appraisals.

## Three owners of a bid, never mixed

| Owner | Question | Where it is kept |
| --- | --- | --- |
| Business Relationship Owner | Who brought or looks after the client? | Performance Hub (`Company.relationshipOwnerId`). Only read here, nothing about it changed |
| Bid Assignment Owner | Who gave the bid to whom, when, with which deadline and reason? | The assignment history of the bid, which was there before |
| Bid Execution Owner | Who prepared, reviewed, approved, sent and followed up? | The recorded steps of the bid, and `BidDuty` for responsibilities given on their own |

Bringing a client never adds to somebody's execution figures. A responsibility is never changed into another person's: it ends with a reason, and a new one begins. "Team Contribution & Responsibility History" on every bid shows all three side by side with the recorded time of each step.

## Rules of measuring

- **Finished** means the quotation was sent to the client (a recorded submission or an e-mail the server accepted) or the decision not to quote was recorded. A changed status alone finishes nothing. A bid closed without a recorded sending counts as "ended without sending" for nobody.
- Time runs from assignment to completion in **working hours** of the organisation. Nights, weekends, holidays and leave never count.
- Waiting for the client, a vendor, an approval or a hold is taken out first. A reason a person gives counts only after a manager accepted it; nobody decides about their own.
- A task is late through the person, or late **only because of others**. The second counts as in time and is shown apart.
- A bid counts once for a team, also when it went through several hands. Bids given to somebody else and cancelled bids never lower a score.
- Bids are weighed by complexity: a plain bid has 1 point, more countries, methods, vendors and rounds add to it.
- Time actually spent working is not measured and no page claims it. There is no figure from clicks or time online.

## The score

Ten parameters with weights that add up to 100: completion 20, deadline adherence 20, processing efficiency 12, quotation productivity 10, follow-ups 10, accuracy 10, workload 8, ownership 5, collaboration 3, conversion 2. No parameter can weigh more than 50, so no single figure decides.

A parameter counts from three cases, and an overall score needs three parameters. Too few cases give their weight to the others and are shown as "Not enough cases", never as zero. Every score opens to its parts: value, cases, points, weight.

## Periods, history and appraisals

- Week, month, quarter, half-year, financial year or chosen dates.
- The results of every finished period are kept with the rules of that day (`PerformanceRecord`) and never calculated again. They stay when somebody changes role, team or leaves. Only the permanent deletion of a person removes them.
- An appraisal goes: self-evaluation, review, shared, closed. Sharing freezes the figures and the review. The employee can answer.
- Feedback is written once and never changed. **Confidential comments** are visible only with their own right, never to the person concerned, and never in a PDF or Excel file.

## Delay alerts

Nine kinds, checked every 15 minutes during working hours. Limits and readers are set by the Console or, where it allows that, by a Super Admin. The first check only takes stock. More than three of one kind become one message. An alert ends by itself when its cause is gone.

## Who sees what

| Role | Sees |
| --- | --- |
| Member | The own record, own appraisals and alerts. On a bid, who did what, but not whether colleagues were late |
| Admin | The people of the teams they look after, if the Console lets managers see single people |
| Super Admin | Everybody in the organisation |
| Console Admin | Rules and availability per organisation. No people |

Features: `emp_perf`, `emp_contribution`, `emp_compare`, `emp_reports`, `emp_alerts`, `emp_history`, `emp_appraisals`, `emp_confidential`. All are in the feature registry (docs/FEATURE-CONTROL.md). Weights, parameters, limits, places in the comparison and visibility: Console > Employee Performance, for everyone or one organisation.

## Code

| What | Where |
| --- | --- |
| Calculation, weights, periods, alerts, labels | `packages/core/src/productivity.ts` (`workMinutes` in `tat.ts`) |
| Reading the records, API, reports, jobs | `apps/api/src/productivity/` |
| Screens | `apps/web/components/features/productivity/`, `app/ep.css` |
| Contribution of a bid for other pages | `TeamContribution`, `GET /productivity/bids/:id` |
| Migration, with rollback | `20261229090000_employee_performance` |

`facts.ts` is the only place that reads records for this subject, `performanceOf` the only one that counts. A new kind of step belongs there.

## Limits

Definitions of figures are in English in every language. The times are those that were recorded; a phone call nobody wrote down is not in them. A very large organisation (1,000 people, 40,000 bids) waits some seconds for the first view, later views come from a short cache.
