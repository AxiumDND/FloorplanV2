'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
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
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'floorplan-demo-offline-'));
        try {
            await run(dir);
        } finally {
            main.setConnectionStatusHandler(() => {});
            main.setSecretStore(null);
            fs.rmSync(dir, { recursive: true, force: true });
        }
    };
}

async function listenGateway() {
    const requests = [];
    const server = http.createServer((req, res) => {
        let body = '';
        req.on('data', (chunk) => (body += chunk));
        req.on('end', () => {
            requests.push({ url: req.url, body });
            let out = '';
            for (const command of body.match(/[$?][^;]*;/g) || []) {
                const parts = command.slice(1, -1).split(',');
                const id = parts[0].toUpperCase();
                if (id === 'USER' && parts.length === 3) {
                    out += `!OK,USER,${parts[1]},***;\r\n`;
                    out += `!USERERR,${parts[1]},0;\r\n`;
                } else if (id === 'OK') {
                    out += '!OK;\r\n';
                } else {
                    out += '!OK;\r\n';
                }
            }
            res.end(out || '!OK;\r\n');
        });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    return {
        port: server.address().port,
        requests,
        async close() {
            await new Promise((resolve) => server.close(resolve));
            server.closeAllConnections?.();
        },
    };
}

test('loadDemo stays offline and blocks send/test/connect traffic', withDir(async (dir) => {
    const gateway = await listenGateway();
    const statuses = [];
    main.setDataDir(dir);
    main.setDemoAssetsDir(path.join(dir, 'missing-demo'));
    main.setSecretStore(fakeSecrets());
    main.setConnectionStatusHandler((status) => statuses.push(status));

    try {
        const view = await main.loadDemo();
        assert.equal(view.project.isDemo, true);
        assert.equal(main.allowLiveNpu(), false);
        assert.equal(main.isDemoSession(), true);

        const status = main.getConnectionStatus();
        assert.equal(status.state, 'disconnected');
        assert.match(status.message, /demo mode/i);
        assert.match(status.message, /fake data only/i);

        assert.equal(main.sendCommand('$CHANFADE,001,01,1,100,200;'), false);

        await assert.rejects(
            () => main.fetchNpuInfoNames(),
            /demo mode/i
        );
        await assert.rejects(
            () => main.fetchNpuInfoLevels(),
            /demo mode/i
        );

        const probed = await main.testConnection('127.0.0.1', 'test', 'test', 'http', { httpPort: gateway.port });
        assert.equal(probed.ok, false);
        assert.equal(probed.status.state, 'disconnected');
        assert.equal(gateway.requests.length, 0);

        const reconnect = await main.connectFromSettings();
        assert.equal(reconnect.state, 'disconnected');
        assert.equal(gateway.requests.length, 0);
        assert.ok(statuses.some((entry) => /fake data only/i.test(entry.message || '')));
    } finally {
        await gateway.close();
    }
}));

test('newProject leaves demo and may use the live gateway path', withDir(async (dir) => {
    const gateway = await listenGateway();
    main.setDataDir(dir);
    main.setDemoAssetsDir(path.join(dir, 'missing-demo'));
    main.setSecretStore(fakeSecrets());
    main.setConnectionStatusHandler(() => {});

    try {
        await main.loadDemo();
        assert.equal(main.allowLiveNpu(), false);

        const fresh = await main.newProject();
        assert.equal(fresh.project.isDemo, false);
        assert.equal(fresh.project.isUntitled, true);
        assert.equal(main.allowLiveNpu(), true);

        await main.saveGeneralSettings('127.0.0.1', 'lab', 'secret', 'http', false);
        // connectFromSettings uses default HTTP port 80; probe with testConnection + httpPort.
        const probed = await main.testConnection('127.0.0.1', 'lab', 'secret', 'http', { httpPort: gateway.port });
        assert.equal(probed.ok, true);
        assert.ok(gateway.requests.length >= 1);
        assert.equal(typeof main.sendCommand('$OK;'), 'boolean');
    } finally {
        await gateway.close();
    }
}));

test('returning to demo disconnects after a live project session', withDir(async (dir) => {
    main.setDataDir(dir);
    main.setDemoAssetsDir(path.join(dir, 'missing-demo'));
    main.setSecretStore(fakeSecrets());
    main.setConnectionStatusHandler(() => {});

    await main.newProject();
    assert.equal(main.allowLiveNpu(), true);

    const demo = await main.loadDemo();
    assert.equal(demo.project.isDemo, true);
    assert.equal(main.allowLiveNpu(), false);
    assert.equal(main.getConnectionStatus().state, 'disconnected');
    assert.equal(main.sendCommand('?CHANLEVELX,001,001,001;'), false);
}));
