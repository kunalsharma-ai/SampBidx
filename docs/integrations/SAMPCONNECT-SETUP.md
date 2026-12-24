# Connecting SAMPCONNECT

People message each other in SAMPCONNECT from the Chat directory, and each bid, RFQ and client gets one chat there. People open them from SampBidX and are already signed in there. SAMPCONNECT itself needs no change: SampBidX uses the module API it already has.

## Set it up

In SAMPCONNECT, as an administrator, under **Integrations > Sampledge modules > SampBidX**:

1. Enable the module and set **New record channels** to **Private**. The default is public, which lets everyone in the organisation read a bid's chat. Channels made before this change keep their setting.
2. Under **Keys & test**, issue the Connect API key (`sk_...`). It is shown once. Issuing a new key stops the old one at once.

In SampBidX, as a Super Admin, under **Integrations > SAMPCONNECT > Configuration**:

3. Enter the SAMPCONNECT address and the key as Bearer token, save, and run **Test connection**. Connected appears only when SAMPCONNECT confirms that the key is for SampBidX. The Overview then names the organisation it belongs to.
4. Turn on **New record channels are set to Private** and save. SampBidX cannot read that setting, so the chat buttons stay hidden until it is confirmed. A key of another SAMPCONNECT organisation asks for this again.
5. Under **Sync and actions**, run **Sync users now**. It links people by email and lists those without a SAMPCONNECT account. Invite them there and sync again.
6. Give the teams the SAMPCONNECT feature with **Edit** where they should open chats.

For notices of new messages (optional): in SAMPCONNECT, under **Webhooks**, add the webhook URL shown in SampBidX with the event `message.created` and the module SampBidX. Paste its signing secret into SampBidX.

## How it behaves

- SampBidX checks that the person may see the record before it calls SAMPCONNECT. The owner and the active RFQ team are added to the chat; others join when they open it themselves.
- The sign-in address works once and for one minute. It is never logged.
- SAMPCONNECT receives names, emails, the record's reference and title, and a link back. It never receives prices, costs or margins.
- A message notice is logged with the record it belongs to. The text, sender and files are not stored.
- If SAMPCONNECT refuses the key, the status changes to Connection error and the chat buttons disappear.

## Chat directory

**Communication > Chat directory** lists the Super Admins, Admins and Members a person may message, by role, with a button that opens the chat in SAMPCONNECT already signed in. People see it with the SAMPCONNECT feature; opening chats needs **Edit**.

| Chat | Who can open it | Who is in it |
|---|---|---|
| One-to-one | Follows the rules under Team Chat > Chat rules | The two people. It is SAMPCONNECT's own direct message |
| Everyone in the organisation | Everybody, after a Super Admin opened it once | Everybody with the SAMPCONNECT feature (Edit) and an activated account |
| Super Admins and Admins | Super Admins and Admins | The same |
| Team | Its Members, the Admins who look after it, Super Admins | The team and its Admins; a Super Admin joins when opening it |

- One-to-one chats need only the tested connection. Group chats also need step 4, because they are private channels.
- Only the two people themselves can start a direct message in SAMPCONNECT. SampBidX therefore uses SAMPCONNECT's widget session for the person who clicked, starts the chat, and ends that session at once. It appears in that person's SAMPCONNECT device history as "SampBidX chat directory", signed out.
- Opening a group adds people who are new in it. The server checks organisation, role and team on every click.
- The Console Admin is not part of an organisation and has no directory.

## Limits

- SampBidX can add people to a group chat but not remove them. Remove somebody who left, changed team or is no longer an Admin in SAMPCONNECT. Until then they can still read the group there.
- Everybody needs a SAMPCONNECT account with the same email. SampBidX cannot create it.
- Unread counts and messages are not shown inside SampBidX.

- Someone who loses access to a record in SampBidX stays in its SAMPCONNECT chat until they are removed there.
- Not possible with SAMPCONNECT as it is: call links, and creating or deactivating its accounts. Calls can be started inside the chat.
- A sync checks up to about 360 people per run and says how many are left.
- `WEB_ORIGIN` must be the public SampBidX address, or the link back in the chat does not work.

The older file `SampBidX-SAMPCONNECT-Integration-Spec.docx` describes an interface that SAMPCONNECT does not have. This page replaces it.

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
