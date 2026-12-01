// Vol 3 Info web service — EDIN LEVELS FILE (`GET /info?what=levels`).
// Scene/area catalog for plan editors. Also indexes SCN*RGB* / SCN*TW* rows so
// catalog lights can infer circuit type (names CSV has no type codes).
// Pure parse helpers (no HTTP).
//
// CommonJS on purpose: Electron's main process cannot dynamic-import ESM `.js`
// without package.json "type":"module" (Unexpected token 'export'). Renderer
// never imports this file — only main (`npuInfoService`) and Node tests do.

const LEVELS_FILE_MARKER = '!EDIN LEVELS FILE';

/** Info levels colour / TW scene tokens that imply a fixture circuit type. */
const CIRCUIT_TYPE_TOKENS = Object.freeze({
    SCNCHANRGBCOLR: { family: 'CHAN', circuit: 'rgb' },
    SCNDMXRGBCOLR: { family: 'DMX', circuit: 'rgb' },
    SCNCHANRGBPLAY: { family: 'CHAN', circuit: 'rgb' },
    SCNDMXRGBPLAY: { family: 'DMX', circuit: 'rgb' },
    SCNCHANTWCOLR: { family: 'CHAN', circuit: 'tw' },
    SCNDMXTWCOLR: { family: 'DMX', circuit: 'tw' },
});

function emptyLevelsCatalog() {
    return {
        areas: [],
        scenes: [],
        circuitTypes: [],
        rawLineCount: 0,
    };
}

function parseNumber(value) {
    const text = String(value ?? '').trim();
    if (!/^[+-]?\d+$/.test(text)) {
        return null;
    }
    return Number(text);
}

function splitCsvLine(line) {
    return String(line).split(',');
}

function circuitRank(circuit) {
    const kind = String(circuit || '').trim().toLowerCase();
    if (kind === 'rgbw') {
        return 3;
    }
    if (kind === 'rgb' || kind === 'tw') {
        return 2;
    }
    return 0;
}

/** Stable key for addr/devcode/chan (+ family) lookups. */
function circuitTypeKey({ family, addr, devcode, chan } = {}) {
    const fam = String(family || 'CHAN').trim().toUpperCase() || 'CHAN';
    return `${fam}|${Number(addr)}|${Number(devcode)}|${Number(chan)}`;
}

/**
 * RGB vs RGBW from a levels colour value when present as 8-hex `#wwrrggbb`.
 * Presets / 6-hex / Kelvin stay as plain `rgb` / `tw` from the token.
 */
function refineCircuitFromValue(circuit, value) {
    if (circuit !== 'rgb') {
        return circuit;
    }
    const text = String(value ?? '').trim();
    if (/^#?[0-9A-Fa-f]{8}$/.test(text)) {
        return 'rgbw';
    }
    return 'rgb';
}

function mergeCircuitType(byKey, entry) {
    if (!entry) {
        return;
    }
    const key = circuitTypeKey(entry);
    const previous = byKey.get(key);
    if (!previous || circuitRank(entry.circuit) > circuitRank(previous.circuit)) {
        byKey.set(key, {
            family: entry.family,
            addr: entry.addr,
            devcode: entry.devcode,
            chan: entry.chan,
            circuit: entry.circuit,
        });
    }
}

/**
 * Parse an EDIN LEVELS FILE body (`GET /info?what=levels`).
 *
 * Real NPU exports (confirmed against a live levels.csv) use:
 *   AREA,<AreaNum>,<AreaName>
 *   SCENE,<SceneNum>,<AreaNum>,<SceneName>
 * Marker line may continue after `!EDIN LEVELS FILE` (e.g. " - this must be…").
 *
 * Vol 3 §3.3.2 import docs omit AreaNum on SCENE (`SCENE,<scene-no>,<name>`).
 * We still accept that shorter form by inheriting the most recent AREA number.
 *
 * Colour / TW rows (Vol 3 levels export) look like:
 *   SCNCHANTWCOLR,<scene>,<addr>,<devcode>,<chan>,<value>
 *   SCNCHANRGBCOLR,<scene>,<addr>,<devcode>,<chan>,<#rrggbb|#wwrrggbb|preset>
 * Names CSV has no circuit-type codes — these rows are the offline typing signal.
 *
 * @returns {{
 *   areas: Array<{ number: number, name: string }>,
 *   scenes: Array<{ number: number, name: string, area: number }>,
 *   circuitTypes: Array<{ family: string, addr: number, devcode: number, chan: number, circuit: string }>,
 *   rawLineCount: number,
 * }}
 */
function parseLevelsFile(text) {
    const catalog = emptyLevelsCatalog();
    const lines = String(text ?? '').split(/\r?\n/);
    catalog.rawLineCount = lines.length;

    let sawMarker = false;
    let currentArea = 0;
    const areaByNumber = new Map();
    const sceneByNumber = new Map();
    const circuitByKey = new Map();

    for (const raw of lines) {
        const line = raw.trimEnd();
        if (!line) {
            continue;
        }
        if (!sawMarker) {
            if (line.toUpperCase().startsWith(LEVELS_FILE_MARKER)) {
                sawMarker = true;
                continue;
            }
            // Tolerate exports that omit the marker and start with AREA/SCENE/…
            if (!/^(AREA|SCENE|SCNFADE|SCNCHAN|SCNDALI|SCNDMX)/i.test(line)) {
                continue;
            }
            sawMarker = true;
        }
        if (line.startsWith('!')) {
            continue;
        }

        const parts = splitCsvLine(line);
        const token = String(parts[0] || '').trim().toUpperCase();

        if (token === 'AREA') {
            const number = parseNumber(parts[1]);
            if (number === null) {
                continue;
            }
            const name = parts.slice(2).join(',');
            currentArea = number;
            areaByNumber.set(number, { number, name });
            continue;
        }

        if (token === 'SCENE') {
            const number = parseNumber(parts[1]);
            if (number === null) {
                continue;
            }
            // Export: SCENE,<SceneNum>,<AreaNum>,<SceneName>
            // Import-style fallback: SCENE,<SceneNum>,<SceneName> (inherit last AREA)
            let area = currentArea;
            let nameStart = 2;
            if (parts.length >= 4) {
                const maybeArea = parseNumber(parts[2]);
                if (maybeArea !== null) {
                    area = maybeArea;
                    nameStart = 3;
                }
            }
            const name = parts.slice(nameStart).join(',');
            sceneByNumber.set(number, { number, name, area });
            if (!areaByNumber.has(area) && area >= 0) {
                // Ensure picker areas exist even if AREA lines were filtered out.
                areaByNumber.set(area, { number: area, name: area === 0 ? 'Default' : `Area ${area}` });
            }
            continue;
        }

        const typeMeta = CIRCUIT_TYPE_TOKENS[token];
        if (typeMeta) {
            // SCN*RGB*/TW*,<scene>,<addr>,<devcode>,<chan|zone>,<value>
            const addr = parseNumber(parts[2]);
            const devcode = parseNumber(parts[3]);
            const chan = parseNumber(parts[4]);
            if (addr === null || devcode === null || chan === null) {
                continue;
            }
            mergeCircuitType(circuitByKey, {
                family: typeMeta.family,
                addr,
                devcode,
                chan,
                circuit: refineCircuitFromValue(typeMeta.circuit, parts[5]),
            });
        }
    }

    catalog.areas = [...areaByNumber.values()].sort((a, b) => a.number - b.number);
    catalog.scenes = [...sceneByNumber.values()].sort((a, b) => a.number - b.number);
    catalog.circuitTypes = [...circuitByKey.values()].sort((a, b) => (
        a.family.localeCompare(b.family)
        || a.addr - b.addr
        || a.devcode - b.devcode
        || a.chan - b.chan
    ));
    return catalog;
}

/**
 * Look up an inferred circuit (`dim` when unknown) for a channel address.
 * `light` may be a plan light, dataset, or `{ family, module|addr, deviceId|devcode, channel|chan }`.
 */
function lookupCircuitType(circuitTypes, light) {
    const list = Array.isArray(circuitTypes) ? circuitTypes : [];
    if (!list.length || !light) {
        return 'dim';
    }
    const family = String(
        light.family
        || (String(light.channel || '').toLowerCase().startsWith('dmx') ? 'DMX' : 'CHAN')
    ).toUpperCase();
    const addr = Number(light.addr != null ? light.addr : light.module);
    const devcode = Number(light.devcode != null ? light.devcode : light.deviceId);
    let chan = Number(light.chan);
    if (!Number.isFinite(chan)) {
        const channelText = String(light.channel || '').trim().toLowerCase();
        const dmx = channelText.match(/^dmx(\d+)$/);
        chan = dmx ? Number(dmx[1]) : Number(channelText);
    }
    if (!Number.isFinite(addr) || !Number.isFinite(devcode) || !Number.isFinite(chan)) {
        return 'dim';
    }
    const key = circuitTypeKey({ family, addr, devcode, chan });
    const found = list.find((entry) => circuitTypeKey(entry) === key);
    return found ? found.circuit : 'dim';
}

module.exports = {
    LEVELS_FILE_MARKER,
    CIRCUIT_TYPE_TOKENS,
    emptyLevelsCatalog,
    parseLevelsFile,
    circuitTypeKey,
    lookupCircuitType,
    circuitRank,
};
