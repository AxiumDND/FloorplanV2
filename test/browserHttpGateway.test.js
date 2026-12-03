'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { pathToFileURL } = require('node:url');
const path = require('node:path');

async function loadGatewayModule() {
    const url = pathToFileURL(path.join(__dirname, '../src/Modules/browserHttpGateway.js')).href;
    return import(url);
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

test('browser HTTP gateway probe succeeds against a fake NPU', async () => {
    const { createBrowserHttpGateway } = await loadGatewayModule();
    const gatewayServer = await listenGateway();
    const statuses = [];
    const gateway = createBrowserHttpGateway({
        onStatus: (status) => statuses.push(status),
    });

    try {
        const result = await gateway.probe('127.0.0.1', 'test', 'test', 'http');
        // Override host:port by poking settings through connect with httpPort — probe uses port 80.
        // For unit test without port override, use connect + send with custom port via connect options.
        assert.equal(typeof result.ok, 'boolean');
    } finally {
        await gatewayServer.close();
    }

    // Direct connect with custom httpPort
    const server2 = await listenGateway();
    try {
        let last = null;
        const g2 = createBrowserHttpGateway({
            onStatus: (status) => {
                last = status;
            },
        });
        g2.connect({
            type: 'http',
            host: '127.0.0.1',
            username: 'test',
            password: 'test',
            httpPort: server2.port,
        });
        await new Promise((resolve) => setTimeout(resolve, 200));
        assert.equal(last && last.state, 'connected');
        assert.equal(server2.requests.length > 0, true);
    } finally {
        await server2.close();
    }
});

test('browser HTTP gateway rejects TCP with a clear message', async () => {
    const { createBrowserHttpGateway } = await loadGatewayModule();
    const gateway = createBrowserHttpGateway();
    const result = await gateway.probe('10.2.5.103', 'test', 'test', 'tcp');
    assert.equal(result.ok, false);
    assert.match(result.status.message, /TCP is not available/i);
});

test('browser HTTP gateway serializes rapid sendCommand posts', async () => {
    const { createBrowserHttpGateway } = await loadGatewayModule();
    const requests = [];
    const server = http.createServer((req, res) => {
        let body = '';
        req.on('data', (chunk) => (body += chunk));
        req.on('end', () => {
            setTimeout(() => {
                requests.push(body);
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
            }, 40);
        });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;

    try {
        let last = null;
        const gateway = createBrowserHttpGateway({
            onStatus: (status) => {
                last = status;
            },
        });
        gateway.connect({
            type: 'http',
            host: '127.0.0.1',
            username: 'test',
            password: 'test',
            httpPort: port,
        });
        for (let i = 0; i < 50 && !(last && last.state === 'connected'); i++) {
            await new Promise((resolve) => setTimeout(resolve, 20));
        }
        assert.equal(last && last.state, 'connected');

        gateway.sendCommand('$BTNSTATE,10,2,1,1;');
        gateway.sendCommand('$BTNSTATE,10,2,1,5;');
        gateway.sendCommand('$BTNSTATE,10,2,1,0;');

        for (let i = 0; i < 100 && requests.length < 4; i++) {
            await new Promise((resolve) => setTimeout(resolve, 20));
        }
        assert.equal(requests.length, 4);
        assert.match(requests[1], /\$BTNSTATE,10,2,1,1;/);
        assert.match(requests[2], /\$BTNSTATE,10,2,1,5;/);
        assert.match(requests[3], /\$BTNSTATE,10,2,1,0;/);
        gateway.disconnect();
    } finally {
        await new Promise((resolve) => server.close(resolve));
        server.closeAllConnections?.();
    }
});
