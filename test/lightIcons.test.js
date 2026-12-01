'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const loadIcons = () => import('../src/Modules/lightIcons.js');

test('light icons normalize unknown values to general', async () => {
    const { normalizeLightIcon, iconLabel, LIGHT_ICONS } = await loadIcons();
    assert.equal(normalizeLightIcon('downlight'), 'downlight');
    assert.equal(normalizeLightIcon('5AMP'), '5amp');
    assert.equal(normalizeLightIcon('nope'), 'general');
    assert.equal(iconLabel('led-strip'), 'LED strip');
    assert.ok(LIGHT_ICONS.some((icon) => icon.id === 'bulb'));
    assert.ok(LIGHT_ICONS.some((icon) => icon.id === 'lamp'));
});

test('names suggest a sensible default icon', async () => {
    const { guessIconFromName, lightIconSvg } = await loadIcons();
    assert.equal(guessIconFromName('Kitchen downlights'), 'downlight');
    assert.equal(guessIconFromName('Kitchen undercabinet'), 'led-strip');
    assert.equal(guessIconFromName('Dining pendant'), 'pendant');
    assert.equal(guessIconFromName('Dining coffer'), 'coffer');
    assert.equal(guessIconFromName('Master coffer'), 'coffer');
    assert.equal(guessIconFromName('Utility task light'), 'lamp');
    assert.equal(guessIconFromName('Bath mirror'), 'bulb');
    assert.equal(guessIconFromName('5 amp circuit'), '5amp');
    assert.match(lightIconSvg('downlight'), /<svg /);
});
