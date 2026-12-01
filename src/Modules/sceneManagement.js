import { loadSceneButtonData } from './settingsManagement.js';
import { getCurrentFloor, getFloorStage } from './floorManagement.js';
import { openEditor, closeEditor } from './panelControls.js';
import {
    ENABLE_SCENE_EVENTS,
    activateCommand,
    describeScene,
    parseSceneMessage,
    reportMatchesScene,
    sceneNumber,
    stateQuery,
} from './sceneButton.js';
import { findArea, findScene, listAreas, listScenesForArea } from './npuCatalog.js';
import { nextFreePlanPosition } from './planPlacement.js';
import { requirePlanUnlockedToAdd } from './planUnlock.js';
import {
    clearSceneAreaBoxes,
    clampGroupAxisDelta,
    collectSceneDragPeers,
    syncSceneAreaBoxes,
} from './sceneAreaBoxes.js';

let editingButton = null;

export function clearSceneButtons() {
    document.querySelectorAll('.floor-pane .scene-button').forEach((element) => element.remove());
    clearSceneAreaBoxes();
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
    if (!requirePlanUnlockedToAdd()) {
        return;
    }

    const floor = getCurrentFloor();
    const stage = getFloorStage(floor);
    if (!stage) {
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

    document.getElementById('save-scene-button').addEventListener('click', async () => {
        if (!editingButton) {
            return;
        }

        const area = document.getElementById('edit-scene-area').value.trim();
        const scene = document.getElementById('edit-scene-pick').value.trim()
            || document.getElementById('edit-scene-number').value.trim();
        if (!area || area === '0') {
            document.getElementById('edit-scene-error').textContent = 'Choose an area from the NPU catalog.';
            return;
        }
        if (scene !== '0' && sceneNumber({ scene }) === null) {
            document.getElementById('edit-scene-error').textContent = 'Choose a scene that exists in the selected area.';
            return;
        }

        editingButton.dataset.name = fieldValue('edit-scene-name', 'New Scene');
        editingButton.dataset.area = area;
        editingButton.dataset.scene = scene || '0';
        editingButton.dataset.groupByArea = document.getElementById('edit-scene-group-by-area').checked
            ? 'true'
            : 'false';
        resetSceneState(editingButton);
        syncSceneAreaBoxes();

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

export function bindSceneFeedback() {
    document.addEventListener('tcp-message', (event) => {
        applySceneReport(parseSceneMessage(event.detail));
    });

    let wasConnected = false;
    window.myAPI.onConnectionStatus((status) => {
        const connected = status.state === 'connected';
        // Events only reach raw TCP sessions; HTTP buttons update from the hover query and their own activation.
        if (connected && !wasConnected && status.type === 'tcp' && !isDemoMode()) {
            window.myAPI.sendCommand(ENABLE_SCENE_EVENTS);
        }
        wasConnected = connected;
    });
}

function applySceneReport(report) {
    if (!report) {
        return;
    }
    document.querySelectorAll('.scene-button').forEach((button) => {
        if (reportMatchesScene(button.dataset, report)) {
            button.classList.toggle('active', report.active);
            refreshSceneDisplay(button);
        }
    });
}

function querySceneState(button) {
    if (isDemoMode()) {
        return;
    }
    const command = stateQuery(button.dataset);
    if (command) {
        window.myAPI.sendCommand(command);
    }
}

function activateScene(button) {
    // Demo stays local: toggle active among the same area without gateway traffic.
    if (isDemoMode()) {
        const area = String(button.dataset.area || '0');
        document.querySelectorAll('.scene-button').forEach((peer) => {
            if (String(peer.dataset.area || '0') !== area) {
                return;
            }
            peer.classList.toggle('active', peer === button);
            refreshSceneDisplay(peer);
        });
        return;
    }
    const command = activateCommand(button.dataset);
    if (command) {
        window.myAPI.sendCommand(command);
    }
}

function resetSceneState(button) {
    button.classList.remove('active');
    refreshSceneDisplay(button);
}

function refreshSceneDisplay(button) {
    const assigned = sceneNumber(button.dataset) !== null;
    button.classList.toggle('unassigned', !assigned);
    button.querySelector('.scene-button-name').textContent = button.dataset.name;
    const parts = [button.dataset.name, describeSceneButton(button.dataset)];
    if (assigned) {
        parts.push(button.classList.contains('active') ? 'Active' : 'Inactive');
    }
    button.title = parts.join(' - ');
}

function describeSceneButton(data) {
    const scene = sceneNumber(data);
    const area = findArea(data.area);
    if (scene === null) {
        return 'No scene assigned';
    }
    if (area) {
        return `${area.name} · Scene ${scene}`;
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

    const label = document.createElement('span');
    label.className = 'scene-button-name';
    element.appendChild(label);
    element.appendChild(buildSceneEditButton(element));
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
    button.addEventListener('mousedown', (event) => {
        if (
            event.button !== 0
            || button.classList.contains('locked')
            || event.target.closest('.plan-edit-btn')
        ) {
            return;
        }

        event.preventDefault();
        // Shared Area boxes move as one unit: peers keep spacing via a common clamped delta.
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

        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('mouseup', () => {
            document.removeEventListener('mousemove', onMouseMove);
            Promise.all(peers.map((peer) => persistScene(peer))).finally(() => {
                syncSceneAreaBoxes();
            });
        }, { once: true });
    });

    // A locked plan is for using the buttons; unlock to move or edit them.
    button.addEventListener('click', (event) => {
        if (event.target.closest('.plan-edit-btn')) {
            return;
        }
        if (button.classList.contains('locked')) {
            activateScene(button);
        }
    });

    button.addEventListener('mouseenter', () => {
        querySceneState(button);
    });

    button.addEventListener('dblclick', (event) => {
        event.stopPropagation();
        if (event.target.closest('.plan-edit-btn')) {
            return;
        }
        if (!button.classList.contains('locked')) {
            openSceneEditor(button);
        }
    });
}

function openSceneEditor(button) {
    editingButton = button;
    ensureAreaOptions();

    const known = findScene(button.dataset.scene);
    const areaValue = button.dataset.area && button.dataset.area !== '0'
        ? button.dataset.area
        : (known ? String(known.area) : '');
    document.getElementById('edit-scene-area').value = areaValue;
    populateSceneOptions(areaValue, button.dataset.scene);
    document.getElementById('edit-scene-name').value = button.dataset.name || '';
    document.getElementById('edit-scene-group-by-area').checked = button.dataset.groupByArea !== 'false';
    document.getElementById('edit-scene-error').textContent = '';
    syncSceneNumberHint();
    openEditor('sceneeditmenu');
    document.getElementById('edit-scene-name').focus();
}

function closeSceneEditor() {
    closeEditor('sceneeditmenu');
    editingButton = null;
}

function ensureAreaOptions() {
    const select = document.getElementById('edit-scene-area');
    if (!select || select.dataset.ready === 'true') {
        return;
    }
    select.innerHTML = '';
    const none = document.createElement('option');
    none.value = '';
    none.textContent = 'Select area…';
    select.appendChild(none);
    listAreas().forEach((area) => {
        const option = document.createElement('option');
        option.value = String(area.number);
        option.textContent = area.name;
        select.appendChild(option);
    });
    select.dataset.ready = 'true';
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
    const scene = document.getElementById('edit-scene-pick').value;
    document.getElementById('edit-scene-number').value = scene || '0';
    const hint = document.getElementById('edit-scene-number-hint');
    const area = findArea(document.getElementById('edit-scene-area').value);
    if (!scene) {
        hint.textContent = 'Scene number: —';
        return;
    }
    const areaLabel = area ? area.name : 'Area';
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
    };
}

async function persistScene(button) {
    const result = await window.myAPI.saveSceneButton(sceneRecord(button));
    if (!result.success) {
        console.error('Failed to save scene button:', result.error);
    }
    return result.success;
}

async function removeScene(button) {
    const id = Number(button.dataset.id);
    const result = await window.myAPI.deleteSceneButton(id);
    if (!result.success) {
        console.error('Failed to delete scene button:', result.error);
        return false;
    }
    button.remove();
    syncSceneAreaBoxes();
    return true;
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
