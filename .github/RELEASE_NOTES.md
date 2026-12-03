## Mode Floorplan 1.32.0

- **Refresh data**: Edit menu re-pulls live NPU Info catalogs without reloading the floorplan.
- **Demo scene sync**: Global, floor scenes, plates, and lights stay aligned in demo (sticky green On-colour slits).
- **New without NPU**: blank Connection credentials; offline manual Add Light / Scene / Plate.
- **Maintainability**: shared `projectSeed` + `hostApi` boundaries across Electron and Capacitor.
- **Real plate presses**: ordered `$BTNSTATE` short / hold / release with serialized HTTP TX.

### Downloads

- Windows: `Mode-Floorplan-Setup-1.32.0.exe`
- Linux: `Mode-Floorplan-1.32.0.AppImage`, `Mode-Floorplan-1.32.0.deb`
- Android (sideload debug, separate prerelease): `Mode-Floorplan-1.32.0-debug.apk`

Auto-updates read the public feed at `AxiumDND/Mode-Floorplan-releases`. See `docs/auto-updates.md`.
