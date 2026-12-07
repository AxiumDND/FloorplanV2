## Mode Floorplan 1.32.14

- **PIR sensors**: unlock → Add Sensor; bind NPU host + address + device + channel; live Occupied/Empty via HTTP `?INP` seed and TCP `$EVTCIN` / `!INPPIR` (#128 / FLO-144).
- Binary UI only: filled person = Occupied, hollow outline = Empty (gateway Triggered/Timeout/Set/Clear collapse in code).

### Downloads

- Windows: `Mode-Floorplan-Setup-1.32.14.exe`
- Linux: `Mode-Floorplan-1.32.14.AppImage`, `Mode-Floorplan-1.32.14.deb`
- Android (sideload debug, separate prerelease): `Mode-Floorplan-1.32.14-debug.apk`

Auto-updates read the public feed at `AxiumDND/Mode-Floorplan-releases`. See `docs/auto-updates.md`.
