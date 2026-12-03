'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const shared = require('../src/Modules/projectPackageShared');
const electronPkg = require('../src/Scripts/projectPackage');

test('Electron projectPackage reuses shared exportableSettings', () => {
    const raw = {
        connection: {
            type: 'http',
            host: '10.1.1.1',
            hosts: ['10.1.1.1'],
            username: 'admin',
            password: { encrypted: 'secret' },
        },
        legacyPasswordPending: true,
        lights: [{ id: 1 }],
    };
    const fromShared = shared.exportableSettings(raw);
    const fromElectron = electronPkg.exportableSettings(raw);
    assert.deepEqual(fromShared, fromElectron);
    assert.equal(fromShared.connection.password, null);
    assert.equal(fromShared.legacyPasswordPending, false);
    assert.equal(fromShared.connection.username, 'admin');
});

test('shared PROJECT_EXTENSION matches Electron constant', () => {
    assert.equal(shared.PROJECT_EXTENSION, electronPkg.PROJECT_EXTENSION);
    assert.equal(shared.SETTINGS_ENTRY, 'settings.json');
    assert.equal(shared.isProjectFileName('house.modefloorplan'), true);
    assert.equal(shared.isProjectFileName('house.zip'), false);
});
