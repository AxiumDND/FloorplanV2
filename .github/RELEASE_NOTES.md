## Mode Floorplan 1.16.0

- **Hide Connection in demo**: Settings hides the Connection section (and NPU popup entry) while in demo mode; it returns after New or Open loads a real project.
- **TCP scene yellow / EVTSCN**: live projects keep HTTP for control and open a short-lived TCP 26 event monitor (`$EVTSCN`) so matching scene buttons highlight yellow from `!SCNSTATE`.
- **Info levels scene catalog**: connected projects load real NPU Area/Scene names and numeric ids from Vol 3 Info (`GET /info?what=levels`) for scene edit pickers; demo keeps the fake Day/Evening/Night/Off list.

### Downloads

- Windows: `Mode-Floorplan-Setup-1.16.0.exe`
- Linux: `Mode-Floorplan-1.16.0.AppImage`, `Mode-Floorplan-1.16.0.deb`

Auto-updates read the public feed at `AxiumDND/Mode-Floorplan-releases`. See `docs/auto-updates.md`.
