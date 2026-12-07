import {
    catalogFiltersForObjectHost,
    defaultHostForNewPlanObject,
    getCachedNpuConnection,
    loadAreaScenesButtonData,
    objectHostMatchesEvent,
    readObjectHostPicker,
    resolvedObjectHostKey,
    sendOptionsForObjectHost,
    syncObjectHostPicker,
} from './settingsManagement.js';
import './npuHostBinding.js';
import './gatewayMessage.js';
import {
    getCurrentFloor,
    getFloorStage,
    isGlobalFloorActive,
    onFloorShown,
} from './floorManagement.js';

const { gatewayMessageText, gatewayMessageHost } = globalThis.ModeFloorplanGatewayMessage;
import { openEditor, closeEditor } from './panelControls.js';
import { areaNumber, describeArea } from './scenesButton.js';
import { activateCommand, parseSceneMessage, stateQuery } from './sceneButton.js';
import { hostApi } from './hostApi.js';
import { activateDemoScene, getDemoActiveScene } from './demoSceneSync.js';
import {
    catalogNameKey,
    ensureNpuSceneCatalog,
    findArea,
    findGlobalArea,
    getCatalogSource,
    listAreas,
    listGlobalScenesForArea,
    lookupAreaSceneNames,
    useDemoSceneCatalog,
} from './npuCatalog.js';
import { nextFreePlanPosition } from './planPlacement.js';
import { requirePlanUnlockedToAdd } from './planUnlock.js';

const LIST_ICON_SVG = `
<svg class="scenes-button-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
  <path fill="currentColor" d="M3 3.25h1.5v1.5H3v-1.5zm3 0H13v1.5H6v-1.5zM3 7.25h1.5v1.5H3v-1.5zm3 0H13v1.5H6v-1.5zM3 11.25h1.5v1.5H3v-1.5zm3 0H13v1.5H6v-1.5z"/>
</svg>
`.trim();

let editingButton = null;
let scenesMenuDismissBound = false;
/** Ignore the scenes-button toggle click that can follow a popover pick after DOM rebuild. */
let suppressScenesToggleUntil = 0;

function isDemoMode() {
    return document.body?.dataset?.demoMode === 'true';
}

export function clearAreaScenesButtons() {
    closeAllScenesMenus();
    document.querySelectorAll('.floor-pane .scenes-button').forEach((element) => element.remove());
}

export function initializeAreaScenesButtons(settingsData) {
    clearAreaScenesButtons();
    loadAreaScenesButtonData(settingsData).forEach((button) => {
        const stage = getFloorStage(button.floor);
        if (!stage) {
            return;
        }
        const element = createScenesElement(button);
        stage.appendChild(element);
        attachScenesInteractions(element);
    });
}

export async function addAreaScenesButtonToCurrentFloor() {
    if (!requirePlanUnlockedToAdd({ onGlobalFloor: isGlobalFloorActive() })) {
        return;
    }

    const floor = getCurrentFloor();
    const stage = getFloorStage(floor);
    if (!Number.isInteger(floor) || !stage) {
        console.error('Current floor pane not found.');
        return;
    }

    const placement = nextFreePlanPosition(stage, { left: 45, top: 45 });
    const element = createScenesElement({
        id: nextAreaScenesId(),
        floor,
        left: placement.left,
        top: placement.top,
        area: '0',
        areaKey: '',
        host: defaultHostForNewPlanObject(),
    });
    element.classList.toggle('locked', false);
    stage.appendChild(element);
    attachScenesInteractions(element);
    await persistAreaScenes(element);
    openScenesEditor(element);
}

export function refreshAreaScenesButtons() {
    document.querySelectorAll('.scenes-button').forEach(refreshScenesDisplay);
}

/** Re-fetch the open Scenes editor’s host catalog after a project-wide Info refresh. */
export function resyncOpenAreaScenesEditor({ force = false } = {}) {
    if (!editingButton) {
        return Promise.resolve(null);
    }
    return refreshScenesEditorCatalog(editingButton, { force });
}

export function bindAreaScenesEditor() {
    ensureScenesAreaOptions();

    const hostSelect = document.getElementById('edit-scenes-host');
    if (hostSelect) {
        hostSelect.addEventListener('change', () => {
            if (!editingButton) {
                return;
            }
            editingButton.dataset.host = readObjectHostPicker(
                'edit-scenes-host',
                editingButton.dataset.host || ''
            );
            refreshScenesEditorCatalog(editingButton, { force: true });
        });
    }

    document.getElementById('edit-scenes-area').addEventListener('change', () => {
        syncScenesAreaHint();
    });

    const areaManual = document.getElementById('edit-scenes-area-manual');
    if (areaManual) {
        areaManual.addEventListener('input', () => {
            syncScenesAreaHint();
        });
    }

    document.getElementById('save-scenes-button').addEventListener('click', async () => {
        if (!editingButton) {
            return;
        }

        const { area, areaKey, error } = readScenesEditorBinding();
        if (error) {
            document.getElementById('edit-scenes-error').textContent = error;
            return;
        }

        editingButton.dataset.area = area;
        editingButton.dataset.areaKey = areaKey || '';
        editingButton.dataset.host = readObjectHostPicker(
            'edit-scenes-host',
            editingButton.dataset.host || ''
        );
        editingButton.dataset.activeScene = '';
        refreshScenesDisplay(editingButton);

        if (await persistAreaScenes(editingButton)) {
            seedActiveScene(editingButton);
            closeScenesEditor();
        }
    });

    document.getElementById('delete-scenes-button').addEventListener('click', async () => {
        if (!editingButton) {
            return;
        }
        const label = editingButton.querySelector('.scenes-button-name')?.textContent
            || 'this Scenes button';
        if (!window.confirm(`Remove “${label}” from the plan?`)) {
            return;
        }
        const removed = await removeAreaScenes(editingButton);
        if (removed) {
            closeScenesEditor();
        }
    });
}

export function bindAreaScenesFeedback() {
    document.addEventListener('tcp-message', (event) => {
        const text = gatewayMessageText(event.detail);
        const host = gatewayMessageHost(event.detail);
        const report = parseSceneMessage(text);
        if (report) {
            applyScenesReport({ ...report, host });
        }
    });

    document.addEventListener('demo-scene-activated', (event) => {
        const detail = event.detail || {};
        const area = Number(detail.area);
        const scene = Number(detail.scene);
        if (!Number.isInteger(area) || area < 1 || !Number.isInteger(scene) || scene < 1) {
            return;
        }
        document.querySelectorAll('.scenes-button').forEach((button) => {
            if (Number(button.dataset.area) !== area) {
                return;
            }
            // Demo has no multi-NPU hosts; still keep host-tagged peers aligned when set.
            if (!hostsMatchForButton(button, detail.host || '')) {
                return;
            }
            button.dataset.activeScene = String(scene);
            // Defer rebuild so we are not replacing the item mid-pointerup/click.
            if (button.classList.contains('menu-open')) {
                window.setTimeout(() => {
                    if (button.classList.contains('menu-open')) {
                        refreshScenesPopover(button);
                    }
                }, 0);
            }
        });
    });

    // Mirror scene buttons: seed ?SCN on connect / live-events and when a floor is shown.
    onFloorShown((floor) => {
        resyncAreaScenesButtons(floor);
    });

    let wasConnected = false;
    let wasListening = false;
    hostApi.onConnectionStatus((status) => {
        if (isDemoMode()) {
            wasConnected = false;
            wasListening = false;
            return;
        }
        const connected = status.state === 'connected';
        if (connected && !wasConnected) {
            resyncAreaScenesButtons();
        }
        const listening = status.liveEvents === 'listening';
        if (listening && !wasListening) {
            resyncAreaScenesButtons();
        }
        wasConnected = connected;
        wasListening = listening;
    });
}

/**
 * Seed active-scene state from the gateway (`?SCN,<n>;`) for Scenes popovers.
 * Groups by bound host so multi-NPU projects query each NPU separately — same
 * pattern as floor scene buttons.
 * @param {number|null} [floor] numbered floor only; omit/null = all Scenes buttons
 */
export function resyncAreaScenesButtons(floor = null) {
    if (isDemoMode()) {
        return;
    }
    const floorNum = floor == null ? null : Number(floor);
    const scoped = Number.isInteger(floorNum) && floorNum >= 1;
    const selector = scoped ? `#floor-pane-${floorNum} .scenes-button` : '.scenes-button';
    const byHost = new Map();
    document.querySelectorAll(selector).forEach((button) => {
        collectActiveSceneQueries(button).forEach(({ host, command }) => {
            const key = host || '';
            if (!byHost.has(key)) {
                byHost.set(key, []);
            }
            byHost.get(key).push(command);
        });
    });
    byHost.forEach((queries, host) => {
        if (!queries.length) {
            return;
        }
        hostApi.sendCommand(queries.join(''), host ? { host } : {});
    });
}

function applyScenesReport(report) {
    if (!report) {
        return;
    }
    document.querySelectorAll('.scenes-button').forEach((button) => {
        const area = areaNumber(button.dataset);
        if (area === null) {
            return;
        }
        if (!objectHostMatchesEvent(button.dataset.host || '', report.host || '')) {
            return;
        }
        if (report.area != null && Number(report.area) !== area) {
            return;
        }
        if (report.area == null) {
            const inArea = listScenesForButton(button).some((scene) => (
                Number(scene.number) === Number(report.scene)
            ));
            if (!inArea) {
                return;
            }
        }
        if (report.active) {
            button.dataset.activeScene = String(report.scene);
        } else if (String(button.dataset.activeScene) === String(report.scene)) {
            button.dataset.activeScene = '';
        }
        if (button.classList.contains('menu-open')) {
            refreshScenesPopover(button);
        }
    });
}

function createScenesElement(button) {
    const element = document.createElement('div');
    element.className = 'scenes-button locked';
    element.style.left = button.left;
    element.style.top = button.top;
    element.dataset.id = String(button.id);
    element.dataset.floor = String(button.floor);
    element.dataset.area = String(button.area || '0');
    element.dataset.areaKey = button.areaKey || '';
    element.dataset.host = button.host || '';
    element.dataset.activeScene = '';

    const accent = document.createElement('span');
    accent.className = 'scenes-button-accent';
    accent.setAttribute('aria-hidden', 'true');
    element.appendChild(accent);

    const iconWrap = document.createElement('span');
    iconWrap.innerHTML = LIST_ICON_SVG;
    element.appendChild(iconWrap.firstElementChild);

    const label = document.createElement('span');
    label.className = 'scenes-button-name';
    element.appendChild(label);

    element.appendChild(buildScenesEditButton(element));
    element.appendChild(buildScenesPopover(element));
    refreshScenesDisplay(element);
    seedActiveScene(element);
    return element;
}

function buildScenesEditButton(button) {
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'plan-edit-btn scenes-edit-btn';
    edit.title = 'Edit Scenes button';
    edit.setAttribute('aria-label', 'Edit Scenes button');
    edit.innerHTML = '<img src="assets/edit.png" alt="" />';
    edit.addEventListener('mousedown', (event) => {
        event.stopPropagation();
    });
    edit.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (!button.classList.contains('locked')) {
            openScenesEditor(button);
        }
    });
    return edit;
}

function buildScenesPopover(button) {
    const menu = document.createElement('div');
    menu.className = 'ScenesPopover';
    menu.innerHTML = `
        <div class="ScenesPopover-panel">
            <div class="scenes-popover-list" role="listbox" aria-label="Scenes"></div>
        </div>
    `;
    // Keep popover presses off the plan drag / toggle handlers (touch + mouse).
    menu.addEventListener('pointerdown', (event) => {
        event.stopPropagation();
    });
    menu.addEventListener('pointerup', (event) => {
        event.stopPropagation();
    });
    menu.addEventListener('click', (event) => {
        event.stopPropagation();
    });
    return menu;
}

function attachScenesInteractions(button) {
    ensureScenesMenuDismissListener();

    button.addEventListener('pointerdown', (event) => {
        if (
            event.button !== 0
            || event.target.closest('.plan-edit-btn')
            || event.target.closest('.ScenesPopover')
        ) {
            return;
        }

        if (!button.classList.contains('locked')) {
            event.preventDefault();
            closeScenesMenu(button);
            const parent = button.parentElement;
            const rect = button.getBoundingClientRect();
            const parentRect = parent.getBoundingClientRect();
            const shiftX = event.clientX - rect.left;
            const shiftY = event.clientY - rect.top;

            function onMouseMove(moveEvent) {
                const width = parent.clientWidth || parentRect.width;
                const height = parent.clientHeight || parentRect.height;
                const left = ((moveEvent.clientX - shiftX - parentRect.left) / width) * 100;
                const top = ((moveEvent.clientY - shiftY - parentRect.top) / height) * 100;
                button.style.left = `${Math.min(100, Math.max(0, left))}%`;
                button.style.top = `${Math.min(100, Math.max(0, top))}%`;
            }

            document.addEventListener('pointermove', onMouseMove);
            document.addEventListener('pointerup', () => {
                document.removeEventListener('pointermove', onMouseMove);
                persistAreaScenes(button);
            }, { once: true });
        }
    });

    button.addEventListener('click', (event) => {
        if (
            event.target.closest('.plan-edit-btn')
            || event.target.closest('.ScenesPopover')
        ) {
            return;
        }
        if (!button.classList.contains('locked')) {
            return;
        }
        if (areaNumber(button.dataset) === null) {
            return;
        }
        // Popover pick rebuilds the list; the trailing click can land on the
        // button chrome and would toggle the menu closed — swallow it.
        if (Date.now() < suppressScenesToggleUntil) {
            event.preventDefault();
            event.stopPropagation();
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        if (button.classList.contains('menu-open')) {
            closeScenesMenu(button);
        } else {
            openScenesMenu(button);
        }
    });

    button.addEventListener('dblclick', (event) => {
        event.stopPropagation();
        if (
            event.target.closest('.plan-edit-btn')
            || event.target.closest('.ScenesPopover')
        ) {
            return;
        }
        if (!button.classList.contains('locked')) {
            openScenesEditor(button);
        }
    });
}

function openScenesMenu(button) {
    closeOtherScenesMenus(button);
    button.classList.add('menu-open');
    button.dataset.restoreTitle = button.title || '';
    button.removeAttribute('title');
    seedActiveScene(button);
    refreshScenesPopover(button);
    // Ensure the bound NPU’s Info catalog is cached, then re-list + ?SCN seed.
    ensureScenesCatalogForButton(button)
        .then(() => {
            if (!button.classList.contains('menu-open')) {
                return;
            }
            seedActiveScene(button);
            refreshScenesPopover(button);
            queryActiveScenesForButton(button);
        })
        .catch(() => {
            if (button.classList.contains('menu-open')) {
                queryActiveScenesForButton(button);
            }
        });
}

function closeScenesMenu(button) {
    if (!button || !button.classList.contains('menu-open')) {
        return;
    }
    button.classList.remove('menu-open');
    if (button.dataset.restoreTitle !== undefined) {
        button.title = button.dataset.restoreTitle;
        delete button.dataset.restoreTitle;
    }
}

function closeOtherScenesMenus(except) {
    document.querySelectorAll('.scenes-button.menu-open').forEach((button) => {
        if (button !== except) {
            closeScenesMenu(button);
        }
    });
}

function closeAllScenesMenus() {
    document.querySelectorAll('.scenes-button.menu-open').forEach(closeScenesMenu);
}

function ensureScenesMenuDismissListener() {
    if (scenesMenuDismissBound) {
        return;
    }
    document.addEventListener('pointerdown', (event) => {
        const open = document.querySelector('.scenes-button.menu-open');
        if (!open) {
            return;
        }
        if (open.contains(event.target)) {
            return;
        }
        closeScenesMenu(open);
    }, true);
    scenesMenuDismissBound = true;
}

function resolveAreaRef(button) {
    const hosts = getCachedNpuConnection().hosts || [];
    const area = areaNumber(button.dataset);
    if (area === null) {
        return null;
    }
    const host = button.dataset.host || '';
    // Prefer saved host + area number. Name-key merge is Global’s model; a floor
    // Scenes button is bound to one NPU area and must not inherit primary’s number.
    const byNumber = findGlobalArea(area, host, hosts);
    if (byNumber) {
        return byNumber;
    }
    const key = String(button.dataset.areaKey || '').trim();
    if (key) {
        const byKey = findGlobalArea(key, host, hosts);
        if (byKey) {
            return byKey;
        }
    }
    // Resolve empty host → primary IP so multi-NPU catalogsByHost lookups work
    // (caches are keyed by IP, not '').
    const bindingHost = resolvedObjectHostKey(host) || hosts[0] || host;
    const { areaName } = lookupAreaSceneNames(area, 0, bindingHost || host);
    // Never fall back to active/primary findArea for a non-primary host binding —
    // identical area numbers are different rooms on other NPUs.
    const name = areaName
        || (!host ? (findArea(area)?.name || '') : '')
        || `Area ${area}`;
    return {
        number: area,
        name,
        key: key || String(area),
        bindings: [{ host: bindingHost, number: area }],
    };
}

/**
 * Scope Global-merged scenes to the button’s bound NPU (empty → primary).
 * Single-NPU projects keep the unscoped list.
 * Exported for unit tests.
 */
export function scopeScenesToBoundHost(scenes, boundHost, hosts = []) {
    const hostList = Array.isArray(hosts) ? hosts.filter(Boolean) : [];
    if (hostList.length <= 1) {
        return Array.isArray(scenes) ? scenes : [];
    }
    // Multi-NPU: always resolve empty/missing to primary so we never recall
    // every NPU from a host-bound floor button by accident.
    const connection = {
        host: hostList[0] || '',
        hosts: hostList,
    };
    const bindingApi = globalThis.ModeFloorplanNpuHostBinding;
    const want = bindingApi
        ? bindingApi.resolveObjectHost(boundHost || '', connection)
        : String(boundHost || hostList[0] || '').trim();
    if (!want) {
        return Array.isArray(scenes) ? scenes : [];
    }
    return (Array.isArray(scenes) ? scenes : [])
        .map((scene) => {
            const bindings = (scene.bindings || []).filter((binding) => (
                String(binding.host || '').trim() === want
            ));
            if (!bindings.length) {
                return null;
            }
            const primary = bindings[0];
            return {
                ...scene,
                area: primary.area != null ? primary.area : scene.area,
                number: primary.number != null ? primary.number : scene.number,
                bindings,
            };
        })
        .filter(Boolean);
}

function listScenesForButton(button) {
    const areaRef = resolveAreaRef(button);
    if (!areaRef) {
        return [];
    }
    const hosts = getCachedNpuConnection().hosts || [];
    const scenes = listGlobalScenesForArea(areaRef, hosts);
    // Multi-NPU Global merge builds the catalog; a host-bound plan button
    // recalls like a scene button — only that NPU’s bindings (empty → primary).
    return scopeScenesToBoundHost(scenes, button.dataset.host || '', hosts);
}

function ensureScenesCatalogForButton(button) {
    if (!button || isDemoMode()) {
        return Promise.resolve({ ok: true, skipped: 'demo' });
    }
    const filters = catalogFiltersForObjectHost(button.dataset.host || '');
    // Reuse per-host Info cache; do not force-refresh on every popover open.
    return ensureNpuSceneCatalog(filters, { force: false }).catch((error) => ({
        ok: false,
        error: error && error.message ? error.message : String(error),
    }));
}

/** Build host-grouped ?SCN queries for one Scenes button’s area catalog. */
function collectActiveSceneQueries(button) {
    const out = [];
    const seen = new Set();
    listScenesForButton(button).forEach((scene) => {
        const bindings = Array.isArray(scene.bindings) && scene.bindings.length
            ? scene.bindings
            : [{
                host: button.dataset.host || '',
                number: scene.number,
            }];
        bindings.forEach((binding) => {
            const number = binding.number != null ? binding.number : binding.scene;
            const command = stateQuery({ scene: String(number) });
            if (!command) {
                return;
            }
            const options = sendOptionsForObjectHost(binding.host || button.dataset.host || '');
            const host = options.host || '';
            const key = `${host}|${command}`;
            if (seen.has(key)) {
                return;
            }
            seen.add(key);
            out.push({ host, command });
        });
    });
    return out;
}

function queryActiveScenesForButton(button) {
    if (!button || isDemoMode()) {
        return;
    }
    const byHost = new Map();
    collectActiveSceneQueries(button).forEach(({ host, command }) => {
        const key = host || '';
        if (!byHost.has(key)) {
            byHost.set(key, []);
        }
        byHost.get(key).push(command);
    });
    byHost.forEach((queries, host) => {
        if (!queries.length) {
            return;
        }
        try {
            hostApi.sendCommand(queries.join(''), host ? { host } : {});
        } catch (error) {
            console.error('Scenes button: active-scene query failed', error);
        }
    });
}

function hostsMatchForButton(button, eventHost = '') {
    // No explicit event host (demo / legacy primary string bus) → accept.
    if (!String(eventHost || '').trim()) {
        return true;
    }
    return objectHostMatchesEvent(button.dataset.host || '', eventHost);
}

function sameBoundHost(button, peer) {
    const a = resolvedObjectHostKey(button.dataset.host || '');
    const b = resolvedObjectHostKey((peer && peer.dataset && peer.dataset.host) || '');
    // Single-NPU: resolved keys are both '' — treat as same host.
    return a === b;
}

function refreshScenesPopover(button) {
    const list = button.querySelector('.scenes-popover-list');
    if (!list) {
        return;
    }
    list.innerHTML = '';
    const scenes = listScenesForButton(button);
    if (!scenes.length) {
        const empty = document.createElement('p');
        empty.className = 'scenes-popover-empty';
        empty.textContent = 'No scenes in this area.';
        list.appendChild(empty);
        return;
    }

    const active = String(button.dataset.activeScene || '');
    scenes.forEach((scene) => {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'scenes-popover-item';
        item.setAttribute('role', 'option');
        item.textContent = scene.name || `Scene ${scene.number}`;
        item.dataset.scene = String(scene.number);
        if (active && String(scene.number) === active) {
            item.classList.add('active');
            item.setAttribute('aria-selected', 'true');
        } else {
            item.setAttribute('aria-selected', 'false');
        }
        // pointerup: reliable on touch tablets where a click can be lost if the
        // menu rebuilds; click kept as a mouse/keyboard fallback with dedupe.
        let handled = false;
        const pick = (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (handled) {
                return;
            }
            handled = true;
            suppressScenesToggleUntil = Date.now() + 450;
            recallScenesPick(button, scene);
            // Keep the popover open so the active cyan highlight is visible
            // (matches the approved mockup). Outside pointerdown still dismisses.
            refreshScenesPopover(button);
            window.setTimeout(() => {
                handled = false;
            }, 400);
        };
        item.addEventListener('pointerup', pick);
        item.addEventListener('click', pick);
        list.appendChild(item);
    });
}

function recallScenesPick(button, scene) {
    const area = scene.area != null ? scene.area : button.dataset.area;
    const sceneNum = scene.number;
    button.dataset.activeScene = String(sceneNum);

    // Demo chrome: local recall so lights / peer scene pills update immediately.
    if (isDemoMode()) {
        activateDemoScene({
            area,
            scene: sceneNum,
            name: scene.name,
            source: 'area-scenes',
        });
        markPeerSceneButtons(button, area, sceneNum);
        return;
    }

    const bindings = Array.isArray(scene.bindings) && scene.bindings.length
        ? scene.bindings
        : [{
            host: button.dataset.host || '',
            area: Number(button.dataset.area),
            number: sceneNum,
        }];

    // Optimistic active highlight on matching floor scene buttons until !SCN arrives.
    markPeerSceneButtons(button, area, sceneNum);

    bindings.forEach((binding) => {
        const number = binding.number != null ? binding.number : binding.scene;
        const command = activateCommand({
            scene: String(number),
            area: String(binding.area != null ? binding.area : area),
        });
        if (!command) {
            console.warn('Scenes button: no recall command for', binding);
            return;
        }
        try {
            // Prefer binding host; fall back to the button’s bound NPU.
            hostApi.sendCommand(
                command,
                sendOptionsForObjectHost(binding.host || button.dataset.host || '')
            );
        } catch (error) {
            console.error('Scenes button: sendCommand failed', error);
        }
    });
}

/** Mark floor scene pills in this area so active state is obvious without reopening. */
function markPeerSceneButtons(sourceButton, area, sceneNumber) {
    const areaKey = String(area ?? '');
    const sceneKey = String(sceneNumber ?? '');
    if (!areaKey || !sceneKey) {
        return;
    }
    document.querySelectorAll('.scene-button').forEach((peer) => {
        if (String(peer.dataset.area || '0') !== areaKey) {
            return;
        }
        if (sourceButton && !sameBoundHost(sourceButton, peer)) {
            return;
        }
        const on = String(peer.dataset.scene || '') === sceneKey
            || String(Number(peer.dataset.scene)) === String(Number(sceneKey));
        peer.classList.toggle('active', on);
        if (on) {
            peer.dataset.level = peer.dataset.level && Number(peer.dataset.level) > 0
                ? peer.dataset.level
                : '255';
            peer.dataset.lastLevel = peer.dataset.lastLevel || peer.dataset.level || '255';
        }
    });
    document.querySelectorAll('.scenes-button').forEach((peer) => {
        if (String(peer.dataset.area || '0') !== areaKey) {
            return;
        }
        if (sourceButton && !sameBoundHost(sourceButton, peer)) {
            return;
        }
        peer.dataset.activeScene = sceneKey;
        if (peer.classList.contains('menu-open') && peer !== sourceButton) {
            refreshScenesPopover(peer);
        }
    });
}

function seedActiveScene(button) {
    const area = areaNumber(button.dataset);
    if (area === null) {
        return;
    }
    if (isDemoMode()) {
        const active = getDemoActiveScene(area);
        if (active) {
            button.dataset.activeScene = String(active.scene);
        }
        return;
    }
    // Prefer an already-active floor scene button in the same area + host.
    const peer = [...document.querySelectorAll('.scene-button.active')].find((node) => (
        Number(node.dataset.area) === area
        && sameBoundHost(button, node)
    ));
    if (peer && peer.dataset.scene) {
        button.dataset.activeScene = String(Number(peer.dataset.scene));
    }
}

function refreshScenesDisplay(button) {
    const assigned = areaNumber(button.dataset) !== null;
    button.classList.toggle('unassigned', !assigned);
    const areaName = resolveAreaLabel(button);
    const label = button.querySelector('.scenes-button-name');
    if (label) {
        label.textContent = assigned ? areaName : 'Select area…';
    }
    const tip = assigned
        ? `${areaName} — tap for scenes`
        : 'No area assigned';
    if (button.classList.contains('menu-open')) {
        button.dataset.restoreTitle = tip;
        button.removeAttribute('title');
    } else {
        button.title = tip;
    }
}

function resolveAreaLabel(button) {
    const area = areaNumber(button.dataset);
    if (area === null) {
        return 'Select area…';
    }
    const host = button.dataset.host || '';
    const hosts = getCachedNpuConnection().hosts || [];
    // Prefer explicit host; empty → primary IP so single/multi cache keys align.
    const lookupHost = resolvedObjectHostKey(host) || hosts[0] || host;
    // Host-scoped Info cache — not the active editor catalog (usually primary).
    const { areaName } = lookupAreaSceneNames(area, 0, lookupHost);
    if (areaName) {
        return areaName;
    }
    const ref = resolveAreaRef(button);
    if (ref && ref.name && ref.name !== `Area ${area}`) {
        return ref.name;
    }
    if (!host) {
        const known = findArea(area);
        return describeArea(button.dataset, known ? known.name : '');
    }
    return describeArea(button.dataset, '');
}

function openScenesEditor(button) {
    editingButton = button;
    document.getElementById('edit-scenes-error').textContent = '';
    syncObjectHostPicker('edit-scenes-host-field', 'edit-scenes-host', button.dataset.host || '');
    openEditor('sceneseditmenu');
    document.getElementById('edit-scenes-area').focus();
    refreshScenesEditorCatalog(button);
}

function closeScenesEditor() {
    closeEditor('sceneseditmenu');
    editingButton = null;
}

/**
 * Load Info levels for the Scenes button’s bound NPU and refresh the area picker.
 * Re-run when the editor NPU host select changes — NPUs do not share catalogs.
 */
function refreshScenesEditorCatalog(button, { force = false } = {}) {
    if (!button) {
        return Promise.resolve(null);
    }
    if (isDemoMode()) {
        useDemoSceneCatalog();
        setScenesCatalogLoadingUi(false);
        syncScenesEditorFields(button);
        return Promise.resolve({ ok: true, skipped: 'demo' });
    }

    const err = document.getElementById('edit-scenes-error');
    if (err) {
        err.textContent = '';
    }
    setScenesCatalogLoadingUi(true);
    const hostBinding = readObjectHostPicker('edit-scenes-host', button.dataset.host || '');
    const catalogFilters = catalogFiltersForObjectHost(hostBinding);
    return ensureNpuSceneCatalog(catalogFilters, {
        force: force || Boolean(catalogFilters.host),
    })
        .then((result) => {
            if (!editingButton || editingButton !== button) {
                return result;
            }
            invalidateScenesAreaOptions();
            setScenesCatalogLoadingUi(false);
            syncScenesEditorFields(button);
            if (result && result.ok) {
                return result;
            }
            if (getCatalogSource() === 'empty' && err) {
                err.textContent = (result && result.error)
                    || 'NPU catalog unavailable — enter an area number manually, or use Connection… later.';
            }
            return result;
        })
        .catch((error) => {
            if (!editingButton || editingButton !== button) {
                return;
            }
            setScenesCatalogLoadingUi(false);
            syncScenesEditorFields(button);
            if (err) {
                err.textContent = error.message || String(error);
            }
        });
}

function setScenesCatalogLoadingUi(loading) {
    const areaSelect = document.getElementById('edit-scenes-area');
    if (!areaSelect) {
        return;
    }
    if (loading) {
        areaSelect.disabled = true;
        areaSelect.innerHTML = '';
        const loadingOpt = document.createElement('option');
        loadingOpt.value = '';
        loadingOpt.textContent = 'Loading areas from NPU…';
        areaSelect.appendChild(loadingOpt);
        setScenesManualFieldsVisible(false);
        return;
    }
    areaSelect.disabled = false;
}

function syncScenesEditorFields(button) {
    ensureScenesAreaOptions(true);
    const areaSelect = document.getElementById('edit-scenes-area');
    const catalogEmpty = getCatalogSource() === 'empty';
    setScenesManualFieldsVisible(catalogEmpty);

    const areaValue = button.dataset.area && button.dataset.area !== '0'
        ? String(Number(button.dataset.area))
        : '';
    const areaKey = String(button.dataset.areaKey || '').trim();
    const areaManual = document.getElementById('edit-scenes-area-manual');
    if (areaManual) {
        areaManual.value = areaValue || '';
    }

    let matched = false;
    if (areaKey) {
        const byKey = [...areaSelect.options].find((option) => option.dataset.areaKey === areaKey);
        if (byKey) {
            areaSelect.value = byKey.value;
            matched = true;
        }
    }
    if (!matched && areaValue && [...areaSelect.options].some((option) => option.value === areaValue)) {
        areaSelect.value = areaValue;
        matched = true;
    }
    if (!matched) {
        areaSelect.value = '';
    }

    if (getCatalogSource() !== 'empty') {
        document.getElementById('edit-scenes-error').textContent = '';
    }
    syncScenesAreaHint();
}

function setScenesManualFieldsVisible(visible) {
    const label = document.getElementById('edit-scenes-area-manual-label');
    const input = document.getElementById('edit-scenes-area-manual');
    if (label) {
        label.hidden = !visible;
    }
    if (input) {
        input.hidden = !visible;
    }
}

function invalidateScenesAreaOptions() {
    const select = document.getElementById('edit-scenes-area');
    if (select) {
        delete select.dataset.ready;
        delete select.dataset.catalogSource;
        delete select.dataset.host;
    }
}

function ensureScenesAreaOptions(force = false) {
    const select = document.getElementById('edit-scenes-area');
    if (!select) {
        return;
    }
    const source = getCatalogSource();
    const host = readObjectHostPicker('edit-scenes-host', editingButton?.dataset?.host || '');
    if (
        !force
        && select.dataset.ready === 'true'
        && select.dataset.catalogSource === source
        && select.dataset.host === host
    ) {
        return;
    }
    const previous = select.value;
    const previousKey = select.options[select.selectedIndex]?.dataset?.areaKey || '';
    select.disabled = false;
    select.innerHTML = '';

    const none = document.createElement('option');
    none.value = '';
    const areas = listAreas();
    if (source === 'empty') {
        none.textContent = 'No areas from NPU…';
    } else if (source === 'live' && areas.length === 0) {
        none.textContent = 'NPU returned no areas';
    } else {
        none.textContent = 'Select area…';
    }
    select.appendChild(none);

    areas.forEach((area) => {
        const option = document.createElement('option');
        option.value = String(area.number);
        option.textContent = area.name || `Area ${area.number}`;
        // Keep Global merge identity when the area has a stable name.
        option.dataset.areaKey = catalogNameKey(area.name)
            || `area:${host || 'local'}:${area.number}`;
        select.appendChild(option);
    });

    if (previousKey) {
        const byKey = [...select.options].find((option) => option.dataset.areaKey === previousKey);
        if (byKey) {
            select.value = byKey.value;
        }
    } else if (previous && [...select.options].some((option) => option.value === previous)) {
        select.value = previous;
    }

    select.dataset.ready = 'true';
    select.dataset.catalogSource = source;
    select.dataset.host = host;
}

function readScenesEditorBinding() {
    const select = document.getElementById('edit-scenes-area');
    const manual = document.getElementById('edit-scenes-area-manual');
    let area = select ? select.value : '';
    let areaKey = '';
    if (select && select.selectedIndex >= 0) {
        areaKey = select.options[select.selectedIndex].dataset.areaKey || '';
    }
    if ((!area || area === '0') && manual && !manual.hidden && manual.value.trim()) {
        area = manual.value.trim();
        areaKey = '';
    }
    if (!area || area === '0') {
        return { area: '0', areaKey: '', error: 'Choose an area for this Scenes button.' };
    }
    if (!/^\d+$/.test(area) || Number(area) < 1) {
        return { area: '0', areaKey: '', error: 'Area must be a whole number of 1 or more.' };
    }
    if (!areaKey) {
        const host = readObjectHostPicker(
            'edit-scenes-host',
            editingButton?.dataset?.host || ''
        );
        const { areaName } = lookupAreaSceneNames(Number(area), 0, host);
        const knownName = areaName || (!host ? findArea(area)?.name : '') || '';
        areaKey = knownName
            ? catalogNameKey(knownName)
            : `area:${host || 'local'}:${Number(area)}`;
    }
    return { area: String(Number(area)), areaKey, error: '' };
}

function syncScenesAreaHint() {
    const hint = document.getElementById('edit-scenes-area-hint');
    if (!hint) {
        return;
    }
    const { area, areaKey, error } = readScenesEditorBinding();
    if (error && area === '0') {
        hint.textContent = getCatalogSource() === 'empty'
            ? 'Enter an area number manually (no NPU catalog yet).'
            : 'Area: —';
        return;
    }
    const hosts = getCachedNpuConnection().hosts || [];
    const host = readObjectHostPicker('edit-scenes-host', editingButton?.dataset?.host || '');
    const ref = areaKey
        ? findGlobalArea(areaKey, host, hosts)
        : findGlobalArea(Number(area), host, hosts);
    const { areaName } = lookupAreaSceneNames(Number(area), 0, host);
    const name = areaName
        || (ref && ref.name)
        || (!host ? findArea(area)?.name : '')
        || `Area ${area}`;
    // Floor Scenes buttons are single-NPU; do not advertise Global multi-merge here.
    hint.textContent = `Area ${String(Number(area)).padStart(5, '0')} (${name})`;
}

function areaScenesRecord(button) {
    return {
        id: Number(button.dataset.id),
        floor: Number(button.dataset.floor),
        x: parseFloat(button.style.left),
        y: parseFloat(button.style.top),
        area: button.dataset.area || '0',
        areaKey: button.dataset.areaKey || '',
        host: button.dataset.host || '',
    };
}

async function persistAreaScenes(button) {
    const result = await hostApi.saveAreaScenesButton(areaScenesRecord(button));
    if (!result.success) {
        console.error('Failed to save Scenes button:', result.error);
        const error = document.getElementById('edit-scenes-error');
        if (error) {
            error.textContent = 'Could not save this button.';
        }
    }
    return result.success;
}

async function removeAreaScenes(button) {
    const id = Number(button.dataset.id);
    const result = await hostApi.deleteAreaScenesButton(id);
    if (!result.success) {
        console.error('Failed to delete Scenes button:', result.error);
        const error = document.getElementById('edit-scenes-error');
        if (error) {
            error.textContent = 'Could not delete this button.';
        }
        return false;
    }
    button.remove();
    return true;
}

function nextAreaScenesId() {
    const ids = [...document.querySelectorAll('.scenes-button')]
        .map((button) => parseInt(button.dataset.id, 10))
        .filter((id) => Number.isInteger(id));
    return ids.length ? Math.max(...ids) + 1 : 1;
}
