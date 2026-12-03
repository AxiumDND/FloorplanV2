// Global floor: area tiles → scenes for that area → $SCNRECALL.
// Catalog comes from NPU Info levels when live; demo falls back to the fake house list.
// Multi-NPU: merge areas/scenes by name across connection.hosts; recall/save on every match.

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
import { HOLD_MS } from './sceneLevels.js';
import './npuHostBinding.js';

const hostBinding = globalThis.ModeFloorplanNpuHostBinding;

const GLOBAL_PANE_ID = 'floor-pane-global';
const GLOBAL_FLOOR_KEY = 'global';

/** Selected merged area key (name key) or null. */
let selectedAreaKey = null;
/** Selected merged scene key for active highlight. */
let activeSceneKey = null;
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
        const pane = document.getElementById(GLOBAL_PANE_ID);
        if (!pane || selectedAreaKey == null) {
            return;
        }
        const hosts = configuredHosts();
        const area = findGlobalArea(selectedAreaKey, '', hosts);
        const scenes = area ? listGlobalScenesForArea(area, hosts) : [];
        const match = scenes.find((scene) => Number(scene.number) === Number(detail.scene)
            || (detail.name && String(scene.name).toLowerCase() === String(detail.name).toLowerCase()));
        if (!match) {
            return;
        }
        activeSceneKey = match.key;
        pane.querySelectorAll('.global-floor-scene-tile').forEach((node) => {
            node.classList.toggle('active', node.dataset.sceneKey === activeSceneKey);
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
    selectedAreaKey = null;
    activeSceneKey = null;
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

    if (selectedAreaKey != null && !findGlobalArea(selectedAreaKey, '', hosts)) {
        selectedAreaKey = null;
    }

    if (selectedAreaKey == null) {
        renderAreaTiles(pane);
    } else {
        const area = findGlobalArea(selectedAreaKey, '', hosts);
        if (isDemoMode() && area) {
            const active = getDemoActiveScene(area.number);
            if (active) {
                const scenes = listGlobalScenesForArea(area, hosts);
                const match = scenes.find((scene) => Number(scene.number) === Number(active.scene));
                activeSceneKey = match ? match.key : activeSceneKey;
            }
        }
        renderSceneTiles(pane, area);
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
    const hosts = configuredHosts();
    if (source === 'live' || (isMultiHost() && listGlobalAreas(hosts).length)) {
        return isMultiHost()
            ? 'Scenes merged by name across all NPU catalogs'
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

function bindingCountLabel(bindings) {
    const count = Array.isArray(bindings) ? bindings.length : 0;
    if (!isMultiHost() || count <= 1) {
        return '';
    }
    return `${count} NPUs`;
}

function appendBindingMeta(tile, bindings) {
    const label = bindingCountLabel(bindings);
    if (!label) {
        return;
    }
    const hostMeta = document.createElement('span');
    hostMeta.className = 'global-floor-tile-host';
    hostMeta.textContent = label;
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
        const scenes = listGlobalScenesForArea(area, hosts);
        const tile = document.createElement('button');
        tile.type = 'button';
        tile.className = 'global-floor-tile global-floor-area-tile';
        tile.dataset.area = String(area.number);
        tile.dataset.areaKey = area.key;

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
        appendBindingMeta(tile, area.bindings);

        tile.addEventListener('click', () => {
            selectedAreaKey = area.key;
            renderSceneTiles(pane, area);
        });
        grid.appendChild(tile);
    });
}

function renderSceneTiles(pane, area) {
    const hosts = configuredHosts();
    const scenes = listGlobalScenesForArea(area, hosts);
    const title = (area && area.name) || 'Area';
    const grid = renderShell(pane, {
        title,
        subtitle: 'Select a scene to recall · hold to edit levels',
        onBack: () => {
            selectedAreaKey = null;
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
        tile.dataset.sceneKey = scene.key;
        if (activeSceneKey === scene.key) {
            tile.classList.add('active');
        }

        const name = document.createElement('span');
        name.className = 'global-floor-tile-name';
        name.textContent = scene.name || `Scene ${scene.number}`;
        tile.appendChild(name);

        const meta = document.createElement('span');
        meta.className = 'global-floor-tile-meta';
        meta.textContent = scene.bindings && scene.bindings.length > 1
            ? `${scene.bindings.length} NPUs`
            : `Scene ${scene.number}`;
        tile.appendChild(meta);
        appendBindingMeta(tile, scene.bindings);

        bindSceneTileInteractions(tile, scene, area);
        grid.appendChild(tile);
    });
}

function bindSceneTileInteractions(tile, scene, area) {
    let holdTimer = null;
    let holdOpened = false;
    let suppressClick = false;

    const clearHold = () => {
        if (holdTimer) {
            clearTimeout(holdTimer);
            holdTimer = null;
        }
    };

    tile.addEventListener('pointerdown', (event) => {
        if (event.button != null && event.button !== 0) {
            return;
        }
        holdOpened = false;
        clearHold();
        try {
            tile.setPointerCapture(event.pointerId);
        } catch {
            // hold still works via pointerup
        }
        holdTimer = setTimeout(() => {
            holdTimer = null;
            holdOpened = true;
            suppressClick = true;
            // Dynamic import avoids a load-time cycle with sceneManagement → floorManagement.
            import('./sceneManagement.js').then(({ openSceneLevelsForBindings }) => {
                openSceneLevelsForBindings({
                    name: scene.name || `Scene ${scene.number}`,
                    areaName: area && area.name,
                    bindings: scene.bindings || [],
                });
            }).catch((error) => {
                console.error('Could not open scene levels editor:', error);
            });
        }, HOLD_MS);

        const cancelHold = () => {
            clearHold();
            tile.removeEventListener('pointerup', cancelHold);
            tile.removeEventListener('pointercancel', cancelHold);
            try {
                if (tile.hasPointerCapture(event.pointerId)) {
                    tile.releasePointerCapture(event.pointerId);
                }
            } catch {
                // ignore
            }
        };
        tile.addEventListener('pointerup', cancelHold);
        tile.addEventListener('pointercancel', cancelHold);
    });

    tile.addEventListener('click', (event) => {
        if (suppressClick || holdOpened) {
            suppressClick = false;
            event.preventDefault();
            event.stopPropagation();
            return;
        }
        recallScene(scene);
        activeSceneKey = scene.key;
        const grid = tile.parentElement || tile.parentNode;
        if (grid && typeof grid.querySelectorAll === 'function') {
            grid.querySelectorAll('.global-floor-scene-tile').forEach((node) => {
                node.classList.toggle('active', node.dataset.sceneKey === scene.key);
            });
        } else {
            tile.classList.add('active');
        }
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
    const bindings = Array.isArray(scene.bindings) && scene.bindings.length
        ? scene.bindings
        : [{ host: scene.host || '', area: scene.area, number: scene.number }];
    if (!hasHostApi()) {
        return;
    }
    bindings.forEach((binding) => {
        const command = activateCommand({
            scene: String(binding.number),
            area: String(binding.area),
        });
        if (!command) {
            return;
        }
        hostApi.sendCommand(command, sendOptionsForObjectHost(binding.host || ''));
    });
}
