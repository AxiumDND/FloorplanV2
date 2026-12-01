'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../src/Modules/npuInfoLevels.js');

const SAMPLE = `!EDIN LEVELS FILE
AREA,1,Kitchen
SCENE,11,Day
SCENE,12,Evening
AREA,4,Hall
SCENE,41,Day
SCENE,42,Evening
SCENE,44,Off
SCNFADE,11,1000
SCNCHANLEVEL,11,1,12,1,255
`;

const SAMPLE_EXPLICIT_AREA = `!EDIN LEVELS FILE
SCENE,101,2,Living Day
SCENE,102,2,Living Night
AREA,2,Living
`;

test('parseLevelsFile reads areas and scenes with implicit area grouping', async () => {
    const { parseLevelsFile } = await load();
    const catalog = parseLevelsFile(SAMPLE);

    assert.deepEqual(catalog.areas.map((a) => a.name), ['Kitchen', 'Hall']);
    assert.deepEqual(
        catalog.scenes.map((s) => ({ number: s.number, area: s.area, name: s.name })),
        [
            { number: 11, area: 1, name: 'Day' },
            { number: 12, area: 1, name: 'Evening' },
            { number: 41, area: 4, name: 'Day' },
            { number: 42, area: 4, name: 'Evening' },
            { number: 44, area: 4, name: 'Off' },
        ]
    );
});

test('parseLevelsFile accepts SCENE,<num>,<area>,<name> export variant', async () => {
    const { parseLevelsFile } = await load();
    const catalog = parseLevelsFile(SAMPLE_EXPLICIT_AREA);
    assert.equal(catalog.scenes.length, 2);
    assert.deepEqual(catalog.scenes[0], { number: 101, name: 'Living Day', area: 2 });
    assert.ok(catalog.areas.some((area) => area.number === 2 && area.name === 'Living'));
});

test('parseLevelsFile tolerates missing marker when AREA/SCENE present', async () => {
    const { parseLevelsFile } = await load();
    const catalog = parseLevelsFile('AREA,3,Lounge\nSCENE,31,On\n');
    assert.equal(catalog.areas[0].name, 'Lounge');
    assert.equal(catalog.scenes[0].number, 31);
    assert.equal(catalog.scenes[0].area, 3);
});
