// Global floor: area tiles → scenes for that area → $SCNRECALL.
// Catalog comes from NPU Info levels when live; demo falls back to the fake house list.
// Multi-NPU: merge Area/Scene Info from every connection.hosts entry and recall on that host.

import {
    ensureAllHostsSceneCatalog,
    findGlobalArea,
    getCatalogSource,
    getSceneCatalogStatus,
    listGlobalAreas,
    listGlobalScenesForArea,
} from './npuCatalog.js';
import { activateCommand } from './sceneButton.js';
import { activateDemoScene, getDemoActiveScene } from './demoSceneSync.js';
import { hasHostApi, hostApi } from './hostApi.js';
import {
    getCachedNpuConnection,
    sendOptionsForObjectHost,
} from './settingsManagement.js';
import './npuHostBinding.js';

const hostBinding = globalThis.ModeFloorplanNpuHostBinding;

const GLOBAL_PANE_ID = 'floor-pane-global';
const GLOBAL_FLOOR_KEY = 'global';

/** @type {number|null} */
let selectedArea = null;
/** Host IP for the selected Global area when multi-NPU; empty otherwise. */
let selectedHost = '';
let activeSceneNumber = null;
let activeSceneHost = '';
let demoSceneListenerBound = false;

function isDemoMode() {
    return typeof document !== 'undefined' && document.body?.dataset?.demoMode === 'true';
}

function configuredHosts() {
    return getCachedNpuConnection().hosts || [];
}

function isMultiHost() {
    return hostBinding.shouldShowHostPicker(configuredHosts());
}

function ensureDemoSceneListener() {
    if (
        demoSceneListenerBound
        || typeof document === 'undefined'
        || typeof document.addEventListener !== 'function'
    ) {
        return;
    }
    document.addEventListener('demo-scene-activated', (event) => {
        const detail = event.detail || {};
        if (detail.scene == null) {
            return;
        }
        activeSceneNumber = Number(detail.scene);
        activeSceneHost = '';
        const pane = document.getElementById(GLOBAL_PANE_ID);
        if (!pane || selectedArea == null) {
            return;
        }
        if (detail.area != null && Number(detail.area) !== Number(selectedArea)) {
            return;
        }
        pane.querySelectorAll('.global-floor-scene-tile').forEach((node) => {
            node.classList.toggle('active', Number(node.dataset.scene) === activeSceneNumber);
        });
    });
    demoSceneListenerBound = true;
}

export function globalFloorKey() {
    return GLOBAL_FLOOR_KEY;
}

export function isGlobalFloorKey(value) {
    return String(value || '') === GLOBAL_FLOOR_KEY;
}

export function ensureGlobalFloorPane() {
    const container = document.getElementById('floor-panes-container');
    if (!container) {
        return null;
    }
    let pane = document.getElementById(GLOBAL_PANE_ID);
    if (!pane) {
        pane = document.createElement('div');
        pane.className = 'floor-pane global-floor-pane';
        pane.id = GLOBAL_PANE_ID;
        pane.style.display = 'none';
        container.appendChild(pane);
    }
    return pane;
}

export function clearGlobalFloorSelection() {
    selectedArea = null;
    selectedHost = '';
    activeSceneNumber = null;
    activeSceneHost = '';
}

export function showGlobalFloor() {
    ensureDemoSceneListener();
    ensureGlobalFloorPane();
    document.querySelectorAll('.floor-pane').forEach((pane) => {
        pane.style.display = 'none';
    });
    const pane = document.getElementById(GLOBAL_PANE_ID);
    if (pane) {
        pane.style.display = 'block';
    }
    refreshGlobalFloor();
}

/**
 * Rebuild the Global pane from the current catalog.
 * Keeps drill-in state when the selected area still exists.
 */
export async function refreshGlobalFloor() {
    ensureDemoSceneListener();
    const pane = ensureGlobalFloorPane();
    if (!pane) {
        return;
    }

    const hosts = configuredHosts();
    await ensureAllHostsSceneCatalog(hosts).catch(() => null);

    if (selectedArea != null && !findGlobalArea(selectedArea, selectedHost, hosts)) {
        selectedArea = null;
        selectedHost = '';
    }

    if (selectedArea == null) {
        renderAreaTiles(pane);
    } else {
        // Keep Global highlight in sync with the shared demo active scene for this area.
        if (isDemoMode()) {
            const active = getDemoActiveScene(selectedArea);
            activeSceneNumber = active ? active.scene : activeSceneNumber;
            activeSceneHost = '';
        }
        renderSceneTiles(pane, selectedArea, selectedHost);
    }
}

function renderShell(pane, { title, subtitle, onBack = null }) {
    pane.innerHTML = '';

    const shell = document.createElement('div');
    shell.className = 'global-floor';

    const header = document.createElement('div');
    header.className = 'global-floor-header';

    if (onBack) {
        const back = document.createElement('button');
        back.type = 'button';
        back.className = 'global-floor-back';
        back.textContent = 'All areas';
        back.addEventListener('click', onBack);
        header.appendChild(back);
    }

    const titles = document.createElement('div');
    titles.className = 'global-floor-titles';
    const heading = document.createElement('h2');
    heading.textContent = title;
    titles.appendChild(heading);
    if (subtitle) {
        const sub = document.createElement('p');
        sub.textContent = subtitle;
        titles.appendChild(sub);
    }
    header.appendChild(titles);
    shell.appendChild(header);

    const grid = document.createElement('div');
    grid.className = 'global-floor-grid';
    shell.appendChild(grid);

    pane.appendChild(shell);
    return grid;
}

function catalogSubtitle() {
    const source = getCatalogSource();
    if (source === 'live' || (isMultiHost() && listGlobalAreas(configuredHosts()).length)) {
        return isMultiHost()
            ? 'Scenes from all connected NPU area catalogs'
            : 'Scenes from the NPU area catalog';
    }
    if (source === 'demo') {
        return 'Demo areas and scenes';
    }
    const status = getSceneCatalogStatus();
    return status.error
        ? `Waiting for NPU catalog — ${status.error}`
        : 'Waiting for NPU area catalog';
}

function appendHostMeta(tile, host) {
    if (!isMultiHost() || !host) {
        return;
    }
    const hostMeta = document.createElement('span');
    hostMeta.className = 'global-floor-tile-host';
    hostMeta.textContent = host;
    tile.appendChild(hostMeta);
}

function renderAreaTiles(pane) {
    const hosts = configuredHosts();
    const areas = listGlobalAreas(hosts);
    const grid = renderShell(pane, {
        title: 'Global',
        subtitle: catalogSubtitle(),
    });

    if (!areas.length) {
        const empty = document.createElement('p');
        empty.className = 'global-floor-empty';
        empty.textContent = getCatalogSource() === 'empty'
            ? 'No areas yet. Connect to an NPU so Info levels can fill the catalog.'
            : 'No areas available.';
        grid.appendChild(empty);
        return;
    }

    areas.forEach((area) => {
        const host = area.host || '';
        const scenes = listGlobalScenesForArea(area.number, host, hosts);
        const tile = document.createElement('button');
        tile.type = 'button';
        tile.className = 'global-floor-tile global-floor-area-tile';
        tile.dataset.area = String(area.number);
        if (host) {
            tile.dataset.host = host;
        }

        const name = document.createElement('span');
        name.className = 'global-floor-tile-name';
        name.textContent = area.name || `Area ${area.number}`;
        tile.appendChild(name);

        const meta = document.createElement('span');
        meta.className = 'global-floor-tile-meta';
        meta.textContent = scenes.length === 1
            ? '1 scene'
            : `${scenes.length} scenes`;
        tile.appendChild(meta);
        appendHostMeta(tile, host);

        tile.addEventListener('click', () => {
            selectedArea = area.number;
            selectedHost = host;
            renderSceneTiles(pane, area.number, host);
        });
        grid.appendChild(tile);
    });
}

function renderSceneTiles(pane, areaNumber, host = '') {
    const hosts = configuredHosts();
    const area = findGlobalArea(areaNumber, host, hosts);
    const scenes = listGlobalScenesForArea(areaNumber, host, hosts);
    const title = (area && area.name) || `Area ${areaNumber}`;
    const grid = renderShell(pane, {
        title: isMultiHost() && host ? `${title} · ${host}` : title,
        subtitle: 'Select a scene to recall',
        onBack: () => {
            selectedArea = null;
            selectedHost = '';
            renderAreaTiles(pane);
        },
    });

    if (!scenes.length) {
        const empty = document.createElement('p');
        empty.className = 'global-floor-empty';
        empty.textContent = 'No scenes in this area.';
        grid.appendChild(empty);
        return;
    }

    scenes.forEach((scene) => {
        const sceneHost = scene.host || host || '';
        const tile = document.createElement('button');
        tile.type = 'button';
        tile.className = 'global-floor-tile global-floor-scene-tile';
        tile.dataset.scene = String(scene.number);
        tile.dataset.area = String(scene.area);
        if (sceneHost) {
            tile.dataset.host = sceneHost;
        }
        const isActive = activeSceneNumber === scene.number
            && (!isMultiHost() || activeSceneHost === sceneHost);
        if (isActive) {
            tile.classList.add('active');
        }

        const name = document.createElement('span');
        name.className = 'global-floor-tile-name';
        name.textContent = scene.name || `Scene ${scene.number}`;
        tile.appendChild(name);

        const meta = document.createElement('span');
        meta.className = 'global-floor-tile-meta';
        meta.textContent = `Scene ${scene.number}`;
        tile.appendChild(meta);
        appendHostMeta(tile, sceneHost);

        tile.addEventListener('click', () => {
            recallScene(scene);
            activeSceneNumber = scene.number;
            activeSceneHost = sceneHost;
            grid.querySelectorAll('.global-floor-scene-tile').forEach((node) => {
                const sameScene = Number(node.dataset.scene) === scene.number;
                const sameHost = !isMultiHost()
                    || String(node.dataset.host || '') === sceneHost;
                node.classList.toggle('active', sameScene && sameHost);
            });
        });
        grid.appendChild(tile);
    });
}

function recallScene(scene) {
    if (isDemoMode()) {
        activateDemoScene({
            area: scene.area,
            scene: scene.number,
            source: 'global',
        });
        return;
    }
    const command = activateCommand({ scene: String(scene.number), area: String(scene.area) });
    if (!command || !hasHostApi()) {
        return;
    }
    hostApi.sendCommand(command, sendOptionsForObjectHost(scene.host || ''));
}
