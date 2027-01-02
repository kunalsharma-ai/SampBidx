import { HttpException, Injectable } from "@nestjs/common";
import type { AuthUser } from "../common/context";
import { PrismaService } from "../common/prisma.service";
import { z } from "../common/zod";
import { ConsoleSampGuardController } from "../sampguard/sampguard.controller";
import { sameIssuer, SampGuardService } from "../sampguard/sampguard.service";
import { hash, reasonOf } from "./kit";

// The shapes of packages/contract/src/oidc.ts and identity.ts in the SampConsole repository.
const printable = (max: number) => z.string().max(max).regex(/^[\x21-\x7e]*$/, "Leave out spaces and special characters");
const issuer = z.string().trim().max(300).url("Enter the full address, starting with https://").regex(/^https?:\/\//, "Enter the full address, starting with https://")
  .refine((v) => { if (!URL.canParse(v)) return true; const u = new URL(v); return !u.search && !u.hash && !u.username && !u.password; }, "Enter the address without a password or extra parameters");
const button = z.object({ id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/, "Use letters, numbers, dots and dashes"), name: z.string().trim().min(1, "Enter a name").max(40).regex(/^[^\r\n<>"]*$/, "Leave out quotes, angle brackets and line breaks") });
export const oidcSaveSchema = z.object({
  baseVersion: z.string().min(1).max(200),
  settings: z.object({
    enabled: z.boolean(), issuer, clientId: printable(200).min(1, "Enter the client ID"), clientSecret: printable(500).min(1, "Enter the client secret").optional(),
    buttons: z.array(button).max(12).refine((b) => new Set(b.map((x) => x.id)).size === b.length, "A provider is listed twice"), newAccounts: z.enum(["off", "approval", "create"]),
  }),
});
const person = z.object({ issuer: z.string().min(1).max(300), sub: z.string().min(1).max(255) });
export const identityFindSchema = person.extend({ email: z.string().trim().toLowerCase().email().nullable() });
export const identityStateSchema = person.extend({ active: z.boolean(), at: z.string().datetime().transform((v) => new Date(v)) });

const CHOICES = [
  { value: "off", label: "Nothing is created", description: "The person sees that they have no access to SampBidX yet, with the way to the registration of the Sampledge website." },
  { value: "approval", label: "A request waits for approval", description: "SampBidX records a request for a new organisation. It is approved or declined under Registrations." },
];
/** The Master Console waits 10 seconds for an answer to a save, and 25 for a test. */
const SAVE_WAIT_MS = 7000;

/**
 * The connection to the company's identity server, set up from the Master Console. It is the SampGuard connection of the Console
 * Admin: the same record, saved by the same code.
 */
@Injectable()
export class MasterOidcService {
  constructor(private prisma: PrismaService, private sg: SampGuardService, private sampguard: ConsoleSampGuardController) {}

  private async view() {
    const [c, live, events] = await Promise.all([this.sg.config(), this.sg.ssoAvailable(), this.prisma.loginEvent.findMany({ where: { console: false, OR: [{ reason: { startsWith: "SSO:" } }, { reason: { startsWith: "sso:" } }] }, orderBy: { at: "desc" }, take: 20, select: { at: true, email: true, success: true } })]);
    const ready = !!(c.issuer && c.clientId && c.clientSecretEnc), ok = c.status === "DISCOVERY_OK" || c.status === "CONNECTED", buttons = this.sg.buttons(c);
    const status = {
      version: hash([c.issuer, c.clientId, c.clientSecretEnc, c.ssoEnabled, buttons, c.newAccounts]), live, enabled: c.ssoEnabled, source: c.issuer || c.clientId ? "saved" : "none", locked: null,
      issuer: c.issuer, clientId: c.clientId, hasSecret: !!c.clientSecretEnc, buttons, buttonsFromServer: false, newAccounts: c.newAccounts, newAccountChoices: CHOICES, redirectUris: [this.sg.redirectUri()],
      lastTest: ready && c.lastTestedAt && (ok || c.status === "ERROR") ? { at: c.lastTestedAt.toISOString(), ok, message: this.own(ok, c.lastError) } : null,
      recent: events.map((e) => ({ at: e.at.toISOString(), email: e.email.slice(0, 254), button: null, result: e.success ? "signed-in" : "refused", detail: e.success ? null : "The account or its organisation is not active, or the person is suspended." })),
    };
    return { c, status };
  }
  async status() { return (await this.view()).status; }

  /** Servers can repeat what they were sent, so their words are never passed on. */
  private own(ok: boolean, error: string | null) {
    if (ok) return "The identity server answers, and its signing keys were read.";
    if (error === WRONG_CLIENT) return error;
    if (/issuer/i.test(error ?? "")) return "The identity server names another issuer than the one entered here.";
    return "The identity server could not be read at this address. Check the issuer.";
  }

  async save(u: AuthUser, { baseVersion, settings: s }: z.infer<typeof oidcSaveSchema>) {
    const { c, status: now } = await this.view(), no = (outcome: string, message: string, fields?: Record<string, string>) => ({ outcome, message, fields, status: now });
    if (now.version !== baseVersion) return no("conflict", "The sign-in settings were changed in SampBidX meanwhile.");
    if (s.newAccounts === "create") return no("refused", "SampBidX cannot open accounts by itself here.", { newAccounts: "Choose one of the listed options" });
    // A stored secret is only ever used with the server and client it was entered for.
    if (!s.clientSecret && (!c.clientSecretEnc || !sameIssuer(s.issuer, c.issuer) || s.clientId !== c.clientId)) return no("refused", "Enter the client secret as well.", { clientSecret: "Needed for a new server or client" });
    if (process.env.NODE_ENV === "production" && !s.issuer.startsWith("https://")) return no("refused", "The address must start with https://.", { issuer: "Enter an address that starts with https://" });
    try {
      await this.sampguard.put(u, { issuer: s.issuer, clientId: s.clientId, clientSecret: s.clientSecret, ssoEnabled: s.enabled, buttons: s.buttons, newAccounts: s.newAccounts });
    } catch (e) {
      if (!(e instanceof HttpException)) throw e;
      return no("refused", reasonOf(e), { issuer: reasonOf(e).slice(0, 300) });
    }
    // Sign-in shows only after the server was read once. A slow one must not hold up the answer; the check goes on.
    if (s.enabled && !(await this.sg.ssoAvailable())) {
      let timer: NodeJS.Timeout | undefined;
      await Promise.race([this.check(u).catch(() => undefined), new Promise((ok) => { timer = setTimeout(ok, SAVE_WAIT_MS); })]).finally(() => clearTimeout(timer));
    }
    return { outcome: "applied", status: await this.status() };
  }

  private async check(u: AuthUser): Promise<{ ok: boolean; message: string }> {
    const r = await this.sg.test(u.id);
    if (!r.ok) return { ok: false, message: this.own(false, r.error ?? null) };
    const known = await this.sg.probeClient();
    if (known === false) { await this.sg.markWrongClient(WRONG_CLIENT); return { ok: false, message: WRONG_CLIENT }; }
    return { ok: true, message: known ? "The identity server answers, and it accepts the client ID and secret." : "The identity server answers. Whether it accepts the client secret shows at the first sign-in." };
  }
  async test(u: AuthUser) {
    const c = await this.sg.config();
    const r = c.issuer && c.clientId && c.clientSecretEnc ? await this.check(u) : { ok: false, message: "Enter and save the issuer, client ID and client secret first." };
    return { ...r, status: await this.status() };
  }
}
const WRONG_CLIENT = "The identity server does not accept the client ID or the client secret.";
