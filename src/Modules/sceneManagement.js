import {
    catalogFiltersForObjectHost,
    defaultHostForNewPlanObject,
    getCachedNpuConnection,
    loadSceneButtonData,
    objectHostMatchesEvent,
    readObjectHostPicker,
    sendOptionsForObjectHost,
    syncObjectHostPicker,
} from './settingsManagement.js';
import './npuHostBinding.js';
import './gatewayMessage.js';

const { gatewayMessageText, gatewayMessageHost } = globalThis.ModeFloorplanGatewayMessage;
import {
    getCurrentFloor,
    getFloorStage,
    isGlobalFloorActive,
    onFloorShown,
    refreshGlobalFloor,
} from './floorManagement.js';
import { openEditor, closeEditor } from './panelControls.js';
import {
    ENABLE_SCENE_EVENTS,
    activateCommand,
    describeScene,
    masterLevelActivateCommand,
    parseSceneMessage,
    reportMatchesScene,
    sceneNumber,
    stateQuery,
} from './sceneButton.js';
import { hostApi } from './hostApi.js';
import {
    HOLD_MS,
    QUERY_TIMEOUT_MS,
    applyLevelEdits,
    applyRgbColourEdits,
    applyTwColourEdits,
    assembleSceneDefinition,
    buildSceneSetSaveCommand,
    clearDemoSceneLevels,
    definitionForHost,
    demoSceneDefinition,
    formatLevelLabel,
    formatRgbCommandValue,
    groupSceneChannelRows,
    isRgbColourKind,
    isRgbPlayKind,
    isSceneSetComplete,
    isSceneSetNamesComplete,
    isTwColourKind,
    levelEditKey,
    levelToPercent,
    mergeHostSceneDefinitions,
    percentToLevel,
    saveDemoSceneDefinition,
    sceneSetNamesQuery,
    sceneSetQuery,
} from './sceneLevels.js';
import { activateDemoScene, clearDemoSceneSync } from './demoSceneSync.js';
import { clampLevel, parseWrgb } from './lightChannel.js';
import {
    enhanceRangeWithPip,
    formatTwCommandValue,
    parseTwKelvin,
    SLIDER_VARIANT_LEVEL,
    SLIDER_VARIANT_TW,
    TW_KELVIN_MAX,
    TW_KELVIN_MIN,
    TW_KELVIN_STEP,
} from './valuePipSlider.js';
import {
    ensureAllHostsSceneCatalog,
    ensureNpuSceneCatalog,
    findArea,
    findScene,
    findSceneBindingsByNames,
    getCatalogSource,
    listAreas,
    listScenesForArea,
    lookupAreaSceneNames,
    useDemoSceneCatalog,
} from './npuCatalog.js';
import { nextFreePlanPosition } from './planPlacement.js';
import { requirePlanUnlockedToAdd } from './planUnlock.js';
import {
    clearSceneAreaBoxes,
    clampGroupAxisDelta,
    collectSceneDragPeers,
    reflowSharedSceneAreaGroups,
    syncSceneAreaBoxes,
} from './sceneAreaBoxes.js';
import {
    refreshAreaScenesButtons,
    resyncAreaScenesButtons,
    resyncOpenAreaScenesEditor,
} from './scenesManagement.js';

let editingButton = null;
let levelsPopup = null;
let levelsState = null;
/** One shared dismiss listener for click/tap scene menus. */
let sceneMenuDismissBound = false;

export function clearSceneButtons() {
    closeSceneLevelsPopup();
    closeAllSceneControlMenus();
    document.querySelectorAll('.floor-pane .scene-button').forEach((element) => element.remove());
    clearSceneAreaBoxes();
}

export function resetDemoSceneLevels() {
    clearDemoSceneLevels();
    clearDemoSceneSync();
}

export function initializeSceneButtons(settingsData) {
    clearSceneButtons();
    loadSceneButtonData(settingsData).forEach((button) => {
        const stage = getFloorStage(button.floor);
        if (!stage) {
            return;
        }
        const element = createSceneElement(button);
        stage.appendChild(element);
        attachSceneInteractions(element);
    });
    syncSceneAreaBoxes();
}

export async function addSceneButtonToCurrentFloor() {
    if (!requirePlanUnlockedToAdd({ onGlobalFloor: isGlobalFloorActive() })) {
        return;
    }

    const floor = getCurrentFloor();
    const stage = getFloorStage(floor);
    if (!Number.isInteger(floor) || !stage) {
        console.error('Current floor pane not found.');
        return;
    }

    const placement = nextFreePlanPosition(stage, { left: 45, top: 35 });
    const element = createSceneElement({
        id: nextSceneId(),
        floor,
        left: placement.left,
        top: placement.top,
        name: 'New Scene',
        scene: '0',
        area: '0',
        groupByArea: true,
        host: defaultHostForNewPlanObject(),
    });
    element.classList.toggle('locked', false);
    stage.appendChild(element);
    attachSceneInteractions(element);
    syncSceneAreaBoxes();
    await persistScene(element);
    openSceneEditor(element);
}

export function bindSceneEditor() {
    ensureAreaOptions();

    const hostSelect = document.getElementById('edit-scene-host');
    if (hostSelect) {
        hostSelect.addEventListener('change', () => {
            if (!editingButton) {
                return;
            }
            editingButton.dataset.host = readObjectHostPicker('edit-scene-host', editingButton.dataset.host || '');
            refreshSceneEditorCatalog(editingButton, { force: true });
        });
    }

    document.getElementById('edit-scene-area').addEventListener('change', () => {
        populateSceneOptions(document.getElementById('edit-scene-area').value, '');
        syncSceneNumberHint();
    });

    document.getElementById('edit-scene-pick').addEventListener('change', () => {
        const pick = document.getElementById('edit-scene-pick');
        const selected = pick.options[pick.selectedIndex];
        if (selected && selected.dataset.name) {
            document.getElementById('edit-scene-name').value = selected.dataset.name;
        }
        syncSceneNumberHint();
    });

    const areaManual = document.getElementById('edit-scene-area-manual');
    if (areaManual) {
        areaManual.addEventListener('input', () => {
            syncSceneNumberHint();
        });
    }
    const sceneManual = document.getElementById('edit-scene-manual');
    if (sceneManual) {
        sceneManual.addEventListener('input', () => {
            syncSceneNumberHint();
        });
    }

    document.getElementById('save-scene-button').addEventListener('click', async () => {
        if (!editingButton) {
            return;
        }

        const { area, scene, error } = readSceneEditorBinding();
        if (error) {
            document.getElementById('edit-scene-error').textContent = error;
            return;
        }

        editingButton.dataset.name = fieldValue('edit-scene-name', 'New Scene');
        editingButton.dataset.area = area;
        editingButton.dataset.scene = scene || '0';
        editingButton.dataset.host = readObjectHostPicker('edit-scene-host', editingButton.dataset.host || '');
        editingButton.dataset.groupByArea = document.getElementById('edit-scene-group-by-area').checked
            ? 'true'
            : 'false';
        resetSceneState(editingButton);
        // Area / group membership may have changed — pack peers, then frame them.
        await reflowPersistAndSyncSceneAreaBoxes();

        const saved = await persistScene(editingButton);
        if (saved) {
            querySceneState(editingButton);
            closeSceneEditor();
        }
    });

    document.getElementById('delete-scene-button').addEventListener('click', async () => {
        if (!editingButton) {
            return;
        }
        const name = editingButton.dataset.name || 'this scene';
        if (!window.confirm(`Remove “${name}” from the plan?`)) {
            return;
        }
        const removed = await removeScene(editingButton);
        if (removed) {
            closeSceneEditor();
        }
    });
}

function isDemoMode() {
    return document.body?.dataset?.demoMode === 'true';
}

function sendSceneCommand(button, command, hostOverride) {
    if (!command) {
        return;
    }
    const host = hostOverride != null
        ? hostOverride
        : (button && button.dataset && button.dataset.host);
    hostApi.sendCommand(command, sendOptionsForObjectHost(host));
}

const hostBinding = globalThis.ModeFloorplanNpuHostBinding;

/**
 * Resolve every NPU binding for a scene button / Global tile.
 * Multi-NPU: match by area name + scene name across catalogs; single-NPU: one binding.
 */
async function resolveSceneBindings(button) {
    if (button && Array.isArray(button._sceneBindings) && button._sceneBindings.length) {
        return button._sceneBindings.map((binding) => ({
            host: String(binding.host || '').trim(),
            area: Number(binding.area),
            number: Number(binding.number != null ? binding.number : binding.scene),
        }));
    }
    const scene = sceneNumber(button && button.dataset);
    const area = Number(button && button.dataset && button.dataset.area);
    const host = String((button && button.dataset && button.dataset.host) || '').trim();
    const fallback = (Number.isInteger(area) && scene != null)
        ? [{ host, area, number: scene }]
        : [];
    if (!button || scene == null) {
        return fallback;
    }
    const connection = getCachedNpuConnection();
    if (!hostBinding.shouldShowHostPicker(connection.hosts)) {
        return fallback;
    }
    await ensureAllHostsSceneCatalog(connection.hosts).catch(() => null);
    const names = lookupAreaSceneNames(area, scene, host);
    const areaName = button._sceneAreaName || names.areaName;
    const sceneName = names.sceneName;
    const matched = findSceneBindingsByNames(areaName, sceneName, connection.hosts);
    return matched.length ? matched : fallback;
}

/**
 * Seed scene active state from the gateway (`?SCN,<n>;`).
 * @param {number|null} [floor] numbered floor only; omit/null = all scene buttons
 */
function resyncSceneButtons(floor = null) {
    if (isDemoMode()) {
        return;
    }
    const floorNum = floor == null ? null : Number(floor);
    const scoped = Number.isInteger(floorNum) && floorNum >= 1;
    const selector = scoped ? `#floor-pane-${floorNum} .scene-button` : '.scene-button';
    // Group by bound host so multi-NPU projects seed each NPU separately.
    const byHost = new Map();
    document.querySelectorAll(selector).forEach((button) => {
        const command = stateQuery(button.dataset);
        if (!command) {
            return;
        }
        const options = sendOptionsForObjectHost(button.dataset.host);
        const key = options.host || '';
        if (!byHost.has(key)) {
            byHost.set(key, []);
        }
        byHost.get(key).push(command);
    });
    byHost.forEach((queries, host) => {
        if (!queries.length) {
            return;
        }
        // Prefer one HTTP POST (or one TCP write on legacy control) per host.
        hostApi.sendCommand(queries.join(''), host ? { host } : {});
    });
}

/** Floor-tab / page-jump path — only scene buttons on the shown floor. */
export function resyncSceneButtonsForFloor(floor) {
    resyncSceneButtons(floor);
}

/**
 * Load (or clear) the Area/Scene catalog for the current project chrome.
 * Open/New can finish gateway connect while the renderer still has demoMode=true,
 * so the connect edge never loads Info levels — call this after applySessionView.
 * Info levels only needs host/credentials (not a live gateway session).
 */
export function refreshSceneCatalogForProject({ force = false } = {}) {
    if (isDemoMode()) {
        useDemoSceneCatalog();
        invalidateAreaOptions();
        // Area frames were drawn before catalog names existed — refresh labels.
        syncSceneAreaBoxes();
        refreshAreaScenesButtons();
        resyncOpenAreaScenesEditor({ force: true });
        if (isGlobalFloorActive()) {
            refreshGlobalFloor();
        }
        return Promise.resolve({ ok: true, source: 'demo' });
    }
    // Multi-NPU: cache every host before relabeling Scenes buttons. Primary-only
    // ensureNpuSceneCatalog left secondary-bound buttons resolving via findArea
    // against the primary catalog (same area # → wrong name / identity).
    const hosts = getCachedNpuConnection().hosts || [];
    return ensureAllHostsSceneCatalog(hosts, { force })
        .then((result) => {
            invalidateAreaOptions();
            if (editingButton) {
                syncSceneEditorFields(editingButton);
            }
            document.querySelectorAll('.scene-button').forEach((button) => refreshSceneDisplay(button));
            // Catalog arrives after initializeSceneButtons painted Area N fallbacks.
            syncSceneAreaBoxes();
            refreshAreaScenesButtons();
            resyncOpenAreaScenesEditor({ force: true });
            // Catalog scene ids are required before ?SCN seeding for area popovers.
            resyncAreaScenesButtons();
            if (isGlobalFloorActive()) {
                refreshGlobalFloor();
            }
            return result;
        })
        .catch((error) => {
            invalidateAreaOptions();
            syncSceneAreaBoxes();
            refreshAreaScenesButtons();
            resyncOpenAreaScenesEditor({ force: true });
            if (isGlobalFloorActive()) {
                refreshGlobalFloor();
            }
            return {
                ok: false,
                error: error.message || String(error),
                source: getCatalogSource(),
            };
        });
}

export function bindSceneFeedback() {
    document.addEventListener('tcp-message', (event) => {
        const text = gatewayMessageText(event.detail);
        const host = gatewayMessageHost(event.detail);
        const report = parseSceneMessage(text);
        if (report) {
            applySceneReport({ ...report, host });
        }
    });

    // When a floor tab (or page jump) shows a pane, re-query active state for that floor.
    onFloorShown((floor) => {
        resyncSceneButtonsForFloor(floor);
    });

    let wasConnected = false;
    let wasListening = false;
    hostApi.onConnectionStatus((status) => {
        if (isDemoMode()) {
            wasConnected = false;
            wasListening = false;
            useDemoSceneCatalog();
            return;
        }

        const connected = status.state === 'connected';
        // Legacy TCP control: enable scene events on the command socket.
        // HTTP control: main opens a TCP 26 event monitor and enables $EVTSCN there.
        if (connected && !wasConnected && status.type === 'tcp') {
            hostApi.sendCommand(ENABLE_SCENE_EVENTS);
        }
        // Seed / re-seed active state over the control path (HTTP when preferred).
        if (connected && !wasConnected) {
            resyncSceneButtons();
            // Vol 3 Info levels — same Area/Scene numeric ids as !SCNSTATE matching.
            refreshSceneCatalogForProject();
        }
        const listening = status.liveEvents === 'listening';
        if (listening && !wasListening) {
            resyncSceneButtons();
        }
        wasConnected = connected;
        wasListening = listening;
    });
}

function applySceneReport(report) {
    if (!report) {
        return;
    }
    // Match by NPU scene id (and area id when known). Enrich area from the active
    // catalog (demo house or live Info) — never from the demo list while in a live project.
    let enriched = report;
    if (report.area == null) {
        const known = findScene(report.scene);
        if (known) {
            enriched = { ...report, area: known.area };
        }
    }
    document.querySelectorAll('.scene-button').forEach((button) => {
        if (!reportMatchesScene(button.dataset, enriched)) {
            return;
        }
        if (!objectHostMatchesEvent(button.dataset.host || '', enriched.host || '')) {
            return;
        }
        button.classList.toggle('active', report.active);
        if (Number.isFinite(report.level)) {
            button.dataset.level = String(clampLevel(report.level));
            if (report.level > 0) {
                button.dataset.lastLevel = String(clampLevel(report.level));
            }
        }
        syncSceneMasterSlider(button);
        refreshSceneDisplay(button);
    });
}

function querySceneState(button) {
    if (isDemoMode()) {
        return;
    }
    sendSceneCommand(button, stateQuery(button.dataset));
}

function activateScene(button) {
    // Demo stays local: shared path updates floor buttons, lights, Global, and plates.
    if (isDemoMode()) {
        const result = activateDemoScene({
            area: button.dataset.area,
            scene: button.dataset.scene,
            source: 'floor',
        });
        if (result) {
            document.querySelectorAll('.scene-button').forEach((peer) => {
                if (String(peer.dataset.area || '0') !== String(result.area)) {
                    return;
                }
                syncSceneMasterSlider(peer);
                refreshSceneDisplay(peer);
            });
        }
        return;
    }
    sendSceneCommand(button, activateCommand(button.dataset));
}

function sendSceneMasterLevel(button, level) {
    const next = clampLevel(level);
    button.dataset.level = String(next);
    if (next > 0) {
        button.dataset.lastLevel = String(next);
    }
    button.classList.toggle('active', next > 0);
    syncSceneMasterSlider(button);
    refreshSceneDisplay(button);

    if (isDemoMode()) {
        // Keep one active highlight among peers when dimming up from off in demo.
        if (next > 0) {
            const area = String(button.dataset.area || '0');
            document.querySelectorAll('.scene-button').forEach((peer) => {
                if (peer === button || String(peer.dataset.area || '0') !== area) {
                    return;
                }
                peer.classList.remove('active');
                peer.dataset.level = '0';
                syncSceneMasterSlider(peer);
                refreshSceneDisplay(peer);
            });
        }
        return;
    }

    sendSceneCommand(button, masterLevelActivateCommand(button.dataset, next));
}

function syncSceneMasterSlider(button) {
    const menu = button.querySelector('.SceneHoverMenu');
    if (!menu) {
        return;
    }
    const slider = menu.querySelector('.scene-master-slider');
    const toggle = menu.querySelector('.scene-power-toggle');
    const valueLabel = menu.querySelector('.scene-master-value');
    const assigned = sceneNumber(button.dataset) !== null;
    const level = Number(button.dataset.level) || 0;
    const percent = levelToPercent(level);
    if (slider) {
        slider.disabled = !assigned;
        if (slider._pipSlider) {
            slider._pipSlider.setValue(percent);
        } else {
            slider.value = String(percent);
        }
    }
    if (toggle) {
        toggle.disabled = !assigned;
        toggle.checked = button.classList.contains('active') || level > 0;
    }
    if (valueLabel && !(slider && slider._pipSlider)) {
        valueLabel.textContent = `${percent}%`;
    }
}

function buildSceneHoverMenu(button) {
    const menu = document.createElement('div');
    menu.className = 'SceneHoverMenu';
    menu.innerHTML = `
        <div class="SceneHoverMenu-panel">
            <p class="scene-menu-eyebrow">Scene</p>
            <strong class="scene-menu-name"></strong>
            <div class="scene-menu-controls">
                <label class="switch" title="Recall">
                    <input type="checkbox" class="scene-power-toggle" />
                    <span class="slider"></span>
                </label>
                <span class="scene-master-value">0%</span>
            </div>
            <input type="range" class="scene-master-slider" min="0" max="100" step="1" value="0" aria-label="Scene master level" />
            <p class="scene-menu-hint">Press and hold to edit channel levels</p>
        </div>
    `;
    const nameEl = menu.querySelector('.scene-menu-name');
    nameEl.textContent = button.dataset.name || 'Scene';
    const slider = menu.querySelector('.scene-master-slider');
    const toggle = menu.querySelector('.scene-power-toggle');
    const valueLabel = menu.querySelector('.scene-master-value');
    enhanceRangeWithPip(slider, {
        variant: SLIDER_VARIANT_LEVEL,
        onValue: (_raw, formatted) => {
            valueLabel.textContent = formatted;
        },
    });
    slider.addEventListener('pointerdown', (event) => event.stopPropagation());
    slider.addEventListener('click', (event) => event.stopPropagation());
    slider.addEventListener('change', () => {
        sendSceneMasterLevel(button, percentToLevel(slider.value));
    });
    toggle.addEventListener('change', () => {
        if (toggle.checked) {
            activateScene(button);
        } else {
            sendSceneMasterLevel(button, 0);
        }
    });
    menu.addEventListener('pointerdown', (event) => event.stopPropagation());
    menu.addEventListener('click', (event) => event.stopPropagation());
    return menu;
}

function openSceneControlMenu(button) {
    closeOtherSceneMenus(button);
    closeSceneLevelsPopup();
    button.classList.add('menu-open');
    button.dataset.restoreTitle = button.title || '';
    button.removeAttribute('title');
    querySceneState(button);
}

function closeSceneControlMenu(button) {
    if (!button || !button.classList.contains('menu-open')) {
        return;
    }
    button.classList.remove('menu-open');
    const active = document.activeElement;
    if (active && button.contains(active) && typeof active.blur === 'function') {
        active.blur();
    }
    if (button.dataset.restoreTitle !== undefined) {
        button.title = button.dataset.restoreTitle;
        delete button.dataset.restoreTitle;
    }
}

function closeOtherSceneMenus(exceptButton) {
    document.querySelectorAll('.scene-button.menu-open').forEach((openButton) => {
        if (openButton !== exceptButton) {
            closeSceneControlMenu(openButton);
        }
    });
}

function closeAllSceneControlMenus() {
    document.querySelectorAll('.scene-button.menu-open').forEach((openButton) => {
        closeSceneControlMenu(openButton);
    });
}

function ensureSceneMenuDismissListener() {
    if (sceneMenuDismissBound) {
        return;
    }
    sceneMenuDismissBound = true;
    // pointerdown so touch and mouse both dismiss before a competing click elsewhere.
    document.addEventListener('pointerdown', (event) => {
        const open = document.querySelector('.scene-button.menu-open');
        if (!open) {
            return;
        }
        if (open.contains(event.target)) {
            return;
        }
        if (levelsPopup && !levelsPopup.hidden && levelsPopup.contains(event.target)) {
            return;
        }
        closeSceneControlMenu(open);
    }, true);
}

function resetSceneState(button) {
    button.classList.remove('active');
    button.dataset.level = '0';
    syncSceneMasterSlider(button);
    refreshSceneDisplay(button);
}

function refreshSceneDisplay(button) {
    const assigned = sceneNumber(button.dataset) !== null;
    button.classList.toggle('unassigned', !assigned);
    button.querySelector('.scene-button-name').textContent = button.dataset.name;
    const menuName = button.querySelector('.scene-menu-name');
    if (menuName) {
        menuName.textContent = button.dataset.name || 'Scene';
    }
    const parts = [button.dataset.name, describeSceneButton(button.dataset)];
    if (assigned) {
        parts.push(button.classList.contains('active') ? 'Active' : 'Inactive');
        const percent = levelToPercent(Number(button.dataset.level) || 0);
        parts.push(`Master ${percent}%`);
    }
    const tip = parts.join(' - ');
    if (button.classList.contains('menu-open')) {
        // Keep the native tooltip off while the panel is open so it does not cover controls.
        button.dataset.restoreTitle = tip;
        button.removeAttribute('title');
    } else {
        button.title = tip;
    }
    syncSceneMasterSlider(button);
}

function describeSceneButton(data) {
    const scene = sceneNumber(data);
    if (scene === null) {
        return 'No scene assigned';
    }
    const areaNum = Number(String(data.area || '').trim());
    const area = Number.isInteger(areaNum) && areaNum > 0 ? findArea(areaNum) : null;
    // findArea only returns demo names in demo mode, or live Info names when loaded.
    // Real projects with an empty catalog fall through to numeric Area/Scene ids.
    if (area) {
        return `${area.name} · Scene ${scene}`;
    }
    if (Number.isInteger(areaNum) && areaNum > 0) {
        return `Area ${areaNum} · Scene ${scene}`;
    }
    return describeScene(data);
}

function createSceneElement(button) {
    const element = document.createElement('div');
    element.className = 'scene-button locked';
    element.style.left = button.left;
    element.style.top = button.top;
    element.dataset.id = String(button.id);
    element.dataset.floor = String(button.floor);
    element.dataset.name = button.name;
    element.dataset.scene = button.scene;
    element.dataset.area = String(button.area || '0');
    element.dataset.groupByArea = button.groupByArea === false ? 'false' : 'true';
    element.dataset.host = button.host || '';
    element.dataset.level = '0';

    const label = document.createElement('span');
    label.className = 'scene-button-name';
    element.appendChild(label);
    element.appendChild(buildSceneEditButton(element));
    element.appendChild(buildSceneHoverMenu(element));
    refreshSceneDisplay(element);
    return element;
}

function buildSceneEditButton(button) {
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'plan-edit-btn scene-edit-btn';
    edit.title = 'Edit scene';
    edit.setAttribute('aria-label', 'Edit scene');
    edit.innerHTML = '<img src="assets/edit.png" alt="" />';
    edit.addEventListener('mousedown', (event) => {
        event.stopPropagation();
    });
    edit.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (!button.classList.contains('locked')) {
            openSceneEditor(button);
        }
    });
    return edit;
}

function attachSceneInteractions(button) {
    ensureSceneMenuDismissListener();

    let holdTimer = null;
    let holdOpened = false;
    let suppressClick = false;

    function clearHoldTimer() {
        if (holdTimer) {
            clearTimeout(holdTimer);
            holdTimer = null;
        }
    }

    button.addEventListener('pointerdown', (event) => {
        if (
            event.button !== 0
            || event.target.closest('.plan-edit-btn')
            || event.target.closest('.scene-levels-popup')
            || event.target.closest('.SceneHoverMenu')
        ) {
            return;
        }

        // Unlocked plan: drag to reposition (existing behaviour).
        if (!button.classList.contains('locked')) {
            event.preventDefault();
            closeSceneControlMenu(button);
            const parent = button.parentElement;
            const parentRect = parent.getBoundingClientRect();
            const peers = collectSceneDragPeers(button, parent);
            const starts = peers.map((peer) => ({
                element: peer,
                left: parseFloat(peer.style.left) || 0,
                top: parseFloat(peer.style.top) || 0,
            }));
            const originX = event.clientX;
            const originY = event.clientY;

            function onMouseMove(moveEvent) {
                const width = parent.clientWidth || parentRect.width;
                const height = parent.clientHeight || parentRect.height;
                if (!width || !height) {
                    return;
                }
                const rawDx = ((moveEvent.clientX - originX) / width) * 100;
                const rawDy = ((moveEvent.clientY - originY) / height) * 100;
                const dx = clampGroupAxisDelta(starts.map((item) => item.left), rawDx);
                const dy = clampGroupAxisDelta(starts.map((item) => item.top), rawDy);
                starts.forEach((item) => {
                    item.element.style.left = `${item.left + dx}%`;
                    item.element.style.top = `${item.top + dy}%`;
                });
                syncSceneAreaBoxes();
            }

            document.addEventListener('pointermove', onMouseMove);
            document.addEventListener('pointerup', () => {
                document.removeEventListener('pointermove', onMouseMove);
                Promise.all(peers.map((peer) => persistScene(peer))).finally(() => {
                    syncSceneAreaBoxes();
                });
            }, { once: true });
            return;
        }

        // Locked plan: press-and-hold opens channel-level editor; short press opens menu.
        if (sceneNumber(button.dataset) === null) {
            return;
        }

        holdOpened = false;
        clearHoldTimer();
        try {
            button.setPointerCapture(event.pointerId);
        } catch {
            // Some environments reject capture; hold still works via pointerup.
        }
        holdTimer = setTimeout(() => {
            holdTimer = null;
            holdOpened = true;
            suppressClick = true;
            closeSceneControlMenu(button);
            openSceneLevelsPopup(button);
        }, HOLD_MS);

        const cancelHold = () => {
            clearHoldTimer();
            button.removeEventListener('pointerup', cancelHold);
            button.removeEventListener('pointercancel', cancelHold);
            try {
                if (button.hasPointerCapture(event.pointerId)) {
                    button.releasePointerCapture(event.pointerId);
                }
            } catch {
                // ignore
            }
        };
        button.addEventListener('pointerup', cancelHold);
        button.addEventListener('pointercancel', cancelHold);
    });

    // Locked plan: click/tap the scene to toggle the control menu (no hover required).
    button.addEventListener('click', (event) => {
        if (
            event.target.closest('.plan-edit-btn')
            || event.target.closest('.scene-levels-popup')
            || event.target.closest('.SceneHoverMenu')
        ) {
            return;
        }
        if (suppressClick || holdOpened) {
            suppressClick = false;
            holdOpened = false;
            event.preventDefault();
            event.stopPropagation();
            return;
        }
        if (!button.classList.contains('locked')) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        if (button.classList.contains('menu-open')) {
            closeSceneControlMenu(button);
        } else {
            openSceneControlMenu(button);
        }
    });

    button.addEventListener('dblclick', (event) => {
        event.stopPropagation();
        if (
            event.target.closest('.plan-edit-btn')
            || event.target.closest('.scene-levels-popup')
            || event.target.closest('.SceneHoverMenu')
        ) {
            return;
        }
        if (!button.classList.contains('locked')) {
            openSceneEditor(button);
        }
    });
}

function collectGatewayMessages(isComplete, timeoutMs = QUERY_TIMEOUT_MS) {
    return new Promise((resolve, reject) => {
        const messages = [];
        const timer = setTimeout(() => {
            cleanup();
            reject(new Error('Timed out waiting for the scene definition.'));
        }, timeoutMs);

        function onMessage(event) {
            messages.push(gatewayMessageText(event.detail));
            if (isComplete(messages)) {
                cleanup();
                resolve(messages.slice());
            }
        }

        function cleanup() {
            clearTimeout(timer);
            document.removeEventListener('tcp-message', onMessage);
        }

        document.addEventListener('tcp-message', onMessage);
    });
}

async function loadSceneDefinitionForBinding(button, binding) {
    const dataset = {
        scene: String(binding.number),
        area: String(binding.area),
        host: binding.host || '',
    };
    const setQuery = sceneSetQuery(dataset);
    const namesQuery = sceneSetNamesQuery(dataset);
    if (!setQuery || !namesQuery) {
        throw new Error('No scene assigned.');
    }

    const setWait = collectGatewayMessages(isSceneSetComplete);
    sendSceneCommand(button, setQuery, binding.host);
    const setMessages = await setWait;

    const namesWait = collectGatewayMessages(isSceneSetNamesComplete);
    sendSceneCommand(button, namesQuery, binding.host);
    let nameMessages = [];
    try {
        nameMessages = await namesWait;
    } catch {
        // Names are optional labels; levels alone are enough to edit.
        nameMessages = [];
    }

    return {
        host: binding.host || '',
        binding,
        scene: binding.number,
        area: binding.area,
        definition: assembleSceneDefinition(setMessages, nameMessages),
    };
}

async function loadSceneDefinition(button) {
    if (isDemoMode()) {
        return demoSceneDefinition(button.dataset);
    }

    const bindings = await resolveSceneBindings(button);
    if (!bindings.length) {
        throw new Error('No scene assigned.');
    }

    // Query hosts one at a time so overlapping scene numbers do not interleave replies.
    const parts = [];
    for (const binding of bindings) {
        // eslint-disable-next-line no-await-in-loop
        parts.push(await loadSceneDefinitionForBinding(button, binding));
    }

    const definition = bindings.length === 1
        ? {
            ...parts[0].definition,
            bindings,
            multiHost: false,
            host: bindings[0].host || '',
        }
        : mergeHostSceneDefinitions(parts);

    const hasColourSides = Boolean(
        (definition.twColours && definition.twColours.length)
        || (definition.rgbColours && definition.rgbColours.length)
        || (definition.rgbPlays && definition.rgbPlays.length)
    );
    if (!definition.levels.length && !hasColourSides) {
        throw new Error('This scene has no editable channel levels (or is not editable).');
    }
    return definition;
}

function ensureLevelsPopup() {
    if (levelsPopup) {
        return levelsPopup;
    }
    const popup = document.createElement('div');
    popup.className = 'scene-levels-popup';
    popup.hidden = true;
    popup.innerHTML = `
        <div class="scene-levels-panel" role="dialog" aria-label="Scene channel levels">
            <p class="scene-levels-eyebrow">Scene levels</p>
            <strong class="scene-levels-title"></strong>
            <p class="scene-levels-subtitle"></p>
            <div class="scene-levels-status" role="status"></div>
            <div class="scene-levels-list"></div>
            <div class="scene-levels-actions">
                <button type="button" class="settings-action-btn scene-levels-cancel">Cancel</button>
                <button type="button" class="settings-primary-btn scene-levels-save">Save</button>
            </div>
        </div>
    `;
    popup.querySelector('.scene-levels-cancel').addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        closeSceneLevelsPopup();
    });
    popup.querySelector('.scene-levels-save').addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        saveSceneLevelsFromPopup();
    });
    popup.addEventListener('pointerdown', (event) => event.stopPropagation());
    popup.addEventListener('click', (event) => event.stopPropagation());
    document.body.appendChild(popup);
    levelsPopup = popup;
    return popup;
}

function setLevelsStatus(text, kind = '') {
    if (!levelsPopup) {
        return;
    }
    const status = levelsPopup.querySelector('.scene-levels-status');
    status.textContent = text || '';
    status.dataset.kind = kind || '';
}

function colourPickerHex(value) {
    const parsed = parseWrgb(value);
    if (!parsed) {
        return '#ff7f00';
    }
    const toHex = (n) => n.toString(16).padStart(2, '0');
    return `#${toHex(parsed.r)}${toHex(parsed.g)}${toHex(parsed.b)}`;
}

function nudgeLevelSlider(slider, deltaPercent) {
    if (!slider || slider.disabled) {
        return;
    }
    const next = Math.min(100, Math.max(0, Math.round(Number(slider.value) || 0) + deltaPercent));
    if (slider._pipSlider) {
        slider._pipSlider.setValue(next);
    } else {
        slider.value = String(next);
        slider.dispatchEvent(new Event('input', { bubbles: true }));
    }
}

function appendLevelRow(list, item, { nested = false } = {}) {
    const row = document.createElement('div');
    row.className = nested
        ? 'scene-levels-row scene-levels-row--level scene-levels-row--nested'
        : 'scene-levels-row scene-levels-row--level';
    const key = levelEditKey(item);
    const percent = levelToPercent(item.level);
    row.innerHTML = `
        <span class="scene-levels-row-name"></span>
        <span class="scene-levels-row-value">${percent}%</span>
        <span class="scene-levels-row-meta">${nested ? 'Brightness' : ''}</span>
        <div class="scene-levels-level-controls">
            <button type="button" class="scene-levels-nudge" data-dir="-1" aria-label="Nudge brightness down 1 percent">−</button>
            <input type="range" class="scene-levels-slider" min="0" max="100" step="1" aria-label="Brightness" />
            <button type="button" class="scene-levels-nudge" data-dir="1" aria-label="Nudge brightness up 1 percent">+</button>
        </div>
    `;
    row.querySelector('.scene-levels-row-name').textContent = nested
        ? 'Brightness'
        : formatLevelLabel(item);
    const meta = row.querySelector('.scene-levels-row-meta');
    if (!nested) {
        meta.hidden = true;
    }
    const valueLabel = row.querySelector('.scene-levels-row-value');
    const slider = row.querySelector('.scene-levels-slider');
    slider.value = String(percent);
    slider.dataset.key = key;
    slider.dataset.kind = 'level';
    enhanceRangeWithPip(slider, {
        variant: SLIDER_VARIANT_LEVEL,
        onValue: (_raw, formatted) => {
            valueLabel.textContent = formatted;
        },
    });
    row.querySelectorAll('.scene-levels-nudge').forEach((button) => {
        button.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            const dir = Number(button.dataset.dir) || 0;
            nudgeLevelSlider(slider, dir);
        });
    });
    list.appendChild(row);
}

function appendTwColourRow(list, item) {
    const row = document.createElement('label');
    row.className = 'scene-levels-row scene-levels-row--tw';
    const key = levelEditKey(item);
    const kelvin = parseTwKelvin(item.value);
    row.innerHTML = `
        <span class="scene-levels-row-name"></span>
        <span class="scene-levels-row-value">${kelvin}K</span>
        <span class="scene-levels-row-meta">Tuneable white</span>
        <input type="range" class="scene-levels-slider scene-levels-slider--tw" min="${TW_KELVIN_MIN}" max="${TW_KELVIN_MAX}" step="${TW_KELVIN_STEP}" aria-label="Colour temperature" />
    `;
    row.querySelector('.scene-levels-row-name').textContent = formatLevelLabel(item);
    const valueLabel = row.querySelector('.scene-levels-row-value');
    const slider = row.querySelector('.scene-levels-slider');
    slider.value = String(kelvin);
    slider.dataset.key = key;
    slider.dataset.kind = 'tw';
    enhanceRangeWithPip(slider, {
        variant: SLIDER_VARIANT_TW,
        onValue: (_raw, formatted) => {
            valueLabel.textContent = formatted;
        },
    });
    list.appendChild(row);
}

function appendRgbColourRow(list, item) {
    const row = document.createElement('label');
    row.className = 'scene-levels-row scene-levels-row--rgb';
    const key = levelEditKey(item);
    const parsed = parseWrgb(item.value);
    const rgbw = Boolean(parsed && parsed.hex.length === 9);
    const display = parsed ? parsed.hex : String(item.value || '');
    const picker = colourPickerHex(item.value);
    row.innerHTML = `
        <span class="scene-levels-row-name"></span>
        <span class="scene-levels-row-value">${display}</span>
        <span class="scene-levels-row-meta">${rgbw ? 'RGBW colour' : 'RGB colour'}</span>
        <input type="color" class="scene-levels-colour" value="${picker}" aria-label="Colour" />
    `;
    row.querySelector('.scene-levels-row-name').textContent = formatLevelLabel(item);
    const valueLabel = row.querySelector('.scene-levels-row-value');
    const input = row.querySelector('.scene-levels-colour');
    input.dataset.key = key;
    input.dataset.kind = 'rgb';
    if (rgbw && parsed) {
        input.dataset.white = parsed.w.toString(16).padStart(2, '0').toUpperCase();
    }
    input.addEventListener('input', () => {
        const white = input.dataset.white;
        const next = white
            ? formatRgbCommandValue(`#${white}${input.value.replace(/^#/, '')}`, { rgbw: true })
            : formatRgbCommandValue(input.value);
        if (next) {
            valueLabel.textContent = next;
            input.dataset.value = next;
        }
    });
    input.dataset.value = display;
    list.appendChild(row);
}

function appendRgbPlayRow(list, item) {
    const row = document.createElement('div');
    row.className = 'scene-levels-row scene-levels-row--play';
    row.innerHTML = `
        <span class="scene-levels-row-name"></span>
        <span class="scene-levels-row-value"></span>
        <span class="scene-levels-row-meta">Animation (deferred)</span>
    `;
    row.querySelector('.scene-levels-row-name').textContent = formatLevelLabel(item);
    row.querySelector('.scene-levels-row-value').textContent = String(item.value || '');
    list.appendChild(row);
}

function renderLevelsList(definition) {
    const list = levelsPopup.querySelector('.scene-levels-list');
    list.innerHTML = '';

    groupSceneChannelRows(definition).forEach((group) => {
        const wrap = document.createElement('div');
        wrap.className = group.colour && group.level
            ? 'scene-levels-group scene-levels-group--paired'
            : 'scene-levels-group';
        list.appendChild(wrap);

        if (group.colour) {
            if (isTwColourKind(group.colour.kind)) {
                appendTwColourRow(wrap, group.colour);
            } else if (isRgbColourKind(group.colour.kind)) {
                appendRgbColourRow(wrap, group.colour);
            } else if (isRgbPlayKind(group.colour.kind)) {
                appendRgbPlayRow(wrap, group.colour);
            }
        }
        if (group.level) {
            appendLevelRow(wrap, group.level, { nested: Boolean(group.colour) });
        }
    });
}

function readLevelEditsFromPopup() {
    const edits = {};
    levelsPopup.querySelectorAll('.scene-levels-slider[data-kind="level"]').forEach((slider) => {
        edits[slider.dataset.key] = percentToLevel(slider.value);
    });
    return edits;
}

function readTwColourEditsFromPopup() {
    const edits = {};
    levelsPopup.querySelectorAll('.scene-levels-slider[data-kind="tw"]').forEach((slider) => {
        edits[slider.dataset.key] = formatTwCommandValue(slider.value);
    });
    return edits;
}

function readRgbColourEditsFromPopup() {
    const edits = {};
    levelsPopup.querySelectorAll('.scene-levels-colour[data-kind="rgb"]').forEach((input) => {
        const white = input.dataset.white;
        const raw = input.dataset.value || input.value;
        const next = white
            ? formatRgbCommandValue(`#${white}${String(input.value || '').replace(/^#/, '')}`, { rgbw: true })
            : formatRgbCommandValue(raw);
        if (next) {
            edits[input.dataset.key] = next;
        }
    });
    return edits;
}

/**
 * Open the levels editor for explicit multi-NPU bindings (Global merged tiles).
 * `bindings`: [{ host, area, number }, ...]
 */
export function openSceneLevelsForBindings({ name = '', areaName = '', bindings = [] } = {}) {
    const list = (Array.isArray(bindings) ? bindings : [])
        .map((binding) => ({
            host: String(binding.host || '').trim(),
            area: Number(binding.area),
            number: Number(binding.number != null ? binding.number : binding.scene),
        }))
        .filter((binding) => Number.isInteger(binding.number) && binding.number >= 1);
    if (!list.length) {
        return;
    }
    const synthetic = document.createElement('button');
    synthetic.type = 'button';
    synthetic.className = 'scene-button scene-levels-anchor';
    synthetic.hidden = true;
    synthetic.dataset.name = name || `Scene ${list[0].number}`;
    synthetic.dataset.area = String(list[0].area || '');
    synthetic.dataset.scene = String(list[0].number);
    synthetic.dataset.host = list[0].host || '';
    synthetic._sceneBindings = list;
    synthetic._sceneAreaName = areaName || '';
    document.body.appendChild(synthetic);
    openSceneLevelsPopup(synthetic, { detachOnClose: true });
}

async function openSceneLevelsPopup(button, { detachOnClose = false } = {}) {
    const popup = ensureLevelsPopup();
    const scene = sceneNumber(button.dataset);
    if (scene === null) {
        return;
    }

    closeSceneControlMenu(button);
    levelsState = { button, definition: null, saving: false, detachOnClose };
    popup.hidden = false;
    button.classList.add('levels-open');
    positionLevelsPopup(button);

    popup.querySelector('.scene-levels-title').textContent = button.dataset.name || `Scene ${scene}`;
    const bindingHint = Array.isArray(button._sceneBindings) && button._sceneBindings.length > 1
        ? ` · ${button._sceneBindings.length} NPUs`
        : '';
    popup.querySelector('.scene-levels-subtitle').textContent = `${describeSceneButton(button.dataset)}${bindingHint}`;
    popup.querySelector('.scene-levels-list').innerHTML = '';
    popup.querySelector('.scene-levels-save').disabled = true;
    setLevelsStatus('Loading channel levels…');

    try {
        const definition = await loadSceneDefinition(button);
        if (!levelsState || levelsState.button !== button) {
            return;
        }
        levelsState.definition = definition;
        renderLevelsList(definition);
        popup.querySelector('.scene-levels-save').disabled = false;
        const twCount = (definition.twColours || []).length;
        const rgbCount = (definition.rgbColours || []).length;
        const levelCount = (definition.levels || []).length;
        const hostCount = definition.multiHost
            ? (definition.bindings || []).length
            : 0;
        const extras = [
            twCount ? `${twCount} TW` : '',
            rgbCount ? `${rgbCount} RGB` : '',
            hostCount > 1 ? `${hostCount} NPUs` : '',
        ].filter(Boolean);
        const extraNote = extras.length ? ` · ${extras.join(' · ')}` : '';
        setLevelsStatus(
            definition.demo
                ? `${levelCount} demo channels${extraNote} — Save stays local.`
                : `${levelCount} channels${extraNote}`
        );
        positionLevelsPopup(button);
    } catch (error) {
        if (!levelsState || levelsState.button !== button) {
            return;
        }
        setLevelsStatus(error.message || 'Could not load scene levels.', 'error');
        popup.querySelector('.scene-levels-save').disabled = true;
    }
}

function positionLevelsPopup(button) {
    if (!levelsPopup || levelsPopup.hidden) {
        return;
    }
    const panel = levelsPopup.querySelector('.scene-levels-panel');
    const gap = 10;
    const width = panel.offsetWidth || 280;
    const height = panel.offsetHeight || 240;
    let left;
    let top;
    if (!button || !button.isConnected || button.hidden) {
        left = Math.max(12, (window.innerWidth - width) / 2);
        top = Math.max(12, (window.innerHeight - height) / 2);
    } else {
        const rect = button.getBoundingClientRect();
        left = rect.left + (rect.width / 2) - (width / 2);
        top = rect.bottom + gap;
        left = Math.max(12, Math.min(left, window.innerWidth - width - 12));
        if (top + height > window.innerHeight - 12) {
            top = Math.max(12, rect.top - height - gap);
        }
    }
    levelsPopup.style.left = `${Math.round(left)}px`;
    levelsPopup.style.top = `${Math.round(top)}px`;
}

async function saveSceneLevelsFromPopup() {
    if (!levelsState || !levelsState.definition || levelsState.saving) {
        return;
    }
    const { button, definition } = levelsState;
    const withLevels = applyLevelEdits(definition, readLevelEditsFromPopup());
    const withTw = applyTwColourEdits(withLevels, readTwColourEditsFromPopup());
    const edited = applyRgbColourEdits(withTw, readRgbColourEditsFromPopup());
    levelsState.definition = edited;
    levelsState.saving = true;
    const saveBtn = levelsPopup.querySelector('.scene-levels-save');
    saveBtn.disabled = true;
    setLevelsStatus('Saving…');

    try {
        if (isDemoMode() || edited.demo) {
            saveDemoSceneDefinition(edited);
            setLevelsStatus('Saved (demo).', 'ok');
            levelsState.saving = false;
            saveBtn.disabled = false;
            setTimeout(() => closeSceneLevelsPopup(), 450);
            return;
        }

        const bindings = (edited.bindings && edited.bindings.length)
            ? edited.bindings
            : await resolveSceneBindings(button);
        if (!bindings.length) {
            throw new Error('Could not resolve NPU bindings for this scene.');
        }

        // Save sequentially per host so SCNSETACK replies stay unambiguous.
        for (const binding of bindings) {
            const scoped = definitionForHost(edited, binding.host || '');
            const command = buildSceneSetSaveCommand(String(binding.number), scoped);
            if (!command) {
                throw new Error(`Could not build the scene save command for ${binding.host || 'primary'}.`);
            }
            const ackWait = collectGatewayMessages((messages) => messages.some((message) => {
                const text = String(message || '');
                return /^!SCNSETACK,/i.test(text);
            }));
            sendSceneCommand(button, command, binding.host);
            // eslint-disable-next-line no-await-in-loop
            const replies = await ackWait;
            const ack = replies.map((message) => String(message)).find((message) => /^!SCNSETACK,/i.test(message));
            const parts = ack.replace(/;$/, '').split(',');
            const ok = Number(parts[2]) === 1;
            if (!ok) {
                throw new Error(
                    `NPU ${binding.host || 'primary'} did not accept the scene save (token busy or not editable).`
                );
            }
        }
        setLevelsStatus(
            bindings.length > 1 ? `Saved to ${bindings.length} NPUs.` : 'Saved.',
            'ok'
        );
        levelsState.saving = false;
        saveBtn.disabled = false;
        setTimeout(() => closeSceneLevelsPopup(), 450);
    } catch (error) {
        levelsState.saving = false;
        saveBtn.disabled = false;
        setLevelsStatus(error.message || 'Save failed.', 'error');
    }
}

export function closeSceneLevelsPopup() {
    if (levelsState && levelsState.button) {
        levelsState.button.classList.remove('levels-open');
        if (levelsState.detachOnClose && levelsState.button.parentNode) {
            levelsState.button.remove();
        }
    }
    levelsState = null;
    if (!levelsPopup) {
        return;
    }
    levelsPopup.hidden = true;
    levelsPopup.querySelector('.scene-levels-list').innerHTML = '';
    setLevelsStatus('');
}

document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && levelsPopup && !levelsPopup.hidden) {
        closeSceneLevelsPopup();
    }
});

document.addEventListener('pointerdown', (event) => {
    if (!levelsPopup || levelsPopup.hidden || !levelsState) {
        return;
    }
    if (levelsPopup.contains(event.target)) {
        return;
    }
    if (levelsState.button && levelsState.button.contains(event.target)) {
        return;
    }
    closeSceneLevelsPopup();
});

window.addEventListener('resize', () => {
    if (levelsState && levelsState.button) {
        positionLevelsPopup(levelsState.button);
    }
});

function setSceneCatalogLoadingUi(loading) {
    const areaSelect = document.getElementById('edit-scene-area');
    const sceneSelect = document.getElementById('edit-scene-pick');
    const err = document.getElementById('edit-scene-error');
    if (!areaSelect || !sceneSelect) {
        return;
    }
    if (loading) {
        areaSelect.disabled = true;
        sceneSelect.disabled = true;
        areaSelect.innerHTML = '';
        const areaOpt = document.createElement('option');
        areaOpt.value = '';
        areaOpt.textContent = 'Loading areas from NPU…';
        areaSelect.appendChild(areaOpt);
        sceneSelect.innerHTML = '';
        const sceneOpt = document.createElement('option');
        sceneOpt.value = '';
        sceneOpt.textContent = 'Loading scenes…';
        sceneSelect.appendChild(sceneOpt);
        delete areaSelect.dataset.ready;
        delete areaSelect.dataset.catalogSource;
        setSceneManualFieldsVisible(false);
        if (err) {
            err.textContent = '';
        }
        return;
    }
    areaSelect.disabled = false;
    sceneSelect.disabled = false;
}

function setSceneManualFieldsVisible(visible) {
    const ids = [
        'edit-scene-area-manual-label',
        'edit-scene-area-manual',
        'edit-scene-manual-label',
        'edit-scene-manual',
    ];
    ids.forEach((id) => {
        const el = document.getElementById(id);
        if (el) {
            el.hidden = !visible;
        }
    });
}

/** Read area/scene from catalog picks, or manual numbers when the catalog is empty. */
function readSceneEditorBinding() {
    const areaSelect = document.getElementById('edit-scene-area');
    const sceneSelect = document.getElementById('edit-scene-pick');
    const areaManual = document.getElementById('edit-scene-area-manual');
    const sceneManual = document.getElementById('edit-scene-manual');
    const catalogEmpty = getCatalogSource() === 'empty';

    let area = areaSelect ? areaSelect.value.trim() : '';
    let scene = (sceneSelect && sceneSelect.value.trim())
        || document.getElementById('edit-scene-number').value.trim()
        || '';

    if (catalogEmpty || !area || area === '0') {
        const manualArea = areaManual ? areaManual.value.trim() : '';
        if (manualArea) {
            area = manualArea;
        }
    }
    if (catalogEmpty || !scene || scene === '0') {
        const manualScene = sceneManual ? sceneManual.value.trim() : '';
        if (manualScene) {
            scene = manualScene;
        }
    }

    if (!/^\d+$/.test(area) || Number(area) < 1) {
        return {
            area: '',
            scene: '',
            error: catalogEmpty
                ? 'Enter an area number (catalog empty — connect later or type manually).'
                : 'Choose an area from the NPU catalog, or enter an area number.',
        };
    }
    if (scene && scene !== '0' && sceneNumber({ scene }) === null) {
        return {
            area: '',
            scene: '',
            error: catalogEmpty
                ? 'Enter a valid scene number (1–99999).'
                : 'Choose a scene from the list, or enter a valid scene number.',
        };
    }
    return { area: String(Number(area)), scene: scene || '0', error: '' };
}

function openSceneEditor(button) {
    editingButton = button;
    openEditor('sceneeditmenu');
    document.getElementById('edit-scene-name').value = button.dataset.name || '';
    document.getElementById('edit-scene-group-by-area').checked = button.dataset.groupByArea !== 'false';
    document.getElementById('edit-scene-error').textContent = '';
    syncObjectHostPicker('edit-scene-host-field', 'edit-scene-host', button.dataset.host || '');
    document.getElementById('edit-scene-name').focus();
    refreshSceneEditorCatalog(button);
}

/**
 * Load Info levels for the scene’s bound NPU and refresh area/scene pickers.
 * Re-run when the editor NPU host select changes — NPUs do not share catalogs.
 */
function refreshSceneEditorCatalog(button, { force = false } = {}) {
    if (!button) {
        return Promise.resolve(null);
    }
    if (isDemoMode()) {
        useDemoSceneCatalog();
        setSceneCatalogLoadingUi(false);
        syncSceneEditorFields(button);
        return Promise.resolve({ ok: true, skipped: 'demo' });
    }

    // James/FLO-55: collect Vol 3 Info CSV (/info?what=levels) before showing pickers.
    // Do not flash “No areas from NPU yet…” while the catalog is still missing.
    // Offline / empty host fails fast — then manual area/scene fields unlock setup.
    const err = document.getElementById('edit-scene-error');
    if (err) {
        err.textContent = '';
    }
    setSceneCatalogLoadingUi(true);
    const hostBinding = readObjectHostPicker('edit-scene-host', button.dataset.host || '');
    const catalogFilters = catalogFiltersForObjectHost(hostBinding);
    return ensureNpuSceneCatalog(catalogFilters, {
        force: force || Boolean(catalogFilters.host),
    })
        .then((result) => {
            if (!editingButton || editingButton !== button) {
                return result;
            }
            invalidateAreaOptions();
            setSceneCatalogLoadingUi(false);
            syncSceneEditorFields(button);
            if (result && result.ok) {
                return result;
            }
            if (getCatalogSource() === 'empty') {
                if (err) {
                    err.textContent = (result && result.error)
                        || 'NPU catalog unavailable — enter area and scene numbers manually, or use Connection… later.';
                }
            }
            return result;
        })
        .catch((error) => {
            if (!editingButton || editingButton !== button) {
                return;
            }
            setSceneCatalogLoadingUi(false);
            syncSceneEditorFields(button);
            if (err) {
                err.textContent = error.message || String(error);
            }
        });
}

function syncSceneEditorFields(button) {
    ensureAreaOptions(true);

    const known = findScene(button.dataset.scene);
    const areaValue = button.dataset.area && button.dataset.area !== '0'
        ? button.dataset.area
        : (known ? String(known.area) : '');
    const areaSelect = document.getElementById('edit-scene-area');
    const catalogEmpty = getCatalogSource() === 'empty';
    setSceneManualFieldsVisible(catalogEmpty);

    const areaManual = document.getElementById('edit-scene-area-manual');
    const sceneManual = document.getElementById('edit-scene-manual');
    if (areaManual) {
        areaManual.value = areaValue && Number(areaValue) > 0 ? String(Number(areaValue)) : '';
    }
    if (sceneManual) {
        const sceneValue = button.dataset.scene && button.dataset.scene !== '0'
            ? String(Number(button.dataset.scene))
            : '';
        sceneManual.value = sceneValue;
    }

    if (areaValue && [...areaSelect.options].some((option) => option.value === String(Number(areaValue)))) {
        areaSelect.value = String(Number(areaValue));
    } else {
        areaSelect.value = catalogEmpty ? '' : (areaValue || '');
    }
    populateSceneOptions(areaSelect.value, button.dataset.scene);
    document.getElementById('edit-scene-name').value = button.dataset.name || '';
    document.getElementById('edit-scene-group-by-area').checked = button.dataset.groupByArea !== 'false';
    // Keep a prior catalog error if we just failed to load; otherwise clear.
    if (getCatalogSource() !== 'empty') {
        document.getElementById('edit-scene-error').textContent = '';
    }
    syncSceneNumberHint();
}

function closeSceneEditor() {
    closeEditor('sceneeditmenu');
    editingButton = null;
}

function invalidateAreaOptions() {
    const select = document.getElementById('edit-scene-area');
    if (select) {
        delete select.dataset.ready;
        delete select.dataset.catalogSource;
    }
}

function ensureAreaOptions(force = false) {
    const select = document.getElementById('edit-scene-area');
    if (!select) {
        return;
    }
    const source = getCatalogSource();
    if (!force && select.dataset.ready === 'true' && select.dataset.catalogSource === source) {
        return;
    }
    const previous = select.value;
    select.disabled = false;
    select.innerHTML = '';
    const none = document.createElement('option');
    none.value = '';
    if (source === 'empty') {
        none.textContent = 'No areas from NPU…';
    } else if (source === 'live' && listAreas().length === 0) {
        none.textContent = 'NPU returned no areas';
    } else {
        none.textContent = 'Select area…';
    }
    select.appendChild(none);
    listAreas().forEach((area) => {
        const option = document.createElement('option');
        option.value = String(area.number);
        option.textContent = area.name || `Area ${area.number}`;
        select.appendChild(option);
    });
    if (previous && [...select.options].some((option) => option.value === previous)) {
        select.value = previous;
    }
    select.dataset.ready = 'true';
    select.dataset.catalogSource = source;
}

function populateSceneOptions(areaValue, selectedScene) {
    const select = document.getElementById('edit-scene-pick');
    select.innerHTML = '';
    const none = document.createElement('option');
    none.value = '';
    none.textContent = areaValue ? 'Select scene…' : 'Choose an area first';
    select.appendChild(none);

    listScenesForArea(areaValue).forEach((scene) => {
        const option = document.createElement('option');
        option.value = String(scene.number);
        option.textContent = scene.name;
        option.dataset.name = scene.name;
        select.appendChild(option);
    });

    if (selectedScene && [...select.options].some((option) => option.value === String(Number(selectedScene)))) {
        select.value = String(Number(selectedScene));
    } else {
        select.value = '';
    }
    document.getElementById('edit-scene-number').value = select.value || '0';
}

function syncSceneNumberHint() {
    const pick = document.getElementById('edit-scene-pick');
    const sceneManual = document.getElementById('edit-scene-manual');
    const areaSelect = document.getElementById('edit-scene-area');
    const areaManual = document.getElementById('edit-scene-area-manual');
    let scene = pick ? pick.value : '';
    if ((!scene || scene === '0') && sceneManual && sceneManual.value.trim()) {
        scene = sceneManual.value.trim();
    }
    document.getElementById('edit-scene-number').value = scene || '0';
    const hint = document.getElementById('edit-scene-number-hint');
    let areaValue = areaSelect ? areaSelect.value : '';
    if ((!areaValue || areaValue === '0') && areaManual && areaManual.value.trim()) {
        areaValue = areaManual.value.trim();
    }
    const area = findArea(areaValue);
    if (!scene || scene === '0') {
        hint.textContent = getCatalogSource() === 'empty'
            ? 'Enter area and scene numbers manually (no NPU catalog yet).'
            : 'Scene number: —';
        return;
    }
    const areaLabel = area
        ? area.name
        : (areaValue && /^\d+$/.test(areaValue) ? `Area ${Number(areaValue)}` : 'Area');
    hint.textContent = `Scene number: ${String(Number(scene)).padStart(5, '0')} (${areaLabel})`;
}

function sceneRecord(button) {
    return {
        id: Number(button.dataset.id),
        floor: Number(button.dataset.floor),
        x: parseFloat(button.style.left),
        y: parseFloat(button.style.top),
        name: button.dataset.name,
        scene: button.dataset.scene,
        area: button.dataset.area || '0',
        groupByArea: button.dataset.groupByArea !== 'false',
        host: button.dataset.host || '',
    };
}

async function persistScene(button) {
    const result = await hostApi.saveSceneButton(sceneRecord(button));
    if (!result.success) {
        console.error('Failed to save scene button:', result.error);
    }
    return result.success;
}

async function removeScene(button) {
    const id = Number(button.dataset.id);
    const result = await hostApi.deleteSceneButton(id);
    if (!result.success) {
        console.error('Failed to delete scene button:', result.error);
        return false;
    }
    button.remove();
    // Collapse remaining same-area peers onto a tidy grid so the outer box shrinks.
    await reflowPersistAndSyncSceneAreaBoxes();
    return true;
}

/**
 * Re-pack shared area stacks after membership/count changes, persist moved peers,
 * then rebuild outer frames to fit the new layout.
 */
async function reflowPersistAndSyncSceneAreaBoxes(root = document) {
    const moved = reflowSharedSceneAreaGroups(root);
    if (moved.length) {
        await Promise.all(moved.map((element) => persistScene(element)));
    }
    syncSceneAreaBoxes(root);
    return moved;
}

function nextSceneId() {
    const ids = [...document.querySelectorAll('.scene-button')]
        .map((button) => parseInt(button.dataset.id, 10))
        .filter((id) => Number.isInteger(id));
    return ids.length ? Math.max(...ids) + 1 : 1;
}

function fieldValue(id, fallback) {
    const value = document.getElementById(id).value.trim();
    return value || fallback;
}
