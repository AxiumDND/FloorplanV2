'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('net');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const {
    createEventMonitor,
    ENABLE_SCENE_EVENTS,
    ENABLE_OUTPUT_EVENTS,
    ENABLE_DISPLAY_EVENTS,
    ENABLE_CONTACT_EVENTS,
} = require('../src/Scripts/eventMonitor');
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
            const match = typeof list === 'function' ? null : list.find(predicate);
            if (typeof list === 'function') {
                if (list()) {
                    resolve(true);
                    return;
                }
            } else if (match) {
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

function listenOn(server, host = '127.0.0.1') {
    return new Promise((resolve) => server.listen(0, host, () => resolve(server.address().port)));
}

async function tcpEventGateway({ failLogin = false, bindHost = '127.0.0.1' } = {}) {
    const sockets = [];
    const received = [];
    const server = net.createServer((socket) => {
        sockets.push(socket);
        socket.setEncoding('utf8');
        socket.write('!GATRDY;\r\n!VERSION,02.00;\r\n');
        let buffer = '';
        socket.on('data', (chunk) => {
            buffer += chunk;
            received.push(chunk);
            const commands = buffer.match(/[$?][^;]*;/g) || [];
            buffer = buffer.replace(/[$?][^;]*;/g, '');
            for (const command of commands) {
                const parts = command.slice(1, -1).split(',');
                const id = parts[0].toUpperCase();
                if (id === 'USER' && parts.length === 3) {
                    const ok = !failLogin && parts[1] === USER && parts[2] === PASS;
                    socket.write(`!OK,USER,${parts[1]},***;\r\n`);
                    socket.write(`!USERERR,${parts[1]},${ok ? 0 : 1};\r\n`);
                } else if (id === 'OK') {
                    socket.write('!OK;\r\n');
                } else if (id === 'EVTSCN' || id === 'EVTOUT' || id === 'EVTDIS' || id === 'EVTCIN') {
                    socket.write(`!OK,${id},${parts[1] || 1};\r\n`);
                } else {
                    socket.write(`!OK,${id};\r\n`);
                }
            }
        });
    });
    const port = await listenOn(server, bindHost);
    return {
        port,
        received,
        sockets,
        async close() {
            for (const socket of sockets) {
                socket.destroy();
            }
            await new Promise((resolve) => server.close(resolve));
        },
        emit(message) {
            for (const socket of sockets) {
                if (!socket.destroyed && socket.writable) {
                    try {
                        socket.write(message);
                    } catch {
                        // Peer may already have been replaced/closed.
                    }
                }
            }
        },
    };
}

test('event monitor logs in, enables EVTSCN/EVTOUT/EVTDIS/EVTCIN, and dispatches !SCNSTATE', async () => {
    const gateway = await tcpEventGateway();
    const statuses = [];
    const events = [];
    const monitor = createEventMonitor({
        onStatus: (status) => statuses.push({ ...status }),
        onEvent: (message) => events.push(message),
        keepaliveMs: 60_000,
        maxAgeMs: 120_000,
        livenessMs: 120_000,
        backoffStartMs: 50,
        backoffCapMs: 200,
    });

    try {
        monitor.start({ host: '127.0.0.1', tcpPort: gateway.port, username: USER, password: PASS });
        await waitFor(statuses, (status) => status.state === 'listening', 'listening');
        await waitFor(() => /\$EVTSCN,1;/.test(gateway.received.join('')), null, 'EVTSCN enable');

        const tx = gateway.received.join('');
        assert.match(tx, /\$USER,tester,secret;/);
        assert.match(tx, /\$EVTSCN,1;/);
        assert.match(tx, /\$EVTOUT,1;/);
        assert.match(tx, /\$EVTDIS,1;/);
        assert.match(tx, /\$EVTCIN,1;/);
        assert.equal(ENABLE_SCENE_EVENTS, '$EVTSCN,1;');
        assert.equal(ENABLE_OUTPUT_EVENTS, '$EVTOUT,1;');
        assert.equal(ENABLE_DISPLAY_EVENTS, '$EVTDIS,1;');
        assert.equal(ENABLE_CONTACT_EVENTS, '$EVTCIN,1;');

        gateway.emit('!SCNSTATE,00008,1,255,00001000;\r\n');
        await waitFor(events, (message) => message.includes('SCNSTATE'), 'scene event');
        assert.equal(events.at(-1), '!SCNSTATE,00008,1,255,00001000;');
    } finally {
        monitor.stop('test');
        await gateway.close();
    }
});

test('event monitor stops and ignores late sockets after host change', async () => {
    const first = await tcpEventGateway();
    const second = await tcpEventGateway();
    const statuses = [];
    const events = [];
    const monitor = createEventMonitor({
        onStatus: (status) => statuses.push({ ...status }),
        onEvent: (message) => events.push(message),
        keepaliveMs: 60_000,
        maxAgeMs: 120_000,
        livenessMs: 120_000,
        backoffStartMs: 20,
        backoffCapMs: 100,
    });

    try {
        monitor.start({ host: '127.0.0.1', tcpPort: first.port, username: USER, password: PASS });
        await waitFor(statuses, (status) => status.state === 'listening', 'first listening');
        await waitFor(() => /\$EVTSCN,1;/.test(first.received.join('')), null, 'first EVTSCN');

        monitor.start({ host: '127.0.0.1', tcpPort: second.port, username: USER, password: PASS });
        await waitFor(statuses, (status) => status.state === 'listening', 'second listening');
        await waitFor(() => /\$EVTSCN,1;/.test(second.received.join('')), null, 'second EVTSCN');
        await first.close();

        second.emit('!SCNSTATE,00002,1,200,0;\r\n');
        await waitFor(events, (message) => message.includes('00002'), 'second host event');
        assert.equal(events.some((message) => message.includes('00001')), false);
    } finally {
        monitor.stop('test');
        try {
            await first.close();
        } catch {
            // already closed
        }
        await second.close();
    }
});

test('event monitor becomes unavailable on login failure and does not keep reconnecting', async () => {
    const gateway = await tcpEventGateway({ failLogin: true });
    const statuses = [];
    const monitor = createEventMonitor({
        onStatus: (status) => statuses.push({ ...status }),
        keepaliveMs: 60_000,
        maxAgeMs: 120_000,
        livenessMs: 120_000,
        backoffStartMs: 20,
        backoffCapMs: 40,
    });

    try {
        monitor.start({ host: '127.0.0.1', tcpPort: gateway.port, username: USER, password: 'wrong' });
        await waitFor(statuses, (status) => status.state === 'unavailable', 'unavailable');
        assert.equal(monitor._isWanted(), false);
        await new Promise((resolve) => setTimeout(resolve, 80));
        assert.equal(statuses.filter((status) => status.state === 'connecting').length, 1);
    } finally {
        monitor.stop('test');
        await gateway.close();
    }
});

test('demo mode never opens TCP events; live HTTP project opens monitor on primary host', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'floorplan-evt-'));
    const tcp = await tcpEventGateway();
    const httpServer = http.createServer((req, res) => {
        let body = '';
        req.on('data', (chunk) => (body += chunk));
        req.on('end', () => {
            let out = '';
            for (const command of body.match(/[$?][^;]*;/g) || []) {
                const parts = command.slice(1, -1).split(',');
                const id = parts[0].toUpperCase();
                if (id === 'USER') {
                    out += `!OK,USER,${parts[1]},***;\r\n!USERERR,${parts[1]},0;\r\n`;
                } else if (id === 'OK') {
                    out += '!OK;\r\n';
                } else {
                    out += `!OK,${id};\r\n`;
                }
            }
            res.end(out || '!OK;\r\n');
        });
    });
    const httpPort = await listen(httpServer);
    const statuses = [];
    const gatewayMessages = [];

    main.setDataDir(dir);
    main.setDemoAssetsDir(path.join(dir, 'missing-demo'));
    main.setSecretStore(fakeSecrets());
    main.setGatewayTestPorts({ httpPort, tcpPort: tcp.port });
    main.setConnectionStatusHandler((status) => statuses.push({ ...status }));
    main.setGatewayMessageHandler((message) => gatewayMessages.push(message));

    try {
        await main.loadDemo();
        assert.equal(main.getEventMonitorStatus().state, 'off');
        assert.equal(main.allowLiveNpu(), false);
        assert.equal(main.sendCommand('$OK;'), false);
        assert.equal(tcp.sockets.length, 0);

        await main.newProject();
        await main.saveGeneralSettings('127.0.0.1', USER, PASS, 'http', false, ['127.0.0.1']);
        await waitFor(statuses, (status) => status.state === 'connected' && status.type === 'http', 'http connected');
        await waitFor(statuses, (status) => status.liveEvents === 'listening', 'live events listening');
        assert.equal(main.getEventMonitorStatus().state, 'listening');
        await waitFor(() => /\$EVTSCN,1;/.test(tcp.received.join('')), null, 'monitor EVTSCN');

        tcp.emit('!SCNSTATE,00003,1,128,0;\r\n');
        await waitFor(
            gatewayMessages,
            (message) => {
                const text = typeof message === 'string' ? message : (message && message.message) || '';
                return String(text).includes('SCNSTATE,00003');
            },
            'forwarded scene event'
        );
        const forwarded = gatewayMessages.find((message) => {
            const text = typeof message === 'string' ? message : (message && message.message) || '';
            return String(text).includes('SCNSTATE,00003');
        });
        assert.equal(typeof forwarded, 'object');
        assert.equal(forwarded.host, '127.0.0.1');

        const tested = await main.testConnection('127.0.0.1', USER, PASS, 'http', { httpPort });
        assert.equal(tested.ok, true);
        assert.equal(main.getEventMonitorStatus().state, 'off');

        await main.loadDemo();
        assert.equal(main.getEventMonitorStatus().state, 'off');
        assert.equal(tcp.sockets.filter((socket) => !socket.destroyed).length, 0);
    } finally {
        main.setGatewayTestPorts({});
        main.setConnectionStatusHandler(() => {});
        main.setGatewayMessageHandler(() => {});
        try {
            await main.loadDemo();
        } catch {
            // ignore cleanup
        }
        await tcp.close();
        await new Promise((resolve) => httpServer.close(resolve));
        httpServer.closeAllConnections?.();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('live HTTP project opens TCP event monitors for every hosts[] entry', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'floorplan-evt-multi-'));
    // Bind all interfaces so both 127.0.0.1 and 127.0.0.2 loopback aliases can connect.
    const tcp = await tcpEventGateway({ bindHost: '0.0.0.0' });
    const httpServer = http.createServer((req, res) => {
        let body = '';
        req.on('data', (chunk) => (body += chunk));
        req.on('end', () => {
            let out = '';
            for (const command of body.match(/[$?][^;]*;/g) || []) {
                const parts = command.slice(1, -1).split(',');
                const id = parts[0].toUpperCase();
                if (id === 'USER') {
                    out += `!OK,USER,${parts[1]},***;\r\n!USERERR,${parts[1]},0;\r\n`;
                } else if (id === 'OK') {
                    out += '!OK;\r\n';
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
    main.setGatewayTestPorts({ httpPort, tcpPort: tcp.port });
    main.setConnectionStatusHandler((status) => statuses.push({ ...status }));
    main.setGatewayMessageHandler(() => {});

    try {
        await main.newProject();
        // Both hosts share the same loopback TCP test port (unique host strings, one fake NPU).
        await main.saveGeneralSettings('127.0.0.1', USER, PASS, 'http', false, ['127.0.0.1', '127.0.0.2']);
        await waitFor(statuses, (status) => status.state === 'connected' && status.type === 'http', 'http connected');
        await waitFor(statuses, (status) => status.liveEvents === 'listening', 'live events listening');

        const monitor = main.getEventMonitorStatus();
        assert.equal(monitor.state, 'listening');
        assert.ok(monitor.byHost);
        assert.ok(monitor.byHost['127.0.0.1']);
        assert.ok(monitor.byHost['127.0.0.2']);
        // One Raw IP session per configured host (both hit the same test gateway).
        await waitFor(() => tcp.sockets.filter((socket) => !socket.destroyed).length >= 2, null, 'two monitor sockets');
        // Listening is set before enableFilters TX lands — wait for the filter batch
        // (now includes $EVTCIN as well as $EVTDIS) before asserting.
        await waitFor(() => /\$EVTDIS,1;/.test(tcp.received.join('')), null, 'EVTDIS enable');
        await waitFor(() => /\$EVTCIN,1;/.test(tcp.received.join('')), null, 'EVTCIN enable');
        assert.match(tcp.received.join(''), /\$EVTDIS,1;/);
        assert.match(tcp.received.join(''), /\$EVTCIN,1;/);
    } finally {
        main.setGatewayTestPorts({});
        main.setConnectionStatusHandler(() => {});
        main.setGatewayMessageHandler(() => {});
        try {
            await main.loadDemo();
        } catch {
            // ignore cleanup
        }
        await tcp.close();
        await new Promise((resolve) => httpServer.close(resolve));
        httpServer.closeAllConnections?.();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
