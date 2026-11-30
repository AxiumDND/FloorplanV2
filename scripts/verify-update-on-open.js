'use strict';

/**
 * Packaged-style update check against the public Mode-Floorplan-releases feed.
 * Pretends the running build is 1.8.0 so a prompt is expected while latest is newer.
 *
 *   MODE_FLOORPLAN_FORCE_UPDATE=1 npx electron scripts/verify-update-on-open.js
 */

const { app, dialog } = require('electron');
const path = require('path');

const FAKE_CURRENT = process.env.MODE_FLOORPLAN_FAKE_VERSION || '1.8.0';

app.whenReady().then(async () => {
    const { autoUpdater } = require('electron-updater');
    const { createAutoUpdater } = require('../src/Scripts/autoUpdate');

    // Use the same semver build electron-updater depends on.
    const semver = require('electron-updater/node_modules/semver');
    autoUpdater.forceDevUpdateConfig = true;
    autoUpdater.setFeedURL({
        provider: 'github',
        owner: 'AxiumDND',
        repo: 'Mode-Floorplan-releases',
    });
    // electron-updater caches currentVersion at require-time; override for this probe.
    const fake = semver.parse(FAKE_CURRENT);
    if (!fake) {
        throw new Error(`Invalid MODE_FLOORPLAN_FAKE_VERSION: ${FAKE_CURRENT}`);
    }
    autoUpdater.currentVersion = fake;
    Object.defineProperty(app, 'getVersion', {
        configurable: true,
        value: () => FAKE_CURRENT,
    });

    let promptedForUpdate = false;
    let promptMessage = '';
    const capturingDialog = {
        async showMessageBox(_maybeParent, opts) {
            const options = opts && opts.message ? opts : _maybeParent;
            promptMessage = options.message || '';
            promptedForUpdate = /is available/i.test(promptMessage);
            console.log(`[verify-update] dialog: ${promptMessage}`);
            return { response: 1 };
        },
    };

    const api = createAutoUpdater({
        autoUpdater,
        dialog: capturingDialog,
        app,
        isPackaged: true,
        logger: {
            info: (...args) => console.log('[verify-update]', ...args),
            error: (...args) => console.error('[verify-update]', ...args),
            warn: (...args) => console.warn('[verify-update]', ...args),
        },
    });

    console.log(`[verify-update] current=${FAKE_CURRENT} feed=${path.join(process.cwd(), 'dev-app-update.yml')}`);
    const result = await api.checkOnLaunch();
    const latest = result && result.updateInfo && result.updateInfo.version;
    console.log(`[verify-update] result skipped=${Boolean(result && result.skipped)} latest=${latest || ''} error=${(result && result.error) || ''}`);
    console.log(`[verify-update] prompted=${promptedForUpdate}`);

    const ok =
        !result.skipped &&
        !result.error &&
        latest &&
        latest !== FAKE_CURRENT &&
        promptedForUpdate;

    if (!ok) {
        console.error('[verify-update] FAILED: expected a newer public release and an update prompt');
        app.exit(1);
        return;
    }

    console.log(`[verify-update] OK: would prompt to update from ${FAKE_CURRENT} to ${latest}`);
    app.exit(0);
});
