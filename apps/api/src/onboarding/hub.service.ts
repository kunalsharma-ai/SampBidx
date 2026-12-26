import { reasonOf } from "../company/limits";
import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, UnprocessableEntityException } from "@nestjs/common";
import type { OnboardingDelivery, OnboardingIntegration, OnboardingSubmission, Prisma } from "@prisma/client";
import { createHash, randomUUID } from "crypto";
import {
  applyProfileRules, frDocMap, frFormKind, readFrForm, asText, atLeast, levelOfRole, categoryFor, duplicateKeys, duplicateReasons, flattenAnswers, hubField, hubStatusLabel, looksSensitive, mapAnswers, maskValue, OWN_FORM_MAP, readPath, referenceSide, sideKind, toCountryCode, words,
  type AccessLevel, type Answer, type FieldMap, type HubProfile, type MapRules, type OnboardingKind, type ProfileValue,
} from "@sampbidx/core";
import { wasDeleted } from "../records/deleted";
import { formSource } from "../records/removal";
import { PrismaService } from "../common/prisma.service";
import { SubscriptionAccess } from "../subscription/access";
import { decryptBytes, decryptSecret, encryptBytes, encryptSecret } from "../common/crypto";
import { can, type AuthUser } from "../common/context";
import { backgroundJobs } from "../common/jobs";
import { workspaceScope } from "../common/scope";
import { closedTenantIds } from "../common/organisation";
import { CatalogService } from "../common/catalog.service";
import { NotifyService } from "../notifications/notify.service";
import { checkFile } from "./filecheck";
import { fetchJson } from "./safe-fetch";

export const MAX_DOC_BYTES = 15 * 1024 * 1024;
export const MAX_DELIVERY_FILES_BYTES = 75 * 1024 * 1024;
export const MAX_BODY_BYTES = 110 * 1024 * 1024;
const MAX_ATTEMPTS = 10;
const TX = { timeout: 180_000, maxWait: 15_000 };

type Tx = Prisma.TransactionClient;
export type Source = "WEBHOOK" | "PULL" | "IMPORT" | "MANUAL" | "INTERNAL" | "LINK" | "API";
export type StoreState = "STORED" | "UPDATED" | "DUPLICATE";
export interface IncomingFile { field: string | null; name: string; size: number; sha256: string | null; data: Buffer | null }
export interface Prepared { formRef: string | null; submittedAt: Date | null; original: unknown; answers: Answer[]; files: IncomingFile[]; hash: string; isTest: boolean; /** Where the answers and files of a known form belong, unless the connection says otherwise */ map?: FieldMap; docMap?: Record<string, string> }
export interface PullConfig { enabled?: boolean; url?: string; keyHeader?: string; keyEnc?: string; keyLast4?: string; itemsPath?: string; idPath?: string; intervalMinutes?: number; lastRunAt?: string; lastResult?: string }
export interface Duplicate { id: string; reasons: string[] }

export const featureFor = (k: OnboardingKind) => (k === "CLIENT" ? "client_onboarding" : "vendor_onboarding");
const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
export const taxHash = (v?: string) => (v ? sha(`tax:${v.toUpperCase().replace(/\s/g, "")}`) : null);
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const seal = (v: unknown) => encryptSecret(JSON.stringify(v));
export const unseal = <T>(s: string | null | undefined, empty: T): T => (s ? (JSON.parse(decryptSecret(s)) as T) : empty);
const REF_KEYS = ["ref", "reference", "referenceNumber", "reference_number", "submissionId", "submission_id", "id", "uuid", "entryId", "entry_id"];
const TIME_KEYS = ["submittedAt", "submitted_at", "createdAt", "created_at", "timestamp"];
const FILE_KEYS = ["files", "documents", "attachments", "uploads"];
const DATA_KEYS = ["data", "dataBase64", "content", "base64"];
const pick = (o: Record<string, unknown>, keys: string[]) => keys.find((k) => o[k] !== undefined && o[k] !== null && o[k] !== "");
const cleanName = (n: string) => n.replace(/[\\/\0\r\n]/g, "_").trim().slice(0, 200) || "file";

/** Receives, stores and maintains Onboarding Hub records. Every way in (webhook, pull, import, forms, by hand) ends here. */
@Injectable()
export class HubService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("Onboarding");
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  constructor(private prisma: PrismaService, private notify: NotifyService, private catalog: CatalogService, private subscription: SubscriptionAccess) {}

  onModuleInit() { if (backgroundJobs()) this.timer = setInterval(() => { this.tick().catch((e) => this.log.warn(String(e))); }, 60_000); }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  // ---------------------------------------------------------------- access

  side(s: string): OnboardingKind {
    const k = sideKind(s);
    if (!k) throw new NotFoundException("Not found");
    return k;
  }
  need(u: AuthUser, kind: OnboardingKind, level: AccessLevel = "view") {
    if (u.isPlatform) throw new ForbiddenException("Console accounts cannot open client business data");
    if (!can(u, featureFor(kind), level)) throw new ForbiddenException({ message: can(u, featureFor(kind)) ? "Your workspace does not have this level of access to onboarding" : this.lockReason(u, kind), feature: featureFor(kind), needed: level });
  }
  needManage(u: AuthUser, kind: OnboardingKind) {
    this.need(u, kind, "view");
    if (!this.canManage(u, kind)) throw new ForbiddenException("Your workspace cannot manage form connections");
  }
  canManage(u: AuthUser, kind: OnboardingKind) { return can(u, featureFor(kind)) && can(u, "onboarding_connections", "full") && u.level !== "member"; }
  canAdd(u: AuthUser, kind: OnboardingKind) { return can(u, featureFor(kind), "full") && can(u, kind === "CLIENT" ? "clients" : "vendors", "edit"); }
  lockReason(u: AuthUser, kind: OnboardingKind) {
    const a = u.access[featureFor(kind)];
    const what = kind === "CLIENT" ? "New Client Onboarding" : "New Vendor Onboarding";
    if (a?.reason === "Not given to you") return `${what} has not been given to you. Ask your Super Admin.`;
    if (a?.reason?.startsWith("Locked by your")) return `${what} is locked by your organisation.`;
    return `${what} is not approved for your organisation.`;
  }
  /** Super Admins and Admins see the side they were given; Members see what is assigned to them or what they added. */
  /** Records this person may see. Those in the archive are left out unless asked for. */
  where(u: AuthUser, kind: OnboardingKind, archivedToo = false): Prisma.OnboardingSubmissionWhereInput {
    return { tenantId: u.tenantId as string, kind, ...(archivedToo ? {} : { archivedAt: null }), ...(u.level === "member" ? { OR: [{ assigneeId: u.id }, { createdById: u.id }] } : {}) };
  }
  /** `archivedToo` is only for reading: an archived form is restored before anyone changes it. */
  async find(u: AuthUser, kind: OnboardingKind, id: string, archivedToo = false) {
    const s = await this.prisma.onboardingSubmission.findFirst({ where: { AND: [this.where(u, kind, archivedToo), { id }] } });
    if (!s) throw new NotFoundException("Record not found");
    return s;
  }

  /** People of the organisation with at least this access to a side. */
  async people(tenantId: string, kind: OnboardingKind, level: AccessLevel = "edit", feature = featureFor(kind)) {
    const tenant = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, include: { plan: true } });
    const users = await this.prisma.user.findMany({ where: { tenantId, status: "ACTIVE" }, include: { workspace: { select: { name: true, archivedAt: true } } }, orderBy: { name: "asc" } });
    const out = [];
    for (const x of users) {
      if (!atLeast((await this.catalog.accessOf(tenant, x))[feature]?.level ?? "none", level)) continue;
      const team = x.workspace && !x.workspace.archivedAt ? x.workspace.name : null;
      out.push({ id: x.id, name: x.name, workspaceId: team ? x.workspaceId : null, team, level: levelOfRole(x.role ?? "MEMBER") });
    }
    return out;
  }
  /** People this user may assign work to: the teams they look after. */
  async assignable(u: AuthUser, kind: OnboardingKind) {
    const all = await this.people(u.tenantId as string, kind, "edit");
    const ws = await workspaceScope(this.prisma, u);
    return ws === null ? all : all.filter((p) => p.level !== "super" && (p.id === u.id || (!!p.workspaceId && ws.includes(p.workspaceId))));
  }

  // ---------------------------------------------------------------- reading what was sent

  /** Reads a submission from parsed JSON. Throws 422 when it is not one. */
  prepare(kind: OnboardingKind, body: unknown, opts: { provider?: string; idPath?: string } = {}): Prepared {
    if (!isObj(body)) throw new UnprocessableEntityException("The body is not a submission");
    const refKey = pick(body, REF_KEYS);
    const rawRef = opts.idPath ? readPath(body, opts.idPath) : refKey ? body[refKey] : undefined;
    const formRef = ["string", "number"].includes(typeof rawRef) ? String(rawRef).trim().slice(0, 120) || null : null;
    const isTest = body.test === true;
    if (opts.provider === "FR_PORTAL" && !(formRef && isObj(body.company))) throw new UnprocessableEntityException("A portal submission needs ref and company");
    const other = referenceSide(formRef);
    if (other && other !== kind) throw new UnprocessableEntityException(kind === "CLIENT" ? `${formRef} is a vendor reference. Send it to a vendor connection.` : `${formRef} is a client reference. Send it to a client connection.`);
    const timeKey = pick(body, TIME_KEYS);
    const t = timeKey ? new Date(body[timeKey] as string) : null;
    const submittedAt = t && !Number.isNaN(t.getTime()) && t.getFullYear() > 1990 ? t : null;

    const files: IncomingFile[] = [];
    const fileKey = FILE_KEYS.find((k) => Array.isArray(body[k]) && (body[k] as unknown[]).length && (body[k] as unknown[]).every((f) => isObj(f) && typeof (f.name ?? f.fileName ?? f.filename) === "string"));
    if (fileKey) for (const f of (body[fileKey] as Record<string, unknown>[]).slice(0, 200)) {
      const dk = DATA_KEYS.find((k) => typeof f[k] === "string" && f[k]);
      const data = dk ? Buffer.from(String(f[dk]).replace(/^data:[^,]*,/, ""), "base64") : null;
      const field = f.field ?? f.fieldName ?? f.key;
      files.push({ field: typeof field === "string" ? field.slice(0, 120) : null, name: cleanName(String(f.name ?? f.fileName ?? f.filename)), size: data?.length ?? (Number(f.size) || 0), sha256: typeof f.sha256 === "string" ? f.sha256.toLowerCase().slice(0, 64) : null, data: data?.length ? data : null });
    }
    // Pictures drawn into an answer (such as a signature) are kept as documents; the answer names them.
    const strip = (v: unknown, path: string[]): unknown => {
      if (typeof v === "string") {
        const m = v.length > 100 ? /^data:([\w.+-]+\/[\w.+-]+);base64,/.exec(v) : null;
        if (!m) return v;
        const data = Buffer.from(v.slice(m[0].length), "base64");
        const name = `${words(path.filter((p) => !/^\d+$/.test(p)).join(" ")).replace(/ /g, "-") || "file"}.${m[1].split("/")[1].replace("jpeg", "jpg").replace(/[^a-z0-9]/gi, "")}`;
        files.push({ field: path.join(".").slice(0, 120), name, size: data.length, sha256: null, data });
        return `[file: ${name}]`;
      }
      if (Array.isArray(v)) return v.map((x, i) => strip(x, [...path, String(i)]));
      if (isObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, strip(x, [...path, k])]));
      return v;
    };
    const { [fileKey ?? "\0"]: _files, ...rest } = body;
    const original = strip(rest, []) as Record<string, unknown>;
    const { [refKey ?? "\0"]: _ref, [timeKey ?? "\0"]: _time, test: _test, ...answersIn } = original;
    // Repeats are recognised by what was sent, so a better reading of the forms never makes an old submission look changed
    const sent = flattenAnswers(answersIn);
    const known = frFormKind(original) === kind ? readFrForm(kind, answersIn as Record<string, unknown>) : null, answers = known?.answers ?? sent;
    if (!answers.length) throw new UnprocessableEntityException("The body has no answers");
    const hash = sha(JSON.stringify([sent.map((a) => [a.path, a.value]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))), files.map((f) => [f.field, f.name, f.data ? sha(f.data) : f.sha256 ?? f.size])]));
    if (fileKey) original[fileKey] = files.map((f) => ({ field: f.field, name: f.name, size: f.size, sha256: f.sha256 }));
    return { formRef, submittedAt, original, answers, files, hash, isTest, ...(known ? { map: known.map, docMap: frDocMap(files.map((f) => f.field)) } : {}) };
  }

  // ---------------------------------------------------------------- profile

  /** Sensitive profile fields. Records from before the Hub used the form's own field names. */
  secrets(s: Pick<OnboardingSubmission, "sensitiveEnc">): Record<string, string> {
    return Object.fromEntries(Object.entries(unseal<Record<string, string>>(s.sensitiveEnc, {})).map(([k, v]) => [hubField(k) ? k : OWN_FORM_MAP[k] ?? k, v]));
  }
  fullProfile(s: Pick<OnboardingSubmission, "sensitiveEnc" | "profile">): HubProfile { return { ...(s.profile as HubProfile), ...this.secrets(s) }; }

  /** Columns derived from a profile. Sensitive fields go into the encrypted part only. */
  columns(profile: HubProfile, formRef: string | null) {
    const open: HubProfile = {}, secret: Record<string, string> = {};
    for (const [k, v] of Object.entries(profile)) if (Array.isArray(v) ? v.length : v) { if (hubField(k)?.sensitive) secret[k] = asText(v); else open[k] = v; }
    const c = asText(profile.country);
    const services = profile.servicesRequired ?? profile.servicesOffered;
    const tax = [taxHash(secret.taxNumber), taxHash(secret.pan)].filter(Boolean) as string[];
    return {
      profile: open as object, sensitiveEnc: Object.keys(secret).length ? seal(secret) : null,
      name: asText(profile.companyName).slice(0, 300) || asText(profile.registeredName).slice(0, 300) || asText(profile.contactName).slice(0, 300) || formRef || "Unnamed",
      contactName: asText(profile.contactName).slice(0, 300) || null, email: asText(profile.email).slice(0, 300) || null, country: c ? toCountryCode(c) ?? c.slice(0, 80) : null,
      services: (Array.isArray(services) ? services : []).slice(0, 100), dupKeys: [...duplicateKeys(profile, formRef), ...tax.map((h) => `tax:${h}`)],
    };
  }

  async nextNumber(tx: Tx, tenantId: string, kind: OnboardingKind) {
    const name = `onboarding_hub:${kind}`;
    const c = await tx.counter.upsert({ where: { tenantId_name: { tenantId, name } }, create: { tenantId, name, value: 1 }, update: { value: { increment: 1 } } });
    return `${kind === "CLIENT" ? "ONB" : "VEN"}-${String(c.value).padStart(6, "0")}`;
  }

  act(tx: Tx, s: { id: string; tenantId: string; kind: string }, action: string, o: { field?: string; from?: string | null; to?: string | null; note?: string | null; actorId?: string | null } = {}) {
    return tx.onboardingActivity.create({ data: { tenantId: s.tenantId, formKind: s.kind, submissionId: s.id, action, field: o.field, from: o.from?.slice(0, 2000), to: o.to?.slice(0, 2000), note: o.note?.slice(0, 2000), actorId: o.actorId ?? null } });
  }

  // ---------------------------------------------------------------- storing

  /** Stores a submission once. The same content again is a duplicate; changed content updates the record but keeps a person's edits. */
  async store(tenantId: string, kind: OnboardingKind, p: Prepared, o: { source: Source; integration?: Pick<OnboardingIntegration, "id" | "fieldMap" | "autoMap" | "docMap" | "fieldRules"> | null; fieldMap?: FieldMap; auto?: boolean; actorId?: string | null; assigneeId?: string | null }): Promise<{ state: StoreState; submission: OnboardingSubmission }> {
    const read = mapAnswers(kind, p.answers, { ...p.map, ...(o.fieldMap ?? ((o.integration?.fieldMap ?? {}) as FieldMap)) }, o.auto ?? o.integration?.autoMap ?? true);
    const { profile, problems } = applyProfileRules(read.profile, (o.integration?.fieldRules ?? {}) as MapRules), mapped = { ...read, profile };
    const docMap = { ...p.docMap, ...((o.integration?.docMap ?? {}) as Record<string, string>) };
    const r = await this.prisma.$transaction(async (tx) => {
      // One at a time per form reference (or per content where the form has none), so repeats sent together cannot both be new.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${tenantId}:${kind}:${p.formRef ?? p.hash}`}, 0))`;
      const old = await tx.onboardingSubmission.findFirst({ where: p.formRef ? { tenantId, kind, formRef: p.formRef } : { tenantId, kind, formRef: null, contentHash: p.hash } });
      if (old && old.contentHash === p.hash) return { state: "DUPLICATE" as const, submission: old };
      if (old) {
        const now = this.fullProfile(old), before = unseal<HubProfile>(old.formProfileEnc, {});
        const edited = old.edited as Record<string, unknown>;
        const next: HubProfile = { ...mapped.profile };
        for (const k of Object.keys(edited)) { if (now[k] === undefined) delete next[k]; else next[k] = now[k]; }
        const changed = Object.keys({ ...before, ...mapped.profile }).filter((k) => asText(before[k]) !== asText(mapped.profile[k]));
        const s = await tx.onboardingSubmission.update({ where: { id: old.id }, data: { ...this.columns(next, p.formRef), formProfileEnc: seal(mapped.profile), originalEnc: seal(p.original), extraEnc: seal(mapped.extra), contentHash: p.hash, submittedAt: p.submittedAt ?? old.submittedAt, unread: true } });
        await this.act(tx, s, "updated_by_form", { note: changed.length ? `Changed: ${changed.map((k) => hubField(k)?.label ?? k).join(", ")}${changed.some((k) => k in edited) ? ". Fields edited here were kept." : ""}` : "Other answers or files changed" });
        await this.addFiles(tx, s, p.files, docMap);
      if (problems.length) await this.act(tx, s, "mapping_warning", { note: problems.map((x) => x.message).join(". ") });
        await this.refreshDuplicates(tx, s);
        return { state: "UPDATED" as const, submission: s };
      }
      const s = await tx.onboardingSubmission.create({ data: {
        tenantId, kind, ref: await this.nextNumber(tx, tenantId, kind), formRef: p.formRef, status: "NEW", source: o.source, integrationId: o.integration?.id, unread: true,
        ...this.columns(mapped.profile, p.formRef), formProfileEnc: o.source === "MANUAL" ? null : seal(mapped.profile), originalEnc: seal(p.original), extraEnc: seal(mapped.extra), contentHash: p.hash,
        submittedAt: p.submittedAt ?? new Date(), createdById: o.actorId, assigneeId: o.assigneeId,
      } });
      await this.act(tx, s, "received", { to: o.source, actorId: o.actorId });
      await this.addFiles(tx, s, p.files, docMap);
      if (problems.length) await this.act(tx, s, "mapping_warning", { note: problems.map((x) => x.message).join(". ") });
      await this.refreshDuplicates(tx, s);
      return { state: "STORED" as const, submission: s };
    }, TX);
    if (r.state !== "DUPLICATE") await this.announce(r.submission, r.state === "UPDATED").catch((e) => this.log.warn(String(e)));
    return r;
  }

  /** Puts a submitted record of SampBidX's own form into the Hub. */
  async fromOwnForm(tx: Tx, s: OnboardingSubmission, docs: Record<string, string[]>, actorId: string | null) {
    const { _taxHashes, _documents, ...open } = s.data as Record<string, unknown>;
    const all = { ...open, ...unseal<Record<string, string>>(s.sensitiveEnc, {}) };
    const mapped = mapAnswers(s.kind as OnboardingKind, flattenAnswers(all), OWN_FORM_MAP, false);
    const up = await tx.onboardingSubmission.update({ where: { id: s.id }, data: { ...this.columns(mapped.profile, null), formProfileEnc: seal(mapped.profile), originalEnc: seal(all), extraEnc: seal(mapped.extra), status: "NEW", unread: true, submittedAt: new Date(), receivedAt: new Date() } });
    await this.act(tx, up, "received", { to: s.source, actorId });
    const ids = Object.values(docs).flat();
    const files = new Map((ids.length ? await tx.attachment.findMany({ where: { id: { in: ids } } }) : []).map((f) => [f.id, f]));
    for (const [field, list] of Object.entries(docs)) for (const id of list) {
      const f = files.get(id);
      if (!f) continue;
      const data = Buffer.from(f.data), c = checkFile(f.name, data);
      if (!c.ok) throw new BadRequestException(`${f.name}: ${c.why}`);
      await tx.onboardingDocument.create({ data: { tenantId: s.tenantId, kind: s.kind, submissionId: s.id, attachmentId: id, category: categoryFor(field, f.name), name: f.name, mime: c.type.mime, size: f.size, sha256: sha(data), fieldName: field, versionGroup: randomUUID() } });
    }
    await this.refreshDuplicates(tx, up);
    return up;
  }

  /** Adds files that came with a submission. A changed file for the same upload field becomes a new version. */
  async addFiles(tx: Tx, s: OnboardingSubmission, files: IncomingFile[], docMap: Record<string, string>) {
    let total = 0;
    for (const f of files) {
      const current = await tx.onboardingDocument.findMany({ where: { submissionId: s.id, current: true, addedById: null, fieldName: f.field } });
      const sum = f.data ? sha(f.data) : f.sha256;
      if (current.some((d) => d.name === f.name && (sum ? d.sha256 === sum : d.size === f.size) && (!d.missing || !f.data))) continue;
      const same = current.find((d) => d.name === f.name) ?? (current.length === 1 && files.filter((x) => x.field === f.field).length === 1 ? current[0] : undefined);
      let why: string | null = f.data ? null : "The form did not send this file";
      let mime: string | null = null;
      if (f.data) {
        total += f.data.length;
        if (f.data.length > MAX_DOC_BYTES) why = "Larger than 15 MB";
        else if (total > MAX_DELIVERY_FILES_BYTES) why = "The files of one submission can be 75 MB together";
        else if (f.sha256 && f.sha256 !== sum) why = "The file arrived damaged (its checksum does not match)";
        else { const c = checkFile(f.name, f.data); if (c.ok) mime = c.type.mime; else why = `Refused: ${c.why}`; }
      }
      const att = why ? null : await tx.attachment.create({ data: { tenantId: s.tenantId, ownerId: "onboarding", scope: "onboarding_hub", name: f.name, mime: mime as string, size: (f.data as Buffer).length, data: new Uint8Array(f.data as Buffer) }, select: { id: true } });
      if (same) await tx.onboardingDocument.update({ where: { id: same.id }, data: { current: false } });
      const d = await tx.onboardingDocument.create({ data: {
        tenantId: s.tenantId, kind: s.kind, submissionId: s.id, attachmentId: att?.id, category: same?.category ?? categoryFor(f.field, f.name, docMap), name: f.name, mime, size: f.size, sha256: sum, fieldName: f.field,
        versionGroup: same?.versionGroup ?? randomUUID(), version: (same?.version ?? 0) + 1, missing: !!why, missingWhy: why,
      } });
      await this.act(tx, s, why ? "document_missing" : same ? "document_replaced" : "document_added", { to: d.name, note: why });
    }
  }

  /** Looks for other records of the same organisation and side with shared keys, and flags both. Never merges. */
  async refreshDuplicates(tx: Tx, s: OnboardingSubmission) {
    const before = ((s.duplicates ?? []) as unknown as Duplicate[]).map((d) => d.id);
    const others = await tx.onboardingSubmission.findMany({ where: { tenantId: s.tenantId, kind: s.kind, id: { not: s.id }, OR: [{ dupKeys: { hasSome: s.dupKeys }, mergedIntoId: null, status: { not: "DRAFT" } }, { id: { in: before } }] }, select: { id: true, dupKeys: true, duplicates: true, mergedIntoId: true }, take: 50 });
    const mine: Duplicate[] = [];
    for (const o of others) {
      const reasons = s.mergedIntoId || o.mergedIntoId ? [] : duplicateReasons(s.dupKeys, o.dupKeys);
      const theirs = (o.duplicates as unknown as Duplicate[]).filter((d) => d.id !== s.id);
      if (reasons.length) { mine.push({ id: o.id, reasons }); theirs.push({ id: s.id, reasons }); }
      if (JSON.stringify(theirs) !== JSON.stringify(o.duplicates)) await tx.onboardingSubmission.update({ where: { id: o.id }, data: { duplicates: theirs as unknown as Prisma.InputJsonValue } });
    }
    if (mine.length || before.length) await tx.onboardingSubmission.update({ where: { id: s.id }, data: { duplicates: mine as unknown as Prisma.InputJsonValue } });
    return mine;
  }

  async announce(s: OnboardingSubmission, again: boolean) {
    const kind = s.kind as OnboardingKind;
    // Members hear about submissions once they are assigned, because they cannot open the others.
    const who = (await this.people(s.tenantId, kind, "edit")).filter((p) => p.level !== "member" || p.id === s.assigneeId).map((p) => p.id);
    await this.notify.send(who.filter((id) => id !== s.createdById), { category: kind === "CLIENT" ? "client_onboarding" : "vendor_onboarding", type: again ? "onboarding.updated" : kind === "CLIENT" ? "onboarding.client" : "onboarding.vendor", params: { name: s.name, ref: s.ref }, link: this.link(s), tenantId: s.tenantId });
  }
  link(s: { kind: string; id: string }) { return `/onboarding/${s.kind === "CLIENT" ? "clients" : "vendors"}/${s.id}`; }

  // ---------------------------------------------------------------- deliveries

  async createDelivery(i: { tenantId: string; kind: string; id?: string | null }, via: string, body: Buffer | null, o: Partial<Prisma.OnboardingDeliveryUncheckedCreateInput> = {}) {
    // Picked up by the retry job if the process stops before the submission is stored
    return this.prisma.onboardingDelivery.create({ data: { tenantId: i.tenantId, kind: i.kind, integrationId: i.id ?? null, via, bytes: body?.length ?? 0, payloadEnc: body ? new Uint8Array(encryptBytes(body)) : null, nextAttemptAt: body ? new Date(Date.now() + 10 * 60_000) : null, ...o } });
  }

  async finish(d: OnboardingDelivery, data: Prisma.OnboardingDeliveryUncheckedUpdateInput) {
    const up = await this.prisma.onboardingDelivery.update({ where: { id: d.id }, data: { ...data, ...(data.state === "FAILED" ? {} : { payloadEnc: null, nextAttemptAt: null }) }, omit: { payloadEnc: true } });
    if (d.integrationId) {
      const good = ["STORED", "UPDATED", "DUPLICATE"].includes(up.state), bad = ["FAILED", "REJECTED"].includes(up.state);
      // Anybody can send something to a form address, so a refusal there does not mean that the connection has a problem
      if (up.via === "browser" && up.state === "REJECTED") await this.prisma.onboardingIntegration.update({ where: { id: d.integrationId }, data: { lastError: up.error, failedCount: { increment: 1 } } });
      else if (good || bad) await this.prisma.onboardingIntegration.update({ where: { id: d.integrationId }, data: good ? { lastSuccessAt: new Date(), receivedCount: { increment: 1 } } : { lastFailureAt: new Date(), lastError: up.error, failedCount: { increment: 1 } } });
    }
    return up;
  }

  /** Remembers every answer path and upload field a connection has sent, for its mapping pages. */
  async remember(integrationId: string, p: Prepared) {
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM "OnboardingIntegration" WHERE id = ${integrationId} FOR UPDATE`;
      const i = await tx.onboardingIntegration.findUniqueOrThrow({ where: { id: integrationId }, select: { seenPaths: true, seenFileFields: true } });
      const seen = new Map((i.seenPaths as unknown as { path: string; label: string; count: number; lastSeenAt: string }[]).map((x) => [x.path, x]));
      const now = new Date().toISOString();
      for (const a of p.answers) if (seen.has(a.path) || seen.size < 500) seen.set(a.path, { path: a.path, label: a.label.slice(0, 200), count: (seen.get(a.path)?.count ?? 0) + 1, lastSeenAt: now });
      const fields = [...new Set([...i.seenFileFields, ...(p.files.map((f) => f.field).filter(Boolean) as string[])])].slice(0, 200);
      await tx.onboardingIntegration.update({ where: { id: integrationId }, data: { seenPaths: [...seen.values()] as unknown as Prisma.InputJsonValue, seenFileFields: fields } });
    });
  }

  /** Validates and stores one delivery that is already written down. Never throws: the outcome is on the delivery. */
  async process(d: OnboardingDelivery, body: unknown, i: OnboardingIntegration | null, source: Source, idPath?: string) {
    const kind = d.kind as OnboardingKind;
    let p: Prepared;
    try { p = this.prepare(kind, body, { provider: i?.provider, idPath }); }
    catch (e) {
      return { delivery: await this.finish(d, { state: "REJECTED", httpStatus: 422, error: message(e), attempts: { increment: 1 } }), submission: null };
    }
    const base = { formRef: p.formRef, fileCount: p.files.length, attempts: { increment: 1 } };
    try {
      if (i) await this.remember(i.id, p);
      if (p.isTest) return { delivery: await this.finish(d, { ...base, state: "TEST", httpStatus: 200, error: null }), submission: null };
      // A form somebody deleted for good does not come back by itself. Importing the file again by hand still works.
      if (source !== "IMPORT" && (await wasDeleted(this.prisma, d.tenantId, formSource(kind), p.formRef ?? p.hash, kind === "VENDOR" ? "vendor_onboarding" : "client_onboarding"))) return { delivery: await this.finish(d, { ...base, state: "DUPLICATE", httpStatus: 200, error: "This form was deleted in SampBidx" }), submission: null };
      const r = await this.store(d.tenantId, kind, p, { source, integration: i });
      return { delivery: await this.finish(d, { ...base, state: r.state, httpStatus: r.state === "STORED" ? 201 : 200, submissionId: r.submission.id, error: null }), submission: r.submission };
    } catch (e) {
      this.log.warn(`Delivery ${d.id} could not be stored: ${message(e)}`);
      const n = d.attempts + 1;
      const delivery = await this.finish(d, { ...base, state: "FAILED", httpStatus: 202, error: message(e), nextAttemptAt: n < MAX_ATTEMPTS ? new Date(Date.now() + Math.min(2 ** n, 360) * 60_000) : null });
      if (n === 1) await this.notifyManagers(d, i, message(e));
      return { delivery, submission: null };
    }
  }

  private async notifyManagers(d: { tenantId: string; kind: string }, i: { name: string } | null, error: string) {
    const kind = d.kind as OnboardingKind;
    const side = new Set((await this.people(d.tenantId, kind, "view")).map((p) => p.id));
    const who = (await this.people(d.tenantId, kind, "full", "onboarding_connections")).filter((p) => side.has(p.id) && p.level !== "member").map((p) => p.id);
    await this.notify.send(who, { category: "integration_failure", type: "onboarding.delivery_failed", params: { name: i?.name ?? "Onboarding form", error: error.slice(0, 200) }, link: `/onboarding/${kind === "CLIENT" ? "clients" : "vendors"}/logs`, tenantId: d.tenantId }).catch((e) => this.log.warn(String(e)));
  }

  /** Tries a failed delivery again from its encrypted copy. */
  async retry(id: string) {
    // Whoever moves nextAttemptAt first does the work, so two runs cannot store it twice at once.
    const claim = await this.prisma.onboardingDelivery.updateMany({ where: { id, state: { in: ["FAILED", "RECEIVED"] }, payloadEnc: { not: null } }, data: { state: "RECEIVED", nextAttemptAt: new Date(Date.now() + 10 * 60_000) } });
    if (!claim.count) throw new ConflictException("Only failed deliveries that still have their content can be tried again");
    const d = await this.prisma.onboardingDelivery.findUniqueOrThrow({ where: { id } });
    const i = d.integrationId ? await this.prisma.onboardingIntegration.findUnique({ where: { id: d.integrationId } }) : null;
    let body: unknown = null;
    try { body = JSON.parse(decryptBytes(Buffer.from(d.payloadEnc as Uint8Array)).toString("utf8")); } catch { /* reported as not a submission */ }
    const source: Source = d.via === "pull" ? "PULL" : d.via === "import" ? "IMPORT" : "WEBHOOK";
    return this.process(d, body, i, source, d.via === "pull" ? (i?.pull as PullConfig | undefined)?.idPath : undefined);
  }

  // ---------------------------------------------------------------- lists of submissions: pull and import

  items(json: unknown, path?: string): unknown[] {
    const v = path ? readPath(json, path) : json;
    if (Array.isArray(v)) return v;
    if (!path && isObj(v)) {
      const k = ["submissions", "items", "data", "records", "entries", "results"].find((x) => Array.isArray(v[x]));
      return k ? (v[k] as unknown[]) : [v];
    }
    throw new UnprocessableEntityException(path ? `No list found at "${path}"` : "The file is not a list of submissions");
  }

  async storeMany(target: { tenantId: string; kind: OnboardingKind }, i: OnboardingIntegration | null, list: unknown[], via: "pull" | "import", idPath?: string) {
    const out = { total: list.length, added: 0, updated: 0, duplicates: 0, rejected: 0, failed: 0, errors: [] as string[] };
    for (const item of list) {
      try {
        // Items already stored are not written to the log again on every pull
        const p = this.prepare(target.kind, item, { provider: i?.provider, idPath });
        if (await this.prisma.onboardingSubmission.findFirst({ where: { tenantId: target.tenantId, kind: target.kind, contentHash: p.hash, formRef: p.formRef }, select: { id: true } })) { out.duplicates++; continue; }
        if (via === "pull" && (await wasDeleted(this.prisma, target.tenantId, formSource(target.kind), p.formRef ?? p.hash, target.kind === "VENDOR" ? "vendor_onboarding" : "client_onboarding"))) { out.duplicates++; continue; }
      } catch { if (via === "pull") { out.rejected++; continue; } }
      const d = await this.createDelivery({ ...target, id: i?.id }, via, Buffer.from(JSON.stringify(item) ?? "null"));
      const r = (await this.process(d, item, i, via === "pull" ? "PULL" : "IMPORT", idPath)).delivery;
      if (r.state === "STORED") out.added++; else if (r.state === "UPDATED") out.updated++; else if (r.state === "DUPLICATE") out.duplicates++; else if (r.state === "FAILED") out.failed++; else if (r.state === "REJECTED") out.rejected++;
      if (r.error && out.errors.length < 10) out.errors.push(`${r.formRef ?? "Item"}: ${r.error}`);
    }
    return out;
  }

  async pull(i: OnboardingIntegration) {
    const cfg = i.pull as PullConfig;
    if (!cfg.url) throw new BadRequestException("Enter the address to read first");
    const save = (c: Partial<PullConfig>, extra: Prisma.OnboardingIntegrationUpdateInput = {}) => this.prisma.onboardingIntegration.update({ where: { id: i.id }, data: { pull: { ...cfg, ...c } as object, ...extra } });
    const lastRunAt = new Date().toISOString();
    await save({ lastRunAt });
    try {
      const json = await fetchJson(cfg.url, cfg.keyHeader && cfg.keyEnc ? { [cfg.keyHeader]: decryptSecret(cfg.keyEnc) } : {}, MAX_BODY_BYTES);
      const r = await this.storeMany({ tenantId: i.tenantId, kind: i.kind as OnboardingKind }, i, this.items(json, cfg.itemsPath).slice(0, 5000), "pull", cfg.idPath);
      await save({ lastRunAt, lastResult: `${r.total} read: ${r.added} new, ${r.updated} updated, ${r.duplicates} already stored${r.rejected ? `, ${r.rejected} not accepted` : ""}${r.failed ? `, ${r.failed} failed` : ""}` }, { lastSuccessAt: new Date() });
      return r;
    } catch (e) {
      const error = message(e);
      await save({ lastRunAt, lastResult: `Failed: ${error}` }, { lastFailureAt: new Date(), lastError: error });
      if (!cfg.lastResult?.startsWith("Failed")) await this.notifyManagers(i, i, error);
      throw e instanceof HttpException ? e : new BadRequestException(error);
    }
  }

  // ---------------------------------------------------------------- background work

  /** Sides switched off by the Console, or organisations that are not active, are left alone. */
  private async sideActive(tenantId: string, kind: string) {
    const t = await this.prisma.tenant.findUnique({ where: { id: tenantId }, include: { plan: true } });
    const f = await this.prisma.feature.findUnique({ where: { key: featureFor(kind as OnboardingKind) } });
    return !!t && ["ACTIVE", "TRIAL"].includes(t.status) && !(t.validUntil && t.validUntil < new Date() && (await this.subscription.locked(t))) && !!f && f.enabled && !f.locked && !f.deletedAt && [...(t.plan?.features ?? []), ...t.extraFeatures].includes(f.key) && !t.removedFeatures.includes(f.key);
  }
  approved(i: { tenantId: string; kind: string }) { return this.sideActive(i.tenantId, i.kind); }

  async tick(now = new Date()) {
    if (this.running) return;
    this.running = true;
    try {
      const due = await this.prisma.onboardingDelivery.findMany({ where: { tenantId: { notIn: await closedTenantIds(this.prisma) }, state: { in: ["FAILED", "RECEIVED"] }, nextAttemptAt: { lte: now }, payloadEnc: { not: null } }, select: { id: true }, orderBy: { receivedAt: "asc" }, take: 20 });
      for (const d of due) await this.retry(d.id).catch((e) => this.log.warn(String(e)));
      for (const i of await this.prisma.onboardingIntegration.findMany({ where: { enabled: true, deletedAt: null, pull: { path: ["enabled"], equals: true } } })) {
        const c = i.pull as PullConfig;
        if (c.lastRunAt && new Date(c.lastRunAt).getTime() + (c.intervalMinutes ?? 60) * 60_000 > now.getTime()) continue;
        if (await this.sideActive(i.tenantId, i.kind)) await this.pull(i).catch(() => undefined);
      }
      const late = await this.prisma.onboardingSubmission.findMany({ where: { tenantId: { notIn: await closedTenantIds(this.prisma) }, followUpAt: { lte: now }, followUpNotifiedAt: null, mergedIntoId: null, archivedAt: null, status: { notIn: ["DRAFT", "ADDED", "REJECTED", "DUPLICATE"] } }, take: 200 });
      for (const s of late) {
        await this.prisma.onboardingSubmission.update({ where: { id: s.id }, data: { followUpNotifiedAt: now } });
        if (!(await this.sideActive(s.tenantId, s.kind))) continue;
        const who = s.assigneeId ? [s.assigneeId] : (await this.people(s.tenantId, s.kind as OnboardingKind, "edit")).filter((p) => p.level !== "member").map((p) => p.id);
        await this.notify.send(who, { category: s.kind === "CLIENT" ? "client_onboarding" : "vendor_onboarding", type: "onboarding.followup", params: { ref: s.ref, name: s.name }, link: this.link(s), tenantId: s.tenantId });
      }
    } finally { this.running = false; }
  }

  // ---------------------------------------------------------------- showing answers

  /** Masks tax and bank answers for people who may not see them. */
  showAnswers(kind: OnboardingKind, list: Answer[], reveal: boolean, used: Record<string, string> = {}) {
    return list.map((a) => {
      const sensitive = !!hubField(used[a.path] ?? "")?.sensitive || looksSensitive(a.path, a.label);
      return { ...a, sensitive, value: sensitive && !reveal ? maskValue(asText(a.value)) : a.value };
    });
  }
  original(s: OnboardingSubmission): Answer[] {
    if (s.originalEnc) return flattenAnswers(unseal<unknown>(s.originalEnc, {}));
    const { _taxHashes, _documents, ...open } = s.data as Record<string, unknown>;
    return flattenAnswers({ ...open, ...unseal<Record<string, string>>(s.sensitiveEnc, {}) });
  }
  extra(s: OnboardingSubmission): Answer[] {
    if (s.extraEnc) return unseal<Answer[]>(s.extraEnc, []);
    return s.originalEnc ? [] : this.original(s).filter((a) => !OWN_FORM_MAP[a.path]);
  }
  statusLabel(s: { status: string; kind: string }) { return hubStatusLabel(s.status, s.kind as OnboardingKind); }
  maskField(key: string, v: ProfileValue | undefined, reveal: boolean) { return v !== undefined && hubField(key)?.sensitive && !reveal ? maskValue(asText(v)) : v; }
}

export function message(e: unknown): string {
  if (e instanceof HttpException) { const r = e.getResponse() as { message?: unknown } | string; return String(typeof r === "string" ? r : r.message ?? e.message).slice(0, 500); }
  return reasonOf(e).replace(/\s+/g, " ").slice(0, 500);
}
