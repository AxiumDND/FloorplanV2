'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const loadLayout = () => import('../src/Modules/floorLayout.js');

test('containedRect letterboxes a 4:3 image in a wider pane', async () => {
    const { containedRect } = await loadLayout();
    const rect = containedRect(1280, 720, 1152, 864);
    assert.equal(rect.height, 720);
    assert.ok(Math.abs(rect.width - 960) < 0.01);
    assert.ok(Math.abs(rect.left - 160) < 0.01);
    assert.equal(rect.top, 0);
});

test('containedRect pillarboxes a 4:3 image in a taller pane', async () => {
    const { containedRect } = await loadLayout();
    const rect = containedRect(800, 900, 1152, 864);
    assert.equal(rect.width, 800);
    assert.ok(Math.abs(rect.height - 600) < 0.01);
    assert.equal(rect.left, 0);
    assert.ok(Math.abs(rect.top - 150) < 0.01);
});

test('containedRect fills the pane when the image aspect matches', async () => {
    const { containedRect } = await loadLayout();
    assert.deepEqual(containedRect(1152, 864, 1152, 864), {
        left: 0,
        top: 0,
        width: 1152,
        height: 864,
    });
});

test('containedRect falls back to the pane when image size is unknown', async () => {
    const { containedRect } = await loadLayout();
    assert.deepEqual(containedRect(400, 300, 0, 0), {
        left: 0,
        top: 0,
        width: 400,
        height: 300,
    });
});
