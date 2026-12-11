const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const {
    createSettingsStore,
    SECRET_ERROR,
    normalizeLight,
    normalizeScene,
    normalizePlate,
    normalizeSensor,
    shouldShowHostPicker,
} = require('../src/Scripts/settingsStore');
const { createElectronSecrets } = require('../src/Scripts/electronSecrets');
const main = require('../src/Scripts/mainFunctions');

const LEGACY = [
    '[General Settings];',
    '$connectionType,tcp;',
    '$ipAddress,10.0.0.5;',
    '$userName,admin;',
    '$password,hunter2;',
    '$Floornumber,2;',
    '$Floorinfo1,Ground;',
    '$Floorinfo2,Upstairs;',
    '$Lightsetting;1;floor,1,50.0000%,50.0000%,Lamp,001,002,003;',
    '$Lightsetting;2;floor,2,12.5000%,80.0000%,Hall,004,005,006;',
    '$Scenebutton;1;floor,1,20.0000%,10.0000%,Evening,12;',
    '$Pagebutton;1;floor,1,10.5000%,90.0000%,Upstairs,2;',
    '',
].join('\n');

function fakeSecrets({ available = true } = {}) {
    return {
        available,
        isAvailable() {
            return this.available;
        },
        unavailableReason: () => '',
        encrypt: (text) => Buffer.from(`enc:${text.split('').reverse().join('')}`),
        decrypt: (buffer) => {
            const raw = buffer.toString();
            if (!raw.startsWith('enc:')) {
                throw new Error('bad ciphertext');
            }
            return raw.slice(4).split('').reverse().join('');
        },
    };
}

function withDir(fn) {
    return async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'floorplan-'));
        try {
            await fn(dir);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    };
}

const readJson = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'));
const allFiles = (dir) => fs.readdirSync(dir).sort();

test('a first launch writes a default settings.json', withDir((dir) => {
    const view = createSettingsStore({ dir, secrets: fakeSecrets() }).load();
    assert.strictEqual(view.floors.count, 2);
    assert.deepStrictEqual(view.floors.names, ['Ground floor', 'First floor']);
    assert.strictEqual(view.floors.globalEnabled, true);
    assert.ok(view.lights.length >= 10);
    assert.ok(view.lights.some((light) => light.floor === 1));
    assert.ok(view.lights.some((light) => light.floor === 2));
    const masterCoffer = view.lights.find((light) => light.name === 'Master coffer');
    assert.ok(masterCoffer);
    assert.strictEqual(masterCoffer.floor, 2);
    assert.strictEqual(masterCoffer.icon, 'coffer');
    assert.strictEqual(masterCoffer.circuit, 'rgbw');
    assert.strictEqual(masterCoffer.deviceId, '15');
    assert.strictEqual(masterCoffer.module, '003');
    assert.strictEqual(masterCoffer.channel, 'dmx1');
    const masterTw = view.lights.find((light) => light.name === 'Master ambient TW');
    assert.ok(masterTw);
    assert.strictEqual(masterTw.circuit, 'tw');
    assert.strictEqual(masterTw.deviceId, '18');
    assert.strictEqual(masterTw.module, '004');
    assert.strictEqual(masterTw.channel, '001');
    assert.ok(view.scenes.length >= 1);
    assert.ok(view.pages.length >= 2);
    assert.ok(view.plates.length >= 2);
    assert.ok(view.plates.some((plate) => plate.floor === 1));
    assert.ok(view.plates.some((plate) => plate.floor === 2));
    assert.ok(view.plates.some((plate) => plate.layout === '5' && plate.address === '010'));
    assert.ok(view.plates.some((plate) => plate.layout === '10' && plate.floor === 2));
    assert.ok(Array.isArray(view.sensors));
    assert.equal(view.sensors.length, 0);
    assert.equal(view.connection.host, '10.2.5.103');
    assert.equal(view.connection.username, 'test');
    assert.deepStrictEqual(allFiles(dir), ['settings.json']);
    assert.strictEqual(readJson(dir).version, 1);
}));

test('writes go through a temp file and leave no temp files behind', withDir((dir) => {
    const store = createSettingsStore({ dir, secrets: fakeSecrets() });
    store.load();
    const renames = [];
    const original = fs.renameSync;
    fs.renameSync = (from, to) => {
        renames.push([path.basename(from), path.basename(to)]);
        return original(from, to);
    };
    try {
        store.saveLight({ id: 5, floor: 1, x: 1, y: 2, name: 'New', module: '1', channel: '2', deviceId: '3' });
    } finally {
        fs.renameSync = original;
    }
    assert.strictEqual(renames.length, 1);
    assert.match(renames[0][0], /^settings\.json\..*\.tmp$/);
    assert.strictEqual(renames[0][1], 'settings.json');
    assert.deepStrictEqual(allFiles(dir), ['settings.json']);
}));

test('a failed write keeps the previous file and the in-memory settings', withDir((dir) => {
    const store = createSettingsStore({ dir, secrets: fakeSecrets() });
    store.load();
    const before = fs.readFileSync(path.join(dir, 'settings.json'), 'utf8');
    const original = fs.renameSync;
    fs.renameSync = () => {
        throw new Error('disk full');
    };
    try {
        assert.throws(() => store.saveFloors(3, ['A', 'B', 'C']), /disk full/);
    } finally {
        fs.renameSync = original;
    }
    assert.strictEqual(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'), before);
    assert.strictEqual(store.view().floors.count, 2);
    assert.deepStrictEqual(allFiles(dir), ['settings.json']);
}));

test('a corrupt settings.json is reported and never overwritten', withDir((dir) => {
    fs.writeFileSync(path.join(dir, 'settings.json'), '{ not json');
    assert.throws(() => createSettingsStore({ dir, secrets: fakeSecrets() }).load(), /could not be read/);
    assert.strictEqual(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'), '{ not json');
}));

test('migration keeps floors, lights, scene buttons and page buttons and moves the password', withDir((dir) => {
    fs.writeFileSync(path.join(dir, 'settings.csv'), LEGACY);
    const secrets = fakeSecrets();
    const store = createSettingsStore({ dir, secrets });
    const view = store.load();

    assert.deepStrictEqual(view.floors, {
        count: 2,
        names: ['Ground', 'Upstairs'],
        globalEnabled: true,
    });
    assert.deepStrictEqual(view.lights, [
        { id: 1, floor: 1, x: 50, y: 50, name: 'Lamp', module: '001', channel: '002', deviceId: '003', icon: 'general', circuit: 'dim', host: '' },
        { id: 2, floor: 2, x: 12.5, y: 80, name: 'Hall', module: '004', channel: '005', deviceId: '006', icon: 'general', circuit: 'dim', host: '' },
    ]);
    assert.deepStrictEqual(view.scenes, [{ id: 1, floor: 1, x: 20, y: 10, name: 'Evening', scene: '12', area: '0', groupByArea: true, host: '' }]);
    assert.deepStrictEqual(view.pages, [{ id: 1, floor: 1, x: 10.5, y: 90, name: 'Upstairs', target: '2' }]);
    assert.deepStrictEqual(view.connection, {
        type: 'tcp',
        host: '10.0.0.5',
        hosts: ['10.0.0.5'],
        username: 'admin',
        hasPassword: true,
    });

    assert.deepStrictEqual(store.getConnectionSettings(), {
        type: 'tcp',
        host: '10.0.0.5',
        hosts: ['10.0.0.5'],
        username: 'admin',
        password: 'hunter2',
    });

    assert.deepStrictEqual(allFiles(dir), ['settings.csv.migrated', 'settings.json']);
    assert.ok(!fs.readFileSync(path.join(dir, 'settings.json'), 'utf8').includes('hunter2'));
    const retired = fs.readFileSync(path.join(dir, 'settings.csv.migrated'), 'utf8');
    assert.ok(!retired.includes('hunter2'));
    assert.ok(retired.includes('$Lightsetting;1;'));
}));

test('migration without safe storage keeps the password out of settings.json and says so', withDir((dir) => {
    fs.writeFileSync(path.join(dir, 'settings.csv'), LEGACY);
    const secrets = fakeSecrets({ available: false });
    const store = createSettingsStore({ dir, secrets });
    const view = store.load();

    assert.strictEqual(view.secureStorage.available, false);
    assert.ok(view.secureStorage.message.length > 0);
    assert.strictEqual(view.lights.length, 2);
    assert.ok(!fs.readFileSync(path.join(dir, 'settings.json'), 'utf8').includes('hunter2'));
    assert.throws(() => store.getConnectionSettings(), (error) => error.code === SECRET_ERROR);

    secrets.available = true;
    const later = createSettingsStore({ dir, secrets });
    later.load();
    assert.strictEqual(later.getConnectionSettings().password, 'hunter2');
    assert.deepStrictEqual(allFiles(dir), ['settings.csv.migrated', 'settings.json']);
    assert.ok(!fs.readFileSync(path.join(dir, 'settings.csv.migrated'), 'utf8').includes('hunter2'));
}));

test('a leftover old file is emptied of its password when settings.json already exists', withDir((dir) => {
    fs.writeFileSync(path.join(dir, 'settings.csv'), LEGACY);
    createSettingsStore({ dir, secrets: fakeSecrets() }).load();
    fs.writeFileSync(path.join(dir, 'settings.csv'), LEGACY);
    createSettingsStore({ dir, secrets: fakeSecrets() }).load();
    assert.ok(!fs.readFileSync(path.join(dir, 'settings.csv.migrated'), 'utf8').includes('hunter2'));
    assert.ok(!fs.existsSync(path.join(dir, 'settings.csv')));
}));

test('the password is stored encrypted and never returned to the renderer', withDir((dir) => {
    const store = createSettingsStore({ dir, secrets: fakeSecrets() });
    store.load();
    const view = store.saveGeneral('192.168.1.10', 'admin', 's3cret', 'http');
    assert.strictEqual(view.connection.hasPassword, true);
    assert.ok(!JSON.stringify(view).includes('s3cret'));

    const text = fs.readFileSync(path.join(dir, 'settings.json'), 'utf8');
    assert.ok(!text.includes('s3cret'));
    assert.ok(readJson(dir).connection.password.encrypted);
    assert.strictEqual(store.getConnectionSettings().password, 's3cret');
}));

test('a blank password keeps the saved one for the same user and a new user drops it', withDir((dir) => {
    const store = createSettingsStore({ dir, secrets: fakeSecrets() });
    store.load();
    store.saveGeneral('10.0.0.1', 'admin', 's3cret', 'http');
    store.saveGeneral('10.0.0.2', 'admin', '', 'tcp');
    assert.strictEqual(store.getConnectionSettings().password, 's3cret');

    store.saveGeneral('10.0.0.2', 'other', '', 'tcp');
    assert.strictEqual(store.getConnectionSettings().password, '');
    assert.strictEqual(readJson(dir).connection.password, null);

    store.saveGeneral('10.0.0.2', 'admin', 's3cret', 'tcp');
    store.saveGeneral('10.0.0.2', 'admin', '', 'tcp', true);
    assert.strictEqual(store.view().connection.hasPassword, false);
}));

test('without safe storage a password is refused and nothing is written', withDir((dir) => {
    const store = createSettingsStore({ dir, secrets: fakeSecrets({ available: false }) });
    store.load();
    const before = fs.readFileSync(path.join(dir, 'settings.json'), 'utf8');
    assert.throws(() => store.saveGeneral('10.0.0.1', 'admin', 's3cret', 'http'), (error) => error.code === SECRET_ERROR);
    assert.strictEqual(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'), before);
    assert.deepStrictEqual(allFiles(dir), ['settings.json']);

    store.saveGeneral('10.0.0.1', '', '', 'http');
    assert.strictEqual(store.view().connection.host, '10.0.0.1');
}));

test('a password that cannot be decrypted fails closed instead of connecting without it', withDir((dir) => {
    const store = createSettingsStore({ dir, secrets: fakeSecrets() });
    store.load();
    store.saveGeneral('10.0.0.1', 'admin', 's3cret', 'http');
    const settings = readJson(dir);
    settings.connection.password.encrypted = Buffer.from('garbage').toString('base64');
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify(settings));

    const reloaded = createSettingsStore({ dir, secrets: fakeSecrets() });
    reloaded.load();
    assert.throws(() => reloaded.getConnectionSettings(), (error) => error.code === SECRET_ERROR);
}));

test('floor, light, scene and page changes persist', withDir((dir) => {
    const store = createSettingsStore({ dir, secrets: fakeSecrets() });
    store.load();
    store.saveFloors(3, ['One', '', 'Three'], false);
    store.saveLight({ id: 1, floor: 2, x: 10, y: 20, name: 'Moved', module: '9', channel: '8', deviceId: '7' });
    store.saveScene({ id: 1, floor: 1, x: 1, y: 2, name: 'S', scene: '4' });
    store.savePage({ id: 1, floor: 1, x: 3, y: 4, name: 'P', target: '2' });

    const reloaded = createSettingsStore({ dir, secrets: fakeSecrets() }).load();
    assert.deepStrictEqual(reloaded.floors, {
        count: 3,
        names: ['One', 'Floor 2', 'Three'],
        globalEnabled: false,
    });
    const moved = reloaded.lights.find((light) => light.id === 1);
    assert.deepStrictEqual(moved, {
        id: 1, floor: 2, x: 10, y: 20, name: 'Moved', module: '9', channel: '8', deviceId: '7', icon: 'general', circuit: 'dim', host: '',
    });
    assert.ok(reloaded.lights.length > 1);
    assert.ok(reloaded.scenes.some((scene) => scene.id === 1 && scene.name === 'S' && scene.scene === '4'));
    assert.ok(reloaded.pages.some((page) => page.id === 1 && page.name === 'P' && page.target === '2'));
    assert.throws(() => store.saveFloors(7, []), /from 1 to 6/);
}));

test('deleting a light, scene, or page button removes it from the plan settings', withDir((dir) => {
    const store = createSettingsStore({ dir, secrets: fakeSecrets() });
    store.load();
    const beforeLights = store.view().lights.length;
    const beforeScenes = store.view().scenes.length;
    const beforePages = store.view().pages.length;
    assert.ok(beforeLights >= 1);
    assert.ok(beforeScenes >= 1);
    assert.ok(beforePages >= 1);

    store.deleteLight(1);
    store.deleteScene(1);
    store.deletePage(1);

    const view = store.view();
    assert.strictEqual(view.lights.length, beforeLights - 1);
    assert.ok(!view.lights.some((light) => light.id === 1));
    assert.strictEqual(view.scenes.length, beforeScenes - 1);
    assert.ok(!view.scenes.some((scene) => scene.id === 1));
    assert.strictEqual(view.pages.length, beforePages - 1);
    assert.ok(!view.pages.some((page) => page.id === 1));

    const reloaded = createSettingsStore({ dir, secrets: fakeSecrets() }).load();
    assert.ok(!reloaded.lights.some((light) => light.id === 1));
    assert.ok(!reloaded.scenes.some((scene) => scene.id === 1));
    assert.ok(!reloaded.pages.some((page) => page.id === 1));

    assert.throws(() => store.deleteLight(0), /positive number/);
    assert.throws(() => store.deleteScene('x'), /positive number/);
    assert.throws(() => store.deletePage(0), /positive number/);
}));

test('the Electron adapter treats a plain-text Linux backend as unavailable', () => {
    const safe = (backend, available = true) => ({
        isEncryptionAvailable: () => available,
        getSelectedStorageBackend: () => backend,
        encryptString: (text) => Buffer.from(text),
        decryptString: (buffer) => buffer.toString(),
    });
    assert.strictEqual(createElectronSecrets(safe('gnome_libsecret'), 'linux').isAvailable(), true);
    assert.strictEqual(createElectronSecrets(safe('basic_text'), 'linux').isAvailable(), false);
    assert.strictEqual(createElectronSecrets(safe('basic_text'), 'win32').isAvailable(), true);
    assert.strictEqual(createElectronSecrets(safe('gnome_libsecret', false), 'linux').isAvailable(), false);
    assert.ok(createElectronSecrets(safe('basic_text'), 'linux').unavailableReason().length > 0);
});

test('saving the connection settings reports an unavailable safe storage as an error status', withDir(async (dir) => {
    const statuses = [];
    main.setConnectionStatusHandler((status) => statuses.push(status));
    main.setDataDir(dir);
    main.setSecretStore(fakeSecrets({ available: false }));
    try {
        await assert.rejects(main.saveGeneralSettings('10.0.0.1', 'admin', 's3cret', 'http'), /safeStorage|keyring|secure/i);
        assert.strictEqual(main.getSettings().secureStorage.available, false);
        assert.ok(!fs.readFileSync(path.join(dir, 'settings.json'), 'utf8').includes('s3cret'));
    } finally {
        main.setConnectionStatusHandler(() => {});
        main.setSecretStore(null);
    }
}));

test('connecting with a saved password that cannot be unlocked reports why', withDir(async (dir) => {
    fs.writeFileSync(path.join(dir, 'settings.csv'), LEGACY);
    const statuses = [];
    main.setConnectionStatusHandler((status) => statuses.push(status));
    main.setDataDir(dir);
    main.setSecretStore(fakeSecrets({ available: false }));
    try {
        const status = await main.connectFromSettings();
        assert.strictEqual(status.state, 'error');
        assert.match(status.message, /old settings file/);
        assert.strictEqual(main.getConnectionStatus().state, 'error');
        assert.strictEqual(statuses[statuses.length - 1].state, 'error');
    } finally {
        main.setConnectionStatusHandler(() => {});
        main.setSecretStore(null);
    }
}));

test('first-run demo floor images copy from assets/demo when missing', withDir((dir) => {
    const demoDir = path.join(__dirname, '..', 'assets', 'demo');
    assert.ok(fs.existsSync(path.join(demoDir, 'floor-1-image.png')));
    assert.ok(fs.existsSync(path.join(demoDir, 'floor-2-image.png')));

    main.setDataDir(dir);
    assert.strictEqual(main.isFreshDataDir(), true);
    const copied = main.seedDemoFloorImages(demoDir);
    assert.strictEqual(copied.length, 2);
    assert.ok(fs.existsSync(path.join(dir, 'floor-1-image.png')));
    assert.ok(fs.existsSync(path.join(dir, 'floor-2-image.png')));

    const again = main.seedDemoFloorImages(demoDir);
    assert.deepStrictEqual(again, []);
}));

test('testConnection reuses a saved password and reports ok from a clear !OK;', withDir(async (dir) => {
    const http = require('http');
    const user = 'lab';
    const pass = 'secret';
    const requests = [];
    const server = http.createServer((req, res) => {
        let body = '';
        req.on('data', (chunk) => (body += chunk));
        req.on('end', () => {
            requests.push(body);
            let out = '';
            for (const command of body.match(/[$?][^;]*;/g) || []) {
                const parts = command.slice(1, -1).split(',');
                const id = parts[0].toUpperCase();
                if (id === 'USER' && parts.length === 3) {
                    out += `!OK,USER,${parts[1]},***;\r\n`;
                    out += `!USERERR,${parts[1]},${parts[1] === user && parts[2] === pass ? 0 : 1};\r\n`;
                } else if (id === 'OK') {
                    out += '!OK;\r\n';
                }
            }
            res.end(out);
        });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();

    main.setDataDir(dir);
    main.setSecretStore(fakeSecrets());
    main.setConnectionStatusHandler(() => {});
    const store = createSettingsStore({ dir, secrets: fakeSecrets() });
    store.load();
    store.saveGeneral('127.0.0.1', user, pass, 'http', false);

    try {
        const result = await main.testConnection('127.0.0.1', user, '', 'http', { httpPort: port });
        assert.strictEqual(result.ok, true);
        assert.strictEqual(result.status.state, 'connected');
        assert.strictEqual(result.status.user, user);
        assert.ok(requests.some((body) => body === `$USER,${user},${pass};$OK;`));
    } finally {
        main.setConnectionStatusHandler(() => {});
        main.setSecretStore(null);
        await new Promise((resolve) => server.close(resolve));
        server.closeAllConnections?.();
    }
}));

test('connection can store multiple NPU IPs with one shared username', withDir((dir) => {
    const store = createSettingsStore({ dir, secrets: fakeSecrets() });
    store.load();
    const view = store.saveGeneral(
        '10.2.5.104',
        'site-user',
        'secret',
        'http',
        false,
        ['10.2.5.103', '10.2.5.104', '10.2.5.105']
    );
    assert.equal(view.connection.host, '10.2.5.104');
    assert.deepStrictEqual(view.connection.hosts, ['10.2.5.103', '10.2.5.104', '10.2.5.105']);
    assert.equal(view.connection.username, 'site-user');

    const reloaded = createSettingsStore({ dir, secrets: fakeSecrets() }).load();
    assert.equal(reloaded.connection.host, '10.2.5.104');
    assert.deepStrictEqual(reloaded.connection.hosts, ['10.2.5.103', '10.2.5.104', '10.2.5.105']);
    assert.equal(reloaded.connection.username, 'site-user');

    const live = createSettingsStore({ dir, secrets: fakeSecrets() });
    live.load();
    assert.deepStrictEqual(live.getConnectionSettings(), {
        type: 'http',
        host: '10.2.5.104',
        hosts: ['10.2.5.103', '10.2.5.104', '10.2.5.105'],
        username: 'site-user',
        password: 'secret',
    });
}));

test('legacy single-host connection upgrades to a hosts list on load', withDir((dir) => {
    fs.writeFileSync(path.join(dir, 'settings.json'), `${JSON.stringify({
        version: 1,
        connection: { type: 'tcp', host: '192.168.1.20', username: 'npu', password: null },
        floors: { count: 1, names: ['Floor 1'] },
        lights: [],
        scenes: [],
        pages: [],
    }, null, 2)}\n`);
    const view = createSettingsStore({ dir, secrets: fakeSecrets() }).load();
    assert.equal(view.connection.host, '192.168.1.20');
    assert.deepStrictEqual(view.connection.hosts, ['192.168.1.20']);
    assert.equal(view.connection.username, 'npu');
}));

test('lights scenes and plates normalize host bindings; legacy missing host inherits primary', withDir((dir) => {
    const store = createSettingsStore({ dir, secrets: fakeSecrets() });
    store.load();

    const light = normalizeLight({
        id: 99,
        floor: 1,
        x: 1,
        y: 2,
        name: 'Bound',
        module: '1',
        channel: '1',
        deviceId: '12',
        host: ' 10.9.9.9 ',
    });
    assert.equal(light.host, '10.9.9.9');

    const legacyLight = normalizeLight({
        id: 100,
        floor: 1,
        x: 1,
        y: 2,
        name: 'Legacy',
        module: '1',
        channel: '1',
        deviceId: '12',
    });
    assert.equal(legacyLight.host, '');

    const scene = normalizeScene({
        id: 7,
        floor: 1,
        x: 1,
        y: 2,
        name: 'Evening',
        scene: '42',
        area: '4',
        host: '10.2.5.104',
    });
    assert.equal(scene.host, '10.2.5.104');

    const plate = normalizePlate({
        id: 3,
        floor: 1,
        x: 1,
        y: 2,
        name: 'Hall',
        address: '010',
        deviceId: '2',
        area: '4',
        layout: '5',
        host: '10.2.5.105',
    });
    assert.equal(plate.host, '10.2.5.105');

    const sensor = normalizeSensor({
        id: 4,
        floor: 1,
        x: 3,
        y: 4,
        name: 'Landing PIR',
        address: '015',
        deviceId: '24',
        channel: '8',
        host: '10.2.5.106',
    });
    assert.equal(sensor.host, '10.2.5.106');
    assert.equal(sensor.channel, '1');
    assert.equal(sensor.address, '015');

    store.saveLight(light);
    store.saveScene(scene);
    store.savePlate(plate);
    store.saveSensor(sensor);
    const view = store.view();
    assert.equal(view.lights.find((item) => item.id === 99).host, '10.9.9.9');
    assert.equal(view.scenes.find((item) => item.id === 7).host, '10.2.5.104');
    assert.equal(view.plates.find((item) => item.id === 3).host, '10.2.5.105');
    assert.equal(view.sensors.find((item) => item.id === 4).host, '10.2.5.106');

    assert.equal(shouldShowHostPicker(['10.0.0.1']), false);
    assert.equal(shouldShowHostPicker(['10.0.0.1', '10.0.0.2']), true);
}));
