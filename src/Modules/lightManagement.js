import {
    catalogFiltersForObjectHost,
    defaultHostForNewPlanObject,
    loadLightData,
    objectHostMatchesEvent,
    readObjectHostPicker,
    sendOptionsForObjectHost,
    syncObjectHostPicker,
} from './settingsManagement.js';
import './gatewayMessage.js';

const { gatewayMessageText, gatewayMessageHost } = globalThis.ModeFloorplanGatewayMessage;
import { getCurrentFloor, getFloorStage, isGlobalFloorActive, onFloorShown } from './floorManagement.js';
import { openEditor, closeEditor, setLightManualModalOpen } from './panelControls.js';
import {
    LIGHT_ICONS,
    guessIconFromName,
    lightIconSvg,
    normalizeLightIcon,
} from './lightIcons.js';
import {
    defaultColourForCircuit,
    defaultTwColour,
    isColourCircuit,
    isTwCircuit,
    lightAppearance,
} from './lightAppearance.js';
import {
    ENABLE_OUTPUT_EVENTS,
    channelAddress,
    channelOptionsForDevice,
    channelSelectPrompt,
    clampLevel,
    colourFadeCommand,
    colourQuery,
    commandFamily,
    describeChannel,
    fadeCommand,
    formatTwColourToken,
    formatWrgb,
    hasColourChannelPair,
    hasTwChannelPair,
    levelQuery,
    levelToPercent,
    normalizeCircuit,
    parseChannelMessage,
    parseWrgb,
    percentToLevel,
    reportMatchesLight,
    statusQuery,
    twColourFadeCommand,
    twColourQuery,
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
    listCachedLightingModules,
    refreshNpuCircuitCatalog,
    getCachedCatalog,
    getNamesCatalogHostKey,
    moduleSelectValue,
    parseModuleSelectValue,
    useDemoNamesCatalog,
} from './npuInfoNames.js';
import {
    ensureNpuSceneCatalog,
    lookupLiveCircuitType,
} from './npuCatalog.js';
import { requirePlanUnlockedToAdd } from './planUnlock.js';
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
import { hostApi } from './hostApi.js';

const MANUAL_MODULE_VALUE = '__manual__';

let editingLight = null;
let selectedIcon = 'general';
/** Manual override when the light’s module is not in the Info catalog. */
let manualModuleSelection = null;
/** One shared dismiss listener for click/tap light menus. */
let lightMenuDismissBound = false;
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

async function ensureNpuNamesCatalog(filters = {}) {
    if (isDemoMode()) {
        useDemoNamesCatalog();
        return { ok: true, catalog: getCachedCatalog(), skipped: 'demo' };
    }
    const hostKey = filters && filters.host != null ? String(filters.host).trim() : '';
    const cache = getCachedCatalog();
    const cacheReady = cache
        && Array.isArray(cache.circuits)
        && cache.circuits.length > 0
        && getNamesCatalogHostKey() === hostKey;
    if (cacheReady && !namesRefreshInFlight) {
        return { ok: true, catalog: cache };
    }
    if (namesRefreshInFlight && getNamesCatalogHostKey() === hostKey) {
        return namesRefreshInFlight;
    }
    namesRefreshInFlight = refreshNpuCircuitCatalog(filters)
        .catch((error) => ({ ok: false, error: error.message || String(error) }))
        .finally(() => {
            namesRefreshInFlight = null;
        });
    return namesRefreshInFlight;
}

function sendLightCommand(light, command) {
    if (!command) {
        return;
    }
    hostApi.sendCommand(command, sendOptionsForObjectHost(light && light.dataset && light.dataset.host));
}

/** After Open/New chrome update — same race as scene catalog (connect while still demo). */
export function refreshCircuitCatalogForProject() {
    if (isDemoMode()) {
        useDemoNamesCatalog();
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
    if (!requirePlanUnlockedToAdd({ onGlobalFloor: isGlobalFloorActive() })) {
        return;
    }

    const floor = getCurrentFloor();
    const stage = getFloorStage(floor);
    if (!Number.isInteger(floor) || !stage) {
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
        host: defaultHostForNewPlanObject(),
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
    ensureManualDeviceIdOptions();

    const hostSelect = document.getElementById('edit-light-host');
    if (hostSelect) {
        hostSelect.addEventListener('change', () => {
            if (!editingLight) {
                return;
            }
            editingLight.dataset.host = readObjectHostPicker('edit-light-host', editingLight.dataset.host || '');
            refreshLightEditorCatalog(editingLight, { force: true });
        });
    }

    const moduleSelect = document.getElementById('edit-light-module-select');
    moduleSelect.addEventListener('change', () => {
        if (moduleSelect.value === MANUAL_MODULE_VALUE) {
            // Select value is already __manual__; seed from the light / prior manual override.
            openManualModuleModal(seedForManualModal());
            return;
        }
        manualModuleSelection = null;
        const selected = parseModuleSelectValue(moduleSelect.value);
        const channel = readChannelEditorValue();
        syncChannelFieldForDevice(
            selected ? String(selected.devcode) : '',
            channel,
            selected ? formatAddress(selected.addr) : ''
        );
        syncModuleHint();
        suggestCircuitFromLevels({ forceDimOnly: true });
        syncCircuitFieldVisibility();
        syncCircuitInferenceHint();
    });

    const channelSelect = document.getElementById('edit-light-channel-select');
    channelSelect.addEventListener('change', () => {
        applyInfoChannelNameToEditor();
        suggestCircuitFromLevels({ forceDimOnly: true });
        syncCircuitPairHints();
        syncCircuitInferenceHint();
    });

    const circuitSelect = document.getElementById('edit-light-circuit');
    if (circuitSelect) {
        circuitSelect.addEventListener('change', () => {
            circuitSelect.dataset.userSet = 'true';
            syncCircuitPairHints();
            syncCircuitInferenceHint();
        });
    }
    const manualCircuitSelect = document.getElementById('manual-light-circuit');
    if (manualCircuitSelect) {
        manualCircuitSelect.addEventListener('change', () => {
            syncCircuitPairHints();
        });
    }

    document.getElementById('close-light-manual-modal-btn').addEventListener('click', () => {
        cancelLightManualModal();
    });
    document.getElementById('light-manual-modal-backdrop').addEventListener('click', () => {
        cancelLightManualModal();
    });
    document.getElementById('manual-light-device-id').addEventListener('change', () => {
        syncManualChannelField(
            document.getElementById('manual-light-device-id').value,
            readManualChannelValue()
        );
    });
    document.getElementById('apply-light-manual-btn').addEventListener('click', () => {
        applyManualModuleModal();
    });

    document.getElementById('save-light-button').addEventListener('click', async () => {
        if (!editingLight) {
            return;
        }

        const binding = readEditorModuleBinding();
        if (!binding) {
            window.alert('Choose a module address from the list, or Add manually.');
            moduleSelect.focus();
            return;
        }
        const address = formatAddress(binding.addr);
        const deviceId = String(binding.devcode || '').trim();
        if (!address) {
            window.alert('Address must be a three-digit number from 001 to 511.');
            openManualModuleModal({
                addr: binding.addr,
                deviceId,
                channel: readChannelEditorValue(),
            });
            return;
        }
        if (deviceId && !isKnownDeviceCode(deviceId)) {
            window.alert('Choose a Device ID from the list.');
            openManualModuleModal({ addr: address, deviceId, channel: readChannelEditorValue() });
            return;
        }

        const channel = readChannelEditorValue() || '0';
        const options = resolveChannelOptions(deviceId, address);
        if (
            options
            && deviceId
            && channel !== '0'
            && !options.some((item) => channelValuesMatch(item.value, channel))
        ) {
            window.alert(channelSelectPrompt(deviceId));
            document.getElementById('edit-light-channel-select').focus();
            return;
        }

        editingLight.dataset.name = fieldValue('edit-light-name', 'New Light');
        editingLight.dataset.module = address || '0';
        editingLight.dataset.deviceId = deviceId || '0';
        editingLight.dataset.channel = channel;
        editingLight.dataset.host = readObjectHostPicker('edit-light-host', editingLight.dataset.host || '');
        const circuitSelect = document.getElementById('edit-light-circuit');
        editingLight.dataset.circuit = normalizeCircuit(circuitSelect.value);
        if (circuitSelect.dataset.userSet === 'true') {
            editingLight.dataset.circuitSource = 'user';
        } else if (!editingLight.dataset.circuitSource) {
            const inferred = inferredCircuitForEditorBinding();
            if (inferred && inferred !== 'dim' && inferred === editingLight.dataset.circuit) {
                editingLight.dataset.circuitSource = 'levels';
            }
        }
        // Colour / TW: one selected channel wires brightness + colour (or TW) sides.
        if (isTwCircuit(editingLight.dataset.circuit)) {
            editingLight.dataset.twColour = defaultTwColour(editingLight.dataset.twColour);
            delete editingLight.dataset.colour;
        } else if (isColourCircuit(editingLight.dataset.circuit)) {
            editingLight.dataset.colour = defaultColourForCircuit(
                editingLight.dataset.circuit,
                editingLight.dataset.colour
            );
            delete editingLight.dataset.twColour;
        } else {
            delete editingLight.dataset.colour;
            delete editingLight.dataset.twColour;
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
        const text = gatewayMessageText(event.detail);
        const host = gatewayMessageHost(event.detail);
        const report = parseChannelMessage(text);
        if (report) {
            applyChannelReport({ ...report, host });
        }
    });

    // When a floor tab (or page jump) shows a pane, re-query levels for that floor.
    onFloorShown((floor) => {
        resyncLightsForFloor(floor);
    });

    let wasConnected = false;
    hostApi.onConnectionStatus((status) => {
        const connected = status.state === 'connected';
        // Events only reach raw TCP sessions; HTTP lights update from the hover query and their own commands.
        if (connected && !wasConnected && status.type === 'tcp' && !isDemoMode()) {
            hostApi.sendCommand(ENABLE_OUTPUT_EVENTS);
        }
        if (connected && !wasConnected && !isDemoMode()) {
            // One-shot Vol 3 names catalog for edit channel picks (shared with DIN-INT colour).
            ensureNpuNamesCatalog();
            // Levels CSV carries SCN*RGB* / SCN*TW* — names have no type codes.
            ensureNpuSceneCatalog().then((result) => {
                if (result && result.ok) {
                    applyInferredCircuitsToPlan();
                }
            });
        }
        wasConnected = connected;
    });

    document.addEventListener('npu-levels-catalog', () => {
        applyInferredCircuitsToPlan();
        if (editingLight) {
            suggestCircuitFromLevels({ forceDimOnly: true });
            syncCircuitInferenceHint();
        }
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
        if (!objectHostMatchesEvent(light.dataset.host || '', report.host || '')) {
            return;
        }
        if (report.type === 'level') {
            setLightLevel(light, report.level);
        } else if (report.type === 'colour') {
            setLightColour(light, report.colour);
        } else if (report.type === 'tw') {
            setLightTwColour(light, report.twColour);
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
    const valueLabel = menu.querySelector('.light-level-value');
    if (valueLabel) {
        valueLabel.textContent = '0%';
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
        const valueLabel = menu.querySelector('.light-level-value');
        if (valueLabel) {
            valueLabel.textContent = `${percent}%`;
        }
        menu.querySelector('.light-power-toggle').checked = level > 0;
    }
    refreshChannelDisplay(light);
}

/** Demo scene recall: apply level / colour / TW without sending gateway commands. */
export function applyDemoLightVisual(light, { level, colour, twColour } = {}) {
    if (!light) {
        return;
    }
    if (level != null) {
        setLightLevel(light, clampLevel(level));
    }
    if (colour) {
        setLightColour(light, colour);
    }
    if (twColour) {
        setLightTwColour(light, twColour);
    }
}

function setLightColour(light, colour) {
    // Live colour events discover RGB vs RGBW from #rrggbb / #wwrrggbb (Vol 1 §7.5).
    const before = normalizeCircuit(light.dataset.circuit);
    const parsed = parseWrgb(colour);
    if (!isColourCircuit(before)) {
        light.dataset.circuit = parsed && parsed.hex.length === 9 ? 'rgbw' : 'rgb';
        light.dataset.circuitSource = light.dataset.circuitSource || 'live';
    } else if (before === 'rgb' && parsed && parsed.hex.length === 9) {
        light.dataset.circuit = 'rgbw';
        light.dataset.circuitSource = light.dataset.circuitSource || 'live';
    }
    light.dataset.colour = formatWrgb(light.dataset.circuit, colour);
    const menu = light.querySelector('.LightHoverMenu');
    if (menu && menu._colourWheel) {
        menu._colourWheel.setColour(light.dataset.colour);
    }
    refreshChannelDisplay(light);
    persistCircuitIfChanged(light, before);
}

function setLightTwColour(light, twColour) {
    const before = normalizeCircuit(light.dataset.circuit);
    if (!isTwCircuit(before)) {
        light.dataset.circuit = 'tw';
        light.dataset.circuitSource = light.dataset.circuitSource || 'live';
    }
    const token = formatTwColourToken(twColour) || defaultTwColour(twColour);
    light.dataset.twColour = token;
    const menu = light.querySelector('.LightHoverMenu');
    const slider = menu && menu.querySelector('.light-tw-slider');
    if (slider) {
        const kelvin = parseTwKelvin(token);
        if (slider._pipSlider) {
            slider._pipSlider.setValue(kelvin);
        } else {
            slider.value = String(kelvin);
        }
    }
    refreshChannelDisplay(light);
    persistCircuitIfChanged(light, before);
}

/** Persist when live/levels discovery upgrades circuit so RGB/TW UI survives reload. */
function persistCircuitIfChanged(light, previousCircuit) {
    const next = normalizeCircuit(light.dataset.circuit);
    if (normalizeCircuit(previousCircuit) === next) {
        return;
    }
    persistLight(light);
}

function applyLightAppearance(light) {
    const appearance = lightAppearance({
        circuit: light.dataset.circuit,
        level: Number(light.dataset.level || 0),
        colour: light.dataset.colour,
        twColour: light.dataset.twColour,
    });
    light.classList.toggle('on', appearance.on);
    light.classList.toggle('colour-circuit', isColourCircuit(appearance.circuit));
    light.classList.toggle('tw-circuit', isTwCircuit(appearance.circuit));
    light.style.setProperty('--level', String(appearance.level / 255));
    light.style.setProperty('--light-fill', appearance.fill);
    light.style.setProperty('--light-glow', appearance.glow);
}

function sendLightLevel(light, level) {
    // Demo keeps the control UI fake-local; main also blocks sendCommand while demo.
    if (!isDemoMode()) {
        sendLightCommand(light, fadeCommand(light.dataset, level));
    }
    setLightLevel(light, level);
}

/** Same query set as hover/edit `queryLightLevel`, for host-batched floor seed. */
function lightLiveQueries(light) {
    const parts = [];
    const level = levelQuery(light.dataset);
    if (level) {
        parts.push(level);
    }
    // Colour / TW second sides share the same channel address as brightness.
    if (hasColourChannelPair(light.dataset)) {
        const colour = colourQuery(light.dataset);
        if (colour) {
            parts.push(colour);
        }
        return parts;
    }
    if (hasTwChannelPair(light.dataset)) {
        const tw = twColourQuery(light.dataset);
        if (tw) {
            parts.push(tw);
        }
        return parts;
    }
    // Dim / unknown: ?CHAN/?DMX status discovers colour/TW (docs §7.5.5). Skip DALI (level-only).
    if (commandFamily(light.dataset) === 'DALI') {
        return parts;
    }
    const status = statusQuery(light.dataset);
    if (status) {
        parts.push(status);
    }
    return parts;
}

function queryLightLevel(light) {
    if (isDemoMode()) {
        return;
    }
    lightLiveQueries(light).forEach((command) => {
        sendLightCommand(light, command);
    });
}

/**
 * Seed live levels (+ colour/TW or status) for lights on a numbered floor.
 * Host-batched like scene/plate resync; replies flow through `applyChannelReport`.
 */
export function resyncLightsForFloor(floor) {
    if (isDemoMode()) {
        return;
    }
    const floorNum = Number(floor);
    if (!Number.isInteger(floorNum) || floorNum < 1) {
        return;
    }
    const byHost = new Map();
    document.querySelectorAll(`#floor-pane-${floorNum} .light`).forEach((light) => {
        const queries = lightLiveQueries(light);
        if (!queries.length) {
            return;
        }
        const options = sendOptionsForObjectHost(light.dataset.host);
        const key = options.host || '';
        if (!byHost.has(key)) {
            byHost.set(key, []);
        }
        byHost.get(key).push(...queries);
    });
    byHost.forEach((queries, host) => {
        if (!queries.length) {
            return;
        }
        hostApi.sendCommand(queries.join(''), host ? { host } : {});
    });
}

function sendLightColour(light, colour) {
    const next = formatWrgb(light.dataset.circuit, colour);
    // Demo keeps the colour wheel fake-local; main also blocks sendCommand while demo.
    if (!isDemoMode()) {
        sendLightCommand(light, colourFadeCommand({ ...light.dataset, colour: next }, next));
    }
    setLightColour(light, next);
    // Colour changes are visible only when the zone has level; restore or full-on.
    if (!(Number(light.dataset.level) > 0)) {
        sendLightLevel(light, Number(light.dataset.lastLevel) || 255);
    }
}

function sendLightTwColour(light, kelvin) {
    const next = formatTwCommandValue(kelvin);
    if (!isDemoMode()) {
        sendLightCommand(light, twColourFadeCommand(light.dataset, next));
    }
    setLightTwColour(light, next);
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
        syncTwSlider(light, assigned);
    }
}

function lightTitle(light) {
    const parts = [light.dataset.name, describeChannel(light.dataset)];
    if (hasColourChannelPair(light.dataset)) {
        parts.push('brightness + colour');
    } else if (hasTwChannelPair(light.dataset)) {
        parts.push('brightness + TW');
    }
    if (light.dataset.level !== undefined && channelAddress(light.dataset)) {
        parts.push(`${levelToPercent(Number(light.dataset.level))}%`);
    }
    if (isTwCircuit(light.dataset.circuit) && light.dataset.twColour) {
        const kelvin = parseTwKelvin(light.dataset.twColour);
        if (kelvin) {
            parts.push(`${kelvin}K`);
        }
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
                <span class="light-level-value">0%</span>
            </div>
            <input type="range" class="light-level-slider" min="0" max="100" step="1" value="0" aria-label="Brightness" />
            <div class="light-tw-slot" hidden>
                <p class="light-menu-tw-label">Colour temperature</p>
                <input type="range" class="light-tw-slider" min="${TW_KELVIN_MIN}" max="${TW_KELVIN_MAX}" step="${TW_KELVIN_STEP}" value="2700" aria-label="Colour temperature" />
            </div>
            <div class="light-colour-slot"></div>
        </div>
    `;

    const slider = menu.querySelector('.light-level-slider');
    const toggle = menu.querySelector('.light-power-toggle');
    const valueLabel = menu.querySelector('.light-level-value');
    const twSlider = menu.querySelector('.light-tw-slider');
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

    enhanceRangeWithPip(slider, {
        variant: SLIDER_VARIANT_LEVEL,
        onValue: (_raw, formatted) => {
            valueLabel.textContent = formatted;
        },
    });
    enhanceRangeWithPip(twSlider, {
        variant: SLIDER_VARIANT_TW,
        format: (value) => `${Math.round(Number(value) || TW_KELVIN_MIN)}K`,
    });
    slider.addEventListener('change', () => {
        sendLightLevel(light, percentToLevel(slider.value));
    });
    twSlider.addEventListener('input', () => {
        if (!isTwCircuit(light.dataset.circuit)) {
            return;
        }
        light.dataset.twColour = formatTwCommandValue(twSlider.value);
        applyLightAppearance(light);
    });
    twSlider.addEventListener('change', () => {
        if (!isTwCircuit(light.dataset.circuit)) {
            return;
        }
        sendLightTwColour(light, twSlider.value);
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

function syncTwSlider(light, assigned = channelAddress(light.dataset) !== null) {
    const menu = light.querySelector('.LightHoverMenu');
    if (!menu) {
        return;
    }
    const slot = menu.querySelector('.light-tw-slot');
    const slider = menu.querySelector('.light-tw-slider');
    if (!slot || !slider) {
        return;
    }
    const show = isTwCircuit(light.dataset.circuit) && commandFamily(light.dataset) !== 'DALI';
    slot.hidden = !show;
    slider.disabled = !assigned || !show;
    if (show) {
        const kelvin = parseTwKelvin(light.dataset.twColour || defaultTwColour());
        if (slider._pipSlider) {
            slider._pipSlider.setValue(kelvin);
        } else {
            slider.value = String(kelvin);
        }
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
    lightElement.dataset.host = light.host || '';
    if (isTwCircuit(lightElement.dataset.circuit)) {
        lightElement.dataset.twColour = defaultTwColour(light.twColour || light.colour);
    } else if (isColourCircuit(lightElement.dataset.circuit)) {
        lightElement.dataset.colour = defaultColourForCircuit(lightElement.dataset.circuit, light.colour);
    }

    const glyph = document.createElement('span');
    glyph.className = 'light-glyph';
    lightElement.appendChild(glyph);
    lightElement.appendChild(buildLightEditChip(lightElement));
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

/** Overlapping-squares glyph for the unlock Duplicate control. */
const DUPLICATE_ICON_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">'
    + '<rect x="5.25" y="5.25" width="8" height="8" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.4"/>'
    + '<rect x="2.75" y="2.75" width="8" height="8" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.4"/>'
    + '</svg>';

/**
 * Snapshot of plan-light settings for Duplicate (same floor; caller supplies id + offset).
 * Pure helper so tests can assert copied fields without mounting the plan.
 */
export function lightDuplicateSpec(source, { id, left, top } = {}) {
    const dataset = (source && source.dataset) || {};
    return {
        id,
        floor: Number(dataset.floor),
        left,
        top,
        name: dataset.name || 'New Light',
        module: dataset.module || '0',
        channel: dataset.channel || '0',
        deviceId: dataset.deviceId || '0',
        icon: dataset.icon || 'general',
        circuit: dataset.circuit || 'dim',
        host: dataset.host || '',
        colour: dataset.colour,
        twColour: dataset.twColour,
        circuitSource: dataset.circuitSource || '',
        isOn: false,
    };
}

function stopLightChipPointer(event) {
    // Keep plan drag / light menu from starting when pressing chip controls.
    event.stopPropagation();
}

function buildLightEditChip(light) {
    const chip = document.createElement('div');
    chip.className = 'light-edit-chip';
    chip.setAttribute('role', 'group');
    chip.setAttribute('aria-label', 'Light edit actions');

    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'light-edit-chip-btn light-edit-btn';
    edit.title = 'Edit light';
    edit.setAttribute('aria-label', 'Edit light');
    edit.innerHTML = '<img src="assets/edit.png" alt="" />';

    const divider = document.createElement('span');
    divider.className = 'light-edit-chip-divider';
    divider.setAttribute('aria-hidden', 'true');

    const duplicate = document.createElement('button');
    duplicate.type = 'button';
    duplicate.className = 'light-edit-chip-btn light-duplicate-btn';
    duplicate.title = 'Duplicate';
    duplicate.setAttribute('aria-label', 'Duplicate');
    duplicate.innerHTML = DUPLICATE_ICON_SVG;

    edit.addEventListener('mousedown', stopLightChipPointer);
    edit.addEventListener('pointerdown', stopLightChipPointer);
    duplicate.addEventListener('mousedown', stopLightChipPointer);
    duplicate.addEventListener('pointerdown', stopLightChipPointer);

    edit.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (!light.classList.contains('locked')) {
            openLightEditor(light);
        }
    });

    duplicate.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (!light.classList.contains('locked')) {
            duplicateLightOnPlan(light);
        }
    });

    chip.append(edit, divider, duplicate);
    return chip;
}

/**
 * Copy every plan setting onto a new light on the same floor, offset so it does not stack.
 */
async function duplicateLightOnPlan(source) {
    const stage = source.parentElement;
    if (!stage) {
        return null;
    }

    const originLeft = parseFloat(source.style.left);
    const originTop = parseFloat(source.style.top);
    const placement = nextFreePlanPosition(stage, {
        left: Number.isFinite(originLeft) ? originLeft : 45,
        top: Number.isFinite(originTop) ? originTop : 45,
    });

    const spec = lightDuplicateSpec(source, {
        id: nextLightId(),
        left: placement.left,
        top: placement.top,
    });
    const lightElement = createLightElement(spec);
    if (spec.circuitSource) {
        lightElement.dataset.circuitSource = spec.circuitSource;
    }

    // Chip is only usable while unlocked; keep the copy editable on the same pass.
    lightElement.classList.toggle('locked', source.classList.contains('locked'));

    stage.appendChild(lightElement);
    attachLightInteractions(lightElement);
    await persistLight(lightElement);
    return lightElement;
}

function openLightControlMenu(light) {
    closeOtherLightMenus(light);
    light.classList.add('menu-open');
    light.dataset.restoreTitle = light.title || lightTitle(light);
    light.removeAttribute('title');
    queryLightLevel(light);
}

function closeLightControlMenu(light) {
    if (!light || !light.classList.contains('menu-open')) {
        return;
    }
    light.classList.remove('menu-open');
    // Inputs keep :focus-within after a click; blur so the menu can hide.
    const active = document.activeElement;
    if (active && light.contains(active) && typeof active.blur === 'function') {
        active.blur();
    }
    if (light.dataset.restoreTitle !== undefined) {
        light.title = light.dataset.restoreTitle;
        delete light.dataset.restoreTitle;
    }
}

function closeOtherLightMenus(exceptLight) {
    document.querySelectorAll('.light.menu-open').forEach((openLight) => {
        if (openLight !== exceptLight) {
            closeLightControlMenu(openLight);
        }
    });
}

function ensureLightMenuDismissListener() {
    if (lightMenuDismissBound) {
        return;
    }
    lightMenuDismissBound = true;
    // pointerdown so touch and mouse both dismiss before a competing click elsewhere.
    document.addEventListener('pointerdown', (event) => {
        const open = document.querySelector('.light.menu-open');
        if (!open) {
            return;
        }
        // Stay open while dragging sliders / using the colour wheel inside the menu.
        if (open.contains(event.target)) {
            return;
        }
        closeLightControlMenu(open);
    }, true);
}

function attachLightInteractions(light) {
    ensureLightMenuDismissListener();

    light.addEventListener('mousedown', (event) => {
        if (
            event.button !== 0
            || light.classList.contains('locked')
            || event.target.closest('.LightHoverMenu')
            || event.target.closest('.plan-edit-btn, .light-edit-chip')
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

    // Locked plan: click/tap the lamp to toggle the control menu (no hover required).
    light.addEventListener('click', (event) => {
        if (!light.classList.contains('locked')) {
            return;
        }
        if (event.target.closest('.LightHoverMenu') || event.target.closest('.plan-edit-btn, .light-edit-chip')) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        if (light.classList.contains('menu-open')) {
            closeLightControlMenu(light);
        } else {
            openLightControlMenu(light);
        }
    });

    // Fallback: double-click still opens the editor while unlocked.
    light.addEventListener('dblclick', (event) => {
        event.stopPropagation();
        if (event.target.closest('.LightHoverMenu') || event.target.closest('.plan-edit-btn, .light-edit-chip')) {
            return;
        }
        if (!light.classList.contains('locked')) {
            openLightEditor(light);
        }
    });
}

function openLightEditor(light) {
    editingLight = light;
    manualModuleSelection = null;
    setLightManualModalOpen(false);
    document.getElementById('edit-light-name').value = light.dataset.name || '';
    const circuitSelect = document.getElementById('edit-light-circuit');
    circuitSelect.value = normalizeCircuit(light.dataset.circuit);
    delete circuitSelect.dataset.userSet;
    selectedIcon = normalizeLightIcon(light.dataset.icon || guessIconFromName(light.dataset.name));
    ensureIconPicker();
    syncIconPickerSelection();
    syncObjectHostPicker('edit-light-host-field', 'edit-light-host', light.dataset.host || '');

    const moduleAddr = formatAddress(light.dataset.module) || '';
    const deviceId = String(light.dataset.deviceId || '').trim();
    const channel = light.dataset.channel || '';
    if (moduleAddr && deviceId && Number(deviceId) > 0) {
        const key = moduleSelectValue({ addr: Number(moduleAddr), devcode: Number(deviceId) });
        const inCatalog = listCachedLightingModules().some((module) => moduleSelectValue(module) === key);
        if (!inCatalog && Number(moduleAddr) > 0) {
            manualModuleSelection = {
                addr: Number(moduleAddr),
                devcode: Number(deviceId),
                channel,
            };
        }
    }

    populateModuleSelect(moduleAddr, deviceId);
    syncChannelFieldForDevice(deviceId, channel, moduleAddr);
    syncModuleHint();
    suggestCircuitFromLevels({ forceDimOnly: true });
    syncCircuitFieldVisibility();
    syncCircuitInferenceHint();

    openEditor('lighteditmenu');
    document.getElementById('edit-light-name').focus();
    refreshLightEditorCatalog(light);
}

/**
 * Load Info names/levels for the light’s bound NPU and refresh address/channel pickers.
 * Call again when the editor NPU host select changes — catalogs are per-NPU.
 */
function refreshLightEditorCatalog(light, { force = false } = {}) {
    if (!light) {
        return Promise.resolve(null);
    }
    const hostBinding = readObjectHostPicker('edit-light-host', light.dataset.host || '');
    const catalogFilters = catalogFiltersForObjectHost(hostBinding);
    const namesPromise = force
        ? refreshNpuCircuitCatalog(catalogFilters)
            .catch((error) => ({ ok: false, error: error.message || String(error) }))
        : ensureNpuNamesCatalog(catalogFilters);
    // Refresh names for this host; re-sync module + channel lists when the catalog arrives.
    const namesDone = namesPromise.then((result) => {
        if (!editingLight || editingLight !== light || !result || !result.ok) {
            return result;
        }
        const binding = readEditorModuleBinding() || {
            addr: formatAddress(light.dataset.module) || light.dataset.module,
            devcode: light.dataset.deviceId,
        };
        const addr = formatAddress(binding.addr) || '';
        const device = String(binding.devcode || '').trim();
        if (manualModuleSelection) {
            const key = moduleSelectValue(manualModuleSelection);
            const nowListed = listCachedLightingModules().some((module) => moduleSelectValue(module) === key);
            if (nowListed) {
                manualModuleSelection = null;
            }
        }
        populateModuleSelect(addr, device);
        syncChannelFieldForDevice(
            device,
            readChannelEditorValue() || light.dataset.channel || '',
            addr
        );
        syncModuleHint();
        suggestCircuitFromLevels({ forceDimOnly: true });
        syncCircuitFieldVisibility();
        syncCircuitInferenceHint();
        return result;
    });
    if (isDemoMode()) {
        return namesDone;
    }
    const levelsDone = ensureNpuSceneCatalog(catalogFilters, {
        force: force || Boolean(catalogFilters.host),
    }).then((result) => {
        if (!editingLight || editingLight !== light || !result || !result.ok) {
            return result;
        }
        suggestCircuitFromLevels({ forceDimOnly: true });
        syncCircuitInferenceHint();
        return result;
    });
    return Promise.all([namesDone, levelsDone]);
}

function readChannelEditorValue() {
    const select = document.getElementById('edit-light-channel-select');
    return select ? select.value.trim() : '';
}

function readEditorModuleBinding() {
    if (manualModuleSelection && manualModuleSelection.addr != null) {
        return {
            addr: manualModuleSelection.addr,
            devcode: manualModuleSelection.devcode,
        };
    }
    const select = document.getElementById('edit-light-module-select');
    if (!select || !select.value || select.value === MANUAL_MODULE_VALUE) {
        return null;
    }
    return parseModuleSelectValue(select.value);
}

function populateModuleSelect(currentAddr = '', currentDeviceId = '') {
    const select = document.getElementById('edit-light-module-select');
    if (!select) {
        return;
    }
    const modules = listCachedLightingModules().slice().sort((a, b) => (
        a.addr - b.addr || a.devcode - b.devcode
    ));
    const areas = new Map((getCachedCatalog().areas || []).map((area) => [area.number, area.name]));
    const desiredKey = currentAddr && currentDeviceId && Number(currentDeviceId) > 0
        ? moduleSelectValue({ addr: Number(currentAddr), devcode: Number(currentDeviceId) })
        : '';

    select.innerHTML = '';
    const blank = document.createElement('option');
    blank.value = '';
    blank.textContent = modules.length ? 'Select module…' : 'No modules in Info catalog…';
    select.appendChild(blank);

    modules.forEach((module) => {
        const option = document.createElement('option');
        option.value = moduleSelectValue(module);
        option.textContent = formatModuleOptionLabel(module, areas.get(module.area) || '');
        select.appendChild(option);
    });

    if (manualModuleSelection) {
        const manualKey = moduleSelectValue(manualModuleSelection);
        if (manualKey && !modules.some((module) => moduleSelectValue(module) === manualKey)) {
            const option = document.createElement('option');
            option.value = manualKey;
            option.textContent = formatManualModuleLabel(manualModuleSelection);
            select.appendChild(option);
        }
    }

    const addManual = document.createElement('option');
    addManual.value = MANUAL_MODULE_VALUE;
    addManual.textContent = 'Add manually…';
    select.appendChild(addManual);

    if (desiredKey && [...select.options].some((option) => option.value === desiredKey)) {
        select.value = desiredKey;
    } else if (manualModuleSelection) {
        const manualKey = moduleSelectValue(manualModuleSelection);
        select.value = [...select.options].some((option) => option.value === manualKey)
            ? manualKey
            : MANUAL_MODULE_VALUE;
    } else {
        select.value = '';
    }
}

function formatModuleOptionLabel(module, areaName = '') {
    const addr = formatAddress(module.addr) || String(module.addr);
    const named = String(module.name || '').trim();
    const device = DEVICE_CODES.find((item) => item.code === Number(module.devcode));
    const deviceText = device
        ? formatDeviceOption(device)
        : String(module.devcode).padStart(2, '0');
    const base = named || `Module ${addr}`;
    const area = String(areaName || '').trim();
    return area ? `${addr} — ${base} (${area}) · ${deviceText}` : `${addr} — ${base} · ${deviceText}`;
}

function formatManualModuleLabel(selection) {
    const addr = formatAddress(selection.addr) || String(selection.addr || '');
    const device = DEVICE_CODES.find((item) => item.code === Number(selection.devcode));
    const deviceText = device
        ? formatDeviceOption(device)
        : String(selection.devcode || '').padStart(2, '0');
    return `${addr} — Manual · ${deviceText}`;
}

function syncModuleHint() {
    const hint = document.getElementById('edit-light-module-hint');
    if (!hint) {
        return;
    }
    if (manualModuleSelection) {
        const addr = formatAddress(manualModuleSelection.addr) || String(manualModuleSelection.addr || '');
        hint.hidden = false;
        hint.textContent = `Manual address ${addr}. Choose “Add manually…” to change it.`;
        return;
    }
    const modules = listCachedLightingModules();
    if (!modules.length && !isDemoMode()) {
        hint.hidden = false;
        hint.textContent = 'No MODULE rows from NPU Info yet — use Add manually, or connect so names can load.';
        return;
    }
    hint.hidden = true;
    hint.textContent = '';
}

/**
 * Circuit type is always editable (catalog + Add manually).
 * Info names have no type codes — value may be inferred from levels / live status.
 */
function syncCircuitFieldVisibility() {
    const field = document.getElementById('edit-light-circuit-field');
    if (!field) {
        return;
    }
    field.hidden = false;
    syncCircuitPairHints();
    syncCircuitInferenceHint();
}

function circuitLabel(circuit) {
    const kind = normalizeCircuit(circuit);
    if (kind === 'tw') {
        return 'Tuneable white';
    }
    if (kind === 'rgbw') {
        return 'RGBW';
    }
    if (kind === 'rgb') {
        return 'RGB';
    }
    return 'Normal dimming';
}

function circuitPairHintText(circuit) {
    const kind = normalizeCircuit(circuit);
    if (isTwCircuit(kind)) {
        return 'Tuneable white uses the selected channel for both brightness and colour temperature (CHANTWCOLR / DMXTWCOLR side).';
    }
    if (isColourCircuit(kind)) {
        return 'Colour circuits use the selected channel for both brightness and colour (CHANRGBCOLR / DMXRGBCOLR side).';
    }
    return '';
}

/** Hint when circuit is RGB/RGBW or TW — one channel wires brightness + colour/TW sides. */
function syncCircuitPairHints() {
    const editCircuit = normalizeCircuit((document.getElementById('edit-light-circuit') || {}).value || 'dim');
    const manualCircuit = normalizeCircuit((document.getElementById('manual-light-circuit') || {}).value || 'dim');
    const editHint = document.getElementById('edit-light-pair-hint');
    const manualHint = document.getElementById('manual-light-pair-hint');
    const editText = circuitPairHintText(editCircuit);
    if (editHint) {
        editHint.textContent = editText;
        editHint.hidden = !editText;
    }
    if (manualHint) {
        const manualText = circuitPairHintText(manualCircuit);
        manualHint.textContent = manualText;
        manualHint.hidden = !manualText;
    }
}

function editorBindingForCircuitLookup() {
    const binding = readEditorModuleBinding();
    const channel = readChannelEditorValue()
        || (editingLight && editingLight.dataset.channel)
        || '';
    if (!binding || !channel || channel === '0') {
        return null;
    }
    return {
        addr: binding.addr,
        module: binding.addr,
        devcode: binding.devcode,
        deviceId: binding.devcode,
        channel,
        family: String(channel).toLowerCase().startsWith('dmx') ? 'DMX' : 'CHAN',
    };
}

function inferredCircuitForEditorBinding() {
    const binding = editorBindingForCircuitLookup();
    if (!binding) {
        return 'dim';
    }
    return lookupLiveCircuitType(binding);
}

/**
 * Fill Circuit from Info levels when still Normal dimming (does not override user/manual type).
 */
function suggestCircuitFromLevels({ forceDimOnly = true } = {}) {
    const circuitSelect = document.getElementById('edit-light-circuit');
    if (!circuitSelect) {
        return;
    }
    if (circuitSelect.dataset.userSet === 'true') {
        return;
    }
    const current = normalizeCircuit(circuitSelect.value);
    if (forceDimOnly && current !== 'dim') {
        return;
    }
    const inferred = inferredCircuitForEditorBinding();
    if (inferred && inferred !== 'dim') {
        circuitSelect.value = inferred;
    }
}

function syncCircuitInferenceHint() {
    const hint = document.getElementById('edit-light-circuit-hint');
    if (!hint) {
        return;
    }
    const circuitSelect = document.getElementById('edit-light-circuit');
    const current = normalizeCircuit(circuitSelect && circuitSelect.value);
    const inferred = inferredCircuitForEditorBinding();
    const source = editingLight && editingLight.dataset.circuitSource;

    if (inferred && inferred !== 'dim') {
        if (current === inferred) {
            hint.textContent = `Inferred from NPU Info levels (${circuitLabel(inferred)}). Confirm or change if this fixture differs.`;
        } else {
            hint.textContent = `Info levels suggest ${circuitLabel(inferred)} for this channel (names have no type codes).`;
        }
        hint.hidden = false;
        return;
    }
    if (source === 'live' && current !== 'dim') {
        hint.textContent = `Detected from live channel status (${circuitLabel(current)}). Confirm or change if wrong.`;
        hint.hidden = false;
        return;
    }
    if (current !== 'dim') {
        hint.textContent = 'Info names have no circuit-type codes — confirm this matches the fixture.';
        hint.hidden = false;
        return;
    }
    hint.textContent = '';
    hint.hidden = true;
}

/**
 * Upgrade dim plan lights when Info levels list SCN*RGB* / SCN*TW* for their channel.
 * Never overrides a non-dim circuit (user / prior discovery wins).
 */
function applyInferredCircuitsToPlan() {
    document.querySelectorAll('.light').forEach((light) => {
        const current = normalizeCircuit(light.dataset.circuit);
        if (current !== 'dim') {
            return;
        }
        if (light.dataset.circuitSource === 'user') {
            return;
        }
        const inferred = lookupLiveCircuitType(light.dataset);
        if (!inferred || inferred === 'dim') {
            return;
        }
        light.dataset.circuit = inferred;
        light.dataset.circuitSource = 'levels';
        if (isTwCircuit(inferred)) {
            light.dataset.twColour = defaultTwColour(light.dataset.twColour);
            delete light.dataset.colour;
        } else if (isColourCircuit(inferred)) {
            light.dataset.colour = defaultColourForCircuit(inferred, light.dataset.colour);
            delete light.dataset.twColour;
        }
        applyLightAppearance(light);
        persistLight(light);
    });
}

function channelValuesMatch(a, b) {
    const left = String(a ?? '').trim();
    const right = String(b ?? '').trim();
    if (!left || !right) {
        return left === right;
    }
    if (/^\d+$/.test(left) && /^\d+$/.test(right)) {
        return Number(left) === Number(right);
    }
    return left.toLowerCase() === right.toLowerCase();
}

function syncChannelFieldForDevice(deviceId, currentValue, moduleAddr = '') {
    const select = document.getElementById('edit-light-channel-select');
    if (!select) {
        return;
    }
    const options = resolveChannelOptions(deviceId, moduleAddr) || [];

    select.innerHTML = '';
    const blank = document.createElement('option');
    blank.value = '';
    blank.textContent = options.length ? 'Select channel…' : (deviceId ? 'No channels for this module…' : 'Select a module first…');
    select.appendChild(blank);
    options.forEach((item) => {
        const option = document.createElement('option');
        option.value = item.value;
        option.textContent = item.label;
        const channelName = String(item.name || '').trim();
        if (channelName) {
            option.dataset.channelName = channelName;
        }
        select.appendChild(option);
    });

    const current = String(currentValue || '');
    const matched = options.find((item) => channelValuesMatch(item.value, current));
    if (matched) {
        select.value = matched.value;
    } else if (current) {
        // Preserve a current value even when it is not in the catalog list (e.g. mid-edit).
        const orphan = document.createElement('option');
        orphan.value = current;
        orphan.textContent = `Current (${current})`;
        select.appendChild(orphan);
        select.value = current;
    } else {
        select.value = '';
    }
    select.disabled = !deviceId;
}

/** When the user picks an Info catalog channel, fill Name from that channel (still editable). */
function applyInfoChannelNameToEditor() {
    const select = document.getElementById('edit-light-channel-select');
    const nameInput = document.getElementById('edit-light-name');
    if (!select || !nameInput || manualModuleSelection) {
        return;
    }
    const option = select.selectedOptions && select.selectedOptions[0];
    const channelName = option && option.dataset ? String(option.dataset.channelName || '').trim() : '';
    if (!channelName) {
        return;
    }
    nameInput.value = channelName;
}

function ensureManualDeviceIdOptions() {
    const select = document.getElementById('manual-light-device-id');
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

function seedForManualModal() {
    if (manualModuleSelection) {
        return {
            addr: manualModuleSelection.addr,
            deviceId: manualModuleSelection.devcode,
            channel: manualModuleSelection.channel || readChannelEditorValue(),
        };
    }
    if (editingLight) {
        return {
            addr: editingLight.dataset.module,
            deviceId: editingLight.dataset.deviceId,
            channel: readChannelEditorValue() || editingLight.dataset.channel || '',
        };
    }
    return {
        channel: readChannelEditorValue(),
    };
}

function openManualModuleModal(seed = null) {
    ensureManualDeviceIdOptions();
    const binding = seed || readEditorModuleBinding() || seedForManualModal();
    const addressInput = document.getElementById('manual-light-module');
    const deviceSelect = document.getElementById('manual-light-device-id');
    const circuitSelect = document.getElementById('manual-light-circuit');
    const mainCircuit = document.getElementById('edit-light-circuit');
    addressInput.value = formatAddress(binding.addr) || (binding.addr ? String(binding.addr) : '');
    const deviceId = String(binding.deviceId ?? binding.devcode ?? '').trim();
    deviceSelect.value = deviceId && isKnownDeviceCode(deviceId) ? String(Number(deviceId)) : '';
    const channelSeed = binding.channel != null && binding.channel !== ''
        ? binding.channel
        : (readChannelEditorValue() || '');
    syncManualChannelField(deviceSelect.value, channelSeed);
    if (circuitSelect) {
        circuitSelect.value = normalizeCircuit(
            binding.circuit
            || (mainCircuit && mainCircuit.value)
            || (editingLight && editingLight.dataset.circuit)
            || 'dim'
        );
    }
    setLightManualModalOpen(true);
}

/** Close the Add manually popup and restore the Address select (Escape / backdrop / X). */
export function cancelLightManualModal() {
    if (!isLightManualModalOpenSafe()) {
        setLightManualModalOpen(false);
        return;
    }
    setLightManualModalOpen(false);
    // Restore the previous module selection if the user backed out of Add manually.
    const binding = manualModuleSelection || (editingLight && {
        addr: editingLight.dataset.module,
        devcode: editingLight.dataset.deviceId,
    });
    populateModuleSelect(
        binding ? formatAddress(binding.addr) || binding.addr : '',
        binding ? String(binding.devcode || '') : ''
    );
    syncModuleHint();
    syncCircuitFieldVisibility();
}

function isLightManualModalOpenSafe() {
    const modal = document.getElementById('light-manual-modal');
    return Boolean(modal && modal.classList.contains('is-open'));
}

function applyManualModuleModal() {
    const addressInput = document.getElementById('manual-light-module');
    const deviceSelect = document.getElementById('manual-light-device-id');
    const address = formatAddress(addressInput.value);
    const deviceId = deviceSelect.value.trim();
    if (!address) {
        window.alert('Address must be a three-digit number from 001 to 511.');
        addressInput.focus();
        return;
    }
    if (!deviceId || !isKnownDeviceCode(deviceId)) {
        window.alert('Choose a Device ID from the list.');
        deviceSelect.focus();
        return;
    }
    const channel = readManualChannelValue();
    const options = resolveChannelOptions(deviceId, address);
    if (options && channel && !options.some((item) => channelValuesMatch(item.value, channel))) {
        window.alert(channelSelectPrompt(deviceId));
        const channelSelect = document.getElementById('manual-light-channel-select');
        if (channelSelect && !channelSelect.hidden) {
            channelSelect.focus();
        } else {
            document.getElementById('manual-light-channel').focus();
        }
        return;
    }

    const circuitSelect = document.getElementById('manual-light-circuit');
    const circuit = normalizeCircuit(circuitSelect ? circuitSelect.value : 'dim');
    const mainCircuit = document.getElementById('edit-light-circuit');
    if (mainCircuit) {
        mainCircuit.value = circuit;
        mainCircuit.dataset.userSet = 'true';
    }

    manualModuleSelection = {
        addr: Number(address),
        devcode: Number(deviceId),
        channel: channel || '',
    };
    // If the catalog already lists this module, prefer the catalog entry.
    const key = moduleSelectValue(manualModuleSelection);
    if (listCachedLightingModules().some((module) => moduleSelectValue(module) === key)) {
        manualModuleSelection = null;
    }

    populateModuleSelect(address, deviceId);
    syncChannelFieldForDevice(deviceId, channel || '', address);
    syncModuleHint();
    syncCircuitFieldVisibility();
    setLightManualModalOpen(false);
}

function readManualChannelValue() {
    const select = document.getElementById('manual-light-channel-select');
    const input = document.getElementById('manual-light-channel');
    if (select && !select.hidden) {
        return select.value.trim();
    }
    return input ? input.value.trim() : '';
}

function syncManualChannelField(deviceId, currentValue = '') {
    const select = document.getElementById('manual-light-channel-select');
    const selectLabel = document.getElementById('manual-light-channel-select-label');
    const input = document.getElementById('manual-light-channel');
    const inputLabel = document.getElementById('manual-light-channel-label');
    if (!select || !input) {
        return;
    }
    const options = channelOptionsForDevice(deviceId);

    if (!options) {
        select.hidden = true;
        if (selectLabel) {
            selectLabel.hidden = true;
        }
        input.hidden = false;
        if (inputLabel) {
            inputLabel.hidden = false;
        }
        input.value = currentValue || '';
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
    const matched = options.find((item) => channelValuesMatch(item.value, currentValue));
    select.value = matched ? matched.value : '';
    select.hidden = false;
    if (selectLabel) {
        selectLabel.hidden = false;
    }
    input.hidden = true;
    if (inputLabel) {
        inputLabel.hidden = true;
    }
}

function closeLightEditor() {
    setLightManualModalOpen(false);
    closeEditor('lighteditmenu');
    editingLight = null;
    manualModuleSelection = null;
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
        host: light.dataset.host || '',
    };
}

async function persistLight(light) {
    const result = await hostApi.saveLight(lightRecord(light));
    if (!result.success) {
        console.error('Failed to save light:', result.error);
    }
    return result.success;
}

async function removeLight(light) {
    const id = Number(light.dataset.id);
    const result = await hostApi.deleteLight(id);
    if (!result.success) {
        console.error('Failed to delete light:', result.error);
        return false;
    }
    closeLightControlMenu(light);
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
