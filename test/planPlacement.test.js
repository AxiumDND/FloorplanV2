'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const loadPlacement = () => import('../src/Modules/planPlacement.js');

function fakeStage(positions) {
    return {
        querySelectorAll() {
            return positions.map((point) => ({
                style: {
                    left: `${point.x}%`,
                    top: `${point.y}%`,
                },
            }));
        },
    };
}

test('nextFreePlanPosition keeps the origin when the stage is empty', async () => {
    const { nextFreePlanPosition } = await loadPlacement();
    assert.deepEqual(nextFreePlanPosition(fakeStage([]), { left: 45, top: 45 }), {
        left: '45.0000%',
        top: '45.0000%',
    });
});

test('nextFreePlanPosition cascades diagonally away from occupied spots', async () => {
    const { nextFreePlanPosition } = await loadPlacement();
    const first = nextFreePlanPosition(fakeStage([{ x: 45, y: 45 }]), { left: 45, top: 45 });
    assert.deepEqual(first, { left: '49.0000%', top: '49.0000%' });

    const second = nextFreePlanPosition(
        fakeStage([{ x: 45, y: 45 }, { x: 49, y: 49 }]),
        { left: 45, top: 45 }
    );
    assert.deepEqual(second, { left: '53.0000%', top: '53.0000%' });
});

test('nextFreePlanPosition avoids other overlay types near the origin', async () => {
    const { nextFreePlanPosition } = await loadPlacement();
    const placement = nextFreePlanPosition(
        fakeStage([{ x: 45, y: 35 }]),
        { left: 45, top: 35 }
    );
    assert.deepEqual(placement, { left: '49.0000%', top: '39.0000%' });
});

test('readOccupiedPlanPositions queries sensors with other overlays', async () => {
    const { readOccupiedPlanPositions } = await loadPlacement();
    let seen = '';
    const stage = {
        querySelectorAll(selector) {
            seen = String(selector);
            return [{ style: { left: '10.0000%', top: '12.0000%' } }];
        },
    };
    assert.deepEqual(readOccupiedPlanPositions(stage), [{ x: 10, y: 12 }]);
    assert.match(seen, /\.plan-sensor/);
    assert.match(seen, /\.light/);
    assert.match(seen, /\.wall-plate/);
});

test('nextFreePlanPosition accepts an explicit occupied list', async () => {
    const { nextFreePlanPosition } = await loadPlacement();
    const placement = nextFreePlanPosition(null, {
        left: 45,
        top: 55,
        occupied: [{ x: 45, y: 55 }, { x: 49, y: 59 }],
    });
    assert.deepEqual(placement, { left: '53.0000%', top: '63.0000%' });
});

test('formatPlanPercent matches settings percent precision', async () => {
    const { formatPlanPercent } = await loadPlacement();
    assert.equal(formatPlanPercent(45), '45.0000%');
    assert.equal(formatPlanPercent(12.34567), '12.3457%');
});
