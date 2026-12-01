// Offline scene channel-level programming (gateway vol 3 §4).
// Query programmed levels with ?SCNSET / ?SCNSETNAMES, then save with
// $SCNSET … $SCNCHAN/$SCNDALI/$SCNDMX … $SCNEND in one transaction.
//
// Colour / TW / sequence entries are preserved on save; only level entries
// (CHAN / DALI / DMX, including DALI virtual BST / Gxx) get brightness sliders.

import { clampLevel, levelToPercent, percentToLevel } from './lightChannel.js';
import { findArea, findScene } from './npuCatalog.js';
import { sceneNumber } from './sceneButton.js';

export const HOLD_MS = 500;
export const QUERY_TIMEOUT_MS = 8000;

const LEVEL_KINDS = new Set(['CHAN', 'DALI', 'DMX']);
const COLOUR_KINDS = new Set([
    'CHANRGBCOLR',
    'DMXRGBCOLR',
    'CHANRGBPLAY',
    'DMXRGBPLAY',
    'CHANTWCOLR',
    'DMXTWCOLR',
]);

export function sceneSetQuery(button) {
    const scene = sceneNumber(button);
    return scene === null ? null : `?SCNSET,${scene};`;
}

export function sceneSetNamesQuery(button) {
    const scene = sceneNumber(button);
    return scene === null ? null : `?SCNSETNAMES,${scene};`;
}

export function sceneSetAbortCommand() {
    return '$SCNABORT;';
}

function channelToken(item) {
    if (!item) {
        return '';
    }
    if (item.daliId) {
        return String(item.daliId).toUpperCase();
    }
    return String(item.chan);
}

function levelCommandName(kind) {
    if (kind === 'DALI') {
        return 'SCNDALI';
    }
    if (kind === 'DMX') {
        return 'SCNDMX';
    }
    return 'SCNCHAN';
}

export function buildSceneSetSaveCommand(scene, definition) {
    const number = sceneNumber({ scene });
    if (number === null || !definition || !Array.isArray(definition.items)) {
        return null;
    }

    const parts = [`$SCNSET,${number};`];
    if (Number.isFinite(definition.fadeMs) && definition.fadeMs >= 0) {
        parts.push(`$SCNFADE,${number},${Math.round(definition.fadeMs)};`);
    }

    for (const item of definition.items) {
        if (!item || !item.kind) {
            continue;
        }
        const kind = String(item.kind).toUpperCase();
        if (LEVEL_KINDS.has(kind)) {
            const token = channelToken(item);
            if (!token) {
                continue;
            }
            parts.push(
                `$${levelCommandName(kind)},${number},${item.addr},${item.devcode},${token},${clampLevel(item.level)};`
            );
            continue;
        }
        if (COLOUR_KINDS.has(kind) && item.value != null && String(item.value) !== '') {
            // Reply kind CHANRGBCOLR → command $SCNCHANRGBCOLR (vol 3 §4.3).
            parts.push(
                `$SCN${kind},${number},${item.addr},${item.devcode},${item.chan},${item.value};`
            );
        }
    }

    parts.push(`$SCNEND,${number};`);
    return parts.join('');
}

function parseDaliChannel(raw) {
    const text = String(raw ?? '').trim().toUpperCase();
    if (/^\d+$/.test(text)) {
        return { chan: Number(text), daliId: null };
    }
    if (text === 'BST' || /^G\d{1,2}$/.test(text)) {
        return { chan: null, daliId: text };
    }
    return null;
}

function parseMessageParts(message) {
    const text = String(message || '').trim();
    if (!text.startsWith('!')) {
        return null;
    }
    const [id, ...rest] = text.replace(/;$/, '').slice(1).split(',');
    return { name: id.toUpperCase(), rest };
}

function parseBoundedInt(value) {
    const text = String(value ?? '').trim();
    if (!/^\d+$/.test(text)) {
        return null;
    }
    return Number(text);
}

export function parseSceneSetMessage(message) {
    const parsed = parseMessageParts(message);
    if (!parsed) {
        return null;
    }
    const { name, rest } = parsed;

    if (name === 'SCNSET' || name === 'SCNEND' || name === 'SCNSETACK') {
        const scene = parseBoundedInt(rest[0]);
        if (scene === null) {
            return null;
        }
        if (name === 'SCNSETACK') {
            const status = parseBoundedInt(rest[1]);
            return { type: 'ack', scene, ok: status === 1 };
        }
        return { type: name === 'SCNSET' ? 'start' : 'end', scene };
    }

    if (name === 'SCNFADE') {
        const scene = parseBoundedInt(rest[0]);
        const fadeMs = parseBoundedInt(rest[1]);
        if (scene === null || fadeMs === null) {
            return null;
        }
        return { type: 'fade', scene, fadeMs };
    }

    if (name === 'SCNCHAN' || name === 'SCNDALI' || name === 'SCNDMX') {
        const kind = name.slice(3); // SCNCHAN → CHAN
        const scene = parseBoundedInt(rest[0]);
        const addr = parseBoundedInt(rest[1]);
        const devcode = parseBoundedInt(rest[2]);
        const level = parseBoundedInt(rest[4]);
        if (scene === null || addr === null || devcode === null || level === null) {
            return null;
        }
        if (kind === 'DALI') {
            const dali = parseDaliChannel(rest[3]);
            if (!dali) {
                return null;
            }
            return {
                type: 'level',
                kind,
                scene,
                addr,
                devcode,
                chan: dali.chan,
                daliId: dali.daliId,
                level: clampLevel(level),
            };
        }
        const chan = parseBoundedInt(rest[3]);
        if (chan === null) {
            return null;
        }
        return { type: 'level', kind, scene, addr, devcode, chan, daliId: null, level: clampLevel(level) };
    }

    if (name.startsWith('SCN') && COLOUR_KINDS.has(name.slice(3))) {
        const kind = name.slice(3);
        const scene = parseBoundedInt(rest[0]);
        const addr = parseBoundedInt(rest[1]);
        const devcode = parseBoundedInt(rest[2]);
        const chan = parseBoundedInt(rest[3]);
        const value = rest[4] == null ? '' : String(rest[4]).trim();
        if (scene === null || addr === null || devcode === null || chan === null || !value) {
            return null;
        }
        return { type: 'colour', kind, scene, addr, devcode, chan, value };
    }

    return null;
}

export function parseSceneSetNameMessage(message) {
    const parsed = parseMessageParts(message);
    if (!parsed) {
        return null;
    }
    const { name, rest } = parsed;

    if (name === 'SCNSETNAMES' || name === 'SCNSETNAMESEND') {
        const scene = parseBoundedInt(rest[0]);
        if (scene === null) {
            return null;
        }
        return { type: name === 'SCNSETNAMES' ? 'start' : 'end', scene };
    }

    // Prefer …NAME replies; also accept bare kind names the PDF lists.
    let kind = null;
    let channelField = null;
    if (name === 'SCNCHANNAME') {
        kind = 'CHAN';
        channelField = rest[3];
    } else if (name === 'SCNDMXNAME') {
        kind = 'DMX';
        channelField = rest[3];
    } else if (name === 'SCNDALINAME' || name === 'SCNDALI') {
        kind = 'DALI';
        channelField = rest[3];
    } else if (name.endsWith('NAME') && name.startsWith('SCN')) {
        kind = name.slice(3, -4); // SCNCHANRGBCOLRNAME → CHANRGBCOLR
        channelField = rest[3];
    } else if (COLOUR_KINDS.has(name.replace(/^SCN/, ''))) {
        kind = name.replace(/^SCN/, '');
        channelField = rest[3];
    }

    if (!kind) {
        return null;
    }

    const scene = parseBoundedInt(rest[0]);
    const addr = parseBoundedInt(rest[1]);
    const devcode = parseBoundedInt(rest[2]);
    const label = rest.slice(4).join(',').trim();
    if (scene === null || addr === null || devcode === null) {
        return null;
    }

    if (kind === 'DALI') {
        const dali = parseDaliChannel(channelField);
        if (!dali) {
            return null;
        }
        return {
            type: 'name',
            kind,
            scene,
            addr,
            devcode,
            chan: dali.chan,
            daliId: dali.daliId,
            name: label,
        };
    }

    const chan = parseBoundedInt(channelField);
    if (chan === null) {
        return null;
    }
    return { type: 'name', kind, scene, addr, devcode, chan, daliId: null, name: label };
}

export function isSceneSetComplete(messages) {
    return messages.some((message) => {
        const report = parseSceneSetMessage(message);
        return report && report.type === 'end';
    });
}

export function isSceneSetNamesComplete(messages) {
    return messages.some((message) => {
        const report = parseSceneSetNameMessage(message);
        return report && report.type === 'end';
    });
}

function itemKey(item) {
    const token = item.daliId || item.chan;
    return `${item.kind}:${item.addr}:${item.devcode}:${token}`;
}

export function assembleSceneDefinition(messages, nameMessages = []) {
    let scene = null;
    let fadeMs = null;
    const items = [];
    const names = new Map();

    for (const message of nameMessages) {
        const report = parseSceneSetNameMessage(message);
        if (!report || report.type !== 'name') {
            continue;
        }
        names.set(itemKey(report), report.name || '');
    }

    for (const message of messages) {
        const report = parseSceneSetMessage(message);
        if (!report) {
            continue;
        }
        if (report.type === 'start' || report.type === 'end' || report.type === 'ack') {
            scene = report.scene;
            continue;
        }
        if (report.type === 'fade') {
            scene = report.scene;
            fadeMs = report.fadeMs;
            continue;
        }
        if (report.type === 'level') {
            scene = report.scene;
            items.push({
                kind: report.kind,
                addr: report.addr,
                devcode: report.devcode,
                chan: report.chan,
                daliId: report.daliId,
                level: report.level,
                name: names.get(itemKey(report)) || '',
            });
            continue;
        }
        if (report.type === 'colour') {
            scene = report.scene;
            items.push({
                kind: report.kind,
                addr: report.addr,
                devcode: report.devcode,
                chan: report.chan,
                daliId: null,
                value: report.value,
                name: names.get(itemKey(report)) || '',
            });
        }
    }

    return {
        scene,
        fadeMs,
        items,
        levels: items.filter((item) => LEVEL_KINDS.has(item.kind)),
    };
}

export function applyLevelEdits(definition, edits) {
    const nextItems = (definition.items || []).map((item) => {
        if (!LEVEL_KINDS.has(item.kind)) {
            return { ...item };
        }
        const key = itemKey(item);
        if (!Object.prototype.hasOwnProperty.call(edits, key)) {
            return { ...item };
        }
        return { ...item, level: clampLevel(edits[key]) };
    });
    return {
        ...definition,
        items: nextItems,
        levels: nextItems.filter((item) => LEVEL_KINDS.has(item.kind)),
    };
}

export function levelEditKey(item) {
    return itemKey(item);
}

export function formatLevelLabel(item) {
    if (item && item.name) {
        return item.name;
    }
    const token = item && (item.daliId || item.chan);
    return `${item.kind} ${item.addr}/${item.devcode}/${token}`;
}

export { levelToPercent, percentToLevel };

// Demo / offline: invent room channels so press-and-hold still shows sliders.
const DEMO_ROOM_CHANNELS = {
    1: [ // Kitchen
        { kind: 'CHAN', addr: 1, devcode: 12, chan: 1, name: 'Kitchen downlights' },
        { kind: 'CHAN', addr: 1, devcode: 12, chan: 2, name: 'Kitchen undercabinet' },
    ],
    2: [
        { kind: 'CHAN', addr: 1, devcode: 12, chan: 3, name: 'Dining pendant' },
        { kind: 'CHAN', addr: 1, devcode: 12, chan: 4, name: 'Dining coffer' },
    ],
    3: [
        { kind: 'CHAN', addr: 1, devcode: 12, chan: 5, name: 'Living downlights' },
        { kind: 'CHAN', addr: 1, devcode: 12, chan: 6, name: 'Living wall wash' },
    ],
    4: [
        { kind: 'CHAN', addr: 1, devcode: 12, chan: 7, name: 'Hall downlights' },
        { kind: 'CHAN', addr: 1, devcode: 12, chan: 8, name: 'Hall pendant' },
    ],
    5: [
        { kind: 'CHAN', addr: 1, devcode: 12, chan: 9, name: 'Utility downlight' },
        { kind: 'CHAN', addr: 1, devcode: 12, chan: 10, name: 'Utility task light' },
    ],
    6: [
        { kind: 'CHAN', addr: 2, devcode: 12, chan: 1, name: 'Master downlights' },
        { kind: 'CHAN', addr: 2, devcode: 12, chan: 2, name: 'Master bedside' },
    ],
    7: [
        { kind: 'CHAN', addr: 2, devcode: 12, chan: 3, name: 'Bath downlight' },
        { kind: 'CHAN', addr: 2, devcode: 12, chan: 4, name: 'Bath mirror' },
    ],
    8: [
        { kind: 'CHAN', addr: 2, devcode: 12, chan: 5, name: 'Bedroom 2 downlights' },
        { kind: 'CHAN', addr: 2, devcode: 12, chan: 6, name: 'Bedroom 2 wall light' },
    ],
    9: [
        { kind: 'CHAN', addr: 2, devcode: 12, chan: 7, name: 'Bedroom 3 downlights' },
        { kind: 'CHAN', addr: 2, devcode: 12, chan: 8, name: 'Bedroom 3 wall light' },
    ],
    10: [
        { kind: 'CHAN', addr: 2, devcode: 12, chan: 9, name: 'Landing downlights' },
        { kind: 'CHAN', addr: 2, devcode: 12, chan: 10, name: 'Landing wall wash' },
    ],
};

function demoLevelForScene(sceneMeta, index, total) {
    const key = sceneMeta && sceneMeta.name ? String(sceneMeta.name).toLowerCase() : '';
    if (key === 'off') {
        return 0;
    }
    if (key === 'night') {
        return index === 0 ? 64 : 32;
    }
    if (key === 'evening') {
        return index === 0 ? 180 : 120;
    }
    if (key === 'day') {
        return 255;
    }
    // Unknown scenes: stepped brightness across the room channels.
    const step = total <= 1 ? 1 : index / (total - 1);
    return clampLevel(Math.round(80 + (175 * (1 - step))));
}

export function demoSceneDefinition(button) {
    const scene = sceneNumber(button);
    if (scene === null) {
        return null;
    }
    const meta = findScene(scene);
    const areaNumber = Number((button && button.area) || (meta && meta.area) || 0);
    const area = findArea(areaNumber);
    const channels = DEMO_ROOM_CHANNELS[areaNumber] || [
        { kind: 'CHAN', addr: 1, devcode: 12, chan: 1, name: area ? `${area.name} lights` : 'Channel 1' },
        { kind: 'CHAN', addr: 1, devcode: 12, chan: 2, name: area ? `${area.name} accent` : 'Channel 2' },
        { kind: 'CHAN', addr: 1, devcode: 12, chan: 3, name: area ? `${area.name} feature` : 'Channel 3' },
    ];

    const items = channels.map((channel, index) => ({
        ...channel,
        level: demoLevelForScene(meta, index, channels.length),
    }));

    return {
        scene,
        fadeMs: 1000,
        items,
        levels: items.slice(),
        demo: true,
    };
}
