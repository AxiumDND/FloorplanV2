'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const JSZip = require('jszip');

async function loadBrowserPackage() {
    return import('../src/Modules/browserProjectPackage.js');
}

test('exportableSettings strips passwords for browser unpack', async () => {
    const { exportableSettings } = await loadBrowserPackage();
    const exported = exportableSettings({
        connection: {
            type: 'http',
            host: '10.0.0.1',
            hosts: ['10.0.0.1'],
            username: 'admin',
            password: 'secret',
        },
        legacyPasswordPending: true,
    });
    assert.equal(exported.connection.password, null);
    assert.equal(exported.legacyPasswordPending, false);
    assert.equal(exported.connection.username, 'admin');
});

test('unpackProjectBytes reads settings and floor images from a zip', async () => {
    const { unpackProjectBytes, PROJECT_EXTENSION } = await loadBrowserPackage();
    const zip = new JSZip();
    zip.file('settings.json', JSON.stringify({
        connection: { type: 'http', host: '10.1.2.3', username: 'npu', password: 'nope' },
        floors: { count: 2, names: ['Ground', 'First'], globalEnabled: true },
        lights: [{ id: 1, floor: 1, x: 10, y: 20, name: 'A', module: '1', channel: '1', deviceId: '1' }],
        scenes: [],
        pages: [],
        plates: [],
    }, null, 2));
    zip.file('floor-1-image.png', Buffer.from([1, 2, 3, 4]));
    zip.file('floor-2-image.png', Buffer.from([5, 6]));
    const bytes = await zip.generateAsync({ type: 'uint8array' });

    const opened = await unpackProjectBytes(bytes, `house${PROJECT_EXTENSION}`);
    assert.equal(opened.settings.connection.password, null);
    assert.equal(opened.settings.connection.host, '10.1.2.3');
    assert.equal(opened.settings.floors.count, 2);
    assert.equal(opened.settings.lights.length, 1);
    assert.deepEqual(Array.from(opened.images[1]), [1, 2, 3, 4]);
    assert.deepEqual(Array.from(opened.images[2]), [5, 6]);
    assert.equal(opened.fileName, `house${PROJECT_EXTENSION}`);
});

test('unpackProjectBytes rejects non-project names', async () => {
    const { unpackProjectBytes } = await loadBrowserPackage();
    await assert.rejects(
        () => unpackProjectBytes(new Uint8Array([1]), 'notes.txt'),
        /modefloorplan/i
    );
});
