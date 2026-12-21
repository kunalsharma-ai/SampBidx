import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import { randomBytes } from "crypto";
import type { SmtpConfig } from "@prisma/client";
import { PrismaService } from "../common/prisma.service";
import { decryptSecret, encryptSecret } from "../common/crypto";

export type OAuthProvider = "GOOGLE" | "MICROSOFT";

/**
 * Sign-in with Google (Gmail / Google Workspace) or Microsoft 365 for sending and reading mail.
 * Each organisation registers its own OAuth app (client id and secret) with Google or Microsoft;
 * SampBidX stores the refresh token encrypted and never sees the mailbox password.
 */
export const OAUTH: Record<OAuthProvider, { name: string; authUrl: (tenant: string) => string; tokenUrl: (tenant: string) => string; scope: string; extra: Record<string, string>; smtp: { host: string; port: number; encryption: string }; imap: { host: string; port: number }; console: string }> = {
  GOOGLE: {
    name: "Google",
    authUrl: () => "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: () => process.env.OAUTH_TOKEN_URL_GOOGLE || "https://oauth2.googleapis.com/token",
    scope: "openid email https://mail.google.com/",
    extra: { access_type: "offline", prompt: "consent" },
    smtp: { host: "smtp.gmail.com", port: 587, encryption: "STARTTLS" },
    imap: { host: "imap.gmail.com", port: 993 },
    console: "Google Cloud console > APIs & Services > Credentials > OAuth client ID (Web application)",
  },
  MICROSOFT: {
    name: "Microsoft 365",
    authUrl: (t) => `https://login.microsoftonline.com/${encodeURIComponent(t)}/oauth2/v2.0/authorize`,
    tokenUrl: (t) => process.env.OAUTH_TOKEN_URL_MICROSOFT || `https://login.microsoftonline.com/${encodeURIComponent(t)}/oauth2/v2.0/token`,
    scope: "openid email offline_access https://outlook.office.com/SMTP.Send https://outlook.office.com/IMAP.AccessAsUser.All",
    extra: { prompt: "select_account" },
    smtp: { host: "smtp.office365.com", port: 587, encryption: "STARTTLS" },
    imap: { host: "outlook.office365.com", port: 993 },
    console: "Microsoft Entra admin center > App registrations > New registration (Web platform)",
  },
};

export const redirectUri = () => `${process.env.API_PUBLIC_ORIGIN ?? process.env.WEB_ORIGIN ?? "http://localhost:3000"}/api/public/oauth/callback`;

/** Reads the e-mail claim from an ID token that came straight from the provider's token endpoint over TLS. */
function emailFromIdToken(idToken?: string): string | null {
  if (!idToken) return null;
  try {
    const payload = JSON.parse(Buffer.from(idToken.split(".")[1], "base64url").toString("utf8")) as { email?: string; preferred_username?: string; upn?: string };
    const e = payload.email ?? payload.preferred_username ?? payload.upn ?? null;
    return e && /^[^@\s]+@[^@\s]+$/.test(e) ? e.toLowerCase() : null;
  } catch { return null; }
}

@Injectable()
export class OAuthService {
  private log = new Logger("OAuth");
  private cache = new Map<string, { token: string; until: number }>();
  constructor(private prisma: PrismaService) {}

  async start(configId: string, userId: string) {
    const cfg = await this.prisma.smtpConfig.findUnique({ where: { id: configId } });
    if (!cfg || cfg.authType !== "OAUTH2" || !cfg.oauthProvider || !cfg.oauthClientId || !cfg.oauthClientSecretEnc) throw new BadRequestException("Save the Google or Microsoft app details first");
    const p = OAUTH[cfg.oauthProvider as OAuthProvider];
    const id = randomBytes(24).toString("base64url");
    await this.prisma.oAuthState.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    await this.prisma.oAuthState.create({ data: { id, tenantId: cfg.tenantId ?? "", configId: cfg.id, userId, provider: cfg.oauthProvider, purpose: "smtp", expiresAt: new Date(Date.now() + 10 * 60_000) } });
    const q = new URLSearchParams({ client_id: cfg.oauthClientId, redirect_uri: redirectUri(), response_type: "code", scope: p.scope, state: id, ...p.extra, ...(cfg.oauthAccount ? { login_hint: cfg.oauthAccount } : {}) });
    return { url: `${p.authUrl(cfg.oauthTenant || "common")}?${q.toString()}` };
  }

  private async token(cfg: SmtpConfig, form: Record<string, string>) {
    const p = OAUTH[cfg.oauthProvider as OAuthProvider];
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15_000);
    try {
      const res = await fetch(p.tokenUrl(cfg.oauthTenant || "common"), {
        method: "POST", signal: ctrl.signal, headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
        body: new URLSearchParams({ client_id: cfg.oauthClientId as string, client_secret: decryptSecret(cfg.oauthClientSecretEnc as string), ...form }).toString(),
      });
      const body = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; id_token?: string; expires_in?: number; error?: string; error_description?: string };
      if (!res.ok || !body.access_token) throw new Error(body.error_description || body.error || `HTTP ${res.status}`);
      return body;
    } finally { clearTimeout(timer); }
  }

  /** Finishes the sign-in. Returns the tenant so the caller can audit it. */
  async callback(code: string | undefined, state: string | undefined, error?: string) {
    const st = state ? await this.prisma.oAuthState.findUnique({ where: { id: state } }) : null;
    if (st) await this.prisma.oAuthState.delete({ where: { id: st.id } });
    if (!st || st.expiresAt < new Date()) return { ok: false as const, error: "This sign-in link expired. Start again from SampBidX.", tenantId: st?.tenantId ?? null, userId: st?.userId ?? null, configId: st?.configId ?? null };
    if (error || !code) return { ok: false as const, error: error === "access_denied" ? "Sign-in was cancelled" : `The provider returned: ${error ?? "no code"}`, tenantId: st.tenantId, userId: st.userId, configId: st.configId };
    const cfg = st.configId ? await this.prisma.smtpConfig.findUnique({ where: { id: st.configId } }) : null;
    if (!cfg || cfg.oauthProvider !== st.provider) return { ok: false as const, error: "The mail settings changed during sign-in. Start again.", tenantId: st.tenantId, userId: st.userId, configId: st.configId };
    try {
      const t = await this.token(cfg, { grant_type: "authorization_code", code, redirect_uri: redirectUri() });
      if (!t.refresh_token) throw new Error("No refresh token was returned. Make sure offline access is allowed for the app.");
      const account = emailFromIdToken(t.id_token);
      if (!account) throw new Error("The provider did not say which mailbox signed in");
      await this.prisma.smtpConfig.update({ where: { id: cfg.id }, data: {
        oauthRefreshTokenEnc: encryptSecret(t.refresh_token), oauthAccount: account, oauthConnectedAt: new Date(),
        username: account, fromEmail: cfg.fromEmail || account, status: "NOT_TESTED", lastError: null,
      } });
      this.cache.set(cfg.id, { token: t.access_token as string, until: Date.now() + Math.max(60, (t.expires_in ?? 3600) - 120) * 1000 });
      return { ok: true as const, account, tenantId: st.tenantId, userId: st.userId, configId: cfg.id };
    } catch (e) {
      this.log.warn(`OAuth sign-in failed for ${st.tenantId}: ${(e as Error).message}`);
      return { ok: false as const, error: `Sign-in failed: ${(e as Error).message.slice(0, 200)}`, tenantId: st.tenantId, userId: st.userId, configId: cfg.id };
    }
  }

  /** A fresh access token for SMTP or IMAP, refreshed from the stored refresh token. */
  async accessToken(cfg: SmtpConfig): Promise<string> {
    if (!cfg.oauthRefreshTokenEnc || !cfg.oauthAccount) throw new Error(`Sign in with ${OAUTH[cfg.oauthProvider as OAuthProvider]?.name ?? "the provider"} first`);
    const c = this.cache.get(cfg.id);
    if (c && c.until > Date.now()) return c.token;
    const t = await this.token(cfg, { grant_type: "refresh_token", refresh_token: decryptSecret(cfg.oauthRefreshTokenEnc), ...(cfg.oauthProvider === "MICROSOFT" ? { scope: OAUTH.MICROSOFT.scope } : {}) });
    // Microsoft may rotate the refresh token.
    if (t.refresh_token) await this.prisma.smtpConfig.update({ where: { id: cfg.id }, data: { oauthRefreshTokenEnc: encryptSecret(t.refresh_token) } });
    this.cache.set(cfg.id, { token: t.access_token as string, until: Date.now() + Math.max(60, (t.expires_in ?? 3600) - 120) * 1000 });
    return t.access_token as string;
  }

  forget(configId: string) { this.cache.delete(configId); }
}
