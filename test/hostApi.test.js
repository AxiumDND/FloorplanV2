'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

async function loadHost() {
    return import('../src/Modules/hostApi.js');
}

test('hasHostApi is false without window.myAPI', async () => {
    const previous = global.window;
    global.window = {};
    const { hasHostApi } = await loadHost();
    assert.equal(hasHostApi(), false);
    if (previous === undefined) {
        delete global.window;
    } else {
        global.window = previous;
    }
});

test('hostApi delegates to window.myAPI for gateway and project methods', async () => {
    const calls = [];
    global.window = {
        myAPI: {
            sendCommand(command, options) {
                calls.push(['sendCommand', command, options]);
                return Promise.resolve({ success: true });
            },
            saveLight(light) {
                calls.push(['saveLight', light]);
                return Promise.resolve({ success: true });
            },
            initializeSettings() {
                calls.push(['initializeSettings']);
                return Promise.resolve({ success: true, data: {} });
            },
            onConnectionStatus(cb) {
                calls.push(['onConnectionStatus']);
                cb({ state: 'connected', type: 'http' });
                return () => {};
            },
        },
    };

    const { hostApi, hasHostApi } = await loadHost();
    assert.equal(hasHostApi(), true);

    await hostApi.sendCommand('$FADE,1,255,0;');
    await hostApi.sendCommand('$SCNRECALL,42;', { host: '10.0.0.2' });
    await hostApi.saveLight({ id: 1 });
    await hostApi.initializeSettings();

    let statusSeen = null;
    hostApi.onConnectionStatus((status) => {
        statusSeen = status;
    });

    assert.deepEqual(calls.map((entry) => entry[0]), [
        'sendCommand',
        'sendCommand',
        'saveLight',
        'initializeSettings',
        'onConnectionStatus',
    ]);
    assert.equal(calls[0][1], '$FADE,1,255,0;');
    assert.deepEqual(calls[0][2], {});
    assert.equal(calls[1][1], '$SCNRECALL,42;');
    assert.deepEqual(calls[1][2], { host: '10.0.0.2' });
    assert.deepEqual(statusSeen, { state: 'connected', type: 'http' });

    delete global.window;
});

test('hostApi throws a clear error when the bridge is missing', async () => {
    global.window = {};
    const { hostApi } = await loadHost();
    assert.throws(() => hostApi.sendCommand('x'), /Host API unavailable/);
    delete global.window;
});
