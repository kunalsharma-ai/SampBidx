import { joinBaseUrl } from "@sampbidx/core";
import { assertSafeBaseUrl } from "../integrations/integrations.service";

const TIMEOUT_MS = 10_000;

export class ConnectError extends Error {
  constructor(message: string, public status?: number, public code?: string, public reason?: string) { super(message); }
  /** This SampConnect answers, but does not have the route yet. Its own "not found" carries the code NOT_FOUND. */
  get missingRoute() { return this.status === 404 && this.code !== "NOT_FOUND"; }
}

/** One call to SampConnect, with the partner key or a client's module key. Never logs or returns the key. */
export async function connectRequest<T>(base: string, key: string, method: "GET" | "PUT" | "POST", path: string, body?: unknown): Promise<T> {
  const url = new URL(joinBaseUrl(base, path));
  if (url.origin !== new URL(base).origin) throw new ConnectError("The address must stay on the configured SampConnect");
  await assertSafeBaseUrl(url.origin);
  let res: Response, text: string;
  try {
    res = await fetch(url, {
      method, redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { Accept: "application/json", Authorization: `Bearer ${key}`, "User-Agent": "SampBidX-Integration/1.0", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    text = await res.text();
  } catch (e) {
    throw new ConnectError((e as Error).name === "TimeoutError" ? "SampConnect did not answer within 10 seconds." : "SampConnect could not be reached.");
  }
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* judged below */ }
  if (!res.ok) {
    const e = (data as { error?: { code?: unknown; message?: unknown; details?: { reason?: unknown } } } | null)?.error;
    const code = typeof e?.code === "string" ? e.code : undefined;
    const reason = typeof e?.details?.reason === "string" ? e.details.reason : undefined;
    const said = typeof e?.message === "string" ? e.message.slice(0, 300) : null;
    if (res.status === 404 && code !== "NOT_FOUND") throw new ConnectError("This SampConnect does not have that function yet. It needs an update.", 404, code);
    if (res.status === 401) throw new ConnectError("SampConnect did not accept the key. It may have been turned off or replaced there.", 401, code, reason);
    throw new ConnectError(said ?? `SampConnect answered with an error (HTTP ${res.status}).`, res.status, code, reason);
  }
  if (data === null && res.status !== 204) throw new ConnectError("The address answered, but not as SampConnect.", res.status);
  return data as T;
}

export interface PartnerMe { partnerId: string; product: string; name: string; origins: string[]; orgCount: number; webUrl: string | null }
export interface PartnerOrg { tenantId: string; status: string; created: boolean; moduleKey: { connectApiKey: string; signingSecret: string } | null }
export interface PartnerPerson {
  externalUserId: string; email: string; name: string; title: string | null; phone: string | null;
  role: "admin" | "member" | "guest"; status: "active" | "deactivated" | "removed"; dmWith?: string[];
}
export interface PartnerSupportChat { conversationId: string; created: boolean; missing: string[] }
export interface PartnerActivity { chats?: { conversationId: string; unread: number }[] }
export interface PartnerPersonResult { externalUserId: string; userId: string | null; outcome: string; error: string | null }

/** The partner API: organisations and people of our clients. */
export class PartnerClient {
  constructor(private base: string, private key: string) {}
  private org = (id: string) => `/v1/partner/orgs/${encodeURIComponent(id)}`;

  me = () => connectRequest<PartnerMe>(this.base, this.key, "GET", "/v1/partner/me");
  putOrg = (id: string, body: object) => connectRequest<PartnerOrg>(this.base, this.key, "PUT", this.org(id), body);
  putPeople = (id: string, people: PartnerPerson[]) => connectRequest<{ results: PartnerPersonResult[] }>(this.base, this.key, "PUT", `${this.org(id)}/people`, { people });
  putPlan = (id: string, plan: { planName: string; endsAt: string | null; graceEndsAt?: string }) => connectRequest<unknown>(this.base, this.key, "PUT", `${this.org(id)}/plan`, plan);
  /** Makes the chat, or adds people who are not in it. It never removes anybody. */
  putSupportChat = (id: string, ref: string, chat: { title: string; topic: string; ownerExternalUserId: string; memberExternalUserIds: string[] }) => connectRequest<PartnerSupportChat>(this.base, this.key, "PUT", `${this.org(id)}/support-conversations/${ref}`, chat);
  postSupport = (id: string, ref: string, m: { clientMessageId: string; externalUserId: string; text: string }) => connectRequest<unknown>(this.base, this.key, "POST", `${this.org(id)}/support-conversations/${ref}/messages`, m);
  /** Unread counts per chat of one person, without any text. */
  activity = (id: string, person: string) => connectRequest<PartnerActivity>(this.base, this.key, "GET", `${this.org(id)}/people/${encodeURIComponent(person)}/workplace-activity`);
  signOut = (id: string, person: string) => connectRequest<unknown>(this.base, this.key, "POST", `${this.org(id)}/people/${encodeURIComponent(person)}/sign-out`);
}

export const originOf = (url: string | null | undefined) => (url && URL.canParse(url) ? new URL(url).origin : null);
