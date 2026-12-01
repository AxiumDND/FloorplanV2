// Vol 3 Info web service — EDIN NAMES FILE (`GET /info?what=names`).
// Stable catalog API for light edit / DIN-INT / DALI channel picks.
// Parse + list helpers are pure (no HTTP). Main process fetches; renderer caches.
//
// Main-process Info client must NOT dynamic-import this ESM file (Electron:
// Unexpected token 'export'). Parsing for main lives in Scripts/npuInfoNamesParse.js —
// keep parseNamesFile here in sync with that CJS copy.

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
    return cachedCatalog;
}

export function clearCachedCatalog() {
    cachedCatalog = emptyCatalog();
    cacheStatus = { loaded: false, error: '', at: 0 };
    return cachedCatalog;
}

/** Convenience: listCircuits against the in-memory cache. */
export function listCachedCircuits(filters = {}) {
    return listCircuits(cachedCatalog, filters);
}

/**
 * Refresh cache via the main-process Info client (no second HTTP stack).
 * Expects window.myAPI.fetchNpuInfoNames → { success, data|error }.
 */
export async function refreshNpuCircuitCatalog(filters = {}) {
    if (typeof window === 'undefined' || !window.myAPI || !window.myAPI.fetchNpuInfoNames) {
        clearCachedCatalog();
        cacheStatus = { loaded: false, error: 'Info names API unavailable.', at: Date.now() };
        return { ok: false, catalog: cachedCatalog, error: cacheStatus.error };
    }
    const result = await window.myAPI.fetchNpuInfoNames(filters);
    if (!result || result.success === false) {
        const error = (result && result.error) || 'Failed to load NPU names.';
        cacheStatus = { loaded: false, error, at: Date.now() };
        return { ok: false, catalog: cachedCatalog, error };
    }
    setCachedCatalog(result.data, { loaded: true, error: '', at: Date.now() });
    return { ok: true, catalog: cachedCatalog, error: '' };
}

export { emptyCatalog };
