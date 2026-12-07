'use strict';

export const ADD_WHILE_LOCKED_MESSAGE =
    'Unlock the plan before adding lights, scenes, Scenes buttons, plates, sensors, or page buttons.';

export const ADD_ON_GLOBAL_FLOOR_MESSAGE =
    'Switch to a plan floor before adding lights, scenes, Scenes buttons, plates, sensors, or page buttons. Global is for recalling scenes.';

export function isPlanUnlocked(dataset = typeof document !== 'undefined' ? document.body?.dataset : null) {
    return dataset?.lightsLocked === 'false';
}

export function showAddWhileLockedWarning(message = ADD_WHILE_LOCKED_MESSAGE) {
    const el = document.getElementById('add-to-floor-warning');
    if (!el) {
        return;
    }
    el.textContent = message;
}

export function clearAddWhileLockedWarning() {
    const el = document.getElementById('add-to-floor-warning');
    if (!el) {
        return;
    }
    el.textContent = '';
}

/**
 * Gate for Add Light / Scene / Page. When locked, shows a clear warning and blocks the add.
 * @returns {boolean} true when the plan is unlocked and adding may proceed
 */
export function requirePlanUnlockedToAdd({ onGlobalFloor = false } = {}) {
    if (onGlobalFloor) {
        showAddWhileLockedWarning(ADD_ON_GLOBAL_FLOOR_MESSAGE);
        return false;
    }
    if (isPlanUnlocked()) {
        clearAddWhileLockedWarning();
        return true;
    }
    showAddWhileLockedWarning();
    return false;
}
