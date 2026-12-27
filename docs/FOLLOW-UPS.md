# Follow-ups, e-mail chains and the Email Center

## In short

A bid e-mail that the mail server accepted plans the next follow-up for the responsible person, by the company's policy. Follow-ups go into the e-mail chain the sender chose. SampBidX **sends only**, through the connected SMTP account. It never reads a mailbox for this, so a client's answer is recorded by a person with "Client replied".

| Page | Address |
|---|---|
| Follow-Up Center: figures, list, actions | `/app/follow-up-center` |
| Calendar (day, week, month; by employee or client) | `/app/follow-up-center/calendar` |
| Email performance per person | `/app/follow-up-center/performance` |
| Follow-up templates | `/app/follow-up-center/templates` |
| Follow-up policy | `/app/follow-up-center/policy` |
| Email Center: composer and folders | `/app/email/compose`, `/app/email/mailbox?folder=…` |
| E-mails of a bid | tab E-mails of the bid; a client's page shows all of theirs |

## The policy

`packages/core/src/followUpPolicy.ts` holds the shape, the defaults and all date rules; it has no database access. Every save makes a new version with its author, reason and start (now or later). A version that has not started can be taken back.

- **A plan keeps a copy of its steps.** Follow-ups already planned change only when the person saving chooses "Give them new dates".
- **Order of rules:** the first active rule that fits is used, otherwise the company settings.
- **Dates:** business or calendar days, weekdays, company holidays, preferred time and time zone come from the organisation.
- **On the day:** remind the employee (default), prepare for approval, or send automatically. Automatic sending is off until somebody with the right switches it on.

| Right | Allows |
|---|---|
| `follow_up_policy` create, configure, edit, approve | Intervals, general settings, rules, escalation: each on its own |
| `follow_up_templates` | Use, change, create, switch on or off, delete |
| `follow_up_control` | Another person's follow-ups: reassign, pause, dates beyond the limit |

Super Admins always have all of them and give them out under Access.

## Never two by accident

- A bid has at most one open plan for its client. The database enforces it.
- Each accepted e-mail is handled once (`EmailLog.followUpAt` is claimed in the same transaction).
- A follow-up written by hand counts as the planned one, and the next date is counted from it.
- Planning another one beside it asks first: move the date, or really plan both.
- Failed e-mails, e-mails without a bid, and e-mails to colleagues or vendors plan nothing.
- Client replied: paused until a person continues. Won, lost, cancelled or archived: ended.

## E-mail chains

A `MailConversation` is one chain; `Bid.conversationId` is the one in use. The composer offers:

1. **Continue existing e-mail chain.** `In-Reply-To` and `References` name the earlier messages and the subject stays "Re: original subject".
2. **Start a new e-mail conversation.** New subject and no references. It is still saved with the client, request and bid, and later follow-ups continue it.

The client's own request becomes the start of the chain when its `.eml` file or its message details (with `Message-ID`) are given once, in New bid or in the composer. Subjects alone never connect anything. How messages are grouped on the client's side is decided by the client's mail program.

People who may not open a bid cannot read its conversation. Hidden recipients and prices need their rights. "Send me a hidden copy" (My settings) puts a copy into the sender's own mailbox.

## Who gets it

- The composer suggests the people of the conversation, or the recipients chosen on the bid (see [CLIENT-CONTACTS.md](CLIENT-CONTACTS.md)) when a new conversation starts.
- Inactive contacts are left out of the suggestion. Writing to one by hand is possible after a warning. Addresses that opted out or bounced are refused.
- A follow-up skips both. When nobody is left it goes to the main recipients chosen on the bid now; without one the plan pauses, says why, and reminds its owner.
- E-mails already sent keep their recipients.

## What the states mean

**Accepted** means that the SMTP server took the message. **Delivered** appears only when the provider reports it. Both are counted apart.

## Changing it

- Code: `apps/api/src/followups` (`plans.service.ts` plans, `conversations.ts` chains, `center.controller.ts` pages), `apps/web/components/features/{followups,mail}`.
- Every sent e-mail reaches `PlansService.mailSent` through `SmtpService.onSent`. Do not plan follow-ups anywhere else.
- Ready templates: `packages/core/src/followUpTemplates.ts` (30). Placeholders work in any letter case, with a fallback: `{{Client_Contact_Name|Sir or Madam}}`.
- Tests: `apps/api/test/follow-up-center.e2e.test.ts`, `packages/core/src/followUpPolicy.test.ts`.
- Migration `20261228090000_follow_up_center`, with its rollback in `apps/api/prisma/rollback`.
