/**
 * Electron preload — exposes `window.myAPI` IPC bridge for the shared renderer.
 * Keep method names aligned with Capacitor `installCapacitorHost()` and `hostApi.js`.
 * Renderer code should prefer `hostApi` over calling `window.myAPI` directly.
 */
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('myAPI', {
    initializeSettings: () => ipcRenderer.invoke('initializeSettings'),
    saveFloorSettings: (numFloors, floorNames, globalEnabled) => (
        ipcRenderer.invoke('saveFloorSettings', numFloors, floorNames, globalEnabled)
    ),
    saveGeneralSettings: (ip, username, password, connectionType, clearPassword, hosts) =>
        ipcRenderer.invoke('saveGeneralSettings', ip, username, password, connectionType, clearPassword, hosts),
    getConnectionStatus: () => ipcRenderer.invoke('getConnectionStatus'),
    reconnect: () => ipcRenderer.invoke('reconnect'),
    testConnection: (ip, username, password, connectionType) =>
        ipcRenderer.invoke('testConnection', ip, username, password, connectionType),
    saveLight: (light) => ipcRenderer.invoke('saveLight', light),
    deleteLight: (id) => ipcRenderer.invoke('deleteLight', id),
    saveSceneButton: (button) => ipcRenderer.invoke('saveSceneButton', button),
    deleteSceneButton: (id) => ipcRenderer.invoke('deleteSceneButton', id),
    savePageButton: (button) => ipcRenderer.invoke('savePageButton', button),
    deletePageButton: (id) => ipcRenderer.invoke('deletePageButton', id),
    saveAreaScenesButton: (button) => ipcRenderer.invoke('saveAreaScenesButton', button),
    deleteAreaScenesButton: (id) => ipcRenderer.invoke('deleteAreaScenesButton', id),
    savePlate: (plate) => ipcRenderer.invoke('savePlate', plate),
    deletePlate: (id) => ipcRenderer.invoke('deletePlate', id),
    saveSensor: (sensor) => ipcRenderer.invoke('saveSensor', sensor),
    deleteSensor: (id) => ipcRenderer.invoke('deleteSensor', id),
    copyFloorImage: (floorNumber, sourcePath) => ipcRenderer.invoke('copyFloorImage', floorNumber, sourcePath),
    pathForFile: (file) => webUtils.getPathForFile(file),
    sendCommand: (command, options) => ipcRenderer.invoke('sendCommand', command, options || {}),
    fetchNpuInfoNames: (filters) => ipcRenderer.invoke('fetchNpuInfoNames', filters || {}),
    fetchNpuInfoLevels: (filters) => ipcRenderer.invoke('fetchNpuInfoLevels', filters || {}),
    loadDemo: () => ipcRenderer.invoke('loadDemo'),
    newProject: () => ipcRenderer.invoke('newProject'),
    openProject: () => ipcRenderer.invoke('openProject'),
    saveProject: () => ipcRenderer.invoke('saveProject'),
    saveProjectAs: () => ipcRenderer.invoke('saveProjectAs'),
    checkForUpdates: () => ipcRenderer.invoke('checkForUpdates'),
    openNpuDebug: () => ipcRenderer.invoke('openNpuDebug'),
    getNpuDebugLog: () => ipcRenderer.invoke('getNpuDebugLog'),
    clearNpuDebugLog: () => ipcRenderer.invoke('clearNpuDebugLog'),
    onConnectionStatus: (callback) => {
        const listener = (_event, status) => callback(status);
        ipcRenderer.on('connection-status', listener);
        return () => ipcRenderer.removeListener('connection-status', listener);
    },
    onTcpMessage: (callback) => {
        const listener = (_event, message) => callback(message);
        ipcRenderer.on('tcp-message', listener);
        return () => ipcRenderer.removeListener('tcp-message', listener);
    },
    onNpuDebugEntry: (callback) => {
        const listener = (_event, entry) => callback(entry);
        ipcRenderer.on('npu-debug-entry', listener);
        return () => ipcRenderer.removeListener('npu-debug-entry', listener);
    },
    // Android Capacitor only — desktop uses the window chrome Close control.
    exitApp: async () => ({ success: false, error: 'Close app is only available on Android.' }),
});
