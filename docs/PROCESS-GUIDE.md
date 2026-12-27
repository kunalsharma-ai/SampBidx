# Workflow & Process Guide

A section of the application menu (`/app/guide`) that explains the organisation, the way of a bid and each person's part. Everything is worked out from records. There is no stored progress that could go wrong, no sample data and no call to an AI service.

## Three pictures, never mixed

| Picture | Question | Page |
|---|---|---|
| Hierarchy | Who works here, and who reports to whom? | `/guide/people` |
| Workflow | How does a bid go through the organisation? | `/guide/workflow` |
| One bid | What has happened to this bid, and who acts now? | `/guide/bids`, `/guide/bids/:id` |

The other pages: `/guide` (organisation), `/how`, `/roles`, `/coordination`, `/journey` (the reader's own part), `/work` (what waits for whom), `/analytics`, `/start` (first steps), `/settings`.

## How a stage gets its state

`packages/core/src/process.ts` holds the engine. It knows no database and no screen.

- A **stage** has activities. An activity names the **signal** that proves it (`PROCESS_SIGNALS`), for example `priced` or `sent`. `apps/api/src/process/facts.ts` reads the signals of many bids at once.
- A stage is completed only when the records show every needed activity. A stage without such a record is confirmed by a person of the responsible role (`ProcessMark`: name, time, reason).
- States: pending, active, waiting (for approval), delayed, blocked, rejected, done, skipped.
- After a revision costing, approval and submission count again as the next round. Earlier rounds stay in the timeline.
- Stages without a common order run side by side. A switched-off stage hands its predecessors on.

## Workflows and versions

- Without a workflow of its own an organisation follows the ten standard stages from the code.
- Saving always adds a `ProcessVersion`; nothing is overwritten. A bid follows the version that was in use when it was created. A person with Workflow Settings can move one bid with a reason (`ProcessPin`). It is logged and the responsible person is told.
- A workflow can be limited to industries, services or project categories. The most specific one wins.
- "Must be complete before a quotation is handed in" (`gate`) is checked by the API when a quotation is submitted. It is off in the standard stages.
- Time limits and escalation: `process.jobs.ts`, every 15 minutes, once per stage and round.

## Access

| Feature | Super Admin | Bid Manager | Bid Executive |
|---|---|---|---|
| `process_guide` | full | edit | edit |
| `process_analytics` | full | view | view (own bids) |
| `process_config` | full | view | none |

All three belong to `STANDARD_FEATURES`: every organisation has them unless the Console takes them away. The guide opens nothing: bids need access to bids, colleagues follow Team Status, the workload of others needs Workload, and counts of inactive accounts need User Management. Prices and costs are never sent.

## First steps

`GUIDE_STEPS` lists them by role and access. A step with a `proof` is ticked by a record (for example the first price somebody saved); the others are confirmed by the person (`GuideStep`). The dashboard shows a card for 45 days after the first sign-in, until all is done or the person puts it away.

## Data

Migration `20270101090000_process_guide`: five new tables (`ProcessWorkflow`, `ProcessVersion`, `ProcessPin`, `ProcessMark`, `GuideStep`). No existing table is changed. Rollback: `apps/api/prisma/rollback/20270101090000_process_guide.sql`.

## Adding things

- A new record that proves an activity: add it to `PROCESS_SIGNALS` and to `facts.ts`.
- A new page people use in a stage: `PROCESS_MODULES`.
- A new first step: `GUIDE_STEPS`, and its proof in `process.service.ts`.
