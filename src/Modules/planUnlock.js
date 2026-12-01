'use strict';

export const ADD_WHILE_LOCKED_MESSAGE =
    'Unlock the plan before adding lights, scenes, or page buttons.';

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
export function requirePlanUnlockedToAdd() {
    if (isPlanUnlocked()) {
        clearAddWhileLockedWarning();
        return true;
    }
    showAddWhileLockedWarning();
    return false;
}
