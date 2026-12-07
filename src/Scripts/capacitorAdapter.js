/**
 * Capacitor / Android shell adapter — thin host implementing `window.myAPI`
 * for the shared renderer (same contract as Electron preload; call via `hostApi`).
 *
 * Demo-first; HTTP gateway when not in demo (New / Open project).
 * Info catalog via browser HTTP GET /info; live events via ModeTcpSocket (TCP 26).
 * Open uses SAF document picker + JSZip; floor images via blob URLs.
 * Demo/blank project shapes come from `projectSeed.js` (not a local copy).
 */

import { createBrowserHttpGateway } from '../Modules/browserHttpGateway.js';
import { createBrowserEventMonitorPool } from '../Modules/browserEventMonitorPool.js';
import { fetchAndParseNames, fetchAndParseLevels } from '../Modules/browserNpuInfo.js';
import { pickModeFloorplanFile } from '../Modules/capacitorProjectPicker.js';
import { unpackProjectBytes } from '../Modules/browserProjectPackage.js';
import '../Modules/projectSeed.js';
import '../Modules/projectPackageShared.js';
import '../Modules/npuHostBinding.js';
import '../Modules/gatewayMessage.js';

const projectSeed = globalThis.ModeFloorplanProjectSeed;
const projectPackageShared = globalThis.ModeFloorplanProjectPackage;
const npuHostBinding = globalThis.ModeFloorplanNpuHostBinding;
const { gatewayMessageEnvelope } = globalThis.ModeFloorplanGatewayMessage;
const PROJECT_EXTENSION = projectPackageShared.PROJECT_EXTENSION;

function clone(value) {
    return projectSeed.clone(value);
}

/** Same 6-slot floor name pad as Electron settingsStore (project names overlay these). */
function defaultFloorNames() {
    return projectSeed.defaultFloorNames();
}

/** Shared demo house (same seed as Electron settingsStore.defaultState). */
function demoState() {
    const state = projectSeed.createDemoProjectState({ passwordMode: 'capacitor' });
    // Adapter session state omits Electron-only store fields.
    delete state.version;
    delete state.legacyPasswordPending;
    return state;
}

/** Fresh New project: blank NPU credentials (shared seed; password as empty string in-memory). */
function blankState() {
    const state = projectSeed.createBlankProjectState();
    delete state.version;
    delete state.legacyPasswordPending;
    state.connection.password = '';
    return state;
}

function ok(data) {
    return { success: true, data };
}

function fail(error) {
    return { success: false, error: error && error.message ? error.message : String(error || 'Unknown error') };
}

function demoDisconnectedStatus() {
    return {
        state: 'disconnected',
        type: 'http',
        host: '',
        user: '',
        message: 'Demo mode — fake data only (no NPU connection)',
        liveEvents: 'off',
        liveEventsHost: '',
        liveEventsMessage: '',
        liveEventsByHost: {},
    };
}

/**
 * Installs window.myAPI for the Capacitor Android shell.
 * Safe to call once at startup when not running under Electron.
 */
export function installCapacitorHost() {
    if (typeof window === 'undefined') {
        return;
    }
    if (window.myAPI) {
        return;
    }

    window.__MODE_FLOORPLAN_SHELL__ = 'capacitor';
    document.body.dataset.shell = 'capacitor';

    let sessionKind = 'demo';
    let state = demoState();
    let currentProjectPath = null;
    let currentProjectName = null;
    /** @type {Record<number, string>} floor number → blob: URL */
    let floorImageUrls = {};
    const statusListeners = new Set();
    const tcpListeners = new Set();
    const debugListeners = new Set();
    // Connection Test must not open TCP 26; Save / reconnect re-enables the monitor.
    let eventMonitorAllowed = true;

    function revokeFloorImages() {
        Object.values(floorImageUrls).forEach((url) => {
            try {
                URL.revokeObjectURL(url);
            } catch {
                // ignore
            }
        });
        floorImageUrls = {};
        window.__MODE_FLOORPLAN_FLOOR_IMAGES__ = {};
    }

    function publishFloorImages(imageBytesByFloor) {
        revokeFloorImages();
        const next = {};
        Object.keys(imageBytesByFloor || {}).forEach((key) => {
            const floorNumber = Number(key);
            const bytes = imageBytesByFloor[key];
            if (!Number.isInteger(floorNumber) || !bytes) {
                return;
            }
            const blob = new Blob([bytes], { type: 'image/png' });
            next[floorNumber] = URL.createObjectURL(blob);
        });
        floorImageUrls = next;
        window.__MODE_FLOORPLAN_FLOOR_IMAGES__ = { ...next };
    }

    function projectNameFromPath(filePath) {
        const base = String(filePath || '').split(/[/\\]/).pop() || '';
        if (!base) {
            return null;
        }
        return base.toLowerCase().endsWith(PROJECT_EXTENSION)
            ? base.slice(0, -PROJECT_EXTENSION.length)
            : base.replace(/\.[^.]+$/, '') || base;
    }

    function applySettingsFromProject(raw, { retainPassword } = {}) {
        const connection = (raw && raw.connection) || {};
        const hosts = Array.isArray(connection.hosts)
            ? connection.hosts.map((host) => String(host || '').trim()).filter(Boolean)
            : [];
        const host = String(connection.host || '').trim() || hosts[0] || '';
        if (host && !hosts.includes(host)) {
            hosts.unshift(host);
        }
        const openedUser = String(connection.username || '');
        let password = '';
        if (
            retainPassword
            && openedUser
            && openedUser === String(state.connection.username || '')
            && state.connection.password
        ) {
            password = state.connection.password;
        }
        const floorsRaw = (raw && raw.floors) || {};
        const names = defaultFloorNames();
        const incomingNames = Array.isArray(floorsRaw.names) ? floorsRaw.names : [];
        for (let i = 0; i < names.length; i += 1) {
            if (incomingNames[i]) {
                names[i] = String(incomingNames[i]);
            }
        }
        const count = Math.max(1, Math.min(6, Number(floorsRaw.count) || 1));
        state = {
            connection: {
                type: String(connection.type || '').toLowerCase() === 'tcp' ? 'tcp' : 'http',
                host,
                hosts: hosts.length ? hosts : (host ? [host] : []),
                username: openedUser,
                password,
            },
            floors: {
                count,
                names,
                globalEnabled: floorsRaw.globalEnabled !== false,
            },
            lights: Array.isArray(raw.lights) ? raw.lights.map((item) => ({ ...item })) : [],
            scenes: Array.isArray(raw.scenes) ? raw.scenes.map((item) => ({ ...item })) : [],
            pages: Array.isArray(raw.pages) ? raw.pages.map((item) => ({ ...item })) : [],
            areaScenes: Array.isArray(raw.areaScenes) ? raw.areaScenes.map((item) => ({ ...item })) : [],
            plates: Array.isArray(raw.plates) ? raw.plates.map((item) => ({ ...item })) : [],
            // Older .modefloorplan packs omit sensors — always materialize the list.
            sensors: Array.isArray(raw.sensors) ? raw.sensors.map((item) => ({ ...item })) : [],
        };
    }

    function publishTcpMessage(message) {
        tcpListeners.forEach((cb) => {
            try {
                cb(message);
            } catch {
                // ignore
            }
        });
    }

    function publishStatus(status) {
        const snapshot = { ...status };
        statusListeners.forEach((cb) => {
            try {
                cb(snapshot);
            } catch {
                // ignore listener errors
            }
        });
    }

    function publishConnectionStatus(status) {
        const liveEvents = eventMonitor
            ? eventMonitor.getStatus()
            : { state: 'off', host: '', message: '', byHost: {} };
        publishStatus({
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

    /** Free TCP 26 (+ HTTP control session state) so the NPU Raw IP slot is released. */
    function shutdownNpuConnections(reason = 'quit') {
        stopEventMonitor(reason);
        gateway.disconnect();
    }

    /**
     * Android: drop the event-monitor TCP socket while backgrounded (frees 1 of 4 Raw IP slots).
     * HTTP control has no persistent socket. Resume restarts the monitor if still live.
     */
    function bindAppLifecycle() {
        const App = window.Capacitor && window.Capacitor.Plugins
            ? window.Capacitor.Plugins.App
            : null;
        if (!App || typeof App.addListener !== 'function') {
            return;
        }
        App.addListener('appStateChange', ({ isActive }) => {
            if (isActive) {
                if (sessionKind === 'demo') {
                    return;
                }
                syncEventMonitor(gateway.getStatus());
                return;
            }
            stopEventMonitor('background');
        });
    }

    function syncEventMonitor(controlStatus) {
        const status = controlStatus || gateway.getStatus();
        if (!eventMonitor || !status) {
            return;
        }
        if (!eventMonitorAllowed || !allowLiveNpu()) {
            stopEventMonitor(eventMonitorAllowed ? 'demo' : 'test');
            return;
        }
        const connState = status.state;
        if (connState === 'login-failed' || connState === 'error' || connState === 'disconnected') {
            stopEventMonitor(connState || 'control-down');
            return;
        }
        // Legacy TCP control already carries events on the command socket.
        if (String(status.type || '').toLowerCase() === 'tcp') {
            stopEventMonitor('legacy-tcp-control');
            return;
        }
        if (connState !== 'connected') {
            return;
        }
        const savedHost = String(state.connection.host || '').trim();
        const controlHost = String(status.host || '').trim();
        if (!savedHost || savedHost !== controlHost) {
            stopEventMonitor('host-mismatch');
            return;
        }
        const hosts = npuHostBinding.configuredHosts(state.connection);
        eventMonitor.start({
            host: savedHost,
            primaryHost: savedHost,
            hosts: hosts.length ? hosts : [savedHost],
            username: state.connection.username,
            password: state.connection.password || '',
        });
    }

    const gateway = createBrowserHttpGateway({
        onMessage: (message, meta = {}) => {
            const host = meta && meta.host ? meta.host : '';
            publishTcpMessage(gatewayMessageEnvelope(message, host));
        },
        onStatus: (status) => {
            if (sessionKind === 'demo') {
                return;
            }
            syncEventMonitor(status);
            publishConnectionStatus(status);
        },
    });

    const eventMonitor = createBrowserEventMonitorPool({
        onEvent: (payload) => publishTcpMessage(payload),
        onStatus: () => {
            if (sessionKind === 'demo') {
                return;
            }
            publishConnectionStatus(gateway.getStatus());
        },
        log: (line) => {
            try {
                console.info(line);
            } catch {
                // ignore
            }
        },
    });

    function projectMeta() {
        return {
            isDemo: sessionKind === 'demo',
            isUntitled: sessionKind === 'untitled',
            projectPath: currentProjectPath,
            projectName: currentProjectName,
        };
    }

    function sessionView() {
        const { connection, floors } = state;
        return {
            connection: {
                type: connection.type,
                host: connection.host,
                hosts: connection.hosts.slice(),
                username: connection.username,
                hasPassword: Boolean(connection.password),
            },
            secureStorage: {
                available: true,
                message: '',
            },
            floors: {
                count: floors.count,
                names: floors.names.slice(0, floors.count),
                globalEnabled: floors.globalEnabled !== false,
            },
            lights: state.lights.map((item) => ({ ...item })),
            scenes: state.scenes.map((item) => ({ ...item })),
            pages: state.pages.map((item) => ({ ...item })),
            areaScenes: state.areaScenes.map((item) => ({ ...item })),
            plates: state.plates.map((item) => ({ ...item })),
            sensors: state.sensors.map((item) => ({ ...item })),
            project: projectMeta(),
        };
    }

    function allowLiveNpu() {
        return sessionKind !== 'demo';
    }

    function stayOfflineInDemo() {
        eventMonitorAllowed = true;
        stopEventMonitor('demo');
        gateway.disconnect();
        const status = demoDisconnectedStatus();
        publishStatus(status);
        return status;
    }

    function infoConnectionSettings() {
        if (!allowLiveNpu()) {
            throw new Error('Demo mode — fake data only (no NPU Info)');
        }
        const host = String(state.connection.host || '').trim();
        if (!host) {
            throw new Error('No IP address set.');
        }
        if (state.connection.username && !state.connection.password) {
            throw new Error(
                'Enter the NPU password in Connection… to load areas/scenes (Info /info export needs administrator credentials).'
            );
        }
        return {
            host,
            username: state.connection.username,
            password: state.connection.password || '',
        };
    }

    async function connectFromSettings() {
        if (!allowLiveNpu()) {
            return stayOfflineInDemo();
        }
        eventMonitorAllowed = true;
        gateway.connect({
            type: state.connection.type,
            host: state.connection.host,
            username: state.connection.username,
            password: state.connection.password || '',
        });
        return gateway.getStatus();
    }

    function upsert(listName, record) {
        const list = state[listName];
        const index = list.findIndex((item) => item.id === record.id);
        if (index >= 0) {
            list[index] = { ...record };
        } else {
            list.push({ ...record });
        }
    }

    function removeById(listName, id) {
        state[listName] = state[listName].filter((item) => item.id !== id);
    }

    window.myAPI = {
        initializeSettings: async () => ok(sessionView()),

        saveFloorSettings: async (numFloors, floorNames, globalEnabled) => {
            try {
                const count = Math.max(1, Math.min(6, Number(numFloors) || 1));
                const names = defaultFloorNames();
                for (let i = 0; i < count; i += 1) {
                    if (floorNames && floorNames[i]) {
                        names[i] = String(floorNames[i]);
                    }
                }
                state.floors = {
                    count,
                    names,
                    globalEnabled: globalEnabled !== false,
                };
                return ok(sessionView());
            } catch (error) {
                return fail(error);
            }
        },

        saveGeneralSettings: async (ip, username, password, connectionType, clearPassword, hosts) => {
            try {
                const hostList = Array.isArray(hosts) && hosts.length
                    ? hosts.map((h) => String(h || '').trim()).filter(Boolean)
                    : [String(ip || '').trim()].filter(Boolean);
                const host = String(ip || '').trim() || hostList[0] || '';
                const user = String(username || '');
                let nextPassword = state.connection.password || '';
                if (password) {
                    nextPassword = String(password);
                } else if (clearPassword === true || !user) {
                    nextPassword = '';
                }
                state.connection = {
                    type: String(connectionType || '').toLowerCase() === 'tcp' ? 'tcp' : 'http',
                    host,
                    hosts: hostList.length ? hostList : (host ? [host] : []),
                    username: user,
                    password: nextPassword,
                };
                const status = await connectFromSettings();
                return ok({ ...sessionView(), connectionStatus: status });
            } catch (error) {
                return fail(error);
            }
        },

        getConnectionStatus: async () => {
            if (!allowLiveNpu()) {
                return ok(demoDisconnectedStatus());
            }
            const liveEvents = eventMonitor.getStatus();
            return ok({
                ...gateway.getStatus(),
                liveEvents: liveEvents.state,
                liveEventsHost: liveEvents.host || '',
                liveEventsMessage: liveEvents.message || '',
                liveEventsByHost: liveEvents.byHost || {},
            });
        },

        reconnect: async () => {
            try {
                eventMonitorAllowed = true;
                const status = await connectFromSettings();
                return ok(status);
            } catch (error) {
                return fail(error);
            }
        },

        testConnection: async (ip, username, password, connectionType) => {
            if (!allowLiveNpu()) {
                const status = stayOfflineInDemo();
                return ok({ ok: false, status });
            }
            // Match Electron: Connection Test must not open TCP 26.
            eventMonitorAllowed = false;
            stopEventMonitor('test');
            let resolvedPassword = String(password || '');
            if (!resolvedPassword && username && username === state.connection.username) {
                resolvedPassword = state.connection.password || '';
            }
            const result = await gateway.probe(ip, username, resolvedPassword, connectionType);
            return ok(result);
        },

        sendCommand: async (command, options = {}) => {
            if (!allowLiveNpu()) {
                return ok(command);
            }
            gateway.sendCommand(command, options || {});
            return ok(command);
        },

        fetchNpuInfoNames: async (filters) => {
            try {
                const raw = filters || {};
                const override = raw.host != null ? String(raw.host).trim() : '';
                const catalogFilters = { ...raw };
                delete catalogFilters.host;
                const settings = infoConnectionSettings();
                if (override) {
                    settings.host = override;
                }
                const catalog = await fetchAndParseNames(settings, catalogFilters);
                return ok(catalog);
            } catch (error) {
                return fail(error);
            }
        },

        fetchNpuInfoLevels: async (filters) => {
            try {
                const raw = filters || {};
                const override = raw.host != null ? String(raw.host).trim() : '';
                const catalogFilters = { ...raw };
                delete catalogFilters.host;
                const settings = infoConnectionSettings();
                if (override) {
                    settings.host = override;
                }
                const catalog = await fetchAndParseLevels(settings, catalogFilters);
                return ok(catalog);
            } catch (error) {
                return fail(error);
            }
        },

        onConnectionStatus: (callback) => {
            statusListeners.add(callback);
            return () => statusListeners.delete(callback);
        },
        onTcpMessage: (callback) => {
            tcpListeners.add(callback);
            return () => tcpListeners.delete(callback);
        },

        newProject: async () => {
            try {
                sessionKind = 'untitled';
                currentProjectPath = null;
                currentProjectName = null;
                revokeFloorImages();
                state = blankState();
                // Connection is optional — stay offline until the user configures an NPU.
                eventMonitorAllowed = true;
                stopEventMonitor('new-project');
                gateway.disconnect();
                publishStatus({
                    state: 'disconnected',
                    type: 'http',
                    host: '',
                    user: '',
                    message: '',
                    liveEvents: 'off',
                    liveEventsHost: '',
                    liveEventsMessage: '',
                    liveEventsByHost: {},
                });
                return ok(sessionView());
            } catch (error) {
                return fail(error);
            }
        },

        openProject: async () => {
            try {
                const picked = await pickModeFloorplanFile();
                if (!picked) {
                    return ok({ cancelled: true, ...sessionView() });
                }
                const unpacked = await unpackProjectBytes(picked.bytes, picked.name);
                applySettingsFromProject(unpacked.settings, { retainPassword: true });
                publishFloorImages(unpacked.images);
                currentProjectPath = unpacked.fileName;
                currentProjectName = projectNameFromPath(unpacked.fileName);
                sessionKind = 'file';
                await connectFromSettings();
                return ok(sessionView());
            } catch (error) {
                return fail(error);
            }
        },

        saveProject: async () => fail(new Error('Save project is not available on Android yet.')),
        saveProjectAs: async () => fail(new Error('Save As is not available on Android yet.')),

        loadDemo: async () => {
            try {
                sessionKind = 'demo';
                currentProjectPath = null;
                currentProjectName = null;
                revokeFloorImages();
                state = demoState();
                stayOfflineInDemo();
                return ok(sessionView());
            } catch (error) {
                return fail(error);
            }
        },

        exitApp: async () => {
            try {
                // Release TCP 26 before process death — NPU holds Raw IP sessions until close/timeout.
                shutdownNpuConnections('exit-app');
                const App = window.Capacitor && window.Capacitor.Plugins
                    ? window.Capacitor.Plugins.App
                    : null;
                if (App && typeof App.exitApp === 'function') {
                    await App.exitApp();
                    return ok(undefined);
                }
                // Fallback when the App plugin is not synced yet.
                if (typeof window.close === 'function') {
                    window.close();
                }
                return fail(new Error('Unable to close the app on this device.'));
            } catch (error) {
                return fail(error);
            }
        },

        copyFloorImage: async () => fail(new Error('Copy floor image is not available on Android yet.')),
        pathForFile: (file) => (file && file.name) || '',

        saveLight: async (light) => {
            upsert('lights', light);
            return ok(undefined);
        },
        deleteLight: async (id) => {
            removeById('lights', id);
            return ok(undefined);
        },
        saveSceneButton: async (button) => {
            upsert('scenes', button);
            return ok(undefined);
        },
        deleteSceneButton: async (id) => {
            removeById('scenes', id);
            return ok(undefined);
        },
        savePageButton: async (button) => {
            upsert('pages', button);
            return ok(undefined);
        },
        deletePageButton: async (id) => {
            removeById('pages', id);
            return ok(undefined);
        },
        saveAreaScenesButton: async (button) => {
            upsert('areaScenes', button);
            return ok(undefined);
        },
        deleteAreaScenesButton: async (id) => {
            removeById('areaScenes', id);
            return ok(undefined);
        },
        savePlate: async (plate) => {
            upsert('plates', plate);
            return ok(undefined);
        },
        deletePlate: async (id) => {
            removeById('plates', id);
            return ok(undefined);
        },
        saveSensor: async (sensor) => {
            upsert('sensors', sensor);
            return ok(undefined);
        },
        deleteSensor: async (id) => {
            removeById('sensors', id);
            return ok(undefined);
        },

        checkForUpdates: async () => ok({ available: false, message: 'Updates are managed separately on Android.' }),
        openNpuDebug: async () => fail(new Error('NPU debug window is desktop-only.')),
        getNpuDebugLog: async () => ok([]),
        clearNpuDebugLog: async () => ok(undefined),
        onNpuDebugEntry: (callback) => {
            debugListeners.add(callback);
            return () => debugListeners.delete(callback);
        },
    };

    window.__MODE_FLOORPLAN_FLOOR_IMAGES__ = {};
    // Expose a tiny clone helper for tests without leaking mutable state.
    window.__MODE_FLOORPLAN_CAPACITOR_DEMO__ = () => clone(demoState());

    bindAppLifecycle();
}
