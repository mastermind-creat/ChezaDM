# ChezaDM Admin Dashboard Guide

The ChezaDM Admin Dashboard is a web-only moderation, operations, and business-management console served at `/admin` and backed by `/api/admin/*`. No admin routes, UI, or bundles exist in `mobile/`.

---

## 1. Initial Setup

1. Ensure your database (`DATABASE_URL` for Postgres or `DATABASE_PATH` for SQLite) is reachable. Startup schema migrations and Row Level Security (`ENABLE ROW LEVEL SECURITY`) are applied idempotently in `server/db.ts`.
2. Configure the required admin environment variables in your host (Render, `.env.local` for local dev — never commit real values to Git):
   - `ADMIN_SEED_USERNAME`
   - `ADMIN_SEED_PASSWORD`
   - `TOTP_ENC_KEY`
   - `ADMIN_REQUIRE_2FA` (`true` recommended)
3. Start the server (`npm run dev` or `npm run build && npm start`). On startup, `seedInitialSuperAdmin()` creates one `super_admin` user if none exists yet:
   - Never logs or stores plaintext passwords.
   - If the target username already exists as a normal user, startup refuses promotion unless `ADMIN_SEED_PROMOTE_EXISTING=true`.
   - Sets `must_change_password = true` so the initial operator must rotate credentials immediately on first login.
4. Recommended cleanup: after completing first-time onboarding and confirming your staff team, remove `ADMIN_SEED_PASSWORD` and `ADMIN_SEED_PROMOTE_EXISTING` from runtime config.

---

## 2. Environment Variables (Names Only)

| Variable | Required | Purpose |
| --- | --- | --- |
| `ADMIN_SEED_USERNAME` | Initial seed | Username for the initial `super_admin` account (defaults to `chezadm` if unset). |
| `ADMIN_SEED_PASSWORD` | Initial seed | Temporary bootstrap password (min 12 chars recommended; hashed immediately). |
| `ADMIN_SEED_PROMOTE_EXISTING` | No | Set to `true` only if explicitly promoting an existing matching username during bootstrap. |
| `ADMIN_REQUIRE_2FA` | Recommended (`true`) | Enforces RFC 6238 TOTP 2FA enrollment and verification on every staff login. |
| `TOTP_ENC_KEY` | Yes (prod) | Symmetric key used to encrypt staff TOTP secrets at rest (also falls back to `AUTH_ENCRYPTION_KEY` in dev). |
| `PAYSTACK_SECRET_KEY` | Payments | Used server-side for Paystack transaction verification and refunds. |
| `PAYSTACK_WEBHOOK_SECRET` | Payments | HMAC secret used to verify incoming Paystack webhook signatures. |
| `PAYSTACK_TRANSFERS_ENABLED` | No (`false`) | Enables Paystack payout queue approval/dispatch in `/admin`. |
| `APP_LATEST_VERSION` | Mobile updates | Fallback latest mobile semver (overridden when edited in Admin Operations). |
| `APP_MIN_VERSION` | Mobile updates | Fallback minimum supported mobile semver (overridden in Admin Operations). |
| `APP_APK_URL` | Mobile updates | Fallback APK download URL (overridden in Admin Operations). |
| `APP_UPDATE_NOTES` | Mobile updates | Fallback release notes text for mobile update prompts. |
| `FCM_SERVER_KEY` | Optional | Enables optional FCM topic push dispatch alongside Web Push for announcements. |
| `GITHUB_TOKEN` | Optional | Personal/repo read token (`actions:read`) for nightly backup status on System Health. |
| `GITHUB_REPO` | Optional | Repository slug (`owner/repo`) inspected for `.github/workflows/db-backup.yml` runs. |

In `render.yaml`, every secret/config value above is declared with `sync: false`. Never commit secrets or real `.env` files to this public repository.

---

## 3. Roles & Permissions Matrix

Authorization is enforced server-side on every `/api/admin/*` route via `requirePermission(...)`, re-reading the user's current `role` and `status` from the database on each request.

| Role | Granted Permissions |
| --- | --- |
| `super_admin` | All permissions (`users:*`, `rooms:manage`, `reports:review`, `themes:*`, `payments:*`, `announcements:send`, `flags:write`, `audit:read`, plus exclusive `admins:manage` and `settings:write`). |
| `admin` | `users:read`, `users:suspend`, `users:reset`, `users:delete`, `rooms:manage`, `reports:review`, `themes:read`, `themes:write`, `themes:grant`, `payments:read`, `payments:refund`, `announcements:send`, `flags:write`, `audit:read`. |
| `moderator` | `users:read`, `users:suspend`, `rooms:manage`, `reports:review`, `audit:read`. |
| `support` | `users:read`, `users:reset`, `reports:review`, `themes:read`, `payments:read`, `announcements:send`. |
| `finance` | `users:read`, `payments:read`, `payments:refund`, `themes:read`, `themes:grant`, `audit:read`. |
| `user` | None (HTTP `403` on all `/api/admin/*` routes). |

Only `super_admin` holds `admins:manage` (Admin Team management) and `settings:write` (platform fee updates).

---

## 4. First-Login Onboarding Steps

Staff sign in on the standard web login screen (`/`) — there is no separate login URL.

1. Sign in with `ADMIN_SEED_USERNAME` and `ADMIN_SEED_PASSWORD` from a **web browser** (native/mobile clients receive generic `Invalid username/email or password` on staff accounts).
2. **Forced Password Change**: Set a new password meeting the admin policy:
   - At least 12 characters.
   - Must not appear in the common-password blocklist.
   - Must not contain your username or repeated identical characters.
3. **Mandatory TOTP 2FA Enrollment** (when `ADMIN_REQUIRE_2FA=true`):
   - Scan the generated QR code (or copy the manual Base32 key) into an authenticator app.
   - Verify with a 6-digit TOTP code.
   - Save the **10 single-use recovery codes** shown once in a secure password manager (stored hashed in DB).
4. Once enrollment finishes, the server sets `HttpOnly`, `SameSite=Strict` session cookies plus CSRF cookie and redirects to `/admin`.

---

## 5. Admin Security Checklist

- **Web-only isolation**: Native clients cannot log in to staff accounts, and `Bearer` / native sessions are rejected by `/api/admin/*`.
- **Lazy-loaded chunk**: `/admin` UI is code-split via `React.lazy`, so regular chat users never download admin code.
- **Session bounds**: Staff sessions expire after **30 minutes idle** or **8 hours absolute**.
- **Password re-authentication**: Sensitive actions (`admins:manage`, `users:delete`, `payments:refund`, payout approval/rejection, announcements, flags/app-version writes, platform fee updates) require password re-entry if `last_auth_at` is older than **10 minutes** (`REAUTH_REQUIRED`).
- **Brute-force protection**: Per-IP and per-username rate limits plus progressive lockout on failed logins; generic error messages prevent user enumeration.
- **CSRF & headers**: Mutating `/api/admin/*` requests require matching `chezadm_csrf` cookie and `X-CSRF-Token` header (`SameSite=Strict`). Production responses set `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `Cache-Control: no-store`.
- **Privacy & DPA compliance**: User emails/phones are masked in admin tables; revealing PII or report-attached message excerpts requires explicit permission and records an entry in `admin_audit_log`. Room message histories remain non-browsable.
- **Append-only audit trail**: Every admin write, role change, PII reveal, refund, entitlement grant/revoke, and flag update writes to `admin_audit_log`, which has no update or delete endpoints.
- **No CSS/HTML injection**: Bubble theme styling validates strict `ThemeTokensSchema` (hex/rgba colors only) and enforces WCAG `4.5:1` minimum contrast before activation.
- **Backups & quota**: Monitor DB usage against the 500 MB free-tier quota in **System Health**, and ensure `.github/workflows/db-backup.yml` runs nightly with encrypted `.age` artifacts.
