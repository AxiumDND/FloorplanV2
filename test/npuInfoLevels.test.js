'use strict';

const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const {
    parseLevelsFile,
    lookupCircuitType,
    circuitTypeKey,
} = require('../src/Scripts/npuInfoLevelsParse.js');

// Real NPU export shape (AREA list, then SCENE,<SceneNum>,<AreaNum>,<SceneName>).
const SAMPLE_EXPORT = `!EDIN LEVELS FILE - this must be the first line of the file
!SYSTEMID,6793,9831-55477,9831-55477

!This is a list of Areas
!Area,AreaNum,AreaName
AREA,1,kitchen
AREA,3,dining area

!This is a list of Scenes and their channels
!Scene,SceneNum,AreaNum,SceneName
SCENE,1,3,1
SCENE,8,3,Off
SCENE,10,1,1
SCENE,17,1,Off
SCNFADE,1,3000
SCNCHANLEVEL,1,3,13,001,255
SCNCHANTWCOLR,10,2,18,001,50
SCNCHANRGBCOLR,10,1,12,002,#FF0000
SCNDMXRGBCOLR,10,3,15,1,#80FF0000
`;

test('parseLevelsFile reads real export SCENE,<num>,<area>,<name>', () => {
    const catalog = parseLevelsFile(SAMPLE_EXPORT);

    assert.deepEqual(catalog.areas, [
        { number: 1, name: 'kitchen' },
        { number: 3, name: 'dining area' },
    ]);
    assert.deepEqual(catalog.scenes, [
        { number: 1, name: '1', area: 3 },
        { number: 8, name: 'Off', area: 3 },
        { number: 10, name: '1', area: 1 },
        { number: 17, name: 'Off', area: 1 },
    ]);
});

test('parseLevelsFile accepts full fixture levels-sample.csv from a live NPU', () => {
    const text = fs.readFileSync(path.join(__dirname, 'fixtures', 'levels-sample.csv'), 'utf8');
    const catalog = parseLevelsFile(text);

    assert.equal(catalog.areas.length, 2);
    assert.ok(catalog.areas.some((area) => area.number === 1 && area.name === 'kitchen'));
    assert.ok(catalog.areas.some((area) => area.number === 3 && area.name === 'dining area'));
    assert.equal(catalog.scenes.length, 16);
    assert.deepEqual(catalog.scenes.find((scene) => scene.number === 8), {
        number: 8,
        name: 'Off',
        area: 3,
    });
    assert.deepEqual(catalog.scenes.find((scene) => scene.number === 10), {
        number: 10,
        name: '1',
        area: 1,
    });
});

test('parseLevelsFile falls back to last AREA for import-style SCENE,<num>,<name>', () => {
    const catalog = parseLevelsFile(`!EDIN LEVELS FILE
AREA,4,Hall
SCENE,41,Day
SCENE,42,Evening
`);
    assert.deepEqual(catalog.scenes.map((s) => ({ number: s.number, area: s.area, name: s.name })), [
        { number: 41, area: 4, name: 'Day' },
        { number: 42, area: 4, name: 'Evening' },
    ]);
});

test('parseLevelsFile tolerates missing marker when AREA/SCENE present', () => {
    const catalog = parseLevelsFile('AREA,3,Lounge\nSCENE,31,3,On\n');
    assert.equal(catalog.areas[0].name, 'Lounge');
    assert.deepEqual(catalog.scenes[0], { number: 31, name: 'On', area: 3 });
});

test('parseLevelsFile indexes SCN*RGB* / SCN*TW* as circuit types', () => {
    const catalog = parseLevelsFile(SAMPLE_EXPORT);
    assert.deepEqual(
        catalog.circuitTypes.map((entry) => ({ ...entry, key: circuitTypeKey(entry) })),
        [
            {
                family: 'CHAN',
                addr: 1,
                devcode: 12,
                chan: 2,
                circuit: 'rgb',
                key: 'CHAN|1|12|2',
            },
            {
                family: 'CHAN',
                addr: 2,
                devcode: 18,
                chan: 1,
                circuit: 'tw',
                key: 'CHAN|2|18|1',
            },
            {
                family: 'DMX',
                addr: 3,
                devcode: 15,
                chan: 1,
                circuit: 'rgbw',
                key: 'DMX|3|15|1',
            },
        ]
    );
    assert.equal(lookupCircuitType(catalog.circuitTypes, {
        module: '002', deviceId: '18', channel: '1',
    }), 'tw');
    assert.equal(lookupCircuitType(catalog.circuitTypes, {
        module: '003', deviceId: '15', channel: 'dmx1', family: 'DMX',
    }), 'rgbw');
    assert.equal(lookupCircuitType(catalog.circuitTypes, {
        module: '003', deviceId: '13', channel: '1',
    }), 'dim');
});

test('live fixture levels-sample.csv yields TW circuit for addr 2 / device 18 / chan 1', () => {
    const text = fs.readFileSync(path.join(__dirname, 'fixtures', 'levels-sample.csv'), 'utf8');
    const catalog = parseLevelsFile(text);
    assert.ok(catalog.circuitTypes.some((entry) => (
        entry.family === 'CHAN'
        && entry.addr === 2
        && entry.devcode === 18
        && entry.chan === 1
        && entry.circuit === 'tw'
    )));
});
