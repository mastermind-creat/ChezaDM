# Expo Start Failure — Investigation Report

**Date:** Investigation performed on current workspace state  
**Project:** `C:\Mastermind\ChezaDM\mobile`  
**Error:** `Unable to resolve "./assertThisInitialized.js" from "node_modules\@babel\runtime\helpers\possibleConstructorReturn.js"`

---

## Summary (Answer First)

There are **two compounding problems**:

1. **Missing `@babel/runtime` at the top-level `mobile/node_modules/`.**  
   `@babel/runtime` is not listed in `mobile/package.json` dependencies, so npm never hoisted it to `mobile/node_modules/@babel/runtime/`. It exists only nested inside `mobile/node_modules/expo/node_modules/@babel/runtime/` and `mobile/node_modules/@expo/cli/node_modules/@babel/runtime/`. The Babel transform plugin (`@babel/plugin-transform-runtime`, pulled in by `babel-preset-expo`) injects `require('@babel/runtime/helpers/...')` calls into transpiled code. Metro then fails to resolve those requires because the top-level path doesn't exist.

2. **The command `npx expo start android` is invalid syntax.**  
   `android` is not a valid positional argument for `expo start`. The correct commands are:
   - `npx expo start --android` — opens an Android device/emulator with Expo Go or a development client
   - `npx expo run:android` — builds and runs the native Android app (what `mobile/package.json` scripts define as `npm run android`)

The **secondary and more severe problem**: the mobile project's entire JavaScript source tree is **missing** from this machine. `app/`, `babel.config.js`, `metro.config.js`, `app.json`, and `tsconfig.json` do not exist on disk. Only `package.json`, `package-lock.json`, `node_modules/`, and `android/` (native build output) are present. This means even after fixing the `@babel/runtime` issue, the bundler will have no source code to compile.

---

## Evidence

### 1. `mobile/package.json` — `@babel/runtime` absent

```json
{
  "name": "chezadm-mobile",
  "version": "1.0.2",
  "scripts": {
    "start": "expo start --dev-client",
    "android": "expo run:android",
    "ios": "expo run:ios",
    "prebuild": "expo prebuild --no-install"
  },
  "dependencies": {
    "@shopify/flash-list": "1.7.6",
    "expo": "~53.0.0",
    "expo-router": "~5.1.11",
    "react-native": "0.79.6",
    ...
  },
  "devDependencies": {
    "@babel/core": "^7.25.2",
    ...
  }
}
```

**`@babel/runtime` does not appear anywhere in this file.** `@babel/core` is present (the compiler), but `@babel/runtime` (the companion runtime helpers library) is absent.

### 2. `mobile/node_modules/@babel/runtime/` — does not exist

Confirmed by direct file read:
- `C:\Mastermind\ChezaDM\mobile\node_modules\@babel\runtime\package.json` → **Path does not exist**
- `C:\Mastermind\ChezaDM\mobile\node_modules\@babel\runtime\helpers\assertThisInitialized.js` → **Path does not exist**
- `C:\Mastermind\ChezaDM\mobile\node_modules\@babel\runtime\helpers\possibleConstructorReturn.js` → **Path does not exist**

### 3. `@babel/runtime` exists only in nested locations

Found at (confirmed by file read):
- `C:\Mastermind\ChezaDM\mobile\node_modules\expo\node_modules\@babel\runtime\` — version **7.29.17**
- `C:\Mastermind\ChezaDM\mobile\node_modules\@expo\cli\node_modules\@babel\runtime\` — version **7.29.17**
- `C:\Mastermind\ChezaDM\mobile\node_modules\metro-runtime\node_modules\@babel\runtime\` — version **7.29.17**

(Root `C:\Mastermind\ChezaDM\node_modules\@babel\runtime\` exists at version **7.29.16** — this is the web project's copy, not the mobile project's.)

### 4. The `package-lock.json` confirms the nesting — no top-level entry

`mobile/package-lock.json` (lockfileVersion 3) contains these `@babel/runtime` entries:
```
"node_modules/@expo/cli/node_modules/@babel/runtime"   → 7.29.17
"node_modules/expo/node_modules/@babel/runtime"        → 7.29.17
"node_modules/metro-runtime/node_modules/@babel/runtime" → 7.29.17
```
There is no `"node_modules/@babel/runtime"` entry (the hoisted top-level location), confirming npm's deduplication never placed it there.

Additionally, the lockfile is **missing its root `""` packages entry** — the entry in the `packages` section that corresponds to the project itself. This is a sign the lockfile was generated or modified in an inconsistent state relative to the project's `package.json`.

### 5. The causal chain: `babel-preset-expo` → `@babel/plugin-transform-runtime` → missing `@babel/runtime`

`mobile/package-lock.json`, entry `"node_modules/babel-preset-expo"` (version 13.2.5), lists:
```json
"dependencies": {
  "@babel/plugin-transform-runtime": "^7.24.7",
  ...
}
```

`@babel/plugin-transform-runtime` is installed at `mobile/node_modules/@babel/plugin-transform-runtime` (version 7.29.17). Its job is to replace inline Babel helper code with `require('@babel/runtime/helpers/...')` calls during transpilation. When Metro bundles any JS file that uses class inheritance or similar transpiled patterns, Babel emits:
```js
var _possibleConstructorReturn = require("@babel/runtime/helpers/possibleConstructorReturn");
```
Metro resolves this from the module's location up through `node_modules/@babel/runtime` — which doesn't exist.

### 6. Source files are entirely missing

The following files, required for any Expo Router project to run, **do not exist on this machine**:

| File | Status |
|------|--------|
| `mobile/app.json` | **Missing** |
| `mobile/babel.config.js` | **Missing** |
| `mobile/metro.config.js` | **Missing** |
| `mobile/tsconfig.json` | **Missing** |
| `mobile/app/` (entire source directory) | **Missing** |

What DOES exist:
- `mobile/package.json` ✓
- `mobile/package-lock.json` ✓
- `mobile/node_modules/` ✓ (installed)
- `mobile/android/` ✓ (native build artifacts from `expo prebuild`)
- `mobile/.expo/types/router.d.ts` ✓ (auto-generated, shows routes were once working)

The `.expo/types/router.d.ts` file shows routes for `/(auth)/login`, `/(auth)/register`, `/(tabs)/calls`, `/(tabs)/chats`, `/(tabs)/friends`, `/(tabs)/join`, `/(tabs)/live`, `/settings`, and `/(room)/[id]`. These types were generated by a prior successful run on another machine. That machine had the source files; this machine does not.

This is consistent with the user's statement: *"There is some update I did in another machine and pushed to main branch."* The source files were either not committed, or the git pull was not run on this machine.

### 7. `npx expo start android` — invalid command

`expo start` accepts a `--android` flag (opens Android), not a positional `android` argument. The command `expo start android` treats `android` as an unknown positional, which Expo CLI ignores or errors on — it does not start the Android bundler correctly. This is confirmed by the scripts in `mobile/package.json`:
```json
"start": "expo start --dev-client",   ← correct flag syntax
"android": "expo run:android",        ← separate command for native build
```

### 8. Expo version: 53.0.27 (installed), `~53.0.0` (declared)

Expo 53.0.27 is installed. This is the current stable release. Expo Router 5.1.11 is installed. No version mismatch within the mobile project itself.

### 9. Root `node_modules/@babel/runtime` version (irrelevant to mobile)

`C:\Mastermind\ChezaDM\node_modules\@babel\runtime\` — version **7.29.16**. This belongs to the web/server project (the Vite + React app), not the mobile project. Metro does not crawl outside `mobile/` for resolution, so this copy does not help.

---

## Root Cause

The direct cause of the Metro bundle error is: **`@babel/runtime` is not installed at `mobile/node_modules/@babel/runtime/`** because it was never added to `mobile/package.json` as a dependency. `babel-preset-expo` (via `@babel/plugin-transform-runtime`) requires it at runtime, and Metro cannot resolve the injected helper requires.

The deeper cause is: **the mobile project's JavaScript source files are absent from this machine**, making the bundling error secondary. Even if `@babel/runtime` were fixed, there is no `app/` directory to bundle.

---

## Recommendations (do not implement — investigate only)

### Step 1 — Pull the latest code from main

The user stated they pushed updates from another machine. Run from the repo root:
```powershell
git -C C:\Mastermind\ChezaDM pull origin main
```
This should restore `mobile/app/`, `mobile/babel.config.js`, `mobile/metro.config.js`, `mobile/app.json`, and `mobile/tsconfig.json` if they were committed.

If the source files do NOT appear after the pull, they were never committed. In that case, the other machine's source files need to be manually copied or committed.

### Step 2 — Add `@babel/runtime` as a direct dependency

After confirming the source files are present, add `@babel/runtime` to `mobile/package.json`:
```powershell
cd C:\Mastermind\ChezaDM\mobile
npm install @babel/runtime
```
This will add `@babel/runtime` to `dependencies` and place it at `mobile/node_modules/@babel/runtime/`, where Metro can find it. The version should match what `expo` and `metro-runtime` already use (`7.29.17`).

### Step 3 — Use the correct command

Do NOT run `npx expo start android`. Instead run:

```powershell
# From C:\Mastermind\ChezaDM\mobile
npx expo start --android
```
This starts the Metro bundler and launches the app on a connected Android device or emulator.

For a full native build (required since the project uses `expo-dev-client` and native modules):
```powershell
npx expo run:android
```
Or use the npm script: `npm run android`.

### Step 4 — Clear Metro cache after fix

After `npm install @babel/runtime`, clear the Metro bundler cache:
```powershell
npx expo start --android --clear
```
The `--clear` flag forces Metro to re-transform all files and avoid stale cache entries that may still reference the missing module.

---

## Answers to Investigation Questions

| Question | Answer |
|----------|--------|
| Does `assertThisInitialized.js` exist in `mobile/node_modules/@babel/runtime/helpers/`? | **No.** The entire `mobile/node_modules/@babel/runtime/` directory is absent. |
| Is there a version mismatch between root and mobile `@babel/runtime`? | Root is 7.29.16; mobile nested copies are 7.29.17. Minor patch difference. Not the cause — the problem is absence, not mismatch. |
| Is the `node_modules` install incomplete? | The install ran but `@babel/runtime` was never included because it's not in `package.json`. The lockfile also lacks the root `""` packages entry, suggesting an inconsistent state. |
| What is the correct fix command to run from `mobile/`? | `npm install @babel/runtime` to fix the dependency, then `git pull` first to restore source files. |
| Is `npx expo start android` a valid command? | **No.** It should be `npx expo start --android` (note the `--` flag prefix) or `npx expo run:android`. |
