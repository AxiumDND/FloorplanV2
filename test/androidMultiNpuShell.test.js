'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.join(__dirname, '..');

function read(rel) {
    return fs.readFileSync(path.join(root, rel), 'utf8');
}

test('CapacitorHttp enabled and shared native helper used by Info + gateway', () => {
    const config = JSON.parse(read('capacitor.config.json'));
    assert.equal(config.plugins?.CapacitorHttp?.enabled, true);

    const gateway = read('src/Modules/browserHttpGateway.js');
    assert.match(gateway, /capacitorHttpPlugin/);
    assert.match(gateway, /nativeHttpRequest/);
    assert.match(gateway, /capacitorNativeHttp/);

    const info = read('src/Modules/browserNpuInfo.js');
    assert.match(info, /capacitorNativeHttp/);
});

test('Android TCP monitor awaits disconnect before reconnect/connect', () => {
    const source = read('src/Modules/browserEventMonitor.js');
    assert.match(source, /disconnectChain/);
    assert.match(source, /enqueueDestroy/);
    assert.match(source, /await disconnectChain/);
    assert.match(source, /ENABLE_CONTACT_EVENTS/);
    assert.match(source, /\$EVTSCN,1;/);
    assert.match(source, /\$EVTOUT,1;/);
    assert.match(source, /\$EVTCIN,1;/);
});

test('ModeTcpSocket plugin closes all sockets on destroy', () => {
    const plugin = read(
        'android/app/src/main/java/com/modelighting/modefloorplan/ModeTcpSocketPlugin.java'
    );
    assert.match(plugin, /handleOnDestroy/);
    assert.match(plugin, /closeAllSockets/);
    assert.match(plugin, /ConcurrentHashMap/);
});

test('applyAndroidShellChrome hides Update / Debug / Save on Capacitor', async () => {
    const html = read('index.html');
    assert.match(html, /id="android-shell-note"/);
    assert.match(html, /id="check-updates-btn"/);
    assert.match(html, /id="open-npu-debug-btn"/);
    assert.match(html, /id="save-project-btn"/);

    const settings = read('src/Modules/settingsManagement.js');
    assert.match(settings, /applyAndroidShellChrome/);
    assert.match(settings, /check-updates-btn/);
    assert.match(settings, /open-npu-debug-btn/);
    assert.match(settings, /save-project-as-btn/);

    // Smoke: function toggles hidden on stub DOM.
    const { JSDOM } = (() => {
        try {
            return { JSDOM: null };
        } catch {
            return { JSDOM: null };
        }
    })();
    void JSDOM;

    const { applyAndroidShellChrome } = await import(
        pathToFileURL(path.join(root, 'src/Modules/settingsManagement.js')).href
    );

    const els = {};
    globalThis.document = {
        getElementById(id) {
            if (id === 'connection-type') {
                if (!els[id]) {
                    const tcp = { value: 'tcp', hidden: false, disabled: false };
                    els[id] = {
                        id,
                        value: 'tcp',
                        querySelector(sel) {
                            return sel.includes('tcp') ? tcp : null;
                        },
                        _tcp: tcp,
                    };
                }
                return els[id];
            }
            if (!els[id]) {
                els[id] = {
                    id,
                    hidden: id === 'android-shell-actions' || id === 'android-shell-note',
                };
            }
            return els[id];
        },
    };
    applyAndroidShellChrome(true);
    assert.equal(els['android-shell-actions'].hidden, false);
    assert.equal(els['check-updates-btn'].hidden, true);
    assert.equal(els['open-npu-debug-btn'].hidden, true);
    assert.equal(els['save-project-btn'].hidden, true);
    assert.equal(els['save-project-as-btn'].hidden, true);
    assert.equal(els['load-image-btn'].hidden, true);
    assert.equal(els['android-shell-note'].hidden, false);
    assert.equal(els['connection-type'].value, 'http');
    assert.equal(els['connection-type']._tcp.hidden, true);
    assert.equal(els['connection-type']._tcp.disabled, true);

    applyAndroidShellChrome(false);
    assert.equal(els['android-shell-actions'].hidden, true);
    assert.equal(els['check-updates-btn'].hidden, false);
    assert.equal(els['load-image-btn'].hidden, false);
    assert.equal(els['android-shell-note'].hidden, true);
    assert.equal(els['connection-type']._tcp.hidden, false);

    delete globalThis.document;
});

test('connectionStatus folds liveEventsByHost into header dots', () => {
    const source = read('src/Modules/connectionStatus.js');
    assert.match(source, /applyLiveEventsByHost/);
    assert.match(source, /liveEventsByHost/);
    assert.match(source, /Live events/);
});

test('browser event monitor awaits destroy before connect with mock plugin', async () => {
    const { createBrowserEventMonitor } = await import(
        pathToFileURL(path.join(root, 'src/Modules/browserEventMonitor.js')).href
    );

    const order = [];
    let nextClient = 1;
    const sockets = new Map();

    globalThis.Capacitor = {
        Plugins: {
            ModeTcpSocket: {
                async connect({ ipAddress }) {
                    order.push(`connect:${ipAddress}`);
                    const client = nextClient;
                    nextClient += 1;
                    sockets.set(client, true);
                    return { client };
                },
                async send() {
                    return undefined;
                },
                async read() {
                    // Park until disconnect clears the client.
                    await new Promise((resolve) => setTimeout(resolve, 5));
                    return { result: '' };
                },
                async disconnect({ client }) {
                    order.push(`disconnect:${client}`);
                    await new Promise((resolve) => setTimeout(resolve, 15));
                    sockets.delete(client);
                },
            },
        },
    };

    const monitor = createBrowserEventMonitor({
        readyFallbackMs: 20,
        backoffStartMs: 5,
        backoffCapMs: 20,
    });

    monitor.start({ host: '10.2.5.103', username: '', password: '' });
    await new Promise((resolve) => setTimeout(resolve, 40));
    // Force recycle while first client may still be open.
    monitor.start({ host: '10.2.5.104', username: '', password: '' });
    await new Promise((resolve) => setTimeout(resolve, 80));
    monitor.stop();
    await new Promise((resolve) => setTimeout(resolve, 40));

    const firstDisconnect = order.findIndex((step) => step.startsWith('disconnect:'));
    const secondConnect = order.findIndex((step, index) => (
        index > 0 && step.startsWith('connect:10.2.5.104')
    ));
    assert.ok(firstDisconnect >= 0, `expected a disconnect in ${order.join(',')}`);
    assert.ok(secondConnect > firstDisconnect, `disconnect before second connect: ${order.join(',')}`);

    delete globalThis.Capacitor;
});
