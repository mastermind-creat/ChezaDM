# Implementation Plan — Phase 1: Foundation

> Repo root: `c:\Mastermind\ChezaDM`
> Verification baseline: `npx tsc --noEmit` and `npm run build` both pass before any change.
> HARD RULES: never touch `.env`, never touch `server.ts` or `server/`, never touch `components/`, `context/`, `hooks/`.

---

## A — Create `shared/`

- [ ] 1. Create `shared/types.ts` — exact copy of `types.ts` (no changes).
      Files: `shared/types.ts`
      Verify: file exists and `npx tsc --noEmit` still passes (no imports yet).

- [ ] 2. Create `shared/constants/colors.ts` — extract color primitives from `constants.ts`.
      Export: `AccentThemeOption` interface, `ACCENT_THEMES` array, `THEME_BACKDROP` record,
      `resolveAccentHex` function, `withAlpha` function.
      Import `AccentColorId` and `ThemeType` from `'../types'` (the shared copy).
      No `CSSProperties`, no `BotConfig`, no `THEMES` record, no `BOTS`, no `CHAT_BGS`, no `getChatBgStyle`.
      Files: `shared/constants/colors.ts`
      Verify: `npx tsc --noEmit` passes.

- [ ] 3. Create `shared/utils/avatar.ts` — DOM-free avatar helpers.
      Keep `getDefaultAvatarUrl(seed?)` returning `/api/avatars/dicebear/...svg` (web relative path, unchanged).
      Keep `resolveAvatarUrl(avatarUrl?, seed?)` unchanged.
      Add `getAvatarPngUrl(seed: string): string` returning `'https://api.dicebear.com/9.x/avataaars/png?seed=' + encodeURIComponent(seed?.trim() || 'guest')`.
      Add `getDefaultAvatarUrlWithBase(seed: string | undefined, apiBase: string): string` returning `apiBase + '/api/avatars/dicebear/' + encodeURIComponent(seed?.trim() || 'guest') + '.svg'`.
      No `window`, `document`, or DOM refs.
      Files: `shared/utils/avatar.ts`
      Verify: `npx tsc --noEmit` passes.

- [ ] 4. Create `shared/utils/presence.ts` — exact copy of `utils/presence.ts` (pure date math, zero DOM).
      Files: `shared/utils/presence.ts`
      Verify: `npx tsc --noEmit` passes.

- [ ] 5. Create `shared/utils/mediaConstants.ts` — pure subset of `utils/mediaUpload.ts`.
      Export: `MAX_MEDIA_UPLOAD_BYTES`, `ALLOWED_CLIENT_MEDIA_MIMES` (as `Set<string>`),
      `normalizeMediaMime(raw: string): string`, `formatFileSize(bytes: number): string`.
      Import `MediaFileData` from `'../../types'` (re-export it too so callers can get it from here).
      No `File`, no `canvas`, no `URL`, no `XMLHttpRequest`, no `fetch`, no `FormData`.
      Files: `shared/utils/mediaConstants.ts`
      Verify: `npx tsc --noEmit` passes.

- [ ] 6. Create `shared/utils/id.ts` — crypto-safe ID generation without `window`.
      Copy `generateUUID` verbatim from `utils.ts` (uses `Math.random`, already portable).
      Rewrite `generateShortID(length = 6)` with try/catch:
      ```ts
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      try {
        const arr = new Uint32Array(length);
        (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function'
          ? crypto
          : { getRandomValues: (a: Uint32Array) => { for (let i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 0xFFFFFFFF) >>> 0; return a; } }
        ).getRandomValues(arr);
        return Array.from(arr, v => chars[v % chars.length]).join('');
      } catch {
        return Array.from({ length }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
      }
      ```
      No `window.crypto` reference — use bare `crypto` global so it works in RN, Node, and browser.
      Files: `shared/utils/id.ts`
      Verify: `npx tsc --noEmit` passes.

- [ ] 7. Create `shared/services/apiClient.ts` — module-level base URL + adapted Gemini functions.
      Module-level `let _apiBase = ''`.
      Exports:
        - `setApiBase(url: string): void` — sets `_apiBase` (strips trailing slash)
        - `getApiBase(): string` — returns `_apiBase`
        - `apiFetch(path: string, init?: RequestInit): Promise<Response>` — calls `fetch(_apiBase + path, init)`
      Then adapt all 4 functions from `services/geminiService.ts`:
        - `generateBotResponse`, `checkModeration`, `polishDraft`, `editChatImage`
        - Replace each `fetch('/api/ai/...')` with `apiFetch('/api/ai/...')`
        - Remove `credentials: 'include'` (mobile won't use cookies; web callers that need it can pass it in `init`)
        - `buildHeaders` helper is internal, same logic as original
      Import `BotType`, `Message` from `'../types'`.
      Files: `shared/services/apiClient.ts`
      Verify: `npx tsc --noEmit` passes.

- [ ] 8. Create `shared/index.ts` — barrel re-export.
      ```ts
      export * from './types';
      export * from './constants/colors';
      export * from './utils/avatar';
      export * from './utils/presence';
      export * from './utils/mediaConstants';
      export * from './utils/id';
      export * from './services/apiClient';
      ```
      Files: `shared/index.ts`
      Verify: `npx tsc --noEmit` passes.

---

## B — Update web to import from `shared/`

- [ ] 9. Add `@shared` alias to `vite.config.ts`.
      In the `resolve.alias` block, add: `'@shared': path.resolve(__dirname, 'shared')`.
      Keep existing `'@': path.resolve(__dirname, '.')`.
      Files: `vite.config.ts`
      Verify: `npm run build` still passes (no consumers yet).

- [ ] 10. Add `@shared` path mapping to `tsconfig.json`.
       In `compilerOptions.paths`, add: `"@shared/*": ["shared/*"]`.
       Keep existing `"@/*": ["./*"]`.
       Files: `tsconfig.json`
       Verify: `npx tsc --noEmit` passes.

- [ ] 11. Replace `utils/avatar.ts` with re-exports from shared.
       New content:
       ```ts
       export {
         getDefaultAvatarUrl,
         resolveAvatarUrl,
         getAvatarPngUrl,
         getDefaultAvatarUrlWithBase,
       } from '@shared/utils/avatar';
       ```
       This keeps the same public API (`getDefaultAvatarUrl`, `resolveAvatarUrl`) for all existing web
       components that import from `utils/avatar`. The two new exports are bonus additions.
       Files: `utils/avatar.ts`
       Verify: `npx tsc --noEmit` passes.

- [ ] 12. Replace `utils/presence.ts` with a re-export from shared.
       New content:
       ```ts
       export { formatLastSeen } from '@shared/utils/presence';
       ```
       Files: `utils/presence.ts`
       Verify: `npx tsc --noEmit` passes.

- [ ] 13. Run `npx tsc --noEmit` and `npm run build` from repo root. Both must pass.
       Fix any type errors before proceeding to mobile scaffolding.
       Verify: both commands exit 0.

---

## C — Scaffold `mobile/`

> All commands in this section run from `c:\Mastermind\ChezaDM` unless noted otherwise.
> Step 14 runs the Expo scaffolder; steps 15–18 install packages; steps 19–32 write config and
> source files. Mobile TypeScript strict mode throughout. No `any` without explanatory comment.

- [ ] 14. Bootstrap Expo app.
       Run from repo root:
       ```
       npx create-expo-app@latest mobile --template blank-typescript
       ```
       This creates `mobile/` with a bare Expo TypeScript template.
       Files: `mobile/` (created by tool)
       Verify: `mobile/package.json` exists and contains `"expo"` in dependencies.

- [ ] 15. Install Expo and React Native core packages inside `mobile/`.
       Run from `mobile/`:
       ```
       npx expo install expo-router expo-dev-client expo-secure-store expo-image expo-crypto react-native-reanimated react-native-gesture-handler @shopify/flash-list nativewind react-native-safe-area-context react-native-screens
       ```
       Files: `mobile/package.json`, `mobile/node_modules/`
       Verify: command exits 0; `mobile/node_modules/expo-router` exists.

- [ ] 16. Install NativeWind's required Tailwind peer inside `mobile/`.
       Run from `mobile/`:
       ```
       npm install --save-dev tailwindcss@3
       ```
       Files: `mobile/package.json`
       Verify: `mobile/node_modules/tailwindcss` exists.

- [ ] 17. Install Lucide and SVG packages inside `mobile/`.
       Run from `mobile/`:
       ```
       npm install lucide-react-native react-native-svg
       ```
       Files: `mobile/package.json`
       Verify: `mobile/node_modules/lucide-react-native` exists.

- [ ] 18. Install Babel module-resolver dev dep inside `mobile/`.
       Run from `mobile/`:
       ```
       npm install --save-dev babel-plugin-module-resolver
       ```
       Files: `mobile/package.json`
       Verify: `mobile/node_modules/babel-plugin-module-resolver` exists.

- [ ] 19. Write `mobile/app.json`.
       Key values:
       - `expo.name`: `"ChezaDM"`
       - `expo.slug`: `"chezadm"`
       - `expo.scheme`: `"chezadm"`
       - `expo.android.package`: `"com.mastermind.chezadm"`
       - `expo.android.versionCode`: `3`
       - `expo.android.adaptiveIcon` using `./assets/adaptive-icon.png` (default from template)
       - `expo.newArchEnabled`: `true`
       - `expo.plugins`: `["expo-router", "expo-secure-store", "react-native-reanimated"]`
       - `expo.experiments.typedRoutes`: `true`
       Files: `mobile/app.json`
       Verify: file is valid JSON; `npx expo config --json` (run from `mobile/`) succeeds.

- [ ] 20. Write `mobile/metro.config.js`.
       ```js
       const { getDefaultConfig } = require('expo/metro-config');
       const { withNativeWind } = require('nativewind/metro');
       const path = require('path');

       const projectRoot = __dirname;
       const repoRoot = path.resolve(projectRoot, '..');

       const config = getDefaultConfig(projectRoot);

       config.watchFolders = [repoRoot];
       config.resolver.nodeModulesPaths = [
         path.resolve(projectRoot, 'node_modules'),
         path.resolve(repoRoot, 'node_modules'),
       ];
       config.resolver.extraNodeModules = {
         '@shared': path.resolve(repoRoot, 'shared'),
       };

       module.exports = withNativeWind(config, { input: './global.css' });
       ```
       Files: `mobile/metro.config.js`
       Verify: file is valid JS; Metro starts without errors when `npx expo start` is run from `mobile/`.

- [ ] 21. Write `mobile/babel.config.js`.
       ```js
       module.exports = function (api) {
         api.cache(true);
         return {
           presets: ['babel-preset-expo'],
           plugins: [
             [
               'module-resolver',
               {
                 root: ['./'],
                 alias: {
                   '@shared': '../shared',
                 },
               },
             ],
             'react-native-reanimated/plugin',
           ],
         };
       };
       ```
       Note: `react-native-reanimated/plugin` MUST be last.
       Files: `mobile/babel.config.js`
       Verify: Babel config loads without error (checked implicitly by Metro start).

- [ ] 22. Write `mobile/global.css`.
       ```css
       @tailwind base;
       @tailwind components;
       @tailwind utilities;
       ```
       Files: `mobile/global.css`
       Verify: file exists (NativeWind picks it up via metro.config.js `input`).

- [ ] 23. Write `mobile/tailwind.config.js`.
       ```js
       /** @type {import('tailwindcss').Config} */
       module.exports = {
         content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
         presets: [require('nativewind/preset')],
         theme: {
           extend: {
             colors: {
               navy: {
                 900: '#050816',
                 800: '#0B111E',
                 700: '#131C2E',
                 600: '#1B273E',
               },
               accent: {
                 DEFAULT: '#007BFF',
                 emerald: '#10B981',
                 orange: '#F97316',
                 rose: '#E11D48',
               },
             },
           },
         },
         darkMode: 'class',
       };
       ```
       Files: `mobile/tailwind.config.js`
       Verify: file is valid JS.

- [ ] 24. Write `mobile/tsconfig.json`.
       ```json
       {
         "extends": "expo/tsconfig.base",
         "compilerOptions": {
           "strict": true,
           "paths": {
             "@shared/*": ["../shared/*"]
           }
         },
         "include": ["**/*.ts", "**/*.tsx", ".expo/types/**/*.d.ts", "expo-env.d.ts"]
       }
       ```
       Files: `mobile/tsconfig.json`
       Verify: `npx tsc --noEmit` from `mobile/` passes (or only errors about missing RN types that resolve after Expo prebuild).

- [ ] 25. Write `mobile/env.d.ts`.
       ```ts
       /// <reference types="expo/types" />

       declare module '*.png' {
         const value: import('react-native').ImageSourcePropType;
         export default value;
       }
       declare module '*.jpg' {
         const value: import('react-native').ImageSourcePropType;
         export default value;
       }

       declare const __DEV__: boolean;
       ```
       Files: `mobile/env.d.ts`
       Verify: file exists; TypeScript can resolve image imports.

- [ ] 26. Write `mobile/.env.example`.
       ```
       # Copy to .env.local — never commit real values
       EXPO_PUBLIC_API_URL=https://your-render-app.onrender.com
       EXPO_PUBLIC_LIVEKIT_URL=wss://your-livekit-server.livekit.cloud
       ```
       Files: `mobile/.env.example`
       Verify: file exists; contains no real secrets.

- [ ] 27. Write `mobile/app/_layout.tsx` — root layout.
       Imports: `GestureHandlerRootView` from `react-native-gesture-handler`, `SafeAreaProvider` from
       `react-native-safe-area-context`, `Stack` from `expo-router`, `useEffect` from `react`,
       `setApiBase` from `@shared/services/apiClient`, `AuthProvider` from `../context/AuthContext`.
       ```tsx
       import { GestureHandlerRootView } from 'react-native-gesture-handler';
       import { SafeAreaProvider } from 'react-native-safe-area-context';
       import { Stack } from 'expo-router';
       import { useEffect } from 'react';
       import { setApiBase } from '@shared/services/apiClient';
       import { AuthProvider } from '../context/AuthContext';
       import '../global.css';

       export default function RootLayout() {
         useEffect(() => {
           setApiBase(process.env.EXPO_PUBLIC_API_URL ?? '');
         }, []);

         return (
           <GestureHandlerRootView style={{ flex: 1, backgroundColor: '#0a0f1e' }}>
             <SafeAreaProvider>
               <AuthProvider>
                 <Stack screenOptions={{ headerShown: false }} />
               </AuthProvider>
             </SafeAreaProvider>
           </GestureHandlerRootView>
         );
       }
       ```
       Files: `mobile/app/_layout.tsx`
       Verify: TypeScript strict-mode check passes (no errors on this file).

- [ ] 28. Write `mobile/app/index.tsx` — root redirect.
       ```tsx
       import { Redirect } from 'expo-router';

       export default function Index() {
         return <Redirect href="/(auth)/login" />;
       }
       ```
       Files: `mobile/app/index.tsx`
       Verify: file compiles without errors.

- [ ] 29. Write `mobile/app/(auth)/_layout.tsx` — auth stack with no header.
       ```tsx
       import { Stack } from 'expo-router';

       export default function AuthLayout() {
         return <Stack screenOptions={{ headerShown: false }} />;
       }
       ```
       Files: `mobile/app/(auth)/_layout.tsx`
       Verify: file compiles without errors.

- [ ] 30. Write `mobile/app/(auth)/login.tsx` — placeholder login screen (no real auth logic yet).
       Uses NativeWind `className` props throughout. Dark background `#0a0f1e`.
       Contains: title text "ChezaDM", subtitle "Sign in to continue", username `TextInput`,
       password `TextInput` (secureTextEntry), "Sign In" `TouchableOpacity` button.
       TODO comment: `// TODO Phase 1 Step 34: wire up auth.ts login function`.
       Keyboard-safe with `KeyboardAvoidingView`.
       Files: `mobile/app/(auth)/login.tsx`
       Verify: file compiles without type errors.

- [ ] 31. Write `mobile/app/(tabs)/_layout.tsx` — bottom tab navigator.
       5 tabs using `Tabs` from `expo-router` and icons from `lucide-react-native`:
       - `chats` → `MessageCircle` icon, label "Chats"
       - `calls` → `Phone` icon, label "Calls"
       - `live` → `Radio` icon, label "Live"
       - `join` → `PlusCircle` icon, label "Join"
       - `friends` → `Users` icon, label "Friends"
       Tab bar style: dark background `#0B111E`, active tint `#007BFF`, inactive tint `#64748B`.
       Files: `mobile/app/(tabs)/_layout.tsx`
       Verify: file compiles without type errors.

- [ ] 32. Write 5 placeholder tab screens.
       Each screen: `View` with `flex: 1`, background `#0a0f1e`, centered `Text` with the tab name.
       - `mobile/app/(tabs)/chats.tsx` — text "Chats"
       - `mobile/app/(tabs)/calls.tsx` — text "Calls"
       - `mobile/app/(tabs)/live.tsx` — text "Live"
       - `mobile/app/(tabs)/join.tsx` — text "Join"
       - `mobile/app/(tabs)/friends.tsx` — text "Friends"
       Files: all 5 files listed above.
       Verify: all 5 compile without type errors.

---

## D — Auth service (mobile)

- [ ] 33. Write `mobile/services/auth.ts`.
       Uses `expo-secure-store` for token/user persistence.
       Storage keys: `'chezadm_token'` and `'chezadm_user'`.
       Base URL: `process.env.EXPO_PUBLIC_API_URL ?? ''`.
       Exports:
       ```ts
       export async function login(username: string, password: string): Promise<{ user: User; token: string }>;
       export async function register(username: string, password: string, name: string): Promise<{ user: User; token: string }>;
       export async function logout(token: string): Promise<void>;
       export async function getStoredToken(): Promise<string | null>;
       export async function getStoredUser(): Promise<User | null>;
       ```
       `login` and `register`: POST to `/api/auth/login` or `/api/auth/register`, Bearer header if
       token already exists, store returned `token` and `user` via `SecureStore.setItemAsync`.
       `logout`: POST to `/api/auth/logout` with Bearer header, then delete both SecureStore keys.
       `getStoredToken`: `SecureStore.getItemAsync('chezadm_token')`.
       `getStoredUser`: parse JSON from `SecureStore.getItemAsync('chezadm_user')` or null on error.
       Import `User` from `@shared/types`.
       Files: `mobile/services/auth.ts`
       Verify: `npx tsc --noEmit` from `mobile/` passes for this file.

- [ ] 34. Write `mobile/context/AuthContext.tsx`.
       Exports: `AuthProvider`, `useAuth` hook.
       State: `user: User | null`, `token: string | null`, `isLoading: boolean`.
       On mount: load token + user from SecureStore via `getStoredToken` / `getStoredUser`.
       `login(username, password)`: calls `auth.login`, updates state.
       `logout()`: calls `auth.logout(token)`, clears state.
       `register(username, password, name)`: calls `auth.register`, updates state.
       Files: `mobile/context/AuthContext.tsx`
       Verify: `npx tsc --noEmit` from `mobile/` passes for this file.

---

## E — WS client (mobile)

- [ ] 35. Write `mobile/services/wsClient.ts`.
       No external WS library — uses the global `WebSocket` (available in React Native).
       Module-level state: `ws: WebSocket | null`, `token: string | null`, `pingInterval: ReturnType<typeof setInterval> | null`, `reconnectTimeout: ReturnType<typeof setTimeout> | null`, `backoffMs: number`, `listeners: Map<string, Set<Function>>`.
       Derives WS URL from `EXPO_PUBLIC_API_URL`: replace `https://` → `wss://`, `http://` → `ws://`, append `/ws`.
       On open: sends `{ type: 'AUTH', token }`.
       On AUTH_OK: resets `backoffMs` to 1000, starts 25s PING interval.
       On close/error: clears ping, schedules reconnect with exponential backoff (double each attempt, cap 30 000 ms).
       AppState listener (import from `react-native`): when transitioning to `'active'` and `ws` is null or `ws.readyState > 1`, call `connect(token)`.
       On reconnect: after AUTH_OK emits synthetic `{ type: 'reconnected' }` event to all `'reconnected'` listeners.
       Exports:
       ```ts
       export function connect(authToken: string): void;
       export function disconnect(): void;
       export function send(msg: object): void;
       export function addListener(type: string, cb: (data: unknown) => void): void;
       export function removeListener(type: string, cb: (data: unknown) => void): void;
       ```
       No `any` types — incoming messages typed as `{ type: string; [key: string]: unknown }`.
       Files: `mobile/services/wsClient.ts`
       Verify: `npx tsc --noEmit` from `mobile/` passes for this file.

---

## F — Windows setup doc

- [ ] 36. Write `mobile/SETUP_WINDOWS.md`.
       Sections:
       1. **Prerequisites** — JDK 17 (Temurin/Eclipse, not Oracle), exact `JAVA_HOME` env var instruction for Windows, Android Studio with SDK 34, NDK (side-by-side, latest), Build Tools 34.x. `ANDROID_HOME` and `ANDROID_SDK_ROOT` both set to the SDK path (e.g. `C:\Users\<You>\AppData\Local\Android\Sdk`). Add `%ANDROID_HOME%\platform-tools` to `PATH`.
       2. **USB debugging** — enable Developer Options (tap Build Number 7 times), enable USB debugging, trust PC prompt.
       3. **Install dependencies** — from repo root: `npm install`; from `mobile/`: `npm install`.
       4. **Create `.env.local`** — copy `.env.example`, fill in `EXPO_PUBLIC_API_URL` (the Render URL) and `EXPO_PUBLIC_LIVEKIT_URL`.
       5. **Run on device** — `cd mobile && npx expo run:android` (first run builds native code, ~5 min); subsequent: `npx expo start --dev-client`.
       6. **Troubleshooting** — `adb devices` to verify device visible; Metro port conflict (`--port 8082`); Gradle heap (`GRADLE_OPTS=-Xmx4g`); SDK license accept (`sdkmanager --licenses`).
       Files: `mobile/SETUP_WINDOWS.md`
       Verify: file exists and is readable.

---

## G — Final verification

- [ ] 37. Run `npx tsc --noEmit` from `c:\Mastermind\ChezaDM`.
       Expected: 0 errors. Fix any errors before marking done.
       Verify: command exits 0.

- [ ] 38. Run `npm run build` from `c:\Mastermind\ChezaDM`.
       Expected: Vite build completes with 0 errors. Fix any errors before marking done.
       Verify: `dist/index.html` exists after build.

- [ ] 39. Write `c:\Mastermind\ChezaDM\.agents\tasks\phase1-summary.md`.
       Sections: files created/changed (grouped by area), issues found and fixed during implementation,
       how to test on a physical Android device (steps 1–5 from SETUP_WINDOWS.md condensed),
       what Phase 2 needs (auth wiring, real chat screens, WS context hook).
       Verify: file exists and is populated.

---

## Sequencing notes and risks

**Order matters:**
- Steps 1–8 (create `shared/`) must complete before steps 9–12 (web re-exports) so the alias targets exist.
- Steps 9–12 must pass `tsc --noEmit` (step 13) before writing any mobile files.
- Steps 14–18 (Expo install) must complete before steps 19–36 (write mobile files) since some file contents reference installed packages.
- Step 34 (`AuthContext`) imports from step 33 (`auth.ts`); write auth.ts first.
- Step 27 (`_layout.tsx`) imports `AuthProvider` from step 34; write AuthContext before the layout.

**Risks:**
- `create-expo-app` may already generate `app.json`, `metro.config.js`, `babel.config.js`, `tsconfig.json`. Overwrite them entirely with the versions specified in steps 19–24; do not merge.
- NativeWind v4 requires `nativewind/preset` in `tailwind.config.js` and `withNativeWind` wrapper in `metro.config.js`. If the installed NativeWind version is v2, the API differs — verify `nativewind` package.json version after install and adjust preset import if needed.
- Metro `watchFolders` on Windows: use `path.resolve` (not string literals with backslashes).
- The web `tsconfig.json` has `"lib": ["ES2022", "DOM", "DOM.Iterable"]`. Files under `shared/` are included in the web compilation because tsconfig has no `include` restriction. Ensure `shared/` files reference no DOM types — they must stay clean so they also compile cleanly under the mobile tsconfig which has no `DOM` lib.
- `babel-plugin-module-resolver` alias `'@shared': '../shared'` is relative to the mobile project root, not the file being compiled. This is correct for Babel.
