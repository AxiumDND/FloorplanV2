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
            channel: '2',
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
        channel: '2',
        host: '10.2.5.103',
    });
    assert.equal(Object.prototype.hasOwnProperty.call(spec, 'occupied'), false);
});

test('sensorDuplicateSpec defaults channel and device when missing', async () => {
    const { sensorDuplicateSpec } = await loadSensors();
    const spec = sensorDuplicateSpec(fakeSensorDataset({
        deviceId: undefined,
        channel: undefined,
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
