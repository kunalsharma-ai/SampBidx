# One Sampledge account

A person can have one account for the Sampledge website and every Samp application. They sign in on the page of the company's identity server (Keycloak), and SampBidX learns who they are. SampBidX never sees that password.

It is **off** until the connection is saved and switched on. Signing in at SampBidX's own address with the SampBidX password, or an e-mail code, keeps working either way.

## Switch it on

1. Connect SampBidX to the Master Console first (`docs/MASTER-CONSOLE.md`) and approve the parts for sign-in and accounts.
2. In the Master Console open Sampledge accounts and press Connect on SampBidX. It creates the client on the identity server and saves it here. Nothing has to be copied by hand.
3. Optional: set `SAMPLEDGE_REGISTER_URL` in `.env` to the registration page of the website, for example `https://<website>/register?product=sampbidx`. "Create a free account" on the sign-in page then leads there. Empty, it leads to SampBidX's own sign-up page as before.

It is the SampGuard connection of the Console Admin, the same record with the same rules, so it can also be seen and changed there. There is only one: connecting the company's identity server replaces a SampGuard server entered before.

Addresses for the identity server:

| For | Address |
| --- | --- |
| Return after sign-in | `https://<SampBidX address>/api/auth/sso/sampguard/callback` |
| After signing out | `https://<SampBidX address>/login` |
| Message that a session ended | `https://<SampBidX address>/api/auth/sso/sampguard/backchannel-logout` |
| Start from a link | `https://<SampBidX address>/api/auth/sso/sampguard/start` |

## Which account opens

- The person is the issuer and its subject, never the e-mail address. The link is kept in `UserIdentity`.
- The first time, an account with the same address is connected, if the identity server has confirmed the address. If SampBidX itself never confirmed the address of an account already in use, it asks for the SampBidX password once.
- Nobody gets a new account, or more rights, by signing in. Without an account the person sees that they have no access yet, and the way to a free trial.
- **Console Admins are never connected, listed or opened this way.**
- An account with two-step sign-in in SampBidX is asked for its code here too.
- Under My account a person can connect and disconnect the account. Disconnecting needs a SampBidX password, so nobody locks themselves out.
- Somebody invited who has a Sampledge account gets an invitation that leads to the sign-in, without a second password.

## Suspending and signing out

- "Suspend everywhere" in the Master Console ends the person's sessions at once and refuses new ones, with the SampBidX password too. Reactivating brings back the same account. Nothing is deleted.
- Signing out of a session that began with the Sampledge account also ends it at the identity server. When the identity server ends a session, the matching session here ends.

The code is in `apps/api/src/sampguard` and, for the Master Console, `apps/api/src/masterconsole/oidc.service.ts`.

## Take it back

Switch the connection off in the Master Console or under SampGuard in the Console Admin. Everybody with a SampBidX password signs in with it as before. People who only have a Sampledge account use "Forgot password?" to choose one.
