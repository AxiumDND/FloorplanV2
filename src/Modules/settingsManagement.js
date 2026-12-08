// The main process owns settings.json and sends the renderer a view of it. The view never holds
// the password, only whether one is saved.

import { getCatalogSource, useDemoSceneCatalog, useEmptySceneCatalog } from './npuCatalog.js';
import { clearCachedCatalog, useDemoNamesCatalog } from './npuInfoNames.js';
import { setConnectionModalOpen } from './panelControls.js';
import './npuHostBinding.js';

const hostBinding = globalThis.ModeFloorplanNpuHostBinding;

const MAX_FLOORS = 6;

/** Last connection hosts/primary from populateSettingsForm (for object editors). */
let cachedNpuConnection = { host: '', hosts: [] };

function position(value) {
    return `${Number(value).toFixed(4)}%`;
}

export function loadLightData(settings) {
    return ((settings && settings.lights) || []).map((light) => ({
        id: light.id,
        floor: light.floor,
        left: position(light.x),
        top: position(light.y),
        name: light.name,
        module: light.module,
        channel: light.channel,
        deviceId: light.deviceId,
        icon: light.icon || 'general',
        circuit: light.circuit || 'dim',
        host: hostBinding.normalizeObjectHost(light.host),
        isOn: false,
        level: 100,
    }));
}

export function loadSceneButtonData(settings) {
    return ((settings && settings.scenes) || []).map((button) => ({
        id: button.id,
        floor: button.floor,
        left: position(button.x),
        top: position(button.y),
        name: button.name,
        scene: button.scene,
        area: button.area || '0',
        groupByArea: button.groupByArea !== false,
        host: hostBinding.normalizeObjectHost(button.host),
    }));
}

export function loadPageButtonData(settings) {
    return ((settings && settings.pages) || []).map((button) => ({
        id: button.id,
        floor: button.floor,
        left: position(button.x),
        top: position(button.y),
        name: button.name,
        target: button.target,
    }));
}

export function loadAreaScenesButtonData(settings) {
    return ((settings && settings.areaScenes) || []).map((button) => ({
        id: button.id,
        floor: button.floor,
        left: position(button.x),
        top: position(button.y),
        area: button.area || '0',
        areaKey: button.areaKey || '',
        host: hostBinding.normalizeObjectHost(button.host),
    }));
}

export function loadPlateData(settings) {
    return ((settings && settings.plates) || []).map((plate) => ({
        id: plate.id,
        floor: plate.floor,
        left: position(plate.x),
        top: position(plate.y),
        name: plate.name,
        address: plate.address,
        deviceId: plate.deviceId || '2',
        area: plate.area || '0',
        layout: plate.layout || '5',
        host: hostBinding.normalizeObjectHost(plate.host),
    }));
}

export function loadSensorData(settings) {
    return ((settings && settings.sensors) || []).map((sensor) => ({
        id: sensor.id,
        floor: sensor.floor,
        left: position(sensor.x),
        top: position(sensor.y),
        name: sensor.name,
        address: sensor.address,
        deviceId: sensor.deviceId || '24',
        channel: sensor.channel || '1',
        host: hostBinding.normalizeObjectHost(sensor.host),
    }));
}

export function getCachedNpuConnection() {
    return {
        host: cachedNpuConnection.host,
        hosts: cachedNpuConnection.hosts.slice(),
    };
}

/** Update the renderer-side connection cache (tests / Connection save path helpers). */
export function setCachedNpuConnection(connection = {}) {
    const host = String(connection.host || '').trim();
    const hosts = normalizeHostList(connection.hosts, host);
    cachedNpuConnection = {
        host: host || hosts[0] || '',
        hosts,
    };
    return getCachedNpuConnection();
}

export function defaultHostForNewPlanObject() {
    return hostBinding.defaultHostForNewObject(getCachedNpuConnection());
}

/**
 * Show/hide + populate an object editor NPU host `<select>` when hosts.length > 1.
 * Completely hidden for 0–1 hosts (demo / single NPU / blank).
 */
export function syncObjectHostPicker(fieldId, selectId, selectedHost = '') {
    const field = document.getElementById(fieldId);
    const select = document.getElementById(selectId);
    if (!field || !select) {
        return;
    }
    const connection = getCachedNpuConnection();
    const hosts = connection.hosts;
    if (!hostBinding.shouldShowHostPicker(hosts)) {
        field.hidden = true;
        select.innerHTML = '';
        return;
    }
    field.hidden = false;
    const primary = connection.host || hosts[0] || '';
    const selected = hostBinding.resolveObjectHost(selectedHost, connection) || primary;
    select.innerHTML = '';
    hosts.forEach((host) => {
        const option = document.createElement('option');
        option.value = host;
        option.textContent = host === primary ? `${host} (primary)` : host;
        if (host === selected) {
            option.selected = true;
        }
        select.appendChild(option);
    });
}

export function readObjectHostPicker(selectId, fallback = '') {
    const select = document.getElementById(selectId);
    if (!select || select.closest('[hidden]')) {
        return hostBinding.normalizeObjectHost(fallback);
    }
    return hostBinding.normalizeObjectHost(select.value || fallback);
}

/** Filters for Info catalog calls bound to a plan object's host. */
export function catalogFiltersForObjectHost(boundHost = '') {
    const connection = getCachedNpuConnection();
    if (!hostBinding.shouldShowHostPicker(connection.hosts)) {
        return {};
    }
    const host = hostBinding.resolveObjectHost(boundHost, connection);
    return host ? { host } : {};
}

/** Options for sendCommand so traffic hits the object's bound NPU. */
export function sendOptionsForObjectHost(boundHost = '') {
    const connection = getCachedNpuConnection();
    const host = hostBinding.resolveObjectHost(boundHost, connection);
    const primary = hostBinding.primaryHost(connection);
    if (!host || !primary || host === primary) {
        return {};
    }
    return { host };
}

/** True when a plan object should apply a gateway report from `eventHost`. */
export function objectHostMatchesEvent(boundHost = '', eventHost = '') {
    return hostBinding.objectHostMatchesEvent(boundHost, eventHost, getCachedNpuConnection());
}

/** Resolved NPU IP for face-cache / feedback keys (empty when single-host inherit). */
export function resolvedObjectHostKey(boundHost = '') {
    const connection = getCachedNpuConnection();
    if (!hostBinding.shouldShowHostPicker(connection.hosts)) {
        return '';
    }
    return hostBinding.resolveObjectHost(boundHost, connection) || '';
}

export function parseFloorsFromSettings(settings) {
    const count = Number(settings && settings.floors && settings.floors.count);
    return Number.isInteger(count) && count >= 1 && count <= MAX_FLOORS ? count : 1;
}

export function parseFloorNamesFromSettings(settings, numFloors) {
    const names = (settings && settings.floors && settings.floors.names) || [];
    const floorNames = [];
    for (let i = 1; i <= numFloors; i++) {
        floorNames.push(names[i - 1] || `Floor ${i}`);
    }
    return floorNames;
}

export function parseGlobalFloorEnabled(settings) {
    const value = settings && settings.floors && settings.floors.globalEnabled;
    if (value === false || value === 0 || value === '0' || value === 'false') {
        return false;
    }
    // Default on when the key is missing so Global is available unless turned off.
    return true;
}

function normalizeHostList(hosts, fallbackHost = '') {
    const list = [];
    const seen = new Set();
    const push = (value) => {
        const host = String(value || '').trim();
        if (!host || seen.has(host)) {
            return;
        }
        seen.add(host);
        list.push(host);
    };
    if (Array.isArray(hosts)) {
        hosts.forEach(push);
    }
    push(fallbackHost);
    return list;
}

export function parseAdditionalSettings(settings) {
    const connection = (settings && settings.connection) || {};
    const secureStorage = (settings && settings.secureStorage) || { available: false, message: '' };
    const hosts = normalizeHostList(connection.hosts, connection.host);
    const activeHost = String(connection.host || '').trim();
    return {
        ipAddress: activeHost || hosts[0] || '',
        hosts,
        userName: connection.username || '',
        hasPassword: connection.hasPassword === true,
        connectionType: connection.type === 'tcp' ? 'tcp' : 'http',
        secureStorage,
    };
}

function describeConnectionSummary({ hosts, ipAddress, userName, connectionType }) {
    const list = hosts.length ? hosts : (ipAddress ? [ipAddress] : []);
    if (!list.length && !userName) {
        return 'No NPU configured';
    }
    const protocol = connectionType === 'tcp' ? 'TCP' : 'HTTP';
    const active = ipAddress || list[0];
    const extras = list.length > 1 ? ` (+${list.length - 1} more)` : '';
    const user = userName ? ` · ${userName}` : '';
    return `${protocol} · ${active || '—'}${extras}${user}`;
}

function renderHostRows(hosts, activeHost) {
    const list = document.getElementById('npu-host-list');
    if (!list) {
        return;
    }
    list.innerHTML = '';
    const values = hosts.length ? hosts : [''];
    values.forEach((host, index) => {
        const row = document.createElement('div');
        row.className = 'npu-host-row';
        row.setAttribute('role', 'listitem');

        const radio = document.createElement('input');
        radio.type = 'radio';
        radio.name = 'npu-active-host';
        radio.className = 'npu-host-active';
        radio.value = String(index);
        radio.title = 'Use this IP for the active connection';
        radio.setAttribute('aria-label', `Select IP ${index + 1} as active`);
        radio.checked = host === activeHost || (!activeHost && index === 0);

        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'npu-host-input';
        input.placeholder = 'e.g. 10.2.5.103';
        input.value = host;
        input.autocomplete = 'off';
        input.spellcheck = false;
        input.setAttribute('aria-label', `NPU IP address ${index + 1}`);

        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'settings-action-btn npu-host-remove-btn';
        remove.textContent = 'Remove';
        remove.title = 'Remove this IP';
        remove.disabled = values.length <= 1;

        remove.addEventListener('click', () => {
            const current = readHostRows();
            if (current.hosts.length <= 1) {
                return;
            }
            const nextHosts = current.hosts.filter((_, i) => i !== index);
            const nextActive = current.activeIndex === index
                ? nextHosts[0]
                : (current.hosts[current.activeIndex] || nextHosts[0]);
            renderHostRows(nextHosts.length ? nextHosts : [''], nextActive);
        });

        row.appendChild(radio);
        row.appendChild(input);
        row.appendChild(remove);
        list.appendChild(row);
    });
}

export function readHostRows() {
    const rows = Array.from(document.querySelectorAll('#npu-host-list .npu-host-row'));
    const hosts = [];
    let activeIndex = 0;
    rows.forEach((row, index) => {
        const input = row.querySelector('.npu-host-input');
        const radio = row.querySelector('.npu-host-active');
        const value = input ? String(input.value || '').trim() : '';
        if (value) {
            if (radio && radio.checked) {
                activeIndex = hosts.length;
            }
            hosts.push(value);
        } else if (radio && radio.checked) {
            activeIndex = hosts.length;
        }
    });
    if (!hosts.length) {
        return { hosts: [], activeHost: '', activeIndex: 0 };
    }
    if (activeIndex >= hosts.length) {
        activeIndex = 0;
    }
    return { hosts, activeHost: hosts[activeIndex], activeIndex };
}

export function addHostRow(initialValue = '') {
    const current = readHostRows();
    const next = current.hosts.slice();
    const value = String(initialValue || '').trim();
    if (value && !next.includes(value)) {
        next.push(value);
    } else if (!value) {
        next.push('');
    }
    renderHostRows(next.length ? next : [''], current.activeHost || next[0] || '');
}

export function populateSettingsForm(settings) {
    const { ipAddress, hosts, userName, hasPassword, connectionType, secureStorage } = parseAdditionalSettings(settings);
    const numFloors = parseFloorsFromSettings(settings);
    cachedNpuConnection = {
        host: ipAddress || '',
        hosts: hosts.length ? hosts.slice() : (ipAddress ? [ipAddress] : []),
    };

    const typeSelect = document.getElementById('connection-type');
    const userInput = document.getElementById('username');
    const passInput = document.getElementById('password');
    const clearPassword = document.getElementById('clear-password');
    const note = document.getElementById('password-storage-note');
    const numFloorsSelect = document.getElementById('number-of-Floors');
    const summary = document.getElementById('connection-summary');

    if (typeSelect) typeSelect.value = connectionType;
    if (userInput) userInput.value = userName;
    if (passInput) {
        passInput.value = '';
        passInput.disabled = !secureStorage.available;
        passInput.placeholder = hasPassword ? 'Saved - leave blank to keep' : '';
    }
    if (clearPassword) {
        clearPassword.checked = false;
        clearPassword.disabled = !hasPassword;
    }
    if (note) {
        note.textContent = secureStorage.available ? '' : secureStorage.message;
        note.hidden = secureStorage.available;
    }
    if (numFloorsSelect) numFloorsSelect.value = String(numFloors);
    if (summary) {
        summary.textContent = describeConnectionSummary({ hosts, ipAddress, userName, connectionType });
    }

    const globalToggle = document.getElementById('show-global-floor');
    if (globalToggle) {
        globalToggle.checked = parseGlobalFloorEnabled(settings);
    }

    renderHostRows(hosts.length ? hosts : [ipAddress || ''], ipAddress);

    const floorNamesContainer = document.getElementById('floor-names-container');
    if (floorNamesContainer) {
        const names = parseFloorNamesFromSettings(settings, numFloors);
        floorNamesContainer.innerHTML = '';
        for (let i = 1; i <= numFloors; i++) {
            const input = document.createElement('input');
            input.type = 'text';
            input.placeholder = `Floor ${i} Name`;
            input.value = names[i - 1] || `Floor ${i}`;
            input.id = `floor-name-${i}`;
            input.className = 'floor-name-input';
            floorNamesContainer.appendChild(input);
        }
    }

    updateProjectChrome(settings);

    return {
        ipAddress,
        hosts,
        userName,
        hasPassword,
        connectionType,
        numFloors,
        globalEnabled: parseGlobalFloorEnabled(settings),
        secureStorage,
    };
}

/**
 * Hide desktop-only Settings actions on Capacitor (Update / Debug / Save).
 * Close app stays visible via #android-shell-actions.
 */
export function applyAndroidShellChrome(isCapacitorShell = false) {
    const androidActions = document.getElementById('android-shell-actions');
    if (androidActions) {
        androidActions.hidden = !isCapacitorShell;
    }
    const desktopOnlyIds = [
        'save-project-btn',
        'save-project-as-btn',
        'check-updates-btn',
        'open-npu-debug-btn',
        'load-image-btn',
    ];
    desktopOnlyIds.forEach((id) => {
        const el = document.getElementById(id);
        if (el) {
            el.hidden = Boolean(isCapacitorShell);
        }
    });
    const note = document.getElementById('android-shell-note');
    if (note) {
        note.hidden = !isCapacitorShell;
    }
    const updateStatus = document.getElementById('update-status');
    if (updateStatus && isCapacitorShell) {
        updateStatus.textContent = '';
    }
    // Android control is HTTP + ModeTcpSocket events; hide legacy TCP control option.
    const connectionType = document.getElementById('connection-type');
    if (connectionType) {
        const tcpOption = connectionType.querySelector('option[value="tcp"]');
        if (tcpOption) {
            tcpOption.hidden = Boolean(isCapacitorShell);
            tcpOption.disabled = Boolean(isCapacitorShell);
        }
        if (isCapacitorShell && connectionType.value === 'tcp') {
            connectionType.value = 'http';
        }
    }
}

export function updateProjectChrome(settings) {
    const project = (settings && settings.project) || {
        isDemo: true,
        isUntitled: false,
        projectPath: null,
        projectName: null,
    };
    const isDemo = project.isDemo === true;
    const isUntitled = project.isUntitled === true || (!isDemo && !project.projectPath);
    const isCapacitorShell = typeof window !== 'undefined'
        && window.__MODE_FLOORPLAN_SHELL__ === 'capacitor';

    const banner = document.getElementById('demo-banner');
    if (banner) {
        banner.hidden = !isDemo;
    }

    const status = document.getElementById('project-status');
    if (status) {
        if (isDemo) {
            status.textContent = 'Demo mode — no project file open';
        } else if (isUntitled) {
            status.textContent = isCapacitorShell
                ? 'Untitled project — save from the desktop app'
                : 'Untitled project — Save As to keep it';
        } else {
            status.textContent = `Project: ${project.projectName || 'Untitled'}`;
        }
        status.title = project.projectPath || '';
    }

    document.body.dataset.demoMode = isDemo ? 'true' : 'false';
    document.body.dataset.untitledProject = isUntitled ? 'true' : 'false';
    document.body.dataset.shell = isCapacitorShell ? 'capacitor' : (document.body.dataset.shell || '');
    applyAndroidShellChrome(isCapacitorShell);
    // Scene Area/Scene pickers: demo keeps the fake house list; real projects stay
    // empty until Vol 3 Info levels fills numeric Area/Scene ids (never invent names).
    // Light Address picker uses the same Vol 3 names catalog (MODULE/CHAN rows).
    if (isDemo) {
        useDemoSceneCatalog();
        useDemoNamesCatalog();
    } else if (getCatalogSource() === 'demo') {
        useEmptySceneCatalog();
        clearCachedCatalog();
    }
    setConnectionControlsEnabled(!isDemo);
}

function setConnectionControlsEnabled(enabled) {
    const section = document.getElementById('connection-settings-section');
    if (section) {
        // Demo mode: hide Connection entirely (no opener / NPU popup) until New or Open.
        section.hidden = !enabled;
    }

    if (!enabled) {
        setConnectionModalOpen(false);
    }

    const modal = document.getElementById('connection-modal');
    if (!modal) {
        return;
    }
    modal.querySelectorAll('input, select, button').forEach((el) => {
        if (el.id === 'close-connection-modal-btn') {
            el.disabled = false;
            return;
        }
        if (!enabled) {
            el.disabled = true;
            return;
        }
        // Password / clear-password stay under populateSettingsForm (secure storage).
        if (el.id === 'password' || el.id === 'clear-password') {
            return;
        }
        el.disabled = false;
    });
}
