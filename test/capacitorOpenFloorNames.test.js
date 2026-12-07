'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const JSZip = require('jszip');

const adapterPath = path.join(__dirname, '..', 'src', 'Scripts', 'capacitorAdapter.js');

test('capacitorAdapter binds defaultFloorNames via projectSeed (Open hydrate)', () => {
    const source = fs.readFileSync(adapterPath, 'utf8');
    assert.match(
        source,
        /function defaultFloorNames\(\)\s*\{\s*return projectSeed\.defaultFloorNames\(\);\s*\}/,
        'Open/saveFloorSettings call defaultFloorNames(); it must be defined locally'
    );
    assert.match(source, /applySettingsFromProject[\s\S]*defaultFloorNames\(\)/);
    assert.match(source, /saveFloorSettings:[\s\S]*defaultFloorNames\(\)/);
});

test('unpack + floor name overlay keeps project names (not only defaults)', async () => {
    // Mirrors capacitorAdapter.applySettingsFromProject naming merge.
    require('../src/Modules/projectSeed.js');
    const projectSeed = globalThis.ModeFloorplanProjectSeed;
    const { unpackProjectBytes } = await import('../src/Modules/browserProjectPackage.js');

    const zip = new JSZip();
    zip.file('settings.json', JSON.stringify({
        connection: { type: 'http', host: '10.9.9.9', hosts: ['10.9.9.9'], username: 'admin', password: null },
        floors: { count: 2, names: ['Kitchen', 'Loft'], globalEnabled: true },
        lights: [],
        scenes: [],
        pages: [],
        plates: [],
        areaScenes: [],
    }, null, 2));
    const bytes = await zip.generateAsync({ type: 'uint8array' });
    const unpacked = await unpackProjectBytes(bytes, 'house.modefloorplan');

    const floorsRaw = unpacked.settings.floors || {};
    const names = projectSeed.defaultFloorNames();
    const incomingNames = Array.isArray(floorsRaw.names) ? floorsRaw.names : [];
    for (let i = 0; i < names.length; i += 1) {
        if (incomingNames[i]) {
            names[i] = String(incomingNames[i]);
        }
    }
    const count = Math.max(1, Math.min(6, Number(floorsRaw.count) || 1));

    assert.equal(count, 2);
    assert.equal(names[0], 'Kitchen');
    assert.equal(names[1], 'Loft');
    assert.deepEqual(names.slice(0, count), ['Kitchen', 'Loft']);
});
