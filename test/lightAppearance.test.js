'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../src/Modules/lightAppearance.js');

test('dim circuits are grey when off and yellow brighter with level', async () => {
    const { lightAppearance, dimAppearanceColour } = await load();
    assert.equal(lightAppearance({ circuit: 'dim', level: 0 }).fill, '#8b95a3');
    assert.equal(lightAppearance({ circuit: 'dim', level: 0 }).on, false);
    const low = dimAppearanceColour(40);
    const high = dimAppearanceColour(255);
    assert.notEqual(low, high);
    assert.equal(lightAppearance({ circuit: 'dim', level: 255 }).fill, high);
});

test('colour circuits show the live RGB/RGBW colour when on', async () => {
    const { lightAppearance, isColourCircuit, defaultColourForCircuit } = await load();
    const off = lightAppearance({ circuit: 'rgb', level: 0, colour: '#00FF88' });
    assert.equal(off.fill, '#8b95a3');
    const on = lightAppearance({ circuit: 'rgb', level: 255, colour: '#00FF88' });
    assert.equal(on.fill, '#00ff88');
    assert.equal(on.circuit, 'rgb');
    const rgbw = lightAppearance({ circuit: 'rgbw', level: 255, colour: '#80FF0000' });
    assert.equal(rgbw.circuit, 'rgbw');
    assert.ok(isColourCircuit('rgbw'));
    assert.equal(defaultColourForCircuit('rgbw', '#FF0000'), '#00FF0000');
});

test('TW circuits tint from Kelvin on the colour-temperature side', async () => {
    const { lightAppearance, isTwCircuit, defaultTwColour, kelvinAppearanceColour } = await load();
    assert.ok(isTwCircuit('tw'));
    assert.equal(defaultTwColour(''), '#2700K');
    const warm = kelvinAppearanceColour(2700, 255);
    const cool = kelvinAppearanceColour(6500, 255);
    assert.notEqual(warm, cool);
    const on = lightAppearance({ circuit: 'tw', level: 255, twColour: '#2700K' });
    assert.equal(on.circuit, 'tw');
    assert.equal(on.fill, warm);
});
