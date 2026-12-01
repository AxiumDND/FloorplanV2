'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const loadBoxes = () => import('../src/Modules/sceneAreaBoxes.js');

test('scenes without an area are not framed', async () => {
    const { sceneAreaGroupKey, buildSceneAreaGroups, hasAssignedArea } = await loadBoxes();
    assert.equal(hasAssignedArea({ area: '0' }), false);
    assert.equal(sceneAreaGroupKey({ id: 1, floor: 1, area: '0' }), null);
    assert.deepEqual(buildSceneAreaGroups([{ id: 1, floor: 1, area: '0', groupByArea: true }]), []);
});

test('same-area scenes share one group when groupByArea is on', async () => {
    const { buildSceneAreaGroups, sceneAreaGroupKey } = await loadBoxes();
    const buttons = [
        { id: 1, floor: 1, area: '4', groupByArea: true },
        { id: 2, floor: 1, area: '4', groupByArea: true },
        { id: 3, floor: 1, area: '4', groupByArea: true },
    ];
    assert.equal(sceneAreaGroupKey(buttons[0]), 'shared:1:4');
    const groups = buildSceneAreaGroups(buttons);
    assert.equal(groups.length, 1);
    assert.equal(groups[0].key, 'shared:1:4');
    assert.equal(groups[0].shared, true);
    assert.equal(groups[0].label, 'Hall');
    assert.deepEqual(groups[0].ids, [1, 2, 3]);
});

test('groupByArea false keeps a private outer box per scene', async () => {
    const { buildSceneAreaGroups, sceneAreaGroupKey, wantsSharedAreaBox } = await loadBoxes();
    assert.equal(wantsSharedAreaBox({ groupByArea: false }), false);
    assert.equal(sceneAreaGroupKey({ id: 9, floor: 2, area: '10', groupByArea: false }), 'solo:2:10:9');

    const groups = buildSceneAreaGroups([
        { id: 4, floor: 2, area: '10', groupByArea: true },
        { id: 5, floor: 2, area: '10', groupByArea: false },
        { id: 6, floor: 2, area: '10', groupByArea: true },
    ]);
    assert.equal(groups.length, 2);
    const shared = groups.find((group) => group.shared);
    const solo = groups.find((group) => !group.shared);
    assert.ok(shared);
    assert.ok(solo);
    assert.deepEqual(shared.ids, [4, 6]);
    assert.deepEqual(solo.ids, [5]);
    assert.equal(shared.label, 'Landing');
});

test('missing groupByArea defaults to sharing the area box', async () => {
    const { wantsSharedAreaBox, buildSceneAreaGroups } = await loadBoxes();
    assert.equal(wantsSharedAreaBox({}), true);
    assert.equal(wantsSharedAreaBox(undefined), true);
    const groups = buildSceneAreaGroups([
        { id: 1, floor: 1, area: '1' },
        { id: 2, floor: 1, area: '1' },
    ]);
    assert.equal(groups.length, 1);
    assert.equal(groups[0].label, 'Kitchen');
});
