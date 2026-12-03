import { hasHostApi, hostApi } from './hostApi.js';
// Scene/area catalog for the plan editors.
// Live systems load Area/Scene ids + names from Vol 3 Info (`GET /info?what=levels`).
// Demo/offline keep the fake house catalog (Day/Evening/Night/Off). Real projects never
// invent those names — pickers stay empty until Info supplies a catalog.

const SCENE_TEMPLATES = [
    { key: 'day', name: 'Day' },
    { key: 'evening', name: 'Evening' },
    { key: 'night', name: 'Night' },
    { key: 'off', name: 'Off' },
];

// Area numbers match eDIN+ <area-num> style (decimal). Scene numbers are unique across areas.
const DEMO_AREAS = [
    { number: 1, name: 'Kitchen' },
    { number: 2, name: 'Dining' },
    { number: 3, name: 'Living' },
    { number: 4, name: 'Hall' },
    { number: 5, name: 'Utility' },
    { number: 6, name: 'Master' },
    { number: 7, name: 'Bathroom' },
    { number: 8, name: 'Bedroom 2' },
    { number: 9, name: 'Bedroom 3' },
    { number: 10, name: 'Landing' },
];

function sceneNumberFor(areaNumber, index) {
    return areaNumber * 10 + (index + 1);
}

function scenesForArea(areaNumber) {
    return SCENE_TEMPLATES.map((template, index) => ({
        number: sceneNumberFor(areaNumber, index),
        name: template.name,
        area: areaNumber,
    }));
}

const DEMO_SCENES = DEMO_AREAS.flatMap((area) => scenesForArea(area.number));

/** @type {'demo'|'live'|'empty'} */
let catalogSource = 'demo';
let liveAreas = [];
let liveScenes = [];
/** Inferred circuit types from Info levels SCN*RGB* / SCN*TW* rows (names have no type codes). */
let liveCircuitTypes = [];
let catalogStatus = { loaded: false, error: '', at: 0 };
/** Host key for the active editor catalog (`''` = primary / unspecified). */
let catalogHostKey = '';
/**
 * Per-host Info levels cache so Global can merge every NPU without clobbering
 * the single-host catalog editors bind to.
 * Key: host IP string, or `''` for a primary/unspecified fetch.
 */
const catalogsByHost = new Map();
const refreshInFlightByHost = new Map();

function cloneArea(area) {
    const out = { number: area.number, name: area.name };
    if (area.host != null && String(area.host).trim()) {
        out.host = String(area.host).trim();
    }
    return out;
}

function cloneScene(scene) {
    const out = { number: scene.number, name: scene.name, area: scene.area };
    if (scene.host != null && String(scene.host).trim()) {
        out.host = String(scene.host).trim();
    }
    return out;
}

function cloneCircuitType(entry) {
    return {
        family: String(entry.family || 'CHAN').toUpperCase(),
        addr: Number(entry.addr),
        devcode: Number(entry.devcode),
        chan: Number(entry.chan),
        circuit: String(entry.circuit || 'dim'),
    };
}

function normalizeHostList(hosts) {
    const list = [];
    const seen = new Set();
    (Array.isArray(hosts) ? hosts : []).forEach((value) => {
        const host = String(value || '').trim();
        if (!host || seen.has(host)) {
            return;
        }
        seen.add(host);
        list.push(host);
    });
    return list;
}

function normalizeCatalogPayload(catalog = {}) {
    const areas = (Array.isArray(catalog.areas) ? catalog.areas : [])
        .map((area) => ({
            number: Number(area.number),
            name: String(area.name ?? ''),
        }))
        .filter((area) => Number.isInteger(area.number) && area.number >= 0)
        .map(cloneArea);
    const scenes = (Array.isArray(catalog.scenes) ? catalog.scenes : [])
        .map((scene) => ({
            number: Number(scene.number),
            name: String(scene.name ?? ''),
            area: Number(scene.area),
        }))
        .filter((scene) => (
            Number.isInteger(scene.number)
            && scene.number >= 1
            && Number.isInteger(scene.area)
            && scene.area >= 0
        ))
        .map(cloneScene);
    const circuitTypes = (Array.isArray(catalog.circuitTypes) ? catalog.circuitTypes : [])
        .map(cloneCircuitType)
        .filter((entry) => (
            Number.isInteger(entry.addr)
            && entry.addr >= 1
            && Number.isInteger(entry.devcode)
            && entry.devcode >= 1
            && Number.isInteger(entry.chan)
            && entry.chan >= 1
            && entry.circuit
            && entry.circuit !== 'dim'
        ));
    return { areas, scenes, circuitTypes };
}

function storeHostCatalog(hostKey, catalog, meta = {}) {
    const normalized = normalizeCatalogPayload(catalog);
    const entry = {
        ...normalized,
        loaded: Boolean(meta.loaded ?? true),
        error: String(meta.error || ''),
        at: meta.at || Date.now(),
    };
    catalogsByHost.set(hostKey, entry);
    return entry;
}

function applyEntryToLive(hostKey, entry, meta = {}) {
    liveAreas = entry.areas.map(cloneArea);
    liveScenes = entry.scenes.map(cloneScene);
    liveCircuitTypes = entry.circuitTypes.map(cloneCircuitType);
    catalogSource = 'live';
    catalogHostKey = hostKey;
    catalogStatus = {
        loaded: Boolean(meta.loaded ?? entry.loaded ?? true),
        error: String(meta.error ?? entry.error ?? ''),
        at: meta.at || entry.at || Date.now(),
    };
    if (typeof document !== 'undefined') {
        document.dispatchEvent(new CustomEvent('npu-levels-catalog', {
            detail: { source: catalogSource, circuitTypes: listCircuitTypes() },
        }));
    }
}

function clearHostCatalogCache() {
    catalogsByHost.clear();
    refreshInFlightByHost.clear();
    catalogHostKey = '';
}

export function getCatalogSource() {
    return catalogSource;
}

export function getSceneCatalogStatus() {
    return { ...catalogStatus, source: catalogSource };
}

/** Demo mode: Day/Evening/Night/Off fake house catalog. */
export function useDemoSceneCatalog() {
    clearHostCatalogCache();
    catalogSource = 'demo';
    liveAreas = [];
    liveScenes = [];
    liveCircuitTypes = [];
    catalogStatus = { loaded: true, error: '', at: Date.now() };
}

/**
 * Real project with no Info catalog yet (or after clear).
 * listAreas / listScenes return [] — never the demo house list.
 * Pass `{ clearHostCache: false }` when a single-host fetch fails so other
 * NPUs already cached for Global are preserved.
 */
export function useEmptySceneCatalog(error = '', { clearHostCache = true } = {}) {
    if (clearHostCache) {
        clearHostCatalogCache();
    } else {
        catalogHostKey = '';
    }
    catalogSource = 'empty';
    liveAreas = [];
    liveScenes = [];
    liveCircuitTypes = [];
    catalogStatus = { loaded: false, error: String(error || ''), at: Date.now() };
}

/**
 * Install a live NPU levels catalog. Area/Scene `number` values are the same
 * numeric ids used by !SCNSTATE / scene button dataset.area / dataset.scene.
 * Also keeps SCN*RGB* / SCN*TW* circuit-type hints for catalog lights.
 */
export function setLiveSceneCatalog(catalog, meta = {}) {
    const hostKey = meta.host != null ? String(meta.host).trim() : catalogHostKey;
    const entry = storeHostCatalog(hostKey, catalog || {}, meta);
    applyEntryToLive(hostKey, entry, meta);
    return {
        areas: listAreas(),
        scenes: liveScenes.map(cloneScene),
        circuitTypes: listCircuitTypes(),
    };
}

/** Circuit types inferred from the latest live Info levels export. */
export function listCircuitTypes() {
    return liveCircuitTypes.map(cloneCircuitType);
}

/**
 * Look up dim/tw/rgb/rgbw for a catalog channel from Info levels colour rows.
 * Returns `dim` when unknown (names CSV never carries type codes).
 */
export function lookupLiveCircuitType(light) {
    if (catalogSource !== 'live' || !liveCircuitTypes.length) {
        return 'dim';
    }
    const family = String(
        (light && light.family)
        || (String((light && light.channel) || '').toLowerCase().startsWith('dmx') ? 'DMX' : 'CHAN')
    ).toUpperCase();
    const addr = Number(light && (light.addr != null ? light.addr : light.module));
    const devcode = Number(light && (light.devcode != null ? light.devcode : light.deviceId));
    let chan = Number(light && light.chan);
    if (!Number.isFinite(chan) && light) {
        const channelText = String(light.channel || '').trim().toLowerCase();
        const dmx = channelText.match(/^dmx(\d+)$/);
        chan = dmx ? Number(dmx[1]) : Number(channelText);
    }
    if (!Number.isFinite(addr) || !Number.isFinite(devcode) || !Number.isFinite(chan)) {
        return 'dim';
    }
    const found = liveCircuitTypes.find((entry) => (
        entry.family === family
        && entry.addr === addr
        && entry.devcode === devcode
        && entry.chan === chan
    ));
    return found ? found.circuit : 'dim';
}

export function listAreas() {
    if (catalogSource === 'live') {
        return liveAreas.map(cloneArea);
    }
    if (catalogSource === 'empty') {
        return [];
    }
    return DEMO_AREAS.map(cloneArea);
}

export function listScenesForArea(areaNumber) {
    const area = Number(areaNumber);
    if (!Number.isInteger(area) || area < 0) {
        return [];
    }
    if (catalogSource === 'live') {
        return liveScenes.filter((scene) => scene.area === area).map(cloneScene);
    }
    if (catalogSource === 'empty') {
        return [];
    }
    if (area < 1) {
        return [];
    }
    return DEMO_SCENES.filter((scene) => scene.area === area).map(cloneScene);
}

export function findScene(sceneNumber) {
    const number = Number(sceneNumber);
    if (!Number.isInteger(number)) {
        return null;
    }
    if (catalogSource === 'live') {
        const found = liveScenes.find((scene) => scene.number === number);
        return found ? cloneScene(found) : null;
    }
    if (catalogSource === 'empty') {
        return null;
    }
    const found = DEMO_SCENES.find((scene) => scene.number === number);
    return found ? cloneScene(found) : null;
}

export function findArea(areaNumber) {
    const number = Number(areaNumber);
    if (!Number.isInteger(number)) {
        return null;
    }
    if (catalogSource === 'live') {
        const found = liveAreas.find((area) => area.number === number);
        return found ? cloneArea(found) : null;
    }
    if (catalogSource === 'empty') {
        return null;
    }
    const found = DEMO_AREAS.find((area) => area.number === number);
    return found ? cloneArea(found) : null;
}

/**
 * Refresh live catalog via main-process Info client (`GET /info?what=levels`).
 * Expects hostApi.fetchNpuInfoLevels → { success, data|error }.
 * Demo callers should use useDemoSceneCatalog() instead.
 */
function hostKeyFromFilters(filters = {}) {
    return filters && filters.host != null ? String(filters.host).trim() : '';
}

function cachedHostEntryReady(hostKey) {
    const entry = catalogsByHost.get(hostKey);
    return Boolean(
        entry
        && entry.loaded
        && !entry.error
        && entry.areas.length > 0
    );
}

/**
 * Fetch one host into the per-host cache. Optionally install it as the active
 * editor catalog (`activate: true`, default).
 */
async function fetchHostSceneCatalog(hostKey, filters = {}, { activate = true } = {}) {
    if (!hasHostApi()) {
        if (activate) {
            useEmptySceneCatalog('Info levels API unavailable.');
        }
        return { ok: false, error: 'Info levels API unavailable.', source: catalogSource, host: hostKey };
    }
    const requestFilters = hostKey
        ? { ...(filters || {}), host: hostKey }
        : { ...(filters || {}) };
    if (!hostKey) {
        delete requestFilters.host;
    }
    const result = await hostApi.fetchNpuInfoLevels(requestFilters);
    if (!result || result.success === false) {
        const error = (result && result.error) || 'Failed to load NPU scene catalog.';
        if (activate) {
            // Keep a previous live catalog if we already had one; otherwise stay empty.
            // Do not wipe other hosts already cached for Global.
            if (catalogSource !== 'live') {
                useEmptySceneCatalog(error, { clearHostCache: false });
            } else {
                catalogStatus = { ...catalogStatus, error, at: Date.now() };
            }
        }
        return { ok: false, error, source: catalogSource, host: hostKey };
    }
    const entry = storeHostCatalog(hostKey, result.data, { loaded: true, error: '', at: Date.now() });
    if (activate) {
        applyEntryToLive(hostKey, entry);
    }
    return {
        ok: true,
        error: '',
        source: catalogSource,
        host: hostKey,
        catalog: result.data,
        entry,
    };
}

export async function refreshNpuSceneCatalog(filters = {}) {
    const hostKey = hostKeyFromFilters(filters);
    return fetchHostSceneCatalog(hostKey, filters, { activate: true });
}

/**
 * Ensure a live Info levels catalog is available (or demo).
 * Reuses an already-loaded live catalog; otherwise fetches GET /info?what=levels.
 */
export async function ensureNpuSceneCatalog(filters = {}, { force = false } = {}) {
    if (catalogSource === 'demo') {
        return { ok: true, source: 'demo' };
    }
    const hostKey = hostKeyFromFilters(filters);
    const hostChanged = catalogSource === 'live' && catalogHostKey !== hostKey;
    if (
        !force
        && !hostChanged
        && catalogSource === 'live'
        && catalogStatus.loaded
        && !catalogStatus.error
        && liveAreas.length > 0
    ) {
        return { ok: true, source: 'live', host: hostKey };
    }
    if (!force && cachedHostEntryReady(hostKey)) {
        applyEntryToLive(hostKey, catalogsByHost.get(hostKey));
        return { ok: true, source: 'live', host: hostKey };
    }
    if (refreshInFlightByHost.has(hostKey)) {
        return refreshInFlightByHost.get(hostKey);
    }
    const pending = fetchHostSceneCatalog(hostKey, filters, { activate: true })
        .catch((error) => ({
            ok: false,
            error: error.message || String(error),
            source: catalogSource,
            host: hostKey,
        }))
        .finally(() => {
            refreshInFlightByHost.delete(hostKey);
        });
    refreshInFlightByHost.set(hostKey, pending);
    return pending;
}

/**
 * Ensure Info levels are cached for every configured NPU.
 * Multi-host fetches fill `catalogsByHost` without requiring each response to
 * stay as the active editor catalog; primary (first host) is activated last so
 * floor editors keep a usable single-host view.
 */
export async function ensureAllHostsSceneCatalog(hosts = [], { force = false } = {}) {
    if (catalogSource === 'demo') {
        return { ok: true, source: 'demo', hosts: [], merged: false };
    }
    const list = normalizeHostList(hosts);
    if (list.length <= 1) {
        // Single-NPU / blank: same primary fetch as editors (`{}`), no host chrome.
        const result = await ensureNpuSceneCatalog({}, { force });
        return {
            ...result,
            hosts: list,
            merged: false,
        };
    }

    const results = await Promise.all(list.map(async (host) => {
        if (!force && cachedHostEntryReady(host)) {
            return { ok: true, host, cached: true };
        }
        if (refreshInFlightByHost.has(host)) {
            return refreshInFlightByHost.get(host);
        }
        // Cache-only: do not rotate the active editor catalog through every NPU.
        const pending = fetchHostSceneCatalog(host, { host }, { activate: false })
            .catch((error) => ({
                ok: false,
                error: error.message || String(error),
                host,
            }))
            .finally(() => {
                refreshInFlightByHost.delete(host);
            });
        refreshInFlightByHost.set(host, pending);
        return pending;
    }));

    const primary = list[0];
    const firstCached = list.find((host) => {
        const entry = catalogsByHost.get(host);
        return entry && Array.isArray(entry.areas) && entry.areas.length > 0;
    });
    if (firstCached) {
        // Prefer primary when it has areas; otherwise activate the first host that answered.
        const activateHost = (
            catalogsByHost.get(primary)
            && catalogsByHost.get(primary).areas
            && catalogsByHost.get(primary).areas.length
        ) ? primary : firstCached;
        applyEntryToLive(activateHost, catalogsByHost.get(activateHost));
    } else if (catalogSource !== 'live') {
        const firstError = results.find((result) => result && result.error);
        useEmptySceneCatalog(
            (firstError && firstError.error) || 'Failed to load NPU scene catalogs.',
            { clearHostCache: false }
        );
    }

    const ok = results.some((result) => result && result.ok)
        || list.some((host) => {
            const entry = catalogsByHost.get(host);
            return entry && Array.isArray(entry.areas) && entry.areas.length > 0;
        });
    const errors = results
        .filter((result) => result && !result.ok && result.error)
        .map((result) => `${result.host}: ${result.error}`);
    return {
        ok,
        source: catalogSource,
        hosts: list,
        merged: true,
        error: errors.length ? errors.join('; ') : '',
        results,
    };
}

/**
 * Areas for the Global floor: one tile per area per host when multi-NPU.
 * Single-NPU / demo keep the untagged listAreas() shape (no host chrome).
 */
export function listGlobalAreas(hosts = []) {
    const list = normalizeHostList(hosts);
    if (catalogSource === 'demo' || list.length <= 1) {
        const host = list[0] || '';
        return listAreas().map((area) => {
            const cloned = cloneArea(area);
            if (list.length > 1 && host) {
                cloned.host = host;
            }
            return cloned;
        });
    }

    const areas = [];
    list.forEach((host) => {
        const entry = catalogsByHost.get(host);
        if (!entry || !entry.areas) {
            return;
        }
        entry.areas.forEach((area) => {
            areas.push({ ...cloneArea(area), host });
        });
    });
    return areas;
}

/** Scenes for a Global area tile; `host` required when catalogs were merged. */
export function listGlobalScenesForArea(areaNumber, host = '', hosts = []) {
    const list = normalizeHostList(hosts);
    const area = Number(areaNumber);
    if (!Number.isInteger(area) || area < 0) {
        return [];
    }
    if (catalogSource === 'demo' || list.length <= 1) {
        return listScenesForArea(area).map((scene) => {
            const cloned = cloneScene(scene);
            if (list.length > 1 && (host || list[0])) {
                cloned.host = host || list[0];
            }
            return cloned;
        });
    }
    const hostKey = String(host || '').trim();
    if (!hostKey) {
        return [];
    }
    const entry = catalogsByHost.get(hostKey);
    if (!entry) {
        return [];
    }
    return entry.scenes
        .filter((scene) => scene.area === area)
        .map((scene) => ({ ...cloneScene(scene), host: hostKey }));
}

export function findGlobalArea(areaNumber, host = '', hosts = []) {
    const wantHost = String(host || '').trim();
    return listGlobalAreas(hosts).find((area) => (
        Number(area.number) === Number(areaNumber)
        && String(area.host || '') === wantHost
    )) || null;
}
