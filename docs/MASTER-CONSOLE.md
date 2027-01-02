# Connection to the Master Samp Console

The Master Samp Console is a separate application that looks after all Samp applications from one place. This connection lets it **read** what the SampBidX Console Admin sees. The Console Admin itself, its account, its sign-in and its pages are not changed by it.

It is **off** until a key is set. Until then every address below answers 404.

## Switch it on

1. In the Master Console, add the application with the key `sampbidx` and the API address `https://<SampBidX address>/api`. It shows one line that looks like `k_1a2b3c=MCowBQYDK2VwAyEA...`. This is a public key, not a secret.
2. Put the line into `MASTER_CONSOLE_KEYS` in the `.env` file of the SampBidX server and restart the API.
3. If `CONSOLE_ALLOWED_IPS` is set, add the address of the Master Console's server. The limit counts for this connection too.
4. Test the connection in the Master Console, approve the parts it may read, and activate it.

To replace the key, put both lines in, separated by a comma, and remove the old one afterwards. To switch the connection off, empty the setting and restart. A mistake in the setting leaves the connection off and writes an error to the log; SampBidX starts anyway.

## What it reads

| Part | From |
| --- | --- |
| Clients with plan, subscription, number of users and contact e-mail address | Clients and Subscriptions |
| Requests for new companies (the newest 200) | Registrations |
| Users with e-mail address, client, role and status | Users & access |
| The Console Admin account | name, e-mail address, status |
| Subscription plans and features | Plans, Feature library |
| Account requests (renewal, quotation, plan change, limits, features, questions), without the messages | Subscriptions, Companies |
| Website enquiries, without spam | Public website |
| Console audit log: `platform.*` actions, without details | Audit |
| Counts of the above | Dashboard |

`GET /api/master/v1/manifest`, `/health`, `/stats` and one address per list. Each part has its own scope, and the Master Console gets only those a Master Owner approves.

## What it never reads

**RFQs, bids, quotations, prices of bids and the clients and vendors of a company**, not even how many there are. The Console Admin cannot open them, so the Master Console cannot either. Also left out: support chats (they are in SampConnect), older help tickets, passwords, two-step secrets, mail server settings and connection secrets.

There is no count of "new registrations": SampBidX only knows whether a request is waiting, and that is sent as "awaiting approval".

## How a request is checked

The Master Console signs every request with its private key (Ed25519). `apps/api/src/masterconsole/signing.ts` is a copy of the file in the SampConsole repository; change it there first. SampBidX checks the key, that the request is for SampBidX, this exact address and this minute, and that it was not used before (table `MasterRequest`). The signature opens nothing outside `/api/master/v1`.

Nothing can be changed through this connection yet: there are no commands.
