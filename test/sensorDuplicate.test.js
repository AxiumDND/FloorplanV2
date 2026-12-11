'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const loadSensors = () => import('../src/Modules/sensorManagement.js');
const loadPlacement = () => import('../src/Modules/planPlacement.js');

function fakeSensorDataset(overrides = {}) {
    return {
        dataset: {
            floor: '1',
            name: 'Landing PIR',
            address: '015',
            deviceId: '24',
            channel: '7',
            host: '10.2.5.103',
            occupied: '1',
            ...overrides,
        },
        style: {
            left: '40.0000%',
            top: '55.0000%',
        },
    };
}

test('sensorDuplicateSpec copies plan binding and omits live occupied', async () => {
    const { sensorDuplicateSpec } = await loadSensors();
    const spec = sensorDuplicateSpec(fakeSensorDataset(), {
        id: 7,
        left: '44.0000%',
        top: '59.0000%',
    });

    assert.deepEqual(spec, {
        id: 7,
        floor: 1,
        left: '44.0000%',
        top: '59.0000%',
        name: 'Landing PIR',
        address: '015',
        deviceId: '24',
        channel: '1',
        host: '10.2.5.103',
    });
    assert.equal(Object.prototype.hasOwnProperty.call(spec, 'occupied'), false);
});

test('sensorDuplicateSpec always uses channel 1', async () => {
    const { sensorDuplicateSpec } = await loadSensors();
    const spec = sensorDuplicateSpec(fakeSensorDataset({
        deviceId: undefined,
        channel: '9',
        host: '',
    }), {
        id: 1,
        left: '10.0000%',
        top: '12.0000%',
    });

    assert.equal(spec.deviceId, '24');
    assert.equal(spec.channel, '1');
    assert.equal(spec.host, '');
});

test('duplicate placement offsets from the source so copies do not stack', async () => {
    const { nextFreePlanPosition } = await loadPlacement();
    const placement = nextFreePlanPosition(
        {
            querySelectorAll() {
                return [{
                    style: { left: '40.0000%', top: '55.0000%' },
                }];
            },
        },
        { left: 40, top: 55 }
    );

    assert.deepEqual(placement, { left: '44.0000%', top: '59.0000%' });
});

test('duplicate placement treats plan sensors as occupied like lights', async () => {
    const { readOccupiedPlanPositions, nextFreePlanPosition } = await loadPlacement();

    const stage = {
        querySelectorAll(selector) {
            assert.match(selector, /\.plan-sensor/);
            if (String(selector).includes('.plan-sensor')) {
                return [{ style: { left: '42.0000%', top: '48.0000%' } }];
            }
            return [];
        },
    };

    assert.deepEqual(readOccupiedPlanPositions(stage), [{ x: 42, y: 48 }]);
    assert.deepEqual(
        nextFreePlanPosition(stage, { left: 42, top: 48 }),
        { left: '46.0000%', top: '52.0000%' }
    );
});
