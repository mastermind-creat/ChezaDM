# ChezaDM Mobile Release Routine

ChezaDM's Expo mobile app (`mobile/`) uses two complementary update channels:

1. **OTA JS Updates (`expo-updates` / EAS Update)** — for JavaScript, TypeScript, styling, and asset changes that do not alter native modules or `mobile/app.json` native config.
2. **APK Releases (`GET /api/app-version`)** — for native dependency additions/upgrades, permissions/manifest changes, SDK bumps, or `runtimeVersion` changes.

`mobile/app.json` sets `"runtimeVersion": { "policy": "appVersion" }` and `"updates": { "requestHeaders": { "expo-channel-name": "production" } }`. Because the runtime version tracks `expo.version`, an OTA bundle is only delivered to APK builds with matching `expo.version`.

---

## 1. One-Time Setup (Per Machine / Project)

Before publishing your first OTA update:

```bash
cd mobile
npx eas-cli login
npx eas update:configure
```

`eas update:configure` writes the EAS `projectId` and `updates.url` into `mobile/app.json`. Commit those generated non-secret values so future updates target the same EAS project.

---

## 2. JS-Only Changes -> `eas update`

Use this path when you only changed JS/TS/React Native UI or JS assets (no changes to `mobile/android/`, native plugins, permissions, or Expo SDK / native packages):

1. Verify TypeScript cleanly:
   ```bash
   cd mobile
   npx tsc --noEmit
   ```
2. Publish an OTA update to the `production` channel:
   ```bash
   npx eas update --branch production --message "Describe your change"
   ```
3. Installed production APKs check for OTA updates at launch and when returning to the foreground (throttled to once every 30 minutes). When ready, users see an **Update ready** dialog with **Later** / **Restart**.

---

## 3. Native Changes -> Full APK Release

Use this path whenever you add/upgrade a native dependency, edit `mobile/android/` or `mobile/plugins/`, change Android permissions, or want a fresh store/sideload build:

1. **Bump version in [`mobile/app.json`](../mobile/app.json):**
   - Increment `expo.version` (semver, e.g. `1.0.2` -> `1.0.3`). This also increments the OTA `runtimeVersion`.
   - Increment `expo.android.versionCode` (integer, e.g. `3` -> `4`).
   - Optionally sync `mobile/package.json` `"version"` to match.
2. **Commit & tag the release:**
   ```bash
   git add mobile/app.json mobile/package.json
   git commit -m "chore(mobile): bump version to 1.0.3"
   git tag mobile-v1.0.3
   git push origin main --tags
   ```
3. **Build the signed release APK:**
   Build locally via Gradle / EAS (`eas build -p android --profile production` or `cd mobile/android && ./gradlew assembleRelease`) and name the signed output `ChezaDM.apk`.
4. **Upload `ChezaDM.apk` to the GitHub Release:**
   Create or edit the GitHub Release for the tag and attach `ChezaDM.apk` so `https://github.com/mastermind-creat/ChezaDM/releases/latest/download/ChezaDM.apk` points to the new binary.
5. **Update server version environment variables (Render dashboard):**
   - Set `APP_LATEST_VERSION` to the new version (e.g. `1.0.3`). Users on older versions will see a dismissible update prompt (**Later** / **Update**) on launch/foreground.
   - Set `APP_UPDATE_NOTES` with short release notes shown in the prompt.
   - Only bump `APP_MIN_VERSION` when older APK versions must be blocked (for example, breaking API/protocol or critical security fixes). Any app below `APP_MIN_VERSION` sees a non-dismissible **Update required** screen until updated.

---

## Environment Variables (`GET /api/app-version`)

| Variable | Purpose | Default |
| --- | --- | --- |
| `APP_LATEST_VERSION` | Latest released APK semver (`latest`) | `1.0.2` |
| `APP_MIN_VERSION` | Minimum supported APK semver (`minSupported`) | `1.0.0` |
| `APP_APK_URL` | Direct download / release link (`apkUrl`) | `https://github.com/mastermind-creat/ChezaDM/releases/latest/download/ChezaDM.apk` |
| `APP_UPDATE_NOTES` | Optional release summary (`notes`) | `Performance and stability improvements.` |
