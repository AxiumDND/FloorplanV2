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
