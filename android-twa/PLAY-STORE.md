# Play Store release notes — ChezaDM (`com.mastermind.chezadm`)

Documentation only. Nothing in this file was executed; every step is a Play Console action you
take when you decide to publish. `android-twa/README.md` covers building and testing.

---

## 1. Play App Signing re-signs your app

Play App Signing is mandatory for new apps. What it changes:

| | Sideloaded APK (what you tested) | Build installed from Play |
|---|---|---|
| Signed by | `android-twa/chezadm.keystore` | **Google's app signing key** |
| Cert SHA-256 | `DC:9F:98:…:CE:B3:91` | a different value Google generates |

Consequence: **the fingerprint that matters for Play users is Google's, not yours.** If you only
list your own fingerprint, every Play-installed build will show the Chrome URL bar.

Your local keystore becomes the **upload key** — it signs the `.aab` you upload, nothing else.

### Get Google's fingerprint

Play Console → your app → **Test and release → Setup → App integrity → App signing** →
*App signing key certificate* → copy the **SHA-256** (Play hashes the certificate, so this is
the key that ends up on users' devices).

### Add it without touching code

```powershell
# 1. record it in the project (bookkeeping / generateAssetLinks)
cd android-twa
bubblewrap fingerprint add "AA:BB:CC:…" --name="Play App Signing"

# 2. add it to the Render env var, comma-separated, keeping the upload key
#    ANDROID_SHA256_CERT_FINGERPRINTS = DC:9F:98:…,AA:BB:CC:…
```

Then redeploy (any env change on Render triggers a rebuild) and re-check:

```
https://digitalassetlinks.googleapis.com/v1/statements:list?source.web.site=https://chezadm.onrender.com&relation=delegate_permission/common.handle_all_urls
```

Both fingerprints must appear in `sha256_cert_fingerprints`. Keep the upload key listed so
locally-signed test builds keep working.

**Order matters:** enable Play App Signing and add the fingerprint *before* you push the first
build to a test track, otherwise your testers see the URL bar.

If the upload key is ever lost, Play Console can reset it (App integrity → Upload key reset).
That is only possible *because* Play App Signing is on — another reason to enable it.

---

## 2. First release, in order

1. **Create the app** — name `ChezaDM` (≤30 chars), default language English, App, Free,
   declarations (Play policies, US export law).
2. **Set up App integrity** (section 1) and copy Google's SHA-256.
3. **Upload `app-release-bundle.aab` to Internal testing first.** It validates signing, the
   target-SDK requirement and the bundle format without review.
4. **Fill App content** (section 4) — this is where most chat apps get rejected.
5. **Store listing** (section 3).
6. **Closed testing** (section 5) if your developer account is a new personal account.
7. **Production** → review → staged rollout (start at 20%).

`ANDROID_SHA256_CERT_FINGERPRINTS` must be updated and deployed *before* step 3 so the very first
Play-installed build verifies its links.

---

## 3. Store listing

| Field | Limit | What to use |
|---|---|---|
| App name | 30 chars | `ChezaDM` |
| Short description | 80 chars | e.g. "Private and group chats with AI bots — fast, mobile-first, made for Kenya." |
| Full description | 4000 chars | features, bots, calls, voice notes, no marketing claims you cannot back up |
| App icon | 512×512, 32-bit PNG, ≤1 MB | `android-twa/store_icon.png` (already 512×512, 32-bit RGBA, 9.7 KB) |
| Feature graphic | 1024×500, JPG or 24-bit PNG, **no alpha** | needs to be made — not generated yet |
| Phone screenshots | 2–8, 16:9 or 9:16, 320–3840 px | real app screens, no browser chrome, no device frames required |
| 7"/10" tablet screenshots | optional | skip unless you want tablet placement |
| Category | — | Communication |
| Tags | — | Chat, Social |
| Contact | — | support email + website `https://chezadm.onrender.com` |
| Privacy policy | required | section 4 |

---

## 4. App content declarations

### Privacy policy (mandatory, and audited)

Must be publicly reachable without login, on a stable URL, and must name what the app actually
does: account data, chat messages, media uploads, voice notes, audio/video calls, push
subscriptions, the AI bot provider, retention, deletion, and how to contact you. A generic
template that does not mention microphones and cameras is a common rejection.

### App access (this one blocks chat apps)

Reviewers cannot create an account, cannot receive an OTP, and cannot chat with anyone. Provide
**working demo credentials** in *App content → App access* (username + password, or a test
invite), plus a note that the reviewer may be the only user online — so send them to a room with
a bot that replies. Without this, expect "app is not functional" rejection.

### Data safety

Declare for a chat app, roughly:

| Data type | Collected | Shared | Purpose |
|---|---|---|---|
| Name, email, phone (if used for auth) | yes | no | Account management |
| Messages (in-app) | yes | see note | App functionality |
| Photos and videos | yes | no | App functionality |
| Audio (voice notes, calls) | yes | no | App functionality |
| Files and docs | yes | no | App functionality |
| Device or other IDs (push subscription) | yes | no | App functionality |
| App interactions / diagnostics | yes | no | Analytics, if you keep any |
| Crash logs | yes | no | Diagnostics |

Also required: **encrypted in transit: yes** (TLS everywhere — Render, Cloudinary, LiveKit),
**data deletion request URL** (Play requires a web-accessible deletion route for apps with
accounts), and the microphone/camera permission justification.

Note on the AI bots: messages sent to Gemini, Cloudinary-hosted media and LiveKit calls are
processed by service providers on your behalf. Under Play's definitions processors are not
"sharing", but you must still declare the collection and name these providers in the privacy
policy. If any provider uses your data for its own purposes, declare it as shared.

### Content rating (IARC questionnaire)

- User-generated content: **yes** — messages, images, files
- Users can interact / share content: **yes**
- Moderation: you must state what exists (report/block, bot filtering)
- Expected outcome: **Teen / PEGI 12+**, possibly 16+ if unmoderated

### Remaining declarations

Ads (no), target audience (18+ or 13+ — do not select children), news app (no), health (no),
financial features (no), government app (no), data safety (above), content rating (above).

---

## 5. Closed testing requirement (new personal accounts)

Personal developer accounts created after 13 Nov 2023 must run a **closed test with at least 12
testers for 14 continuous days** before they can apply for production access. Organisation
accounts are exempt.

Practical points:

- 12 testers must be *actually opted in* — 11 for 13 days then 12 on day 14 does not count.
- Recruit 15+ to absorb drop-off; testers must install from the Play link, not from your APK.
- The 14-day clock only starts once the 12-tester threshold is met.
- Use the wait to gather feedback and fix anything on the device checklist.

---

## 6. Version bumping

Play rejects any bundle whose `versionCode` is not strictly higher than everything already
uploaded to *any* track (internal and closed included).

```powershell
cd android-twa
bubblewrap update --appVersionName 1.1.0   # appVersionCode 1 -> 2, versionName 1.1.0
bubblewrap build                            # -> app-release-bundle.aab
```

Or edit `twa-manifest.json` by hand:

```json
"appVersion": "1.1.0",
"appVersionName": "1.1.0",
"appVersionCode": 2
```

then `bubblewrap update --skipVersionUpgrade` and `bubblewrap build`.

`versionCode` is an integer and must increase every single upload. `versionName` is what the
store and the phone's app info screen display.

---

## 7. What needs a new AAB and what ships instantly

| Change | Action |
|---|---|
| Chat UI, bot logic, bug fix, new feature | **nothing** — deploy to Render, users get it on next open |
| Icons, theme colour, app name, start URL, orientation | `bubblewrap update` → `bubblewrap build` → new AAB + version bump |
| Target SDK bump (Google's yearly deadline) | SDK update → rebuild → new AAB |
| Play listing text/screenshots | Play Console only, no build |

The TWA shell is deliberately thin: expect one or two store updates per year. Everything else is
a web deploy.

---

## 8. Common rejection reasons for a TWA chat app

1. **No working demo account** in App access → "app not functional".
2. **URL bar visible in screenshots or on review** → asset links not verified for Google's
   signing key (section 1).
3. **Privacy policy missing** or not mentioning messages/mic/camera.
4. **Data safety contradicts the privacy policy** (e.g. claiming no data collected).
5. **Missing deletion route** for account data.
6. **App name/icon mismatch** between the listing and the launcher icon.
7. **Minimum functionality**: a TWA is allowed, but the wrapped site must feel like an app —
   login, navigation and content must work; a marketing page would be rejected.
8. **Chrome dependency**: TWAs run in Chrome. If Chrome is missing or disabled, Bubblewrap's
   `fallbackType: customtabs` opens a Custom Tab instead (URL bar visible). That is expected
   behaviour, not a bug — do not list it as a feature.

---

## 9. One-page checklist

- [ ] Play App Signing enabled, Google SHA-256 copied
- [ ] Fingerprint added to `ANDROID_SHA256_CERT_FINGERPRINTS` and deployed, verifier returns both
- [ ] `app-release-bundle.aab` uploaded to internal testing, installs, no URL bar
- [ ] Demo credentials in App access
- [ ] Privacy policy URL live, mentions messages/mic/camera/AI provider
- [ ] Data safety form matches the privacy policy, deletion URL provided
- [ ] Content rating questionnaire submitted
- [ ] Store listing: 512 icon (`store_icon.png`), 1024×500 feature graphic, ≥2 phone screenshots
- [ ] Short + full description, category Communication, contact email
- [ ] Closed test: 12+ testers, 14 continuous days (personal accounts only)
- [ ] Production rollout staged at 20%, watch crash/vitals for 48 h
