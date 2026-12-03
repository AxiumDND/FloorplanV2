// Global floor: area tiles → scenes for that area → $SCNRECALL.
// Catalog comes from NPU Info levels when live; demo falls back to the fake house list.

import {
    ensureNpuSceneCatalog,
    findArea,
    getCatalogSource,
    getSceneCatalogStatus,
    listAreas,
    listScenesForArea,
} from './npuCatalog.js';
import { activateCommand } from './sceneButton.js';
import { activateDemoScene, getDemoActiveScene } from './demoSceneSync.js';

const GLOBAL_PANE_ID = 'floor-pane-global';
const GLOBAL_FLOOR_KEY = 'global';

let selectedArea = null;
let activeSceneNumber = null;
let demoSceneListenerBound = false;

function isDemoMode() {
    return typeof document !== 'undefined' && document.body?.dataset?.demoMode === 'true';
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
    activeSceneNumber = null;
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

    await ensureNpuSceneCatalog().catch(() => null);

    if (selectedArea != null && !findArea(selectedArea)) {
        selectedArea = null;
    }

    if (selectedArea == null) {
        renderAreaTiles(pane);
    } else {
        // Keep Global highlight in sync with the shared demo active scene for this area.
        if (isDemoMode()) {
            const active = getDemoActiveScene(selectedArea);
            activeSceneNumber = active ? active.scene : activeSceneNumber;
        }
        renderSceneTiles(pane, selectedArea);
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
    if (source === 'live') {
        return 'Scenes from the NPU area catalog';
    }
    if (source === 'demo') {
        return 'Demo areas and scenes';
    }
    const status = getSceneCatalogStatus();
    return status.error
        ? `Waiting for NPU catalog — ${status.error}`
        : 'Waiting for NPU area catalog';
}

function renderAreaTiles(pane) {
    const areas = listAreas();
    const grid = renderShell(pane, {
        title: 'Global',
        subtitle: areas.length
            ? catalogSubtitle()
            : catalogSubtitle(),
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
        const scenes = listScenesForArea(area.number);
        const tile = document.createElement('button');
        tile.type = 'button';
        tile.className = 'global-floor-tile global-floor-area-tile';
        tile.dataset.area = String(area.number);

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

        tile.addEventListener('click', () => {
            selectedArea = area.number;
            renderSceneTiles(pane, area.number);
        });
        grid.appendChild(tile);
    });
}

function renderSceneTiles(pane, areaNumber) {
    const area = findArea(areaNumber);
    const scenes = listScenesForArea(areaNumber);
    const grid = renderShell(pane, {
        title: (area && area.name) || `Area ${areaNumber}`,
        subtitle: 'Select a scene to recall',
        onBack: () => {
            selectedArea = null;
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
        const tile = document.createElement('button');
        tile.type = 'button';
        tile.className = 'global-floor-tile global-floor-scene-tile';
        tile.dataset.scene = String(scene.number);
        tile.dataset.area = String(scene.area);
        if (activeSceneNumber === scene.number) {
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

        tile.addEventListener('click', () => {
            recallScene(scene);
            activeSceneNumber = scene.number;
            grid.querySelectorAll('.global-floor-scene-tile').forEach((node) => {
                node.classList.toggle('active', Number(node.dataset.scene) === scene.number);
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
    if (!command || !window.myAPI || typeof window.myAPI.sendCommand !== 'function') {
        return;
    }
    window.myAPI.sendCommand(command);
}
