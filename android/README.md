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
- **Open…** uses Capawesome FilePicker with `readData` (`.modefloorplan` → JSZip unpack + blob floor images)
- **New** / **Open** project enables **HTTP** NPU gateway + Info catalog (`GET /info`)
- Live scene/light feedback via **TCP 26** (`ModeTcpSocket` plugin) beside HTTP control
- Shared ~10″ tablet touch targets (`touch-targets.css`) — same look as PC, larger hits
- Immersive fullscreen (hide system bars); **Settings → Close app** exits
- Cleartext HTTP allowed for LAN NPUs

## App icon

Launcher / adaptive icons use **Plan Grid + Light** (charcoal background, white M-shaped floorplan outline with hall on top / bays downward, warm yellow on-dot). Sources:

- Vector master: `assets/app-icon.svg`
- Regenerator: `python3 scripts/generate-app-icons.py` (writes `assets/icon.png`, `assets/icon.ico`, and `mipmap-*`)

Adaptive layers: `ic_launcher_background` (`#1A1A1C`) + `mipmap/ic_launcher_foreground`.

Electron desktop packaging uses the same mark via `assets/icon.ico` / `assets/icon.png`.

## Publish to public Releases (prerelease only)

GitHub Actions workflow **Publish Android debug APK** (`.github/workflows/publish-android-debug.yml`) builds the APK and uploads it to `AxiumDND/Mode-Floorplan-releases` as prerelease tag `v1.29.0-android-debug` using `RELEASES_REPO_TOKEN`. It sets `--prerelease --latest=false` and never uploads `latest.yml`.

```bash
gh workflow run publish-android-debug.yml --ref <branch> -f tag=v1.32.13-android-debug
# Or push tag: git tag -f v1.32.13-android-debug && git push origin v1.32.13-android-debug --force
```
