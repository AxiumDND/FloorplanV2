'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const loadLights = () => import('../src/Modules/lightManagement.js');
const loadPlacement = () => import('../src/Modules/planPlacement.js');

function fakeLightDataset(overrides = {}) {
    return {
        dataset: {
            floor: '2',
            name: 'Hall Spot',
            module: '012',
            channel: '3',
            deviceId: '15',
            icon: 'downlight',
            circuit: 'rgb',
            host: '192.168.1.10',
            colour: '#FF6A00',
            circuitSource: 'user',
            ...overrides,
        },
        style: {
            left: '40.0000%',
            top: '55.0000%',
        },
    };
}

test('lightDuplicateSpec copies plan settings and clears live on-state', async () => {
    const { lightDuplicateSpec } = await loadLights();
    const spec = lightDuplicateSpec(fakeLightDataset(), {
        id: 9,
        left: '44.0000%',
        top: '59.0000%',
    });

    assert.deepEqual(spec, {
        id: 9,
        floor: 2,
        left: '44.0000%',
        top: '59.0000%',
        name: 'Hall Spot',
        module: '012',
        channel: '3',
        deviceId: '15',
        icon: 'downlight',
        circuit: 'rgb',
        host: '192.168.1.10',
        colour: '#FF6A00',
        twColour: undefined,
        circuitSource: 'user',
        isOn: false,
    });
});

test('lightDuplicateSpec keeps TW colour when the source is tuneable white', async () => {
    const { lightDuplicateSpec } = await loadLights();
    const spec = lightDuplicateSpec(fakeLightDataset({
        circuit: 'tw',
        colour: undefined,
        twColour: '2700',
    }), {
        id: 3,
        left: '10.0000%',
        top: '12.0000%',
    });

    assert.equal(spec.circuit, 'tw');
    assert.equal(spec.twColour, '2700');
    assert.equal(spec.colour, undefined);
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
    assert.notEqual(placement.left, '40.0000%');
    assert.notEqual(placement.top, '55.0000%');
});
