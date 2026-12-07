/**
 * Electron main-process app core: settings, gateway, projects, demo/New session.
 * This is the thick half of the desktop host; Capacitor mirrors the same `myAPI`
 * contract in `capacitorAdapter.js` for the shared renderer + `hostApi`.
 */
const fs = require('fs');
const path = require('path');

const { createGatewayConnection, normalizeConnectionType } = require('./gatewayConnection');
const { createEventMonitorPool } = require('./eventMonitorPool');
const { createSettingsStore, SECRET_ERROR, DEFAULT_CONNECTION } = require('./settingsStore');
const npuHostBinding = require('../Modules/npuHostBinding');
const { gatewayMessageEnvelope } = require('../Modules/gatewayMessage');
const {
    clearFloorImages,
    ensureProjectExtension,
    packProject,
    unpackProject,
} = require('./projectPackage');
const { readSession, writeSession } = require('./sessionStore');
const npuDebugLog = require('./npuDebugLog');

let dataDir = null;
let demoAssetsDir = null;
let secrets = null;
let settingsStore = null;
let storeError = null;
let connectionProblem = null;
let currentProjectPath = null;
// demo = bundled sample; untitled = New (no file); file = Open/Save path set
let sessionKind = 'demo';
let onGatewayMessage = () => {};
let onConnectionStatus = () => {};
let onNpuTraffic = () => {};
// Connection Test must not open TCP 26; Save / reconnect re-enables the monitor.
let eventMonitorAllowed = true;
let eventMonitor = null;
let connection = null;
// Test-only port overrides (production always uses gateway defaults).
let testHttpPort = null;
let testTcpPort = null;

function publishConnectionStatus(status) {
    const liveEvents = eventMonitor
        ? eventMonitor.getStatus()
        : { state: 'off', host: '', message: '', byHost: {} };
    onConnectionStatus({
        ...status,
        liveEvents: liveEvents.state,
        liveEventsHost: liveEvents.host || '',
        liveEventsMessage: liveEvents.message || '',
        liveEventsByHost: liveEvents.byHost || {},
    });
}

function stopEventMonitor(reason) {
    if (eventMonitor) {
        eventMonitor.stop(reason);
    }
}

/**
 * Sync teardown for app quit: free the NPU Raw IP session (max 4) before process exit.
 * Stops the TCP 26 event monitor and disconnects gateway control (TCP or HTTP).
 */
function shutdownNpuConnections(reason = 'quit') {
    stopEventMonitor(reason);
    if (connection) {
        connection.disconnect();
    }
}

function syncEventMonitor(controlStatus) {
    const status = controlStatus || (connection ? connection.getStatus() : null);
    if (!eventMonitor || !status) {
        return;
    }
    if (!eventMonitorAllowed || !allowLiveNpu()) {
        stopEventMonitor(eventMonitorAllowed ? 'demo' : 'test');
        return;
    }

    const state = status.state;
    if (state === 'login-failed' || state === 'error' || state === 'disconnected') {
        stopEventMonitor(state || 'control-down');
        return;
    }

    // Legacy TCP control already carries events on the command socket — do not open a second session.
    if (normalizeConnectionType(status.type) === 'tcp') {
        stopEventMonitor('legacy-tcp-control');
        return;
    }

    if (state !== 'connected') {
        return;
    }

    let settings;
    try {
        settings = getStore().getConnectionSettings();
    } catch (error) {
        if (error.code === SECRET_ERROR) {
            stopEventMonitor('secrets');
            return;
        }
        throw error;
    }

    // Primary HTTP control must match the saved primary; monitors cover every hosts[] entry.
    if (!settings.host || settings.host !== status.host) {
        stopEventMonitor('host-mismatch');
        return;
    }

    const hosts = npuHostBinding.configuredHosts(settings);
    eventMonitor.start({
        host: settings.host,
        primaryHost: settings.host,
        hosts: hosts.length ? hosts : [settings.host],
        username: settings.username,
        password: settings.password,
        tcpPort: testTcpPort || settings.tcpPort,
    });
}

// Used by tests to point HTTP control + TCP monitor at ephemeral local ports.
function setGatewayTestPorts({ httpPort = null, tcpPort = null } = {}) {
    testHttpPort = httpPort;
    testTcpPort = tcpPort;
}

connection = createGatewayConnection({
    onMessage: (message, meta = {}) => {
        const host = meta && meta.host ? meta.host : '';
        onGatewayMessage(gatewayMessageEnvelope(message, host));
    },
    onStatus: (status) => {
        // Credentials never go to the log; only the state and target are written.
        console.info(`Connection ${status.state} (${status.type} ${status.host})${status.message ? `: ${status.message}` : ''}`);
        syncEventMonitor(status);
        publishConnectionStatus(status);
    },
    onTraffic: (entry) => {
        const stored = npuDebugLog.append(entry);
        onNpuTraffic(stored);
    },
    log: (line) => console.info(line),
});

// TCP 26 event streams beside HTTP control — one monitor per hosts[] entry (never in demo).
eventMonitor = createEventMonitorPool({
    onEvent: (payload) => onGatewayMessage(payload),
    onStatus: (monitorStatus) => {
        const hostCount = monitorStatus.byHost ? Object.keys(monitorStatus.byHost).length : 0;
        console.info(
            `Event monitor ${monitorStatus.state}${monitorStatus.host ? ` (${monitorStatus.host})` : ''}` +
                `${hostCount > 1 ? ` ×${hostCount}` : ''}` +
                `${monitorStatus.message ? `: ${monitorStatus.message}` : ''}`
        );
        publishConnectionStatus(connectionProblem ? { ...connectionProblem } : connection.getStatus());
    },
    onTraffic: (entry) => {
        const stored = npuDebugLog.append(entry);
        onNpuTraffic(stored);
    },
    log: (line) => console.info(line),
});

function setDataDir(dir) {
    dataDir = dir;
    settingsStore = null;
    storeError = null;
    connectionProblem = null;
    currentProjectPath = null;
    // Cleared until loadDemo / openProject / restoreLastSession; tests may connect without.
    sessionKind = 'untitled';
}

function persistSession() {
    if (!dataDir) {
        return;
    }
    writeSession(dataDir, {
        kind: sessionKind,
        projectPath: currentProjectPath,
    });
}

/**
 * Cold start / post-update: reopen the last .modefloorplan when present;
 * otherwise stay in (or enter) demo. Untitled without a file → demo.
 */
async function restoreLastSession() {
    if (!dataDir) {
        throw new Error('Data directory is not set');
    }
    const saved = readSession(dataDir);
    if (saved.kind === 'file' && saved.projectPath && fs.existsSync(saved.projectPath)) {
        try {
            return await openProject(saved.projectPath);
        } catch (error) {
            console.error(`session restore failed (${saved.projectPath}): ${error.message || error}`);
        }
    }
    return loadDemo();
}

function setDemoAssetsDir(dir) {
    demoAssetsDir = dir;
}

function setGatewayMessageHandler(handler) {
    onGatewayMessage = handler;
}

function setConnectionStatusHandler(handler) {
    onConnectionStatus = handler;
}

function setNpuTrafficHandler(handler) {
    onNpuTraffic = handler;
}

function getNpuDebugLog() {
    return npuDebugLog.getEntries();
}

function clearNpuDebugLog() {
    npuDebugLog.clear();
    return npuDebugLog.getEntries();
}

const unavailableSecrets = {
    isAvailable: () => false,
    unavailableReason: () => '',
    encrypt: () => {
        throw new Error('Secure password storage is not available.');
    },
    decrypt: () => {
        throw new Error('Secure password storage is not available.');
    },
};

function setSecretStore(store) {
    secrets = store;
    settingsStore = null;
    storeError = null;
}

function createStoreHandle() {
    if (!dataDir) {
        throw new Error('Data directory is not set');
    }
    return createSettingsStore({ dir: dataDir, secrets: secrets || unavailableSecrets });
}

function getStore() {
    if (!dataDir) {
        throw new Error('Data directory is not set');
    }
    if (storeError) {
        throw storeError;
    }
    if (!settingsStore) {
        const created = createStoreHandle();
        try {
            created.load();
        } catch (error) {
            storeError = error;
            throw error;
        }
        settingsStore = created;
    }
    return settingsStore;
}

function adoptStore(store) {
    settingsStore = store;
    storeError = null;
    return store;
}

function projectMeta() {
    const isDemo = sessionKind === 'demo';
    const isUntitled = sessionKind === 'untitled';
    return {
        isDemo,
        isUntitled,
        projectPath: currentProjectPath,
        projectName: currentProjectPath
            ? path.basename(currentProjectPath, path.extname(currentProjectPath))
            : null,
    };
}

function sessionView() {
    return {
        ...getStore().view(),
        project: projectMeta(),
    };
}

function ensureSettings() {
    return sessionView();
}

function getSettings() {
    return sessionView();
}

function getProjectInfo() {
    return projectMeta();
}

// Demo = fake lights/scenes only. Live gateway / Info / Test connection need New or Load.
function isDemoSession() {
    return sessionKind === 'demo';
}

function allowLiveNpu() {
    return !isDemoSession();
}

function demoDisconnectedStatus() {
    return {
        state: 'disconnected',
        type: 'http',
        host: '',
        user: '',
        message: 'Demo mode — fake data only (no NPU connection)',
    };
}

function stayOfflineInDemo() {
    stopEventMonitor('demo');
    connection.disconnect();
    connectionProblem = null;
    const status = demoDisconnectedStatus();
    publishConnectionStatus(status);
    return status;
}

async function connectFromSettings() {
    if (!allowLiveNpu()) {
        return stayOfflineInDemo();
    }

    // Tear down any prior monitor before control reconnect (host/credential changes).
    stopEventMonitor('reconnect');

    let settings;
    try {
        settings = getStore().getConnectionSettings();
    } catch (error) {
        if (error.code !== SECRET_ERROR) {
            throw error;
        }
        connection.disconnect();
        connectionProblem = { state: 'error', type: 'http', host: '', message: error.message };
        publishConnectionStatus(connectionProblem);
        return connectionProblem;
    }
    connectionProblem = null;
    connection.connect({
        ...settings,
        httpPort: testHttpPort || settings.httpPort,
        tcpPort: testTcpPort || settings.tcpPort,
    });
    return connection.getStatus();
}

// Probe with the form values over the live gateway path (same TX/RX as normal traffic).
// Blank password keeps the saved one when the username still matches.
async function testConnection(ip, username, password, connectionType, options = {}) {
    if (!allowLiveNpu()) {
        const status = stayOfflineInDemo();
        return { ok: false, status };
    }

    const host = String(ip || '').trim();
    const user = String(username || '');
    let resolvedPassword = String(password || '');

    if (!resolvedPassword && user) {
        try {
            const saved = getStore().getConnectionSettings();
            if (saved.username === user) {
                resolvedPassword = saved.password || '';
            }
        } catch (error) {
            if (error.code !== SECRET_ERROR) {
                throw error;
            }
            connectionProblem = {
                state: 'error',
                type: connectionType === 'tcp' ? 'tcp' : 'http',
                host,
                message: error.message,
            };
            publishConnectionStatus(connectionProblem);
            return { ok: false, status: connectionProblem };
        }
    }

    // Connection Test is a control probe only — never open/keep TCP 26 for it.
    eventMonitorAllowed = false;
    stopEventMonitor('test');
    connectionProblem = null;
    try {
        const status = await connection.connectAndWait({
            type: connectionType,
            host,
            username: user,
            password: resolvedPassword,
            httpPort: options.httpPort,
            tcpPort: options.tcpPort,
        });
        if (status.state !== 'connected') {
            connectionProblem = status.state === 'disconnected' ? null : { ...status };
        }
        return { ok: status.state === 'connected', status };
    } finally {
        eventMonitorAllowed = true;
        stopEventMonitor('test-done');
    }
}

function sendCommand(command, options = {}) {
    if (!allowLiveNpu()) {
        return false;
    }
    const host = options && options.host != null ? String(options.host).trim() : '';
    return connection.send(command, host ? { host } : {});
}

function getConnectionStatus() {
    if (!allowLiveNpu()) {
        return {
            ...demoDisconnectedStatus(),
            liveEvents: 'off',
            liveEventsHost: '',
            liveEventsMessage: '',
            liveEventsByHost: {},
        };
    }
    const base = connectionProblem ? { ...connectionProblem } : connection.getStatus();
    const liveEvents = eventMonitor.getStatus();
    return {
        ...base,
        liveEvents: liveEvents.state,
        liveEventsHost: liveEvents.host || '',
        liveEventsMessage: liveEvents.message || '',
        liveEventsByHost: liveEvents.byHost || {},
    };
}

function getEventMonitorStatus() {
    return eventMonitor.getStatus();
}

async function getInfoConnectionSettings() {
    if (!allowLiveNpu()) {
        throw new Error('Demo mode — fake data only (no NPU Info)');
    }
    let settings;
    try {
        settings = getStore().getConnectionSettings();
    } catch (error) {
        if (error.code === SECRET_ERROR) {
            throw new Error(error.message);
        }
        throw error;
    }
    if (!settings.host) {
        throw new Error('No IP address set.');
    }
    // Vol 3 §3.2: Info export needs administrator privileges when user accounts exist.
    // Username without a password yields a bad Basic header — ask for Connection password.
    if (settings.username && !settings.password) {
        throw new Error(
            'Enter the NPU password in Connection… to load areas/scenes (Info /info export needs administrator credentials).'
        );
    }
    return settings;
}

function logInfoTraffic(direction, text) {
    const stored = npuDebugLog.append({
        direction,
        transport: 'http',
        text: String(text == null ? '' : text),
    });
    onNpuTraffic(stored);
}

function infoSettingsWithHostOverride(settings, filters = {}) {
    const override = filters && filters.host != null ? String(filters.host).trim() : '';
    if (!override) {
        return { settings, catalogFilters: filters || {} };
    }
    const catalogFilters = { ...(filters || {}) };
    delete catalogFilters.host;
    return {
        settings: { ...settings, host: override },
        catalogFilters,
    };
}

// Vol 3 Info web service: GET /info?what=names (same host as gateway; always HTTP).
async function fetchNpuInfoNames(filters = {}) {
    const base = await getInfoConnectionSettings();
    const { settings, catalogFilters } = infoSettingsWithHostOverride(base, filters || {});
    const { fetchAndParseNames } = require('./npuInfoService');
    logInfoTraffic('tx', `GET /info?what=names host=${settings.host} (Content-Type: application/csv)`);
    try {
        const catalog = await fetchAndParseNames(settings, catalogFilters);
        const areas = (catalog && catalog.areas && catalog.areas.length) || 0;
        const circuits = (catalog && catalog.circuits && catalog.circuits.length) || 0;
        logInfoTraffic('rx', `Info names OK — ${areas} areas, ${circuits} circuits`);
        return catalog;
    } catch (error) {
        logInfoTraffic('rx', `Info names failed: ${error.message || error}`);
        throw error;
    }
}

// Vol 3 Info web service: GET /info?what=levels — areas + scenes for plan pickers.
async function fetchNpuInfoLevels(filters = {}) {
    const base = await getInfoConnectionSettings();
    const { settings, catalogFilters } = infoSettingsWithHostOverride(base, filters || {});
    const { fetchAndParseLevels } = require('./npuInfoService');
    logInfoTraffic('tx', `GET /info?what=levels host=${settings.host} (Content-Type: application/csv)`);
    try {
        const catalog = await fetchAndParseLevels(settings, catalogFilters);
        const areas = (catalog && catalog.areas && catalog.areas.length) || 0;
        const scenes = (catalog && catalog.scenes && catalog.scenes.length) || 0;
        logInfoTraffic('rx', `Info levels OK — ${areas} areas, ${scenes} scenes`);
        return catalog;
    } catch (error) {
        logInfoTraffic('rx', `Info levels failed: ${error.message || error}`);
        throw error;
    }
}

async function saveGeneralSettings(ip, username, password, connectionType, clearPassword, hosts) {
    getStore().saveGeneral(ip, username, password, connectionType, clearPassword, hosts);
    if (!allowLiveNpu()) {
        stayOfflineInDemo();
        return sessionView();
    }
    await connectFromSettings();
    return sessionView();
}

async function saveFloorSettings(numFloors, floorNames, globalEnabled) {
    getStore().saveFloors(numFloors, floorNames, globalEnabled);
    return sessionView();
}

async function saveLight(light) {
    getStore().saveLight(light);
}

async function deleteLight(id) {
    getStore().deleteLight(id);
}

async function saveSceneButton(button) {
    getStore().saveScene(button);
}

async function deleteSceneButton(id) {
    getStore().deleteScene(id);
}

async function savePageButton(button) {
    getStore().savePage(button);
}

async function deletePageButton(id) {
    getStore().deletePage(id);
}

async function saveAreaScenesButton(button) {
    getStore().saveAreaScenes(button);
}

async function deleteAreaScenesButton(id) {
    getStore().deleteAreaScenes(id);
}

async function savePlate(plate) {
    getStore().savePlate(plate);
}

async function deletePlate(id) {
    getStore().deletePlate(id);
}

async function saveSensor(sensor) {
    getStore().saveSensor(sensor);
}

async function deleteSensor(id) {
    getStore().deleteSensor(id);
}

function copyFloorImage(floorNumber, sourcePath) {
    const floor = Number(floorNumber);
    if (!Number.isInteger(floor) || floor < 1 || floor > 6) {
        throw new Error('Floor must be from 1 to 6');
    }
    if (!sourcePath || !fs.existsSync(sourcePath)) {
        throw new Error('Image file was not found');
    }

    const destination = path.join(dataDir, `floor-${floor}-image.png`);
    fs.copyFileSync(sourcePath, destination);
    return destination;
}

// Copy bundled demo plans into the data dir. When force is true, overwrite existing files.
function seedDemoFloorImages(demoDir, { force = false } = {}) {
    const sourceDir = demoDir || demoAssetsDir;
    if (!dataDir || !sourceDir || !fs.existsSync(sourceDir)) {
        return [];
    }
    const copied = [];
    for (const floor of [1, 2]) {
        const fileName = `floor-${floor}-image.png`;
        const destination = path.join(dataDir, fileName);
        if (!force && fs.existsSync(destination)) {
            continue;
        }
        const source = path.join(sourceDir, fileName);
        if (!fs.existsSync(source)) {
            continue;
        }
        fs.copyFileSync(source, destination);
        copied.push(destination);
    }
    return copied;
}

function isFreshDataDir() {
    if (!dataDir) {
        return false;
    }
    return !fs.existsSync(path.join(dataDir, 'settings.json')) && !fs.existsSync(path.join(dataDir, 'settings.csv'));
}

function applyDefaultConnection(store) {
    try {
        store.saveGeneral(
            DEFAULT_CONNECTION.host,
            DEFAULT_CONNECTION.username,
            DEFAULT_CONNECTION.password,
            DEFAULT_CONNECTION.type,
            false
        );
    } catch (error) {
        // New / demo still need the lab host and user when the OS keyring is missing.
        if (error.code !== SECRET_ERROR) {
            throw error;
        }
        store.saveGeneral(
            DEFAULT_CONNECTION.host,
            DEFAULT_CONNECTION.username,
            '',
            DEFAULT_CONNECTION.type,
            true
        );
    }
}

async function loadDemo() {
    if (!dataDir) {
        throw new Error('Data directory is not set');
    }
    currentProjectPath = null;
    sessionKind = 'demo';
    persistSession();
    clearFloorImages(dataDir);
    const store = adoptStore(createStoreHandle());
    store.resetToDefault();
    applyDefaultConnection(store);
    seedDemoFloorImages(demoAssetsDir, { force: true });
    // Demo stays offline: no gateway connect, Info, or CHAN/DMX/DALI traffic.
    stayOfflineInDemo();
    return sessionView();
}

// Fresh blank project: clear path and working overlays/images (not the bundled demo).
// Connection stays optional — blank hosts/user/password and do not auto-connect.
async function newProject() {
    if (!dataDir) {
        throw new Error('Data directory is not set');
    }
    currentProjectPath = null;
    sessionKind = 'untitled';
    persistSession();
    clearFloorImages(dataDir);
    const store = adoptStore(createStoreHandle());
    store.resetToBlank();
    // Wipe any previous NPU credentials (including Electron safeStorage password).
    store.saveGeneral('', '', '', 'http', true, []);
    stopEventMonitor('new-project');
    connection.disconnect();
    connectionProblem = null;
    publishConnectionStatus({
        state: 'disconnected',
        type: 'http',
        host: '',
        user: '',
        message: '',
    });
    return sessionView();
}

async function openProject(filePath) {
    if (!dataDir) {
        throw new Error('Data directory is not set');
    }
    const { settings } = unpackProject(filePath, dataDir);
    // Projects never pack passwords (safeStorage only). Keep the machine-local
    // encrypted password when the opened project's username still matches, so
    // Vol 3 Info export (`GET /info?what=levels`, admin Basic auth) can run.
    let retainedPassword = null;
    let retainedUsername = '';
    try {
        if (settingsStore) {
            const previous = settingsStore.snapshot();
            retainedPassword = previous.connection && previous.connection.password
                ? previous.connection.password
                : null;
            retainedUsername = String((previous.connection && previous.connection.username) || '');
        } else {
            const disk = createStoreHandle();
            disk.load();
            const previous = disk.snapshot();
            retainedPassword = previous.connection && previous.connection.password
                ? previous.connection.password
                : null;
            retainedUsername = String((previous.connection && previous.connection.username) || '');
        }
    } catch {
        retainedPassword = null;
        retainedUsername = '';
    }
    const openedUser = String((settings.connection && settings.connection.username) || '');
    if (
        retainedPassword
        && openedUser
        && openedUser === retainedUsername
        && settings.connection
        && !settings.connection.password
    ) {
        settings.connection.password = retainedPassword;
    }
    adoptStore(createStoreHandle()).replaceState(settings);
    currentProjectPath = ensureProjectExtension(filePath);
    sessionKind = 'file';
    persistSession();
    await connectFromSettings();
    return sessionView();
}

async function saveProject(destinationPath) {
    if (!dataDir) {
        throw new Error('Data directory is not set');
    }
    const target = destinationPath ? ensureProjectExtension(destinationPath) : currentProjectPath;
    if (!target) {
        throw new Error('Choose Save As to create a project file first');
    }
    const savedPath = packProject({
        settings: getStore().snapshot(),
        imagesDir: dataDir,
        destinationPath: target,
    });
    currentProjectPath = savedPath;
    sessionKind = 'file';
    persistSession();
    return sessionView();
}

module.exports = {
    setDataDir,
    setDemoAssetsDir,
    setSecretStore,
    setGatewayMessageHandler,
    setConnectionStatusHandler,
    setNpuTrafficHandler,
    getNpuDebugLog,
    clearNpuDebugLog,
    ensureSettings,
    getSettings,
    getProjectInfo,
    isDemoSession,
    allowLiveNpu,
    connectFromSettings,
    testConnection,
    getConnectionStatus,
    getEventMonitorStatus,
    shutdownNpuConnections,
    setGatewayTestPorts,
    sendCommand,
    fetchNpuInfoNames,
    fetchNpuInfoLevels,
    saveFloorSettings,
    saveGeneralSettings,
    saveLight,
    deleteLight,
    saveSceneButton,
    deleteSceneButton,
    savePageButton,
    deletePageButton,
    saveAreaScenesButton,
    deleteAreaScenesButton,
    savePlate,
    deletePlate,
    saveSensor,
    deleteSensor,
    copyFloorImage,
    seedDemoFloorImages,
    isFreshDataDir,
    loadDemo,
    newProject,
    openProject,
    saveProject,
    restoreLastSession,
    persistSession,
    readSession,
};
