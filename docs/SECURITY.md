# Security

- **No default credentials.** The Console owner gets a random 16-character temporary password, valid for 72 hours, printed once in the server log. The CLI can reissue it. A new password is required at first sign-in.
- **Passwords** are hashed with argon2id. The policy requires at least 12 characters with upper and lower case letters, a digit and a symbol, and the password must not contain parts of the person's name or email.
- **Two-step sign-in** uses TOTP. Secrets are encrypted at rest with AES-256-GCM using `MASTER_KEY`.
- **Sessions** use random opaque tokens. Only their SHA-256 is stored. The cookie is httpOnly and SameSite=Lax, and is Secure when `COOKIE_SECURE=true`. Every change request needs the `x-sbx-csrf` header.
- **Lockout:** 5 failed attempts lock the account for 15 minutes. Administrators can unlock it.
- **Tenant isolation:** every query is scoped by tenant and workspace on the server. End-to-end tests cover cross-tenant access.
- **Console accounts** cannot read client business data.
- **Audit log** is append-only. A PostgreSQL trigger rejects UPDATE and DELETE.
- **Cost redaction** happens on the server (see PERMISSIONS.md).
- **No external AI calls.** RFQ extraction is rule-based and runs locally.
- Security headers come from Helmet in the API and from Next.js headers in the web app.
- **Sign-in codes** (email code sign-in, password reset, sign-up verification) are 6 digits, valid for 10 minutes, 5 tries each, at most 5 per hour with 60 seconds between sends. Only a keyed HMAC of each code is stored.
- **Remember me** sets a 30-day persistent cookie; without it the cookie ends with the browser and the session expires after 12 hours. The Console never offers Remember me: sessions last 8 hours with a 30-minute idle timeout, and can be limited to an IP list (`CONSOLE_ALLOWED_IPS`).
- **Rate limits** apply to sign-in, codes, sign-up and SampGuard endpoints.
- **Sign-up** never grants access on its own: a Super Workspace needs Console approval, Bid Managers and Bid Executives need an invitation code issued inside SampBidX, and Console accounts are never created by sign-up.
- **SampGuard OIDC** uses the authorization code flow with PKCE (S256), state and nonce, and validates ID tokens against SampGuard's JWKS. It only links to existing accounts with a verified email. The client secret, event secret and refresh tokens are encrypted at rest. Events are signed with HMAC-SHA256 and a 5-minute window, and repeated event IDs are ignored.
- **Server-to-server endpoints** (SampGuard events, partner webhooks) do not need the browser `x-sbx-csrf` header; they are protected by their signatures instead.
