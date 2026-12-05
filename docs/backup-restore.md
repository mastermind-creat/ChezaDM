# Backup and restore: ChezaDM Neon Postgres

Nightly encrypted backups run via `.github/workflows/db-backup.yml`.  
Only the age-encrypted `.age` file is ever stored. The plaintext dump never touches GitHub.

---

## Secrets required

| Secret name | What it is |
|---|---|
| `NEON_DIRECT_URL` | Direct Neon connection string — host must **not** contain `-pooler`. Use `sslmode=verify-full`. No `channel_binding`. |
| `BACKUP_AGE_PUBLIC_KEY` | Your age public key (e.g. `age1xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx`). Generate with `age-keygen`. |

Set both at **GitHub → repo → Settings → Secrets and variables → Actions → New repository secret**.

---

## Key management

> ⚠️ **The age private key lives only in your password manager.**  
> If you lose the private key, every backup is permanently unreadable.  
> There is no recovery option.

Generate a key pair once:

```sh
age-keygen -o key.txt
# prints the public key to stdout — copy it into the BACKUP_AGE_PUBLIC_KEY secret
```

`key.txt` holds the private key. Store it in your password manager (1Password, Bitwarden, etc.) and delete the file from disk.  
`key.txt` is covered by `.gitignore` — never commit it.

---

## Decrypt a backup

Download the `.age` artifact from the GitHub Actions run, then:

```sh
age -d -i key.txt chezadm-YYYYMMDD.dump.age > chezadm-YYYYMMDD.dump
```

Replace `YYYYMMDD` with the backup date. `key.txt` is the private key from your password manager.

Verify the dump is intact:

```sh
pg_restore -l chezadm-YYYYMMDD.dump | head -20
```

---

## Restore into a new Neon branch

> Always restore into a fresh branch or database, never directly into production.

**Step 1 — Create a restore target in the Neon console:**

- Branch → New branch (from `production` at the desired LSN or timestamp), or
- Create a new database on an existing branch.

**Step 2 — Get the direct connection string** for the new branch/database (no `-pooler` in host).

**Step 3 — Restore with pg_restore 18:**

```sh
# Requires postgresql-client-18; check with: pg_restore --version
pg_restore \
  --no-owner \
  --no-acl \
  --clean \
  --if-exists \
  --dbname "$TARGET_URL" \
  chezadm-YYYYMMDD.dump
```

`TARGET_URL` is the direct Neon connection string for the restore target.  
`--clean --if-exists` drops existing objects before recreating them, making the restore idempotent on a non-empty database.

**Step 4 — Verify:**

```sh
psql "$TARGET_URL" -c "\dt"
psql "$TARGET_URL" -c "SELECT count(*) FROM users;"
```

**Step 5 — Delete the plaintext dump** once you've confirmed the restore:

```sh
rm -f chezadm-YYYYMMDD.dump
```

---

## pg_restore version requirement

Neon runs PostgreSQL 18. `pg_restore` must be version 18 or newer.  
Install from the PGDG apt repository if your system ships an older version:

```sh
# Ubuntu/Debian
curl -fsSL https://www.postgresql.org/media/keys/ACCC4CF8.asc \
  | gpg --dearmor \
  | sudo tee /usr/share/keyrings/pgdg.gpg > /dev/null
echo "deb [signed-by=/usr/share/keyrings/pgdg.gpg] \
  https://apt.postgresql.org/pub/repos/apt \
  $(lsb_release -cs)-pgdg main" \
  | sudo tee /etc/apt/sources.list.d/pgdg.list
sudo apt-get update && sudo apt-get install -y postgresql-client-18
pg_restore --version  # must print 18.x
```

---

## Monthly restore-test checklist

Run this once a month to confirm backups are actually recoverable:

- [ ] Download the most recent `.age` artifact from GitHub Actions.
- [ ] Decrypt: `age -d -i key.txt chezadm-YYYYMMDD.dump.age > chezadm-YYYYMMDD.dump`
- [ ] Inspect: `pg_restore -l chezadm-YYYYMMDD.dump | head -20` — confirm tables are listed.
- [ ] Create a temporary Neon branch from `production` for the restore test.
- [ ] Restore into it with `pg_restore --no-owner --no-acl --clean --if-exists --dbname "$TEST_URL" chezadm-YYYYMMDD.dump`
- [ ] Spot-check row counts: `psql "$TEST_URL" -c "SELECT relname, n_live_tup FROM pg_stat_user_tables ORDER BY relname;"`
- [ ] Delete the temporary Neon branch.
- [ ] Delete the local plaintext dump: `rm -f chezadm-YYYYMMDD.dump`
- [ ] Record the test date and result in a comment on the most recent backup workflow run.

---

## Workflow failure alerts

If the backup job fails, GitHub emails the repository owner automatically (default notification setting).  
Check **Actions → Nightly database backup** for the error log.  
Common causes: expired or rotated `NEON_DIRECT_URL` password, Neon service outage, age key misconfigured.
