import { hasHostApi, hostApi } from './hostApi.js';
import { isNonOutputDeviceCode } from './deviceCodes.js';
// Vol 3 Info web service — EDIN NAMES FILE (`GET /info?what=names`).
// Stable catalog API for light edit / DIN-INT / DALI channel picks.
// Parse + list helpers are pure (no HTTP). Main process fetches; renderer caches.
//
// Main-process Info client must NOT dynamic-import this ESM file (Electron:
// Unexpected token 'export'). Parsing for main lives in Scripts/npuInfoNamesParse.js —
// keep parseNamesFile here in sync with that CJS copy.
// Renderer helpers below are shared by Electron and Capacitor (same Modules bundle).

export const NAMES_FILE_MARKER = '!EDIN NAMES FILE';

const OUTPUT_FAMILIES = new Set(['CHAN', 'DALI', 'DMX']);

function emptyCatalog() {
    return {
        projectName: '',
        projectVersion: '',
        projectOwner: '',
        areas: [],
        plates: [],
        modules: [],
        circuits: [],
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

/**
 * Parse an EDIN NAMES FILE body (Vol 3 §3.3.1).
 * Export GET responses use the same item tokens as the documented import format.
 *
 * @returns {{
 *   projectName: string,
 *   projectVersion: string,
 *   projectOwner: string,
 *   areas: Array<{ number: number, name: string }>,
 *   plates: Array<{ addr: number, devcode: number, area: number, name: string }>,
 *   modules: Array<{ addr: number, devcode: number, area: number, name: string }>,
 *   circuits: Array<{
 *     family: 'CHAN'|'DALI'|'DMX',
 *     addr: number,
 *     devcode: number,
 *     chan: number,
 *     area: number,
 *     name: string,
 *   }>,
 *   rawLineCount: number,
 * }}
 */
export function parseNamesFile(text) {
    const catalog = emptyCatalog();
    const lines = String(text ?? '').split(/\r?\n/);
    catalog.rawLineCount = lines.length;

    let sawMarker = false;
    for (const raw of lines) {
        const line = raw.trimEnd();
        if (!line) {
            continue;
        }
        if (!sawMarker) {
            if (line.toUpperCase().startsWith(NAMES_FILE_MARKER)) {
                sawMarker = true;
            }
            // Tolerate exports that omit the marker and start with AREA/MODULE/…
            if (!sawMarker && !/^(AREA|PLATE|MODULE|CHAN|DALI|DMX|PROJECT)/i.test(line)) {
                continue;
            }
            sawMarker = true;
            if (line.toUpperCase().startsWith(NAMES_FILE_MARKER)) {
                continue;
            }
        }
        if (line.startsWith('!')) {
            continue;
        }

        const parts = splitCsvLine(line);
        const token = String(parts[0] || '').trim().toUpperCase();
        if (token === 'PROJECTNAME') {
            catalog.projectName = parts.slice(1).join(',');
            continue;
        }
        if (token === 'PROJECTVERSION') {
            catalog.projectVersion = parts.slice(1).join(',');
            continue;
        }
        if (token === 'PROJECTOWNER') {
            catalog.projectOwner = parts.slice(1).join(',');
            continue;
        }
        if (token === 'AREA') {
            const number = parseNumber(parts[1]);
            if (number === null) {
                continue;
            }
            catalog.areas.push({ number, name: parts.slice(2).join(',') });
            continue;
        }
        if (token === 'PLATE' || token === 'MODULE') {
            const addr = parseNumber(parts[1]);
            const devcode = parseNumber(parts[2]);
            const area = parseNumber(parts[3]);
            if (addr === null || devcode === null || area === null) {
                continue;
            }
            const entry = { addr, devcode, area, name: parts.slice(4).join(',') };
            if (token === 'PLATE') {
                catalog.plates.push(entry);
            } else {
                catalog.modules.push(entry);
            }
            continue;
        }
        if (OUTPUT_FAMILIES.has(token)) {
            const addr = parseNumber(parts[1]);
            const devcode = parseNumber(parts[2]);
            const chan = parseNumber(parts[3]);
            const area = parseNumber(parts[4]);
            if (addr === null || devcode === null || chan === null || area === null) {
                continue;
            }
            catalog.circuits.push({
                family: token,
                addr,
                devcode,
                chan,
                area,
                name: parts.slice(5).join(','),
            });
        }
    }

    return catalog;
}

/**
 * Filter circuits from a parsed catalog.
 * @param {ReturnType<typeof parseNamesFile>} catalog
 * @param {{ deviceCode?: number|string, addr?: number|string, family?: string }} [filters]
 */
export function listCircuits(catalog, filters = {}) {
    const circuits = (catalog && catalog.circuits) || [];
    const deviceCode = filters.deviceCode != null && filters.deviceCode !== ''
        ? parseNumber(filters.deviceCode)
        : null;
    const addr = filters.addr != null && filters.addr !== ''
        ? parseNumber(filters.addr)
        : null;
    const family = filters.family
        ? String(filters.family).trim().toUpperCase()
        : null;

    return circuits.filter((circuit) => {
        if (deviceCode !== null && circuit.devcode !== deviceCode) {
            return false;
        }
        if (addr !== null && circuit.addr !== addr) {
            return false;
        }
        if (family && circuit.family !== family) {
            return false;
        }
        return true;
    }).map((circuit) => ({ ...circuit }));
}

/** Persistable light.channel value: plain digits (CHAN), daliN, or dmxN. */
export function circuitChannelValue(circuit) {
    if (!circuit || !circuit.family) {
        return '';
    }
    if (circuit.family === 'DALI') {
        return `dali${circuit.chan}`;
    }
    if (circuit.family === 'DMX') {
        return `dmx${circuit.chan}`;
    }
    return String(circuit.chan);
}

export function circuitOptionLabel(circuit, areaName = '') {
    if (!circuit) {
        return '';
    }
    const named = String(circuit.name || '').trim();
    const base = named
        || (circuit.family === 'DALI'
            ? `DALI channel ${circuit.chan}`
            : circuit.family === 'DMX'
                ? `Extra DMX zone ${circuit.chan}`
                : `Channel ${circuit.chan}`);
    const area = String(areaName || '').trim();
    return area ? `${base} (${area})` : base;
}

/**
 * Map circuits to edit-dropdown options ({ value, label, …circuit }).
 * @param {Array} circuits
 * @param {Array<{ number: number, name: string }>} [areas]
 */
export function circuitsToChannelOptions(circuits, areas = []) {
    const areaName = new Map((areas || []).map((area) => [area.number, area.name]));
    return (circuits || []).map((circuit) => ({
        value: circuitChannelValue(circuit),
        label: circuitOptionLabel(circuit, areaName.get(circuit.area) || ''),
        family: circuit.family,
        addr: circuit.addr,
        devcode: circuit.devcode,
        chan: circuit.chan,
        area: circuit.area,
        name: circuit.name,
    }));
}

// --- Renderer / shared cache (single HTTP client ownership via main IPC) ---

let cachedCatalog = emptyCatalog();
let cacheStatus = { loaded: false, error: '', at: 0 };
/** Host key for the cached names catalog (`''` = primary / unspecified). */
let namesCatalogHostKey = '';

export function getCachedCatalog() {
    return cachedCatalog;
}

export function getCatalogCacheStatus() {
    return { ...cacheStatus };
}

export function setCachedCatalog(catalog, meta = {}) {
    cachedCatalog = catalog && Array.isArray(catalog.circuits) ? catalog : emptyCatalog();
    cacheStatus = {
        loaded: Boolean(meta.loaded ?? true),
        error: String(meta.error || ''),
        at: meta.at || Date.now(),
    };
    if (meta.hostKey != null) {
        namesCatalogHostKey = String(meta.hostKey || '');
    }
    return cachedCatalog;
}

export function clearCachedCatalog() {
    cachedCatalog = emptyCatalog();
    cacheStatus = { loaded: false, error: '', at: 0 };
    namesCatalogHostKey = '';
    return cachedCatalog;
}

export function getNamesCatalogHostKey() {
    return namesCatalogHostKey;
}

/** Convenience: listCircuits against the in-memory cache. */
export function listCachedCircuits(filters = {}) {
    return listCircuits(cachedCatalog, filters);
}

/**
 * Modules from a parsed names catalog (Vol 3 MODULE rows).
 * @param {ReturnType<typeof parseNamesFile>} catalog
 */
export function listModules(catalog) {
    return ((catalog && catalog.modules) || []).map((module) => ({ ...module }));
}

/**
 * Lighting MODULE rows that have at least one CHAN / DALI / DMX circuit.
 * Excludes plate/sensor/splitter device codes and modules with no light outputs
 * (contact inputs, sensors listed as MODULE, etc.). PLATE rows are never included.
 * @param {ReturnType<typeof parseNamesFile>} catalog
 */
export function listLightingModules(catalog) {
    const modules = (catalog && catalog.modules) || [];
    const circuits = (catalog && catalog.circuits) || [];
    const withOutputs = new Set();
    for (const circuit of circuits) {
        if (!circuit || circuit.addr == null || circuit.devcode == null) {
            continue;
        }
        withOutputs.add(`${circuit.addr}|${circuit.devcode}`);
    }
    return modules
        .filter((module) => {
            if (!module || isNonOutputDeviceCode(module.devcode)) {
                return false;
            }
            return withOutputs.has(`${module.addr}|${module.devcode}`);
        })
        .map((module) => ({ ...module }));
}

/** Convenience: listModules against the in-memory cache. */
export function listCachedModules() {
    return listModules(cachedCatalog);
}

/** Convenience: listLightingModules against the in-memory cache (light Address picker). */
export function listCachedLightingModules() {
    return listLightingModules(cachedCatalog);
}

/**
 * Wall plates from a parsed names catalog (Vol 3 PLATE rows).
 * @param {ReturnType<typeof parseNamesFile>} catalog
 */
export function listPlates(catalog) {
    return ((catalog && catalog.plates) || []).map((plate) => ({ ...plate }));
}

/** Convenience: listPlates against the in-memory cache. */
export function listCachedPlates() {
    return listPlates(cachedCatalog);
}

/**
 * Stable select value for a MODULE row (`addr|devcode`).
 * @param {{ addr?: number|string, devcode?: number|string }} module
 */
export function moduleSelectValue(module) {
    if (!module || module.addr == null || module.devcode == null) {
        return '';
    }
    const addr = Number(module.addr);
    const devcode = Number(module.devcode);
    if (!Number.isInteger(addr) || !Number.isInteger(devcode)) {
        return '';
    }
    return `${addr}|${devcode}`;
}

/**
 * Parse a module select value back to addr + device code.
 * @param {string} value
 * @returns {{ addr: number, devcode: number }|null}
 */
export function parseModuleSelectValue(value) {
    const text = String(value ?? '').trim();
    const match = /^(\d+)\|(\d+)$/.exec(text);
    if (!match) {
        return null;
    }
    return { addr: Number(match[1]), devcode: Number(match[2]) };
}

/** Demo house names catalog — modules/circuits aligned with bundled demo lights. */
export const DEMO_NAMES_FILE = `!EDIN NAMES FILE
PROJECTNAME,Demo House
AREA,1,Kitchen
AREA,2,Dining
AREA,3,Living
AREA,4,Hall
AREA,5,Utility
AREA,6,Master
AREA,7,Bath
AREA,8,Bedroom 2
AREA,9,Bedroom 3
AREA,10,Landing
PLATE,10,2,4,Hall plate
PLATE,11,2,6,Master bedside plate
PLATE,12,2,1,Kitchen plate
PLATE,13,2,10,Landing plate
MODULE,1,12,1,Ground floor dimmer
MODULE,2,12,6,First floor dimmer
MODULE,3,15,6,Master colour IO
MODULE,4,18,6,Master DBM TW
CHAN,1,12,1,1,Kitchen downlights
CHAN,1,12,2,1,Kitchen undercabinet
CHAN,1,12,3,2,Dining pendant
CHAN,1,12,4,2,Dining coffer
CHAN,1,12,5,3,Living downlights
CHAN,1,12,6,3,Living wall wash
CHAN,1,12,7,4,Hall downlights
CHAN,1,12,8,4,Hall pendant
CHAN,1,12,9,5,Utility downlight
CHAN,1,12,10,5,Utility task light
CHAN,2,12,1,6,Master downlights
CHAN,2,12,2,6,Master bedside
CHAN,2,12,3,7,Bath downlight
CHAN,2,12,4,7,Bath mirror
CHAN,2,12,5,8,Bedroom 2 downlights
CHAN,2,12,6,8,Bedroom 2 wall light
CHAN,2,12,7,9,Bedroom 3 downlights
CHAN,2,12,8,9,Bedroom 3 wall light
CHAN,2,12,9,10,Landing downlights
CHAN,2,12,10,10,Landing wall wash
DMX,3,15,1,6,Master coffer
CHAN,4,18,1,6,Master ambient TW
`;

/** Install the offline demo names catalog (no NPU fetch). */
export function useDemoNamesCatalog() {
    return setCachedCatalog(parseNamesFile(DEMO_NAMES_FILE), {
        loaded: true,
        error: '',
        at: Date.now(),
    });
}

/**
 * Refresh cache via the main-process Info client (no second HTTP stack).
 * Expects hostApi.fetchNpuInfoNames → { success, data|error }.
 */
export async function refreshNpuCircuitCatalog(filters = {}) {
    if (!hasHostApi()) {
        clearCachedCatalog();
        cacheStatus = { loaded: false, error: 'Info names API unavailable.', at: Date.now() };
        return { ok: false, catalog: cachedCatalog, error: cacheStatus.error };
    }
    const hostKey = filters && filters.host != null ? String(filters.host).trim() : '';
    const result = await hostApi.fetchNpuInfoNames(filters);
    if (!result || result.success === false) {
        const error = (result && result.error) || 'Failed to load NPU names.';
        cacheStatus = { loaded: false, error, at: Date.now() };
        return { ok: false, catalog: cachedCatalog, error };
    }
    setCachedCatalog(result.data, { loaded: true, error: '', at: Date.now(), hostKey });
    return { ok: true, catalog: cachedCatalog, error: '' };
}

export { emptyCatalog };
