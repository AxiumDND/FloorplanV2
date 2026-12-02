/**
 * Capacitor / Android shell adapter — implements window.myAPI for the shared renderer.
 * Demo-first; HTTP gateway when not in demo (New project). TCP / SAF / Keystore stubs.
 */

import { createBrowserHttpGateway } from '../Modules/browserHttpGateway.js';

const DEFAULT_HOST = '10.2.5.103';
const DEFAULT_USER = 'test';
const DEFAULT_PASSWORD = 'test';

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
            { id: 7, floor: 1, x: 50, y: 50, name: 'Hall downlights', module: '001', channel: '007', deviceId: '12', icon: 'downlight' },
            { id: 8, floor: 1, x: 50, y: 60, name: 'Hall pendant', module: '001', channel: '008', deviceId: '12', icon: 'pendant' },
            { id: 9, floor: 1, x: 75, y: 16, name: 'Utility downlight', module: '001', channel: '009', deviceId: '12', icon: 'downlight' },
            { id: 10, floor: 1, x: 84, y: 24, name: 'Utility task light', module: '001', channel: '010', deviceId: '12', icon: 'lamp' },
            { id: 11, floor: 2, x: 20, y: 20, name: 'Master downlights', module: '002', channel: '001', deviceId: '12', icon: 'downlight' },
            { id: 12, floor: 2, x: 20, y: 44, name: 'Master bedside', module: '002', channel: '002', deviceId: '12', icon: 'lamp' },
            { id: 21, floor: 2, x: 34, y: 32, name: 'Master coffer', module: '003', channel: 'dmx1', deviceId: '15', icon: 'coffer', circuit: 'rgbw' },
            { id: 22, floor: 2, x: 34, y: 20, name: 'Master ambient TW', module: '004', channel: '001', deviceId: '18', icon: 'led-strip', circuit: 'tw' },
            { id: 13, floor: 2, x: 56, y: 16, name: 'Bath downlight', module: '002', channel: '003', deviceId: '12', icon: 'downlight' },
            { id: 14, floor: 2, x: 50, y: 32, name: 'Bath mirror', module: '002', channel: '004', deviceId: '12', icon: 'bulb' },
            { id: 15, floor: 2, x: 72, y: 18, name: 'Bedroom 2 downlights', module: '002', channel: '005', deviceId: '12', icon: 'downlight' },
            { id: 16, floor: 2, x: 84, y: 18, name: 'Bedroom 2 wall light', module: '002', channel: '006', deviceId: '12', icon: 'wall-wash' },
            { id: 17, floor: 2, x: 20, y: 58, name: 'Bedroom 3 downlights', module: '002', channel: '007', deviceId: '12', icon: 'downlight' },
            { id: 18, floor: 2, x: 20, y: 76, name: 'Bedroom 3 wall light', module: '002', channel: '008', deviceId: '12', icon: 'wall-wash' },
            { id: 19, floor: 2, x: 54, y: 44, name: 'Landing downlights', module: '002', channel: '009', deviceId: '12', icon: 'downlight' },
            { id: 20, floor: 2, x: 68, y: 48, name: 'Landing wall wash', module: '002', channel: '010', deviceId: '12', icon: 'wall-wash' },
        ],
        scenes: [
            { id: 1, floor: 1, x: 56, y: 45, name: 'Evening', area: '4', scene: '42' },
            { id: 2, floor: 1, x: 56, y: 61, name: 'Off', area: '4', scene: '44' },
            { id: 3, floor: 1, x: 56, y: 53, name: 'Day', area: '4', scene: '41' },
            { id: 4, floor: 2, x: 58, y: 48, name: 'Night', area: '10', scene: '103' },
            { id: 5, floor: 2, x: 58, y: 56, name: 'Off', area: '10', scene: '104' },
            { id: 6, floor: 2, x: 28, y: 28, name: 'Day', area: '6', scene: '61' },
            { id: 7, floor: 2, x: 28, y: 36, name: 'Evening', area: '6', scene: '62' },
        ],
        pages: [
            { id: 1, floor: 1, x: 76, y: 74, name: 'First floor', target: '2' },
            { id: 2, floor: 2, x: 78, y: 76, name: 'Ground floor', target: '1' },
        ],
        plates: [
            { id: 1, floor: 1, x: 34, y: 28, name: 'Kitchen plate', address: '012', deviceId: '2', area: '1', layout: '2' },
            { id: 2, floor: 1, x: 44, y: 58, name: 'Hall plate', address: '010', deviceId: '2', area: '4', layout: '5' },
            { id: 3, floor: 2, x: 12, y: 36, name: 'Master bedside', address: '011', deviceId: '2', area: '6', layout: '7' },
            { id: 4, floor: 2, x: 48, y: 52, name: 'Landing plate', address: '013', deviceId: '2', area: '10', layout: '10' },
        ],
    };
}

function blankState() {
    const names = defaultFloorNames();
    return {
        connection: {
            type: 'http',
            host: DEFAULT_HOST,
            hosts: [DEFAULT_HOST],
            username: DEFAULT_USER,
            password: DEFAULT_PASSWORD,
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

    let sessionKind = 'demo';
    let state = demoState();
    const statusListeners = new Set();
    const tcpListeners = new Set();
    const debugListeners = new Set();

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

    const gateway = createBrowserHttpGateway({
        onMessage: (message) => {
            tcpListeners.forEach((cb) => {
                try {
                    cb(message);
                } catch {
                    // ignore
                }
            });
        },
        onStatus: (status) => {
            if (sessionKind === 'demo') {
                return;
            }
            publishStatus({
                ...status,
                liveEvents: 'off',
                liveEventsHost: '',
                liveEventsMessage: '',
            });
        },
    });

    function projectMeta() {
        return {
            isDemo: sessionKind === 'demo',
            isUntitled: sessionKind === 'untitled',
            projectPath: null,
            projectName: null,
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
        gateway.disconnect();
        const status = demoDisconnectedStatus();
        publishStatus(status);
        return status;
    }

    async function connectFromSettings() {
        if (!allowLiveNpu()) {
            return stayOfflineInDemo();
        }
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
            const status = gateway.getStatus();
            return ok({
                ...status,
                liveEvents: 'off',
                liveEventsHost: '',
                liveEventsMessage: '',
            });
        },

        reconnect: async () => {
            try {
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

        fetchNpuInfoNames: async () => ok(''),
        fetchNpuInfoLevels: async () => ok(''),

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
                state = blankState();
                await connectFromSettings();
                return ok(sessionView());
            } catch (error) {
                return fail(error);
            }
        },

        openProject: async () => fail(new Error('Open project is not available on Android yet (SAF coming later).')),
        saveProject: async () => fail(new Error('Save project is not available on Android yet.')),
        saveProjectAs: async () => fail(new Error('Save As is not available on Android yet.')),

        loadDemo: async () => {
            try {
                sessionKind = 'demo';
                state = demoState();
                stayOfflineInDemo();
                return ok(sessionView());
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

    // Expose a tiny clone helper for tests without leaking mutable state.
    window.__MODE_FLOORPLAN_CAPACITOR_DEMO__ = () => clone(demoState());
}
