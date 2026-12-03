'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const AdmZip = require('adm-zip');

const {
    PROJECT_EXTENSION,
    exportableSettings,
    packProject,
    unpackProject,
    clearFloorImages,
    listFloorImages,
} = require('../src/Scripts/projectPackage');
const main = require('../src/Scripts/mainFunctions');

function fakeSecrets({ available = true } = {}) {
    return {
        available,
        isAvailable() {
            return this.available;
        },
        unavailableReason: () => (available ? '' : 'Secure password storage is not available.'),
        encrypt: (text) => {
            if (!available) {
                throw new Error('Secure password storage is not available.');
            }
            return Buffer.from(`enc:${text}`);
        },
        decrypt: (buffer) => buffer.toString().replace(/^enc:/, ''),
    };
}

function withDir(fn) {
    return async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'floorplan-project-'));
        try {
            await fn(dir);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    };
}

test('exportable settings strip machine-bound passwords', () => {
    const exported = exportableSettings({
        version: 1,
        connection: {
            type: 'http',
            host: '10.0.0.1',
            hosts: ['10.0.0.1', '10.0.0.2'],
            username: 'admin',
            password: { encrypted: 'abc' },
        },
        legacyPasswordPending: true,
        floors: { count: 1, names: ['One'] },
        lights: [],
        scenes: [],
        pages: [],
    });
    assert.equal(exported.connection.password, null);
    assert.equal(exported.legacyPasswordPending, false);
    assert.equal(exported.connection.host, '10.0.0.1');
    assert.deepEqual(exported.connection.hosts, ['10.0.0.1', '10.0.0.2']);
    assert.equal(exported.connection.username, 'admin');
});

test('pack and unpack round-trips object host bindings', withDir((dir) => {
    const imagesDir = path.join(dir, 'working');
    fs.mkdirSync(imagesDir);
    const projectPath = path.join(dir, `multi-npu${PROJECT_EXTENSION}`);
    packProject({
        settings: {
            version: 1,
            connection: {
                type: 'http',
                host: '10.0.0.1',
                hosts: ['10.0.0.1', '10.0.0.2'],
                username: 'admin',
                password: { encrypted: 'secret' },
            },
            floors: { count: 1, names: ['Ground'] },
            lights: [{
                id: 1, floor: 1, x: 10, y: 20, name: 'Lamp', module: '001', channel: '001',
                deviceId: '12', host: '10.0.0.2',
            }],
            scenes: [{
                id: 1, floor: 1, x: 30, y: 40, name: 'Evening', scene: '42', area: '4',
                host: '10.0.0.2',
            }],
            pages: [],
            plates: [{
                id: 1, floor: 1, x: 50, y: 60, name: 'Hall', address: '010', deviceId: '2',
                area: '4', layout: '5', host: '10.0.0.1',
            }],
        },
        imagesDir,
        destinationPath: projectPath,
    });

    const dest = path.join(dir, 'opened');
    fs.mkdirSync(dest);
    const opened = unpackProject(projectPath, dest);
    assert.equal(opened.settings.lights[0].host, '10.0.0.2');
    assert.equal(opened.settings.scenes[0].host, '10.0.0.2');
    assert.equal(opened.settings.plates[0].host, '10.0.0.1');
    assert.deepEqual(opened.settings.connection.hosts, ['10.0.0.1', '10.0.0.2']);
    assert.equal(opened.settings.connection.password, null);
}));

test('pack and unpack a .modefloorplan project with images', withDir((dir) => {
    const imagesDir = path.join(dir, 'working');
    fs.mkdirSync(imagesDir);
    fs.writeFileSync(path.join(imagesDir, 'floor-1-image.png'), Buffer.from('png-one'));
    fs.writeFileSync(path.join(imagesDir, 'floor-2-image.png'), Buffer.from('png-two'));

    const projectPath = path.join(dir, `house${PROJECT_EXTENSION}`);
    packProject({
        settings: {
            version: 1,
            connection: { type: 'tcp', host: '192.168.1.5', username: 'admin', password: { encrypted: 'secret' } },
            floors: { count: 2, names: ['Ground floor', 'First floor'] },
            lights: [{ id: 1, floor: 1, x: 10, y: 20, name: 'Lamp', module: '1', channel: '1', deviceId: '1' }],
            scenes: [],
            pages: [],
        },
        imagesDir,
        destinationPath: projectPath,
    });

    assert.ok(fs.existsSync(projectPath));
    const zip = new AdmZip(projectPath);
    const settingsEntry = JSON.parse(zip.getEntry('settings.json').getData().toString('utf8'));
    assert.equal(settingsEntry.connection.password, null);
    assert.ok(!JSON.stringify(settingsEntry).includes('secret'));

    const dest = path.join(dir, 'opened');
    fs.mkdirSync(dest);
    fs.writeFileSync(path.join(dest, 'floor-3-image.png'), Buffer.from('stale'));
    const opened = unpackProject(projectPath, dest);

    assert.equal(opened.settings.connection.host, '192.168.1.5');
    assert.equal(opened.settings.connection.password, null);
    assert.deepEqual(listFloorImages(dest), ['floor-1-image.png', 'floor-2-image.png']);
    assert.equal(fs.readFileSync(path.join(dest, 'floor-1-image.png'), 'utf8'), 'png-one');
    assert.ok(!fs.existsSync(path.join(dest, 'floor-3-image.png')));
}));

test('loadDemo resets working data and clears the project path', withDir(async (dir) => {
    const demoDir = path.join(dir, 'demo');
    fs.mkdirSync(demoDir);
    fs.writeFileSync(path.join(demoDir, 'floor-1-image.png'), Buffer.from('demo-1'));
    fs.writeFileSync(path.join(demoDir, 'floor-2-image.png'), Buffer.from('demo-2'));

    main.setDataDir(dir);
    main.setDemoAssetsDir(demoDir);
    main.setSecretStore(fakeSecrets());
    main.setConnectionStatusHandler(() => {});

    const projectPath = path.join(dir, `saved${PROJECT_EXTENSION}`);
    const first = await main.loadDemo();
    assert.equal(first.project.isDemo, true);
    assert.equal(first.floors.count, 2);

    fs.writeFileSync(path.join(dir, 'floor-1-image.png'), Buffer.from('edited'));
    await main.saveProject(projectPath);
    assert.equal(main.getProjectInfo().isDemo, false);

    const demoAgain = await main.loadDemo();
    assert.equal(demoAgain.project.isDemo, true);
    assert.equal(demoAgain.project.projectPath, null);
    assert.equal(fs.readFileSync(path.join(dir, 'floor-1-image.png'), 'utf8'), 'demo-1');
}));

test('openProject loads packaged settings and Save writes back', withDir(async (dir) => {
    const demoDir = path.join(dir, 'demo');
    fs.mkdirSync(demoDir);
    fs.writeFileSync(path.join(demoDir, 'floor-1-image.png'), Buffer.from('demo-1'));
    fs.writeFileSync(path.join(demoDir, 'floor-2-image.png'), Buffer.from('demo-2'));

    main.setDataDir(dir);
    main.setDemoAssetsDir(demoDir);
    main.setSecretStore(fakeSecrets());
    main.setConnectionStatusHandler(() => {});

    await main.loadDemo();
    const projectPath = path.join(dir, `site${PROJECT_EXTENSION}`);
    await main.saveProject(projectPath);

    clearFloorImages(dir);
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({
        version: 1,
        connection: { type: 'http', host: '', hosts: [], username: '', password: null },
        floors: { count: 1, names: ['Scratch'] },
        lights: [],
        scenes: [],
        pages: [],
    }));

    const opened = await main.openProject(projectPath);
    assert.equal(opened.project.isDemo, false);
    assert.equal(opened.project.projectName, 'site');
    assert.equal(opened.floors.count, 2);
    assert.equal(fs.readFileSync(path.join(dir, 'floor-1-image.png'), 'utf8'), 'demo-1');

    await main.saveGeneralSettings('10.1.2.3', 'installer', '', 'http', false, ['10.1.2.3', '10.1.2.4']);
    const saved = await main.saveProject();
    assert.equal(saved.project.projectPath, projectPath);

    const reopened = unpackProject(projectPath, path.join(dir, 'verify'));
    assert.equal(reopened.settings.connection.host, '10.1.2.3');
    assert.deepEqual(reopened.settings.connection.hosts, ['10.1.2.3', '10.1.2.4']);
    assert.equal(reopened.settings.connection.username, 'installer');
    assert.equal(reopened.settings.connection.password, null);
}));

test('opening a saved project restores multiple NPU IPs and username without packing password', withDir(async (dir) => {
    const demoDir = path.join(dir, 'demo');
    fs.mkdirSync(demoDir);
    fs.writeFileSync(path.join(demoDir, 'floor-1-image.png'), Buffer.from('demo-1'));

    main.setDataDir(dir);
    main.setDemoAssetsDir(demoDir);
    main.setSecretStore(fakeSecrets());
    main.setConnectionStatusHandler(() => {});

    await main.newProject();
    await main.saveGeneralSettings(
        '10.9.9.2',
        'site-admin',
        'do-not-pack',
        'tcp',
        false,
        ['10.9.9.1', '10.9.9.2']
    );
    const projectPath = path.join(dir, `multi-npu${PROJECT_EXTENSION}`);
    await main.saveProject(projectPath);

    await main.loadDemo();
    assert.equal(main.getSettings().connection.username, 'test');

    const opened = await main.openProject(projectPath);
    assert.equal(opened.connection.host, '10.9.9.2');
    assert.deepEqual(opened.connection.hosts, ['10.9.9.1', '10.9.9.2']);
    assert.equal(opened.connection.username, 'site-admin');
    assert.equal(opened.connection.type, 'tcp');
    // Demo used a different username, so the machine password is not retained.
    assert.equal(opened.connection.hasPassword, false);

    const packed = unpackProject(projectPath, path.join(dir, 'check-pack'));
    assert.equal(packed.settings.connection.password, null);
    assert.ok(!JSON.stringify(packed.settings).includes('do-not-pack'));
}));

test('opening a project keeps safeStorage password when username still matches', withDir(async (dir) => {
    const demoDir = path.join(dir, 'demo');
    fs.mkdirSync(demoDir);
    fs.writeFileSync(path.join(demoDir, 'floor-1-image.png'), Buffer.from('demo-1'));

    main.setDataDir(dir);
    main.setDemoAssetsDir(demoDir);
    main.setSecretStore(fakeSecrets());
    main.setConnectionStatusHandler(() => {});

    await main.newProject();
    await main.saveGeneralSettings(
        '10.2.5.103',
        'test',
        'secret-pass',
        'http',
        false,
        ['10.2.5.103']
    );
    const projectPath = path.join(dir, `keep-pass${PROJECT_EXTENSION}`);
    await main.saveProject(projectPath);

    const packed = unpackProject(projectPath, path.join(dir, 'packed'));
    assert.equal(packed.settings.connection.password, null);

    // Same username still in working store — Open must retain password for Info export.
    const opened = await main.openProject(projectPath);
    assert.equal(opened.connection.username, 'test');
    assert.equal(opened.connection.hasPassword, true);
    assert.equal(opened.connection.host, '10.2.5.103');
}));

test('Save without a project path asks for Save As by throwing', withDir(async (dir) => {
    main.setDataDir(dir);
    main.setDemoAssetsDir(path.join(dir, 'missing-demo'));
    main.setSecretStore(fakeSecrets());
    main.setConnectionStatusHandler(() => {});
    await main.loadDemo();
    await assert.rejects(() => main.saveProject(), /Save As/i);
}));

test('newProject clears path and working state without loading demo content', withDir(async (dir) => {
    const demoDir = path.join(dir, 'demo');
    fs.mkdirSync(demoDir);
    fs.writeFileSync(path.join(demoDir, 'floor-1-image.png'), Buffer.from('demo-1'));
    fs.writeFileSync(path.join(demoDir, 'floor-2-image.png'), Buffer.from('demo-2'));

    main.setDataDir(dir);
    main.setDemoAssetsDir(demoDir);
    main.setSecretStore(fakeSecrets());
    main.setConnectionStatusHandler(() => {});

    await main.loadDemo();
    const projectPath = path.join(dir, `kept${PROJECT_EXTENSION}`);
    await main.saveProject(projectPath);
    assert.equal(main.getProjectInfo().isDemo, false);

    const fresh = await main.newProject();
    assert.equal(fresh.project.isDemo, false);
    assert.equal(fresh.project.isUntitled, true);
    assert.equal(fresh.project.projectPath, null);
    assert.equal(fresh.floors.count, 1);
    assert.deepEqual(fresh.lights, []);
    assert.deepEqual(fresh.scenes, []);
    assert.deepEqual(fresh.pages, []);
    assert.equal(fresh.connection.host, '');
    assert.deepEqual(fresh.connection.hosts, []);
    assert.equal(fresh.connection.username, '');
    assert.equal(fresh.connection.hasPassword, false);
    assert.deepEqual(listFloorImages(dir), []);
    await assert.rejects(() => main.saveProject(), /Save As/i);
}));

test('newProject still resets floors when secure password storage is unavailable', withDir(async (dir) => {
    const demoDir = path.join(dir, 'demo');
    fs.mkdirSync(demoDir);
    fs.writeFileSync(path.join(demoDir, 'floor-1-image.png'), Buffer.from('demo-1'));
    fs.writeFileSync(path.join(demoDir, 'floor-2-image.png'), Buffer.from('demo-2'));

    main.setDataDir(dir);
    main.setDemoAssetsDir(demoDir);
    main.setSecretStore(fakeSecrets({ available: false }));
    main.setConnectionStatusHandler(() => {});

    await main.loadDemo();
    assert.equal(main.getSettings().floors.count, 2);

    const fresh = await main.newProject();
    assert.equal(fresh.project.isDemo, false);
    assert.equal(fresh.project.isUntitled, true);
    assert.equal(fresh.floors.count, 1);
    assert.deepEqual(fresh.floors.names, ['Floor 1']);
    assert.deepEqual(fresh.lights, []);
    assert.equal(fresh.connection.host, '');
    assert.deepEqual(fresh.connection.hosts, []);
    assert.equal(fresh.connection.username, '');
    assert.equal(fresh.connection.hasPassword, false);
    assert.equal(fresh.secureStorage.available, false);

    const saved = await main.saveFloorSettings(3, ['Basement', 'Ground', 'First']);
    assert.deepEqual(saved.floors, {
        count: 3,
        names: ['Basement', 'Ground', 'First'],
        globalEnabled: true,
    });
}));

test('loadDemo seeds the temporary connection defaults including password', withDir(async (dir) => {
    main.setDataDir(dir);
    main.setDemoAssetsDir(path.join(dir, 'missing-demo'));
    main.setSecretStore(fakeSecrets());
    main.setConnectionStatusHandler(() => {});

    const view = await main.loadDemo();
    assert.equal(view.connection.host, '10.2.5.103');
    assert.equal(view.connection.username, 'test');
    assert.equal(view.connection.hasPassword, true);
    assert.equal(view.project.isDemo, true);
    assert.ok(view.lights.length >= 10);
    assert.equal(main.getConnectionStatus().state, 'disconnected');
    assert.match(main.getConnectionStatus().message, /fake data only/i);
}));
