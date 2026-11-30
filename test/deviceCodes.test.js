'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../src/Modules/deviceCodes.js');

test('device list omits wall plates, multisensor and MBus splitter', async () => {
    const { DEVICE_CODES, isKnownDeviceCode } = await load();
    const codes = DEVICE_CODES.map((item) => item.code);
    assert.ok(!codes.includes(1));
    assert.ok(!codes.includes(2));
    assert.ok(!codes.includes(21));
    assert.ok(!codes.includes(24));
    assert.ok(!codes.includes(30));
    assert.ok(codes.includes(12));
    assert.ok(codes.includes(144));
    assert.equal(isKnownDeviceCode('12'), true);
    assert.equal(isKnownDeviceCode('01'), false);
});

test('address formats as three digits within the MBus range', async () => {
    const { formatAddress } = await load();
    assert.equal(formatAddress('1'), '001');
    assert.equal(formatAddress('12'), '012');
    assert.equal(formatAddress('144'), '144');
    assert.equal(formatAddress('0'), '');
    assert.equal(formatAddress('512'), '');
    assert.equal(formatAddress('abc'), '');
});
