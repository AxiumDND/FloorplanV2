/**
 * Host / platform adapter for the shared renderer.
 *
 * Today Electron preload exposes `window.myAPI` (see src/Scripts/preload.js).
 * Renderer modules should prefer this facade over raw `window.myAPI` so a
 * future Capacitor (or other) shell can supply the same contract without
 * rewriting lights / scenes / plates.
 *
 * Contract groups (stable for the renderer):
 * - Gateway: sendCommand, testConnection, getConnectionStatus, reconnect,
 *   onConnectionStatus, onTcpMessage, fetchNpuInfoNames, fetchNpuInfoLevels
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

/** True when a backing host bridge is present (Electron preload today). */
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
    sendCommand: (command) => call('sendCommand', command),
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
    savePlate: (plate) => call('savePlate', plate),
    deletePlate: (id) => call('deletePlate', id),

    // Shell extras (desktop updates / debug; Android exitApp)
    checkForUpdates: () => call('checkForUpdates'),
    openNpuDebug: () => call('openNpuDebug'),
    getNpuDebugLog: () => call('getNpuDebugLog'),
    clearNpuDebugLog: () => call('clearNpuDebugLog'),
    onNpuDebugEntry: (callback) => call('onNpuDebugEntry', callback),
    exitApp: () => call('exitApp'),
};
