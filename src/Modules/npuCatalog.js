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
    { number: 6, name: 'Master bedroom' },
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
let catalogStatus = { loaded: false, error: '', at: 0 };
let refreshInFlight = null;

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

/** Demo mode: Day/Evening/Night/Off fake house catalog. */
export function useDemoSceneCatalog() {
    catalogSource = 'demo';
    liveAreas = [];
    liveScenes = [];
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
    catalogStatus = { loaded: false, error: String(error || ''), at: Date.now() };
}

/**
 * Install a live NPU levels catalog. Area/Scene `number` values are the same
 * numeric ids used by !SCNSTATE / scene button dataset.area / dataset.scene.
 */
export function setLiveSceneCatalog(catalog, meta = {}) {
    const areas = Array.isArray(catalog && catalog.areas) ? catalog.areas : [];
    const scenes = Array.isArray(catalog && catalog.scenes) ? catalog.scenes : [];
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
    catalogSource = 'live';
    catalogStatus = {
        loaded: Boolean(meta.loaded ?? true),
        error: String(meta.error || ''),
        at: meta.at || Date.now(),
    };
    return { areas: listAreas(), scenes: liveScenes.map(cloneScene) };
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
 * Expects window.myAPI.fetchNpuInfoLevels → { success, data|error }.
 * Demo callers should use useDemoSceneCatalog() instead.
 */
export async function refreshNpuSceneCatalog(filters = {}) {
    if (typeof window === 'undefined' || !window.myAPI || !window.myAPI.fetchNpuInfoLevels) {
        useEmptySceneCatalog('Info levels API unavailable.');
        return { ok: false, error: catalogStatus.error, source: catalogSource };
    }
    const result = await window.myAPI.fetchNpuInfoLevels(filters);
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
    if (
        !force
        && catalogSource === 'live'
        && catalogStatus.loaded
        && !catalogStatus.error
        && liveAreas.length > 0
    ) {
        return { ok: true, source: 'live' };
    }
    if (refreshInFlight) {
        return refreshInFlight;
    }
    refreshInFlight = refreshNpuSceneCatalog(filters)
        .catch((error) => ({
            ok: false,
            error: error.message || String(error),
            source: catalogSource,
        }))
        .finally(() => {
            refreshInFlight = null;
        });
    return refreshInFlight;
}
