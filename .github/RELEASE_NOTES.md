## Mode Floorplan 1.3.0

- **Mode Floorplan naming**: product, window title, installers, and desktop shortcuts are now Mode Floorplan (`Mode-Floorplan-Setup-*.exe`, `Mode-Floorplan-*.AppImage` / `.deb`).
- **Check on launch**: packaged builds check for updates against the public feed `AxiumDND/Mode-Floorplan-releases` and offer Download and install or Later.
- **Public release mirror**: tagging a release builds Windows/Linux artifacts, attaches them to the private `FloorplanV2` tag release, and mirrors the same files (including updater metadata) to `Mode-Floorplan-releases` when `RELEASES_REPO_TOKEN` is set.

### Downloads

- Windows: `Mode-Floorplan-Setup-1.3.0.exe`
- Linux: `Mode-Floorplan-1.3.0.AppImage`, `Mode-Floorplan-1.3.0.deb`

Auto-updates read the public feed at `AxiumDND/Mode-Floorplan-releases`. See `docs/auto-updates.md`.
