import { addLightToCurrentFloor, cancelLightManualModal } from './lightManagement.js';
import { addSceneButtonToCurrentFloor } from './sceneManagement.js';
import { addPageButtonToCurrentFloor, refreshPageButtons } from './pageManagement.js';
import { addAreaScenesButtonToCurrentFloor } from './scenesManagement.js';
import { addPlateToCurrentFloor, closePlatePopup } from './plateManagement.js';
import { addSensorToCurrentFloor } from './sensorManagement.js';
import { showConnectionStatus, syncConnectionIndicatorsFromHosts } from './connectionStatus.js';
import { populateSettingsForm, readHostRows, addHostRow } from './settingsManagement.js';
import { applySessionView, refreshLiveNpuCatalogs } from './sessionView.js';
import { resetDemoSceneLevels } from './sceneManagement.js';
import { getCurrentFloor, isGlobalFloorActive, renderFloors, setFloorBackground, updateFloorNameInputs } from './floorManagement.js';
import {
    setSettingsOpen,
    isSettingsOpen,
    setEditOpen,
    isEditOpen,
    closeAllEditors,
    closeEditor,
    setConnectionModalOpen,
    isConnectionModalOpen,
    isLightManualModalOpen,
} from './panelControls.js';
import { clearAddWhileLockedWarning, showAddWhileLockedWarning } from './planUnlock.js';
import { hostApi } from './hostApi.js';

const GLOBAL_FLOOR_EDIT_MESSAGE =
    'Switch to a plan floor before adding lights, scenes, Scenes buttons, or page buttons. Global is for recalling scenes.';
const GLOBAL_FLOOR_IMAGE_MESSAGE =
    'Switch to a plan floor before loading a floor image. Global has no plan image.';

let isLocked = true;

export function addEventListeners() {
    document.body.dataset.lightsLocked = 'true';

    document.getElementById('add-light-btn').addEventListener('click', () => {
        addLightToCurrentFloor();
    });

    document.getElementById('add-scene-btn').addEventListener('click', () => {
        addSceneButtonToCurrentFloor();
    });

    document.getElementById('add-plate-btn').addEventListener('click', () => {
        addPlateToCurrentFloor();
    });

    document.getElementById('add-sensor-btn').addEventListener('click', () => {
        addSensorToCurrentFloor();
    });

    document.getElementById('add-page-btn').addEventListener('click', () => {
        addPageButtonToCurrentFloor();
    });

    document.getElementById('add-scenes-btn').addEventListener('click', () => {
        addAreaScenesButtonToCurrentFloor();
    });

    document.getElementById('header-minimise-btn').addEventListener('click', () => {
        toggleClassPair('header-bar', 'header-bar-hidden', 'header-bar-visible');
    });

    document.getElementById('footer-edit-btn').addEventListener('click', () => {
        setEditOpen(!isEditOpen());
    });

    document.getElementById('close-edit-btn').addEventListener('click', () => {
        setEditOpen(false);
    });

    document.getElementById('edit-backdrop').addEventListener('click', () => {
        setEditOpen(false);
    });

    document.getElementById('open-settings-btn').addEventListener('click', () => {
        setSettingsOpen(true);
    });

    document.getElementById('close-settings-btn').addEventListener('click', () => {
        setSettingsOpen(false);
    });

    document.getElementById('settings-backdrop').addEventListener('click', () => {
        setSettingsOpen(false);
    });

    document.getElementById('editor-backdrop').addEventListener('click', () => {
        closeAllEditors();
    });

    document.querySelectorAll('.close-editor-btn').forEach((button) => {
        button.addEventListener('click', () => {
            closeEditor(button.dataset.editor);
        });
    });

    document.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') {
            return;
        }
        const platePopup = document.querySelector('.plate-popup:not([hidden])');
        if (platePopup) {
            closePlatePopup();
            return;
        }
        if (isLightManualModalOpen()) {
            cancelLightManualModal();
            return;
        }
        if (isConnectionModalOpen()) {
            setConnectionModalOpen(false);
            return;
        }
        if (isSettingsOpen()) {
            setSettingsOpen(false);
            return;
        }
        if (isEditOpen()) {
            setEditOpen(false);
            return;
        }
        closeAllEditors();
    });

    document.getElementById('open-connection-btn').addEventListener('click', () => {
        // Match demo-offline gates: Connection UI only after New / Open (real project).
        if (document.body.dataset.demoMode === 'true') {
            return;
        }
        setConnectionModalOpen(true);
    });

    document.getElementById('close-connection-modal-btn').addEventListener('click', () => {
        setConnectionModalOpen(false);
    });

    document.getElementById('connection-modal-backdrop').addEventListener('click', () => {
        setConnectionModalOpen(false);
    });

    document.getElementById('add-npu-host-btn').addEventListener('click', () => {
        addHostRow('');
        const inputs = document.querySelectorAll('#npu-host-list .npu-host-input');
        const last = inputs[inputs.length - 1];
        if (last) {
            last.focus();
        }
    });

    document.getElementById('saveSettingsButton').addEventListener('click', async () => {
        const connectionType = document.getElementById('connection-type').value;
        const { hosts, activeHost } = readHostRows();
        const username = document.getElementById('username').value;
        const passwordInput = document.getElementById('password');
        const clearPassword = document.getElementById('clear-password');
        const result = await hostApi.saveGeneralSettings(
            activeHost,
            username,
            passwordInput.value,
            connectionType,
            clearPassword.checked,
            hosts
        );

        if (!result.success) {
            console.error('Failed to save general settings:', result.error);
            showConnectionStatus({ state: 'error', message: result.error });
            return;
        }
        passwordInput.value = '';
        populateSettingsForm(result.data);
        syncConnectionIndicatorsFromHosts();
        setConnectionModalOpen(false);
    });

    document.getElementById('test-connection-btn').addEventListener('click', async () => {
        if (document.body.dataset.demoMode === 'true') {
            showConnectionStatus({
                state: 'disconnected',
                message: 'Demo mode — fake data only (no NPU connection)',
            });
            return;
        }

        const button = document.getElementById('test-connection-btn');
        const connectionType = document.getElementById('connection-type').value;
        const { activeHost: ip } = readHostRows();
        const username = document.getElementById('username').value;
        const password = document.getElementById('password').value;

        button.disabled = true;
        button.dataset.result = 'pending';
        button.textContent = 'Testing…';
        showConnectionStatus({
            state: 'connecting',
            type: connectionType,
            host: ip,
            message: '',
        });

        const result = await hostApi.testConnection(ip, username, password, connectionType);
        button.disabled = false;

        if (!result.success) {
            button.dataset.result = 'fail';
            button.textContent = 'Test connection';
            showConnectionStatus({ state: 'error', type: connectionType, host: ip, message: result.error });
            return;
        }

        const payload = result.data || {};
        const status = payload.status || { state: 'error', message: 'No response from connection test.' };
        button.dataset.result = payload.ok ? 'ok' : 'fail';
        button.textContent = 'Test connection';
        showConnectionStatus(status);
    });

    document.getElementById('number-of-Floors').addEventListener('change', (event) => {
        const numFloors = parseInt(event.target.value, 10);
        if (!Number.isInteger(numFloors) || numFloors < 1) {
            return;
        }
        updateFloorNameInputs(numFloors);
    });

    document.getElementById('save-floor-names-btn').addEventListener('click', async () => {
        const numFloors = parseInt(document.getElementById('number-of-Floors').value, 10);
        if (!Number.isInteger(numFloors) || numFloors < 1) {
            console.error('Failed to save floor names: invalid floor count');
            return;
        }
        const floorNames = [];
        for (let i = 1; i <= numFloors; i++) {
            const input = document.getElementById(`floor-name-${i}`);
            floorNames.push(input ? input.value : `Floor ${i}`);
        }
        const globalToggle = document.getElementById('show-global-floor');
        const globalEnabled = globalToggle ? globalToggle.checked : true;

        const result = await hostApi.saveFloorSettings(numFloors, floorNames, globalEnabled);
        if (!result.success) {
            console.error('Failed to save floor names:', result.error);
            return;
        }
        // Prefer the saved session view so top-bar buttons match persisted floors.
        if (result.data) {
            applySessionView(result.data);
        } else {
            renderFloors(numFloors, floorNames, globalEnabled);
            refreshPageButtons();
        }
    });

    document.getElementById('load-image-btn').addEventListener('click', () => {
        if (isGlobalFloorActive()) {
            showAddWhileLockedWarning(GLOBAL_FLOOR_IMAGE_MESSAGE);
            return;
        }
        clearAddWhileLockedWarning();
        document.getElementById('image-loader').click();
    });

    document.getElementById('image-loader').addEventListener('change', async (event) => {
        const file = event.target.files && event.target.files[0];
        event.target.value = '';
        if (!file) {
            return;
        }

        const floor = getCurrentFloor();
        if (!Number.isInteger(floor)) {
            showAddWhileLockedWarning(GLOBAL_FLOOR_IMAGE_MESSAGE);
            return;
        }
        const result = await hostApi.copyFloorImage(floor, hostApi.pathForFile(file));
        if (!result.success) {
            console.error('Failed to load floor image:', result.error);
            return;
        }
        setFloorBackground(floor, { refresh: true });
    });

    document.getElementById('lockButton').addEventListener('click', () => {
        setLightsLocked(!isLocked);
    });

    document.getElementById('refresh-npu-data-btn').addEventListener('click', async () => {
        const button = document.getElementById('refresh-npu-data-btn');
        const status = document.getElementById('refresh-npu-data-status');
        if (document.body.dataset.demoMode === 'true') {
            if (status) {
                status.textContent = 'Demo mode — fake data only (no NPU refresh).';
            }
            return;
        }
        if (button) {
            button.disabled = true;
        }
        if (status) {
            status.textContent = 'Refreshing…';
        }
        try {
            const result = await refreshLiveNpuCatalogs({ force: true });
            if (!status) {
                return;
            }
            if (result.ok) {
                status.textContent = 'Data refreshed.';
                return;
            }
            status.textContent = result.error || 'Refresh failed.';
        } catch (error) {
            if (status) {
                status.textContent = error.message || 'Refresh failed.';
            }
        } finally {
            if (button) {
                button.disabled = false;
            }
        }
    });

    document.getElementById('new-project-btn').addEventListener('click', async () => {
        const result = await hostApi.newProject();
        await handleProjectResult(result, 'create new project');
    });

    document.getElementById('open-project-btn').addEventListener('click', async () => {
        const result = await hostApi.openProject();
        await handleProjectResult(result, 'open project');
    });

    document.getElementById('save-project-btn').addEventListener('click', async () => {
        const result = await hostApi.saveProject();
        await handleProjectResult(result, 'save project');
    });

    document.getElementById('save-project-as-btn').addEventListener('click', async () => {
        const result = await hostApi.saveProjectAs();
        await handleProjectResult(result, 'save project');
    });

    document.getElementById('show-demo-btn').addEventListener('click', async () => {
        resetDemoSceneLevels();
        const result = await hostApi.loadDemo();
        await handleProjectResult(result, 'load demo data');
    });

    document.getElementById('open-npu-debug-btn').addEventListener('click', async () => {
        const result = await hostApi.openNpuDebug();
        if (!result.success) {
            console.error('Failed to open NPU debug window:', result.error);
        }
    });

    document.getElementById('check-updates-btn').addEventListener('click', async () => {
        const status = document.getElementById('update-status');
        if (status) {
            status.textContent = 'Checking for updates…';
        }
        const result = await hostApi.checkForUpdates();
        if (!result.success) {
            if (status) {
                status.textContent = result.error || 'Update check failed';
            }
            return;
        }
        if (status) {
            if (result.data && result.data.skipped && result.data.reason === 'not-packaged') {
                status.textContent = 'Update checks run in packaged builds only.';
            } else if (result.data && result.data.error) {
                status.textContent = result.data.error;
            } else {
                status.textContent = 'Update check finished.';
            }
        }
    });

    const exitAppBtn = document.getElementById('exit-app-btn');
    if (exitAppBtn) {
        exitAppBtn.addEventListener('click', async () => {
            if (typeof hostApi.exitApp !== 'function') {
                return;
            }
            const result = await hostApi.exitApp();
            if (!result.success) {
                console.error('Failed to close app:', result.error);
                showConnectionStatus({ state: 'error', message: result.error || 'Failed to close app' });
            }
        });
    }
}

async function handleProjectResult(result, action) {
    if (!result.success) {
        console.error(`Failed to ${action}:`, result.error);
        showConnectionStatus({ state: 'error', message: result.error || `Failed to ${action}` });
        return;
    }
    if (!result.data || result.data.cancelled) {
        return;
    }
    applySessionView(result.data);
    const status = await hostApi.getConnectionStatus();
    if (status.success) {
        showConnectionStatus(status.data);
    }
}

function setLightsLocked(locked) {
    isLocked = locked;
    document.body.dataset.lightsLocked = locked ? 'true' : 'false';
    document.getElementById('lockButton').textContent = locked ? 'Unlock' : 'Lock';
    if (!locked) {
        clearAddWhileLockedWarning();
    }
    document.querySelectorAll('.scene-button').forEach((button) => {
        button.classList.toggle('locked', locked);
    });
    document.querySelectorAll('.page-button').forEach((button) => {
        button.classList.toggle('locked', locked);
    });
    document.querySelectorAll('.scenes-button').forEach((button) => {
        button.classList.toggle('locked', locked);
    });
    document.querySelectorAll('.wall-plate').forEach((plate) => {
        plate.classList.toggle('locked', locked);
    });
    document.querySelectorAll('.plan-sensor').forEach((sensor) => {
        sensor.classList.toggle('locked', locked);
    });
    document.querySelectorAll('.light').forEach((light) => {
        light.classList.toggle('locked', locked);
    });
}

function toggleClassPair(elementId, hiddenClass, visibleClass) {
    const element = document.getElementById(elementId);
    const isHidden = element.classList.contains(hiddenClass);
    element.classList.toggle(hiddenClass, !isHidden);
    element.classList.toggle(visibleClass, isHidden);
}
