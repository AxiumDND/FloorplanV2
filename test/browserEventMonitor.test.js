'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');

async function loadMonitor() {
    const url = pathToFileURL(path.join(__dirname, '../src/Modules/browserEventMonitor.js')).href;
    return import(url);
}

test('browser event monitor reports unavailable without ModeTcpSocket plugin', async () => {
    const { createBrowserEventMonitor } = await loadMonitor();
    const statuses = [];
    const monitor = createBrowserEventMonitor({
        onStatus: (status) => statuses.push({ ...status }),
    });

    monitor.start({
        host: '10.2.5.103',
        username: 'test',
        password: 'test',
    });

    // Allow the async openSocket path to settle.
    await new Promise((resolve) => setTimeout(resolve, 30));
    const last = statuses[statuses.length - 1];
    assert.ok(last);
    assert.equal(last.state, 'unavailable');
    assert.match(String(last.message || ''), /ModeTcpSocket|plugin/i);
    monitor.stop();
});

test('browser event monitor exports enable-filter commands', async () => {
    const mod = await loadMonitor();
    assert.equal(mod.ENABLE_SCENE_EVENTS, '$EVTSCN,1;');
    assert.equal(mod.ENABLE_OUTPUT_EVENTS, '$EVTOUT,1;');
    assert.equal(mod.ENABLE_DISPLAY_EVENTS, '$EVTDIS,1;');
    assert.equal(mod.ENABLE_CONTACT_EVENTS, '$EVTCIN,1;');
    assert.equal(mod.TCP_PORT, 26);
});
