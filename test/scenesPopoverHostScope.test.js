'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const loadScenes = () => import('../src/Modules/scenesManagement.js');

function read(rel) {
    return fs.readFileSync(path.join(root, rel), 'utf8');
}

test('scopeScenesToBoundHost keeps only the bound NPU bindings on multi-NPU', async () => {
    const { scopeScenesToBoundHost } = await loadScenes();
    const hosts = ['10.0.0.1', '10.0.0.2'];
    const scenes = [
        {
            name: 'Day',
            number: 11,
            area: 1,
            bindings: [
                { host: '10.0.0.1', area: 1, number: 11 },
                { host: '10.0.0.2', area: 4, number: 41 },
            ],
        },
        {
            name: 'Only secondary',
            number: 99,
            area: 4,
            bindings: [{ host: '10.0.0.2', area: 4, number: 99 }],
        },
    ];

    const secondary = scopeScenesToBoundHost(scenes, '10.0.0.2', hosts);
    assert.equal(secondary.length, 2);
    assert.deepEqual(secondary[0].bindings, [{ host: '10.0.0.2', area: 4, number: 41 }]);
    assert.equal(secondary[0].number, 41);
    assert.equal(secondary[0].area, 4);
    assert.deepEqual(secondary[1].bindings, [{ host: '10.0.0.2', area: 4, number: 99 }]);

    const primary = scopeScenesToBoundHost(scenes, '10.0.0.1', hosts);
    assert.equal(primary.length, 1);
    assert.equal(primary[0].number, 11);
    assert.deepEqual(primary[0].bindings, [{ host: '10.0.0.1', area: 1, number: 11 }]);
});

test('scopeScenesToBoundHost treats empty host as primary on multi-NPU', async () => {
    const { scopeScenesToBoundHost } = await loadScenes();
    const hosts = ['10.0.0.1', '10.0.0.2'];
    const scenes = [
        {
            name: 'Day',
            number: 11,
            area: 1,
            bindings: [
                { host: '10.0.0.1', area: 1, number: 11 },
                { host: '10.0.0.2', area: 4, number: 41 },
            ],
        },
    ];

    const scoped = scopeScenesToBoundHost(scenes, '', hosts);
    assert.equal(scoped.length, 1);
    assert.deepEqual(scoped[0].bindings, [{ host: '10.0.0.1', area: 1, number: 11 }]);
    assert.equal(scoped[0].number, 11);
});

test('scopeScenesToBoundHost is a no-op for single-NPU catalogs', async () => {
    const { scopeScenesToBoundHost } = await loadScenes();
    const scenes = [
        {
            name: 'Day',
            number: 11,
            area: 1,
            bindings: [{ host: '10.0.0.1', area: 1, number: 11 }],
        },
    ];
    assert.deepEqual(scopeScenesToBoundHost(scenes, '10.0.0.1', ['10.0.0.1']), scenes);
    assert.deepEqual(scopeScenesToBoundHost(scenes, '', []), scenes);
});

test('Scenes popover seeds ?SCN per bound host like floor scene buttons', () => {
    const source = read('src/Modules/scenesManagement.js');
    assert.match(source, /stateQuery/);
    assert.match(source, /resyncAreaScenesButtons/);
    assert.match(source, /queryActiveScenesForButton/);
    assert.match(source, /collectActiveSceneQueries/);
    assert.match(source, /onFloorShown/);
    assert.match(source, /hostApi\.onConnectionStatus/);
    assert.match(source, /ensureScenesCatalogForButton/);
    assert.match(source, /suppressScenesToggleUntil/);
    assert.match(source, /resolvedObjectHostKey/);
    assert.match(source, /scopeScenesToBoundHost/);
});

test('catalog refresh re-seeds area Scenes ?SCN after Info levels load', () => {
    const scene = read('src/Modules/sceneManagement.js');
    assert.match(scene, /resyncAreaScenesButtons/);
});

test('Scenes labels resolve via host-scoped catalog, not primary findArea', () => {
    const source = read('src/Modules/scenesManagement.js');
    assert.match(source, /lookupAreaSceneNames/);
    assert.match(source, /function resolveAreaLabel/);
    assert.match(source, /function resolveAreaRef/);
    // Prefer saved host+number before Global name-key merge.
    const refIdx = source.indexOf('function resolveAreaRef');
    const labelIdx = source.indexOf('function resolveAreaLabel');
    assert.notEqual(refIdx, -1);
    assert.notEqual(labelIdx, -1);
    const refBody = source.slice(refIdx, labelIdx === -1 ? undefined : labelIdx);
    const byNumberPos = refBody.indexOf('findGlobalArea(area, host');
    const byKeyPos = refBody.indexOf('findGlobalArea(key, host');
    assert.notEqual(byNumberPos, -1);
    assert.notEqual(byKeyPos, -1);
    assert.ok(byNumberPos < byKeyPos, 'host+area number must win over areaKey merge');
});
