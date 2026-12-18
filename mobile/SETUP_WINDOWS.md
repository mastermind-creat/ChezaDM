# Windows Setup — ChezaDM Mobile (Expo)

## 1. Prerequisites

### JDK 17 (Temurin — not Oracle)
- Download from https://adoptium.net/temurin/releases/?version=17
- Install, then set the env var in PowerShell (run as Admin):
  ```powershell
  [System.Environment]::SetEnvironmentVariable("JAVA_HOME", "C:\Program Files\Eclipse Adoptium\jdk-17.x.x.x-hotspot", "Machine")
  ```
- Verify: `java -version` → should print `openjdk 17`

### Android Studio + SDK
- Download from https://developer.android.com/studio
- During install, include: **Android SDK**, **Android SDK Platform**, **Android Virtual Device**
- After install, open **SDK Manager** (Tools → SDK Manager) and install:
  - SDK Platform: **Android 14 (API 34)**
  - SDK Build-Tools: **34.x**
  - NDK (Side by side): latest
- Set env vars (PowerShell as Admin):
  ```powershell
  [System.Environment]::SetEnvironmentVariable("ANDROID_HOME", "$env:LOCALAPPDATA\Android\Sdk", "Machine")
  [System.Environment]::SetEnvironmentVariable("ANDROID_SDK_ROOT", "$env:LOCALAPPDATA\Android\Sdk", "Machine")
  ```
- Add platform-tools to PATH:
  ```powershell
  $old = [System.Environment]::GetEnvironmentVariable("Path","Machine")
  [System.Environment]::SetEnvironmentVariable("Path", "$old;$env:LOCALAPPDATA\Android\Sdk\platform-tools", "Machine")
  ```
- Restart your terminal after setting env vars. Verify: `adb --version`

## 2. Enable USB debugging on your phone

1. Go to **Settings → About phone → Software info**
2. Tap **Build number** 7 times → "You are now a developer"
3. Go to **Settings → Developer options**
4. Enable **USB debugging**
5. Connect phone via USB → accept the "Trust this computer" prompt
6. Verify: `adb devices` should list your device

## 3. Install dependencies

From the **repo root** (`c:\Mastermind\ChezaDM`):
```powershell
npm install
```

From the **mobile folder** (`c:\Mastermind\ChezaDM\mobile`):
```powershell
npm install
```

## 4. Create .env.local

```powershell
Copy-Item mobile\.env.example mobile\.env.local
```

Edit `mobile\.env.local` and fill in:
```
EXPO_PUBLIC_API_URL=https://chezadm.onrender.com
EXPO_PUBLIC_LIVEKIT_URL=wss://chezadm-5wznoo8q.livekit.cloud
```

## 5. First run (builds native Android code)

```powershell
cd mobile
npx expo run:android
```

This takes ~5 minutes the first time (Gradle downloads and compiles).  
The app will install and launch on your connected device.

## 6. Subsequent runs (fast refresh)

```powershell
cd mobile
npx expo start --dev-client
```

Scan the QR code with the Expo Dev Client app, or press `a` to launch on the connected Android device.

## Troubleshooting

| Problem | Fix |
|---|---|
| `adb devices` shows nothing | Revoke USB debugging authorizations on phone, reconnect |
| Metro port conflict | `npx expo start --dev-client --port 8082` |
| Gradle out of memory | Set `GRADLE_OPTS=-Xmx4g` in env |
| SDK license not accepted | Run `sdkmanager --licenses` from `%ANDROID_HOME%\cmdline-tools\latest\bin\` |
| `JAVA_HOME` not found | Restart terminal after setting env var; check path has no trailing slash |
| Build fails with `Could not find react-native` | Run `npm install` from inside `mobile/` |
| `Unable to resolve "@react-native/virtualized-lists"` | From `mobile/`, run `npm install` then `npx expo start --dev-client --clear` |
| `TypeError: Cannot read property 'NativeModule' of undefined` / `"main" has not been registered` | From `mobile/`, run `Remove-Item -Recurse -Force node_modules, .expo, android -ErrorAction SilentlyContinue; npm install --legacy-peer-deps; npx expo install --fix; npx expo prebuild --clean; npx expo run:android`, then `npx expo start --dev-client --clear` |
