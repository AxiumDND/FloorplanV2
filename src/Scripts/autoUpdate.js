'use strict';

/**
 * Updates via electron-updater against a public GitHub Releases feed.
 * Used on launch and from the Settings panel. Only runs when the app is packaged.
 */

function createAutoUpdater({
    autoUpdater,
    dialog,
    app,
    logger = console,
    isPackaged = false,
    getParentWindow = () => null,
}) {
    let listenersBound = false;
    let checking = false;

    function showBox(options) {
        const parent = typeof getParentWindow === 'function' ? getParentWindow() : null;
        if (parent && !parent.isDestroyed()) {
            return dialog.showMessageBox(parent, options);
        }
        return dialog.showMessageBox(options);
    }

    function bindListeners() {
        if (listenersBound) {
            return;
        }
        listenersBound = true;

        autoUpdater.autoDownload = false;
        autoUpdater.autoInstallOnAppQuit = true;
        if (logger && typeof autoUpdater === 'object') {
            autoUpdater.logger = logger;
        }

        autoUpdater.on('error', (error) => {
            logger.error(`auto-update: ${error.message}`);
        });

        autoUpdater.on('update-available', async (info) => {
            const version = info && info.version ? info.version : 'a newer version';
            logger.info(`auto-update: update available (${version})`);
            const { response } = await showBox({
                type: 'info',
                title: 'Mode Floorplan update',
                message: `Mode Floorplan ${version} is available.`,
                detail: 'Download and install now? The app will restart to finish the update.',
                buttons: ['Download and install', 'Later'],
                defaultId: 0,
                cancelId: 1,
            });

            if (response !== 0) {
                return;
            }

            try {
                await autoUpdater.downloadUpdate();
            } catch (error) {
                logger.error(`auto-update download: ${error.message}`);
                await showBox({
                    type: 'error',
                    title: 'Mode Floorplan update',
                    message: 'Could not download the update.',
                    detail: error.message,
                    buttons: ['OK'],
                });
            }
        });

        autoUpdater.on('update-downloaded', async (info) => {
            const version = info && info.version ? info.version : 'the new version';
            const { response } = await showBox({
                type: 'info',
                title: 'Mode Floorplan update',
                message: `Mode Floorplan ${version} is ready to install.`,
                detail: 'Restart now to finish the update?',
                buttons: ['Restart now', 'Later'],
                defaultId: 0,
                cancelId: 1,
            });

            if (response === 0) {
                autoUpdater.quitAndInstall(false, true);
            }
        });
    }

    async function checkForUpdates({ notifyWhenCurrent = false } = {}) {
        if (!isPackaged) {
            logger.info('auto-update: skipped (not packaged)');
            if (notifyWhenCurrent) {
                await showBox({
                    type: 'info',
                    title: 'Mode Floorplan update',
                    message: 'Update checks run in packaged builds only.',
                    detail: 'Install a released build of Mode Floorplan to check for updates.',
                    buttons: ['OK'],
                });
            }
            return { skipped: true, reason: 'not-packaged' };
        }

        if (checking) {
            return { skipped: true, reason: 'already-checking' };
        }

        bindListeners();
        checking = true;

        try {
            const result = await autoUpdater.checkForUpdates();
            const updateInfo = result && result.updateInfo;
            const latest = updateInfo && updateInfo.version;
            const current = app && typeof app.getVersion === 'function' ? app.getVersion() : null;
            const isCurrent = !latest || (current && latest === current);

            if (notifyWhenCurrent && isCurrent) {
                await showBox({
                    type: 'info',
                    title: 'Mode Floorplan update',
                    message: 'Mode Floorplan is up to date.',
                    detail: current ? `This build is ${current}.` : undefined,
                    buttons: ['OK'],
                });
            }

            return { skipped: false, updateInfo };
        } catch (error) {
            logger.error(`auto-update check: ${error.message}`);
            if (notifyWhenCurrent) {
                await showBox({
                    type: 'error',
                    title: 'Mode Floorplan update',
                    message: 'Could not check for updates.',
                    detail: error.message,
                    buttons: ['OK'],
                });
            }
            return { skipped: false, error: error.message };
        } finally {
            checking = false;
        }
    }

    function checkOnLaunch() {
        return checkForUpdates({ notifyWhenCurrent: false });
    }

    return { checkOnLaunch, checkForUpdates };
}

module.exports = { createAutoUpdater };
