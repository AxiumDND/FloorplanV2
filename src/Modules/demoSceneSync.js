// Demo-only: one activation path so Global tiles, floor scene buttons,
// wall-plate keys, and plan lights stay consistent.

import { findScene, listScenesForArea } from './npuCatalog.js';
import { demoSceneDefinition, isRgbColourKind, isTwColourKind } from './sceneLevels.js';
import { demoButtonFaces } from './plateButton.js';
import { applyDemoLightVisual } from './lightManagement.js';
import { clampLevel } from './lightChannel.js';

/** @type {Map<number, { area: number, scene: number, name: string }>} */
const activeByArea = new Map();
/** @type {{ area: number, scene: number, name: string }|null} */
let lastActivated = null;

const SCENE_MODE_NAMES = ['Day', 'Evening', 'Night', 'Off'];

function isDemoMode() {
    return typeof document !== 'undefined' && document.body?.dataset?.demoMode === 'true';
}

function normalizeMatchName(name) {
    return String(name || '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .replace(/\b(tw|l|r|left|right)\b/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/** Score how well a plan light name matches a scene-definition channel name. */
export function demoNameMatchScore(lightName, channelName) {
    const a = normalizeMatchName(lightName);
    const b = normalizeMatchName(channelName);
    if (!a || !b) {
        return 0;
    }
    if (a === b) {
        return 100;
    }
    if (a.startsWith(b) || b.startsWith(a)) {
        return 80;
    }
    if (a.includes(b) || b.includes(a)) {
        return 60;
    }
    return 0;
}

function bestNamedItem(lightName, items) {
    let best = null;
    let bestScore = 0;
    (items || []).forEach((item) => {
        const score = demoNameMatchScore(lightName, item && item.name);
        if (score > bestScore) {
            bestScore = score;
            best = item;
        }
    });
    return bestScore >= 60 ? best : null;
}

/**
 * Map a demo plate button to a scene mode name (Day/Evening/Night/Off), or null.
 * Named keys use BTNTEXT; 10-btn keypad uses 1/2/3/9 (/10 All On → Day).
 */
export function demoSceneNameForPlateButton(plate, btn) {
    const faces = demoButtonFaces(plate || {});
    const face = faces.find((item) => Number(item.btn) === Number(btn));
    if (!face) {
        return null;
    }
    const text = String(face.text || face.name || '').trim();
    const named = SCENE_MODE_NAMES.find((name) => name.toLowerCase() === text.toLowerCase());
    if (named) {
        return named;
    }
    if (face.demoKeypad === true || String((plate && plate.layout) || '') === '10') {
        const n = Number(btn);
        if (n === 1 || n === 10) {
            return 'Day';
        }
        if (n === 2) {
            return 'Evening';
        }
        if (n === 3) {
            return 'Night';
        }
        if (n === 9) {
            return 'Off';
        }
    }
    return null;
}

/** Prefer the lowest button number that maps to this scene name on the plate. */
export function demoPlateButtonForSceneName(plate, sceneName) {
    const want = String(sceneName || '').trim().toLowerCase();
    if (!want) {
        return null;
    }
    const faces = demoButtonFaces(plate || {});
    const matches = faces
        .map((face) => ({
            btn: Number(face.btn),
            mode: demoSceneNameForPlateButton(plate, face.btn),
        }))
        .filter((entry) => entry.mode && entry.mode.toLowerCase() === want)
        .sort((a, b) => a.btn - b.btn);
    return matches.length ? matches[0].btn : null;
}

export function getDemoActiveScene(area) {
    const key = Number(area);
    if (!Number.isFinite(key)) {
        return null;
    }
    return activeByArea.get(key) || null;
}

export function getDemoActiveSceneNumber() {
    return lastActivated ? lastActivated.scene : null;
}

function resolveSceneMeta(area, scene) {
    const fromId = findScene(scene);
    if (fromId) {
        return fromId;
    }
    const areaNumber = Number(area);
    const sceneNumber = Number(scene);
    if (Number.isFinite(areaNumber) && Number.isFinite(sceneNumber)) {
        return { number: sceneNumber, area: areaNumber, name: `Scene ${sceneNumber}` };
    }
    return null;
}

function findSceneByAreaName(area, name) {
    const want = String(name || '').trim().toLowerCase();
    if (!want) {
        return null;
    }
    return listScenesForArea(area).find((scene) => String(scene.name || '').toLowerCase() === want) || null;
}

function updateFloorSceneButtons(meta) {
    const area = String(meta.area || '0');
    const scene = String(meta.number);
    if (typeof document === 'undefined') {
        return;
    }
    document.querySelectorAll('.scene-button').forEach((button) => {
        if (String(button.dataset.area || '0') !== area) {
            return;
        }
        const on = String(button.dataset.scene || '') === scene;
        button.classList.toggle('active', on);
        button.dataset.level = on ? '255' : '0';
        if (on) {
            button.dataset.lastLevel = '255';
        }
        const menu = button.querySelector('.SceneHoverMenu');
        if (menu) {
            const slider = menu.querySelector('.scene-master-slider');
            const toggle = menu.querySelector('.scene-power-toggle');
            const valueLabel = menu.querySelector('.scene-master-value');
            const percent = on ? 100 : 0;
            if (slider) {
                if (slider._pipSlider) {
                    slider._pipSlider.setValue(percent);
                } else {
                    slider.value = String(percent);
                }
            }
            if (toggle) {
                toggle.checked = on;
            }
            if (valueLabel && !(slider && slider._pipSlider)) {
                valueLabel.textContent = `${percent}%`;
            }
        }
    });
}

function applyDemoLights(meta) {
    if (typeof document === 'undefined') {
        return;
    }
    const definition = demoSceneDefinition({
        scene: String(meta.number),
        area: String(meta.area),
    });
    if (!definition) {
        return;
    }
    const levels = definition.levels || [];
    const colours = definition.rgbColours || [];
    const tws = definition.twColours || [];

    document.querySelectorAll('.light').forEach((light) => {
        const name = light.dataset.name || '';
        const levelItem = bestNamedItem(name, levels);
        if (!levelItem) {
            return;
        }
        const colourItem = bestNamedItem(name, colours);
        const twItem = bestNamedItem(name, tws);
        applyDemoLightVisual(light, {
            level: clampLevel(levelItem.level),
            colour: colourItem && isRgbColourKind(colourItem.kind) ? colourItem.value : undefined,
            twColour: twItem && isTwColourKind(twItem.kind) ? twItem.value : undefined,
        });
    });
}

function emitActivated(meta, source) {
    if (typeof document === 'undefined') {
        return;
    }
    document.dispatchEvent(new CustomEvent('demo-scene-activated', {
        detail: {
            area: meta.area,
            scene: meta.number,
            name: meta.name || '',
            source: source || 'demo',
        },
    }));
}

/**
 * Activate a demo scene for an area. Updates floor scene buttons, plan lights,
 * remembered area mode, and notifies Global / plate listeners.
 */
export function activateDemoScene({ area, scene, name, source } = {}) {
    if (!isDemoMode()) {
        return null;
    }

    let meta = null;
    if (scene != null && scene !== '') {
        meta = resolveSceneMeta(area, scene);
    } else if (name) {
        meta = findSceneByAreaName(area, name);
    }
    if (!meta) {
        return null;
    }

    const recorded = {
        area: Number(meta.area),
        scene: Number(meta.number),
        name: meta.name || '',
    };
    activeByArea.set(recorded.area, recorded);
    lastActivated = recorded;

    updateFloorSceneButtons(meta);
    applyDemoLights(meta);
    emitActivated(meta, source);
    return recorded;
}

/** Activate from a plate button when that key maps to a scene mode. */
export function activateDemoSceneFromPlate(plate, btn, source = 'plate') {
    if (!isDemoMode()) {
        return null;
    }
    const mode = demoSceneNameForPlateButton(plate, btn);
    if (!mode) {
        return null;
    }
    const area = Number((plate && plate.area) || 0);
    if (!Number.isFinite(area) || area < 1) {
        return null;
    }
    return activateDemoScene({ area, name: mode, source });
}

export function clearDemoSceneSync() {
    activeByArea.clear();
    lastActivated = null;
}
