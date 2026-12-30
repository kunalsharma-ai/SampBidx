# Client contacts and the recipients of a bid

One client can have up to 100 active contacts. A bid keeps its own list of recipients, so a choice for one bid never
changes the directory, and a change in the directory never changes a bid or an e-mail that was sent.

| Where | What it does | Needs |
|---|---|---|
| `/app/clients/:id/contacts` | Contact Directory: search, filters, cards, history of each person | View on Client Contacts |
| New bid, step 1, and the Details of a bid | Client Recipients & Communication Contacts: main recipient, additional To, CC, BCC, preview | Edit on Bids |
| "Add New Client Contact" | Saves a person in the directory, or uses the person for this bid only | Create on Client Contacts |

## Contacts

- Categories: primary, additional, CC, authorised representative. Several people can be primary; exactly one active
  person is the **default** primary contact, who is suggested on new bids. CC contacts are suggested for CC.
- An address, official or alternative, exists once per client, also when the person is inactive. The answer to a second
  one names the existing contact in `existing`.
- `isPrimary`, `defaultTo` and `defaultCc` are kept in step with the category for everything that still reads them.
- Deactivating keeps every history. Inactive people are never suggested, cannot use the client portal, and the app warns
  before they are put on a bid. The default primary contact needs a successor.
- Only somebody without bids and e-mails can be removed. When the client form takes off a person with history, the person
  becomes inactive.
- `ContactChange` keeps who changed what. E-mails in a person's history are those of bids the reader can open and the
  reader's own; a blind copy is shown only to the sender and to Super Admins.
- People at vendors work as before.

## Rights

Feature `client_contacts`. View: see and choose. Edit: add. Full: change, choose primary and CC, deactivate, remove. Each
is also a single action (`create`, `edit`, `manage`, `delete`). Default: Admins Full, Members Edit. The Console switches the
module per plan or organisation; without it no contacts can be added to clients. The module belongs to every organisation
with Clients, also when its plan does not name it, such as the Free plan. On a new bid, a person without the right to add
contacts sees beside the field, before going on, that an address is not a saved contact. The migration gave everybody the level
that fits what they could do with Clients before.

## Recipients: what a composer reads

`GET /api/bids/:id/recipients` returns `BidRecipients` from `packages/core/src/contacts.ts`:

```ts
{
  bidId, client: { id, name },
  saved,      // false: nobody chose yet, the lists are a suggestion from the directory
  editable,   // the reader may change them
  to, cc, bcc, // entries; to[0] is the main recipient, the rest of `to` are additional ones
  hiddenBcc,  // number of BCC addresses the reader may not see
  warnings: [{ email, code: "INACTIVE" | "DO_NOT_EMAIL" | "NOT_IN_DIRECTORY", message }],
}
// entry
{ email, name, designation, department, phone, notes, category, source: "DIRECTORY" | "BID_ONLY" | "TYPED", contactId }
```

`PUT` takes `{ to, cc, bcc }` with the same entries (only `email` is required). An address is on one line only, at most 20
on each. Addresses outside the directory need the right to add contacts. `POST /api/bids` accepts the same object as
`recipients`. `addressesOf(r)` gives plain address lists. On the server `savedRecipients(prisma, bidId)` in
`bids/recipients.ts` returns the saved lists or null. The preview of the quotation mailer returns the same object as
`recipients`.

The main recipient and the contact person of the request (`Rfq.contactEmail`) are always the same person: changing one
changes the other. A bid that gets another client starts with that client's suggestion.
