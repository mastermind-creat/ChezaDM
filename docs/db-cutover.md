# Database Cutover: Render Postgres → Neon

**Source:** Render Postgres (`chezadm-db`, host `dpg-dc7ag817lnhs73b2ffg0-a`)  
**Target:** Neon (`ep-tiny-lab-bdck04b0`, branch `production`, `br-damp-shape-bd8exe4j`)  
**App URL:** https://chezadm.onrender.com

---

## Required env vars (never commit; set in shell before running any script)

| Variable | Value shape | Purpose |
|---|---|---|
| `RENDER_URL` | `postgresql://...@dpg-...render.com/...` | Render Postgres — **read-only source** |
| `NEON_URL` | `postgresql://...@ep-...(no -pooler).neon.tech/...` | Neon direct endpoint for dump/restore/verify |
| `NEON_POOLED_URL` | `postgresql://...@ep-...-pooler.neon.tech/...` | Neon pooled endpoint for smoke test |

`sslmode=verify-full` required on all three. No `channel_binding=require`.

---

## Pre-cutover checklist

- [ ] `RENDER_URL`, `NEON_URL`, `NEON_POOLED_URL` are exported in the shell.
- [ ] `node scripts/db-preflight.mjs` passes: both servers report PostgreSQL ≥ 18.x; `pg_dump`/`pg_restore` are at least as new as the newer server.
- [ ] `NEON_URL` host has **no** `-pooler`; `NEON_POOLED_URL` host **has** `-pooler`.
- [ ] `git ls-files .env .env.local` returns nothing (both gitignored and untracked).
- [ ] `render.yaml` `DATABASE_URL` is `sync: false` (not `fromDatabase:`). ✅ Done in this PR.
- [ ] `PAYSTACK_SECRET_KEY` is set in the Render dashboard env.
- [ ] Run `node scripts/db-neon-backup.mjs` — take a Neon snapshot before the dump.
- [ ] Dry run passes: `RENDER_URL=... node scripts/db-dry-run.mjs`.

---

## Cutover steps

### 1. Freeze writes — suspend the Render service

In the Render dashboard, navigate to the `chezadm` service → **Settings → Suspend Service**.  
This stops all inbound traffic and prevents new writes to Render Postgres.  
Note the suspension time; it is the start of your maintenance window.

### 2. Take the final dump from Render Postgres (read-only)

```sh
RENDER_URL=<render_conn> node scripts/db-preflight.mjs
```

Confirm the preflight passes, then dump:

```sh
pg_dump "$RENDER_URL" \
  --format=custom \
  --no-owner \
  --no-acl \
  --file=backups/chezadm-final-$(date +%Y%m%d-%H%M%S).dump
```

Never write to or clean `RENDER_URL`.

### 3. Restore to Neon via db-guard

`scripts/db-guard.mjs` validates that the target is a direct Neon host (no pooler) before proceeding. Run:

```sh
NEON_URL=<neon_direct_conn> node scripts/db-guard.mjs backups/<dump-file>
```

The guard refuses if `NEON_URL` contains `-pooler` or does not end in `.neon.tech`.

### 4. Verify row counts match

```sh
RENDER_URL=<render_conn> NEON_URL=<neon_direct_conn> node scripts/db-verify-migration.mjs
```

All tables must report **PASS**; the final line must be **MATCH**. If any table shows FAIL, do not proceed — diagnose the difference and re-run from step 2.

### 5. Switch the app to Neon — update DATABASE_URL in the Render dashboard

In the Render dashboard, go to **Environment** for the `chezadm` service and set:

```
DATABASE_URL = postgresql://neondb_owner:<password>@ep-tiny-lab-bdck04b0-pooler.c-8.us-east-2.aws.neon.tech/neondb?sslmode=verify-full
```

No `channel_binding=require`.

### 6. Resume the Render service

In the Render dashboard: **Settings → Resume Service**.  
Render will redeploy and pick up the new `DATABASE_URL`.

### 7. Smoke test against Neon (pooled)

```sh
NEON_POOLED_URL=<pooled_conn> node scripts/db-app-smoke.mjs
# or:
NEON_POOLED_URL=<pooled_conn> npm run db:smoke
```

Expected output — all lines must appear:

```
Pooled Neon connectivity: PASS.
health: PASS.
health/db: PASS.
login: PASS.
history: PASS.
send message: PASS.
push subscription: PASS.
call log: PASS.
Temporary records cleaned up: PASS.
All smoke checks PASSED.
```

### 8. Verify asset links

```sh
curl -si https://chezadm.onrender.com/.well-known/assetlinks.json
```

Must return HTTP 200, `Content-Type: application/json`, no redirects, correct package name and fingerprint.

### 9. Mark Render Postgres for deletion

Keep the Render Postgres database active for **at least 7 days** after a confirmed smoke test pass, then delete it from the Render dashboard.

---

## Rollback

If anything fails at or after step 6 and the Render Postgres database still exists:

1. In the Render dashboard, set `DATABASE_URL` back to the original Render Postgres connection string.
2. Trigger a manual redeploy (or **Restart service**).
3. No code changes needed — the app reads `DATABASE_URL` from env at boot.

If the Render Postgres database has already been deleted, restore the latest dump into Neon and re-run from step 4, or provision a new Render Postgres from the latest dump.

---

## npm convenience scripts

```sh
npm run db:preflight   # check tool/server versions + connectivity
npm run db:smoke       # smoke test against NEON_POOLED_URL (requires env var in shell)
npm run db:verify      # row-count comparison (requires RENDER_URL + NEON_URL in shell)
npm run db:cutover     # prints a reminder to follow this doc
```
