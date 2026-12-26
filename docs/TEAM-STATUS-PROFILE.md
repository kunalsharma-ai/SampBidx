# Team Status and My Profile

Both are entries of **Overview**. The Console has its own Team Status, and the profile of a Console Admin opens from the name at the top right.

## Who counts as what

There are no new user records. "Admins" are the people with the role Admin (Bid Managers), "Members" those with the role Member (Bid Executives). Archived and switched-off accounts are not counted; a person who has not activated the account yet is not counted either.

## Live presence

- Presence belongs to the **session**, not to the login record. An open page reports every 40 seconds; several tabs of one browser share one reporter. Each report also says how long there was no mouse, key or touch.
- A person is Online while any of their sessions reports, Away when all of them are idle, Offline when none reports any more. Signing out, revoking a session and closing the last page count at once (closing after 8 seconds, so that a reload does not flicker).
- A status chosen by hand (Busy, Away, Do not disturb, In a meeting, Offline) wins until it is cleared or its time is up. Somebody with no open page is shown Offline whatever was chosen.
- Changes reach other browsers through the event stream that already existed. After a lost connection the page says "Not live, reconnecting", tries again with growing pauses, and then loads the state afresh.
- A Super Admin sets under **Rules**: minutes until Away, seconds until Offline, and whether Admins and Members see everyone or only their own teams.
- "In a meeting" is chosen by hand. There is no calendar or meeting connection behind it.

## Privacy

- Every line has its own audience: only me, my team (with the administrators who look after it), or everyone in the organisation. Date of birth, age, gender, phone, e-mail, place and employee number start as **only me**.
- The API leaves out what the viewer may not see; it is never sent and then hidden. The owner's private details are stored encrypted.
- Other organisations answer "not found". The Console sees organisations as numbers, never names or profiles.
- An administrator cannot change a phone number a person entered, and sees it only when it is shared. Changes an administrator makes to a person's work details tell that person and go into the audit log.
- Photos, banners and certificates are checked by their content, not their name. Pictures are cropped and re-encoded in the browser, which also removes the place data of a photo.

## Changing e-mail and phone

- E-mail: password, then a code sent to the new address, then a notice to the old one; other devices are signed out. This needs a working mail server.
- Phone: password. There is no SMS provider, so the number itself is not verified by a message.

## Code

| What | Where |
| --- | --- |
| Rules of presence and profile | `packages/core/src/presence.ts`, `profile.ts` |
| Service and API | `apps/api/src/people/` |
| Screens | `apps/web/components/features/people/` |
| Photo and status dot for any list | `apps/web/components/ui/Avatar.tsx` (`Who`, `Avatar`) |
| Migration, with rollback | `20261227200000_team_status_profile` |

Permissions: `team_status` (open the page) and `team_profiles` (open colleagues' profiles). Own status and own profile are always available.

## When this meets User & Access Management

That branch lists single actions and addresses. Whoever merges second adds to `packages/core/src/accessActions.ts`:

```ts
team_status: need({}),
team_profiles: need({}),
```

and to `ROUTE_ACCESS` in `apps/api/src/common/route-access.ts`:

```ts
"GET /team-status": "team_status.view", "PUT /team-status/settings": "own",
"POST /presence/beat": "own", "POST /presence/leave": "own", "GET /presence/me": "own", "PUT /presence/me": "own",
"GET /profile": "own", "PUT /profile": "own", "PUT /profile/picture/:kind": "own", "DELETE /profile/picture/:kind": "own", "GET /profile/picture/:id": "own",
"POST /profile/certificates": "own", "GET /profile/certificates/:id": "own", "POST /profile/email/start": "own", "POST /profile/email/confirm": "own", "PUT /profile/phone": "own",
"GET /profile/faces": "own", "GET /profile/people/:id": "own",
```

"own" means the handler has its own rule: `PUT /team-status/settings` is for Super Admins only, `GET /profile/people/:id` needs `team_profiles` unless it is the person's own profile.
