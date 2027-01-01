# SampConnect in SampBidx

SampConnect is the chat of SampBidx. A launcher at the bottom right of every page opens it in a panel, already signed in. The Console Admin connects it once for all clients; organisations and accounts are then made automatically.

## Set it up (once, by the Console Admin)

SampConnect must know the `sampbidx` partner product (sampledge-connect PR 419) and one chat per company across the Samp apps (PR 420). SampBidx has no chat of its own any more, so do these steps right after the update: until then there is no chat and no support chat.

1. **SampConnect Console > Connected apps > SampBidx > Connect**: copy the connection code. It is shown once and starts with `scc1_`.
2. **SampBidx Console > Feature & Integration Permissions > SampConnect**: paste it into **Connection code** and press **Connect**. The code holds the SampConnect address and the key; both are stored encrypted and never shown again. SampBidx tests the connection at once and tells SampConnect its own address (`WEB_ORIGIN`), so SampConnect may open inside it. With an older SampConnect that has no such route, a warning names the address to add under **Connected apps > SampBidx > More**. An older key without a code goes under **Advanced**.
3. Wait about a minute. Each client shows **Ready**, and the launcher appears for its people. **Same company?** means that another Samp app already has a company that looks the same: confirm it once in the SampConnect Console, Connected apps, and the client becomes Ready within two minutes.

No new environment variable is needed. `WEB_ORIGIN` (API) must be the public SampBidx address, and `API_URL` (web) must reach the API, as before. Run the migrations `20261226200000_sampconnect_partner` and `20261227110000_support_chat`; their rollbacks are in `apps/api/prisma/rollback`. The web server adds the SampConnect address to its security headers itself, within five minutes of a change.

## How it behaves

- **Only the Console connects:** Super Admins see no address, key or test for SampConnect, and the server refuses such a call. A client that once entered its own key keeps it until the Console presses **Make automatic**.
- **One e-mail, one account:** SampBidx says for each person whether the e-mail is proved (a link opened or a verified sign-in). SampConnect then links an account that exists instead of making a second one. An owner whose link left through the organisation's own mail server does not count as proved; the SampConnect Console asks once.
- **Accounts:** every active person gets one, also before they activate their SampBidx account. Super Admins become SampConnect admins; Admins and Members become members. New, changed, deactivated and archived people follow on their own. Failed ones are tried again and listed in the Console.
- **Switching off:** the Console can switch SampConnect off for everybody or one client. A Super Admin can switch it off per person or team under **People > SampConnect access**. Nothing is deleted.
- **Opening:** SampBidx asks for a one-time code on the server. The partner key never reaches the browser. SampBidx accepts messages only from its own SampConnect frame and address.
- **Notices:** a new message shows a card and a count on the launcher. Nothing is written to the SampBidx bell. The message text is never sent to or stored by the SampBidx server.
- **Opening SampBidx from SampConnect:** one click under My applications, see [SAMPCONNECT-OPEN.md](SAMPCONNECT-OPEN.md).
- **Chat with a person:** buttons in People, on a person's page and in the Chat directory open a direct chat.
- **Plan dates:** plan name, end date and end of grace go to SampConnect. The launcher stays while a workspace is locked, so people can reach support.
- **Console chat:** the Console Admin joins a client's SampConnect as a guest and sees only their own conversations. The Console page shows counts and errors, never messages.
- **Help and support:** each client has one chat with the SampBidx team, made the first time somebody opens it. In it are all Super Admins, all Console Admins, people with the Help and Support feature, and anybody a Super Admin adds under **Messages > Help and support**. The primary Super Admin owns it. It stays open when the plan has ended. The Console opens it under **Help & Support**, with unread counts and one notification per client until it is read.
- **Removing somebody from the support chat:** remove them in Help and support, so that they can no longer open it from SampBidx, and in the member list of the chat in SampConnect.
- **What was there before:** Team Chat and the ticket desk are gone. Their messages stay in the database (`Conversation`, `ConversationMember`, `ChatMessage`, `SupportTicket`, `SupportMessage`, `Attachment`). Each person can download their own old conversations in the Chat directory; Super Admins can download the old tickets of their organisation, and the Console all tickets, in Help and support. Client messages in the client portal and remarks on records are not chat and stay.
- **Signing out** of SampBidx also ends the SampConnect sessions that were opened from it.

## When something is wrong

| What you see | What to do |
|---|---|
| "SampConnect has not opened here" after 20 seconds | Add the SampBidx address to the SampBidx link in the SampConnect Console, or update SampConnect |
| The Console says that the key was refused | Paste the current partner key and save |
| A client or account is **Failed** | Read the reason in the list and press **Retry** |
| No launcher | Check the switches: for all clients, for the client, and for the person |
| "Your browser blocked the new tab" | Allow pop-ups for SampBidx |

## Record and group chats

These chats (one per bid, RFQ and client, plus team groups) use SampConnect's module API and a key of the organisation. With the partner link that key arrives automatically: only the Private setting in step 1 and its confirmation in step 4 are left to do. A connection a Super Admin made by hand earlier is kept as it is; for those, all steps apply.

In SAMPCONNECT, as an administrator, under **Integrations > Sampledge modules > SampBidx**:

1. Enable the module and set **New record channels** to **Private**. The default is public, which lets everyone in the organisation read a bid's chat. Channels made before this change keep their setting.
2. Under **Keys & test**, issue the Connect API key (`sk_...`). It is shown once. Issuing a new key stops the old one at once.

In SampBidx, as a Super Admin, under **Integrations > SAMPCONNECT > Configuration**:

3. Enter the SAMPCONNECT address and the key as Bearer token, save, and run **Test connection**. Connected appears only when SAMPCONNECT confirms that the key is for SampBidx. The Overview then names the organisation it belongs to.
4. Turn on **New record channels are set to Private** and save. SampBidx cannot read that setting, so the chat buttons stay hidden until it is confirmed. A key of another SAMPCONNECT organisation asks for this again.
5. Under **Sync and actions**, run **Sync users now**. It links people by email and lists those without a SAMPCONNECT account. Invite them there and sync again.
6. Give the teams the SAMPCONNECT feature with **Edit** where they should open chats.

For notices of new messages (optional): in SAMPCONNECT, under **Webhooks**, add the webhook URL shown in SampBidx with the event `message.created` and the module SampBidx. Paste its signing secret into SampBidx.

### How record chats behave

- SampBidx checks that the person may see the record before it calls SAMPCONNECT. The owner and the active RFQ team are added to the chat; others join when they open it themselves.
- The sign-in address works once and for one minute. It is never logged.
- SAMPCONNECT receives names, emails, the record's reference and title, and a link back. It never receives prices, costs or margins.
- A message notice is logged with the record it belongs to. The text, sender and files are not stored.
- If SAMPCONNECT refuses the key, the status changes to Connection error and the chat buttons disappear.

## Chat directory

**Communication > Chat directory** lists the Super Admins, Admins and Members a person may message, by role, with a button that opens the chat in SAMPCONNECT already signed in. People see it with the SAMPCONNECT feature; opening chats needs **Edit**.

| Chat | Who can open it | Who is in it |
|---|---|---|
| One-to-one | Follows the rules under Chat directory > Chat rules | The two people. It is SAMPCONNECT's own direct message |
| Everyone in the organisation | Everybody, after a Super Admin opened it once | Everybody with the SAMPCONNECT feature (Edit) and an activated account |
| Super Admins and Admins | Super Admins and Admins | The same |
| Team | Its Members, the Admins who look after it, Super Admins | The team and its Admins; a Super Admin joins when opening it |

- One-to-one chats need only the tested connection. Group chats also need step 4, because they are private channels.
- Only the two people themselves can start a direct message in SAMPCONNECT. SampBidx therefore uses SAMPCONNECT's widget session for the person who clicked, starts the chat, and ends that session at once. It appears in that person's SAMPCONNECT device history as "SampBidx chat directory", signed out.
- Opening a group adds people who are new in it. The server checks organisation, role and team on every click.
- The Console Admin is not part of an organisation and has no directory.

## Limits

- SampBidx can add people to a group chat but not remove them. Remove somebody who left, changed team or is no longer an Admin in SAMPCONNECT. Until then they can still read the group there.
- With an organisation key only (no partner link), everybody needs a SAMPCONNECT account with the same email.
- Someone who loses access to a record in SampBidx stays in its SAMPCONNECT chat until they are removed there.
- Call links are not possible. Calls can be started inside the chat.
- A sync checks up to about 360 people per run and says how many are left.
- `WEB_ORIGIN` must be the public SampBidx address, or the link back in the chat does not work.

The older file `SampBidx-SAMPCONNECT-Integration-Spec.docx` describes an interface that SAMPCONNECT does not have. This page replaces it.

## Calls used

| Purpose | Call |
|---|---|
| Test the key | `GET /api/v1/integration/me` |
| Link a person by email | `PUT /api/v1/integration/identities` |
| Find or create the chat | `PUT /api/v1/integration/records` |
| Sign the person in | `POST /api/v1/integration/launch` |
| Check that the organisation chat was started | `GET /api/v1/integration/records/<type>/<id>` |
| Act for the person who clicked | `POST /api/v1/integration/widget-sessions` |
| Start or find a direct message | `POST /api/v1/conversations` |
| End that session | `POST /api/v1/auth/logout` |
| Notices from SAMPCONNECT | `POST /api/hooks/sampconnect/<organisation>`, signed with `Sampledge-Signature` |
