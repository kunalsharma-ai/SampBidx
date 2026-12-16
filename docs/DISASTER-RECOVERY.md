# Backup and disaster recovery

## What is backed up

The whole PostgreSQL database: every organisation's records, uploaded documents (they are stored in the database), configuration, the audit log, the log archive and the help content. Nothing else holds state, so the database is the complete backup.

## How

- `pg_dump` in custom format (install `pg_dump` and `pg_restore` of the same major version as the database on the API server), streamed straight into AES-256-GCM encryption. The plain dump never touches the disk.
- Key: `BACKUP_KEY` (32 bytes, base64) if set, otherwise a key derived from `MASTER_KEY`. **Keep a copy of the key outside the server.** Without it a backup cannot be read. Set `BACKUP_KEY` explicitly in production so you can rotate `MASTER_KEY` separately.
- Files go to `BACKUP_DIR` (default `./backups`), mode 0600, folder mode 0700. Mount this on separate storage, and copy it off-site (for example a bucket with object lock) using your host's tools.
- Each file is catalogued with its size and SHA-256 checksum.

## Schedule, retention and checks (Console > Backups)

- Daily backup at a chosen UTC hour. Each scheduled backup is verified right after it is written.
- Verify = the checksum is unchanged, the encryption tag is valid (any change to the file is detected), and `pg_restore --list` can read the archive.
- Retention removes files older than the chosen number of days but always keeps the newest N good backups.
- Every backup, verification, failure and clean-up is written to the audit log.

## Targets

| | Target | How it is met |
|---|---|---|
| Recovery point objective (RPO) | 24 hours | Daily backup. For a shorter RPO, also turn on your database host's point-in-time recovery (WAL archiving). |
| Recovery time objective (RTO) | 2 hours | Restore into a fresh database (minutes for typical sizes), check it, switch `DATABASE_URL`, restart. |

## Restore

Restores run on the server, never from a browser.

```bash
# 1. Create an empty database
createdb sampbidx_restore
# 2. Restore the backup into it (decrypts on the fly)
pnpm --filter @sampbidx/api backup restore sampbidx-2026-12-16T02-00-00-000Z.sbxbak postgresql://user:pass@host:5432/sampbidx_restore
# 3. Check it: start a second API against it, sign in, look at a few organisations
# 4. Switch DATABASE_URL to the restored database and restart the API
```

The CLI refuses to restore over the live `DATABASE_URL` unless `--replace-live` is given.

**Restore testing:** at least once a month, restore the newest backup into a scratch database following steps 1 to 3 and note the time it took. That is your measured RTO.

## Deletions and legal holds

Records under legal hold are never purged, so they are in every backup. A purged record stays in older backup files until those files age out under the retention period; set retention no longer than your data-retention policy allows.

## Take a backup by hand

```bash
pnpm --filter @sampbidx/api backup create
```
