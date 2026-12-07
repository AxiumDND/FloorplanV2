/**
 * Host / platform adapter for the shared renderer.
 *
 * Backing bridge is `window.myAPI` from Electron preload or Capacitor
 * `installCapacitorHost()`. Shared renderer modules should call this facade
 * only — not raw `window.myAPI` — so PC and Android stay on one contract.
 *
 * Contract groups (stable for the renderer):
 * - Gateway: sendCommand(command, options?), testConnection, getConnectionStatus,
 *   reconnect, onConnectionStatus, onTcpMessage, fetchNpuInfoNames, fetchNpuInfoLevels
 *   (options.host routes to a non-primary NPU; Info filters.host same)
 * - Project: new/open/save/loadDemo, floor image copy, entity CRUD
 * - Secrets: password fields only via saveGeneralSettings (never in .modefloorplan)
 * - Shell extras: checkForUpdates, openNpuDebug, debug log stream, exitApp (Android)
 */

function getBacking() {
    if (typeof window === 'undefined' || !window.myAPI) {
        throw new Error('Host API unavailable (window.myAPI missing).');
    }
    return window.myAPI;
}

function call(method, ...args) {
    const api = getBacking();
    const fn = api[method];
    if (typeof fn !== 'function') {
        throw new Error(`Host API method missing: ${method}`);
    }
    return fn.apply(api, args);
}

/** True when Electron preload or Capacitor `installCapacitorHost()` has set `window.myAPI`. */
export function hasHostApi() {
    return typeof window !== 'undefined' && !!window.myAPI;
}

export const hostApi = {
    // Session / settings
    initializeSettings: () => call('initializeSettings'),
    saveFloorSettings: (numFloors, floorNames, globalEnabled) => (
        call('saveFloorSettings', numFloors, floorNames, globalEnabled)
    ),
    saveGeneralSettings: (ip, username, password, connectionType, clearPassword, hosts) => (
        call('saveGeneralSettings', ip, username, password, connectionType, clearPassword, hosts)
    ),

    // Gateway
    getConnectionStatus: () => call('getConnectionStatus'),
    reconnect: () => call('reconnect'),
    testConnection: (ip, username, password, connectionType) => (
        call('testConnection', ip, username, password, connectionType)
    ),
    sendCommand: (command, options) => call('sendCommand', command, options || {}),
    fetchNpuInfoNames: (filters) => call('fetchNpuInfoNames', filters || {}),
    fetchNpuInfoLevels: (filters) => call('fetchNpuInfoLevels', filters || {}),
    onConnectionStatus: (callback) => call('onConnectionStatus', callback),
    onTcpMessage: (callback) => call('onTcpMessage', callback),

    // Project + entity CRUD
    newProject: () => call('newProject'),
    openProject: () => call('openProject'),
    saveProject: () => call('saveProject'),
    saveProjectAs: () => call('saveProjectAs'),
    loadDemo: () => call('loadDemo'),
    copyFloorImage: (floorNumber, sourcePath) => call('copyFloorImage', floorNumber, sourcePath),
    pathForFile: (file) => call('pathForFile', file),
    saveLight: (light) => call('saveLight', light),
    deleteLight: (id) => call('deleteLight', id),
    saveSceneButton: (button) => call('saveSceneButton', button),
    deleteSceneButton: (id) => call('deleteSceneButton', id),
    savePageButton: (button) => call('savePageButton', button),
    deletePageButton: (id) => call('deletePageButton', id),
    saveAreaScenesButton: (button) => call('saveAreaScenesButton', button),
    deleteAreaScenesButton: (id) => call('deleteAreaScenesButton', id),
    savePlate: (plate) => call('savePlate', plate),
    deletePlate: (id) => call('deletePlate', id),
    saveSensor: (sensor) => call('saveSensor', sensor),
    deleteSensor: (id) => call('deleteSensor', id),

    // Shell extras (desktop updates / debug; Android exitApp)
    checkForUpdates: () => call('checkForUpdates'),
    openNpuDebug: () => call('openNpuDebug'),
    getNpuDebugLog: () => call('getNpuDebugLog'),
    clearNpuDebugLog: () => call('clearNpuDebugLog'),
    onNpuDebugEntry: (callback) => call('onNpuDebugEntry', callback),
    exitApp: () => call('exitApp'),
};
