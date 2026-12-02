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

test('area labels use Area N until a live catalog is installed', async () => {
    const { areaLabelFor, buildSceneAreaGroups } = await loadBoxes();
    const catalog = await import('../src/Modules/npuCatalog.js');
    catalog.useEmptySceneCatalog();
    assert.equal(areaLabelFor({ area: '4', floor: 1 }), 'Area 4');
    catalog.setLiveSceneCatalog({
        areas: [{ number: 4, name: 'Hall' }],
        scenes: [],
    });
    assert.equal(areaLabelFor({ area: '4', floor: 1 }), 'Hall');
    const groups = buildSceneAreaGroups([{ id: 1, floor: 1, area: '4', groupByArea: true }]);
    assert.equal(groups[0].label, 'Hall');
    catalog.useDemoSceneCatalog();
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

test('dragging a shared-area scene returns every peer in that box', async () => {
    const { peerIdsForSceneDrag } = await loadBoxes();
    const buttons = [
        { id: 1, floor: 1, area: '4', groupByArea: true },
        { id: 2, floor: 1, area: '4', groupByArea: true },
        { id: 3, floor: 1, area: '4', groupByArea: true },
        { id: 9, floor: 1, area: '1', groupByArea: true },
    ];
    assert.deepEqual(peerIdsForSceneDrag(buttons[1], buttons), [1, 2, 3]);
});

test('ungrouped or unassigned scenes drag alone', async () => {
    const { peerIdsForSceneDrag } = await loadBoxes();
    const buttons = [
        { id: 4, floor: 2, area: '10', groupByArea: true },
        { id: 5, floor: 2, area: '10', groupByArea: false },
        { id: 6, floor: 2, area: '0', groupByArea: true },
    ];
    assert.deepEqual(peerIdsForSceneDrag(buttons[1], buttons), [5]);
    assert.deepEqual(peerIdsForSceneDrag(buttons[2], buttons), [6]);
});

test('group drag delta keeps spacing and stays in bounds', async () => {
    const { clampGroupAxisDelta } = await loadBoxes();
    assert.equal(clampGroupAxisDelta([10, 25, 40], 5), 5);
    assert.equal(clampGroupAxisDelta([10, 25, 40], -20), -10);
    assert.equal(clampGroupAxisDelta([10, 25, 95], 10), 5);
    assert.equal(clampGroupAxisDelta([0, 50, 100], 3), 0);
});

test('pack closes vertical gaps after a middle scene is removed', async () => {
    const { packSharedAreaPositions, SCENE_STACK_STEP_Y } = await loadBoxes();
    // Hall-style stack with the middle Day button gone (gap 45 → 61).
    const packed = packSharedAreaPositions([
        { id: 1, left: 56, top: 45 },
        { id: 2, left: 56, top: 61 },
    ]);
    assert.deepEqual(packed, [
        { id: 1, left: 56, top: 45 },
        { id: 2, left: 56, top: 45 + SCENE_STACK_STEP_Y },
    ]);
});

test('pack appends a newcomer onto the existing column without jumping the group', async () => {
    const { packSharedAreaPositions, SCENE_STACK_STEP_Y } = await loadBoxes();
    const packed = packSharedAreaPositions([
        { id: 1, left: 56, top: 45 },
        { id: 3, left: 56, top: 53 },
        // Fresh add parked far away before Area was assigned.
        { id: 9, left: 45, top: 35 },
    ]);
    assert.deepEqual(packed, [
        { id: 1, left: 56, top: 45 },
        { id: 3, left: 56, top: 45 + SCENE_STACK_STEP_Y },
        { id: 9, left: 56, top: 45 + (2 * SCENE_STACK_STEP_Y) },
    ]);
});

test('pack wraps into a second column after max rows', async () => {
    const { packSharedAreaPositions, SCENE_STACK_STEP_X, SCENE_STACK_STEP_Y } = await loadBoxes();
    const items = [1, 2, 3, 4, 5].map((id, index) => ({
        id,
        left: 50,
        top: 40 + (index * SCENE_STACK_STEP_Y),
    }));
    const packed = packSharedAreaPositions(items, { maxRows: 4, stepY: SCENE_STACK_STEP_Y });
    assert.equal(packed.length, 5);
    assert.deepEqual(
        packed.map((item) => [item.id, item.left, item.top]),
        [
            [1, 50, 40],
            [2, 50, 40 + SCENE_STACK_STEP_Y],
            [3, 50, 40 + (2 * SCENE_STACK_STEP_Y)],
            [4, 50, 40 + (3 * SCENE_STACK_STEP_Y)],
            [5, 50 + SCENE_STACK_STEP_X, 40],
        ],
    );
});

test('inferSceneStackStepY reads the median gap from a stack', async () => {
    const { inferSceneStackStepY } = await loadBoxes();
    assert.equal(
        inferSceneStackStepY([
            { top: 45 },
            { top: 53 },
            { top: 61 },
        ]),
        8,
    );
    assert.equal(inferSceneStackStepY([{ top: 10 }]), 8);
});

test('reflowSharedSceneAreaGroups packs DOM peers and leaves solos alone', async () => {
    const { reflowSharedSceneAreaGroups } = await loadBoxes();

    function button({ id, floor, area, left, top, groupByArea = true }) {
        return {
            className: 'scene-button',
            style: { left: `${left}%`, top: `${top}%` },
            dataset: {
                id: String(id),
                floor: String(floor),
                area: String(area),
                groupByArea: groupByArea ? 'true' : 'false',
            },
        };
    }

    const hallA = button({ id: 1, floor: 1, area: 4, left: 56, top: 45 });
    const hallB = button({ id: 2, floor: 1, area: 4, left: 56, top: 61 });
    const solo = button({ id: 8, floor: 1, area: 1, left: 20, top: 20, groupByArea: false });

    const stage = {
        querySelectorAll(selector) {
            if (selector === ':scope > .scene-button') {
                return [hallA, hallB, solo];
            }
            return [];
        },
    };
    const root = {
        querySelectorAll(selector) {
            if (selector === '.floor-pane .floor-stage') {
                return [stage];
            }
            return [];
        },
    };

    const moved = reflowSharedSceneAreaGroups(root);
    assert.equal(moved.length, 1);
    assert.equal(moved[0], hallB);
    assert.equal(hallA.style.left, '56.0000%');
    assert.equal(hallA.style.top, '45.0000%');
    assert.equal(hallB.style.left, '56.0000%');
    assert.equal(hallB.style.top, '53.0000%');
    assert.equal(solo.style.left, '20%');
    assert.equal(solo.style.top, '20%');
});
