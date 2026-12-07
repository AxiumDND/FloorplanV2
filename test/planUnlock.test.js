'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const loadUnlock = () => import('../src/Modules/planUnlock.js');

test('isPlanUnlocked is false when lightsLocked is true or missing', async () => {
    const { isPlanUnlocked } = await loadUnlock();
    assert.equal(isPlanUnlocked({ lightsLocked: 'true' }), false);
    assert.equal(isPlanUnlocked({}), false);
    assert.equal(isPlanUnlocked(null), false);
});

test('isPlanUnlocked is true only when lightsLocked is the string false', async () => {
    const { isPlanUnlocked } = await loadUnlock();
    assert.equal(isPlanUnlocked({ lightsLocked: 'false' }), true);
    assert.equal(isPlanUnlocked({ lightsLocked: false }), false);
});

test('ADD_WHILE_LOCKED_MESSAGE tells the user to unlock before adding', async () => {
    const { ADD_WHILE_LOCKED_MESSAGE } = await loadUnlock();
    assert.match(ADD_WHILE_LOCKED_MESSAGE, /unlock/i);
    assert.match(ADD_WHILE_LOCKED_MESSAGE, /light/i);
    assert.match(ADD_WHILE_LOCKED_MESSAGE, /scene/i);
    assert.match(ADD_WHILE_LOCKED_MESSAGE, /plate/i);
    assert.match(ADD_WHILE_LOCKED_MESSAGE, /sensor/i);
    assert.match(ADD_WHILE_LOCKED_MESSAGE, /page|button/i);
});

test('requirePlanUnlockedToAdd blocks when locked and writes the warning', async () => {
    const unlock = await loadUnlock();
    const warning = { textContent: '' };
    global.document = {
        body: { dataset: { lightsLocked: 'true' } },
        getElementById(id) {
            return id === 'add-to-floor-warning' ? warning : null;
        },
    };

    assert.equal(unlock.requirePlanUnlockedToAdd(), false);
    assert.equal(warning.textContent, unlock.ADD_WHILE_LOCKED_MESSAGE);

    global.document.body.dataset.lightsLocked = 'false';
    assert.equal(unlock.requirePlanUnlockedToAdd(), true);
    assert.equal(warning.textContent, '');

    assert.equal(unlock.requirePlanUnlockedToAdd({ onGlobalFloor: true }), false);
    assert.equal(warning.textContent, unlock.ADD_ON_GLOBAL_FLOOR_MESSAGE);

    delete global.document;
});
