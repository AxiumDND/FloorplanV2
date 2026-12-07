import {
    catalogFiltersForObjectHost,
    defaultHostForNewPlanObject,
    loadPlateData,
    objectHostMatchesEvent,
    readObjectHostPicker,
    resolvedObjectHostKey,
    sendOptionsForObjectHost,
    syncObjectHostPicker,
} from './settingsManagement.js';
import './gatewayMessage.js';

const { gatewayMessageText, gatewayMessageHost } = globalThis.ModeFloorplanGatewayMessage;
import { getCurrentFloor, getFloorStage } from './floorManagement.js';
import { openEditor, closeEditor } from './panelControls.js';
import { nextFreePlanPosition } from './planPlacement.js';
import { requirePlanUnlockedToAdd } from './planUnlock.js';
import { formatAddress } from './deviceCodes.js';
import {
    ensureNpuSceneCatalog,
    findArea,
    getCatalogSource,
    listAreas,
    useDemoSceneCatalog,
} from './npuCatalog.js';
import { hostApi } from './hostApi.js';
import {
    getCachedCatalog,
    listCachedPlates,
    refreshNpuCircuitCatalog,
    useDemoNamesCatalog,
} from './npuInfoNames.js';
import {
    BUTTON_HOLD_MS,
    ENABLE_DISPLAY_EVENTS,
    PLATE_DEVICE_CODES,
    PLATE_LAYOUTS,
    buttonDisplayName,
    buttonPotColour,
    colourQuery,
    demoButtonFaces,
    describePlate,
    formatPlateAddress,
    holdOnCommand,
    layoutButtons,
    layoutLabel,
    normalizePlateLayout,
    parsePlateMessage,
    plateAddress,
    plateCallouts,
    plateColumnLayout,
    plateDeviceCode,
    pressOnCommand,
    releaseCommands,
    reportMatchesPlate,
    statusQuery,
    styleQuery,
    textQuery,
} from './plateButton.js';
import {
    activateDemoSceneFromPlate,
    demoPlateButtonForSceneName,
    getDemoActiveScene,
} from './demoSceneSync.js';

let editingPlate = null;
let platePopup = null;
let popupPlate = null;
/** @type {{ plate: HTMLElement, btn: number, held: boolean, timer: ReturnType<typeof setTimeout>|null }|null} */
let activeButtonPress = null;
/** Demo only: last-activated / currently set button mode (sticky green On-colour slit). */
let demoModeSetBtn = null;
let demoSceneListenerBound = false;
/** @type {ResizeObserver|null} */
let plateCalloutResizeObserver = null;
/** @type {number|null} */
let plateCalloutRedrawRaf = null;
/** @type {Map<string, { name: string, text: string, colour: number }>} */
const buttonFaceCache = new Map();

function isDemoMode() {
    return document.body?.dataset?.demoMode === 'true';
}

function faceKey(addr, device, btn, host = '') {
    const hostKey = resolvedObjectHostKey(host);
    return hostKey ? `${hostKey}|${addr}|${device}|${btn}` : `${addr}|${device}|${btn}`;
}

function readFace(addr, device, btn, host = '') {
    return buttonFaceCache.get(faceKey(addr, device, btn, host)) || null;
}

function writeFace(addr, device, btn, patch, host = '') {
    const key = faceKey(addr, device, btn, host);
    const prev = buttonFaceCache.get(key) || { name: '', text: '', colour: 9 };
    buttonFaceCache.set(key, { ...prev, ...patch });
    return buttonFaceCache.get(key);
}

function clearFacesForPlate(plate) {
    const addr = plateAddress(plate);
    const device = plateDeviceCode(plate);
    if (addr === null || device === null) {
        return;
    }
    const hostKey = resolvedObjectHostKey(plate && plate.host);
    const prefix = hostKey ? `${hostKey}|${addr}|${device}|` : `${addr}|${device}|`;
    [...buttonFaceCache.keys()].forEach((key) => {
        if (key.startsWith(prefix)) {
            buttonFaceCache.delete(key);
        }
    });
}

export function clearPlates() {
    closePlatePopup();
    document.querySelectorAll('.floor-pane .wall-plate').forEach((element) => element.remove());
}

export function initializePlates(settingsData) {
    clearPlates();
    loadPlateData(settingsData).forEach((plate) => {
        const stage = getFloorStage(plate.floor);
        if (!stage) {
            return;
        }
        const element = createPlateElement(plate);
        stage.appendChild(element);
        attachPlateInteractions(element);
    });
}

export async function addPlateToCurrentFloor() {
    if (!requirePlanUnlockedToAdd()) {
        return;
    }

    const floor = getCurrentFloor();
    const stage = getFloorStage(floor);
    if (!stage) {
        console.error('Current floor pane not found.');
        return;
    }

    const placement = nextFreePlanPosition(stage, { left: 40, top: 40 });
    const element = createPlateElement({
        id: nextPlateId(),
        floor,
        left: placement.left,
        top: placement.top,
        name: 'New Plate',
        address: '0',
        deviceId: '2',
        area: '0',
        layout: '5',
        host: defaultHostForNewPlanObject(),
    });
    element.classList.toggle('locked', false);
    stage.appendChild(element);
    attachPlateInteractions(element);
    await persistPlate(element);
    openPlateEditor(element);
}

export function bindPlateEditor() {
    ensureLayoutOptions();
    ensureDeviceOptions();

    const hostSelect = document.getElementById('edit-plate-host');
    if (hostSelect) {
        hostSelect.addEventListener('change', () => {
            if (!editingPlate) {
                return;
            }
            editingPlate.dataset.host = readObjectHostPicker('edit-plate-host', editingPlate.dataset.host || '');
            refreshPlateEditorCatalog(editingPlate, { force: true });
        });
    }

    document.getElementById('edit-plate-area').addEventListener('change', () => {
        populatePlateAddressOptions(
            document.getElementById('edit-plate-area').value,
            document.getElementById('edit-plate-address').value
        );
        syncPlateHints();
    });

    const plateAreaManual = document.getElementById('edit-plate-area-manual');
    if (plateAreaManual) {
        plateAreaManual.addEventListener('input', () => {
            syncPlateHints();
        });
    }

    document.getElementById('edit-plate-address-pick').addEventListener('change', () => {
        const pick = document.getElementById('edit-plate-address-pick');
        const selected = pick.options[pick.selectedIndex];
        if (!selected || !selected.value) {
            return;
        }
        document.getElementById('edit-plate-address').value = selected.dataset.address || selected.value;
        if (selected.dataset.deviceId) {
            document.getElementById('edit-plate-device-id').value = selected.dataset.deviceId;
        }
        if (selected.dataset.name) {
            document.getElementById('edit-plate-name').value = selected.dataset.name;
        }
        syncPlateHints();
    });

    document.getElementById('edit-plate-address').addEventListener('input', () => {
        syncPlateHints();
    });

    document.getElementById('edit-plate-layout').addEventListener('change', () => {
        syncPlateHints();
    });

    document.getElementById('save-plate-button').addEventListener('click', async () => {
        if (!editingPlate) {
            return;
        }

        const address = formatPlateAddress(document.getElementById('edit-plate-address').value);
        const area = readPlateAreaValue();
        const deviceId = String(document.getElementById('edit-plate-device-id').value || '').trim();
        const layout = normalizePlateLayout(document.getElementById('edit-plate-layout').value);
        const error = document.getElementById('edit-plate-error');
        error.textContent = '';

        if (!address) {
            error.textContent = 'Address must be a three-digit number from 001 to 511.';
            document.getElementById('edit-plate-address').focus();
            return;
        }
        if (!area) {
            error.textContent = getCatalogSource() === 'empty'
                ? 'Enter an area number (catalog empty — connect later or type manually).'
                : 'Choose an area from the available list, or enter an area number.';
            const focusId = getCatalogSource() === 'empty' ? 'edit-plate-area-manual' : 'edit-plate-area';
            const focusEl = document.getElementById(focusId);
            if (focusEl) {
                focusEl.focus();
            }
            return;
        }
        if (!/^\d+$/.test(deviceId) || Number(deviceId) < 1) {
            error.textContent = 'Choose a plate device ID.';
            document.getElementById('edit-plate-device-id').focus();
            return;
        }

        editingPlate.dataset.name = fieldValue('edit-plate-name', 'New Plate');
        editingPlate.dataset.address = address;
        editingPlate.dataset.deviceId = String(Number(deviceId));
        editingPlate.dataset.area = area;
        editingPlate.dataset.layout = layout;
        editingPlate.dataset.host = readObjectHostPicker('edit-plate-host', editingPlate.dataset.host || '');
        refreshPlateDisplay(editingPlate);
        clearFacesForPlate(editingPlate.dataset);

        const saved = await persistPlate(editingPlate);
        if (saved) {
            queryPlateFaces(editingPlate);
            closePlateEditor();
        }
    });

    document.getElementById('delete-plate-button').addEventListener('click', async () => {
        if (!editingPlate) {
            return;
        }
        const name = editingPlate.dataset.name || 'this plate';
        if (!window.confirm(`Remove “${name}” from the plan?`)) {
            return;
        }
        const removed = await removePlate(editingPlate);
        if (removed) {
            closePlateEditor();
        }
    });
}

export function bindPlateFeedback() {
    document.addEventListener('tcp-message', (event) => {
        const text = gatewayMessageText(event.detail);
        const host = gatewayMessageHost(event.detail);
        const report = parsePlateMessage(text);
        if (report) {
            applyPlateReport({ ...report, host });
        }
    });

    hostApi.onConnectionStatus((status) => {
        if (!status || status.state !== 'connected' || isDemoMode()) {
            return;
        }
        // Legacy TCP control: enable display events on the command socket (primary).
        // HTTP control: each TCP 26 monitor enables $EVTDIS for its host.
        if (status.type === 'tcp') {
            hostApi.sendCommand(ENABLE_DISPLAY_EVENTS);
        }
        resyncPlateFaces();
    });
}

function resyncPlateFaces() {
    if (isDemoMode()) {
        return;
    }
    const byHost = new Map();
    document.querySelectorAll('.wall-plate').forEach((plate) => {
        // BTNTEXT + BTNCOLR via ?BTN; BTNSTYLE kept as name fallback only.
        const status = statusQuery(plate.dataset);
        const style = styleQuery(plate.dataset);
        const parts = [status, style].filter(Boolean);
        if (!parts.length) {
            return;
        }
        const options = sendOptionsForObjectHost(plate.dataset.host);
        const key = options.host || '';
        if (!byHost.has(key)) {
            byHost.set(key, []);
        }
        byHost.get(key).push(...parts);
    });
    byHost.forEach((queries, host) => {
        if (!queries.length) {
            return;
        }
        hostApi.sendCommand(queries.join(''), host ? { host } : {});
    });
}

function applyPlateReport(report) {
    if (!report || report.addr == null || report.devcode == null) {
        return;
    }
    const host = report.host || '';
    if (report.type === 'colour' && report.btn != null) {
        writeFace(report.addr, report.devcode, report.btn, { colour: report.colour }, host);
    } else if (report.type === 'text' && report.btn != null) {
        // BTNTEXT is the button name.
        writeFace(report.addr, report.devcode, report.btn, { text: report.text || '' }, host);
    } else if (report.type === 'style' && report.btn != null) {
        // Keep BTNSTYLE as fallback caption when BTNTEXT is blank.
        writeFace(report.addr, report.devcode, report.btn, { name: report.name || '' }, host);
    } else {
        return;
    }

    if (
        popupPlate
        && reportMatchesPlate(popupPlate.dataset, report)
        && objectHostMatchesEvent(popupPlate.dataset.host || '', host)
    ) {
        // Avoid tearing down buttons mid press/hold.
        if (activeButtonPress) {
            refreshPlatePopupFaceStyles(popupPlate);
        } else {
            renderPlatePopupButtons(popupPlate);
        }
    }
}

function queryPlateFaces(plate) {
    if (isDemoMode()) {
        return;
    }
    const status = statusQuery(plate.dataset);
    const colour = colourQuery(plate.dataset);
    const text = textQuery(plate.dataset);
    const style = styleQuery(plate.dataset);
    const command = [status, colour, text, style].filter(Boolean).join('');
    if (command) {
        hostApi.sendCommand(command, sendOptionsForObjectHost(plate.dataset.host));
    }
}

function ensureLayoutOptions() {
    const select = document.getElementById('edit-plate-layout');
    if (!select || select.options.length) {
        return;
    }
    PLATE_LAYOUTS.forEach((layout) => {
        const option = document.createElement('option');
        option.value = layout.id;
        option.textContent = layout.label;
        select.appendChild(option);
    });
}

function ensureDeviceOptions() {
    const select = document.getElementById('edit-plate-device-id');
    if (!select || select.dataset.ready === 'true') {
        return;
    }
    select.innerHTML = '';
    PLATE_DEVICE_CODES.forEach((item) => {
        const option = document.createElement('option');
        option.value = String(item.code);
        option.textContent = `${String(item.code).padStart(2, '0')} — ${item.product}`;
        select.appendChild(option);
    });
    select.dataset.ready = 'true';
}

function setPlateManualAreaVisible(visible) {
    const label = document.getElementById('edit-plate-area-manual-label');
    const input = document.getElementById('edit-plate-area-manual');
    if (label) {
        label.hidden = !visible;
    }
    if (input) {
        input.hidden = !visible;
    }
}

/** Catalog area pick, or manual number when the NPU catalog is empty. */
function readPlateAreaValue() {
    const select = document.getElementById('edit-plate-area');
    const manual = document.getElementById('edit-plate-area-manual');
    let area = select ? select.value.trim() : '';
    if ((!area || area === '0') && manual && manual.value.trim()) {
        area = manual.value.trim();
    }
    if (!/^\d+$/.test(area) || Number(area) < 1) {
        return '';
    }
    return String(Number(area));
}

function ensureAreaOptions(selected = '') {
    const select = document.getElementById('edit-plate-area');
    if (!select) {
        return;
    }
    const areas = listAreas();
    const catalogEmpty = getCatalogSource() === 'empty' || areas.length === 0;
    setPlateManualAreaVisible(catalogEmpty);
    const manual = document.getElementById('edit-plate-area-manual');
    if (manual && selected && Number(selected) > 0) {
        manual.value = String(Number(selected));
    } else if (manual && !selected) {
        manual.value = '';
    }
    select.innerHTML = '';
    const prompt = document.createElement('option');
    prompt.value = '0';
    prompt.textContent = areas.length ? 'Choose area…' : 'Type area number below';
    select.appendChild(prompt);
    areas.forEach((area) => {
        const option = document.createElement('option');
        option.value = String(area.number);
        option.textContent = area.name
            ? `${area.number} — ${area.name}`
            : `Area ${area.number}`;
        select.appendChild(option);
    });
    const wanted = String(selected || '0');
    if ([...select.options].some((option) => option.value === wanted)) {
        select.value = wanted;
    } else {
        select.value = '0';
    }
}

function populatePlateAddressOptions(areaValue, selectedAddress = '') {
    const pick = document.getElementById('edit-plate-address-pick');
    if (!pick) {
        return;
    }
    const area = Number(areaValue);
    const plates = listCachedPlates().filter((plate) => (
        !Number.isInteger(area) || area <= 0 || plate.area === area
    ));
    pick.innerHTML = '';
    const blank = document.createElement('option');
    blank.value = '';
    blank.textContent = plates.length ? 'Pick from NPU catalog…' : 'Type address below';
    pick.appendChild(blank);
    plates.forEach((plate) => {
        const option = document.createElement('option');
        const address = formatPlateAddress(plate.addr);
        option.value = address;
        option.dataset.address = address;
        option.dataset.deviceId = String(plate.devcode);
        option.dataset.name = plate.name || '';
        option.textContent = plate.name
            ? `${address} — ${plate.name}`
            : address;
        pick.appendChild(option);
    });
    const wanted = formatPlateAddress(selectedAddress);
    if (wanted && [...pick.options].some((option) => option.value === wanted)) {
        pick.value = wanted;
    } else {
        pick.value = '';
    }
}

function syncPlateHints() {
    const address = formatPlateAddress(document.getElementById('edit-plate-address').value)
        || document.getElementById('edit-plate-address').value.trim();
    const layout = normalizePlateLayout(document.getElementById('edit-plate-layout').value);
    const area = readPlateAreaValue() || document.getElementById('edit-plate-area').value;
    const areaInfo = findArea(area);
    const areaLabel = areaInfo
        ? (areaInfo.name || `Area ${areaInfo.number}`)
        : (area && /^\d+$/.test(String(area)) && Number(area) > 0 ? `Area ${Number(area)}` : 'Area —');
    const buttons = layoutButtons(layout).join(', ');
    document.getElementById('edit-plate-hint').textContent = [
        address ? `Address ${address}` : 'Address —',
        areaLabel,
        `${layoutLabel(layout)} (${buttons})`,
    ].join(' · ');
}

function fieldValue(id, fallback) {
    const value = document.getElementById(id).value.trim();
    return value || fallback;
}

function nextPlateId() {
    let max = 0;
    document.querySelectorAll('.wall-plate').forEach((plate) => {
        const id = Number(plate.dataset.id);
        if (Number.isInteger(id) && id > max) {
            max = id;
        }
    });
    return max + 1;
}

function createPlateElement(plate) {
    const element = document.createElement('div');
    element.className = 'wall-plate';
    element.dataset.id = String(plate.id);
    element.dataset.floor = String(plate.floor);
    element.dataset.name = plate.name || 'New Plate';
    element.dataset.address = formatPlateAddress(plate.address) || String(plate.address || '0');
    element.dataset.deviceId = String(plate.deviceId || '2');
    element.dataset.area = String(plate.area || '0');
    element.dataset.layout = normalizePlateLayout(plate.layout);
    element.dataset.host = plate.host || '';
    element.style.left = plate.left;
    element.style.top = plate.top;

    const glyph = document.createElement('span');
    glyph.className = 'wall-plate-glyph';
    element.appendChild(glyph);
    element.appendChild(buildPlateEditButton(element));
    refreshPlateDisplay(element);
    return element;
}

/** Compact brushed-steel glyph sized like a light icon; columns follow layout. */
function plateIconSvg(layoutId, plateId = '0') {
    const layout = plateColumnLayout(layoutId);
    // Same left/right key positions for every layout (2/5 leave the right column empty).
    const leftKeys = [[6.2, 4.2], [6.2, 7.4], [6.2, 10.6], [6.2, 13.8], [6.2, 16.4]];
    const rightKeys = [[14.2, 4.2], [14.2, 7.4], [14.2, 10.6], [14.2, 13.8], [14.2, 16.4]];
    const keyW = 3.6;
    const keyH = 2.6;
    const left = layout.columns.find((column) => column.id === 'left');
    const right = layout.columns.find((column) => column.id === 'right');
    const leftActive = new Set([...(left?.stack || []), ...(left?.bottom != null ? [left.bottom] : [])]);
    const rightActive = new Set([...(right?.stack || []), ...(right?.bottom != null ? [right.bottom] : [])]);
    const leftSlots = [1, 2, 3, 4, 9];
    const rightSlots = [5, 6, 7, 8, 10];
    const gradId = `sgp-sheen-${String(plateId).replace(/[^a-zA-Z0-9_-]/g, '')}`;

    const keys = [];
    const paintKey = (x, y) => {
        keys.push(`<rect x="${x}" y="${y}" width="${keyW}" height="${keyH}" rx="0.4" fill="#0a0b0c"/>`);
        keys.push(`<circle cx="${x + keyW / 2}" cy="${y + keyH / 2}" r="0.55" fill="#3d7ee8"/>`);
    };
    leftSlots.forEach((btn, index) => {
        if (!leftActive.has(btn)) {
            return;
        }
        const [x, y] = leftKeys[index];
        paintKey(x, y);
    });
    rightSlots.forEach((btn, index) => {
        if (!rightActive.has(btn)) {
            return;
        }
        const [x, y] = rightKeys[index];
        paintKey(x, y);
    });

    return `
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <defs>
                <linearGradient id="${gradId}" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stop-color="#6f777f"/>
                    <stop offset="30%" stop-color="#f0f3f6"/>
                    <stop offset="55%" stop-color="#9aa3ad"/>
                    <stop offset="78%" stop-color="#e2e7ec"/>
                    <stop offset="100%" stop-color="#5e666e"/>
                </linearGradient>
            </defs>
            <rect x="2.5" y="2.5" width="19" height="19" rx="2.2" fill="url(#${gradId})" stroke="#6f7882" stroke-width="0.8"/>
            ${keys.join('')}
        </svg>
    `;
}

function refreshPlateDisplay(plate) {
    const assigned = plateAddress(plate.dataset) !== null && plateDeviceCode(plate.dataset) !== null;
    plate.classList.toggle('unassigned', !assigned);
    plate.title = `${plate.dataset.name || 'Plate'} — ${describePlate(plate.dataset)}`;
    const glyph = plate.querySelector('.wall-plate-glyph');
    if (glyph) {
        glyph.innerHTML = plateIconSvg(plate.dataset.layout, plate.dataset.id);
    }
}

function buildPlateEditButton(plate) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'plan-edit-btn plate-edit-btn';
    button.title = 'Edit plate';
    button.setAttribute('aria-label', 'Edit plate');
    button.innerHTML = '<img src="assets/edit.png" alt="" />';
    button.addEventListener('mousedown', (event) => {
        event.stopPropagation();
    });
    button.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (!plate.classList.contains('locked')) {
            openPlateEditor(plate);
        }
    });
    return button;
}

function attachPlateInteractions(plate) {
    plate.addEventListener('mousedown', (event) => {
        if (
            event.button !== 0
            || plate.classList.contains('locked')
            || event.target.closest('.plan-edit-btn')
        ) {
            return;
        }

        event.preventDefault();
        const parent = plate.parentElement;
        const rect = plate.getBoundingClientRect();
        const parentRect = parent.getBoundingClientRect();
        const shiftX = event.clientX - rect.left;
        const shiftY = event.clientY - rect.top;

        function onMouseMove(moveEvent) {
            const width = parent.clientWidth || parentRect.width;
            const height = parent.clientHeight || parentRect.height;
            const left = ((moveEvent.clientX - shiftX - parentRect.left) / width) * 100;
            const top = ((moveEvent.clientY - shiftY - parentRect.top) / height) * 100;
            plate.style.left = `${Math.min(100, Math.max(0, left))}%`;
            plate.style.top = `${Math.min(100, Math.max(0, top))}%`;
        }

        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('mouseup', () => {
            document.removeEventListener('mousemove', onMouseMove);
            persistPlate(plate);
        }, { once: true });
    });

    plate.addEventListener('click', (event) => {
        if (event.target.closest('.plan-edit-btn')) {
            return;
        }
        if (!plate.classList.contains('locked')) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        openPlatePopup(plate);
    });

    plate.addEventListener('dblclick', (event) => {
        event.stopPropagation();
        if (event.target.closest('.plan-edit-btn')) {
            return;
        }
        if (!plate.classList.contains('locked')) {
            openPlateEditor(plate);
        }
    });
}

function openPlateEditor(plate) {
    editingPlate = plate;
    document.getElementById('edit-plate-error').textContent = '';
    document.getElementById('edit-plate-name').value = plate.dataset.name || '';
    document.getElementById('edit-plate-address').value = formatPlateAddress(plate.dataset.address)
        || plate.dataset.address
        || '';
    document.getElementById('edit-plate-device-id').value = String(plate.dataset.deviceId || '2');
    document.getElementById('edit-plate-layout').value = normalizePlateLayout(plate.dataset.layout);
    syncObjectHostPicker('edit-plate-host-field', 'edit-plate-host', plate.dataset.host || '');

    ensureLayoutOptions();
    ensureDeviceOptions();
    ensureAreaOptions(plate.dataset.area || '0');
    populatePlateAddressOptions(plate.dataset.area || '0', plate.dataset.address || '');
    syncPlateHints();

    openEditor('plateeditmenu');
    document.getElementById('edit-plate-name').focus();
    refreshPlateEditorCatalog(plate);
}

/**
 * Load Info names/levels for the plate’s bound NPU and refresh area/address pickers.
 * Re-run when the editor NPU host select changes — catalogs are per-NPU.
 */
function refreshPlateEditorCatalog(plate, { force = false } = {}) {
    if (!plate) {
        return Promise.resolve(null);
    }
    const hostBinding = readObjectHostPicker('edit-plate-host', plate.dataset.host || '');
    const catalogFilters = catalogFiltersForObjectHost(hostBinding);
    const levels = ensureNpuSceneCatalog(catalogFilters, {
        force: force || Boolean(catalogFilters.host),
    }).catch(() => null);
    const names = force
        ? refreshNpuCircuitCatalog(catalogFilters).catch(() => null)
        : ensureNamesCatalog(catalogFilters).catch(() => null);
    return Promise.all([levels, names]).then(() => {
        if (!editingPlate || editingPlate !== plate) {
            return;
        }
        ensureAreaOptions(document.getElementById('edit-plate-area').value || plate.dataset.area || '0');
        populatePlateAddressOptions(
            document.getElementById('edit-plate-area').value || plate.dataset.area || '0',
            document.getElementById('edit-plate-address').value || plate.dataset.address || ''
        );
        syncPlateHints();
    });
}

function closePlateEditor() {
    editingPlate = null;
    closeEditor('plateeditmenu');
}

async function ensureNamesCatalog(filters = {}) {
    if (isDemoMode()) {
        useDemoNamesCatalog();
        useDemoSceneCatalog();
        return { ok: true, catalog: getCachedCatalog(), skipped: 'demo' };
    }
    return refreshNpuCircuitCatalog(filters);
}

function ensurePlatePopup() {
    if (platePopup) {
        return platePopup;
    }
    const popup = document.createElement('div');
    popup.className = 'plate-popup';
    popup.hidden = true;
    popup.innerHTML = `
        <div class="plate-popup-backdrop" data-plate-close="1"></div>
        <div class="plate-popup-panel" role="dialog" aria-modal="true" aria-label="Wall plate">
            <div class="plate-popup-header">
                <div>
                    <p class="plate-popup-eyebrow">Wall plate</p>
                    <strong class="plate-popup-title"></strong>
                    <p class="plate-popup-subtitle"></p>
                </div>
                <button type="button" class="plate-popup-close" title="Close" aria-label="Close plate">
                    <img src="assets/close.png" alt="" />
                </button>
            </div>
            <div class="plate-popup-status" role="status"></div>
            <div class="plate-popup-stage" aria-label="Plate buttons and names">
                <div class="plate-popup-face" aria-label="Plate buttons"></div>
                <svg class="plate-popup-leaders" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"></svg>
            </div>
        </div>
    `;
    popup.querySelector('.plate-popup-close').addEventListener('click', (event) => {
        event.preventDefault();
        closePlatePopup();
    });
    popup.addEventListener('click', (event) => {
        if (event.target && event.target.dataset && event.target.dataset.plateClose === '1') {
            closePlatePopup();
        }
    });
    document.body.appendChild(popup);
    platePopup = popup;
    const stage = popup.querySelector('.plate-popup-stage');
    if (typeof ResizeObserver === 'function' && stage) {
        plateCalloutResizeObserver = new ResizeObserver(() => schedulePlateCalloutLeaders());
        plateCalloutResizeObserver.observe(stage);
    }
    window.addEventListener('resize', schedulePlateCalloutLeaders);
    return popup;
}

function setPopupStatus(text, kind = '') {
    if (!platePopup) {
        return;
    }
    const status = platePopup.querySelector('.plate-popup-status');
    status.textContent = text || '';
    status.dataset.kind = kind || '';
}

function facesForPlate(plate) {
    const addr = plateAddress(plate.dataset);
    const device = plateDeviceCode(plate.dataset);
    const buttons = layoutButtons(plate.dataset.layout);
    if (isDemoMode() || addr === null || device === null) {
        return demoButtonFaces(plate.dataset);
    }
    const host = plate.dataset.host || '';
    return buttons.map((btn) => {
        const face = readFace(addr, device, btn, host);
        return {
            btn,
            name: (face && face.name) || '',
            text: (face && face.text) || '',
            colour: face && Number.isInteger(face.colour) ? face.colour : 9,
            demoKeypad: false,
        };
    });
}

function applyFaceToButtonElement(button, info) {
    const caption = buttonDisplayName(info, info.btn);
    const demoKeypad = info.demoKeypad === true || button.classList.contains('is-demo-keypad');
    button.classList.toggle('is-demo-keypad', demoKeypad);
    // Black equal keys with no on-face text; On colour is only the centre slit.
    // Demo: slit uses --plate-demo-pot so .is-mode-set can latch sticky green without fighting inline RGB.
    // Demo keypad idle is blue; other demo layouts keep their On-colour as the idle fallback.
    const livePot = buttonPotColour(info.colour);
    if (isDemoMode()) {
        const idlePot = demoKeypad ? '#3d7ee8' : livePot;
        button.style.setProperty('--plate-btn-pot', `var(--plate-demo-pot, ${idlePot})`);
        button.classList.toggle(
            'is-mode-set',
            demoModeSetBtn != null && Number(info.btn) === Number(demoModeSetBtn)
        );
    } else {
        button.style.setProperty('--plate-btn-pot', livePot);
        button.classList.remove('is-mode-set');
    }
    button.title = `${caption} (button ${info.btn}) — press or hold`;
    button.setAttribute('aria-label', `${caption}, button ${info.btn}`);
}

function applyFaceToCalloutChip(chip, info) {
    const caption = buttonDisplayName(info, info.btn);
    const nameEl = chip.querySelector('.plate-popup-chip-name');
    if (nameEl) {
        nameEl.textContent = caption;
    }
    chip.title = `${caption} (button ${info.btn})`;
}

function setActivePlateCallout(btn) {
    if (!platePopup) {
        return;
    }
    platePopup.querySelectorAll('.plate-popup-chip').forEach((chip) => {
        chip.classList.toggle('is-active', btn != null && Number(chip.dataset.btn) === Number(btn));
    });
}

function schedulePlateCalloutLeaders() {
    if (plateCalloutRedrawRaf != null) {
        return;
    }
    plateCalloutRedrawRaf = window.requestAnimationFrame(() => {
        plateCalloutRedrawRaf = null;
        drawPlateCalloutLeaders();
    });
}

function drawPlateCalloutLeaders() {
    if (!platePopup || platePopup.hidden) {
        return;
    }
    const stage = platePopup.querySelector('.plate-popup-stage');
    const svg = platePopup.querySelector('.plate-popup-leaders');
    if (!stage || !svg) {
        return;
    }
    const stageRect = stage.getBoundingClientRect();
    if (stageRect.width < 1 || stageRect.height < 1) {
        return;
    }
    while (svg.firstChild) {
        svg.removeChild(svg.firstChild);
    }
    const ns = 'http://www.w3.org/2000/svg';
    platePopup.querySelectorAll('.plate-popup-chip').forEach((chip) => {
        const btn = Number(chip.dataset.btn);
        const button = platePopup.querySelector(`.plate-popup-btn[data-btn="${btn}"]`);
        if (!button) {
            return;
        }
        const chipRect = chip.getBoundingClientRect();
        const btnRect = button.getBoundingClientRect();
        const left = chip.dataset.side !== 'right';
        const x1 = ((left ? chipRect.right : chipRect.left) - stageRect.left) / stageRect.width * 100;
        const y1 = ((chipRect.top + chipRect.height / 2) - stageRect.top) / stageRect.height * 100;
        const x2 = ((left ? btnRect.left : btnRect.right) - stageRect.left) / stageRect.width * 100;
        const y2 = ((btnRect.top + btnRect.height / 2) - stageRect.top) / stageRect.height * 100;
        const mid = left ? x1 + (x2 - x1) * 0.45 : x1 - (x1 - x2) * 0.45;
        const path = document.createElementNS(ns, 'path');
        path.setAttribute('d', `M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`);
        path.setAttribute('fill', 'none');
        path.setAttribute('stroke', 'rgba(61,184,232,0.45)');
        path.setAttribute('stroke-width', '0.35');
        svg.appendChild(path);
        const dot = document.createElementNS(ns, 'circle');
        dot.setAttribute('cx', String(x2));
        dot.setAttribute('cy', String(y2));
        dot.setAttribute('r', '0.7');
        dot.setAttribute('fill', '#3db8e8');
        svg.appendChild(dot);
    });
}

function positionPlateCalloutChips() {
    if (!platePopup) {
        return;
    }
    const stage = platePopup.querySelector('.plate-popup-stage');
    const face = platePopup.querySelector('.plate-popup-face');
    if (!stage || !face) {
        return;
    }
    const stageRect = stage.getBoundingClientRect();
    if (stageRect.width < 1 || stageRect.height < 1 || face.getBoundingClientRect().height < 1) {
        return;
    }
    // Side gutters from the stage grid; chips hug the outer edges, centred on keys.
    platePopup.querySelectorAll('.plate-popup-chip').forEach((chip) => {
        const btn = Number(chip.dataset.btn);
        const button = platePopup.querySelector(`.plate-popup-btn[data-btn="${btn}"]`);
        if (!button) {
            return;
        }
        const btnRect = button.getBoundingClientRect();
        if (chip.dataset.side === 'right') {
            chip.style.left = 'auto';
            chip.style.right = '4px';
        } else {
            chip.style.right = 'auto';
            chip.style.left = '4px';
        }
        const chipHeight = chip.offsetHeight || 36;
        const topPx = (btnRect.top + btnRect.height / 2) - stageRect.top - (chipHeight / 2);
        const maxTop = Math.max(0, stageRect.height - chipHeight);
        chip.style.top = `${Math.min(maxTop, Math.max(0, topPx))}px`;
    });
    drawPlateCalloutLeaders();
}

function renderPlateCalloutChips(plate, faces) {
    if (!platePopup) {
        return;
    }
    const stage = platePopup.querySelector('.plate-popup-stage');
    if (!stage) {
        return;
    }
    stage.querySelectorAll('.plate-popup-chip').forEach((chip) => chip.remove());
    const layoutId = normalizePlateLayout(plate.dataset.layout);
    plateCallouts(layoutId).forEach(({ btn, side }) => {
        const info = faces.get(btn) || { btn, name: '', text: '', colour: 9 };
        const chip = document.createElement('div');
        chip.className = 'plate-popup-chip';
        chip.dataset.btn = String(btn);
        chip.dataset.side = side;
        chip.innerHTML = `
            <span class="plate-popup-chip-name"></span>
            <span class="plate-popup-chip-hint">Btn ${btn}</span>
        `;
        applyFaceToCalloutChip(chip, info);
        stage.appendChild(chip);
    });
    window.requestAnimationFrame(() => {
        positionPlateCalloutChips();
        // Second pass after fonts/layout settle (chip height can shift top).
        window.requestAnimationFrame(positionPlateCalloutChips);
    });
}

function refreshPlatePopupFaceStyles(plate) {
    if (!platePopup) {
        return;
    }
    const faces = new Map(facesForPlate(plate).map((item) => [item.btn, item]));
    platePopup.querySelectorAll('.plate-popup-btn').forEach((button) => {
        const btn = Number(button.dataset.btn);
        const info = faces.get(btn) || { btn, name: '', text: '', colour: 9 };
        applyFaceToButtonElement(button, info);
    });
    platePopup.querySelectorAll('.plate-popup-chip').forEach((chip) => {
        const btn = Number(chip.dataset.btn);
        const info = faces.get(btn) || { btn, name: '', text: '', colour: 9 };
        applyFaceToCalloutChip(chip, info);
    });
    schedulePlateCalloutLeaders();
}

/**
 * Drop an in-flight pointer press.
 * Live plates must finish with Short-press/Hold-off + Release-off so the NPU
 * is not left thinking the key is still down (Vol 1 §7.4.3).
 */
function clearActiveButtonPress() {
    const active = activeButtonPress;
    if (!active) {
        if (!(isDemoMode() && demoModeSetBtn != null)) {
            setActivePlateCallout(null);
        }
        return;
    }
    if (active.timer) {
        clearTimeout(active.timer);
        active.timer = null;
    }
    const { plate, btn, held, demo } = active;
    activeButtonPress = null;

    const buttonEl =
        platePopup &&
        platePopup.querySelector(`.plate-popup-btn[data-btn="${btn}"]`);
    if (buttonEl) {
        buttonEl.classList.remove('is-pressed', 'is-held');
    }

    if (!demo) {
        sendPlateCommands(releaseCommands(plate.dataset, btn, { held: held === true }), plate);
        setActivePlateCallout(null);
        return;
    }

    if (!(isDemoMode() && demoModeSetBtn != null)) {
        setActivePlateCallout(null);
    }
}

/** Demo: sticky green On-colour slit for the currently set button mode (clears previous). */
function setDemoModeSetButton(btn) {
    if (!isDemoMode() || !platePopup) {
        return;
    }
    demoModeSetBtn = btn == null ? null : Number(btn);
    platePopup.querySelectorAll('.plate-popup-btn').forEach((button) => {
        const isSet = demoModeSetBtn != null && Number(button.dataset.btn) === demoModeSetBtn;
        button.classList.toggle('is-mode-set', isSet);
    });
    setActivePlateCallout(demoModeSetBtn);
}

function clearDemoModeSetButton() {
    demoModeSetBtn = null;
    if (!platePopup) {
        return;
    }
    platePopup.querySelectorAll('.plate-popup-btn.is-mode-set').forEach((button) => {
        button.classList.remove('is-mode-set');
    });
}

/** Restore sticky green from the shared demo scene for this plate's area. */
function restoreDemoModeFromActiveScene(plate) {
    if (!isDemoMode() || !plate) {
        return;
    }
    const active = getDemoActiveScene(plate.dataset.area);
    if (!active || !active.name) {
        return;
    }
    const btn = demoPlateButtonForSceneName(plate.dataset, active.name);
    if (btn != null) {
        setDemoModeSetButton(btn);
    }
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
        if (!isDemoMode() || !platePopup || !popupPlate) {
            return;
        }
        const detail = event.detail || {};
        if (detail.area == null || Number(detail.area) !== Number(popupPlate.dataset.area)) {
            return;
        }
        const btn = demoPlateButtonForSceneName(popupPlate.dataset, detail.name);
        if (btn != null) {
            setDemoModeSetButton(btn);
        }
    });
    demoSceneListenerBound = true;
}

function sendPlateCommand(command, plate = popupPlate || editingPlate) {
    if (!command) {
        return false;
    }
    const host = plate && plate.dataset ? plate.dataset.host : '';
    hostApi.sendCommand(command, sendOptionsForObjectHost(host));
    return true;
}

/** Queue one or more `$BTNSTATE…;` frames (HTTP gateway serializes POSTs). */
function sendPlateCommands(commands, plate = popupPlate || editingPlate) {
    if (!commands || !commands.length) {
        return false;
    }
    let sent = false;
    for (const command of commands) {
        if (sendPlateCommand(command, plate)) {
            sent = true;
        }
    }
    return sent;
}

function beginPlateButtonPress(plate, btn, buttonEl, pointerId) {
    if (activeButtonPress) {
        return;
    }
    if (typeof buttonEl.setPointerCapture === 'function' && pointerId != null) {
        try {
            buttonEl.setPointerCapture(pointerId);
        } catch {
            // Some browsers reject capture if the pointer already ended.
        }
    }
    buttonEl.classList.add('is-pressed');
    setActivePlateCallout(btn);

    if (isDemoMode()) {
        // Latch sticky green as soon as the mode is chosen (stays after release).
        setDemoModeSetButton(btn);
        activeButtonPress = { plate, btn, held: false, timer: null, demo: true };
        activeButtonPress.timer = setTimeout(() => {
            if (!activeButtonPress || activeButtonPress.btn !== btn) {
                return;
            }
            activeButtonPress.held = true;
            buttonEl.classList.add('is-held');
            setPopupStatus(`Demo hold · button ${btn}`, 'ok');
        }, BUTTON_HOLD_MS);
        setPopupStatus(`Demo press · button ${btn}`, 'ok');
        return;
    }

    // Live: Press-on immediately (Vol 1 short/long sequences start the same way).
    const press = pressOnCommand(plate.dataset, btn);
    if (!sendPlateCommand(press, plate)) {
        buttonEl.classList.remove('is-pressed');
        setActivePlateCallout(null);
        setPopupStatus('Plate address is not assigned.', 'error');
        return;
    }

    activeButtonPress = { plate, btn, held: false, timer: null, demo: false };
    activeButtonPress.timer = setTimeout(() => {
        if (!activeButtonPress || activeButtonPress.btn !== btn || activeButtonPress.held) {
            return;
        }
        // Still down past hold threshold → Hold-on before any release events.
        if (sendPlateCommand(holdOnCommand(plate.dataset, btn), plate)) {
            activeButtonPress.held = true;
            buttonEl.classList.add('is-held');
            setPopupStatus(`Holding button ${btn}`, 'ok');
        }
    }, BUTTON_HOLD_MS);
    setPopupStatus(`Pressed button ${btn}`, 'ok');
}

function endPlateButtonPress(plate, btn, buttonEl) {
    const active = activeButtonPress;
    if (!active || active.btn !== btn || active.plate !== plate) {
        buttonEl.classList.remove('is-pressed', 'is-held');
        if (!(isDemoMode() && demoModeSetBtn != null)) {
            setActivePlateCallout(null);
        }
        return;
    }
    if (active.timer) {
        clearTimeout(active.timer);
        active.timer = null;
    }
    const held = active.held === true;
    activeButtonPress = null;
    // Drop press/hold chrome; demo mode-set green stays via is-mode-set.
    buttonEl.classList.remove('is-pressed', 'is-held');

    if (active.demo) {
        setDemoModeSetButton(btn);
        // Short press of a scene-mapped key drives the shared demo scene path.
        if (!held) {
            const activated = activateDemoSceneFromPlate(plate.dataset, btn, 'plate');
            if (activated) {
                setPopupStatus(`Demo scene · ${activated.name}`, 'ok');
                return;
            }
        }
        setPopupStatus(
            held ? `Demo hold & release · button ${btn}` : `Demo short press · button ${btn}`,
            'ok'
        );
        return;
    }

    setActivePlateCallout(null);
    // Short: Short-press + Release-off · Held: Hold-off + Release-off (each as own TX).
    if (sendPlateCommands(releaseCommands(plate.dataset, btn, { held }), plate)) {
        setPopupStatus(
            held ? `Hold & release · button ${btn}` : `Short press · button ${btn}`,
            'ok'
        );
    }
}

function bindPlatePopupButton(plate, btn, button) {
    button.addEventListener('pointerdown', (event) => {
        if (event.button != null && event.button !== 0) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        beginPlateButtonPress(plate, btn, button, event.pointerId);
    });
    button.addEventListener('pointerup', (event) => {
        event.preventDefault();
        event.stopPropagation();
        endPlateButtonPress(plate, btn, button);
    });
    button.addEventListener('pointercancel', (event) => {
        event.preventDefault();
        event.stopPropagation();
        endPlateButtonPress(plate, btn, button);
    });
    button.addEventListener('lostpointercapture', () => {
        if (activeButtonPress && activeButtonPress.btn === btn) {
            endPlateButtonPress(plate, btn, button);
        }
    });
    // Keyboard: Enter/Space = short press (down + immediate short release).
    button.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') {
            return;
        }
        event.preventDefault();
        if (activeButtonPress) {
            return;
        }
        beginPlateButtonPress(plate, btn, button, null);
        endPlateButtonPress(plate, btn, button);
    });
}

function buildPlatePopupSlot(plate, btn, faces, { empty = false } = {}) {
    const slot = document.createElement('div');
    slot.className = 'plate-popup-slot';
    if (empty || btn == null) {
        slot.classList.add('is-empty');
        return slot;
    }
    const info = faces.get(btn) || { btn, name: '', text: '', colour: 9 };
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'plate-popup-btn';
    button.dataset.btn = String(btn);
    button.innerHTML = '<span class="plate-popup-btn-slit" aria-hidden="true"></span>';
    applyFaceToButtonElement(button, info);
    bindPlatePopupButton(plate, btn, button);
    slot.appendChild(button);
    return slot;
}

function renderPlatePopupButtons(plate) {
    if (!platePopup) {
        return;
    }
    clearActiveButtonPress();
    clearDemoModeSetButton();
    setActivePlateCallout(null);
    const face = platePopup.querySelector('.plate-popup-face');
    face.innerHTML = '';
    const layoutId = normalizePlateLayout(plate.dataset.layout);
    face.dataset.layout = layoutId;
    const stage = platePopup.querySelector('.plate-popup-stage');
    if (stage) {
        stage.dataset.layout = layoutId;
    }
    const faces = new Map(facesForPlate(plate).map((item) => [item.btn, item]));
    const { columns } = plateColumnLayout(layoutId);

    columns.forEach((column) => {
        const columnEl = document.createElement('div');
        columnEl.className = 'plate-popup-column';
        columnEl.dataset.column = column.id;

        const stack = document.createElement('div');
        stack.className = 'plate-popup-stack';
        column.stackSlots.forEach((btn) => {
            const present = column.stack.includes(btn);
            stack.appendChild(buildPlatePopupSlot(plate, btn, faces, { empty: !present }));
        });
        columnEl.appendChild(stack);

        const bottom = document.createElement('div');
        bottom.className = 'plate-popup-bottom';
        bottom.appendChild(
            buildPlatePopupSlot(plate, column.bottom, faces, { empty: column.bottom == null })
        );
        columnEl.appendChild(bottom);
        face.appendChild(columnEl);
    });
    renderPlateCalloutChips(plate, faces);
    restoreDemoModeFromActiveScene(plate);
}

function openPlatePopup(plate) {
    ensureDemoSceneListener();
    closePlateEditor();
    clearActiveButtonPress();
    const popup = ensurePlatePopup();
    popupPlate = plate;
    popup.querySelector('.plate-popup-title').textContent = plate.dataset.name || 'Wall plate';
    const area = findArea(plate.dataset.area);
    popup.querySelector('.plate-popup-subtitle').textContent = [
        describePlate(plate.dataset),
        area ? (area.name || `Area ${area.number}`) : '',
    ].filter(Boolean).join(' · ');
    setPopupStatus(isDemoMode() ? 'Demo on-colours (RGB) and BTNTEXT names' : 'Loading button colours…');
    renderPlatePopupButtons(plate);
    popup.hidden = false;
    queryPlateFaces(plate);
    window.setTimeout(() => {
        if (popupPlate !== plate || !platePopup || platePopup.hidden) {
            return;
        }
        if (!isDemoMode()) {
            setPopupStatus('Press for short press · hold for hold & release');
        }
    }, 600);
}

export function closePlatePopup() {
    clearActiveButtonPress();
    clearDemoModeSetButton();
    setActivePlateCallout(null);
    popupPlate = null;
    if (!platePopup) {
        return;
    }
    platePopup.hidden = true;
}

function plateRecord(plate) {
    return {
        id: Number(plate.dataset.id),
        floor: Number(plate.dataset.floor),
        x: parseFloat(plate.style.left),
        y: parseFloat(plate.style.top),
        name: plate.dataset.name || 'New Plate',
        address: formatAddress(plate.dataset.address) || plate.dataset.address || '0',
        deviceId: String(plate.dataset.deviceId || '2'),
        area: String(plate.dataset.area || '0'),
        layout: normalizePlateLayout(plate.dataset.layout),
        host: plate.dataset.host || '',
    };
}

async function persistPlate(plate) {
    const result = await hostApi.savePlate(plateRecord(plate));
    if (!result || result.success === false) {
        console.error('Failed to save plate:', result && result.error);
        return false;
    }
    return true;
}

async function removePlate(plate) {
    const id = Number(plate.dataset.id);
    const result = await hostApi.deletePlate(id);
    if (!result || result.success === false) {
        console.error('Failed to delete plate:', result && result.error);
        return false;
    }
    clearFacesForPlate(plate.dataset);
    plate.remove();
    if (popupPlate === plate) {
        closePlatePopup();
    }
    return true;
}
