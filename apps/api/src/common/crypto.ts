import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt } from "crypto";

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export const newToken = () => randomBytes(32).toString("base64url");

let cachedKey: Buffer | null = null;
function masterKey(): Buffer {
  if (cachedKey) return cachedKey;
  const raw = process.env.MASTER_KEY;
  if (!raw) {
    if (process.env.NODE_ENV === "production") throw new Error("MASTER_KEY must be set in production");
    // Development only: derive a per-database key so nothing is hardcoded, and warn loudly.
    console.warn("[security] MASTER_KEY is not set. Using a development key derived from DATABASE_URL. Never do this in production.");
    cachedKey = createHash("sha256").update(`dev:${process.env.DATABASE_URL}`).digest();
    return cachedKey;
  }
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("MASTER_KEY must be 32 bytes, base64 encoded");
  cachedKey = key;
  return key;
}

/** AES-256-GCM for secrets at rest (MFA secrets, integration credentials). */
export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", masterKey(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64"), c.getAuthTag().toString("base64"), enc.toString("base64")].join(":");
}

export function decryptSecret(blob: string): string {
  const [v, iv, tag, data] = blob.split(":");
  if (v !== "v1") throw new Error("Unknown secret format");
  const d = createDecipheriv("aes-256-gcm", masterKey(), Buffer.from(iv, "base64"));
  d.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([d.update(Buffer.from(data, "base64")), d.final()]).toString("utf8");
}

/** The same encryption for larger bodies kept as bytes: 12-byte IV, 16-byte tag, then the data. */
export function encryptBytes(plain: Buffer): Buffer {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", masterKey(), iv);
  const enc = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]);
}
export function decryptBytes(blob: Buffer): Buffer {
  const d = createDecipheriv("aes-256-gcm", masterKey(), blob.subarray(0, 12));
  d.setAuthTag(blob.subarray(12, 28));
  return Buffer.concat([d.update(blob.subarray(28)), d.final()]);
}

/** Readable temporary password that always satisfies the default password policy. */
export function temporaryPassword(): string {
  const sets = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnopqrstuvwxyz", "23456789", "!@#$%*?"];
  const all = sets.join("");
  const chars = sets.map((s) => s[randomInt(s.length)]);
  while (chars.length < 16) chars.push(all[randomInt(all.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

/** Key for database backup files: BACKUP_KEY (32 bytes, base64) if set, otherwise derived from the master key. */
export function backupKey(): Buffer {
  const raw = process.env.BACKUP_KEY;
  if (raw) {
    const k = Buffer.from(raw, "base64");
    if (k.length !== 32) throw new Error("BACKUP_KEY must be 32 bytes, base64 encoded");
    return k;
  }
  return createHash("sha256").update(Buffer.concat([Buffer.from("sampbidx-backup:"), masterKey()])).digest();
}

/** Keyed hash for one-time codes and invitation codes, so a database copy alone cannot be brute-forced offline. */
export const keyedHash = (s: string) => createHmac("sha256", masterKey()).update(s).digest("hex");

/** Numeric one-time code. */
export const numericCode = (len = 6) => Array.from({ length: len }, () => randomInt(0, 10)).join("");

/** Readable invitation code, e.g. SBX-7KQ2-M9TD-XA4P (no 0/O/1/I). */
export function invitationCode(): string {
  const A = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  const part = () => Array.from({ length: 4 }, () => A[randomInt(0, A.length)]).join("");
  return `SBX-${part()}-${part()}-${part()}`;
}

/** One-time Console Admin setup code, e.g. SETUP-7KQ2-M9TD-XA4P-H3WN (80 bits, no 0/O/1/I). */
export function setupCode(): string {
  const A = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  const part = () => Array.from({ length: 4 }, () => A[randomInt(0, A.length)]).join("");
  return `SETUP-${part()}-${part()}-${part()}-${part()}`;
}
