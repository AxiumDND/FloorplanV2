'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createAutoUpdater } = require('../src/Scripts/autoUpdate');

describe('createAutoUpdater', () => {
    it('skips when not packaged', async () => {
        const { checkOnLaunch } = createAutoUpdater({
            autoUpdater: {},
            dialog: {},
            app: {},
            isPackaged: false,
            logger: { info() {}, error() {} },
        });
        const result = await checkOnLaunch();
        assert.equal(result.skipped, true);
        assert.equal(result.reason, 'not-packaged');
    });

    it('checks for updates when packaged and prompts when one is available', async () => {
        const events = {};
        const autoUpdater = {
            autoDownload: true,
            autoInstallOnAppQuit: false,
            on(name, fn) {
                events[name] = fn;
            },
            async checkForUpdates() {
                return { updateInfo: { version: '1.3.0' } };
            },
            async downloadUpdate() {
                this.downloaded = true;
            },
            quitAndInstall() {
                this.installed = true;
            },
        };
        const dialog = {
            async showMessageBox(opts) {
                this.last = opts;
                return { response: 1 };
            },
        };

        const { checkOnLaunch } = createAutoUpdater({
            autoUpdater,
            dialog,
            app: {},
            isPackaged: true,
            logger: { info() {}, error() {} },
        });

        const result = await checkOnLaunch();
        assert.equal(result.skipped, false);
        assert.equal(autoUpdater.autoDownload, false);
        assert.equal(typeof events['update-available'], 'function');

        await events['update-available']({ version: '1.3.0' });
        assert.match(dialog.last.message, /1\.3\.0/);
        assert.equal(autoUpdater.downloaded, undefined);
    });
});
