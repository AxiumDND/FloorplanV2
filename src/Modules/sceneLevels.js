// Offline scene channel-level programming (gateway vol 3 §4).
// Query programmed levels with ?SCNSET / ?SCNSETNAMES, then save with
// $SCNSET … $SCNCHAN/$SCNDALI/$SCNDMX … $SCNEND in one transaction.
//
// Colour / TW channels have dual sides on the same addr/devcode/chan
// (Vol 1 §6.5 / §7.5): brightness (CHAN/DMX/DALI) + colour (RGB/TW).
// Scene UI groups brightness under its colour/TW sibling. Static RGB and
// TW values are editable. RGBPLAY is animation types (e.g. ripples) —
// deferred; parse/preserve only, no edit UI for now.

import { clampLevel, formatWrgb, levelToPercent, parseWrgb, percentToLevel } from './lightChannel.js';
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

export function isTwColourKind(kind) {
    const token = String(kind || '').toUpperCase();
    return token === 'CHANTWCOLR' || token === 'DMXTWCOLR';
}

/** Static RGB / RGBW colour side (editable). */
export function isRgbColourKind(kind) {
    const token = String(kind || '').toUpperCase();
    return token === 'CHANRGBCOLR' || token === 'DMXRGBCOLR';
}

/** RGBPLAY animation side (e.g. ripples) — deferred; preserved on save only. */
export function isRgbPlayKind(kind) {
    const token = String(kind || '').toUpperCase();
    return token === 'CHANRGBPLAY' || token === 'DMXRGBPLAY';
}

export function isColourSideKind(kind) {
    return COLOUR_KINDS.has(String(kind || '').toUpperCase());
}

/** Level family that pairs with a colour/TW kind (CHANRGB* → CHAN, DMX* → DMX). */
export function levelKindForColourSide(kind) {
    const token = String(kind || '').toUpperCase();
    if (token.startsWith('DMX')) {
        return 'DMX';
    }
    if (token.startsWith('DALI')) {
        return 'DALI';
    }
    return 'CHAN';
}

function sameChannelAddress(a, b) {
    if (!a || !b) {
        return false;
    }
    // Multi-NPU combined editors: never pair circuits across different hosts.
    if (String(a.host || '') !== String(b.host || '')) {
        return false;
    }
    if (Number(a.addr) !== Number(b.addr) || Number(a.devcode) !== Number(b.devcode)) {
        return false;
    }
    if (a.daliId || b.daliId) {
        return String(a.daliId || '').toUpperCase() === String(b.daliId || '').toUpperCase();
    }
    return Number(a.chan) === Number(b.chan);
}

function definitionSlices(items) {
    const list = items || [];
    return {
        levels: list.filter((item) => LEVEL_KINDS.has(item.kind)),
        twColours: list.filter((item) => isTwColourKind(item.kind)),
        rgbColours: list.filter((item) => isRgbColourKind(item.kind)),
        rgbPlays: list.filter((item) => isRgbPlayKind(item.kind)),
    };
}

/**
 * Order scene rows for the levels popup: colour/TW first, then its paired
 * brightness underneath. Unpaired brightness rows follow in original order.
 * @returns {Array<{ colour: object|null, level: object|null }>}
 */
export function groupSceneChannelRows(definition) {
    const items = (definition && definition.items) || [];
    const levels = items.filter((item) => LEVEL_KINDS.has(item.kind));
    const colourSides = items.filter((item) => isColourSideKind(item.kind));
    const usedLevelKeys = new Set();
    const groups = [];

    for (const colour of colourSides) {
        const wantKind = levelKindForColourSide(colour.kind);
        const level = levels.find(
            (entry) => entry.kind === wantKind
                && sameChannelAddress(entry, colour)
                && !usedLevelKeys.has(itemKey(entry))
        ) || null;
        if (level) {
            usedLevelKeys.add(itemKey(level));
        }
        groups.push({ colour, level });
    }

    for (const level of levels) {
        if (usedLevelKeys.has(itemKey(level))) {
            continue;
        }
        groups.push({ colour: null, level });
    }

    return groups;
}

/** Normalize a scene RGB value to a gateway #rrggbb / #wwrrggbb token. */
export function formatRgbCommandValue(value, { rgbw = false, white } = {}) {
    const circuit = rgbw ? 'rgbw' : 'rgb';
    const parsed = parseWrgb(value);
    if (!parsed) {
        return null;
    }
    if (rgbw) {
        const w = white !== undefined ? white : parsed.w;
        return formatWrgb(circuit, parsed.hex, { white: w });
    }
    return formatWrgb(circuit, parsed.hex);
}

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
    const host = item && item.host != null && String(item.host).trim()
        ? `${String(item.host).trim()}|`
        : '';
    return `${host}${item.kind}:${item.addr}:${item.devcode}:${token}`;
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
        ...definitionSlices(items),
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
        ...definitionSlices(nextItems),
    };
}

/** Apply Kelvin edits keyed like levelEditKey for TW colour rows. */
export function applyTwColourEdits(definition, edits) {
    const nextItems = (definition.items || []).map((item) => {
        if (!isTwColourKind(item.kind)) {
            return { ...item };
        }
        const key = itemKey(item);
        if (!Object.prototype.hasOwnProperty.call(edits, key)) {
            return { ...item };
        }
        return { ...item, value: String(edits[key]) };
    });
    return {
        ...definition,
        items: nextItems,
        ...definitionSlices(nextItems),
    };
}

/** Apply RGB / RGBW hex edits keyed like levelEditKey for static colour rows. */
export function applyRgbColourEdits(definition, edits) {
    const nextItems = (definition.items || []).map((item) => {
        if (!isRgbColourKind(item.kind)) {
            return { ...item };
        }
        const key = itemKey(item);
        if (!Object.prototype.hasOwnProperty.call(edits, key)) {
            return { ...item };
        }
        const existing = parseWrgb(item.value);
        const incoming = parseWrgb(edits[key]);
        const rgbw = Boolean(
            (existing && existing.hex.length === 9)
            || (incoming && incoming.hex.length === 9)
        );
        const white = incoming && incoming.hex.length === 9
            ? incoming.w
            : (existing && existing.hex.length === 9 ? existing.w : undefined);
        const next = formatRgbCommandValue(edits[key], { rgbw, white });
        if (!next) {
            return { ...item };
        }
        return { ...item, value: next };
    });
    return {
        ...definition,
        items: nextItems,
        ...definitionSlices(nextItems),
    };
}

export function levelEditKey(item) {
    return itemKey(item);
}

/** Split a combined multi-host definition back into one host’s channel rows. */
export function definitionForHost(definition, host = '') {
    const hostKey = String(host || '').trim();
    const items = Array.isArray(definition && definition.items) ? definition.items : [];
    if (!definition || !definition.multiHost) {
        return {
            ...(definition || {}),
            items: items.map((item) => ({ ...item })),
            ...definitionSlices(items),
        };
    }
    const scoped = items.filter((item) => String(item.host || '').trim() === hostKey);
    return {
        ...(definition || {}),
        host: hostKey,
        items: scoped,
        ...definitionSlices(scoped),
    };
}

export function formatLevelLabel(item) {
    const hostSuffix = item && item.host
        ? ` · ${item.host}`
        : '';
    if (item && item.name) {
        return `${item.name}${hostSuffix}`;
    }
    const token = item && (item.daliId || item.chan);
    return `${item.kind} ${item.addr}/${item.devcode}/${token}${hostSuffix}`;
}

/** Tag every channel row with the NPU host it came from (multi-NPU combined edit). */
export function tagDefinitionHost(definition, host) {
    const hostKey = String(host || '').trim();
    if (!definition) {
        return definition;
    }
    const items = (definition.items || []).map((item) => (
        hostKey ? { ...item, host: hostKey } : { ...item }
    ));
    return {
        ...definition,
        host: hostKey || definition.host || '',
        items,
        ...definitionSlices(items),
    };
}

/** Merge several per-host scene definitions into one combined levels editor model. */
export function mergeHostSceneDefinitions(parts = []) {
    const items = [];
    let fadeMs = null;
    let scene = null;
    const bindings = [];
    parts.forEach((part) => {
        if (!part || !part.definition) {
            return;
        }
        const host = String(part.host || part.definition.host || '').trim();
        const tagged = tagDefinitionHost(part.definition, host);
        if (fadeMs == null && Number.isFinite(tagged.fadeMs)) {
            fadeMs = tagged.fadeMs;
        }
        if (scene == null && tagged.scene != null) {
            scene = tagged.scene;
        }
        (tagged.items || []).forEach((item) => items.push(item));
        if (part.binding) {
            bindings.push(part.binding);
        } else if (host || part.scene != null) {
            bindings.push({
                host,
                area: part.area,
                number: part.scene != null ? part.scene : tagged.scene,
            });
        }
    });
    return {
        scene,
        fadeMs,
        items,
        bindings,
        multiHost: bindings.length > 1,
        ...definitionSlices(items),
    };
}

export { levelToPercent, percentToLevel };

// Demo / offline: invent several channels per room so press-and-hold still
// shows a useful slider list with no NPU. Names follow the demo house rooms.
function chan(addr, number, name) {
    return { kind: 'CHAN', addr, devcode: 12, chan: number, name };
}

const DEMO_ROOM_CHANNELS = {
    // Ground floor — addr 1
    1: [ // Kitchen
        chan(1, 1, 'Kitchen downlights'),
        chan(1, 2, 'Kitchen undercabinet'),
        chan(1, 3, 'Kitchen island pendant'),
        chan(1, 4, 'Kitchen plinth'),
        chan(1, 5, 'Kitchen sink spot'),
    ],
    2: [ // Dining
        chan(1, 6, 'Dining pendant'),
        chan(1, 7, 'Dining coffer'),
        chan(1, 8, 'Dining wall wash'),
        chan(1, 9, 'Dining table spots'),
    ],
    3: [ // Living
        chan(1, 10, 'Living downlights'),
        chan(1, 11, 'Living wall wash'),
        chan(1, 12, 'Living floor lamp'),
        chan(1, 13, 'Living TV backlight'),
        chan(1, 14, 'Living reading light'),
    ],
    4: [ // Hall
        chan(1, 15, 'Hall downlights'),
        chan(1, 16, 'Hall pendant'),
        chan(1, 17, 'Hall picture lights'),
        chan(1, 18, 'Entrance spot'),
    ],
    5: [ // Utility
        chan(1, 19, 'Utility downlight'),
        chan(1, 20, 'Utility task light'),
        chan(1, 21, 'Utility cupboard'),
    ],
    // First floor — addr 2
    6: [ // Master bedroom — DBM TW + brightness pair (same addr/devcode/chan) and an RGB pair.
        chan(2, 1, 'Master downlights'),
        chan(2, 2, 'Master bedside L'),
        chan(2, 3, 'Master bedside R'),
        chan(2, 4, 'Master wardrobe'),
        chan(2, 5, 'Master wall wash'),
        {
            kind: 'CHAN',
            addr: 2,
            devcode: 18,
            chan: 1,
            name: 'Master ambient',
        },
        {
            kind: 'CHANTWCOLR',
            addr: 2,
            devcode: 18,
            chan: 1,
            name: 'Master ambient',
            value: '#2700K',
        },
        {
            kind: 'DMX',
            addr: 3,
            devcode: 15,
            chan: 1,
            name: 'Master coffer',
        },
        {
            kind: 'DMXRGBCOLR',
            addr: 3,
            devcode: 15,
            chan: 1,
            name: 'Master coffer',
            value: '#80FF0000',
        },
    ],
    7: [ // Bathroom
        chan(2, 6, 'Bath downlight'),
        chan(2, 7, 'Bath mirror'),
        chan(2, 8, 'Bath shower'),
        chan(2, 9, 'Bath vanity'),
    ],
    8: [ // Bedroom 2
        chan(2, 10, 'Bedroom 2 downlights'),
        chan(2, 11, 'Bedroom 2 wall light'),
        chan(2, 12, 'Bedroom 2 desk'),
        chan(2, 13, 'Bedroom 2 wardrobe'),
    ],
    9: [ // Bedroom 3
        chan(2, 14, 'Bedroom 3 downlights'),
        chan(2, 15, 'Bedroom 3 wall light'),
        chan(2, 16, 'Bedroom 3 bedside'),
    ],
    10: [ // Landing
        chan(2, 17, 'Landing downlights'),
        chan(2, 18, 'Landing wall wash'),
        chan(2, 19, 'Stair lights'),
        chan(2, 20, 'Landing pendant'),
    ],
};

// Session-only demo edits so Save sticks until reload / Show demo data.
const demoLevelStore = new Map();

function demoLevelForScene(sceneMeta, index, total) {
    const key = sceneMeta && sceneMeta.name ? String(sceneMeta.name).toLowerCase() : '';
    if (key === 'off') {
        return 0;
    }
    if (key === 'night') {
        // First channel low, accents lower still.
        return index === 0 ? 56 : Math.max(16, 48 - (index * 8));
    }
    if (key === 'evening') {
        return index === 0 ? 180 : Math.max(64, 160 - (index * 20));
    }
    if (key === 'day') {
        // Day: mains high, accents a touch lower.
        return index === 0 ? 255 : Math.max(200, 255 - (index * 10));
    }
    // Unknown scenes: stepped brightness across the room channels.
    const step = total <= 1 ? 0 : index / (total - 1);
    return clampLevel(Math.round(220 - (140 * step)));
}

function fallbackDemoChannels(area) {
    const label = area && area.name ? area.name : 'Room';
    return [
        chan(1, 1, `${label} downlights`),
        chan(1, 2, `${label} wall wash`),
        chan(1, 3, `${label} pendant`),
        chan(1, 4, `${label} feature`),
    ];
}

function cloneDefinition(definition) {
    const items = (definition.items || []).map((item) => ({ ...item }));
    return {
        ...definition,
        items,
        ...definitionSlices(items),
        demo: true,
    };
}

export function clearDemoSceneLevels() {
    demoLevelStore.clear();
}

export function saveDemoSceneDefinition(definition) {
    const scene = definition && definition.scene;
    if (!Number.isFinite(scene) || scene < 1) {
        return null;
    }
    const saved = cloneDefinition({ ...definition, scene, demo: true });
    demoLevelStore.set(scene, saved);
    return cloneDefinition(saved);
}

export function demoSceneDefinition(button) {
    const scene = sceneNumber(button);
    if (scene === null) {
        return null;
    }

    const cached = demoLevelStore.get(scene);
    if (cached) {
        return cloneDefinition(cached);
    }

    const meta = findScene(scene);
    const areaNumber = Number((button && button.area) || (meta && meta.area) || 0);
    const area = findArea(areaNumber);
    const channels = DEMO_ROOM_CHANNELS[areaNumber] || fallbackDemoChannels(area);

    const levelChannels = channels.filter((channel) => LEVEL_KINDS.has(channel.kind));
    const colourChannels = channels.filter((channel) => isColourSideKind(channel.kind));
    const items = [
        ...levelChannels.map((channel, index) => ({
            ...channel,
            level: demoLevelForScene(meta, index, levelChannels.length),
        })),
        ...colourChannels.map((channel) => ({
            ...channel,
            value: channel.value
                || (isTwColourKind(channel.kind) ? '#2700K' : '#FF7F00'),
        })),
    ];

    return {
        scene,
        fadeMs: 1000,
        items,
        ...definitionSlices(items),
        demo: true,
    };
}
