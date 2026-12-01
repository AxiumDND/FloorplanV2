// A scene button on the plan triggers one eDIN+ scene, identified by its scene number (<scn-num>).
//
// Only documented gateway messages are used (docs/gateway-interface.md 6.1 and 6.2, vol 2 chapter 3):
//   $SCNRECALL,<scn-num>;                                              recall the scene (active, max level, configured fade)
//   $SCNRECALLX,<scn-num>,<scn-level>,<fadetime(ms)>;                   set absolute scene master level (slider)
//   ?SCN,<scn-num>;                                                    query the scene state
//   !SCN,<scn-num>,<mode>,<flags>,<scn-state>,<scn-level>;             state reply (v02.00+)
//   !SCNSTATE,<scn-num>,<scn-state>,<scn-level>,<fadetime(ms)>;        state event ($EVTSCN,1;)
//   $EVTSCN,1;                                                         ask for scene events (TCP 26 monitor / legacy TCP)

import { clampLevel, DEFAULT_FADE_MS } from './lightChannel.js';

export const ENABLE_SCENE_EVENTS = '$EVTSCN,1;';
export { DEFAULT_FADE_MS as SCENE_MASTER_FADE_MS };

// The documented examples print scene numbers as 5 decimal digits (e.g. 00008).
const MAX_SCENE = 99999;

// Returns the scene number, or null when the button is not tied to a valid scene yet.
export function sceneNumber(button) {
    const text = String((button && button.scene) ?? '').trim();
    if (!/^\d+$/.test(text)) {
        return null;
    }
    const number = Number(text);
    return number >= 1 && number <= MAX_SCENE ? number : null;
}

export function describeScene(button) {
    const scene = sceneNumber(button);
    return scene === null ? 'No scene assigned' : `Scene ${scene}`;
}

export function recallCommand(button) {
    const scene = sceneNumber(button);
    return scene === null ? null : `$SCNRECALL,${scene};`;
}

/** Live master-level control (docs 6.1.1 $SCNRECALLX) — level 0–255, default fade matches lights. */
export function masterLevelCommand(button, level, fadeMs = DEFAULT_FADE_MS) {
    const scene = sceneNumber(button);
    if (scene === null) {
        return null;
    }
    const fade = Math.max(0, Math.round(Number(fadeMs) || 0));
    return `$SCNRECALLX,${scene},${clampLevel(level)},${fade};`;
}

export function stateQuery(button) {
    const scene = sceneNumber(button);
    return scene === null ? null : `?SCN,${scene};`;
}

// Recall, then ask for the real state so the button reflects what the system did (HTTP delivers no events).
export function activateCommand(button) {
    const recall = recallCommand(button);
    return recall === null ? null : `${recall}${stateQuery(button)}`;
}

/** Master slider change + state query (HTTP has no live events on the control path). */
export function masterLevelActivateCommand(button, level, fadeMs = DEFAULT_FADE_MS) {
    const master = masterLevelCommand(button, level, fadeMs);
    return master === null ? null : `${master}${stateQuery(button)}`;
}

// Match plan buttons to gateway reports by numeric scene id (and area id when both
// sides have one). Names are never used — live catalogs come from NPU Info / queries.
export function reportMatchesScene(button, report) {
    const scene = sceneNumber(button);
    if (!(scene !== null && report && report.scene === scene)) {
        return false;
    }
    const buttonArea = Number(String((button && button.area) ?? '').trim());
    const reportArea = report.area == null ? null : Number(report.area);
    if (
        Number.isInteger(buttonArea) &&
        buttonArea > 0 &&
        Number.isInteger(reportArea) &&
        reportArea > 0 &&
        buttonArea !== reportArea
    ) {
        return false;
    }
    return true;
}

function numbers(parts) {
    const values = parts.map((part) => (/^\d+$/.test(part.trim()) ? Number(part.trim()) : NaN));
    return values.every(Number.isFinite) ? values : null;
}

// Turns a gateway message into { scene, active, level }, or null for anything that is not a scene state report.
export function parseSceneMessage(message) {
    const text = String(message || '').trim();
    if (!text.startsWith('!')) {
        return null;
    }
    const [id, ...rest] = text.replace(/;$/, '').slice(1).split(',');
    const name = id.toUpperCase();

    if (name === 'SCN') {
        const values = numbers(rest.slice(0, 5));
        if (!values || values.length < 5) {
            return null;
        }
        const [scene, , , state, level] = values;
        return { scene, active: state === 1, level };
    }
    if (name === 'SCNSTATE') {
        const values = numbers(rest.slice(0, 3));
        if (!values || values.length < 3) {
            return null;
        }
        const [scene, state, level] = values;
        return { scene, active: state === 1, level };
    }
    return null;
}
