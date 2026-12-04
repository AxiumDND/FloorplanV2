'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
    LAB_CONNECTION,
    createBlankProjectState,
    createDemoProjectState,
} = require('../src/Modules/projectSeed');
const { blankState, defaultState, DEFAULT_CONNECTION } = require('../src/Scripts/settingsStore');

test('shared LAB_CONNECTION matches settingsStore DEFAULT_CONNECTION', () => {
    assert.equal(DEFAULT_CONNECTION.host, LAB_CONNECTION.host);
    assert.equal(DEFAULT_CONNECTION.username, LAB_CONNECTION.username);
    assert.equal(DEFAULT_CONNECTION.password, LAB_CONNECTION.password);
    assert.deepEqual(DEFAULT_CONNECTION.hosts, LAB_CONNECTION.hosts.slice());
});

test('settingsStore defaultState uses shared demo seed overlays', () => {
    const fromStore = defaultState();
    const fromSeed = createDemoProjectState({ schemaVersion: 1, passwordMode: 'store' });
    assert.equal(fromStore.floors.count, 2);
    assert.deepEqual(fromStore.floors.names.slice(0, 2), ['Ground floor', 'First floor']);
    assert.deepEqual(fromStore.lights, fromSeed.lights);
    assert.deepEqual(fromStore.scenes, fromSeed.scenes);
    assert.deepEqual(fromStore.pages, fromSeed.pages);
    assert.deepEqual(fromStore.areaScenes, fromSeed.areaScenes);
    assert.deepEqual(fromStore.areaScenes, []);
    assert.deepEqual(fromStore.plates, fromSeed.plates);
});

test('settingsStore blankState uses shared blank seed (empty credentials)', () => {
    const fromStore = blankState();
    const fromSeed = createBlankProjectState({ schemaVersion: 1 });
    assert.deepEqual(fromStore.connection, fromSeed.connection);
    assert.equal(fromStore.connection.host, '');
    assert.deepEqual(fromStore.connection.hosts, []);
    assert.equal(fromStore.connection.username, '');
    assert.equal(fromStore.connection.password, null);
    assert.deepEqual(fromStore.lights, []);
    assert.equal(fromStore.floors.globalEnabled, true);
});

test('capacitor passwordMode keeps plaintext lab password on demo seed', () => {
    const demo = createDemoProjectState({ passwordMode: 'capacitor' });
    assert.equal(demo.connection.password, LAB_CONNECTION.password);
    assert.equal(demo.connection.host, LAB_CONNECTION.host);
});
