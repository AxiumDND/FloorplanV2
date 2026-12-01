// Area frames around scene buttons on the floor stage.
// Scenes with the same floor + area can optionally share one outer box (groupByArea).

import { findArea } from './npuCatalog.js';

const BOX_CLASS = 'scene-area-box';
const BOX_SELECTOR = `.floor-pane .${BOX_CLASS}`;
const PAD_PX = 10;
const LABEL_EXTRA_PX = 14;

export function hasAssignedArea(button) {
    const area = String((button && button.area) ?? '').trim();
    return Boolean(area && area !== '0' && /^\d+$/.test(area));
}

export function wantsSharedAreaBox(button) {
    // Default on so existing demos (Hall / Landing stacks) share one frame.
    return button == null || button.groupByArea !== false;
}

export function sceneAreaGroupKey(button) {
    if (!hasAssignedArea(button)) {
        return null;
    }
    const floor = String(button.floor ?? '');
    const area = String(Number(button.area));
    if (wantsSharedAreaBox(button)) {
        return `shared:${floor}:${area}`;
    }
    return `solo:${floor}:${area}:${button.id}`;
}

export function areaLabelFor(button) {
    const area = findArea(button && button.area);
    if (area) {
        return area.name;
    }
    if (hasAssignedArea(button)) {
        return `Area ${Number(button.area)}`;
    }
    return 'Area';
}

/**
 * Group scene button descriptors for area frames.
 * @param {Array<{id:*, floor:*, area:*, groupByArea?: boolean}>} buttons
 * @returns {Array<{ key: string, floor: string, area: string, label: string, shared: boolean, ids: Array }>}
 */
export function buildSceneAreaGroups(buttons) {
    const groups = new Map();
    for (const button of buttons || []) {
        const key = sceneAreaGroupKey(button);
        if (!key) {
            continue;
        }
        let group = groups.get(key);
        if (!group) {
            group = {
                key,
                floor: String(button.floor ?? ''),
                area: String(Number(button.area)),
                label: areaLabelFor(button),
                shared: wantsSharedAreaBox(button),
                ids: [],
            };
            groups.set(key, group);
        }
        group.ids.push(button.id);
    }
    return [...groups.values()];
}

/**
 * Ids that should move together when `dragged` is dragged.
 * Shared area boxes move as one unit; solo / unassigned scenes move alone.
 */
export function peerIdsForSceneDrag(dragged, buttons) {
    if (!dragged) {
        return [];
    }
    const key = sceneAreaGroupKey(dragged);
    if (!key) {
        return [dragged.id];
    }
    return (buttons || [])
        .filter((button) => sceneAreaGroupKey(button) === key)
        .map((button) => button.id);
}

/**
 * Clamp a percent-axis delta so every start position stays within [min, max].
 * Preserves relative spacing for group moves.
 */
export function clampGroupAxisDelta(startPositions, delta, min = 0, max = 100) {
    if (!Array.isArray(startPositions) || !startPositions.length) {
        return 0;
    }
    let lower = -Infinity;
    let upper = Infinity;
    startPositions.forEach((position) => {
        const value = Number(position);
        if (!Number.isFinite(value)) {
            return;
        }
        lower = Math.max(lower, min - value);
        upper = Math.min(upper, max - value);
    });
    if (!Number.isFinite(lower) || !Number.isFinite(upper) || lower > upper) {
        return 0;
    }
    const amount = Number(delta);
    if (!Number.isFinite(amount)) {
        return 0;
    }
    return Math.min(upper, Math.max(lower, amount));
}

export function descriptorFromSceneElement(element) {
    if (!element || !element.dataset) {
        return null;
    }
    return {
        id: element.dataset.id,
        floor: element.dataset.floor,
        area: element.dataset.area,
        groupByArea: element.dataset.groupByArea !== 'false',
    };
}

/**
 * DOM peers on the same floor stage that share the dragged scene's area box.
 */
export function collectSceneDragPeers(draggedElement, stage = null) {
    if (!draggedElement) {
        return [];
    }
    const parent = stage || draggedElement.parentElement;
    if (!parent || typeof parent.querySelectorAll !== 'function') {
        return [draggedElement];
    }
    const stageButtons = [...parent.querySelectorAll(':scope > .scene-button')];
    const descriptors = stageButtons.map((element) => descriptorFromSceneElement(element));
    const peerIds = new Set(
        peerIdsForSceneDrag(descriptorFromSceneElement(draggedElement), descriptors).map(String),
    );
    return stageButtons.filter((element) => peerIds.has(String(element.dataset.id)));
}

export function clearSceneAreaBoxes(root = document) {
    if (!root || typeof root.querySelectorAll !== 'function') {
        return;
    }
    root.querySelectorAll(BOX_SELECTOR).forEach((element) => element.remove());
}

let stageResizeObserver = null;
let syncQueued = false;

function queueSyncSceneAreaBoxes(root) {
    if (syncQueued) {
        return;
    }
    syncQueued = true;
    const run = () => {
        syncQueued = false;
        syncSceneAreaBoxes(root);
    };
    if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(run);
    } else {
        setTimeout(run, 0);
    }
}

function observeFloorStages(root) {
    if (!root || typeof root.querySelectorAll !== 'function' || typeof ResizeObserver !== 'function') {
        return;
    }
    if (!stageResizeObserver) {
        stageResizeObserver = new ResizeObserver(() => {
            queueSyncSceneAreaBoxes(document);
        });
    }
    root.querySelectorAll('.floor-pane .floor-stage').forEach((stage) => {
        stageResizeObserver.observe(stage);
    });
}

function percentFromRect(stageRect, value, axisSize) {
    if (!axisSize) {
        return 0;
    }
    return (value / axisSize) * 100;
}

function measureGroupBox(stage, members) {
    const stageRect = stage.getBoundingClientRect();
    if (!stageRect.width || !stageRect.height || !members.length) {
        return null;
    }

    let minLeft = Infinity;
    let minTop = Infinity;
    let maxRight = -Infinity;
    let maxBottom = -Infinity;

    members.forEach((button) => {
        const rect = button.getBoundingClientRect();
        minLeft = Math.min(minLeft, rect.left);
        minTop = Math.min(minTop, rect.top);
        maxRight = Math.max(maxRight, rect.right);
        maxBottom = Math.max(maxBottom, rect.bottom);
    });

    if (!Number.isFinite(minLeft)) {
        return null;
    }

    const leftPx = minLeft - stageRect.left - PAD_PX;
    const topPx = minTop - stageRect.top - PAD_PX - LABEL_EXTRA_PX;
    const rightPx = maxRight - stageRect.left + PAD_PX;
    const bottomPx = maxBottom - stageRect.top + PAD_PX;

    return {
        left: `${percentFromRect(stageRect, leftPx, stageRect.width).toFixed(4)}%`,
        top: `${percentFromRect(stageRect, topPx, stageRect.height).toFixed(4)}%`,
        width: `${percentFromRect(stageRect, rightPx - leftPx, stageRect.width).toFixed(4)}%`,
        height: `${percentFromRect(stageRect, bottomPx - topPx, stageRect.height).toFixed(4)}%`,
    };
}

function createAreaBoxElement(group, box) {
    const element = document.createElement('div');
    element.className = BOX_CLASS;
    element.dataset.areaKey = group.key;
    element.dataset.area = group.area;
    element.dataset.shared = group.shared ? 'true' : 'false';
    element.style.left = box.left;
    element.style.top = box.top;
    element.style.width = box.width;
    element.style.height = box.height;
    element.setAttribute('aria-hidden', 'true');

    const label = document.createElement('span');
    label.className = 'scene-area-box-label';
    label.textContent = group.label;
    element.appendChild(label);
    return element;
}

/**
 * Rebuild area frames for every floor stage under `root`.
 * Scene buttons stay absolute on the stage; boxes are overlays sized to their members.
 */
export function syncSceneAreaBoxes(root = document) {
    if (!root || typeof root.querySelectorAll !== 'function') {
        return;
    }

    clearSceneAreaBoxes(root);
    observeFloorStages(root);

    const stages = root.querySelectorAll('.floor-pane .floor-stage');

    stages.forEach((stage) => {
        const buttons = [...stage.querySelectorAll(':scope > .scene-button')];
        if (!buttons.length) {
            return;
        }

        const descriptors = buttons.map((button) => ({
            id: button.dataset.id,
            floor: button.dataset.floor,
            area: button.dataset.area,
            groupByArea: button.dataset.groupByArea !== 'false',
            element: button,
        }));

        const groups = buildSceneAreaGroups(descriptors);
        const byId = new Map(descriptors.map((item) => [String(item.id), item.element]));

        groups.forEach((group) => {
            const members = group.ids
                .map((id) => byId.get(String(id)))
                .filter(Boolean);
            const box = measureGroupBox(stage, members);
            if (!box) {
                return;
            }
            stage.appendChild(createAreaBoxElement(group, box));
        });
    });
}
