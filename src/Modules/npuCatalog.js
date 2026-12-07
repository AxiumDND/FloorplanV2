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
        // Alias '' → primary IP so host-scoped Scenes labels/popovers (dataset.host
        // set to the only NPU IP) hit the same cache as unscoped editor fetches.
        const primary = list[0] || '';
        if (primary && catalogsByHost.has('') && !catalogsByHost.has(primary)) {
            catalogsByHost.set(primary, catalogsByHost.get(''));
        }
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

/** Case-insensitive catalog name key for Global merge (trimmed). */
export function catalogNameKey(name) {
    return String(name || '').trim().toLowerCase();
}

function areaMergeKey(area, host = '') {
    const named = catalogNameKey(area && area.name);
    if (named) {
        return named;
    }
    // Blank names must not collapse across NPUs.
    return `area:${String(host || '').trim() || 'local'}:${Number(area && area.number)}`;
}

function sceneMergeKey(scene, host = '') {
    const named = catalogNameKey(scene && scene.name);
    if (named) {
        return named;
    }
    return `scene:${String(host || '').trim() || 'local'}:${Number(scene && scene.number)}`;
}

/**
 * Areas for the Global floor.
 * Multi-NPU: merge by area name (one tile per shared name) with `bindings`
 * listing each host’s area number. Single-NPU / demo: one binding, no chrome.
 */
export function listGlobalAreas(hosts = []) {
    const list = normalizeHostList(hosts);
    if (catalogSource === 'demo' || list.length <= 1) {
        const host = list[0] || '';
        return listAreas().map((area) => {
            const cloned = cloneArea(area);
            const key = areaMergeKey(area, host);
            return {
                ...cloned,
                key,
                bindings: [{ host, number: area.number }],
            };
        });
    }

    const byKey = new Map();
    list.forEach((host) => {
        const entry = catalogsByHost.get(host);
        if (!entry || !entry.areas) {
            return;
        }
        entry.areas.forEach((area) => {
            const key = areaMergeKey(area, host);
            if (!byKey.has(key)) {
                byKey.set(key, {
                    number: area.number,
                    name: area.name || `Area ${area.number}`,
                    key,
                    bindings: [],
                });
            }
            byKey.get(key).bindings.push({ host, number: area.number });
        });
    });
    return [...byKey.values()];
}

/**
 * Scenes for a Global area tile.
 * `areaRef` is a merged area from listGlobalAreas (preferred) or a legacy
 * area number (+ optional host) for single-NPU callers.
 * Multi-NPU: merge by scene name within the area’s bindings.
 */
export function listGlobalScenesForArea(areaRef, hostOrHosts = '', hostsMaybe) {
    let hosts = [];
    let area = null;
    let legacyHost = '';

    if (areaRef && typeof areaRef === 'object' && Array.isArray(areaRef.bindings)) {
        area = areaRef;
        hosts = normalizeHostList(hostOrHosts);
    } else {
        // Legacy: (areaNumber, host, hosts)
        hosts = normalizeHostList(hostsMaybe != null ? hostsMaybe : hostOrHosts);
        legacyHost = hostsMaybe != null ? String(hostOrHosts || '').trim() : '';
        const number = Number(areaRef);
        if (!Number.isInteger(number) || number < 0) {
            return [];
        }
        if (catalogSource === 'demo' || hosts.length <= 1) {
            const host = hosts[0] || '';
            return listScenesForArea(number).map((scene) => ({
                ...cloneScene(scene),
                key: sceneMergeKey(scene, host),
                bindings: [{ host, area: number, number: scene.number }],
            }));
        }
        area = findGlobalArea(number, legacyHost, hosts)
            || listGlobalAreas(hosts).find((entry) => (
                entry.bindings.some((binding) => (
                    Number(binding.number) === number
                    && (!legacyHost || binding.host === legacyHost)
                ))
            ));
        if (!area) {
            return [];
        }
    }

    if (catalogSource === 'demo' || hosts.length <= 1) {
        const number = Number(area.number);
        const host = (area.bindings && area.bindings[0] && area.bindings[0].host) || hosts[0] || '';
        return listScenesForArea(number).map((scene) => ({
            ...cloneScene(scene),
            key: sceneMergeKey(scene, host),
            bindings: [{ host, area: number, number: scene.number }],
        }));
    }

    const byKey = new Map();
    (area.bindings || []).forEach((binding) => {
        // Empty binding host = inherit primary (same as plan-object host '').
        // Multi-NPU caches are keyed by IP — never catalogsByHost.get('').
        const hostKey = String(binding.host || '').trim() || hosts[0] || '';
        const areaNumber = Number(binding.number);
        // Only alias '' ↔ primary IP (same catalog), never cross-NPU.
        const entry = catalogsByHost.get(hostKey)
            || ((hostKey === (hosts[0] || '') || catalogsByHost.size === 1)
                ? catalogsByHost.get('')
                : null)
            || null;
        if (!entry || !Number.isInteger(areaNumber)) {
            return;
        }
        entry.scenes
            .filter((scene) => scene.area === areaNumber)
            .forEach((scene) => {
                const key = sceneMergeKey(scene, hostKey);
                if (!byKey.has(key)) {
                    byKey.set(key, {
                        number: scene.number,
                        name: scene.name || `Scene ${scene.number}`,
                        area: areaNumber,
                        key,
                        bindings: [],
                    });
                }
                byKey.get(key).bindings.push({
                    host: hostKey,
                    area: areaNumber,
                    number: scene.number,
                });
            });
    });
    return [...byKey.values()];
}

export function findGlobalArea(areaKeyOrNumber, host = '', hosts = []) {
    const list = listGlobalAreas(hosts);
    const wantHost = String(host || '').trim();
    let found = null;
    if (typeof areaKeyOrNumber === 'string' && areaKeyOrNumber !== '' && !/^\d+$/.test(areaKeyOrNumber)) {
        found = list.find((area) => area.key === areaKeyOrNumber) || null;
    } else {
        const number = Number(areaKeyOrNumber);
        found = list.find((area) => {
            if (wantHost) {
                return area.bindings.some((binding) => (
                    Number(binding.number) === number && binding.host === wantHost
                ));
            }
            return Number(area.number) === number || area.key === String(areaKeyOrNumber);
        }) || null;
    }
    if (!found || !wantHost) {
        return found;
    }
    // Host-bound callers (floor Scenes buttons) must keep that NPU’s area number —
    // Global name-merge otherwise surfaces the first/primary binding’s number.
    const binding = (found.bindings || []).find(
        (entry) => String(entry.host || '').trim() === wantHost
    );
    if (!binding) {
        return null;
    }
    return {
        ...found,
        number: Number(binding.number),
    };
}

/** Look up area/scene display names for a numeric id on one host (or active catalog). */
export function lookupAreaSceneNames(areaNumber, sceneNumber, host = '') {
    const hostKey = String(host || '').trim();
    let entry = null;
    if (hostKey && catalogsByHost.has(hostKey)) {
        entry = catalogsByHost.get(hostKey);
    } else if (hostKey && catalogsByHost.has('')) {
        // Single-NPU path stores under ''; Scenes may pass the primary IP.
        // Only reuse '' when it is the only (or primary-aliased) cache — never
        // a secondary NPU miss falling through to primary names.
        const onlyUnscoped = catalogsByHost.size === 1;
        const primaryAlias = [...catalogsByHost.keys()].every(
            (key) => key === '' || key === hostKey
        );
        if (onlyUnscoped || primaryAlias) {
            entry = catalogsByHost.get('');
        }
    } else if (!hostKey) {
        entry = {
            areas: catalogSource === 'live' ? liveAreas : [],
            scenes: catalogSource === 'live' ? liveScenes : [],
        };
    }
    if (catalogSource === 'demo' && !hostKey) {
        const area = DEMO_AREAS.find((item) => item.number === Number(areaNumber));
        const scene = DEMO_SCENES.find((item) => item.number === Number(sceneNumber));
        return {
            areaName: area ? area.name : '',
            sceneName: scene ? scene.name : '',
        };
    }
    if (!entry) {
        return { areaName: '', sceneName: '' };
    }
    const area = (entry.areas || []).find((item) => item.number === Number(areaNumber));
    const scene = (entry.scenes || []).find((item) => item.number === Number(sceneNumber));
    return {
        areaName: area ? area.name : '',
        sceneName: scene ? scene.name : '',
    };
}

/**
 * Find every host binding for an area name + scene name pair (Global / multi save).
 * Blank names do not cross-match.
 */
export function findSceneBindingsByNames(areaName, sceneName, hosts = []) {
    const areaKey = catalogNameKey(areaName);
    const sceneKey = catalogNameKey(sceneName);
    if (!areaKey || !sceneKey) {
        return [];
    }
    const list = normalizeHostList(hosts);
    const bindings = [];
    const searchHosts = list.length ? list : [...catalogsByHost.keys()];
    searchHosts.forEach((host) => {
        const entry = catalogsByHost.get(host);
        if (!entry) {
            return;
        }
        const areas = entry.areas.filter((area) => catalogNameKey(area.name) === areaKey);
        areas.forEach((area) => {
            entry.scenes
                .filter((scene) => (
                    scene.area === area.number
                    && catalogNameKey(scene.name) === sceneKey
                ))
                .forEach((scene) => {
                    bindings.push({
                        host,
                        area: area.number,
                        number: scene.number,
                    });
                });
        });
    });
    return bindings;
}
