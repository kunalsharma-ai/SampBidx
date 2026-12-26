<img src="img/logo-sampconnect.png" alt="SampConnect" height="56">&nbsp;&nbsp;<img src="img/logo-sampbidx.png" alt="SampBidx" height="56">

# SampConnect and SampBidx: Integration Specification

Version 1.0 · 26 December 2026

For the SampConnect team and the administrators of both applications. SampConnect stays the only place for messages, calls and shared files. SampBidx opens the right conversation for a bid, a client or a person and shows that something new arrived.

**What we need from you:** nothing new for these functions. They use the module API SampConnect already has and the `sampbidx` partner product (pull request 419, merged on 26 December 2026). This document records the agreement, so that later changes in SampConnect do not break it. It was tested against SampConnect's own code running locally, not against the live server.

## 1. Architecture overview

There are two connections, and both can be used together.

| Connection | Made by | Used for |
|---|---|---|
| Partner link | Console Admin, once for all clients | The SampConnect panel inside SampBidx, automatic organisations and accounts |
| Organisation key | Super Admin, or delivered by the partner link | Chats of a bid, a request, a client or a team |

SampBidx builds no messaging of its own on top of SampConnect.

## 2. Application responsibilities

| Data | Owner | What SampBidx does |
|---|---|---|
| Messages, calls, files in a chat | SampConnect | Opens them. Never copies or stores their content |
| Bids, clients, vendors | SampBidx | Sends reference and title of a record, and a link back. Never prices, costs or margins |
| Who may open a record | SampBidx | Checks it before every call |
| Members of a chat | SampConnect | SampBidx adds the owner and the team. It cannot remove people |

## 3. Data flow diagrams

![Person to SampBidx to SampConnect: the normal course](img/sampconnect-open.png)

## 4. API endpoints

| Purpose | Method and path | State |
|---|---|---|
| Check the key | `GET /api/v1/integration/me` | Built |
| Link a person by e-mail | `PUT /api/v1/integration/identities` | Built |
| Find or create the chat of a record | `PUT /api/v1/integration/records` | Built |
| Find a group chat | `GET /api/v1/integration/records/{type}/{id}` | Built |
| Sign a person in once | `POST /api/v1/integration/launch` | Built |
| Act for the person who clicked | `POST /api/v1/integration/widget-sessions` | Built |
| Open a one-to-one chat | `POST /api/v1/conversations` | Built |
| End that session | `POST /api/v1/auth/logout` | Built |

**Possible later, only if both sides want it**

| Wish | What SampConnect would need |
|---|---|
| Remove people from a record chat | An address that takes a member out |
| Know whether new record channels are private | The setting in the answer of `/integration/me` |
| Start a call from SampBidx | A call link for a conversation |

## 5. Authentication

`Authorization: Bearer sk_…`, the Connect API key of the module SampBidx, made in SampConnect under Integrations, Sampledge modules, SampBidx, Keys and test. SampBidx shows Connected only when `/integration/me` answers with the module `sampbidx`.

The partner link uses a partner key (`pk_sampbidx_…`), entered once by the Console Admin. Neither key ever reaches the browser. People are signed in with a code that works once and for one minute.

## 6. Webhook events

| Event | Meaning | What SampBidx does |
|---|---|---|
| `message.created` | A new message in a linked chat | Notes that there is something new. Text, sender and files are not stored |

Address: `https://<sampbidx address>/api/hooks/sampconnect/<organisation>`. Here SampConnect makes the signing secret, and it is pasted into SampBidx.

Header `Sampledge-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">`. While a secret is being replaced, two `v1` values may be sent. Messages older than 5 minutes are refused, and `Sampledge-Delivery` recognises repeats.

## 7. Request and response examples

**Open the chat of a bid** (`PUT /api/v1/integration/records`, shortened)

```json
{
  "record": {
    "recordType": "bid",
    "externalId": "8cf77b18-…",
    "title": "BID-2027-0042 Coffee habits in Northern Europe",
    "url": "https://bidx.example.com/bids/8cf77b18-…"
  },
  "topic": "SampBidx bid BID-2027-0042",
  "members": [
    {
      "externalUserId": "…"
    }
  ]
}
```

**Sign the person in** (`POST /api/v1/integration/launch`)

```json
{
  "user": {
    "externalUserId": "…"
  },
  "conversationId": "conv-1",
  "view": "tab",
  "deviceName": "SampBidx"
}
```

**New message** (sent by SampConnect)

```json
{
  "id": "evt-1",
  "type": "message.created",
  "tenantId": "…",
  "createdAt": "2027-01-05T08:00:00Z",
  "data": {
    "message": {
      "messageId": "m1",
      "senderId": "…"
    },
    "record": {
      "module": "sampbidx",
      "recordType": "bid",
      "externalId": "8cf77b18-…",
      "title": "BID-2027-0042"
    }
  }
}
```

The examples show the fields SampBidx uses. The complete description is in SampConnect's own `docs/sampledge-modules.md`.

## 8. Field mapping

| SampBidx | SampConnect |
|---|---|
| User id and e-mail | `externalUserId`, linked to the account with the same e-mail |
| Bid, request or client id | `externalId` with `recordType` `bid`, `rfq` or `client` |
| Bid ID and title | `title` of the record |
| Address of the bid | `url` of the record |
| Super Admin | Administrator (partner link) |
| Admin and Member | Member (partner link) |

## 9. Database references

| SampConnect | SampBidx |
|---|---|
| Account id | Link table of people and accounts for each connection |
| Conversation id | Link table of records and chats |
| Organisation id (`tenantId`) | Options of the connection. A key of another organisation starts with new links |

SampBidx has no copy of messages in its database.

## 10. Synchronization frequency

| What | When |
|---|---|
| Opening a chat | At the moment of the click |
| New message notice | Within seconds, by signed message |
| People | When somebody is added, changed or leaves (partner link), or by hand with Sync users now |

## 11. Error handling

| Situation | What people see |
|---|---|
| No SampConnect account with this e-mail | A sentence that says so and who can invite them |
| Key refused | Connection error on the card. The chat buttons disappear |
| SampConnect does not answer | "Try again in a moment". Nothing in SampBidx is blocked |
| New record channels are public | Record chats stay hidden until a Super Admin confirms Private |

## 12. Retry mechanism

Opening a chat is not repeated in the background, because a person is waiting: they see the reason and can press again. Synchronizing people is tried again automatically and lists who is left. SampConnect repeats a message notice by its own rules with the same `Sampledge-Delivery`.

## 13. Duplicate prevention

- One chat for each record: `PUT /integration/records` returns the existing one.
- One account for each person: linked by e-mail, never created twice.
- One-to-one chats are SampConnect's own direct messages, the same from both sides.
- A message notice with a known delivery number is ignored.

## 14. Security requirements

| Subject | Rule |
|---|---|
| Transport | HTTPS with TLS 1.2 or later. SampBidx follows no redirects and calls no private network addresses |
| Keys and secrets | One per organisation. SampBidx stores them encrypted (AES-256-GCM) and never shows them again. Keep yours in a secret store, never in a web page, an app or a log |
| Exchange | Through a password manager or another secure channel, never by e-mail or chat |
| Separation | A key only ever reaches one organisation's records |
| Logs | SampBidx hides keys, passwords, bank and tax numbers in its logs. Please do the same |
| Rights | Only a Super Admin connects, changes or disconnects |
| New record channels | Must be set to **Private** in SampConnect. The default is public and would let everyone in the organisation read a bid's chat |
| Panel | SampBidx shows only its own SampConnect address in the panel and accepts messages only from it |

## 15. Testing requirements

| No. | Test | Expected |
|---|---|---|
| 1 | Connect with a key of another module | Refused with the name of that module |
| 2 | Open the chat of a bid twice | The same chat |
| 3 | Open it as a person without access to the bid | Not found, SampConnect is not called |
| 4 | Open it without a SampConnect account | A clear sentence, no chat |
| 5 | Send a message in SampConnect | A notice in SampBidx, without its text |
| 6 | Wrong signature | Refused |
| 7 | Set new channels to public | Record chats stay hidden |
| 8 | Disconnect | Bids stay, chats stay in SampConnect |

## 16. Go-live checklist

**SampConnect team**

- [ ] Test address and test key delivered to the Super Admin
- [ ] Items marked "to build" are live in the test environment
- [ ] All tests of part 15 passed together, with dates and names noted
- [ ] Production address and key delivered, test key withdrawn
- [ ] Named contact for technical questions

**SampBidx side**

- [ ] Connection test passed, card shows Connected
- [ ] Signing secret created and stored by the SampConnect team
- [ ] First synchronization or first submission checked against the source
- [ ] Integration Logs & Error Monitoring shows no open failure after one day
- [ ] New record channels set to Private and confirmed in SampBidx
