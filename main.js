const { app, BrowserWindow, dialog, ipcMain, Menu, protocol, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const winston = require('winston');
const {
    setDataDir,
    setDemoAssetsDir,
    setSecretStore,
    setGatewayMessageHandler,
    setConnectionStatusHandler,
    setNpuTrafficHandler,
    getNpuDebugLog,
    clearNpuDebugLog,
    getSettings,
    connectFromSettings,
    testConnection,
    getConnectionStatus,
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
    loadDemo,
    newProject,
    openProject,
    saveProject,
    restoreLastSession,
    shutdownNpuConnections,
} = require('./src/Scripts/mainFunctions');
const { createElectronSecrets } = require('./src/Scripts/electronSecrets');
const { createAutoUpdater } = require('./src/Scripts/autoUpdate');
const { projectFilters, ensureProjectExtension } = require('./src/Scripts/projectPackage');

function getDemoAssetsDir() {
    return path.join(__dirname, 'assets', 'demo');
}

function appWindowTitle() {
    return `Mode Floorplan v${app.getVersion()}`;
}

protocol.registerSchemesAsPrivileged([
    {
        scheme: 'floorplan',
        privileges: {
            standard: true,
            secure: true,
            supportFetchAPI: true,
            corsEnabled: true,
            stream: true,
        },
    },
]);

let mainWindow = null;
let debugWindow = null;
let dataDir = null;
let autoUpdaterApi = null;

function getDataDir() {
    if (app.isPackaged) {
        return path.join(app.getPath('userData'), 'floorplan-data');
    }
    return path.join(__dirname, 'userData');
}

function configureLogging() {
    winston.configure({
        level: 'info',
        format: winston.format.combine(
            winston.format.timestamp(),
            winston.format.printf(({ timestamp, level, message }) => `${timestamp} [${level}] ${message}`)
        ),
        transports: [
            new winston.transports.Console(),
            new winston.transports.File({ filename: path.join(dataDir, 'floorplan.log') }),
        ],
    });
}

function registerFloorImageProtocol() {
    protocol.handle('floorplan', (request) => {
        const fileName = path.basename(new URL(request.url).pathname);
        if (!/^floor-[1-6]-image\.png$/.test(fileName)) {
            return new Response('Not found', { status: 404 });
        }

        const filePath = path.join(dataDir, fileName);
        if (!fs.existsSync(filePath)) {
            return new Response('Not found', { status: 404 });
        }

        const body = fs.readFileSync(filePath);
        return new Response(body, {
            headers: { 'Content-Type': 'image/png' },
        });
    });
}

function hideNativeMenuBar() {
    // PC (Windows/Linux): drop the default File/Edit/View/Window/Help bar.
    // macOS keeps the system application menu; Android (Capacitor) is unaffected.
    if (process.platform === 'darwin') {
        return;
    }
    Menu.setApplicationMenu(null);
}

function appIconPath() {
    // Packaged builds embed the electron-builder icon; unpackaged / Linux also
    // need an explicit BrowserWindow icon for the taskbar / window chrome.
    const ico = path.join(__dirname, 'assets', 'icon.ico');
    const png = path.join(__dirname, 'assets', 'icon.png');
    if (process.platform === 'win32' && fs.existsSync(ico)) {
        return ico;
    }
    if (fs.existsSync(png)) {
        return png;
    }
    return undefined;
}

function createWindow() {
    const windowOptions = {
        width: 1100,
        height: 750,
        title: appWindowTitle(),
        autoHideMenuBar: true,
        webPreferences: {
            preload: path.join(__dirname, 'src', 'Scripts', 'preload.js'),
            nodeIntegration: false,
            contextIsolation: true,
        },
    };
    const icon = appIconPath();
    if (icon) {
        windowOptions.icon = icon;
    }
    mainWindow = new BrowserWindow(windowOptions);

    mainWindow.loadFile(path.join(__dirname, 'index.html'));
    mainWindow.on('page-title-updated', (event) => {
        event.preventDefault();
        mainWindow.setTitle(appWindowTitle());
    });
    mainWindow.on('closed', () => {
        mainWindow = null;
        if (debugWindow && !debugWindow.isDestroyed()) {
            debugWindow.close();
        }
    });
    winston.info('Main window created and loaded');
}

function openDebugWindow() {
    if (debugWindow) {
        if (!debugWindow.isDestroyed()) {
            try {
                if (debugWindow.isMinimized()) {
                    debugWindow.restore();
                }
                debugWindow.show();
                debugWindow.focus();
                return { opened: true, focused: true };
            } catch (error) {
                winston.warn(`NPU debug window focus failed, recreating: ${error.message}`);
            }
        }
        debugWindow = null;
    }

    debugWindow = new BrowserWindow({
        width: 780,
        height: 560,
        minWidth: 480,
        minHeight: 320,
        title: 'Mode Floorplan — NPU Debug',
        backgroundColor: '#12161c',
        autoHideMenuBar: true,
        webPreferences: {
            preload: path.join(__dirname, 'src', 'Scripts', 'preload.js'),
            nodeIntegration: false,
            contextIsolation: true,
        },
    });

    debugWindow.loadFile(path.join(__dirname, 'debug.html'));
    debugWindow.on('page-title-updated', (event) => {
        event.preventDefault();
        if (debugWindow && !debugWindow.isDestroyed()) {
            debugWindow.setTitle('Mode Floorplan — NPU Debug');
        }
    });
    debugWindow.on('closed', () => {
        debugWindow = null;
    });
    winston.info('NPU debug window opened');
    return { opened: true, focused: false };
}

function sendDebugEntry(entry) {
    if (debugWindow && !debugWindow.isDestroyed()) {
        debugWindow.webContents.send('npu-debug-entry', entry);
    }
}

function startAutoUpdateCheck() {
    let autoUpdater;
    try {
        ({ autoUpdater } = require('electron-updater'));
    } catch (error) {
        winston.error(`auto-update load: ${error.message}`);
        return;
    }

    // Packaged builds always check (app-update.yml → Mode-Floorplan-releases).
    // MODE_FLOORPLAN_FORCE_UPDATE=1 enables the same check unpackaged for local verification.
    const forceUpdate = process.env.MODE_FLOORPLAN_FORCE_UPDATE === '1';
    if (forceUpdate) {
        autoUpdater.forceDevUpdateConfig = true;
        autoUpdater.setFeedURL({
            provider: 'github',
            owner: 'AxiumDND',
            repo: 'Mode-Floorplan-releases',
        });
    }

    autoUpdaterApi = createAutoUpdater({
        autoUpdater,
        dialog,
        app,
        isPackaged: app.isPackaged || forceUpdate,
        logger: winston,
        getParentWindow: () => mainWindow,
    });

    autoUpdaterApi.checkOnLaunch().catch((error) => winston.error(`auto-update: ${error.message}`));
}

function handle(channel, fn) {
    ipcMain.handle(channel, async (_event, ...args) => {
        try {
            const data = await fn(...args);
            return { success: true, data };
        } catch (error) {
            winston.error(`${channel}: ${error.message}`);
            return { success: false, error: error.message };
        }
    });
}

async function chooseOpenProjectPath() {
    const result = await dialog.showOpenDialog(mainWindow, {
        title: 'Open Mode Floorplan project',
        properties: ['openFile'],
        filters: projectFilters(),
    });
    if (result.canceled || !result.filePaths || !result.filePaths[0]) {
        return null;
    }
    return result.filePaths[0];
}

async function chooseSaveProjectPath() {
    const result = await dialog.showSaveDialog(mainWindow, {
        title: 'Save Mode Floorplan project',
        filters: projectFilters(),
        defaultPath: 'project.modefloorplan',
    });
    if (result.canceled || !result.filePath) {
        return null;
    }
    return ensureProjectExtension(result.filePath);
}

function registerIpc() {
    handle('initializeSettings', () => getSettings());
    handle('saveFloorSettings', (numFloors, floorNames, globalEnabled) => (
        saveFloorSettings(numFloors, floorNames, globalEnabled)
    ));
    handle('saveGeneralSettings', (ip, username, password, connectionType, clearPassword, hosts) =>
        saveGeneralSettings(ip, username, password, connectionType, clearPassword, hosts)
    );
    handle('getConnectionStatus', () => getConnectionStatus());
    handle('reconnect', () => connectFromSettings());
    handle('testConnection', (ip, username, password, connectionType) =>
        testConnection(ip, username, password, connectionType)
    );
    handle('saveLight', (light) => saveLight(light));
    handle('deleteLight', (id) => deleteLight(id));
    handle('saveSceneButton', (button) => saveSceneButton(button));
    handle('deleteSceneButton', (id) => deleteSceneButton(id));
    handle('savePageButton', (button) => savePageButton(button));
    handle('deletePageButton', (id) => deletePageButton(id));
    handle('saveAreaScenesButton', (button) => saveAreaScenesButton(button));
    handle('deleteAreaScenesButton', (id) => deleteAreaScenesButton(id));
    handle('savePlate', (plate) => savePlate(plate));
    handle('deletePlate', (id) => deletePlate(id));
    handle('saveSensor', (sensor) => saveSensor(sensor));
    handle('deleteSensor', (id) => deleteSensor(id));
    handle('copyFloorImage', (floorNumber, sourcePath) => copyFloorImage(floorNumber, sourcePath));
    handle('sendCommand', (command, options) => {
        sendCommand(command, options || {});
        return command;
    });
    handle('fetchNpuInfoNames', (filters) => fetchNpuInfoNames(filters || {}));
    handle('fetchNpuInfoLevels', (filters) => fetchNpuInfoLevels(filters || {}));
    handle('loadDemo', () => loadDemo());
    handle('newProject', () => newProject());
    handle('openProject', async () => {
        const filePath = await chooseOpenProjectPath();
        if (!filePath) {
            return { cancelled: true, ...getSettings() };
        }
        return openProject(filePath);
    });
    handle('saveProject', async () => {
        try {
            return await saveProject();
        } catch (error) {
            if (!/Save As/i.test(error.message)) {
                throw error;
            }
            const filePath = await chooseSaveProjectPath();
            if (!filePath) {
                return { cancelled: true, ...getSettings() };
            }
            return saveProject(filePath);
        }
    });
    handle('saveProjectAs', async () => {
        const filePath = await chooseSaveProjectPath();
        if (!filePath) {
            return { cancelled: true, ...getSettings() };
        }
        return saveProject(filePath);
    });
    handle('checkForUpdates', async () => {
        if (!autoUpdaterApi) {
            startAutoUpdateCheck();
        }
        if (!autoUpdaterApi) {
            throw new Error('Update checker is not available');
        }
        return autoUpdaterApi.checkForUpdates({ notifyWhenCurrent: true });
    });
    handle('openNpuDebug', () => openDebugWindow());
    handle('getNpuDebugLog', () => getNpuDebugLog());
    handle('clearNpuDebugLog', () => clearNpuDebugLog());
}

app.whenReady().then(async () => {
    dataDir = getDataDir();
    setDataDir(dataDir);
    setDemoAssetsDir(getDemoAssetsDir());
    fs.mkdirSync(dataDir, { recursive: true });
    setSecretStore(createElectronSecrets(safeStorage));
    configureLogging();
    try {
        const view = await restoreLastSession();
        if (view && view.project && view.project.isDemo) {
            winston.info('Started in demo mode');
        } else {
            winston.info(`Started with project ${view && view.project && view.project.projectPath}`);
        }
    } catch (error) {
        winston.error(`settings: ${error.message}`);
    }
    registerFloorImageProtocol();
    setGatewayMessageHandler((message) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('tcp-message', message);
        }
    });
    setConnectionStatusHandler((status) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('connection-status', status);
        }
    });
    setNpuTrafficHandler((entry) => {
        sendDebugEntry(entry);
    });
    registerIpc();
    hideNativeMenuBar();
    createWindow();
    startAutoUpdateCheck();
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

// Free the NPU Raw IP session (max 4) before the process exits — OS RST alone can leave the slot held.
let npuShutdownDone = false;
function shutdownNpuBeforeQuit() {
    if (npuShutdownDone) {
        return;
    }
    npuShutdownDone = true;
    try {
        shutdownNpuConnections('quit');
    } catch (error) {
        winston.warn(`NPU shutdown on quit: ${error && error.message ? error.message : error}`);
    }
}

app.on('before-quit', () => {
    shutdownNpuBeforeQuit();
});

app.on('will-quit', () => {
    shutdownNpuBeforeQuit();
});

app.on('activate', () => {
    if (mainWindow === null) {
        createWindow();
    }
});
