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
/** Host key for the live catalog (`''` = primary / unspecified). */
let catalogHostKey = '';
let refreshInFlight = null;
let refreshInFlightHostKey = null;

function cloneArea(area) {
    return { number: area.number, name: area.name };
}

function cloneScene(scene) {
    return { number: scene.number, name: scene.name, area: scene.area };
}

export function getCatalogSource() {
    return catalogSource;
}

export function getSceneCatalogStatus() {
    return { ...catalogStatus, source: catalogSource };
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

/** Demo mode: Day/Evening/Night/Off fake house catalog. */
export function useDemoSceneCatalog() {
    catalogSource = 'demo';
    liveAreas = [];
    liveScenes = [];
    liveCircuitTypes = [];
    catalogStatus = { loaded: true, error: '', at: Date.now() };
}

/**
 * Real project with no Info catalog yet (or after clear).
 * listAreas / listScenes return [] — never the demo house list.
 */
export function useEmptySceneCatalog(error = '') {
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
    const areas = Array.isArray(catalog && catalog.areas) ? catalog.areas : [];
    const scenes = Array.isArray(catalog && catalog.scenes) ? catalog.scenes : [];
    const circuitTypes = Array.isArray(catalog && catalog.circuitTypes) ? catalog.circuitTypes : [];
    liveAreas = areas
        .map((area) => ({
            number: Number(area.number),
            name: String(area.name ?? ''),
        }))
        .filter((area) => Number.isInteger(area.number) && area.number >= 0)
        .map(cloneArea);
    liveScenes = scenes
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
    liveCircuitTypes = circuitTypes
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
    catalogSource = 'live';
    catalogStatus = {
        loaded: Boolean(meta.loaded ?? true),
        error: String(meta.error || ''),
        at: meta.at || Date.now(),
    };
    if (typeof document !== 'undefined') {
        document.dispatchEvent(new CustomEvent('npu-levels-catalog', {
            detail: { source: catalogSource, circuitTypes: listCircuitTypes() },
        }));
    }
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

export async function refreshNpuSceneCatalog(filters = {}) {
    if (!hasHostApi()) {
        useEmptySceneCatalog('Info levels API unavailable.');
        return { ok: false, error: catalogStatus.error, source: catalogSource };
    }
    const hostKey = hostKeyFromFilters(filters);
    const result = await hostApi.fetchNpuInfoLevels(filters);
    if (!result || result.success === false) {
        const error = (result && result.error) || 'Failed to load NPU scene catalog.';
        // Keep a previous live catalog if we already had one; otherwise stay empty.
        if (catalogSource !== 'live') {
            useEmptySceneCatalog(error);
        } else {
            catalogStatus = { ...catalogStatus, error, at: Date.now() };
        }
        return { ok: false, error, source: catalogSource };
    }
    catalogHostKey = hostKey;
    setLiveSceneCatalog(result.data, { loaded: true, error: '', at: Date.now() });
    return { ok: true, error: '', source: catalogSource, catalog: result.data };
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
        return { ok: true, source: 'live' };
    }
    if (refreshInFlight && refreshInFlightHostKey === hostKey) {
        return refreshInFlight;
    }
    refreshInFlightHostKey = hostKey;
    refreshInFlight = refreshNpuSceneCatalog(filters)
        .catch((error) => ({
            ok: false,
            error: error.message || String(error),
            source: catalogSource,
        }))
        .finally(() => {
            refreshInFlight = null;
            refreshInFlightHostKey = null;
        });
    return refreshInFlight;
}
