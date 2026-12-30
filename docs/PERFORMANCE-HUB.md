# Revenue & Performance Hub

Who brings business, what it is worth, what has been paid, and what people earn from it. Every figure is worked out from bids, revenue entries, statements and targets in the database. Nothing is a sample.

Calculations: `packages/core/src/performance.ts` (figures and commission), `performanceRank.ts` (rankings, badges, rewards). API: `apps/api/src/performance`. Pages: `apps/web/components/features/performance`. The page list is in [NAVIGATION.md](NAVIGATION.md).

## Business Relationship Owner

The person who brought the client or the project. Not the creator, the Bid Manager or the Bid Executive.

- Chosen from the **Relationship Owner Directory** in every form, import and e-mail intake. No free text, no two spellings of one name. A new name is in every form at once.
- **+** (*Add relationship owner*) stands beside the field in every form, for people with the right to add to the directory (Super Admins by default). **Existing user** links the account of a colleague, so they see their own figures; role and rights do not change. **New person** takes one or many names, one on each line or separated by commas. Nobody is added twice: a name or account that is in the directory already is chosen, and an archived person can be brought back. A typed name that matches a user account is only offered for linking, never linked by itself. **Edit the list** opens the directory, where a person can be renamed, archived and brought back. Nobody is deleted, because their business stays.
- The directory belongs to every plan with bids, also to plans without the Revenue & Performance Hub, because every bid form asks for a person of it. The Console can still switch it off.
- Required for new bids as soon as the directory has an active person. Without a choice, the owner of the client is used. A client without an owner gets the owner of its first bid.
- A request from SampForce belongs to the salesperson who sent it, once that SampForce account is linked (see *SampForce activity*).
- Other requests from outside without an owner are listed under *Business ownership > Bids without an owner*, where many can be assigned together. Older bids are listed there too. Nothing is guessed.
- Changing an owner needs the right *Business Ownership*. **Correct a mistake** changes the past as well. **Hand over from a day** leaves earlier business with the previous owner. Both ask for a reason and stay in the history.
- Credit can be shared. Shares never exceed 100%.
- A person in the directory needs no account. To see their own figures, link one.

## SampForce activity

Relationship Owners are salespeople and work in SampForce. What they send from there is written down (`SalesSender`, `SenderActivity`) and shown under *SampForce activity*, on *My business performance* and in each profile: requests, clients, calls, meetings, notes, follow-ups, e-mails and documents, with the way from the request to the money.

- **Linking.** A person with the right for the directory links each SampForce account once, under *Accounts*. An account is recognised by its number, then by its e-mail address. The directory person with the same address is proposed, never linked by itself. Nobody is matched by name.
- **Credit.** A new bid of a linked account belongs to that person, and so does a client that is new in SampBidx. While the account is unknown the bid waits without an owner, even if the client has one. After linking, SampBidx lists what waits, and a person chooses what to give. An account that is set aside (an assistant, for example) follows the owner of the client.
- **Changes in SampForce** never move credit. They are listed under *Changed in SampForce* until somebody decides.
- **No points.** Activity counts work. It does not change ranks, commissions or incentives.
- **Figures.** Requests are chosen by the day they were sent, and their state is that of today. Money is only the share of the person who sent the request.
- **Earlier records.** Requests and clients that came before are written down shortly after the server starts, as far as SampForce sent a name with them. Their credit is not touched.
- **Still needed from SampForce:** the number of the user, the salesperson on clients, `sent_at`, `sent_by` and the message `activity.upserted` (specification, items 7 to 10). Until then requests are recognised by e-mail address, and clients and other activity stay empty. Tested against a simulated SampForce only.

## Money

| Name | Meaning |
|---|---|
| Business generated | Value of the opportunities: the quotation, otherwise the estimate, otherwise the budget. Potential, not revenue |
| Awarded | Value of won bids |
| Confirmed | By the rule of the organisation: awarded, invoiced (default), collected or confirmed by hand |
| Invoiced, collected | Entries by a person with the right *Revenue Entries*, or payments reported by SampTrek |

These are never added together. No invoicing system is connected, so invoices are entered by hand. A wrong entry is voided with a reason and stays visible.

Amounts in other currencies are converted with the rates of the organisation, by default the latest one. A missing rate is reported on the page; it blocks a commission statement and a final ranking instead of counting as zero.

Archived bids leave the figures, as in Analytics. Permanently deleted bids take their entries with them, but statements and final rankings stay.

## Rankings

- **Revenue** and **Business development** are separate boards. **Overall performance** is a weighted score from 0 to 100.
- Money is one group in the score. An amount counts once, at the furthest stage it has reached. With collected 35 and awarded 25, money that was received counts in full and money that is only awarded counts 25 of 60.
- A figure in which nobody has a value gives its weight to the others. A conversion rate counts from three decided bids. Equal scores share a rank.
- Press a score to see how it was worked out.
- Weights are versions with a first day. **Preview the ranking** shows the effect before saving.
- **Finalising** a period freezes ranks and scores, names the champions and gives badges and rank rewards. A correction needs a reason and makes a new version; the old one stays.

## Commission, incentives and targets

- Rules: percentage, slabs, or a fixed amount per project or per period, on collected, invoiced, confirmed or awarded money or on open opportunities, for all or some business categories, with a minimum and an own list of people.
- A statement goes from prepared to approved to paid. Later changes to bids never alter it; the difference goes into a follow-up statement.
- Rules cannot start inside a period that already has a statement.
- Incentives (goal, rank, champion title or by hand) are separate from commission.
- Results of a target freeze ten days after its end.
- Nobody decides about their own commission, reward or target, except the primary Super Admin, who has nobody above them.

## Who sees what

| Role | By default |
|---|---|
| Super Admin | Everything |
| Admin | Figures of their teams. No confidential earnings, company-wide revenue or financial exports |
| Member | Their own figures, commission, rewards, targets and badges, and the leaderboard as far as *Ranking settings* allows |

Rights are in *Roles & Permissions*, group *Revenue & Performance Hub*. The API checks them on every call and leaves hidden amounts out of pages, files and notifications.

## Difference to Analytics

*Analytics > Employee performance* follows the person who worked on a bid. The hub follows the person who brought it. Both use the same definitions of won, lost and conversion, and link to each other.

## Background work

Every two hours: earlier SampForce requests that are not written down yet, payments from SampTrek, targets that were reached or end soon, and rewards of finished periods.
