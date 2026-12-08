# Mode Floorplan

**Version 1.32.16**

Mode Floorplan places lights and related controls on floor-plan images and sends commands to an eDin+ system. The desktop app is Electron. A Capacitor Android shell loads the same renderer for tablet testing.

Connection is HTTP to the NPU web gateway (`http://<ip>/gateway?`) or raw TCP on port 26. Projects are `.modefloorplan` packages (a zip of `settings.json` plus floor images). The desktop file association is `.modefloorplan` (`application/x-modefloorplan` on Linux).

Packaged desktop builds check for updates on launch, and from Settings → **Check for updates**, against the public feed `AxiumDND/Mode-Floorplan-releases`. Unpackaged `npm start` skips that check. Details: [`docs/auto-updates.md`](docs/auto-updates.md).

How to use the running app is in [Using the app](#using-the-app) and the full guide [`docs/USER-GUIDE.md`](docs/USER-GUIDE.md).

## Prerequisites

### Desktop

- **Node.js 20 or newer.** `@capacitor/cli` requires Node `>=20`. The GitHub workflows use **Node.js 22**.
- **npm** (this repo has `package-lock.json`).

`npm install` installs Electron 31, electron-builder, and the Capacitor packages declared in `package.json`.

### Android debug APK

Only needed to build the tablet shell:

- **JDK 17 or newer.** [`.github/workflows/publish-android-debug.yml`](.github/workflows/publish-android-debug.yml) uses Temurin **21**.
- **Android SDK** with `platforms;android-35` and `build-tools;35.0.0` (`compileSdk` / `targetSdk` 35, `minSdk` 29 in [`android/variables.gradle`](android/variables.gradle)).
- `ANDROID_HOME` pointing at that SDK. The Gradle build reads `sdk.dir` from `android/local.properties` (gitignored).

The Android project uses the Gradle wrapper **8.11.1** and Android Gradle Plugin **8.7.2**. `npm run android:apk` runs `android/gradlew`.

### Optional icons

`npm run icons:generate` needs **Python 3** and **Pillow**. It is not required to run or package the app. The script is [`scripts/generate-app-icons.py`](scripts/generate-app-icons.py).

## Setup

From the repository root:

```bash
npm install
```

The release and Android workflows use `npm ci` instead, which installs exactly from `package-lock.json`.

## Run

```bash
npm start
```

That script is `node ./node_modules/electron/cli.js .`. It opens the Electron app.

While unpackaged, working data is the repo directory `userData/` (`settings.json`, floor images, `session.json`, `floorplan.log`). Those files are gitignored. A packaged build uses Electron’s user-data folder under `floorplan-data` instead (`main.js`).

A first launch, and any launch that does not restore a project file, starts in demo mode. On desktop, the last `.modefloorplan` path is stored in `session.json` and reopened when the file is still on disk. See [Using the app](#using-the-app).

## Test

```bash
npm test
```

That script is `node --test test/*.test.js`. The release workflow runs it before packaging.

## Build

### Desktop installers (Electron)

```bash
npm run dist
```

That script is `electron-builder`. It writes installers to `dist/` (gitignored) for the OS you are running, using the Windows and Linux targets below. It does not upload a release.

Targets in the `build` section of `package.json`:

| OS | Target | Artifact |
| --- | --- | --- |
| Windows | NSIS | `dist/Mode-Floorplan-Setup-<version>.exe` |
| Linux | AppImage and deb | `dist/Mode-Floorplan-<version>.AppImage` and `dist/Mode-Floorplan-<version>.deb` |

For 1.32.16 those names are `Mode-Floorplan-Setup-1.32.16.exe`, `Mode-Floorplan-1.32.16.AppImage`, and `Mode-Floorplan-1.32.16.deb`.

`appId` is `com.modelighting.mode-floorplan`. `productName` is `Mode Floorplan`. Icons come from `assets/icon.ico` (Windows) and `assets/icon.png` (Linux).

[`.github/workflows/release.yml`](.github/workflows/release.yml) builds on a `v*` tag (tags ending in `-android-debug` are excluded). It runs `npm ci`, `npm test`, then `npx electron-builder --win` on `windows-latest` and `npx electron-builder --linux --publish never` on `ubuntu-latest`. The release job uploads those artifacts, including `latest.yml` / `latest-linux.yml` for electron-updater, to the private GitHub Release and mirrors them to `AxiumDND/Mode-Floorplan-releases` when `RELEASES_REPO_TOKEN` is set.

### Android (Capacitor)

The Android tree is a debug/test shell (`minSdk` 29 / Android 10+). `android/app/build.gradle` sets `versionName` `1.32.16-android-debug` and `versionCode` 149. Capacitor config is [`capacitor.config.json`](capacitor.config.json): `appId` `com.modelighting.modefloorplan`, `webDir` `www`, cleartext HTTP allowed for LAN NPUs.

Point Gradle at the SDK, then build:

```bash
export ANDROID_HOME=/path/to/Android/Sdk
export ANDROID_SDK_ROOT="$ANDROID_HOME"
echo "sdk.dir=$ANDROID_HOME" > android/local.properties

npm run android:apk
```

Scripts in `package.json`:

| Script | What it runs |
| --- | --- |
| `npm run android:prepare` | `node ./scripts/prepare-android-web.mjs` — copies `index.html`, `assets/`, styles, modules, and the renderer scripts into `www/` (gitignored). Electron-only scripts are left out. |
| `npm run android:sync` | `android:prepare`, then `npx cap sync android` |
| `npm run android:apk` | `android:sync`, then `cd android && ./gradlew assembleDebug` |

The debug APK is:

`android/app/build/outputs/apk/debug/app-debug.apk`

Shell behaviour, the launcher icon, and the public prerelease upload are in [`android/README.md`](android/README.md). The workflow [`.github/workflows/publish-android-debug.yml`](.github/workflows/publish-android-debug.yml) builds that APK on Ubuntu (Node 22, Temurin 21, platform 35) and uploads it as a **prerelease** named `Mode-Floorplan-1.32.16-debug.apk`. The tag must end in `-android-debug`. That upload does not replace the desktop `latest.yml` feed.

## Project structure

```
main.js                  Electron main process
index.html               App window
debug.html               NPU debug window (Settings → Debug on desktop)
package.json             Version, npm scripts, electron-builder config
capacitor.config.json    Capacitor Android shell
assets/                  Icons and bundled demo plans (assets/demo/)
src/Modules/             Plan UI: lights, scenes, pages, plates, sensors
src/Scripts/             Electron main helpers, preload, renderer, Capacitor adapter
src/styles/              CSS
src/vendor/              Bundled JSZip for the Android project opener
android/                 Capacitor Android project (Gradle)
scripts/                 Web-asset copy, icon generator, update-check probe
test/                    node:test files (npm test)
docs/                    User guide, auto-updates, eDin+ gateway notes
.github/workflows/       Desktop release, Android debug APK, public mirror
.github/RELEASE_NOTES.md Notes attached to the 1.32.16 release
```

`www/` is created by `android:prepare`. `dist/` is the electron-builder output. Both are gitignored, as are `userData/*` and `android/local.properties`.

`scripts/verify-update-on-open.js` is a manual Electron probe against the public update feed. It is not an npm script.

## Using the app

Settings is the gear at the top left. Edit is the pencil at the bottom left (`Edit plan`). Both panels slide in from the left.

The Edit panel’s **Add to floor** buttons are **Add Light**, **Add Scene**, **Add Scenes**, **Add Plate**, **Add Sensor**, and **Add Page**.

- A first launch loads **demo mode** (Ground floor and First floor, bundled plans in `assets/demo/`, offline fake lights and scenes). The **Demo mode** badge is visible while that data is loaded.
- On desktop, `session.json` in the data directory stores the last session. If it names a `.modefloorplan` file that still exists, the next launch reopens it. An untitled **New** project is not restored; the next launch is demo again. **Show demo data** reloads the bundled demo.
- The Android shell starts in demo mode every time. **New** or **Open…** enables the HTTP NPU path. **Save**, **Save As…**, **Load image**, **Check for updates**, and **Debug** are hidden; **Close app** quits. Connection type on that shell is HTTP. Live events still use TCP port 26 (`ModeTcpSocket`).

Projects, connection, password storage, lights, scene buttons, and page buttons are written up in [`docs/USER-GUIDE.md`](docs/USER-GUIDE.md).

## Current status

The version in `package.json` is **1.32.16**. The same number is the Android `versionName` suffix (`1.32.16-android-debug`) and the filenames in [`.github/RELEASE_NOTES.md`](.github/RELEASE_NOTES.md).

What that release notes file records for 1.32.16:

- Android multi-NPU / TCP: CapacitorHttp for Info and `/gateway`, ModeTcpSocket disconnect awaited before reconnect, and per-host live-event dots in the header.
- Scenes area labels and catalog host aliases.
- Android Settings hides Update, Debug, Save, and Load image. The connection-type control is HTTP-only; TCP 26 events stay on ModeTcpSocket.
- Wider tablet settings panel and larger Connection / menu hit targets.

Desktop installers from that release are the Windows NSIS setup and the Linux AppImage and deb named above. The Android debug APK is a separate prerelease, not the desktop auto-update feed.

Gateway command notes used by the channel and scene code are in [`docs/gateway-interface.md`](docs/gateway-interface.md), [`docs/gateway-interface-vol2.md`](docs/gateway-interface-vol2.md), and [`docs/gateway-interface-vol3.md`](docs/gateway-interface-vol3.md).

License in `package.json` is ISC.
