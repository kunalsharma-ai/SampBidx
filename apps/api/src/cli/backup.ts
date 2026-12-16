import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { spawn } from "child_process";
import { join } from "path";
import { AppModule } from "../app.module";
import { BackupService, backupDir, decryptFile, pgUrl } from "../backup/backup";

/**
 * Backup CLI (needs shell access to the server).
 *   node dist/cli/backup.js create
 *   node dist/cli/backup.js restore <file.sbxbak> <target-database-url>
 * Restore refuses to write into the live DATABASE_URL unless --replace-live is given.
 */
async function main() {
  const [cmd, file, target, flag] = process.argv.slice(2);
  if (cmd === "create") {
    const app = await NestFactory.createApplicationContext(AppModule, { logger: ["error"] });
    const r = await app.get(BackupService).create("MANUAL", null);
    console.log(r.status === "OK" ? `Backup written: ${join(backupDir(), r.fileName!)}` : `Backup failed: ${r.error}`);
    await app.close();
    process.exit(r.status === "OK" ? 0 : 1);
  }
  if (cmd === "restore") {
    if (!file || !target) { console.error("Usage: backup restore <file.sbxbak> <target-database-url> [--replace-live]"); process.exit(2); }
    if (pgUrl(target) === pgUrl() && flag !== "--replace-live") { console.error("Refusing to restore over the live database. Restore into a new database, check it, then switch DATABASE_URL. Use --replace-live only in a disaster."); process.exit(2); }
    const plain = await decryptFile(file.startsWith("/") ? file : join(backupDir(), file));
    const child = spawn("pg_restore", ["--clean", "--if-exists", "--no-owner", "--no-privileges", `--dbname=${pgUrl(target)}`], { stdio: ["pipe", "inherit", "inherit"] });
    plain.pipe(child.stdin);
    child.on("close", (code) => { console.log(code === 0 ? "Restore finished." : `pg_restore exited with ${code}`); process.exit(code ?? 1); });
    return;
  }
  console.error("Commands: create | restore <file> <target-database-url>");
  process.exit(2);
}
main();
