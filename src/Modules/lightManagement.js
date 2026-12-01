import { loadLightData } from './settingsManagement.js';
import { getCurrentFloor, getFloorStage } from './floorManagement.js';
import { openEditor, closeEditor } from './panelControls.js';
import {
    LIGHT_ICONS,
    guessIconFromName,
    lightIconSvg,
    normalizeLightIcon,
} from './lightIcons.js';
import { defaultColourForCircuit, isColourCircuit, lightAppearance } from './lightAppearance.js';
import {
    ENABLE_OUTPUT_EVENTS,
    channelAddress,
    channelOptionsForDevice,
    channelSelectPrompt,
    colourFadeCommand,
    colourQuery,
    commandFamily,
    describeChannel,
    fadeCommand,
    formatWrgb,
    isDeviceSpecificChannelValue,
    levelQuery,
    levelToPercent,
    normalizeCircuit,
    parseChannelMessage,
    percentToLevel,
    reportMatchesLight,
} from './lightChannel.js';
import {
    DEVICE_CODES,
    formatAddress,
    formatDeviceOption,
    isKnownDeviceCode,
} from './deviceCodes.js';
import { createColourWheel } from './lightColourWheel.js';
import { nextFreePlanPosition } from './planPlacement.js';
import {
    circuitsToChannelOptions,
    listCachedCircuits,
    refreshNpuCircuitCatalog,
    getCachedCatalog,
} from './npuInfoNames.js';
import { requirePlanUnlockedToAdd } from './planUnlock.js';
import { enhanceRangeWithPip, SLIDER_VARIANT_LEVEL } from './valuePipSlider.js';

let editingLight = null;
let selectedIcon = 'general';
const menuHideTimers = new WeakMap();
const MENU_HIDE_DELAY_MS = 220;
let namesRefreshInFlight = null;

function resolveChannelOptions(deviceId, moduleAddr) {
    const live = listCachedCircuits({
        deviceCode: deviceId,
        addr: moduleAddr || undefined,
    });
    if (live.length) {
        return circuitsToChannelOptions(live, getCachedCatalog().areas);
    }
    // Same device anywhere on the bus (addr filter empty) before falling back to static lists.
    const byDevice = listCachedCircuits({ deviceCode: deviceId });
    if (byDevice.length) {
        return circuitsToChannelOptions(byDevice, getCachedCatalog().areas);
    }
    return channelOptionsForDevice(deviceId);
}

async function ensureNpuNamesCatalog() {
    if (namesRefreshInFlight) {
        return namesRefreshInFlight;
    }
    namesRefreshInFlight = refreshNpuCircuitCatalog()
        .catch((error) => ({ ok: false, error: error.message || String(error) }))
        .finally(() => {
            namesRefreshInFlight = null;
        });
    return namesRefreshInFlight;
}

/** After Open/New chrome update — same race as scene catalog (connect while still demo). */
export function refreshCircuitCatalogForProject() {
    if (isDemoMode()) {
        return Promise.resolve({ ok: true, skipped: 'demo' });
    }
    return ensureNpuNamesCatalog();
}

export function clearLights() {
    document.querySelectorAll('.floor-pane .light').forEach((element) => element.remove());
}

export function initializeLights(settingsData) {
    clearLights();
    loadLightData(settingsData).forEach((light) => {
        const stage = getFloorStage(light.floor);
        if (!stage) {
            return;
        }
        const lightElement = createLightElement(light);
        stage.appendChild(lightElement);
        attachLightInteractions(lightElement);
    });
}

export async function addLightToCurrentFloor() {
    if (!requirePlanUnlockedToAdd()) {
        return;
    }

    const floor = getCurrentFloor();
    const stage = getFloorStage(floor);
    if (!stage) {
        console.error('Current floor pane not found.');
        return;
    }

    // Cascade away from existing overlays so successive adds are easy to grab.
    const placement = nextFreePlanPosition(stage, { left: 45, top: 45 });
    const lightElement = createLightElement({
        id: nextLightId(),
        floor,
        left: placement.left,
        top: placement.top,
        name: 'New Light',
        module: '0',
        channel: '0',
        deviceId: '0',
        icon: 'general',
        circuit: 'dim',
        isOn: false,
    });

    lightElement.classList.toggle('locked', false);

    stage.appendChild(lightElement);
    attachLightInteractions(lightElement);
    await persistLight(lightElement);

    // Unlocked plans are for placing and naming; open the editor so the light can be named immediately.
    openLightEditor(lightElement);
}

export function bindLightEditor() {
    ensureIconPicker();
    ensureDeviceIdOptions();

    const addressInput = document.getElementById('edit-light-module');
    addressInput.addEventListener('blur', () => {
        const padded = formatAddress(addressInput.value);
        if (padded) {
            addressInput.value = padded;
        }
    });

    const deviceSelect = document.getElementById('edit-light-device-id');
    deviceSelect.addEventListener('change', () => {
        const addr = formatAddress(document.getElementById('edit-light-module').value)
            || document.getElementById('edit-light-module').value.trim();
        syncChannelFieldForDevice(deviceSelect.value, readChannelEditorValue(), addr);
    });
    addressInput.addEventListener('change', () => {
        const addr = formatAddress(addressInput.value) || addressInput.value.trim();
        syncChannelFieldForDevice(deviceSelect.value, readChannelEditorValue(), addr);
    });

    document.getElementById('save-light-button').addEventListener('click', async () => {
        if (!editingLight) {
            return;
        }

        const address = formatAddress(document.getElementById('edit-light-module').value);
        const deviceId = document.getElementById('edit-light-device-id').value.trim();
        if (document.getElementById('edit-light-module').value.trim() && !address) {
            window.alert('Address must be a three-digit number from 001 to 511.');
            addressInput.focus();
            return;
        }
        if (deviceId && !isKnownDeviceCode(deviceId)) {
            window.alert('Choose a Device ID from the list.');
            document.getElementById('edit-light-device-id').focus();
            return;
        }

        const channel = readChannelEditorValue() || '0';
        const options = resolveChannelOptions(deviceId, address);
        if (options && deviceId && !options.some((item) => item.value === channel)) {
            window.alert(channelSelectPrompt(deviceId));
            document.getElementById('edit-light-channel-select').focus();
            return;
        }

        editingLight.dataset.name = fieldValue('edit-light-name', 'New Light');
        editingLight.dataset.module = address || '0';
        editingLight.dataset.deviceId = deviceId || '0';
        editingLight.dataset.channel = channel;
        editingLight.dataset.circuit = normalizeCircuit(document.getElementById('edit-light-circuit').value);
        if (isColourCircuit(editingLight.dataset.circuit)) {
            editingLight.dataset.colour = defaultColourForCircuit(
                editingLight.dataset.circuit,
                editingLight.dataset.colour
            );
        } else {
            delete editingLight.dataset.colour;
        }
        setLightIcon(editingLight, selectedIcon);
        resetLightLevel(editingLight);
        applyLightAppearance(editingLight);

        const saved = await persistLight(editingLight);
        if (saved) {
            queryLightLevel(editingLight);
            closeLightEditor();
        }
    });

    document.getElementById('delete-light-button').addEventListener('click', async () => {
        if (!editingLight) {
            return;
        }
        const name = editingLight.dataset.name || 'this light';
        if (!window.confirm(`Remove “${name}” from the plan?`)) {
            return;
        }
        const removed = await removeLight(editingLight);
        if (removed) {
            closeLightEditor();
        }
    });
}

function isDemoMode() {
    return document.body?.dataset?.demoMode === 'true';
}

export function bindChannelFeedback() {
    document.addEventListener('tcp-message', (event) => {
        applyChannelReport(parseChannelMessage(event.detail));
    });

    let wasConnected = false;
    window.myAPI.onConnectionStatus((status) => {
        const connected = status.state === 'connected';
        // Events only reach raw TCP sessions; HTTP lights update from the hover query and their own commands.
        if (connected && !wasConnected && status.type === 'tcp' && !isDemoMode()) {
            window.myAPI.sendCommand(ENABLE_OUTPUT_EVENTS);
        }
        if (connected && !wasConnected && !isDemoMode()) {
            // One-shot Vol 3 names catalog for edit channel picks (shared with DIN-INT colour).
            ensureNpuNamesCatalog();
        }
        wasConnected = connected;
    });
}

function applyChannelReport(report) {
    if (!report) {
        return;
    }
    document.querySelectorAll('.light').forEach((light) => {
        if (!reportMatchesLight(light.dataset, report)) {
            return;
        }
        if (report.type === 'level') {
            setLightLevel(light, report.level);
        } else if (report.type === 'colour') {
            setLightColour(light, report.colour);
        } else if (report.type === 'status') {
            light.classList.toggle('channel-error', report.status !== 0);
            refreshChannelDisplay(light);
        } else if (report.type === 'stopped') {
            queryLightLevel(light);
        }
    });
}

function resetLightLevel(light) {
    delete light.dataset.level;
    delete light.dataset.lastLevel;
    light.classList.remove('on', 'channel-error');
    const menu = light.querySelector('.LightHoverMenu');
    const slider = menu.querySelector('.light-level-slider');
    if (slider && slider._pipSlider) {
        slider._pipSlider.setValue(0);
    } else if (slider) {
        slider.value = '0';
    }
    menu.querySelector('.light-power-toggle').checked = false;
    refreshChannelDisplay(light);
}

function setLightLevel(light, level) {
    light.dataset.level = String(level);
    if (level > 0) {
        light.dataset.lastLevel = String(level);
    }

    const menu = light.querySelector('.LightHoverMenu');
    if (menu) {
        const percent = levelToPercent(level);
        const slider = menu.querySelector('.light-level-slider');
        if (slider && slider._pipSlider) {
            slider._pipSlider.setValue(percent);
        } else if (slider) {
            slider.value = String(percent);
        }
        menu.querySelector('.light-power-toggle').checked = level > 0;
    }
    refreshChannelDisplay(light);
}

function setLightColour(light, colour) {
    if (!isColourCircuit(light.dataset.circuit)) {
        light.dataset.circuit = 'rgb';
    }
    light.dataset.colour = formatWrgb(light.dataset.circuit, colour);
    const menu = light.querySelector('.LightHoverMenu');
    if (menu && menu._colourWheel) {
        menu._colourWheel.setColour(light.dataset.colour);
    }
    refreshChannelDisplay(light);
}

function applyLightAppearance(light) {
    const appearance = lightAppearance({
        circuit: light.dataset.circuit,
        level: Number(light.dataset.level || 0),
        colour: light.dataset.colour,
    });
    light.classList.toggle('on', appearance.on);
    light.classList.toggle('colour-circuit', isColourCircuit(appearance.circuit));
    light.style.setProperty('--level', String(appearance.level / 255));
    light.style.setProperty('--light-fill', appearance.fill);
    light.style.setProperty('--light-glow', appearance.glow);
}

function sendLightLevel(light, level) {
    // Demo keeps the hover UI fake-local; main also blocks sendCommand while demo.
    if (!isDemoMode()) {
        const command = fadeCommand(light.dataset, level);
        if (command) {
            window.myAPI.sendCommand(command);
        }
    }
    setLightLevel(light, level);
}

function queryLightLevel(light) {
    if (isDemoMode()) {
        return;
    }
    const level = levelQuery(light.dataset);
    if (level) {
        window.myAPI.sendCommand(level);
    }
    if (isColourCircuit(light.dataset.circuit)) {
        const colour = colourQuery(light.dataset);
        if (colour) {
            window.myAPI.sendCommand(colour);
        }
    }
}

function sendLightColour(light, colour) {
    const next = formatWrgb(light.dataset.circuit, colour);
    // Demo keeps the colour wheel fake-local; main also blocks sendCommand while demo.
    if (!isDemoMode()) {
        const command = colourFadeCommand({ ...light.dataset, colour: next }, next);
        if (!command) {
            return;
        }
        window.myAPI.sendCommand(command);
    }
    setLightColour(light, next);
    // Colour changes are visible only when the zone has level; restore or full-on.
    if (!(Number(light.dataset.level) > 0)) {
        sendLightLevel(light, Number(light.dataset.lastLevel) || 255);
    }
}

function refreshChannelDisplay(light) {
    const assigned = channelAddress(light.dataset) !== null;
    light.classList.toggle('unassigned', !assigned);
    light.classList.toggle('channel', assigned);
    const tip = lightTitle(light);
    if (light.classList.contains('menu-open')) {
        // Keep the native tooltip off while the panel is open so it does not cover controls.
        light.dataset.restoreTitle = tip;
        light.removeAttribute('title');
    } else {
        light.title = tip;
    }
    renderLightGlyph(light);
    applyLightAppearance(light);

    const menu = light.querySelector('.LightHoverMenu');
    if (menu) {
        menu.querySelector('.light-menu-name').textContent = light.dataset.name;
        menu.querySelector('.light-menu-channel').textContent = describeChannel(light.dataset);
        menu.querySelectorAll('input').forEach((input) => {
            input.disabled = !assigned;
        });
        syncColourWheel(light, assigned);
    }
}

function lightTitle(light) {
    const parts = [light.dataset.name, describeChannel(light.dataset)];
    if (light.dataset.level !== undefined && channelAddress(light.dataset)) {
        parts.push(`${levelToPercent(Number(light.dataset.level))}%`);
    }
    if (light.classList.contains('channel-error')) {
        parts.push('Channel reports a fault');
    }
    return parts.join(' - ');
}

function buildLightMenu(light) {
    const menu = document.createElement('div');
    menu.className = 'LightHoverMenu';
    menu.innerHTML = `
        <div class="LightHoverMenu-panel">
            <p class="light-menu-eyebrow">Channel</p>
            <strong class="light-menu-name"></strong>
            <div class="light-menu-channel"></div>
            <div class="light-menu-controls">
                <label class="switch" title="Power">
                    <input type="checkbox" class="light-power-toggle" />
                    <span class="slider"></span>
                </label>
            </div>
            <input type="range" class="light-level-slider" min="0" max="100" step="1" value="0" aria-label="Brightness" />
            <div class="light-colour-slot"></div>
        </div>
    `;

    const slider = menu.querySelector('.light-level-slider');
    const toggle = menu.querySelector('.light-power-toggle');
    const colourSlot = menu.querySelector('.light-colour-slot');
    const wheel = createColourWheel({
        onChange: (hex) => {
            // Live preview on the plan icon while dragging the wheel.
            if (!isColourCircuit(light.dataset.circuit)) {
                return;
            }
            light.dataset.colour = formatWrgb(light.dataset.circuit, hex);
            applyLightAppearance(light);
        },
        onCommit: (hex) => {
            if (!isColourCircuit(light.dataset.circuit)) {
                return;
            }
            sendLightColour(light, hex);
        },
    });
    colourSlot.appendChild(wheel.root);
    menu._colourWheel = wheel;

    enhanceRangeWithPip(slider, { variant: SLIDER_VARIANT_LEVEL });
    slider.addEventListener('change', () => {
        sendLightLevel(light, percentToLevel(slider.value));
    });
    toggle.addEventListener('change', () => {
        const restore = Number(light.dataset.lastLevel) || percentToLevel(100);
        sendLightLevel(light, toggle.checked ? restore : 0);
    });
    return menu;
}

function syncColourWheel(light, assigned = channelAddress(light.dataset) !== null) {
    const menu = light.querySelector('.LightHoverMenu');
    const wheel = menu && menu._colourWheel;
    if (!wheel) {
        return;
    }
    // Addressable DALI is level-only (no DALIRGB*); hide the wheel even if circuit is rgb.
    const show = isColourCircuit(light.dataset.circuit) && commandFamily(light.dataset) !== 'DALI';
    wheel.setVisible(show);
    wheel.root.classList.toggle('is-disabled', !assigned);
    wheel.root.style.pointerEvents = assigned ? '' : 'none';
    if (show) {
        wheel.setColour(light.dataset.colour || defaultColourForCircuit(light.dataset.circuit));
    }
}

function createLightElement(light) {
    const lightElement = document.createElement('div');
    lightElement.className = 'light locked';
    lightElement.style.left = light.left;
    lightElement.style.top = light.top;
    lightElement.dataset.id = String(light.id);
    lightElement.dataset.floor = String(light.floor);
    lightElement.dataset.name = light.name;
    lightElement.dataset.module = light.module;
    lightElement.dataset.channel = light.channel;
    lightElement.dataset.deviceId = light.deviceId;
    lightElement.dataset.icon = normalizeLightIcon(light.icon || guessIconFromName(light.name));
    lightElement.dataset.circuit = normalizeCircuit(light.circuit);
    if (isColourCircuit(lightElement.dataset.circuit)) {
        lightElement.dataset.colour = defaultColourForCircuit(lightElement.dataset.circuit, light.colour);
    }

    const glyph = document.createElement('span');
    glyph.className = 'light-glyph';
    lightElement.appendChild(glyph);
    lightElement.appendChild(buildLightEditButton(lightElement));
    lightElement.appendChild(buildLightMenu(lightElement));
    refreshChannelDisplay(lightElement);
    if (light.isOn) {
        setLightLevel(lightElement, 255);
    }

    return lightElement;
}

function renderLightGlyph(light) {
    const glyph = light.querySelector('.light-glyph');
    if (!glyph) {
        return;
    }
    glyph.innerHTML = lightIconSvg(light.dataset.icon);
}

function setLightIcon(light, icon) {
    light.dataset.icon = normalizeLightIcon(icon);
    renderLightGlyph(light);
}

function buildLightEditButton(light) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'plan-edit-btn light-edit-btn';
    button.title = 'Edit light';
    button.setAttribute('aria-label', 'Edit light');
    button.innerHTML = '<img src="assets/edit.png" alt="" />';
    button.addEventListener('mousedown', (event) => {
        // Do not start a drag when pressing the edit control.
        event.stopPropagation();
    });
    button.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (!light.classList.contains('locked')) {
            openLightEditor(light);
        }
    });
    return button;
}

function attachLightInteractions(light) {
    light.addEventListener('mousedown', (event) => {
        if (
            event.button !== 0
            || light.classList.contains('locked')
            || event.target.closest('.LightHoverMenu')
            || event.target.closest('.plan-edit-btn')
        ) {
            return;
        }

        event.preventDefault();
        const parent = light.parentElement;
        const rect = light.getBoundingClientRect();
        const parentRect = parent.getBoundingClientRect();
        const shiftX = event.clientX - rect.left;
        const shiftY = event.clientY - rect.top;

        function onMouseMove(moveEvent) {
            const width = parent.clientWidth || parentRect.width;
            const height = parent.clientHeight || parentRect.height;
            const left = ((moveEvent.clientX - shiftX - parentRect.left) / width) * 100;
            const top = ((moveEvent.clientY - shiftY - parentRect.top) / height) * 100;
            light.style.left = `${Math.min(100, Math.max(0, left))}%`;
            light.style.top = `${Math.min(100, Math.max(0, top))}%`;
        }

        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('mouseup', () => {
            document.removeEventListener('mousemove', onMouseMove);
            persistLight(light);
        }, { once: true });
    });

    light.addEventListener('mouseenter', () => {
        const pending = menuHideTimers.get(light);
        if (pending) {
            clearTimeout(pending);
            menuHideTimers.delete(light);
        }
        light.classList.add('menu-open');
        light.dataset.restoreTitle = light.title || lightTitle(light);
        light.removeAttribute('title');
        queryLightLevel(light);
    });

    // Delayed leave so a diagonal move into the wide menu does not dismiss it instantly.
    light.addEventListener('mouseleave', () => {
        const pending = menuHideTimers.get(light);
        if (pending) {
            clearTimeout(pending);
        }
        menuHideTimers.set(light, setTimeout(() => {
            light.classList.remove('menu-open');
            menuHideTimers.delete(light);
            // Inputs keep :focus-within after a click; blur so the menu can hide.
            const active = document.activeElement;
            if (active && light.contains(active) && typeof active.blur === 'function') {
                active.blur();
            }
            if (light.dataset.restoreTitle !== undefined) {
                light.title = light.dataset.restoreTitle;
                delete light.dataset.restoreTitle;
            }
        }, MENU_HIDE_DELAY_MS));
    });

    // Fallback: double-click still opens the editor while unlocked.
    light.addEventListener('dblclick', (event) => {
        event.stopPropagation();
        if (event.target.closest('.LightHoverMenu') || event.target.closest('.plan-edit-btn')) {
            return;
        }
        if (!light.classList.contains('locked')) {
            openLightEditor(light);
        }
    });
}

function openLightEditor(light) {
    editingLight = light;
    ensureDeviceIdOptions();
    document.getElementById('edit-light-name').value = light.dataset.name || '';
    document.getElementById('edit-light-module').value = formatAddress(light.dataset.module) || light.dataset.module || '';
    const deviceSelect = document.getElementById('edit-light-device-id');
    const deviceId = String(light.dataset.deviceId || '').trim();
    if (deviceId && isKnownDeviceCode(deviceId)) {
        deviceSelect.value = String(Number(deviceId));
    } else {
        deviceSelect.value = '';
    }
    const moduleAddr = formatAddress(light.dataset.module) || light.dataset.module || '';
    syncChannelFieldForDevice(deviceSelect.value, light.dataset.channel || '', moduleAddr);
    document.getElementById('edit-light-circuit').value = normalizeCircuit(light.dataset.circuit);
    selectedIcon = normalizeLightIcon(light.dataset.icon || guessIconFromName(light.dataset.name));
    ensureIconPicker();
    syncIconPickerSelection();
    openEditor('lighteditmenu');
    document.getElementById('edit-light-name').focus();
    // Refresh names in the background; re-sync the channel list when the catalog arrives.
    ensureNpuNamesCatalog().then((result) => {
        if (!editingLight || editingLight !== light || !result || !result.ok) {
            return;
        }
        syncChannelFieldForDevice(
            deviceSelect.value,
            readChannelEditorValue() || light.dataset.channel || '',
            formatAddress(document.getElementById('edit-light-module').value)
                || document.getElementById('edit-light-module').value.trim()
        );
    });
}

function readChannelEditorValue() {
    const select = document.getElementById('edit-light-channel-select');
    const input = document.getElementById('edit-light-channel');
    if (select && !select.hidden) {
        return select.value.trim();
    }
    return input ? input.value.trim() : '';
}

function syncChannelFieldForDevice(deviceId, currentValue, moduleAddr = '') {
    const input = document.getElementById('edit-light-channel');
    const select = document.getElementById('edit-light-channel-select');
    const selectLabel = document.getElementById('edit-light-channel-select-label');
    const inputLabel = document.querySelector('label[for="edit-light-channel"]');
    const options = resolveChannelOptions(deviceId, moduleAddr);

    if (!input || !select) {
        return;
    }

    if (!options) {
        select.hidden = true;
        if (selectLabel) {
            selectLabel.hidden = true;
        }
        input.hidden = false;
        if (inputLabel) {
            inputLabel.hidden = false;
        }
        if (currentValue && !isDeviceSpecificChannelValue(currentValue)) {
            input.value = currentValue;
        } else if (!input.value) {
            input.value = currentValue || '';
        }
        return;
    }

    select.innerHTML = '';
    const blank = document.createElement('option');
    blank.value = '';
    blank.textContent = 'Select channel…';
    select.appendChild(blank);
    options.forEach((item) => {
        const option = document.createElement('option');
        option.value = item.value;
        option.textContent = item.label;
        select.appendChild(option);
    });

    const match = options.some((item) => item.value === String(currentValue || ''));
    select.value = match ? String(currentValue) : '';
    select.hidden = false;
    if (selectLabel) {
        selectLabel.hidden = false;
    }
    input.hidden = true;
    if (inputLabel) {
        inputLabel.hidden = true;
    }
}

function ensureDeviceIdOptions() {
    const select = document.getElementById('edit-light-device-id');
    if (!select || select.dataset.ready === 'true') {
        return;
    }
    select.innerHTML = '';
    const none = document.createElement('option');
    none.value = '';
    none.textContent = 'Select device…';
    select.appendChild(none);
    DEVICE_CODES.forEach((item) => {
        const option = document.createElement('option');
        option.value = String(item.code);
        option.textContent = formatDeviceOption(item);
        option.title = item.label;
        select.appendChild(option);
    });
    select.dataset.ready = 'true';
}

function closeLightEditor() {
    closeEditor('lighteditmenu');
    editingLight = null;
}

function ensureIconPicker() {
    const picker = document.getElementById('edit-light-icon-picker');
    if (!picker || picker.dataset.ready === 'true') {
        return;
    }
    picker.innerHTML = '';
    LIGHT_ICONS.forEach((icon) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'icon-picker-option';
        button.dataset.icon = icon.id;
        button.setAttribute('role', 'radio');
        button.setAttribute('aria-checked', 'false');
        button.title = icon.label;
        button.innerHTML = `${lightIconSvg(icon.id)}<span>${icon.label}</span>`;
        button.addEventListener('click', () => {
            selectedIcon = icon.id;
            syncIconPickerSelection();
        });
        picker.appendChild(button);
    });
    picker.dataset.ready = 'true';
}

function syncIconPickerSelection() {
    const picker = document.getElementById('edit-light-icon-picker');
    if (!picker) {
        return;
    }
    picker.querySelectorAll('.icon-picker-option').forEach((button) => {
        const active = button.dataset.icon === selectedIcon;
        button.classList.toggle('is-selected', active);
        button.setAttribute('aria-checked', active ? 'true' : 'false');
    });
}

function lightRecord(light) {
    return {
        id: Number(light.dataset.id),
        floor: Number(light.dataset.floor),
        x: parseFloat(light.style.left),
        y: parseFloat(light.style.top),
        name: light.dataset.name,
        module: formatAddress(light.dataset.module) || light.dataset.module || '0',
        channel: light.dataset.channel,
        deviceId: light.dataset.deviceId,
        icon: normalizeLightIcon(light.dataset.icon),
        circuit: normalizeCircuit(light.dataset.circuit),
    };
}

async function persistLight(light) {
    const result = await window.myAPI.saveLight(lightRecord(light));
    if (!result.success) {
        console.error('Failed to save light:', result.error);
    }
    return result.success;
}

async function removeLight(light) {
    const id = Number(light.dataset.id);
    const result = await window.myAPI.deleteLight(id);
    if (!result.success) {
        console.error('Failed to delete light:', result.error);
        return false;
    }
    const hideTimer = menuHideTimers.get(light);
    if (hideTimer) {
        clearTimeout(hideTimer);
        menuHideTimers.delete(light);
    }
    light.remove();
    return true;
}

function nextLightId() {
    const ids = [...document.querySelectorAll('.light')]
        .map((light) => parseInt(light.dataset.id, 10))
        .filter((id) => Number.isInteger(id));
    return ids.length ? Math.max(...ids) + 1 : 1;
}

function fieldValue(id, fallback) {
    const value = document.getElementById(id).value.trim();
    return value || fallback;
}
