'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const main = require('../src/Scripts/mainFunctions');

function fakeSecrets() {
    return {
        isAvailable: () => true,
        unavailableReason: () => '',
        encrypt: (text) => Buffer.from(String(text), 'utf8'),
        decrypt: (buffer) => Buffer.from(buffer).toString('utf8'),
    };
}

function withDir(run) {
    return async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'floorplan-new-offline-'));
        try {
            await run(dir);
        } finally {
            main.setConnectionStatusHandler(() => {});
            main.setSecretStore(null);
            fs.rmSync(dir, { recursive: true, force: true });
        }
    };
}

test('newProject blanks prior NPU credentials and stays disconnected', withDir(async (dir) => {
    const statuses = [];
    main.setDataDir(dir);
    main.setDemoAssetsDir(path.join(dir, 'missing-demo'));
    main.setSecretStore(fakeSecrets());
    main.setConnectionStatusHandler((status) => statuses.push(status));

    await main.loadDemo();
    const seeded = main.getSettings();
    assert.equal(seeded.connection.host, '10.2.5.103');
    assert.equal(seeded.connection.username, 'test');
    assert.equal(seeded.connection.hasPassword, true);

    await main.saveGeneralSettings('10.9.9.9', 'installer', 'secret', 'http', false, ['10.9.9.9', '10.9.9.8']);
    const configured = main.getSettings();
    assert.equal(configured.connection.host, '10.9.9.9');
    assert.equal(configured.connection.username, 'installer');
    assert.equal(configured.connection.hasPassword, true);
    assert.deepEqual(configured.connection.hosts, ['10.9.9.9', '10.9.9.8']);

    const fresh = await main.newProject();
    assert.equal(fresh.project.isDemo, false);
    assert.equal(fresh.project.isUntitled, true);
    assert.equal(fresh.connection.host, '');
    assert.deepEqual(fresh.connection.hosts, []);
    assert.equal(fresh.connection.username, '');
    assert.equal(fresh.connection.hasPassword, false);
    assert.deepEqual(fresh.lights, []);
    assert.deepEqual(fresh.scenes, []);
    assert.deepEqual(fresh.plates, []);

    // Live NPU path is allowed (not demo), but New must not auto-connect.
    assert.equal(main.allowLiveNpu(), true);
    assert.equal(main.isDemoSession(), false);
    const status = main.getConnectionStatus();
    assert.equal(status.state, 'disconnected');
    assert.equal(status.host || '', '');
    assert.ok(statuses.some((entry) => entry.state === 'disconnected'));

    // Manual setup still works offline — save a light without an NPU.
    await main.saveLight({
        id: 1,
        floor: 1,
        x: 20,
        y: 20,
        name: 'Manual downlight',
        module: '001',
        channel: '1',
        deviceId: '12',
        icon: 'downlight',
        circuit: 'dim',
    });
    const afterLight = main.getSettings();
    assert.equal(afterLight.lights.length, 1);
    assert.equal(afterLight.lights[0].module, '001');
    assert.equal(afterLight.lights[0].name, 'Manual downlight');
    assert.equal(afterLight.connection.host, '');
    assert.equal(afterLight.connection.hasPassword, false);
}));

test('scene and plate editors expose manual fields when catalog is empty', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    assert.match(html, /id="edit-scene-area-manual"/);
    assert.match(html, /id="edit-scene-manual"/);
    assert.match(html, /id="edit-plate-area-manual"/);

    const sceneSource = fs.readFileSync(
        path.join(__dirname, '..', 'src', 'Modules', 'sceneManagement.js'),
        'utf8',
    );
    assert.match(sceneSource, /function readSceneEditorBinding/);
    assert.match(sceneSource, /setSceneManualFieldsVisible/);
    assert.match(sceneSource, /enter area and scene numbers manually/i);

    const plateSource = fs.readFileSync(
        path.join(__dirname, '..', 'src', 'Modules', 'plateManagement.js'),
        'utf8',
    );
    assert.match(plateSource, /function readPlateAreaValue/);
    assert.match(plateSource, /setPlateManualAreaVisible/);
    assert.match(plateSource, /Enter an area number \(catalog empty/);
});

test('capacitor New blankState clears connection credentials', () => {
    const adapter = fs.readFileSync(
        path.join(__dirname, '..', 'src', 'Scripts', 'capacitorAdapter.js'),
        'utf8',
    );
    const seed = fs.readFileSync(
        path.join(__dirname, '..', 'src', 'Modules', 'projectSeed.js'),
        'utf8',
    );
    assert.match(adapter, /createBlankProjectState/);
    assert.match(adapter, /function blankState\(\)[\s\S]*password\s*=\s*''/);
    assert.match(seed, /function blankConnection\(\)[\s\S]*host:\s*''/);
    assert.match(seed, /function blankConnection\(\)[\s\S]*hosts:\s*\[\]/);
    assert.match(seed, /function blankConnection\(\)[\s\S]*username:\s*''/);
    assert.match(adapter, /newProject:[\s\S]*gateway\.disconnect\(\)/);
    assert.match(adapter, /newProject:[\s\S]*state:\s*'disconnected'/);
});
