'use strict';

/**
 * Check-on-launch updates via electron-updater against a public GitHub Releases feed.
 * Only runs when the app is packaged; skipped in development.
 */

function createAutoUpdater({
    autoUpdater,
    dialog,
    app,
    logger = console,
    isPackaged = false,
}) {
    async function checkOnLaunch() {
        if (!isPackaged) {
            logger.info('auto-update: skipped (not packaged)');
            return { skipped: true, reason: 'not-packaged' };
        }

        autoUpdater.autoDownload = false;
        autoUpdater.autoInstallOnAppQuit = true;

        autoUpdater.on('error', (error) => {
            logger.error(`auto-update: ${error.message}`);
        });

        autoUpdater.on('update-available', async (info) => {
            const version = info && info.version ? info.version : 'a newer version';
            const { response } = await dialog.showMessageBox({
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
                await dialog.showMessageBox({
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
            const { response } = await dialog.showMessageBox({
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

        try {
            const result = await autoUpdater.checkForUpdates();
            return { skipped: false, updateInfo: result && result.updateInfo };
        } catch (error) {
            logger.error(`auto-update check: ${error.message}`);
            return { skipped: false, error: error.message };
        }
    }

    return { checkOnLaunch };
}

module.exports = { createAutoUpdater };
