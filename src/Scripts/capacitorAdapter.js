/**
 * Capacitor / Android shell adapter — implements window.myAPI for the shared renderer.
 * Demo-first; HTTP gateway when not in demo (New / Open project).
 * Info catalog via browser HTTP GET /info; live events via ModeTcpSocket (TCP 26).
 * Open uses SAF document picker + JSZip; floor images via blob URLs.
 */

import { createBrowserHttpGateway } from '../Modules/browserHttpGateway.js';
import { createBrowserEventMonitor } from '../Modules/browserEventMonitor.js';
import { fetchAndParseNames, fetchAndParseLevels } from '../Modules/browserNpuInfo.js';
import { pickModeFloorplanFile } from '../Modules/capacitorProjectPicker.js';
import { unpackProjectBytes } from '../Modules/browserProjectPackage.js';

const DEFAULT_HOST = '10.2.5.103';
const DEFAULT_USER = 'test';
const DEFAULT_PASSWORD = 'test';
const PROJECT_EXTENSION = '.modefloorplan';

function clone(value) {
    return JSON.parse(JSON.stringify(value));
}

function defaultFloorNames() {
    return ['Ground floor', 'First floor', 'Floor 3', 'Floor 4', 'Floor 5', 'Floor 6'];
}

/** Same bundled demo house as settingsStore.defaultState() (renderer-only copy). */
function demoState() {
    const names = defaultFloorNames();
    return {
        connection: {
            type: 'http',
            host: DEFAULT_HOST,
            hosts: [DEFAULT_HOST],
            username: DEFAULT_USER,
            password: DEFAULT_PASSWORD,
        },
        floors: { count: 2, names, globalEnabled: true },
        lights: [
            { id: 1, floor: 1, x: 20, y: 18, name: 'Kitchen downlights', module: '001', channel: '001', deviceId: '12', icon: 'downlight' },
            { id: 2, floor: 1, x: 36, y: 18, name: 'Kitchen undercabinet', module: '001', channel: '002', deviceId: '12', icon: 'led-strip', circuit: 'rgb' },
            { id: 3, floor: 1, x: 56, y: 17, name: 'Dining pendant', module: '001', channel: '003', deviceId: '12', icon: 'pendant' },
            { id: 4, floor: 1, x: 56, y: 36, name: 'Dining coffer', module: '001', channel: '004', deviceId: '12', icon: 'coffer' },
            { id: 5, floor: 1, x: 20, y: 50, name: 'Living downlights', module: '001', channel: '005', deviceId: '12', icon: 'downlight' },
            { id: 6, floor: 1, x: 18, y: 74, name: 'Living wall wash', module: '001', channel: '006', deviceId: '12', icon: 'wall-wash' },
            // Hall lights on free corridor floor (clear of wall stubs) left of the HALL scene stack.
            { id: 7, floor: 1, x: 49, y: 50, name: 'Hall downlights', module: '001', channel: '007', deviceId: '12', icon: 'downlight' },
            { id: 8, floor: 1, x: 50, y: 68, name: 'Hall pendant', module: '001', channel: '008', deviceId: '12', icon: 'pendant' },
            { id: 9, floor: 1, x: 75, y: 16, name: 'Utility downlight', module: '001', channel: '009', deviceId: '12', icon: 'downlight' },
            { id: 10, floor: 1, x: 84, y: 24, name: 'Utility task light', module: '001', channel: '010', deviceId: '12', icon: 'lamp' },
            { id: 11, floor: 2, x: 20, y: 20, name: 'Master downlights', module: '002', channel: '001', deviceId: '12', icon: 'downlight' },
            // Free floor inset from the left wardrobe/wall line (was sitting on that wall).
            { id: 12, floor: 2, x: 22, y: 44, name: 'Master bedside', module: '002', channel: '002', deviceId: '12', icon: 'lamp' },
            // Nudge west so MASTER Day/Evening can sit in lower-centre floor clear of the coffer.
            { id: 21, floor: 2, x: 32, y: 28, name: 'Master coffer', module: '003', channel: 'dmx1', deviceId: '15', icon: 'coffer', circuit: 'rgbw' },
            { id: 22, floor: 2, x: 36, y: 18, name: 'Master ambient TW', module: '004', channel: '001', deviceId: '18', icon: 'led-strip', circuit: 'tw' },
            { id: 13, floor: 2, x: 56, y: 16, name: 'Bath downlight', module: '002', channel: '003', deviceId: '12', icon: 'downlight' },
            // Keep clear of the bath east wall / landing doorway.
            { id: 14, floor: 2, x: 52, y: 28, name: 'Bath mirror', module: '002', channel: '004', deviceId: '12', icon: 'bulb' },
            { id: 15, floor: 2, x: 72, y: 18, name: 'Bedroom 2 downlights', module: '002', channel: '005', deviceId: '12', icon: 'downlight' },
            { id: 16, floor: 2, x: 82, y: 20, name: 'Bedroom 2 wall light', module: '002', channel: '006', deviceId: '12', icon: 'wall-wash' },
            { id: 17, floor: 2, x: 20, y: 58, name: 'Bedroom 3 downlights', module: '002', channel: '007', deviceId: '12', icon: 'downlight' },
            { id: 18, floor: 2, x: 22, y: 74, name: 'Bedroom 3 wall light', module: '002', channel: '008', deviceId: '12', icon: 'wall-wash' },
            // Landing open floor south of the bathroom wall (y≈40) and west of the stair shaft (x≈73).
            { id: 19, floor: 2, x: 48, y: 45, name: 'Landing downlights', module: '002', channel: '009', deviceId: '12', icon: 'downlight' },
            { id: 20, floor: 2, x: 70, y: 58, name: 'Landing wall wash', module: '002', channel: '010', deviceId: '12', icon: 'wall-wash' },
        ],
        scenes: [
            // Keep in sync with settingsStore.defaultState() — area-box labels need clear floor.
            { id: 1, floor: 1, x: 60, y: 46, name: 'Evening', area: '4', scene: '42' },
            { id: 2, floor: 1, x: 60, y: 62, name: 'Off', area: '4', scene: '44' },
            { id: 3, floor: 1, x: 60, y: 54, name: 'Day', area: '4', scene: '41' },
            { id: 4, floor: 2, x: 60, y: 48, name: 'Night', area: '10', scene: '103' },
            { id: 5, floor: 2, x: 60, y: 56, name: 'Off', area: '10', scene: '104' },
            { id: 6, floor: 2, x: 32, y: 40, name: 'Day', area: '6', scene: '61' },
            { id: 7, floor: 2, x: 32, y: 48, name: 'Evening', area: '6', scene: '62' },
        ],
        pages: [
            { id: 1, floor: 1, x: 76, y: 74, name: 'First floor', target: '2' },
            { id: 2, floor: 2, x: 78, y: 76, name: 'Ground floor', target: '1' },
        ],
        plates: [
            { id: 1, floor: 1, x: 34, y: 28, name: 'Kitchen plate', address: '012', deviceId: '2', area: '1', layout: '2' },
            { id: 2, floor: 1, x: 42, y: 72, name: 'Hall plate', address: '010', deviceId: '2', area: '4', layout: '5' },
            { id: 3, floor: 2, x: 12, y: 36, name: 'Master bedside', address: '011', deviceId: '2', area: '6', layout: '7' },
            { id: 4, floor: 2, x: 48, y: 70, name: 'Landing plate', address: '013', deviceId: '2', area: '10', layout: '10' },
        ],
    };
}

function blankState() {
    const names = defaultFloorNames();
    return {
        // Fresh New project: no leftover NPU host / user / password.
        connection: {
            type: 'http',
            host: '',
            hosts: [],
            username: '',
            password: '',
        },
        floors: { count: 1, names, globalEnabled: false },
        lights: [],
        scenes: [],
        pages: [],
        plates: [],
    };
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
            plates: Array.isArray(raw.plates) ? raw.plates.map((item) => ({ ...item })) : [],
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
        const liveEvents = eventMonitor ? eventMonitor.getStatus() : { state: 'off', host: '', message: '' };
        publishStatus({
            ...status,
            liveEvents: liveEvents.state,
            liveEventsHost: liveEvents.host || '',
            liveEventsMessage: liveEvents.message || '',
        });
    }

    function stopEventMonitor(reason) {
        if (eventMonitor) {
            eventMonitor.stop(reason);
        }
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
        eventMonitor.start({
            host: savedHost,
            username: state.connection.username,
            password: state.connection.password || '',
        });
    }

    const gateway = createBrowserHttpGateway({
        onMessage: (message) => publishTcpMessage(message),
        onStatus: (status) => {
            if (sessionKind === 'demo') {
                return;
            }
            syncEventMonitor(status);
            publishConnectionStatus(status);
        },
    });

    const eventMonitor = createBrowserEventMonitor({
        onEvent: (message) => publishTcpMessage(message),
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
            plates: state.plates.map((item) => ({ ...item })),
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

        sendCommand: async (command) => {
            if (!allowLiveNpu()) {
                return ok(command);
            }
            gateway.sendCommand(command);
            return ok(command);
        },

        fetchNpuInfoNames: async (filters) => {
            try {
                const catalog = await fetchAndParseNames(infoConnectionSettings(), filters || {});
                return ok(catalog);
            } catch (error) {
                return fail(error);
            }
        },

        fetchNpuInfoLevels: async (filters) => {
            try {
                const catalog = await fetchAndParseLevels(infoConnectionSettings(), filters || {});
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
        savePlate: async (plate) => {
            upsert('plates', plate);
            return ok(undefined);
        },
        deletePlate: async (id) => {
            removeById('plates', id);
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
}
