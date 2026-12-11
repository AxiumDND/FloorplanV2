import {
    defaultHostForNewPlanObject,
    loadSensorData,
    objectHostMatchesEvent,
    readObjectHostPicker,
    sendOptionsForObjectHost,
    syncObjectHostPicker,
} from './settingsManagement.js';
import './gatewayMessage.js';

const { gatewayMessageText, gatewayMessageHost } = globalThis.ModeFloorplanGatewayMessage;
import { getCurrentFloor, getFloorStage, isGlobalFloorActive, onFloorShown } from './floorManagement.js';
import { openEditor, closeEditor } from './panelControls.js';
import { nextFreePlanPosition } from './planPlacement.js';
import { requirePlanUnlockedToAdd } from './planUnlock.js';
import { hostApi } from './hostApi.js';
import {
    ENABLE_CONTACT_EVENTS,
    SENSOR_DEVICE_CODES,
    describeSensor,
    formatSensorAddress,
    formatSensorDeviceOption,
    parseSensorMessage,
    reportMatchesSensor,
    sensorAddress,
    statusQuery,
} from './sensorChannel.js';

let editingSensor = null;

function isDemoMode() {
    return document.body?.dataset?.demoMode === 'true';
}

export function clearSensors() {
    document.querySelectorAll('.floor-pane .plan-sensor').forEach((element) => element.remove());
}

export function initializeSensors(settingsData) {
    clearSensors();
    loadSensorData(settingsData).forEach((sensor) => {
        const stage = getFloorStage(sensor.floor);
        if (!stage) {
            return;
        }
        const element = createSensorElement(sensor);
        stage.appendChild(element);
        attachSensorInteractions(element);
    });
}

export async function addSensorToCurrentFloor() {
    if (!requirePlanUnlockedToAdd({ onGlobalFloor: isGlobalFloorActive() })) {
        return;
    }

    const floor = getCurrentFloor();
    const stage = getFloorStage(floor);
    if (!stage) {
        console.error('Current floor pane not found.');
        return;
    }

    const placement = nextFreePlanPosition(stage, { left: 42, top: 48 });
    const element = createSensorElement({
        id: nextSensorId(),
        floor,
        left: placement.left,
        top: placement.top,
        name: 'New Sensor',
        address: '0',
        deviceId: '24',
        channel: '1',
        host: defaultHostForNewPlanObject(),
    });
    element.classList.toggle('locked', false);
    stage.appendChild(element);
    attachSensorInteractions(element);
    await persistSensor(element);
    openSensorEditor(element);
}

export function bindSensorEditor() {
    ensureDeviceOptions();

    const hostSelect = document.getElementById('edit-sensor-host');
    if (hostSelect) {
        hostSelect.addEventListener('change', () => {
            if (!editingSensor) {
                return;
            }
            editingSensor.dataset.host = readObjectHostPicker(
                'edit-sensor-host',
                editingSensor.dataset.host || ''
            );
            syncSensorHints();
        });
    }

    const addressInput = document.getElementById('edit-sensor-address');
    if (addressInput) {
        // After the first save the field is a full 3-digit value (maxlength=3). Without
        // select-all, further typing is a no-op on tablet/desktop and feels "stuck".
        let selectOnMouseUp = false;
        addressInput.addEventListener('focus', () => {
            selectOnMouseUp = true;
            requestAnimationFrame(() => addressInput.select());
        });
        addressInput.addEventListener('mouseup', (event) => {
            if (!selectOnMouseUp) {
                return;
            }
            // Keep the initial focus select; later clicks may place the caret.
            event.preventDefault();
            selectOnMouseUp = false;
        });
        addressInput.addEventListener('input', () => {
            const digits = String(addressInput.value || '').replace(/\D/g, '').slice(0, 3);
            if (addressInput.value !== digits) {
                addressInput.value = digits;
            }
            syncSensorHints();
        });
        addressInput.addEventListener('change', syncSensorHints);
    }

    const deviceSelect = document.getElementById('edit-sensor-device-id');
    if (deviceSelect) {
        deviceSelect.addEventListener('input', syncSensorHints);
        deviceSelect.addEventListener('change', syncSensorHints);
    }

    document.getElementById('save-sensor-button').addEventListener('click', async () => {
        if (!editingSensor) {
            return;
        }

        const address = formatSensorAddress(document.getElementById('edit-sensor-address').value);
        const deviceId = String(document.getElementById('edit-sensor-device-id').value || '').trim();
        const error = document.getElementById('edit-sensor-error');
        error.textContent = '';

        if (!address) {
            error.textContent = 'Address must be a three-digit number from 001 to 511.';
            focusSensorAddressField();
            return;
        }
        if (!/^\d+$/.test(deviceId) || Number(deviceId) < 1) {
            error.textContent = 'Choose a sensor device ID.';
            document.getElementById('edit-sensor-device-id').focus();
            return;
        }

        editingSensor.dataset.name = fieldValue('edit-sensor-name', 'New Sensor');
        editingSensor.dataset.address = address;
        editingSensor.dataset.deviceId = String(Number(deviceId));
        editingSensor.dataset.channel = '1';
        editingSensor.dataset.host = readObjectHostPicker(
            'edit-sensor-host',
            editingSensor.dataset.host || ''
        );
        delete editingSensor.dataset.occupied;
        editingSensor.classList.remove('occupied', 'channel-error');
        refreshSensorDisplay(editingSensor);

        const saved = await persistSensor(editingSensor);
        if (saved) {
            querySensorStatus(editingSensor);
            closeSensorEditor();
        }
    });

    document.getElementById('delete-sensor-button').addEventListener('click', async () => {
        if (!editingSensor) {
            return;
        }
        const name = editingSensor.dataset.name || 'this sensor';
        if (!window.confirm(`Remove “${name}” from the plan?`)) {
            return;
        }
        const removed = await removeSensor(editingSensor);
        if (removed) {
            closeSensorEditor();
        }
    });
}

export function bindSensorFeedback() {
    document.addEventListener('tcp-message', (event) => {
        const text = gatewayMessageText(event.detail);
        const host = gatewayMessageHost(event.detail);
        const report = parseSensorMessage(text);
        if (report) {
            applySensorReport({ ...report, host });
        }
    });

    onFloorShown((floor) => {
        resyncSensorsForFloor(floor);
    });

    hostApi.onConnectionStatus((status) => {
        if (!status || status.state !== 'connected' || isDemoMode()) {
            return;
        }
        // Legacy TCP control: enable contact/PIR events on the command socket.
        // HTTP control: each TCP 26 monitor enables $EVTCIN for its host.
        if (status.type === 'tcp') {
            hostApi.sendCommand(ENABLE_CONTACT_EVENTS);
        }
        resyncSensorsForFloor(getCurrentFloor());
    });
}

export function resyncSensorsForFloor(floor) {
    if (isDemoMode()) {
        return;
    }
    const floorNum = Number(floor);
    if (!Number.isInteger(floorNum) || floorNum < 1) {
        return;
    }
    const byHost = new Map();
    document.querySelectorAll(`#floor-pane-${floorNum} .plan-sensor`).forEach((sensor) => {
        const query = statusQuery(sensor.dataset);
        if (!query) {
            return;
        }
        const options = sendOptionsForObjectHost(sensor.dataset.host);
        const key = options.host || '';
        if (!byHost.has(key)) {
            byHost.set(key, []);
        }
        byHost.get(key).push(query);
    });
    byHost.forEach((queries, host) => {
        if (!queries.length) {
            return;
        }
        hostApi.sendCommand(queries.join(''), host ? { host } : {});
    });
}

function applySensorReport(report) {
    if (!report || report.addr == null || report.devcode == null || report.chan == null) {
        return;
    }
    document.querySelectorAll('.plan-sensor').forEach((sensor) => {
        if (!reportMatchesSensor(sensor.dataset, report)) {
            return;
        }
        if (!objectHostMatchesEvent(sensor.dataset.host || '', report.host || '')) {
            return;
        }
        if (report.type === 'status') {
            sensor.classList.toggle('channel-error', report.status !== 0);
            refreshSensorDisplay(sensor);
            return;
        }
        if (report.type === 'pir') {
            if (report.status != null) {
                sensor.classList.toggle('channel-error', report.status !== 0);
            }
            setSensorOccupied(sensor, report.occupied);
        }
    });
}

function setSensorOccupied(sensor, occupied) {
    sensor.dataset.occupied = occupied ? '1' : '0';
    sensor.classList.toggle('occupied', Boolean(occupied));
    refreshSensorDisplay(sensor);
}

function querySensorStatus(sensor) {
    if (isDemoMode()) {
        return;
    }
    const query = statusQuery(sensor.dataset);
    if (!query) {
        return;
    }
    const options = sendOptionsForObjectHost(sensor.dataset.host);
    hostApi.sendCommand(query, options);
}

function createSensorElement(sensor) {
    const element = document.createElement('div');
    element.className = 'plan-sensor';
    element.dataset.id = String(sensor.id);
    element.dataset.floor = String(sensor.floor);
    element.dataset.name = sensor.name || 'New Sensor';
    element.dataset.address = formatSensorAddress(sensor.address) || String(sensor.address || '0');
    element.dataset.deviceId = String(sensor.deviceId || '24');
    element.dataset.channel = '1';
    element.dataset.host = sensor.host || '';
    element.style.left = sensor.left;
    element.style.top = sensor.top;

    const glyph = document.createElement('span');
    glyph.className = 'plan-sensor-glyph';
    element.appendChild(glyph);
    element.appendChild(buildSensorEditChip(element));
    refreshSensorDisplay(element);
    return element;
}

/** Binary plan glyph only: filled person = Occupied, hollow outline = Empty. */
function sensorIconSvg(occupied) {
    if (occupied) {
        return `
            <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="7.2" r="3.1" fill="#f4c56a"/>
                <path d="M6.2 19.2c.4-4.1 2.6-6.2 5.8-6.2s5.4 2.1 5.8 6.2"
                    fill="none" stroke="#f4c56a" stroke-width="2.4" stroke-linecap="round"/>
            </svg>
        `;
    }
    return `
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="7.2" r="3.1" fill="none" stroke="#9aa3ad" stroke-width="1.6"/>
            <path d="M6.2 19.2c.4-4.1 2.6-6.2 5.8-6.2s5.4 2.1 5.8 6.2"
                fill="none" stroke="#9aa3ad" stroke-width="1.6" stroke-linecap="round"/>
        </svg>
    `;
}

function refreshSensorDisplay(sensor) {
    const assigned = sensorAddress(sensor.dataset) !== null;
    const occupied = sensor.dataset.occupied === '1';
    sensor.classList.toggle('unassigned', !assigned);
    sensor.classList.toggle('occupied', occupied);
    sensor.classList.toggle('empty', assigned && !occupied);
    // UI is binary Occupied / Empty only (gateway Triggered/Timeout/Set/Clear collapse here).
    const stateLabel = !assigned
        ? 'Unassigned'
        : occupied
            ? 'Occupied'
            : 'Empty';
    sensor.title = `${sensor.dataset.name || 'Sensor'} — ${stateLabel}`;
    sensor.setAttribute('aria-label', `${sensor.dataset.name || 'Sensor'}, ${stateLabel}`);
    const glyph = sensor.querySelector('.plan-sensor-glyph');
    if (glyph) {
        glyph.innerHTML = sensorIconSvg(occupied);
    }
}

/** Overlapping-squares glyph — same unlock Duplicate control as lights. */
const DUPLICATE_ICON_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">'
    + '<rect x="5.25" y="5.25" width="8" height="8" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.4"/>'
    + '<rect x="2.75" y="2.75" width="8" height="8" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.4"/>'
    + '</svg>';

/**
 * Snapshot of plan-sensor settings for Duplicate (same floor; caller supplies id + offset).
 * Live occupied state is not copied — the copy starts empty until ?INP / events.
 */
export function sensorDuplicateSpec(source, { id, left, top } = {}) {
    const dataset = (source && source.dataset) || {};
    return {
        id,
        floor: Number(dataset.floor),
        left,
        top,
        name: dataset.name || 'New Sensor',
        address: dataset.address || '0',
        deviceId: dataset.deviceId || '24',
        channel: '1',
        host: dataset.host || '',
    };
}

function stopSensorChipPointer(event) {
    event.stopPropagation();
}

function buildSensorEditChip(sensor) {
    const chip = document.createElement('div');
    chip.className = 'light-edit-chip sensor-edit-chip';
    chip.setAttribute('role', 'group');
    chip.setAttribute('aria-label', 'Sensor edit actions');

    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'light-edit-chip-btn sensor-edit-btn';
    edit.title = 'Edit sensor';
    edit.setAttribute('aria-label', 'Edit sensor');
    edit.innerHTML = '<img src="assets/edit.png" alt="" />';

    const divider = document.createElement('span');
    divider.className = 'light-edit-chip-divider';
    divider.setAttribute('aria-hidden', 'true');

    const duplicate = document.createElement('button');
    duplicate.type = 'button';
    duplicate.className = 'light-edit-chip-btn sensor-duplicate-btn';
    duplicate.title = 'Duplicate';
    duplicate.setAttribute('aria-label', 'Duplicate');
    duplicate.innerHTML = DUPLICATE_ICON_SVG;

    edit.addEventListener('mousedown', stopSensorChipPointer);
    edit.addEventListener('pointerdown', stopSensorChipPointer);
    duplicate.addEventListener('mousedown', stopSensorChipPointer);
    duplicate.addEventListener('pointerdown', stopSensorChipPointer);

    edit.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (!sensor.classList.contains('locked')) {
            openSensorEditor(sensor);
        }
    });

    duplicate.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (!sensor.classList.contains('locked')) {
            duplicateSensorOnPlan(sensor);
        }
    });

    chip.append(edit, divider, duplicate);
    return chip;
}

/**
 * Copy plan settings onto a new sensor on the same floor, offset so it does not stack.
 */
async function duplicateSensorOnPlan(source) {
    const stage = source.parentElement;
    if (!stage) {
        return null;
    }

    const originLeft = parseFloat(source.style.left);
    const originTop = parseFloat(source.style.top);
    const placement = nextFreePlanPosition(stage, {
        left: Number.isFinite(originLeft) ? originLeft : 42,
        top: Number.isFinite(originTop) ? originTop : 48,
    });

    const spec = sensorDuplicateSpec(source, {
        id: nextSensorId(),
        left: placement.left,
        top: placement.top,
    });
    const element = createSensorElement(spec);
    element.classList.toggle('locked', source.classList.contains('locked'));

    stage.appendChild(element);
    attachSensorInteractions(element);
    await persistSensor(element);
    querySensorStatus(element);
    return element;
}

function attachSensorInteractions(sensor) {
    sensor.addEventListener('mousedown', (event) => {
        if (
            event.button !== 0
            || sensor.classList.contains('locked')
            || event.target.closest('.plan-edit-btn, .light-edit-chip')
        ) {
            return;
        }

        event.preventDefault();
        const parent = sensor.parentElement;
        const rect = sensor.getBoundingClientRect();
        const parentRect = parent.getBoundingClientRect();
        const shiftX = event.clientX - rect.left;
        const shiftY = event.clientY - rect.top;

        function onMouseMove(moveEvent) {
            const width = parent.clientWidth || parentRect.width;
            const height = parent.clientHeight || parentRect.height;
            const left = ((moveEvent.clientX - shiftX - parentRect.left) / width) * 100;
            const top = ((moveEvent.clientY - shiftY - parentRect.top) / height) * 100;
            sensor.style.left = `${Math.min(100, Math.max(0, left))}%`;
            sensor.style.top = `${Math.min(100, Math.max(0, top))}%`;
        }

        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('mouseup', () => {
            document.removeEventListener('mousemove', onMouseMove);
            persistSensor(sensor);
        }, { once: true });
    });

    sensor.addEventListener('dblclick', (event) => {
        event.stopPropagation();
        if (event.target.closest('.plan-edit-btn, .light-edit-chip')) {
            return;
        }
        if (!sensor.classList.contains('locked')) {
            openSensorEditor(sensor);
        }
    });
}

function ensureDeviceOptions() {
    const select = document.getElementById('edit-sensor-device-id');
    if (!select || select.options.length) {
        return;
    }
    SENSOR_DEVICE_CODES.forEach((item) => {
        const option = document.createElement('option');
        option.value = String(item.code);
        option.textContent = formatSensorDeviceOption(item);
        select.appendChild(option);
    });
}

function syncSensorHints() {
    const hint = document.getElementById('edit-sensor-hint');
    if (!hint) {
        return;
    }
    const draft = {
        address: document.getElementById('edit-sensor-address')?.value,
        deviceId: document.getElementById('edit-sensor-device-id')?.value,
        channel: '1',
    };
    hint.textContent = describeSensor(draft);
}

function focusSensorAddressField() {
    const addressInput = document.getElementById('edit-sensor-address');
    if (!addressInput) {
        return;
    }
    addressInput.focus();
    addressInput.select();
}

function openSensorEditor(sensor) {
    editingSensor = sensor;
    document.getElementById('edit-sensor-error').textContent = '';
    document.getElementById('edit-sensor-name').value = sensor.dataset.name || '';
    // Prefer padded 001–511 when assigned; keep a bare "0" for brand-new sensors so the
    // field is not already maxlength-full before the first edit.
    const assigned = formatSensorAddress(sensor.dataset.address);
    document.getElementById('edit-sensor-address').value = assigned
        || (sensor.dataset.address === '0' ? '' : (sensor.dataset.address || ''));
    ensureDeviceOptions();
    document.getElementById('edit-sensor-device-id').value = String(sensor.dataset.deviceId || '24');
    sensor.dataset.channel = '1';
    syncObjectHostPicker('edit-sensor-host-field', 'edit-sensor-host', sensor.dataset.host || '');
    syncSensorHints();
    openEditor('sensoreditmenu');
    // Address is the field James changes after place/duplicate — focus + select so a
    // second edit is not blocked by a full maxlength=3 value.
    focusSensorAddressField();
}

function closeSensorEditor() {
    closeEditor('sensoreditmenu');
    editingSensor = null;
}

function sensorRecord(sensor) {
    return {
        id: Number(sensor.dataset.id),
        floor: Number(sensor.dataset.floor),
        x: parseFloat(sensor.style.left),
        y: parseFloat(sensor.style.top),
        name: sensor.dataset.name,
        address: sensor.dataset.address,
        deviceId: sensor.dataset.deviceId,
        channel: '1',
        host: sensor.dataset.host || '',
    };
}

async function persistSensor(sensor) {
    const result = await hostApi.saveSensor(sensorRecord(sensor));
    if (!result.success) {
        console.error('Failed to save sensor:', result.error);
        const error = document.getElementById('edit-sensor-error');
        if (error) {
            error.textContent = 'Could not save this sensor.';
        }
    }
    return result.success;
}

async function removeSensor(sensor) {
    const id = Number(sensor.dataset.id);
    const result = await hostApi.deleteSensor(id);
    if (!result.success) {
        console.error('Failed to delete sensor:', result.error);
        const error = document.getElementById('edit-sensor-error');
        if (error) {
            error.textContent = 'Could not delete this sensor.';
        }
        return false;
    }
    sensor.remove();
    return true;
}

function nextSensorId() {
    const ids = [...document.querySelectorAll('.plan-sensor')]
        .map((sensor) => parseInt(sensor.dataset.id, 10))
        .filter((id) => Number.isInteger(id));
    return ids.length ? Math.max(...ids) + 1 : 1;
}

function fieldValue(id, fallback) {
    const value = document.getElementById(id).value.trim();
    return value || fallback;
}
