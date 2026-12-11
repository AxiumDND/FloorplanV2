# Using Mode Floorplan

User guide for **version 1.32.17**. Install, run, and build steps are in the [README](../README.md). Android build details are also in [`android/README.md`](../android/README.md).

## Demo mode and projects

A first launch, and any desktop launch that does not restore a project file, starts in **demo mode**: two demo floors (Ground floor and First floor), a couple of lights per room, example scene and floor buttons, and the bundled plans from `assets/demo/`. A compact **Demo mode** badge shows while demo data is loaded.

On the desktop app, the data directory holds `session.json` next to `settings.json`. If that session is a `.modefloorplan` file and the file is still on disk, the next launch reopens it (`restoreLastSession` in `src/Scripts/mainFunctions.js`). An untitled project is not restored; the next launch loads the demo again.

The Android shell starts in demo mode each time it opens. It does not write `session.json`.

### Projects (`.modefloorplan`)

Open the **Settings** gear (top-left, next to minimize). The panel slides in from the left. The Edit tools panel (pencil, bottom-left, **Edit plan**) slides in the same way.

- **New** starts a blank untitled project (clears the open path and working overlays/images).
- **Open…** / **Save** / **Save As…** work with `.modefloorplan` files (a zip package of `settings.json` plus `floor-N-image.png` images). Electron dialogs filter to that extension.
- Packaged projects omit machine-bound passwords; re-enter a password after opening on another machine if needed.
- **Show demo data** reloads the bundled demo even if a project was open.
- Working edits during a desktop session still use `userData/settings.json` and floor images; commit them to a project file with Save / Save As. A packaged build keeps that working copy in the Electron user-data folder under `floorplan-data`, separate from a source checkout.

On Android, **Open…** uses the file picker. **Save**, **Save As…**, **Load image**, **Check for updates**, and **Debug** are hidden. **Close app** is shown. **New** or **Open…** leaves demo mode and enables the HTTP NPU path. Live scene and light feedback still uses TCP port 26 beside HTTP control.

## Connecting to the system

The **Connection** section (and **Connection…** popup) appears in Settings only after **New** or **Open…** — demo mode stays offline with fake lights/scenes and hides that UI.

Under **Connection**:

- **Connection type**: **HTTP** (default) or **TCP**. HTTP POSTs to `http://<ip>/gateway?` (needs the NPU web server, on by default). TCP opens a raw session on port 26 (needs **Enable gateway control** under the NPU's Network services). The HTTP request itself does not carry events; a TCP session does. With HTTP control, the desktop app and the Android shell also open a TCP 26 event monitor (see Scene buttons). On Android the connection-type control is HTTP only; TCP 26 events stay on the `ModeTcpSocket` plugin.
- **IP Address** of the NPU.
- **Username** and **Password**: the eDIN+ user account. Leave both empty to connect as the Public guest. They cannot contain commas or semicolons.

Click **Save and Connect**. The app connects when a real project loads. The header status dot is green when connected, amber while connecting and red on a connection or login failure. The Settings panel shows the detail, including which user the system accepted.

Login uses the gateway `$USER,<user-name>,<password>;` command and checks the `!USERERR` reply. Over HTTP it is sent at the start of every request (HTTP keeps no session); over TCP it is sent once after `!GATRDY;`. A wrong username or password stops the connection rather than falling back to Public.

## Settings and password storage

The live working copy on desktop lives in `userData/settings.json` (connection, floors, lights, scene buttons, page buttons). Every change is written to a temporary file in the same folder, flushed, then renamed over `settings.json`, so a crash or power cut leaves the previous complete file. Floor images stay beside it as `floor-N-image.png`. Durable projects are the `.modefloorplan` files you Save.

The password is never written in clear text and never sent to the app window. It is encrypted with Electron `safeStorage` (Windows DPAPI, macOS Keychain, or the Linux keyring) and only the encrypted value is stored in `settings.json`. Settings shows only whether a password is saved: leave the field blank to keep it, enter a new one to replace it, or tick **Remove saved password**. Changing the username without entering a password clears the saved one.

If `safeStorage` is unavailable (on Linux, no keyring, or only the plain-text fallback), Settings says so, the password field is disabled and saving a password is refused. Nothing is written to disk. Connecting without a username and password still works.

An older `settings.csv` is migrated when present: floors, lights, scene buttons, page buttons and connection details are copied, the password is moved into `safeStorage`, the password is blanked in the old file and it is renamed to `settings.csv.migrated` (a backup of everything else). If `safeStorage` is unavailable at that moment, everything except the password is migrated, the connection reports why it cannot sign in, and the old file is left untouched until the keyring is available on a later launch, when the password is moved and the old file is blanked. If you do not need that password, save the connection again with the password removed and the old file is blanked.

Run the tests with `npm test` (see the [README](../README.md)).

## Android tablet (Capacitor debug)

A Capacitor Android shell loads the same renderer (minSdk 29). Demo mode works offline; **New** enables HTTP NPU. Build a sideloadable debug APK with `npm run android:apk` (see the [README](../README.md) and [`android/README.md`](../android/README.md)). Electron desktop packaging is unchanged.

## Using the app

The Edit panel’s **Add to floor** buttons are **Add Light**, **Add Scene**, **Add Scenes**, **Add Plate**, **Add Sensor**, and **Add Page**.

- Floor buttons switch the plan. Names and the floor count are saved from Settings.
- **Load image** stores a PNG for the current floor as `userData/floor-N-image.png`. On Android this button is hidden.
- Demo house plans ship in `assets/demo/floor-1-image.png` (ground) and `assets/demo/floor-2-image.png` (first). They load in demo mode and again when you choose **Show demo data**; you can also load your own PNGs with **Load image** on desktop.
- Lights start locked. **Unlock** allows dragging (lights, scene buttons, and floor page buttons keep the grab under the cursor). A drag saves the new position.
- **Add Light** creates a light on the current floor and saves it (when unlocked, the editor opens so you can name it and choose an icon).
- While unlocked, each light shows a dark edit chip with a white pencil and a **Duplicate** control (overlapping squares; double-click also opens edit) for name, icon, circuit type (normal dimming or colour RGB/RGBW), **Address** (three-digit MBus `001`–`511`), **Device ID** (select of lighting device codes), and **Channel**. Duplicate copies those settings onto a new light on the same floor, offset so it does not stack. **Delete** in the edit panel removes the light from the plan (after confirm).
- PIR sensors use the same unlock chip (pencil + **Duplicate**): bind **NPU host**, **Address**, and **Device ID** (input channel is always **1**). Duplicate copies the binding onto a new sensor on the same floor, offset clear of other plan objects (live Occupied/Empty is re-queried, not copied).
- Scene buttons likewise show an unlock pencil: choose an **Area** then a **Scene** from the NPU catalog. The editor waits for Vol 3 Info (`GET /info?what=levels`, `Content-Type: application/csv`) before filling pickers (shows “Loading areas…” rather than an empty list). After **Open**, the machine-local password is kept when the project username matches so Info admin export can authenticate. Demo mode keeps a fake Day / Evening / Night / Off list. **Delete** removes the scene button from the plan (after confirm).
- Light icons are grey when off; normal dimmers turn yellow and brighten with level; colour circuits show the live RGB/RGBW colour.
- Every light is one lighting channel on the eDIN+ system: **Address** = MBus address (1-511), **Device ID** = module device code, **Channel** = channel number. A light with a missing or out-of-range value shows grey with a dashed edge ("No channel assigned") and sends nothing.
- Hovering a light sends `?CHANLEVELX,<address>,<device ID>,<channel>;`. The `!CHANLEVELX` reply (also `!CHANLEVEL` and the `!CHANFADE` event) sets the light's brightness; `!CHANSTOP` re-queries it and a non-zero `!CHANERR` outlines the light in red. Replies arrive as a `tcp-message` event on `document` (for both HTTP and TCP).
- While the plan is locked, the hover panel has an on/off switch and a 0-100% slider (it stays usable when you move the pointer into it, and stacks above other lamps). Releasing them sends `$CHANFADE,<address>,<device ID>,<channel>,<level 0-255>,500;`. Switching on restores the last non-zero level (255 if none).
- When a floor image does not fill the window, a blurred cover-stretched copy fills the letterbox margins behind the sharp plan.
- The top floor-switcher bar hides when you click minimize (settings/minimize chrome stay available).
- Over TCP the app also sends `$EVTOUT,1;` after connecting so output events (`!CHANFADE`, `!CHANSTOP`) keep lights in step with other controllers. The HTTP gateway request itself carries no events; with HTTP control a separate TCP 26 monitor is used (see Scene buttons).
- Only documented gateway commands are used ([`gateway-interface.md`](gateway-interface.md) Channel API, vol 2 events and live levels). The channel logic is in `src/Modules/lightChannel.js`.

## Scene buttons

A scene button triggers one eDIN+ scene.

- **Add**: click the pencil icon (bottom-left) then **Add Scene**. A blue "New Scene" button appears on the current floor, grey with a dashed edge because it has no scene yet.
- **Edit**: click **Unlock**, drag the button into place, then use the pencil badge (or double-click) to set its **Name**, **Area**, and **Scene** from the catalog and click **Save**. **Delete** removes it from the plan. Dragging and edits are saved to `userData/settings.json`.
- **Trigger / Master level**: while the plan is locked, click/tap a scene button to open its control menu (same click/tap pattern as lights — no hover). The menu has a recall on/off switch and a Master slider (same colour-pip styling as lights). Turning recall on sends `$SCNRECALL,<scene>;` then `?SCN,<scene>;` so the button shows the real state: yellow when the scene is active. Releasing the Master slider sends `$SCNRECALLX,<scene>,<level 0–255>,500;` then `?SCN,<scene>;`. Pointer-down outside dismisses the menu; sliders stay usable while open.
- **Edit levels**: press-and-hold a locked scene button to open a popup with a brightness slider per channel (plus − / + **1%** nudge buttons). Load uses `?SCNSET` / `?SCNSETNAMES`; Save writes the full offline scene-set transaction (`$SCNSET` … optional `$SCNFADE` … `$SCNEND`, gateway vol 3 §4). Demo mode invents several named channels per room (Day/Evening/Night/Off levels) with no NPU; demo Saves stick until reload / Show demo data.
- Opening the control menu queries `?SCN,<scene>;`. Replies (`!SCN`, and the `!SCNSTATE` event) arrive as `tcp-message` and drive the Master slider. With **HTTP control** (default), a short-lived TCP **26 event monitor** enables `$EVTSCN` (and `$EVTOUT`) on the primary host so yellow active highlights follow scenes recalled elsewhere; after connect / monitor listen the app seeds state with `?SCN` over HTTP. Legacy TCP control still enables `$EVTSCN` on the command socket. Demo mode never opens TCP. Active matching uses numeric Area/Scene ids (not invented names).
- A scene that does not exist on the system is acknowledged but does nothing (gateway behaviour), so the button stays inactive. Scene recall / master level are in `src/Modules/sceneButton.js`; level programming is in `src/Modules/sceneLevels.js`.

## Page buttons

A page button switches the panel to another page (one of the floor tabs). The eDIN+ GATEWAY documentation ([`gateway-interface.md`](gateway-interface.md) vols 1-3) has no page or panel navigation command, so this is in-app navigation only and sends nothing to the gateway.

- **Add**: click the pencil icon (bottom-left) then **Add Page**. A green "New Page" button appears on the current page, grey with a dashed edge because it has no target yet.
- **Edit**: click **Unlock**, drag the button into place, then double-click it to set its **Name** and the page it **Opens** (chosen from your floor names), and click **Save**. **Delete** removes the page button from the plan (after confirm). Dragging and edits are saved to `userData/settings.json`.
- **Use**: click **Lock**, then click the button to jump to its target page. If the target page no longer exists (fewer floors configured), the button turns grey and does nothing.
- The logic is in `src/Modules/pageButton.js`; the on-screen behaviour is in `src/Modules/pageManagement.js`.
