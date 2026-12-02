# Mode Floorplan — Android (Capacitor)

Debug / test shell for tablets (**minSdk 29 / Android 10+**). Not a Play Store release.

## Build a sideloadable debug APK

Requires JDK 17+ and Android SDK (platform 35 + build-tools).

```bash
# From repo root
export ANDROID_HOME=/path/to/Android/Sdk
export ANDROID_SDK_ROOT="$ANDROID_HOME"
echo "sdk.dir=$ANDROID_HOME" > android/local.properties

npm install
npm run android:apk
```

APK output:

`android/app/build/outputs/apk/debug/app-debug.apk`

Other scripts:

- `npm run android:prepare` — copy shared web assets into `www/`
- `npm run android:sync` — prepare + `npx cap sync android`

## What this shell includes

- Shared renderer (HTML/CSS/modules) via Capacitor WebView
- Capacitor `window.myAPI` adapter (`src/Scripts/capacitorAdapter.js`)
- Starts in **demo mode** with bundled floor plans
- **New** project enables **HTTP** NPU gateway (TCP not yet)
- Cleartext HTTP allowed for LAN NPUs

Electron desktop packaging is unchanged.
