# Terms & Conditions engine

Place: Templates & Design Studio > Terms & Conditions (`/app/terms`), and the tab "Terms" of every bid.

**Commercial terms are not a signed MSA or NDA.** Attaching the terms PDF to an e-mail does not show that a
separate agreement was signed or accepted. The PDF and the bid screen say so. Clauses about tax, liability and the
law of a country should be read by a lawyer before they are published.

## Parts

| Part | Where |
| --- | --- |
| Pure engine: conditions, scopes, conflicts, duplicates, variables | `packages/core/src/terms.ts` |
| First setup (clauses, templates, rules as data) | `packages/core/src/termsSeeds.ts` |
| Library, versions, approval, history | `apps/api/src/terms/library.service.ts` |
| Terms of one bid, PDF, e-mail attachment | `apps/api/src/terms/engine.service.ts`, `pdf` |
| Other terms for one bid | `apps/api/src/terms/exceptions.service.ts` |
| Pages | `apps/web/components/features/terms` |

## How the terms of a bid are chosen

1. Every published template whose conditions fit is used. The general template only steps in when no other fits.
2. Clauses with own conditions join by themselves. Rules add or leave out clauses and can set the advance payment.
3. A closer clause (project, client, country, project type, service, industry) takes the place of a general one it names.
   A mandatory clause only goes away through such a replacement or an approved exception.
4. The same clause or the same text is printed once.
5. Variables such as `{{client_name}}` are filled from the bid. A missing value stops submission and sending;
   a placeholder never reaches a client.

The advance payment has one source, the price of the bid. A rule can fill it; when price and rule differ, the bid
shows the problem and cannot be submitted.

An approved quotation keeps its clauses, text and versions. On a revision a person chooses between the original
and the updated terms and gives a reason.

## Rights (checked by the API)

- View: read the published terms. Bid editors may ask for other terms for one bid.
- Edit: write drafts and send them for approval.
- Full: publish, decide exceptions, settings, leave the PDF out of one e-mail (logged).

A published text only changes through an approval. With "second person" switched on, nobody publishes their own
sensitive change.

## Vendors

Vendor clauses are a separate kind. Client details and client variables cannot be used in them, and client terms are
never attached to a vendor e-mail.

## Setup and rollback

Migration `20261229090000_terms_engine`, with a rollback beside it. The first setup is published only for an
organisation without clauses of its own; otherwise it arrives as drafts. Industries and services come from
the catalogue of the organisation, see [CATALOGUE.md](CATALOGUE.md).
