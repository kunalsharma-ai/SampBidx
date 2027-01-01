import { HttpException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import type { IntegrationConnection, Prisma, SampConnectConfig, SampConnectLink, SampConnectState, User } from "@prisma/client";
import { providerByKey, sanitizeProfile } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { decryptSecret, encryptSecret, sha256 } from "../common/crypto";
import { can, type AuthUser } from "../common/context";
import { backgroundJobs } from "../common/jobs";
import { CLOSED_STATUSES, isClosed } from "../common/organisation";
import { PeopleService } from "../organisation/people.service";
import { OWN_PHONE } from "../people/phone";
import { IntegrationsService } from "../integrations/integrations.service";
import { SubscriptionAccess } from "../subscription/access";
import { NotifyService } from "../notifications/notify.service";
import { CODE_REFUSED, connectRequest, ConnectError, originOf, PartnerClient, type PartnerMe, type PartnerPerson } from "./partner.client";

/** Marks the connection of a client that the platform made itself. Anything else was set up by hand and is never replaced. */
export const PREPARED_BY = "SampBidX (automatic)";
export const isPrepared = (c: Pick<IntegrationConnection, "options"> | null | undefined) => !!(c?.options as { preparedBy?: string } | undefined)?.preparedBy;

const TICK_MS = 10_000, MINUTE = 60_000, PEOPLE_EVERY_MS = MINUTE, RETRY_PERSON_MS = 10 * MINUTE;
const NEW_PER_TICK = 25, CHECK_PER_TICK = 50, PARALLEL = 5, BATCH = 100, LEASE_MS = MINUTE, KEEP_LOGS_DAYS = 90, FRAME_CACHE_MS = 5 * MINUTE;
/** Where SampConnect sends the browser to open SampBidx */
export const OPEN_PATH = "/sampconnect/open";
const NO_OWNER = "The organisation has no owner yet.";
export const OPERATOR = "operator:";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const refuse = (status: number, code: string, message: string) => new HttpException({ message, code }, status);
const hash = (x: unknown) => sha256(JSON.stringify(x));
/** SampConnect's Console closed this organisation: only SampConnect can open it again. */
const closedThere = (e: unknown) => e instanceof ConnectError && e.status === 409 && (e.reason === "archived" || e.reason === "closed_by_sampconnect");

/** Another Samp app already made what looks like the same company there. A person decides that once, in the SampConnect Console. */
const CONFIRM = "Waiting for a yes in the SampConnect Console: another Samp app has a company that looks the same (Connected apps, Same company?).";
const toConfirm = (e: unknown) => e instanceof ConnectError && e.reason === "company_confirmation";

/** What the people of a client read when only the Console can help */
const forPeople = (message: string | null) => (message === CODE_REFUSED ? "SampConnect cannot be opened right now. Please try again later." : message);
/** Part of what is compared before an organisation is sent. A higher number sends every organisation once more. 2: with proved addresses. */
const ORG_VERSION = 2;

type Ready = { cfg: SampConnectConfig; base: string; partner: PartnerClient };
type Launch = { view: "embed" | "tab"; conversationId?: string; withUserId?: string };
/** SampConnect keeps one chat per client under this name. */
const SUPPORT_REF = "support", SUPPORT_PEOPLE = 50, SUPPORT_LOOK_MS = 3 * MINUTE;

/**
 * SampConnect as the chat of every client: keeps organisations, people and plan dates there in line with SampBidX and
 * opens it for a person with a one-use code. SampBidX never reads a message.
 */
@Injectable()
export class SampConnectService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("SampConnect");
  private timer: NodeJS.Timeout | null = null;
  private busy = false;
  private pausedUntil = 0;
  private cleanedAt = 0;
  private seen: { at: number; me: Promise<{ me: PartnerMe; base: string } | null> } | null = null;
  /** SampConnect still has to hear where SampBidx opens, and not before this time. Null: it knows. */
  private openDueAt: number | null = 0;

  constructor(private prisma: PrismaService, private integrations: IntegrationsService, private subscription: SubscriptionAccess, private people: PeopleService, private notify: NotifyService) {}

  onModuleInit() {
    if (!backgroundJobs()) return;
    this.timer = setInterval(() => { this.tick().catch((e) => this.log.warn(String(e))); }, TICK_MS);
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  // ------------------------------------------------------------------ settings

  config() { return this.prisma.sampConnectConfig.findUnique({ where: { id: 1 } }); }

  private usable(cfg: SampConnectConfig | null): Ready | null {
    if (!cfg?.enabled || !cfg.url || !cfg.partnerKeyEnc) return null;
    return { cfg, base: cfg.url, partner: new PartnerClient(cfg.url, decryptSecret(cfg.partnerKeyEnc)) };
  }
  private async ready() { return this.usable(await this.config()); }

  /** Real check of address and key. Finds out whether the API is served under /api and which web address may be shown. */
  async test(): Promise<SampConnectConfig & { partnerName?: string }> {
    const cfg = await this.prisma.sampConnectConfig.findUniqueOrThrow({ where: { id: 1 } });
    const data: Prisma.SampConnectConfigUpdateInput = { lastTestedAt: new Date() };
    let partnerName: string | undefined;
    if (!cfg.url || !cfg.partnerKeyEnc) return cfg;
    try {
      const key = decryptSecret(cfg.partnerKeyEnc);
      let url = cfg.url;
      const me = await new PartnerClient(url, key).me().catch(async (e) => {
        // A web app under the same address answers the wrong path with a page or a plain 404
        if (!(e instanceof ConnectError && (e.missingRoute || (e.status ?? 500) < 300)) || /\/api$/.test(url)) throw e;
        const retry = await new PartnerClient(`${url}/api`, key).me().catch(() => null);
        if (!retry) throw e;
        url = `${url}/api`;
        return retry;
      });
      if (me.product !== "sampbidx") throw new ConnectError(typeof me.product === "string" ? "This key belongs to another Sampledge product. Copy the code of the SampBidx card in SampConnect Console > Connected apps." : "The address answered, but not as SampConnect.");
      const ours = originOf(process.env.WEB_ORIGIN);
      const lists = (origins: unknown) => Array.isArray(origins) && origins.some((o) => originOf(o as string) === ours);
      // An older SampConnect does not have this call yet: then the address is added there by hand
      const listed = !!ours && (await new PartnerClient(url, key).putOrigins([ours]).then((r) => lists(r.origins), () => false) || lists(me.origins));
      partnerName = me.name;
      await this.tellOpen(new PartnerClient(url, key));
      Object.assign(data, {
        url, status: "CONNECTED", lastError: null, webOrigin: originOf(me.webUrl) ?? originOf(url),
        warning: !ours ? "SampBidx does not know its own web address, so SampConnect will not open inside it. Set WEB_ORIGIN on the server and test again." : listed ? null : `Add ${ours} in SampConnect Console > Connected apps > SampBidx > More.`,
      });
    } catch (e) {
      Object.assign(data, { status: "ERROR", lastError: (e as Error).message, warning: null });
    }
    this.pausedUntil = 0;
    this.seen = null;
    return { ...(await this.prisma.sampConnectConfig.update({ where: { id: 1 }, data })), partnerName };
  }

  async saveConfig(actorId: string, b: { url?: string; key?: string; enabled?: boolean }) {
    const before = await this.config();
    const url = b.url?.replace(/\/+$/, "");
    // The stored address may have gained "/api" at the last test
    const moved = url !== undefined && url !== before?.url && `${url}/api` !== before?.url;
    const data = { ...(moved ? { url, webOrigin: null } : {}), ...(b.key ? { partnerKeyEnc: encryptSecret(b.key) } : {}), ...(b.enabled === undefined ? {} : { enabled: b.enabled }), updatedById: actorId };
    await this.prisma.sampConnectConfig.upsert({ where: { id: 1 }, create: { id: 1, ...data }, update: data });
    this.seen = null;
    if (moved || b.key) {
      // Another address or key can mean another SampConnect: compare every organisation and person again
      await this.prisma.sampConnectState.updateMany({ where: { provisionStatus: { in: ["READY", "FAILED"] } }, data: { provisionStatus: "NONE", provisionHash: null, planHash: null, provisionNextAt: null, provisionAttempts: 0, peopleCheckedAt: null } });
      await this.prisma.sampConnectLink.updateMany({ data: { provisionHash: null } });
      return this.test();
    }
  }

  /** The only address that may be shown inside our pages, or null. Asks SampConnect at most every five minutes. */
  frameOrigin(): Promise<string | null> {
    return this.them().then((x) => x && (originOf(x.me.webUrl) ?? originOf(x.base)));
  }

  /** What SampConnect says about itself and this connection, or null. Remembered for five minutes. */
  private them() {
    if (!this.seen || Date.now() - this.seen.at > FRAME_CACHE_MS) {
      this.seen = { at: Date.now(), me: (async () => {
        const r = await this.ready();
        const me = r && await r.partner.me().catch(() => null);
        return me?.product === "sampbidx" ? { me, base: r!.base } : null;
      })().catch(() => null) };
    }
    return this.seen.me;
  }

  // ------------------------------------------------------------------ one-click opening from SampConnect (open.service.ts)

  /** SampConnect's web address, the only page that may open SampBidx. Null: SampConnect is off, cannot be reached or has not named it. */
  async openOrigin(): Promise<string | null> {
    // A short outage must not close the door for five minutes
    if (this.seen && Date.now() - this.seen.at > 5_000 && !(await this.seen.me)) this.seen = null;
    return originOf((await this.them())?.me.webUrl);
  }

  /** Exchanges a one-time code. Never tried twice. */
  async exchange(code: string): Promise<unknown> {
    const r = await this.ready();
    if (!r) throw new ConnectError("SampConnect is not set up or is turned off.");
    return r.partner.exchange(code);
  }

  /** Tells SampConnect where SampBidx opens. The chat connection never depends on it. */
  private async tellOpen(partner: PartnerClient) {
    const ours = originOf(process.env.WEB_ORIGIN);
    if (!ours) return;
    try {
      await partner.putOpen(`${ours}${OPEN_PATH}`);
      this.openDueAt = null;
    } catch (e) {
      const old = e instanceof ConnectError && e.status === 404;
      this.openDueAt = Date.now() + (old ? 60 : 5) * MINUTE;
      this.log.warn(`One-click opening: ${old ? "this SampConnect is not updated yet. Trying again in an hour." : `${(e as Error).message} Trying again in five minutes.`}`);
    }
  }

  // ------------------------------------------------------------------ logs

  private write(tenantId: string, area: "CONNECTION" | "PEOPLE", action: string, status: "OK" | "FAILED" | "SKIPPED", message: string) {
    return this.prisma.sampConnectLog.create({ data: { tenantId, area, action, status, message: message.slice(0, 500) } });
  }

  /** The same problem again every minute is written down once. */
  private async problem(state: SampConnectState, area: "CONNECTION" | "PEOPLE", action: string, message: string) {
    if (state.lastError !== message) await this.write(state.tenantId, area, action, "FAILED", message);
    await this.prisma.sampConnectState.update({ where: { tenantId: state.tenantId }, data: { lastError: message, lastErrorAt: new Date() } });
  }

  /** A refused partner key concerns every client: stop for a while and show it in the Console. */
  private async keyRefused(e: unknown) {
    if (!(e instanceof ConnectError && e.status === 401)) return false;
    this.pausedUntil = Date.now() + 5 * MINUTE;
    await this.prisma.sampConnectConfig.update({ where: { id: 1 }, data: { status: "ERROR", lastError: e.message } });
    return true;
  }

  // ------------------------------------------------------------------ organisations

  async state(tenantId: string): Promise<SampConnectState> {
    const s = await this.prisma.sampConnectState.findUnique({ where: { tenantId } });
    if (s) return s;
    // Several requests can get here together
    await this.prisma.sampConnectState.createMany({ data: [{ tenantId }], skipDuplicates: true });
    return this.prisma.sampConnectState.findUniqueOrThrow({ where: { tenantId } });
  }

  /** Makes this client's organisation, or brings it up to date. One at a time per client, also across API instances. */
  async provision(tenantId: string, r: Ready): Promise<SampConnectState> {
    await this.state(tenantId);
    const until = Date.now() + 25_000;
    for (;;) {
      const now = new Date();
      const got = await this.prisma.sampConnectState.updateMany({ where: { tenantId, OR: [{ busyUntil: null }, { busyUntil: { lt: now } }] }, data: { busyUntil: new Date(now.getTime() + LEASE_MS) } });
      if (got.count) break;
      if (Date.now() > until) return this.state(tenantId);
      await wait(250);
    }
    try {
      await this.provisionNow(tenantId, r);
    } finally {
      await this.prisma.sampConnectState.updateMany({ where: { tenantId }, data: { busyUntil: null } });
    }
    return this.state(tenantId);
  }

  private async provisionNow(tenantId: string, r: Ready) {
    const [state, t, conn] = await Promise.all([this.state(tenantId), this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } }), this.integrations.conn(tenantId, "sampconnect")]);
    const set = (data: Prisma.SampConnectStateUpdateInput) => this.prisma.sampConnectState.update({ where: { tenantId }, data });
    const connected = !!conn?.baseUrl && !!conn.credentialsEnc;
    if (connected && !isPrepared(conn)) {
      if (state.provisionStatus !== "MANUAL") await set({ provisionStatus: "MANUAL", provisionError: null, provisionNextAt: null, provisionHash: null, lastError: null });
      return;
    }
    // A failed update of an existing organisation waits for its turn; people can use it meanwhile
    if (state.provisionStatus === "READY" && state.provisionNextAt && state.provisionNextAt > new Date()) return;
    const active = state.given && !isClosed(t.status);
    // Nothing is made for a client that may not use it; one that exists is suspended below.
    if (!active && !state.connectTenantId) return;
    const owner = (t.primaryAdminId ? await this.prisma.user.findFirst({ where: { id: t.primaryAdminId, tenantId, ...(active ? { status: "ACTIVE" as const } : {}) } }) : null)
      ?? await this.prisma.user.findFirst({ where: { tenantId, role: "SUPER_ADMIN", ...(active ? { status: "ACTIVE" as const } : {}) }, orderBy: { createdAt: "asc" } });
    try {
      if (!owner) throw new ConnectError(NO_OWNER);
      const body = { name: t.name.trim().slice(0, 120).padEnd(2, "."), owner: { externalUserId: owner.id, email: owner.email, name: owner.name.slice(0, 120), emailProved: await this.ownerProved(owner) }, status: active ? "active" : "suspended" };
      const keyed = connected && conn.baseUrl === r.base;
      const h = hash([ORG_VERSION, r.base, body]);
      if (state.provisionStatus === "READY" && state.provisionHash === h && keyed) {
        if (state.provisionError) await set({ provisionError: null, provisionAttempts: 0, provisionNextAt: null, lastError: null, lastErrorAt: null });
        return;
      }
      let org = await r.partner.putOrg(tenantId, body);
      // The key comes only once. Without one of our own (an earlier answer was lost) ask for a new one.
      if (!org.moduleKey && !keyed) org = { ...(await r.partner.putOrg(tenantId, { ...body, issueModuleKey: true })), created: org.created };
      if (org.moduleKey) await this.saveKey(tenantId, r.base, org.tenantId, org.moduleKey);
      // Put together with the organisation this company already had: our key moved along, everybody is compared again there
      const moved = !!state.connectTenantId && state.connectTenantId !== org.tenantId;
      if (moved) {
        if (!org.moduleKey) await this.prisma.integrationConnection.update({ where: { id: conn!.id }, data: { options: { preparedBy: PREPARED_BY, organisationId: org.tenantId } } });
        await this.prisma.sampConnectLink.updateMany({ where: { tenantId }, data: { provisionHash: null } });
        await set({ planHash: null, supportConversationId: null, supportSentIds: [] });
      }
      const first = state.provisionStatus !== "READY";
      await set({ provisionStatus: "READY", connectTenantId: org.tenantId, provisionedAt: state.provisionedAt ?? new Date(), provisionError: null, provisionAttempts: 0, provisionNextAt: null, provisionHash: h, lastError: null, lastErrorAt: null, ...(first || moved ? { peopleCheckedAt: null } : {}) });
      await this.write(tenantId, "CONNECTION", "organization", "OK", !active ? "Organisation suspended in SampConnect. Its messages are kept." : org.created ? "Organisation made in SampConnect." : moved ? "Put together with the organisation this company already had in SampConnect." : "Organisation brought up to date in SampConnect.");
    } catch (e) {
      if (!(e instanceof HttpException || e instanceof ConnectError)) throw e;
      const refused = await this.keyRefused(e);
      const attempts = state.provisionAttempts + 1, message = toConfirm(e) ? CONFIRM : e.message;
      // An existing organisation stays usable when only an update failed
      const data = { provisionError: message, provisionAttempts: attempts, provisionNextAt: closedThere(e) ? null : new Date(Date.now() + (toConfirm(e) ? 2 : Math.min(60, 2 ** Math.min(attempts - 1, 6))) * MINUTE) };
      const keep = state.provisionStatus === "READY" && !closedThere(e);
      await set(refused ? { provisionError: message } : keep ? data : { ...data, provisionStatus: "FAILED" });
      await this.problem(state, "CONNECTION", "organization", message);
    }
  }

  /**
   * A proved owner lets SampConnect join the company's existing organisation by itself. An organisation can read mails
   * that leave through its own mail server, so a code or link that went that way proves nothing about another company.
   */
  private async ownerProved(u: User) {
    if (!u.emailVerifiedAt) return false;
    return !(await this.prisma.emailLog.findFirst({ where: { userId: u.id, kind: "ACCOUNT", createdAt: { lte: u.emailVerifiedAt }, configScope: { notIn: ["PLATFORM", "ENV"] } }, select: { id: true } }));
  }

  /** Stored sealed the moment it arrives, as the client's SampConnect connection. */
  private async saveKey(tenantId: string, base: string, organisationId: string, key: { connectApiKey: string; signingSecret: string }) {
    const before = await this.integrations.conn(tenantId, "sampconnect");
    const was = (before?.options ?? {}) as { privateChats?: boolean; organisationId?: string };
    // The module API's usual paths start with /api. Where SampConnect serves it without that, the paths are stored without it.
    const endpoints = /\/api$/.test(new URL(base).pathname) ? {} : Object.fromEntries((providerByKey("sampconnect")?.endpoints ?? []).map((e) => [e.key, e.path.replace(/^\/api/, "")]));
    const data = {
      baseUrl: base, authType: "BEARER", enabled: true, status: "CONNECTED", lastError: null, lastTestedAt: new Date(), endpoints,
      credentialsEnc: encryptSecret(JSON.stringify({ token: key.connectApiKey })), webhookSecretEnc: encryptSecret(key.signingSecret),
      options: { preparedBy: PREPARED_BY, organisationId, ...(was.organisationId === organisationId && was.privateChats ? { privateChats: true } : {}) },
    };
    await this.prisma.integrationConnection.upsert({ where: { tenantId_provider: { tenantId, provider: "sampconnect" } }, create: { tenantId, provider: "sampconnect", ...data }, update: data });
  }

  private async sendPlan(state: SampConnectState, r: Ready) {
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: state.tenantId }, include: { plan: { select: { name: true } } } });
    if (isClosed(t.status)) return;
    const { view } = await this.subscription.read(t);
    const plan = { planName: (t.plan?.name.trim() || (t.status === "TRIAL" ? "Trial" : "SampBidX")).slice(0, 80), endsAt: view.endsAt?.toISOString() ?? null, ...(view.locksAt ? { graceEndsAt: view.locksAt.toISOString() } : {}) };
    const h = hash(plan), missing = `missing:${new Date().toISOString().slice(0, 10)}:${h}`;
    if (state.planHash === h || state.planHash === missing) return;
    const save = (planHash: string) => this.prisma.sampConnectState.update({ where: { tenantId: state.tenantId }, data: { planHash } });
    try {
      await r.partner.putPlan(state.tenantId, plan);
      await save(h);
      await this.write(state.tenantId, "CONNECTION", "plan", "OK", plan.endsAt ? `Plan ${plan.planName} sent, until ${plan.endsAt.slice(0, 10)}.` : `Plan ${plan.planName} sent, without an end date.`);
    } catch (e) {
      if (!(e instanceof ConnectError && e.missingRoute)) throw e;
      if (!state.planHash?.startsWith("missing:")) await this.write(state.tenantId, "CONNECTION", "plan", "SKIPPED", "This SampConnect does not know plan dates yet.");
      await save(missing);
    }
  }

  // ------------------------------------------------------------------ people

  private person(u: User & { workspace: { name: string } | null; personal: { ownPhone: boolean; data: Prisma.JsonValue } | null }): PartnerPerson {
    const role = u.title?.trim() || this.people.roleLabel(u.role);
    // A number the person entered themselves leaves SampBidx only when everyone in the organisation may see it.
    const shared = !u.personal?.ownPhone || sanitizeProfile(u.personal.data).visibility.phone === "ORG";
    const phone = ((shared && u.phone) || "").replace(/[\s().-]/g, "");
    return {
      externalUserId: u.id, email: u.email, name: u.name.trim().slice(0, 120) || u.email, title: [role, u.workspace?.name].filter(Boolean).join(" · ").slice(0, 120),
      phone: /^\+[1-9]\d{6,14}$/.test(phone) ? phone : null, role: u.role === "SUPER_ADMIN" ? "admin" : "member",
      status: u.status === "ARCHIVED" ? "removed" : u.status === "ACTIVE" && !u.sampconnectOff ? "active" : "deactivated",
      emailProved: !!u.emailVerifiedAt,
    };
  }

  /** Compares people with what was sent last and sends only the differences. `only` limits it to these ids and tries failed ones again at once. */
  async syncPeople(tenantId: string, r: Ready, only?: string[]) {
    const [users, operators, links] = await Promise.all([
      this.prisma.user.findMany({ where: { tenantId, deletedAt: null, ...(only ? { id: { in: only } } : {}) }, include: { workspace: { select: { name: true } }, ...OWN_PHONE }, orderBy: { createdAt: "asc" } }),
      this.prisma.user.findMany({ where: { isPlatform: true, ...(only ? { id: { in: only.filter((x) => x.startsWith(OPERATOR)).map((x) => x.slice(OPERATOR.length)) } } : {}) } }),
      this.prisma.sampConnectLink.findMany({ where: { tenantId, ...(only ? { userId: { in: only } } : {}) } }),
    ]);
    const known = new Map(links.map((l) => [l.userId, l]));
    const wanted = new Map<string, PartnerPerson>(users.map((u) => [u.id, this.person(u)]));
    const admins = (await this.prisma.user.findMany({ where: { tenantId, role: "SUPER_ADMIN", status: "ACTIVE", sampconnectOff: false }, select: { id: true }, orderBy: { createdAt: "asc" }, take: 50 })).map((x) => x.id);
    const guests = operators.map((o): PartnerPerson => ({
      externalUserId: `${OPERATOR}${o.id}`, email: o.email, name: `${o.name.trim().slice(0, 98)} (SampBidx Console)`, title: "SampBidx Console", phone: null, role: "guest", status: o.status === "ACTIVE" ? "active" : "deactivated", dmWith: admins, emailProved: false,
    }));
    // Accounts that were deleted here for good
    for (const l of links) if (!wanted.has(l.userId) && !guests.some((g) => g.externalUserId === l.userId)) wanted.set(l.userId, { externalUserId: l.userId, email: l.connectEmail, name: l.displayName, title: null, phone: null, role: l.userId.startsWith(OPERATOR) ? "guest" : "member", status: l.userId.startsWith(OPERATOR) ? "deactivated" : "removed", emailProved: false });

    const due = (p: PartnerPerson) => {
      const l = known.get(p.externalUserId);
      if (!l) return p.status === "active";
      if (l.provisionHash !== hash(p)) return true;
      return l.status === "ERROR" && (!!only || Date.now() - l.updatedAt.getTime() > RETRY_PERSON_MS);
    };
    // Guests go last: their ready-made chats need the Super Admins' accounts.
    let made = 0, failed = 0;
    for (const group of [[...wanted.values()], guests]) {
      const send = group.filter(due);
      for (let i = 0; i < send.length; i += BATCH) {
        for (const x of await this.sendPeople(tenantId, r, send.slice(i, i + BATCH))) if (x) made++; else failed++;
      }
    }
    if (made || failed) await this.write(tenantId, "PEOPLE", "accounts", failed ? "FAILED" : "OK", `${made} ${made === 1 ? "account" : "accounts"} made or brought up to date${failed ? `, ${failed} failed` : ""}.`);
  }

  /** Returns for each person whether it worked. */
  private async sendPeople(tenantId: string, r: Ready, people: PartnerPerson[]): Promise<boolean[]> {
    let results;
    try {
      results = (await r.partner.putPeople(tenantId, people)).results ?? [];
    } catch (e) {
      // One wrong entry makes SampConnect refuse the whole list: send them one by one, so that only that person fails.
      if (!(e instanceof ConnectError && e.status === 400)) throw e;
      if (people.length > 1) {
        const out: boolean[] = [];
        for (const p of people) out.push(...(await this.sendPeople(tenantId, r, [p])));
        return out;
      }
      results = [{ externalUserId: people[0].externalUserId, userId: null, outcome: "failed", error: e.message }];
    }
    const answers = new Map(results.map((x) => [x.externalUserId, x]));
    return Promise.all(people.map(async (p) => {
      const a = answers.get(p.externalUserId);
      const ok = !!a && a.outcome !== "failed";
      const data = {
        connectEmail: p.email, displayName: p.name, status: ok ? "LINKED" : "ERROR", error: ok ? null : (a?.error ?? "SampConnect did not answer for this person.").slice(0, 300),
        provisionHash: hash(p), deactivated: p.status !== "active", ...(a?.userId ? { connectUserId: a.userId } : {}), ...(ok ? { linkedAt: new Date() } : {}),
      };
      const key = { tenantId, userId: p.externalUserId };
      const made = await this.prisma.sampConnectLink.createMany({ data: [{ ...key, ...data }], skipDuplicates: true });
      if (!made.count) await this.prisma.sampConnectLink.update({ where: { tenantId_userId: key }, data: { ...data, updatedAt: new Date() } });
      return ok;
    }));
  }

  // ------------------------------------------------------------------ worker

  async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      let r = Date.now() >= this.pausedUntil ? await this.ready() : null;
      // After a refused key or a failed test: ask once, before every client is tried
      if (r?.cfg.status === "ERROR" && (await this.test()).status === "ERROR") { r = null; this.pausedUntil = Date.now() + 5 * MINUTE; }
      if (r && this.openDueAt !== null && Date.now() >= this.openDueAt) await this.tellOpen(r.partner);
      if (r) {
        const now = new Date();
        const fresh = await this.prisma.tenant.findMany({
          where: { status: { notIn: [...CLOSED_STATUSES] }, OR: [{ sampconnect: null }, { sampconnect: { given: true, OR: [{ provisionStatus: "NONE" }, { provisionStatus: "FAILED", provisionNextAt: { lte: now } }] } }] },
          select: { id: true }, orderBy: { createdAt: "desc" }, take: NEW_PER_TICK,
        });
        await this.each(fresh.map((t) => t.id), (id) => this.check(id, r));
        const old = await this.prisma.sampConnectState.findMany({
          where: { provisionStatus: { in: ["READY", "MANUAL"] }, OR: [{ peopleCheckedAt: null }, { peopleCheckedAt: { lte: new Date(now.getTime() - PEOPLE_EVERY_MS) } }] },
          select: { tenantId: true }, orderBy: { peopleCheckedAt: { sort: "asc", nulls: "first" } }, take: CHECK_PER_TICK,
        });
        await this.each(old.map((s) => s.tenantId), (id) => this.check(id, r));
      }
      if (Date.now() - this.cleanedAt > 60 * MINUTE) {
        this.cleanedAt = Date.now();
        await this.prisma.sampConnectOpening.deleteMany({ where: { expiresAt: { lt: new Date() } } });
        await this.prisma.sampConnectLog.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - KEEP_LOGS_DAYS * 86_400_000) } } });
      }
    } finally { this.busy = false; }
  }

  private async each(ids: string[], run: (id: string) => Promise<unknown>) {
    for (let i = 0; i < ids.length && Date.now() >= this.pausedUntil; i += PARALLEL) {
      await Promise.all(ids.slice(i, i + PARALLEL).map((id) => run(id).catch((e) => this.log.warn(`client ${id}: ${String(e)}`))));
    }
  }

  /** Everything for one client: organisation, plan dates, people, Console guests. */
  async check(tenantId: string, r: Ready) {
    let state = await this.state(tenantId);
    if (state.provisionStatus === "MANUAL") {
      const c = await this.integrations.conn(tenantId, "sampconnect");
      // The client removed its own connection: from now on the platform looks after it
      const gone = !(c?.baseUrl && c.credentialsEnc) || isPrepared(c);
      await this.prisma.sampConnectState.update({ where: { tenantId }, data: { peopleCheckedAt: new Date(), ...(gone ? { provisionStatus: "NONE" } : {}) } });
      if (!gone) return;
    }
    state = await this.provision(tenantId, r);
    if (state.provisionStatus !== "READY") return;
    await this.prisma.sampConnectState.update({ where: { tenantId }, data: { peopleCheckedAt: new Date() } });
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { status: true } });
    if (!state.given || isClosed(t.status)) return;
    try {
      await this.sendPlan(state, r);
      await this.syncPeople(tenantId, r);
      if (state.supportConversationId) await this.lookAfterSupport(state, r);
      if (state.lastError && !state.provisionError) await this.prisma.sampConnectState.update({ where: { tenantId }, data: { lastError: null, lastErrorAt: null } });
    } catch (e) {
      if (!(e instanceof ConnectError || e instanceof HttpException)) throw e;
      await this.keyRefused(e);
      await this.problem(state, "PEOPLE", "accounts", e.message);
    }
  }

  /** Something about this client changed (plan, people): look again at the next tick. */
  async nudge(tenantId: string) { await this.prisma.sampConnectState.updateMany({ where: { tenantId }, data: { peopleCheckedAt: null } }); }

  /** The Console tries a failed client again now. */
  async retry(tenantId: string) {
    await this.prisma.sampConnectState.updateMany({ where: { tenantId }, data: { provisionAttempts: 0, provisionNextAt: null, provisionHash: null, planHash: null } });
    await this.prisma.sampConnectLink.updateMany({ where: { tenantId, status: "ERROR" }, data: { provisionHash: null } });
    const r = await this.ready();
    if (!r) throw refuse(503, "SAMPCONNECT_OFF", "SampConnect is not set up or is turned off for everyone.");
    this.pausedUntil = 0;
    await this.check(tenantId, r);
  }

  /** A client that once connected its own organisation by hand gets the automatic one from now on. Nothing changes in SampConnect. */
  async makeAutomatic(tenantId: string) {
    const r = await this.ready();
    if (!r) throw refuse(503, "SAMPCONNECT_OFF", "SampConnect is not set up or is turned off for everyone.");
    const c = await this.integrations.conn(tenantId, "sampconnect");
    if (!c || isPrepared(c)) throw refuse(409, "SAMPCONNECT_AUTOMATIC", "This client is already looked after automatically.");
    await this.prisma.integrationConnection.update({ where: { id: c.id }, data: { status: "NOT_CONFIGURED", disconnectedAt: new Date(), credentialsEnc: null, webhookSecretEnc: null, lastError: null, options: {} } });
    await this.prisma.integrationUserLink.deleteMany({ where: { tenantId, provider: "sampconnect" } });
    await this.state(tenantId);
    await this.prisma.sampConnectState.update({ where: { tenantId }, data: { provisionStatus: "NONE", provisionHash: null, planHash: null, provisionError: null, provisionAttempts: 0, provisionNextAt: null, peopleCheckedAt: null } });
    await this.check(tenantId, r);
  }

  /** Gives SampConnect to a client or takes it away. Taking it away suspends the organisation there; nothing is deleted. */
  async give(tenantId: string, given: boolean) {
    await this.state(tenantId);
    await this.prisma.sampConnectState.update({ where: { tenantId }, data: { given, peopleCheckedAt: null, provisionAttempts: 0, provisionNextAt: new Date() } });
    const r = await this.ready();
    if (r) await this.check(tenantId, r).catch((e) => this.log.warn(`client ${tenantId}: ${String(e)}`));
  }

  // ------------------------------------------------------------------ for people

  async status(u: AuthUser) {
    const off = (message: string, personal = false) => ({ state: "OFF", account: "NONE", message, given: personal });
    if (u.isPlatform || !u.tenantId) return off("SampConnect opens from a client in the Console.");
    if (!(await this.ready())) return off("SampConnect is not set up on this SampBidX yet.");
    const [s, me, link] = await Promise.all([
      this.state(u.tenantId), this.prisma.user.findUniqueOrThrow({ where: { id: u.id }, select: { sampconnectOff: true } }),
      this.prisma.sampConnectLink.findUnique({ where: { tenantId_userId: { tenantId: u.tenantId, userId: u.id } } }),
    ]);
    if (!s.given) return off("SampConnect is not turned on for your organisation.");
    if (me.sampconnectOff) return off("Your Super Admin has turned SampConnect off for you.", true);
    const state = s.provisionStatus === "NONE" ? "PENDING" : s.provisionStatus;
    const account = !link ? (state === "READY" ? "PENDING" : "NONE") : link.status === "LINKED" ? "READY" : "FAILED";
    return { state, account, message: state === "FAILED" ? forPeople(s.provisionError) : account === "FAILED" ? link!.error : null, given: true };
  }

  async launch(u: AuthUser, b: Launch & { support?: boolean }): Promise<{ url: string; origin: string }> {
    const r = await this.ready();
    if (!r) throw refuse(503, "SAMPCONNECT_OFF", "SampConnect is not set up on this SampBidX yet. Ask the Console to add it.");
    if (u.isPlatform || !u.tenantId) throw refuse(403, "SAMPCONNECT_NOT_GIVEN", "SampConnect opens from a client in the Console.");
    const tenantId = u.tenantId;
    const other = b.withUserId ? await this.prisma.user.findFirst({ where: { id: b.withUserId, tenantId, status: "ACTIVE", sampconnectOff: false } }) : null;
    if (b.withUserId && (!other || other.id === u.id)) throw refuse(403, "SAMPCONNECT_PERSON_UNAVAILABLE", "This person cannot be reached in SampConnect.");
    const state = await this.state(tenantId);
    if (!state.given) throw refuse(403, "SAMPCONNECT_NOT_GIVEN", "SampConnect is not turned on for your organisation.");
    const me = await this.prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    if (me.sampconnectOff) throw refuse(403, "SAMPCONNECT_OFF_FOR_YOU", "Your Super Admin has turned SampConnect off for you.");
    if (b.support) {
      if (!this.inSupport(u, state)) throw refuse(403, "SUPPORT_NOT_INVITED", "Ask your Super Admin to add you to the chat with the SampBidx team.");
      return this.open(r, tenantId, me.id, { view: b.view, conversationId: await this.supportChat(tenantId, r, u.level === "super" ? undefined : me.id) }, null);
    }
    return this.open(r, tenantId, me.id, b, other);
  }

  /** A Console Admin opens SampConnect as a guest of this client: their chats there, or the support chat. */
  async consoleChat(tenantId: string, operatorId: string, support = false) {
    const r = await this.ready();
    if (!r) throw refuse(503, "SAMPCONNECT_OFF", "SampConnect is not set up or is turned off for everyone.");
    const state = await this.state(tenantId);
    if (!state.given) throw refuse(403, "SAMPCONNECT_NOT_GIVEN", "SampConnect is taken away from this client. Give it back first.");
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { status: true } });
    if (isClosed(t.status)) throw refuse(403, "SAMPCONNECT_NOT_GIVEN", "This client is closed, so its chat is closed too.");
    const opened = await this.open(r, tenantId, `${OPERATOR}${operatorId}`, { view: "tab", ...(support ? { conversationId: await this.supportChat(tenantId, r) } : {}) }, null);
    if (support) await this.saveUnread(tenantId, { [operatorId]: 0 });
    return opened;
  }

  /** The organisation, ready to be used. Says why when it is not. */
  private async prepared(r: Ready, tenantId: string, guest: boolean) {
    let state = await this.state(tenantId);
    if (state.provisionStatus !== "READY") state = await this.provision(tenantId, r);
    if (state.provisionStatus !== "READY" && state.provisionStatus !== "MANUAL") throw refuse(503, "SAMPCONNECT_NOT_READY", forPeople(state.provisionError) ?? "SampConnect is still being prepared for your organisation. Try again in a minute.");
    if (state.provisionStatus === "MANUAL" && guest) throw refuse(409, "SAMPCONNECT_MANUAL", "This client connected its own SampConnect organisation, so the Console has no chat there.");
    return state;
  }

  private async open(r: Ready, tenantId: string, person: string, b: Launch, other: User | null): Promise<{ url: string; origin: string }> {
    const guest = person.startsWith(OPERATOR);
    const state = await this.prepared(r, tenantId, guest);
    if (b.view === "embed") {
      const conn = await this.integrations.conn(tenantId, "sampconnect");
      if (state.provisionStatus === "MANUAL" && new URL(conn!.baseUrl!).origin !== new URL(r.base).origin) throw refuse(409, "SAMPCONNECT_OTHER_ADDRESS", "Your organisation uses its own SampConnect. Open it with Open full SampConnect.");
    }

    if (state.provisionStatus === "MANUAL") {
      const c = await this.integrations.conn(tenantId, "sampconnect");
      const people = await this.prisma.user.findMany({ where: { id: { in: [person, ...(other ? [other.id] : [])] } }, select: { id: true, email: true } });
      try {
        this.integrations.requireConnected(c);
        for (const p of people) if (!(await this.integrations.sampconnectLinkUser(c, p))) throw refuse(503, "SAMPCONNECT_ACCOUNT_FAILED", `SampConnect has no active account for ${p.email}. Ask its administrator for an invitation.`);
      } catch (e) {
        if (e instanceof HttpException && e.getStatus() === 503) throw e;
        throw refuse(503, "SAMPCONNECT_NOT_READY", (e as Error).message);
      }
    } else {
      // The first click works before the worker has run. A short outage of the partner API does not stop someone who is already linked.
      const mine = () => this.prisma.sampConnectLink.findMany({ where: { tenantId, userId: { in: [person, ...(other ? [other.id] : [])] } } });
      let failure: string | null = null;
      await this.syncPeople(tenantId, r, [person, ...(other ? [other.id] : [])]).catch(async (e) => {
        if (!(e instanceof ConnectError || e instanceof HttpException)) throw e;
        await this.keyRefused(e);
        failure = e.message;
      });
      const links = await mine();
      for (const id of [person, ...(other ? [other.id] : [])]) {
        const l = links.find((x) => x.userId === id);
        if (l?.status !== "LINKED") throw refuse(503, "SAMPCONNECT_ACCOUNT_FAILED", l?.error ?? forPeople(failure) ?? "SampConnect could not prepare this account. Try again in a minute.");
      }
    }

    const ticket = await this.ticket(r, tenantId, person, b, guest).catch(async (e) => {
      if (!(e instanceof ConnectError || e instanceof HttpException)) throw e;
      await this.write(tenantId, "CONNECTION", "launch", "FAILED", e.message);
      throw refuse(503, "SAMPCONNECT_NOT_READY", e.message);
    });
    const url = URL.canParse(ticket.url ?? "") ? new URL(ticket.url) : null;
    if (!url || !(url.protocol === "https:" || (url.protocol === "http:" && process.env.INTEGRATIONS_ALLOW_HTTP === "true"))) throw refuse(503, "SAMPCONNECT_NOT_READY", "SampConnect did not return a valid address. Its administrator must set its public web address.");
    if (state.provisionStatus === "READY") await this.prisma.sampConnectLink.updateMany({ where: { tenantId, userId: person }, data: { lastLaunchAt: new Date() } });
    // Passed on exactly as SampConnect made it
    return { url: ticket.url, origin: url.origin };
  }

  private async ticket(r: Ready, tenantId: string, person: string, b: Launch, guest: boolean, again = false): Promise<{ url: string }> {
    const c = await this.integrations.conn(tenantId, "sampconnect");
    if (!c?.baseUrl || !c.credentialsEnc) throw new ConnectError("SampConnect is still being prepared for your organisation. Try again in a minute.");
    const key = (JSON.parse(decryptSecret(c.credentialsEnc)) as { token?: string }).token ?? "";
    const path = (c.endpoints as Record<string, string>).launch ?? "/api/v1/integration/launch";
    const body = {
      user: { externalUserId: person }, view: b.view, deviceName: b.view === "embed" ? "SampBidx (inside the app)" : guest ? "SampBidx Console" : "SampBidx",
      ...(b.withUserId ? { withUser: { externalUserId: b.withUserId } } : b.conversationId ? { conversationId: b.conversationId } : {}),
    };
    const ask = (extra: object) => connectRequest<{ url: string }>(c.baseUrl!, key, "POST", path, { ...body, ...extra });
    try {
      if (b.view !== "embed") return await ask({});
      return await ask({ mode: "communication" }).catch((e) => {
        // An older SampConnect does not know the mode
        if (e instanceof ConnectError && e.status === 400) return ask({});
        throw e;
      });
    } catch (e) {
      // The key of an organisation we made was replaced in SampConnect: ask for a new one, once.
      if (!(e instanceof ConnectError && e.status === 401) || !isPrepared(c) || again) throw e;
      await this.prisma.integrationConnection.update({ where: { id: c.id }, data: { credentialsEnc: null } });
      await this.provision(tenantId, r);
      return this.ticket(r, tenantId, person, b, guest, true);
    }
  }

  // ------------------------------------------------------------------ Help & Support: one chat per client with the SampBidx team

  /** Every Super Admin, people with the Help and Support right, and people a Super Admin added. */
  inSupport(u: AuthUser, state: Pick<SampConnectState, "supportMemberIds">) { return u.level === "super" || can(u, "support_chat", "view") || state.supportMemberIds.includes(u.id); }

  /** Who belongs in the chat: every Super Admin, the SampBidx team, and the people who were added. The owner comes first. */
  private async supportPeople(tenantId: string, added: string[]) {
    const [t, users, team] = await Promise.all([
      this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { name: true, primaryAdminId: true } }),
      this.prisma.user.findMany({ where: { tenantId, status: "ACTIVE", sampconnectOff: false, OR: [{ role: "SUPER_ADMIN" }, { id: { in: added } }] }, select: { id: true, role: true }, orderBy: { createdAt: "asc" } }),
      this.prisma.user.findMany({ where: { isPlatform: true, status: "ACTIVE" }, select: { id: true }, orderBy: { createdAt: "asc" } }),
    ]);
    const supers = users.filter((x) => x.role === "SUPER_ADMIN").map((x) => x.id);
    const owner = supers.find((x) => x === t.primaryAdminId) ?? supers[0];
    if (!owner) throw refuse(503, "SAMPCONNECT_NOT_READY", "No Super Admin of this organisation can use SampConnect, so the support chat has no owner.");
    const ids = [...new Set([owner, ...team.map((o) => `${OPERATOR}${o.id}`), ...supers, ...users.map((x) => x.id)])].slice(0, SUPPORT_PEOPLE);
    return { name: t.name, owner, ids };
  }

  /** The number of the support chat. Makes it the first time and adds whoever is missing, also `joining`, who is about to open it. */
  private async supportChat(tenantId: string, r: Ready, joining?: string): Promise<string> {
    let state = await this.prepared(r, tenantId, false);
    if (state.provisionStatus === "MANUAL") throw refuse(409, "SAMPCONNECT_MANUAL", "This organisation uses its own SampConnect, so the SampBidx team has no chat there.");
    if (joining && !state.supportMemberIds.includes(joining)) state = await this.prisma.sampConnectState.update({ where: { tenantId }, data: { supportMemberIds: { push: joining } } });
    const p = await this.supportPeople(tenantId, state.supportMemberIds);
    const fresh = p.ids.filter((x) => !state.supportSentIds.includes(x));
    if (state.supportConversationId && !fresh.length) return state.supportConversationId;
    const put = async (ids: string[]) => {
      const body = { title: `SampBidx Support · ${p.name.trim()}`.slice(0, 80), topic: "Your questions to the SampBidx team", ownerExternalUserId: p.owner, memberExternalUserIds: ids.filter((x) => x !== p.owner) };
      return r.partner.putSupportChat(tenantId, SUPPORT_REF, body).catch(async (e) => {
        // Two people opened it for the first time at the same moment
        if (!(e instanceof ConnectError && e.status === 409)) throw e;
        await wait(1000);
        return r.partner.putSupportChat(tenantId, SUPPORT_REF, body);
      });
    };
    try {
      await this.syncPeople(tenantId, r, p.ids);
      let chat = await put(fresh), sent = [...state.supportSentIds, ...fresh];
      // The old chat is gone in SampConnect and a new one was made: everybody belongs in it
      if (chat.created && fresh.length < p.ids.length) { chat = await put(p.ids); sent = p.ids; }
      await this.prisma.sampConnectState.update({ where: { tenantId }, data: { supportConversationId: chat.conversationId, supportSentIds: sent.filter((x) => !chat.missing.includes(x)) } });
      return chat.conversationId;
    } catch (e) {
      if (!(e instanceof ConnectError)) throw e;
      await this.keyRefused(e);
      // An existing chat still opens when only adding somebody failed
      if (state.supportConversationId && joining === undefined) { this.log.warn(`support chat of ${tenantId}: ${e.message}`); return state.supportConversationId; }
      throw refuse(503, "SAMPCONNECT_NOT_READY", e.message);
    }
  }

  private async saveUnread(tenantId: string, counts: Record<string, number>) {
    const s = await this.state(tenantId);
    await this.prisma.sampConnectState.update({ where: { tenantId }, data: { supportUnread: { ...(s.supportUnread as object), ...counts } } });
  }

  /** New Super Admins and Console Admins join the chat; Console Admins hear once that something is waiting. Reads counts, never a text. */
  private async lookAfterSupport(state: SampConnectState, r: Ready) {
    if (state.supportCheckedAt && Date.now() - state.supportCheckedAt.getTime() < SUPPORT_LOOK_MS) return;
    await this.prisma.sampConnectState.update({ where: { tenantId: state.tenantId }, data: { supportCheckedAt: new Date() } });
    const chat = await this.supportChat(state.tenantId, r);
    const team = await this.prisma.sampConnectLink.findMany({ where: { tenantId: state.tenantId, userId: { startsWith: OPERATOR }, status: "LINKED", deactivated: false }, select: { userId: true } });
    const before = state.supportUnread as Record<string, number>, now: Record<string, number> = {};
    for (const { userId } of team) {
      const a = await r.partner.activity(state.tenantId, userId).catch((e) => { if (e instanceof ConnectError && e.status === 404) return null; throw e; });
      if (a) now[userId.slice(OPERATOR.length)] = a.chats?.find((c) => c.conversationId === chat)?.unread ?? 0;
    }
    await this.saveUnread(state.tenantId, now);
    const tell = Object.keys(now).filter((id) => now[id] > 0 && !(before[id] > 0));
    if (!tell.length) return;
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: state.tenantId }, select: { name: true } });
    await this.notify.send(tell, { category: "support_message", type: "support.waiting", params: { tenant: t.name }, link: "/console/support", tenantId: null });
  }

  /** What the Help & Support page shows to a person of a client. */
  async support(u: AuthUser) {
    const tenantId = u.tenantId as string, status = await this.status(u);
    const state = await this.state(tenantId), allowed = this.inSupport(u, state);
    const [t, users, sys, old] = await Promise.all([
      this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { primaryAdminId: true } }),
      allowed ? this.prisma.user.findMany({ where: { tenantId, status: "ACTIVE", OR: [{ role: "SUPER_ADMIN" }, { id: { in: state.supportMemberIds } }] }, select: { id: true, name: true, role: true, title: true, sampconnectOff: true }, orderBy: { createdAt: "asc" } }) : [],
      this.prisma.systemState.findUnique({ where: { id: 1 }, select: { settings: true } }),
      u.level === "super" || can(u, "support_chat", "view") ? this.prisma.supportTicket.count({ where: { tenantId } }) : 0,
    ]);
    return {
      state: status.state === "MANUAL" ? "OFF" : status.state, message: status.state === "MANUAL" ? "Your organisation uses its own SampConnect, so the SampBidx team has no chat there." : status.message, allowed, canAdd: u.level === "super",
      people: users.map((x) => ({ id: x.id, name: x.name, title: x.title, role: x.role, primary: x.id === t.primaryAdminId, off: x.sampconnectOff })), supportEmail: (sys?.settings as { supportEmail?: string } | null)?.supportEmail || null, oldTickets: old,
    };
  }

  /** People who can still be added: active, and not in the chat yet. */
  async supportCandidates(tenantId: string) {
    const { supportMemberIds } = await this.state(tenantId);
    return this.prisma.user.findMany({ where: { tenantId, status: "ACTIVE", sampconnectOff: false, role: { not: "SUPER_ADMIN" }, id: { notIn: supportMemberIds } }, select: { id: true, name: true, title: true, role: true }, orderBy: [{ role: "asc" }, { name: "asc" }] });
  }

  /** Puts people into the support chat. Returns who is new. */
  async addToSupport(tenantId: string, userIds: string[]): Promise<string[]> {
    const state = await this.state(tenantId);
    const people = await this.supportCandidates(tenantId), fresh = [...new Set(userIds)].filter((id) => !state.supportMemberIds.includes(id));
    if (fresh.some((id) => !people.some((p) => p.id === id))) throw refuse(400, "SAMPCONNECT_PERSON_UNAVAILABLE", "One of these people cannot be added. They need an active account with SampConnect turned on.");
    if ((await this.supportPeople(tenantId, [...state.supportMemberIds, ...fresh])).ids.length >= SUPPORT_PEOPLE) throw refuse(400, "SUPPORT_CHAT_FULL", `The support chat can have ${SUPPORT_PEOPLE} people.`);
    if (!fresh.length) return [];
    await this.prisma.sampConnectState.update({ where: { tenantId }, data: { supportMemberIds: { push: fresh }, supportSentIds: state.supportSentIds.filter((id) => !fresh.includes(id)) } });
    // Added at once when the chat is there; otherwise when somebody opens it for the first time
    const r = await this.ready();
    if (r && state.given && state.supportConversationId) await this.supportChat(tenantId, r).catch((e) => this.log.warn(`support chat of ${tenantId}: ${(e as Error).message}`));
    return fresh;
  }

  /** From now on this person cannot open the support chat from SampBidX. SampConnect's own member list is changed there. */
  async removeFromSupport(tenantId: string, userId: string) {
    const state = await this.state(tenantId);
    if (!state.supportMemberIds.includes(userId)) return false;
    await this.prisma.sampConnectState.update({ where: { tenantId }, data: { supportMemberIds: state.supportMemberIds.filter((id) => id !== userId) } });
    return true;
  }

  /** Writes a line in the support chat as this person. Never holds up or breaks what it reports. */
  sayInSupport(tenantId: string, userId: string, id: string, text: string) {
    void (async () => {
      const r = await this.ready();
      if (!r || !(await this.state(tenantId)).given) return;
      await this.supportChat(tenantId, r);
      await r.partner.postSupport(tenantId, SUPPORT_REF, { clientMessageId: id, externalUserId: userId, text });
    })().catch((e) => this.log.warn(`support chat of ${tenantId}: ${(e as Error).message}`));
  }

  /** The support chats of all clients for one Console Admin: counts and states only. */
  async supportInbox(operatorId: string) {
    const [on, tenants] = await Promise.all([
      this.ready(), this.prisma.tenant.findMany({ where: { status: { notIn: [...CLOSED_STATUSES] } }, select: { id: true, name: true, sampconnect: true }, orderBy: { name: "asc" } }),
    ]);
    const clients = tenants.map(({ id, name, sampconnect: s }) => ({
      id, name, started: !!s?.supportConversationId, unread: Number((s?.supportUnread as Record<string, number> | undefined)?.[operatorId] ?? 0), added: s?.supportMemberIds.length ?? 0,
      state: s?.given === false ? "OFF" : s?.provisionStatus === "MANUAL" ? "OWN" : s?.provisionStatus === "FAILED" ? "FAILED" : "READY", error: s?.provisionStatus === "FAILED" ? s.provisionError : null,
    }));
    return { on: !!on, clients: clients.sort((a, b) => b.unread - a.unread || Number(b.started) - Number(a.started) || a.name.localeCompare(b.name)) };
  }

  /** Signing out of SampBidX ends the SampConnect sessions that were opened from here. Never holds up the sign-out. */
  signOut(u: Pick<AuthUser, "id" | "isPlatform">) {
    void (async () => {
      const userId = u.isPlatform ? `${OPERATOR}${u.id}` : u.id;
      const open: SampConnectLink[] = await this.prisma.sampConnectLink.findMany({ where: { userId, lastLaunchAt: { not: null } } });
      const r = open.length ? await this.ready() : null;
      if (!r) return;
      for (const l of open) {
        await r.partner.signOut(l.tenantId, userId);
        await this.prisma.sampConnectLink.updateMany({ where: { id: l.id, lastLaunchAt: l.lastLaunchAt }, data: { lastLaunchAt: null } });
      }
    })().catch((e) => this.log.warn(`sign-out: ${(e as Error).message}`));
  }

  // ------------------------------------------------------------------ Super Admin: per person or team

  async access(tenantId: string) {
    const [users, links] = await Promise.all([
      this.prisma.user.findMany({ where: { tenantId, status: { not: "ARCHIVED" } }, select: { id: true, name: true, email: true, role: true, status: true, sampconnectOff: true, workspace: { select: { id: true, name: true } } }, orderBy: { name: "asc" } }),
      this.prisma.sampConnectLink.findMany({ where: { tenantId } }),
    ]);
    const by = new Map(links.map((l) => [l.userId, l]));
    return users.map((u) => {
      const l = by.get(u.id);
      return { id: u.id, name: u.name, email: u.email, role: this.people.roleLabel(u.role), active: u.status === "ACTIVE", team: u.workspace, off: u.sampconnectOff, account: !l ? "PENDING" : l.status === "ERROR" ? "FAILED" : l.deactivated ? "OFF" : "READY", error: l?.error ?? null };
    });
  }

  async setAccess(tenantId: string, ids: string[], off: boolean) {
    await this.prisma.user.updateMany({ where: { tenantId, id: { in: ids } }, data: { sampconnectOff: off } });
    const [r, state] = await Promise.all([this.ready(), this.state(tenantId)]);
    if (r && state.given && state.provisionStatus === "READY") await this.syncPeople(tenantId, r, ids).catch((e) => this.problem(state, "PEOPLE", "accounts", (e as Error).message));
    await this.nudge(tenantId);
  }

  // ------------------------------------------------------------------ Console

  /** Counts and errors for the Console. Messages never reach SampBidX, so there are none to show. */
  async overview() {
    const [cfg, tenants, links, offPeople, errors] = await Promise.all([
      this.config(),
      this.prisma.tenant.findMany({ where: { status: { not: "ARCHIVED" } }, select: { id: true, name: true, status: true, sampconnect: true }, orderBy: { name: "asc" } }),
      this.prisma.sampConnectLink.groupBy({ by: ["tenantId", "status", "deactivated"], where: { NOT: { userId: { startsWith: OPERATOR } } }, _count: true }),
      this.prisma.user.count({ where: { sampconnectOff: true, status: "ACTIVE" } }),
      this.prisma.sampConnectLog.findMany({ where: { status: "FAILED" }, orderBy: { createdAt: "desc" }, take: 30 }),
    ]);
    const count = (f: (l: (typeof links)[number]) => boolean) => links.filter(f).reduce((n, l) => n + l._count, 0);
    const clients = tenants.map((t) => {
      const s = t.sampconnect, given = s?.given ?? true, state = s?.provisionStatus ?? "NONE";
      return {
        id: t.id, name: t.name, closed: isClosed(t.status), given, state: !given || isClosed(t.status) ? "OFF" : state === "NONE" ? "PENDING" : state === "FAILED" && s?.provisionError === CONFIRM ? "CONFIRM" : state, error: s?.provisionError ?? s?.lastError ?? null, nextTryAt: s?.provisionStatus === "FAILED" ? s.provisionNextAt : null,
        accounts: count((l) => l.tenantId === t.id && l.status === "LINKED" && !l.deactivated), failed: count((l) => l.tenantId === t.id && l.status === "ERROR"),
      };
    });
    const names = new Map((await this.prisma.tenant.findMany({ where: { id: { in: errors.map((e) => e.tenantId) } }, select: { id: true, name: true } })).map((t) => [t.id, t.name]));
    const n = (state: string) => clients.filter((c) => c.state === state).length;
    return {
      url: cfg?.url ?? null, hasKey: !!cfg?.partnerKeyEnc, enabled: cfg?.enabled ?? true, status: cfg?.status ?? "NOT_CONFIGURED", webOrigin: cfg?.webOrigin ?? null, warning: cfg?.warning ?? null, lastError: cfg?.lastError ?? null, lastTestedAt: cfg?.lastTestedAt ?? null,
      ourOrigin: originOf(process.env.WEB_ORIGIN),
      counts: { clients: { ready: n("READY") + n("MANUAL"), waiting: n("PENDING") + n("CONFIRM"), failed: n("FAILED"), off: n("OFF") }, accounts: { ready: count((l) => l.status === "LINKED" && !l.deactivated), failed: count((l) => l.status === "ERROR"), off: offPeople } },
      clients, errors: errors.map((e) => ({ id: e.id, at: e.createdAt, client: names.get(e.tenantId) ?? null, area: e.area, message: e.message })),
    };
  }
}
