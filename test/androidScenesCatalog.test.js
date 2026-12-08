'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const loadCatalog = () => import('../src/Modules/npuCatalog.js');
const loadBrowserInfo = () => import('../src/Modules/browserNpuInfo.js');

function read(rel) {
    return fs.readFileSync(path.join(root, rel), 'utf8');
}

test('CapacitorHttp is enabled so Android Info bypasses WebView CORS', () => {
    const config = JSON.parse(read('capacitor.config.json'));
    assert.equal(config.plugins?.CapacitorHttp?.enabled, true);
});

test('browser Info prefers CapacitorHttp.request on native platforms', () => {
    const info = read('src/Modules/browserNpuInfo.js');
    const native = read('src/Modules/capacitorNativeHttp.js');
    assert.match(info, /capacitorHttpPlugin/);
    assert.match(info, /nativeHttpRequest/);
    assert.match(native, /CapacitorHttp/);
    assert.match(native, /isNativePlatform/);
    assert.match(native, /plugin\.request/);
});

test('Scenes labels resolve empty host via primary IP for catalogsByHost', () => {
    const source = read('src/Modules/scenesManagement.js');
    assert.match(source, /resolvedObjectHostKey\(host\) \|\| hosts\[0\] \|\| host/);
    assert.match(source, /lookupHost/);
    assert.match(source, /bindingHost/);
});

test('ensureAllHostsSceneCatalog aliases single-host catalog under primary IP', async () => {
    const {
        ensureAllHostsSceneCatalog,
        lookupAreaSceneNames,
        listGlobalScenesForArea,
        useEmptySceneCatalog,
        useDemoSceneCatalog,
    } = await loadCatalog();

    useEmptySceneCatalog();
    const previousWindow = globalThis.window;
    globalThis.window = {
        myAPI: {
            fetchNpuInfoLevels: async () => ({
                success: true,
                data: {
                    areas: [{ number: 3, name: 'Office' }],
                    scenes: [
                        { number: 31, name: 'Day', area: 3 },
                        { number: 32, name: 'Evening', area: 3 },
                    ],
                },
            }),
        },
    };

    try {
        const hosts = ['192.168.1.50'];
        const result = await ensureAllHostsSceneCatalog(hosts);
        assert.equal(result.ok, true);
        // Unscoped fetch stores under ''; alias must make IP lookups work.
        assert.equal(lookupAreaSceneNames(3, 0, '192.168.1.50').areaName, 'Office');
        assert.equal(lookupAreaSceneNames(3, 31, '192.168.1.50').sceneName, 'Day');

        const scenes = listGlobalScenesForArea({
            number: 3,
            name: 'Office',
            key: 'office',
            bindings: [{ host: '', number: 3 }],
        }, hosts);
        assert.equal(scenes.length, 2);
        assert.deepEqual(scenes.map((scene) => scene.name).sort(), ['Day', 'Evening']);
    } finally {
        if (previousWindow === undefined) {
            delete globalThis.window;
        } else {
            globalThis.window = previousWindow;
        }
        useDemoSceneCatalog();
    }
});

test('lookupAreaSceneNames does not leak primary names to a missing secondary host', async () => {
    const {
        ensureAllHostsSceneCatalog,
        lookupAreaSceneNames,
        useEmptySceneCatalog,
        useDemoSceneCatalog,
    } = await loadCatalog();

    useEmptySceneCatalog();
    const previousWindow = globalThis.window;
    globalThis.window = {
        myAPI: {
            fetchNpuInfoLevels: async (filters = {}) => {
                const host = String(filters.host || '');
                if (host === '10.0.0.1' || host === '') {
                    return {
                        success: true,
                        data: {
                            areas: [{ number: 1, name: 'Kitchen' }],
                            scenes: [{ number: 11, name: 'Day', area: 1 }],
                        },
                    };
                }
                return { success: false, error: 'secondary offline' };
            },
        },
    };

    try {
        await ensureAllHostsSceneCatalog(['10.0.0.1', '10.0.0.2']);
        assert.equal(lookupAreaSceneNames(1, 0, '10.0.0.1').areaName, 'Kitchen');
        // Secondary miss must stay empty — not primary Kitchen under area 1.
        assert.equal(lookupAreaSceneNames(1, 0, '10.0.0.2').areaName, '');
    } finally {
        if (previousWindow === undefined) {
            delete globalThis.window;
        } else {
            globalThis.window = previousWindow;
        }
        useDemoSceneCatalog();
    }
});

test('CapacitorHttp native path returns Info CSV without calling fetch', async () => {
    const { fetchInfoCsv } = await loadBrowserInfo();
    const previousCap = globalThis.Capacitor;
    const previousFetch = globalThis.fetch;
    let fetchCalls = 0;
    globalThis.fetch = async () => {
        fetchCalls += 1;
        throw new Error('WebView fetch must not run on native');
    };
    globalThis.Capacitor = {
        isNativePlatform: () => true,
        Plugins: {
            CapacitorHttp: {
                request: async ({ url }) => {
                    assert.match(url, /what=levels/);
                    return {
                        status: 200,
                        data: '!EDIN LEVELS FILE\nAREA,1,Kitchen\n',
                    };
                },
            },
        },
    };

    try {
        const text = await fetchInfoCsv(
            { host: '10.0.0.9', username: 'admin', password: 'secret' },
            { what: 'levels' }
        );
        assert.match(text, /Kitchen/);
        assert.equal(fetchCalls, 0);
    } finally {
        if (previousCap === undefined) {
            delete globalThis.Capacitor;
        } else {
            globalThis.Capacitor = previousCap;
        }
        if (previousFetch === undefined) {
            delete globalThis.fetch;
        } else {
            globalThis.fetch = previousFetch;
        }
    }
});
