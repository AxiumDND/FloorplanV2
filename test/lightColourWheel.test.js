'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../src/Modules/lightColourWheel.js');

test('hsv and rgb round-trip primary colours', async () => {
    const { hsvToRgb, rgbToHsv, rgbToHex } = await load();
    assert.deepEqual(hsvToRgb(0, 1, 1), { r: 255, g: 0, b: 0 });
    assert.deepEqual(hsvToRgb(120, 1, 1), { r: 0, g: 255, b: 0 });
    assert.deepEqual(hsvToRgb(240, 1, 1), { r: 0, g: 0, b: 255 });
    assert.equal(rgbToHex({ r: 255, g: 0, b: 128 }), '#FF0080');
    const hsv = rgbToHsv(0, 255, 0);
    assert.ok(Math.abs(hsv.h - 120) < 0.01);
    assert.ok(Math.abs(hsv.s - 1) < 0.01);
    assert.ok(Math.abs(hsv.v - 1) < 0.01);
});
