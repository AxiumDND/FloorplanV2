'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const EventEmitter = require('events');

const { closeTcpSocket, createGatewayConnection } = require('../src/Scripts/gatewayConnection');
const main = require('../src/Scripts/mainFunctions');

const USER = 'tester';
const PASS = 'secret';

function listen(server) {
    return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}

function waitFor(list, predicate, label, timeoutMs = 3000) {
    return new Promise((resolve, reject) => {
        const started = Date.now();
        const tick = () => {
            const match = list.find(predicate);
            if (match) {
                resolve(match);
                return;
            }
            if (Date.now() - started > timeoutMs) {
                reject(new Error(`Timed out waiting for ${label}`));
                return;
            }
            setTimeout(tick, 15);
        };
        tick();
    });
}

function fakeSecrets() {
    return {
        isAvailable: () => true,
        unavailableReason: () => '',
        encrypt: (text) => Buffer.from(String(text), 'utf8'),
        decrypt: (buffer) => Buffer.from(buffer).toString('utf8'),
    };
}

test('closeTcpSocket prefers end() then destroys if the peer stalls', async () => {
    const ended = [];
    const destroyed = [];
    const socket = new EventEmitter();
    socket.destroyed = false;
    socket.connecting = false;
    socket.writable = true;
    socket.end = () => {
        ended.push(true);
    };
    socket.destroy = () => {
        destroyed.push(true);
        socket.destroyed = true;
        socket.emit('close');
    };

    closeTcpSocket(socket, { graceMs: 30 });
    assert.equal(ended.length, 1);
    assert.equal(destroyed.length, 0);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(destroyed.length, 1);
});

test('closeTcpSocket destroys immediately while still connecting', () => {
    const socket = new EventEmitter();
    socket.destroyed = false;
    socket.connecting = true;
    socket.writable = false;
    let ended = false;
    let destroyed = false;
    socket.end = () => {
        ended = true;
    };
    socket.destroy = () => {
        destroyed = true;
        socket.destroyed = true;
    };

    closeTcpSocket(socket, { graceMs: 5000 });
    assert.equal(ended, false);
    assert.equal(destroyed, true);
});

test('shutdownNpuConnections stops the TCP event monitor and disconnects control', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mode-tcp-shutdown-'));
    const sockets = [];
    const tcpServer = net.createServer((socket) => {
        sockets.push(socket);
        socket.setEncoding('utf8');
        socket.write('!GATRDY;\r\n!VERSION,02.00;\r\n');
        let buffer = '';
        socket.on('data', (chunk) => {
            buffer += chunk;
            const commands = buffer.match(/[$?][^;]*;/g) || [];
            buffer = buffer.replace(/[$?][^;]*;/g, '');
            for (const command of commands) {
                const parts = command.slice(1, -1).split(',');
                const id = parts[0].toUpperCase();
                if (id === 'USER' && parts.length === 3) {
                    const ok = parts[1] === USER && parts[2] === PASS;
                    socket.write(`!OK,USER,${parts[1]},***;\r\n`);
                    socket.write(`!USERERR,${parts[1]},${ok ? 0 : 1};\r\n`);
                } else if (id === 'OK') {
                    socket.write('!OK;\r\n');
                } else if (id === 'EVTSCN' || id === 'EVTOUT' || id === 'EVTDIS') {
                    socket.write(`!OK,${id},${parts[1] || 1};\r\n`);
                } else {
                    socket.write(`!OK,${id};\r\n`);
                }
            }
        });
    });
    const tcpPort = await listen(tcpServer);
    const httpServer = http.createServer((req, res) => {
        let body = '';
        req.on('data', (chunk) => {
            body += chunk;
        });
        req.on('end', () => {
            let out = '';
            const commands = body.match(/[$?][^;]*;/g) || [];
            for (const command of commands) {
                const parts = command.slice(1, -1).split(',');
                const id = parts[0].toUpperCase();
                if (id === 'USER' && parts.length === 3) {
                    const ok = parts[1] === USER && parts[2] === PASS;
                    out += `!OK,USER,${parts[1]},***;\r\n`;
                    out += `!USERERR,${parts[1]},${ok ? 0 : 1};\r\n`;
                } else {
                    out += `!OK,${id};\r\n`;
                }
            }
            res.end(out || '!OK;\r\n');
        });
    });
    const httpPort = await listen(httpServer);
    const statuses = [];

    main.setDataDir(dir);
    main.setDemoAssetsDir(path.join(dir, 'missing-demo'));
    main.setSecretStore(fakeSecrets());
    main.setGatewayTestPorts({ httpPort, tcpPort });
    main.setConnectionStatusHandler((status) => statuses.push({ ...status }));

    try {
        await main.newProject();
        await main.saveGeneralSettings('127.0.0.1', USER, PASS, 'http', false, ['127.0.0.1']);
        await waitFor(statuses, (status) => status.state === 'connected' && status.type === 'http', 'http connected');
        await waitFor(statuses, (status) => status.liveEvents === 'listening', 'live events listening');
        assert.ok(sockets.length >= 1);

        main.shutdownNpuConnections('quit');
        assert.equal(main.getEventMonitorStatus().state, 'off');
        assert.equal(main.getConnectionStatus().state, 'disconnected');

        const closedDeadline = Date.now() + 2000;
        while (Date.now() < closedDeadline) {
            if (sockets.every((socket) => socket.destroyed || !socket.writable)) {
                break;
            }
            await new Promise((resolve) => setTimeout(resolve, 20));
        }
        assert.ok(
            sockets.every((socket) => socket.destroyed || !socket.writable),
            'expected monitor sockets to be closed after shutdown'
        );
    } finally {
        main.setGatewayTestPorts({});
        main.setConnectionStatusHandler(() => {});
        try {
            await main.loadDemo();
        } catch {
            // ignore
        }
        for (const socket of sockets) {
            socket.destroy();
        }
        await new Promise((resolve) => tcpServer.close(resolve));
        await new Promise((resolve) => httpServer.close(resolve));
        httpServer.closeAllConnections?.();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('Electron and Capacitor quit paths call NPU shutdown helpers', () => {
    const mainJs = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
    assert.match(mainJs, /before-quit/);
    assert.match(mainJs, /will-quit/);
    assert.match(mainJs, /shutdownNpuConnections\('quit'\)/);

    const adapter = fs.readFileSync(path.join(__dirname, '..', 'src', 'Scripts', 'capacitorAdapter.js'), 'utf8');
    assert.match(adapter, /shutdownNpuConnections\('exit-app'\)/);
    assert.match(adapter, /appStateChange/);
    assert.match(adapter, /stopEventMonitor\('background'\)/);
    assert.match(adapter, /bindAppLifecycle\(\)/);

    const plugin = fs.readFileSync(
        path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'java',
            'com', 'modelighting', 'modefloorplan', 'ModeTcpSocketPlugin.java'),
        'utf8'
    );
    assert.match(plugin, /handleOnDestroy/);
    assert.match(plugin, /closeAllSockets/);
});

test('gateway disconnect tears down a live TCP control socket', async () => {
    const sockets = [];
    const server = net.createServer((socket) => {
        sockets.push(socket);
        socket.setEncoding('utf8');
        socket.write('!GATRDY;\r\n!VERSION,02.00;\r\n');
        let buffer = '';
        socket.on('data', (chunk) => {
            buffer += chunk;
            const commands = buffer.match(/[$?][^;]*;/g) || [];
            buffer = buffer.replace(/[$?][^;]*;/g, '');
            for (const command of commands) {
                const parts = command.slice(1, -1).split(',');
                const id = parts[0].toUpperCase();
                if (id === 'USER' && parts.length === 3) {
                    socket.write(`!OK,USER,${parts[1]},***;\r\n`);
                    socket.write(`!USERERR,${parts[1]},0;\r\n`);
                } else {
                    socket.write('!OK;\r\n');
                }
            }
        });
    });
    const port = await listen(server);
    const statuses = [];
    const connection = createGatewayConnection({
        onStatus: (status) => statuses.push({ ...status }),
    });

    try {
        connection.connect({
            type: 'tcp',
            host: '127.0.0.1',
            username: USER,
            password: PASS,
            tcpPort: port,
        });
        await waitFor(statuses, (status) => status.state === 'connected', 'tcp connected');
        assert.equal(sockets.length, 1);

        connection.disconnect();
        assert.equal(connection.getStatus().state, 'disconnected');
        await new Promise((resolve) => setTimeout(resolve, 50));
        assert.ok(sockets[0].destroyed || !sockets[0].writable);
    } finally {
        connection.disconnect();
        for (const socket of sockets) {
            socket.destroy();
        }
        await new Promise((resolve) => server.close(resolve));
    }
});
