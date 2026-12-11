'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');

async function load() {
    const url = pathToFileURL(path.join(__dirname, '../src/Modules/sensorChannel.js')).href;
    return import(url);
}

test('statusQuery builds ?INP for assigned sensors', async () => {
    const { statusQuery, formatSensorAddress } = await load();
    assert.equal(formatSensorAddress('15'), '015');
    assert.equal(
        statusQuery({ address: '015', deviceId: '24', channel: '1' }),
        '?INP,15,24,1;'
    );
    assert.equal(statusQuery({ address: '0', deviceId: '24', channel: '1' }), null);
});

test('isOccupiedState collapses gateway codes to binary Occupied/Empty', async () => {
    const { isOccupiedState, PIR_EVENT_STATES } = await load();
    // Query 0/1 and event codes → UI boolean only (no Triggered/Timeout/Set/Clear chrome).
    assert.equal(isOccupiedState(0), false);
    assert.equal(isOccupiedState(1), true);
    assert.equal(isOccupiedState(PIR_EVENT_STATES.EMPTY), false);
    assert.equal(isOccupiedState(PIR_EVENT_STATES.TRIGGERED_ON), true);
    assert.equal(isOccupiedState(PIR_EVENT_STATES.TIMEOUT_OFF), false);
    assert.equal(isOccupiedState(PIR_EVENT_STATES.SET_ON), true);
    assert.equal(isOccupiedState(PIR_EVENT_STATES.CLEARED_OFF), false);
});

test('parseSensorMessage handles query and event !INPPIR shapes', async () => {
    const { parseSensorMessage } = await load();

    const query = parseSensorMessage('!INPPIR,015,021,001,000,001;');
    assert.deepEqual(query, {
        type: 'pir',
        addr: 15,
        devcode: 21,
        chan: 1,
        state: 1,
        status: 0,
        occupied: true,
    });

    const short = parseSensorMessage('!INPPIR,005,024,008,000;');
    assert.equal(short.type, 'pir');
    assert.equal(short.addr, 5);
    assert.equal(short.devcode, 24);
    assert.equal(short.chan, 8);
    assert.equal(short.state, 0);
    assert.equal(short.occupied, false);

    const triggered = parseSensorMessage('!INPPIR,5,24,1,1;');
    assert.equal(triggered.occupied, true);

    const err = parseSensorMessage('!INPERR,015,024,001,002;');
    assert.deepEqual(err, {
        type: 'status',
        addr: 15,
        devcode: 24,
        chan: 1,
        status: 2,
    });

    assert.equal(parseSensorMessage('!BTNSTATE,1,2,1,0;'), null);
});

test('reportMatchesSensor requires addr/dev/chan', async () => {
    const { reportMatchesSensor } = await load();
    const sensor = { address: '015', deviceId: '24', channel: '1' };
    assert.equal(reportMatchesSensor(sensor, { addr: 15, devcode: 24, chan: 1 }), true);
    assert.equal(reportMatchesSensor(sensor, { addr: 15, devcode: 24, chan: 2 }), false);
});

test('describeSensor omits channel (always wire channel 1)', async () => {
    const { describeSensor } = await load();
    assert.equal(describeSensor({ address: '0', deviceId: '24', channel: '1' }), 'No address assigned');
    assert.equal(
        describeSensor({ address: '015', deviceId: '24', channel: '1' }),
        'Address 015 / Device 24'
    );
});
