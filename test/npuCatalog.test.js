'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../src/Modules/npuCatalog.js');

test('demo catalog lists areas each with Day Evening Night Off', async () => {
    const { listAreas, listScenesForArea } = await load();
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

test('scene numbers are unique across areas', async () => {
    const { listAreas, listScenesForArea } = await load();
    const numbers = listAreas().flatMap((area) => listScenesForArea(area.number).map((scene) => scene.number));
    assert.equal(new Set(numbers).size, numbers.length);
});
