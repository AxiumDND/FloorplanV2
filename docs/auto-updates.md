# Mode Floorplan auto-updates

Mode Floorplan checks for updates on launch (packaged builds only) using `electron-updater`.

## Why a public releases repo?

`AxiumDND/FloorplanV2` is private. GitHub keeps release assets private with the repo, so the installed app cannot read them without a token. Updates therefore publish to a **public** companion repo that only holds installers and updater metadata:

- Public feed: `AxiumDND/Mode-Floorplan-releases`
- Source remains private in `FloorplanV2`

## One-time setup (James)

1. Create a **public** repository `https://github.com/AxiumDND/Mode-Floorplan-releases` with an initial commit (a README is enough). GitHub cannot create Releases on a completely empty repo.
2. In `FloorplanV2` → Settings → Secrets and variables → Actions, add:
   - `RELEASES_REPO_TOKEN`: a fine-grained PAT (or classic PAT) with `contents: write` on `Mode-Floorplan-releases`
3. Tag and push a release (for example `v1.3.0`). The release workflow builds Windows/Linux, attaches artifacts to the private tag release, and mirrors the same files to the public releases repo.

## What the app reads

On launch, packaged builds fetch `latest.yml` / `latest-linux.yml` from the public repo’s latest GitHub Release and offer Download and install or Later. The same check runs from **Settings → Check for updates** (and tells you when you are already current).

## Local development

Unpackaged `npm start` skips the update check; the Settings button explains that packaged builds are required.
