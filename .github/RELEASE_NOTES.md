## Mode Floorplan 1.32.1

- **Android 10 tablet optimisations**: cheaper letterbox/glow filters under Capacitor + coarse pointer; desktop visuals unchanged.
- **Floor memory**: only the active floor keeps stage + blurred backdrop bitmaps; unload when switching (incl. Global).
- **Image URLs**: stable revision tokens instead of Date.now() cache-bust on every render.
- **Layout**: rAF-coalesce ResizeObserver stage layout; CSS contain on floor layers; Android WebView hardware accelerate / no overscroll zoom.

### Downloads

- Windows: `Mode-Floorplan-Setup-1.32.1.exe`
- Linux: `Mode-Floorplan-1.32.1.AppImage`, `Mode-Floorplan-1.32.1.deb`
- Android (sideload debug, separate prerelease): `Mode-Floorplan-1.32.1-debug.apk`

Auto-updates read the public feed at `AxiumDND/Mode-Floorplan-releases`. See `docs/auto-updates.md`.
