'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../src/Modules/npuCatalog.js');

test('demo catalog lists areas each with Day Evening Night Off', async () => {
    const {
        listAreas,
        listScenesForArea,
        useDemoSceneCatalog,
        getCatalogSource,
    } = await load();
    useDemoSceneCatalog();
    assert.equal(getCatalogSource(), 'demo');
    const areas = listAreas();
    assert.ok(areas.length >= 4);
    assert.ok(areas.some((area) => area.name === 'Kitchen'));

    const kitchen = listScenesForArea(1);
    assert.deepEqual(
        kitchen.map((scene) => scene.name),
        ['Day', 'Evening', 'Night', 'Off']
    );
    assert.equal(new Set(kitchen.map((scene) => scene.number)).size, 4);
});

test('scene numbers are unique across areas in demo catalog', async () => {
    const { listAreas, listScenesForArea, useDemoSceneCatalog } = await load();
    useDemoSceneCatalog();
    const numbers = listAreas().flatMap((area) => listScenesForArea(area.number).map((scene) => scene.number));
    assert.equal(new Set(numbers).size, numbers.length);
});

test('empty catalog does not invent demo areas for real projects', async () => {
    const {
        listAreas,
        listScenesForArea,
        findArea,
        findScene,
        useEmptySceneCatalog,
        useDemoSceneCatalog,
        getCatalogSource,
    } = await load();
    useEmptySceneCatalog('not connected');
    assert.equal(getCatalogSource(), 'empty');
    assert.deepEqual(listAreas(), []);
    assert.deepEqual(listScenesForArea(1), []);
    assert.equal(findArea(1), null);
    assert.equal(findScene(11), null);
    useDemoSceneCatalog();
});

test('live catalog exposes numeric Area/Scene ids from Info levels', async () => {
    const {
        listAreas,
        listScenesForArea,
        findArea,
        findScene,
        setLiveSceneCatalog,
        getCatalogSource,
        useDemoSceneCatalog,
        listCircuitTypes,
        lookupLiveCircuitType,
    } = await load();

    setLiveSceneCatalog({
        areas: [{ number: 4, name: 'Hall' }],
        scenes: [
            { number: 41, name: 'Day', area: 4 },
            { number: 42, name: 'Evening', area: 4 },
        ],
        circuitTypes: [
            { family: 'CHAN', addr: 2, devcode: 18, chan: 1, circuit: 'tw' },
            { family: 'DMX', addr: 3, devcode: 15, chan: 1, circuit: 'rgbw' },
        ],
    });
    assert.equal(getCatalogSource(), 'live');
    assert.deepEqual(listAreas(), [{ number: 4, name: 'Hall' }]);
    assert.deepEqual(
        listScenesForArea(4).map((scene) => scene.number),
        [41, 42]
    );
    assert.deepEqual(findScene(41), { number: 41, name: 'Day', area: 4 });
    assert.deepEqual(findArea(4), { number: 4, name: 'Hall' });
    assert.equal(listCircuitTypes().length, 2);
    assert.equal(lookupLiveCircuitType({ module: '2', deviceId: '18', channel: '1' }), 'tw');
    assert.equal(lookupLiveCircuitType({
        module: '3', deviceId: '15', channel: 'dmx1', family: 'DMX',
    }), 'rgbw');
    assert.equal(lookupLiveCircuitType({ module: '9', deviceId: '9', channel: '1' }), 'dim');
    // Kitchen demo area must not leak into live lookups.
    assert.equal(findArea(1), null);

    useDemoSceneCatalog();
    assert.ok(findArea(1));
});

test('ensureNpuSceneCatalog loads Info levels from empty (Open → Add Scene path)', async () => {
    const {
        ensureNpuSceneCatalog,
        useEmptySceneCatalog,
        useDemoSceneCatalog,
        listAreas,
        getCatalogSource,
    } = await load();

    useEmptySceneCatalog();
    assert.equal(getCatalogSource(), 'empty');
    assert.deepEqual(listAreas(), []);

    let fetches = 0;
    const previousWindow = globalThis.window;
    globalThis.window = {
        myAPI: {
            fetchNpuInfoLevels: async () => {
                fetches += 1;
                return {
                    success: true,
                    data: {
                        areas: [{ number: 2, name: 'Lounge' }],
                        scenes: [{ number: 21, name: 'Day', area: 2 }],
                    },
                };
            },
        },
    };
    try {
        const result = await ensureNpuSceneCatalog();
        assert.equal(result.ok, true);
        assert.equal(getCatalogSource(), 'live');
        assert.deepEqual(listAreas(), [{ number: 2, name: 'Lounge' }]);
        // Already loaded live catalog is reused (scene editor waits on ensure, not empty flash).
        const again = await ensureNpuSceneCatalog();
        assert.equal(again.ok, true);
        assert.equal(fetches, 1);
        const forced = await ensureNpuSceneCatalog({}, { force: true });
        assert.equal(forced.ok, true);
        assert.equal(fetches, 2);
    } finally {
        if (previousWindow === undefined) {
            delete globalThis.window;
        } else {
            globalThis.window = previousWindow;
        }
        useDemoSceneCatalog();
    }
});

test('ensureAllHostsSceneCatalog merges Area/Scene Info from every host', async () => {
    const {
        ensureAllHostsSceneCatalog,
        listGlobalAreas,
        listGlobalScenesForArea,
        findGlobalArea,
        useEmptySceneCatalog,
        useDemoSceneCatalog,
        getCatalogSource,
        listAreas,
    } = await load();

    useEmptySceneCatalog();
    const fetches = [];
    const previousWindow = globalThis.window;
    globalThis.window = {
        myAPI: {
            fetchNpuInfoLevels: async (filters = {}) => {
                const host = String(filters.host || '');
                fetches.push(host);
                if (host === '10.0.0.1') {
                    return {
                        success: true,
                        data: {
                            areas: [{ number: 1, name: 'Kitchen A' }],
                            scenes: [{ number: 11, name: 'Day', area: 1 }],
                        },
                    };
                }
                if (host === '10.0.0.2') {
                    return {
                        success: true,
                        data: {
                            areas: [
                                { number: 1, name: 'Kitchen B' },
                                { number: 2, name: 'Lounge' },
                            ],
                            scenes: [
                                { number: 21, name: 'Evening', area: 1 },
                                { number: 22, name: 'Off', area: 2 },
                            ],
                        },
                    };
                }
                return { success: false, error: `unexpected host ${host}` };
            },
        },
    };

    try {
        const hosts = ['10.0.0.1', '10.0.0.2'];
        const result = await ensureAllHostsSceneCatalog(hosts);
        assert.equal(result.ok, true);
        assert.equal(result.merged, true);
        assert.deepEqual(fetches.sort(), ['10.0.0.1', '10.0.0.2']);
        assert.equal(getCatalogSource(), 'live');
        // Active editor catalog stays on primary only.
        assert.deepEqual(listAreas(), [{ number: 1, name: 'Kitchen A' }]);

        const areas = listGlobalAreas(hosts);
        assert.equal(areas.length, 3);
        assert.ok(areas.some((area) => area.number === 1 && area.host === '10.0.0.1' && area.name === 'Kitchen A'));
        assert.ok(areas.some((area) => area.number === 1 && area.host === '10.0.0.2' && area.name === 'Kitchen B'));
        assert.ok(areas.some((area) => area.number === 2 && area.host === '10.0.0.2'));

        assert.deepEqual(
            listGlobalScenesForArea(1, '10.0.0.2', hosts).map((scene) => scene.number),
            [21]
        );
        assert.equal(findGlobalArea(1, '10.0.0.1', hosts).name, 'Kitchen A');
        assert.equal(findGlobalArea(1, '10.0.0.2', hosts).name, 'Kitchen B');
        assert.equal(listGlobalAreas(['10.0.0.1']).length, 1);
        assert.equal(listGlobalAreas(['10.0.0.1'])[0].host, undefined);
    } finally {
        if (previousWindow === undefined) {
            delete globalThis.window;
        } else {
            globalThis.window = previousWindow;
        }
        useDemoSceneCatalog();
    }
});
