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
        const parent = { isDestroyed: () => false };
        const dialog = {
            async showMessageBox(maybeParent, opts) {
                if (opts && opts.message) {
                    this.parent = maybeParent;
                    this.last = opts;
                } else {
                    this.parent = null;
                    this.last = maybeParent;
                }
                return { response: 1 };
            },
        };

        const { checkOnLaunch } = createAutoUpdater({
            autoUpdater,
            dialog,
            app: { getVersion: () => '1.2.0' },
            isPackaged: true,
            getParentWindow: () => parent,
            logger: { info() {}, error() {} },
        });

        const result = await checkOnLaunch();
        assert.equal(result.skipped, false);
        assert.equal(autoUpdater.autoDownload, false);
        assert.ok(autoUpdater.logger);
        assert.equal(typeof events['update-available'], 'function');

        await events['update-available']({ version: '1.3.0' });
        assert.match(dialog.last.message, /1\.3\.0/);
        assert.equal(dialog.parent, parent);
        assert.equal(autoUpdater.downloaded, undefined);
    });

    it('manual check notifies when the build is already current', async () => {
        const autoUpdater = {
            on() {},
            async checkForUpdates() {
                return { updateInfo: { version: '1.4.0' } };
            },
        };
        const dialog = {
            async showMessageBox(opts) {
                this.last = opts;
                return { response: 0 };
            },
        };

        const { checkForUpdates } = createAutoUpdater({
            autoUpdater,
            dialog,
            app: { getVersion: () => '1.4.0' },
            isPackaged: true,
            logger: { info() {}, error() {} },
        });

        const result = await checkForUpdates({ notifyWhenCurrent: true });
        assert.equal(result.skipped, false);
        assert.match(dialog.last.message, /up to date/i);
    });

    it('manual check explains when not packaged', async () => {
        const dialog = {
            async showMessageBox(opts) {
                this.last = opts;
                return { response: 0 };
            },
        };
        const { checkForUpdates } = createAutoUpdater({
            autoUpdater: {},
            dialog,
            app: {},
            isPackaged: false,
            logger: { info() {}, error() {} },
        });
        const result = await checkForUpdates({ notifyWhenCurrent: true });
        assert.equal(result.reason, 'not-packaged');
        assert.match(dialog.last.message, /packaged builds only/i);
    });
});
