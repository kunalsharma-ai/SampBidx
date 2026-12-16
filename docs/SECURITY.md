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
