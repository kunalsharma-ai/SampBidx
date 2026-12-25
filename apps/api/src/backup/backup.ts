import { backgroundJobs } from "../common/jobs";
import { BadRequestException, Body, Controller, Get, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Param, Post, Put } from "@nestjs/common";
import { spawn } from "child_process";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, promises as fs, statSync } from "fs";
import { join } from "path";
import { pipeline } from "stream/promises";
import { Transform } from "stream";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, Platform } from "../common/decorators";
import type { AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { backupKey } from "../common/crypto";

export interface BackupSettings { enabled: boolean; hourUtc: number; retentionDays: number; keepAtLeast: number }
export const DEFAULT_BACKUP: BackupSettings = { enabled: false, hourUtc: 2, retentionDays: 30, keepAtLeast: 3 };
const MAGIC = Buffer.from("SBXBAK1\n");

export const backupDir = () => process.env.BACKUP_DIR || join(process.cwd(), "backups");
/** pg_dump / pg_restore reject Prisma's ?schema= parameter, so pass a clean connection URI. */
export const pgUrl = (url = process.env.DATABASE_URL ?? "") => { const u = new URL(url); u.search = ""; return u.toString(); };

function run(cmd: string, args: string[], opts: { stdin?: NodeJS.ReadableStream; capture?: boolean } = {}) {
  return new Promise<{ code: number; out: string; err: string; child: ReturnType<typeof spawn> }>((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: [opts.stdin ? "pipe" : "ignore", "pipe", "pipe"] });
    let out = "", err = "";
    if (opts.capture) child.stdout!.on("data", (d) => (out += d));
    child.stderr!.on("data", (d) => (err += d));
    child.on("error", (e) => reject((e as NodeJS.ErrnoException).code === "ENOENT" ? new Error(`${cmd} is not installed on the server`) : e));
    child.on("close", (code) => resolve({ code: code ?? 1, out, err, child }));
    // pg_restore --list stops reading after the table of contents. Its exit code says how it went, so the broken pipe is no error.
    child.stdin?.on("error", () => undefined);
    if (opts.stdin) opts.stdin.pipe(child.stdin!);
  });
}

/** Encrypts a stream as MAGIC | iv(12) | ciphertext | tag(16) with AES-256-GCM. */
function encryptor() {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", backupKey(), iv);
  let started = false;
  return new Transform({
    transform(chunk, _e, cb) { if (!started) { started = true; this.push(Buffer.concat([MAGIC, iv])); } cb(null, c.update(chunk)); },
    flush(cb) { if (!started) this.push(Buffer.concat([MAGIC, iv])); this.push(c.final()); this.push(c.getAuthTag()); cb(); },
  });
}

/** Decrypts a backup file into a stream. The tag is checked at the end; a tampered file throws. */
export async function decryptFile(path: string) {
  const size = statSync(path).size;
  const fh = await fs.open(path, "r");
  const head = Buffer.alloc(MAGIC.length + 12), tag = Buffer.alloc(16);
  await fh.read(head, 0, head.length, 0); await fh.read(tag, 0, 16, size - 16); await fh.close();
  if (!head.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("Not a SampBidX backup file");
  const d = createDecipheriv("aes-256-gcm", backupKey(), head.subarray(MAGIC.length));
  d.setAuthTag(tag);
  return createReadStream(path, { start: head.length, end: size - 17 }).pipe(d);
}

export async function fileSha256(path: string) {
  const h = createHash("sha256");
  await pipeline(createReadStream(path), h);
  return h.digest("hex");
}

@Injectable()
export class BackupService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("Backup");
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  onModuleInit() {
    if (!backgroundJobs()) return;
    this.timer = setInterval(() => this.tick().catch((e) => this.log.warn(String(e))), 10 * 60_000);
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  async settings(): Promise<BackupSettings> {
    const s = await this.prisma.systemState.findUniqueOrThrow({ where: { id: 1 } });
    return { ...DEFAULT_BACKUP, ...((s.settings as { backup?: Partial<BackupSettings> }).backup ?? {}) };
  }

  /** Daily scheduled backup at the configured UTC hour, then retention clean-up. */
  async tick(now = new Date()) {
    const s = await this.settings();
    if (!s.enabled || now.getUTCHours() !== s.hourUtc) return;
    const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    if (await this.prisma.backupRun.findFirst({ where: { kind: "SCHEDULED", startedAt: { gte: today } } })) return;
    const r = await this.create("SCHEDULED", null);
    if (r.status === "OK") await this.verify(r.id).catch(() => undefined);
    await this.prune(s);
  }

  async create(kind: "SCHEDULED" | "MANUAL", userId: string | null) {
    if (this.running) throw new BadRequestException("A backup is already running");
    this.running = true;
    const dir = backupDir();
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const row = await this.prisma.backupRun.create({ data: { kind, startedById: userId } });
    const fileName = `sampbidx-${new Date().toISOString().replace(/[:.]/g, "-")}.sbxbak`;
    const path = join(dir, fileName);
    try {
      const child = spawn("pg_dump", ["--format=custom", "--no-owner", "--no-privileges", `--dbname=${pgUrl()}`], { stdio: ["ignore", "pipe", "pipe"] });
      let err = "";
      child.stderr.on("data", (d) => (err += d));
      const exited = new Promise<number>((res, rej) => { child.on("error", (e) => rej((e as NodeJS.ErrnoException).code === "ENOENT" ? new Error("pg_dump is not installed on the server") : e)); child.on("close", (c) => res(c ?? 1)); });
      await pipeline(child.stdout, encryptor(), createWriteStream(path, { mode: 0o600 }));
      const code = await exited;
      if (code !== 0) throw new Error(`pg_dump failed: ${err.trim().split("\n").pop()}`);
      const stats = await this.prisma.$queryRaw<{ tables: bigint; rows: bigint }[]>`SELECT count(*)::bigint AS tables, coalesce(sum(n_live_tup),0)::bigint AS rows FROM pg_stat_user_tables`;
      const done = await this.prisma.backupRun.update({ where: { id: row.id }, data: { status: "OK", fileName, sizeBytes: BigInt(statSync(path).size), sha256: await fileSha256(path), tables: Number(stats[0]?.tables ?? 0), rows: Number(stats[0]?.rows ?? 0), finishedAt: new Date() } });
      await this.audit.log(null, "backup.created", { entityType: "BackupRun", entityId: row.id, details: { kind, fileName } });
      return done;
    } catch (e) {
      await fs.rm(path, { force: true });
      const failed = await this.prisma.backupRun.update({ where: { id: row.id }, data: { status: "FAILED", error: String((e as Error).message).slice(0, 500), finishedAt: new Date() } });
      await this.audit.log(null, "backup.failed", { entityType: "BackupRun", entityId: row.id, details: { error: failed.error } });
      return failed;
    } finally { this.running = false; }
  }

  /** Integrity check: file hash unchanged, decryption tag valid, and pg_restore can read the archive's table of contents. */
  async verify(id: string) {
    const r = await this.prisma.backupRun.findUnique({ where: { id } });
    if (!r || r.status !== "OK" || !r.fileName || r.deletedAt) throw new NotFoundException("Backup not found");
    const path = join(backupDir(), r.fileName);
    let ok = false, note = "";
    try {
      if (!existsSync(path)) throw new Error("The backup file is missing from the backup folder");
      if ((await fileSha256(path)) !== r.sha256) throw new Error("The file has changed since it was written (checksum mismatch)");
      const plain = await decryptFile(path);
      const res = await run("pg_restore", ["--list"], { stdin: plain, capture: true });
      if (res.code !== 0) throw new Error(`pg_restore could not read the archive: ${res.err.trim().split("\n").pop()}`);
      const tableData = res.out.split("\n").filter((l) => / TABLE DATA /.test(l)).length;
      ok = true; note = `Checksum, decryption and archive contents verified (${tableData} tables with data).`;
    } catch (e) { note = (e as Error).message; }
    await this.prisma.backupRun.update({ where: { id }, data: { verifiedAt: new Date(), verifyOk: ok, verifyNote: note } });
    await this.audit.log(null, ok ? "backup.verified" : "backup.verify_failed", { entityType: "BackupRun", entityId: id, details: { note } });
    return { ok, note };
  }

  /** Deletes backup files older than the retention period, always keeping the newest `keepAtLeast` good backups. */
  async prune(s: BackupSettings) {
    const good = await this.prisma.backupRun.findMany({ where: { status: "OK", deletedAt: null }, orderBy: { startedAt: "desc" } });
    const cutoff = Date.now() - s.retentionDays * 86400_000;
    let removed = 0;
    for (const [i, r] of good.entries()) {
      if (i < s.keepAtLeast || r.startedAt.getTime() >= cutoff) continue;
      if (r.fileName) await fs.rm(join(backupDir(), r.fileName), { force: true });
      await this.prisma.backupRun.update({ where: { id: r.id }, data: { deletedAt: new Date() } });
      removed++;
    }
    if (removed) await this.audit.log(null, "backup.pruned", { entityType: "BackupRun", details: { removed, retentionDays: s.retentionDays } });
    return removed;
  }
}

const view = (r: { sizeBytes: bigint | null } & Record<string, unknown>) => ({ ...r, sizeBytes: r.sizeBytes === null ? null : Number(r.sizeBytes) });

/** Console Admin only: platform backups. File paths and keys are never returned. */
@Platform()
@Controller("console/backups")
export class BackupController {
  constructor(private svc: BackupService, private prisma: PrismaService, private audit: AuditService) {}

  @Get()
  async list() {
    const [settings, runs] = await Promise.all([this.svc.settings(), this.prisma.backupRun.findMany({ orderBy: { startedAt: "desc" }, take: 100 })]);
    const last = runs.find((r) => r.status === "OK" && !r.deletedAt);
    return {
      settings, runs: runs.map(view),
      keySource: process.env.BACKUP_KEY ? "BACKUP_KEY" : "derived from MASTER_KEY",
      folderConfigured: !!process.env.BACKUP_DIR,
      rpoHours: settings.enabled ? 24 : null,
      lastGoodAt: last?.startedAt ?? null,
    };
  }

  @Put("settings")
  async put(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ enabled: z.boolean(), hourUtc: z.number().int().min(0).max(23), retentionDays: z.number().int().min(1).max(3650), keepAtLeast: z.number().int().min(1).max(100) }), body);
    const s = await this.prisma.systemState.findUniqueOrThrow({ where: { id: 1 } });
    await this.prisma.systemState.update({ where: { id: 1 }, data: { settings: { ...(s.settings as object), backup: b } } });
    await this.audit.log(u, "backup.settings_changed", { details: b });
    return b;
  }

  @Post("run")
  async runNow(@CurrentUser() u: AuthUser) {
    const r = await this.svc.create("MANUAL", u.id);
    return view(r);
  }

  @Post(":id/verify")
  verify(@Param("id") id: string) { return this.svc.verify(id); }

  @Post("prune")
  async prune() { return { removed: await this.svc.prune(await this.svc.settings()) }; }
}
