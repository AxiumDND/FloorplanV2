## Mode Floorplan 1.2.0

- **Connection**: connect to the eDIN+ system over HTTP (default) or TCP (port 26), with user login.
- **Channel lights**: floorplan lights now represent eDIN+ lighting channels.
- **Scene buttons**: place buttons that recall eDIN+ scenes.
- **Page buttons**: place buttons that open another page on the panel.
- **Gateway docs**: eDIN+ Gateway Interface Vol 1-3 reference docs added under `docs/`.
- **Settings**: atomic JSON settings with an encrypted password via Electron `safeStorage`.

### Downloads

- Windows: `Mode-Floorplan-Setup-1.2.0.exe`
- Linux: `Mode-Floorplan-1.2.0.AppImage`, `Mode-Floorplan-1.2.0.deb`

Auto-updates (from later builds) read the public feed at `AxiumDND/Mode-Floorplan-releases`. See `docs/auto-updates.md`.
