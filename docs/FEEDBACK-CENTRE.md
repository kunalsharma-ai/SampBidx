# Feedback & Suggestions Centre

One place for ideas, questions, problems and compliments about SampBidx. People send them from **Overview > Feedback & Suggestions** or from the small **Feedback** button on every page. The Console, and people of a company to whom the Console gave the right, work on them.

It is not a second support chat. Conversations with the SampBidx team stay in SampConnect.

## Where things are

| What | Address |
| --- | --- |
| First page, form | `/app/feedback` (the form opens as a panel on every page) |
| My Feedback, one submission | `/app/feedback/mine`, `/app/feedback/:id` |
| Manage Feedback (company) | `/app/feedback/desk`, `/items`, `/items/:id`, `/insights` |
| Console | `/console/feedback`, `/items`, `/items/:id`, `/insights`, `/work`, `/settings` |

Code: `packages/core/src/feedback.ts` (settings, checks, words), `apps/api/src/feedback`, `apps/web/components/features/feedback`.

## Features in the Control Center

| Feature | Starts as | What it does |
| --- | --- | --- |
| `feedback` | on for everybody | The whole Feedback Centre |
| `feedback_shortcut` | on | The button on every page |
| `feedback_files` | on | Screenshots, files, recordings |
| `feedback_manage` | off until the Console grants it | A company reads and answers its own feedback, with single rights for answering, changing, assigning, exporting and archiving |

They can be ruled for everybody, a plan, a company, a workspace, a role or one person. The API checks them on every request.

## Rules

- A submission is confirmed only after the database saved it. One form is saved once, however often it is sent.
- People see only their own feedback. People of a company who look after feedback see that of their company, never their own submissions in the desk, and scoped Admins never see anonymous ones.
- Internal notes, planned work and names of Console people never leave the server for the person who sent it. A company never sees notes of the Console.
- Resolved, Rejected and Awaiting User Response need a text. Nothing is answered or resolved by itself.
- Anonymous feedback (off at the start) stores no name, e-mail address, role, workspace or technical details with the submission. The account behind it stays in the database, so that the person finds the answer. It is shown to nobody.
- What looks like a password, access key or card number is taken out of the text before saving.
- Files are checked by content and size (up to 8 MB) and open only for the sender and the people who look after the submission.
- Similar submissions are counted together by their words. They are never merged or deleted.
- E-mail goes out through the SMTP connection of the platform. When it cannot be sent, the history says so.
- Retention is off at the start. When it is on, only finished feedback is deleted.

## Settings

Console > Feedback & Suggestions > Settings: categories, form fields, ratings, quick cards, files, statuses, priorities, rights of the sender, notifications and their texts, texts of the pages, the button, the team, figures for companies, anonymous feedback, technical details and retention. Two people cannot overwrite each other: the second one is told to load the page again. A category or status that is in use cannot be deleted, only switched off.

## Data

`Feedback`, `FeedbackEntry` (history, messages, notes), `FeedbackTopic` (planned work), `FeedbackSettings`. Migration `20261229150000_feedback_centre`, with a rollback next to the others.
