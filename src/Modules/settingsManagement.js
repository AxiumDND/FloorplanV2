// The main process owns settings.json and sends the renderer a view of it. The view never holds
// the password, only whether one is saved.

const MAX_FLOORS = 6;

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

export function parseAdditionalSettings(settings) {
    const connection = (settings && settings.connection) || {};
    const secureStorage = (settings && settings.secureStorage) || { available: false, message: '' };
    return {
        ipAddress: connection.host || '',
        userName: connection.username || '',
        hasPassword: connection.hasPassword === true,
        connectionType: connection.type === 'tcp' ? 'tcp' : 'http',
        secureStorage,
    };
}

export function populateSettingsForm(settings) {
    const { ipAddress, userName, hasPassword, connectionType, secureStorage } = parseAdditionalSettings(settings);
    const numFloors = parseFloorsFromSettings(settings);

    const ipInput = document.getElementById('ip-address');
    const typeSelect = document.getElementById('connection-type');
    const userInput = document.getElementById('username');
    const passInput = document.getElementById('password');
    const clearPassword = document.getElementById('clear-password');
    const note = document.getElementById('password-storage-note');
    const numFloorsSelect = document.getElementById('number-of-Floors');

    if (typeSelect) typeSelect.value = connectionType;
    if (ipInput) ipInput.value = ipAddress;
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

    return { ipAddress, userName, hasPassword, connectionType, numFloors, secureStorage };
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

    const banner = document.getElementById('demo-banner');
    if (banner) {
        banner.hidden = !isDemo;
    }

    const status = document.getElementById('project-status');
    if (status) {
        if (isDemo) {
            status.textContent = 'Demo mode — no project file open';
        } else if (isUntitled) {
            status.textContent = 'Untitled project — Save As to keep it';
        } else {
            status.textContent = `Project: ${project.projectName || 'Untitled'}`;
        }
        status.title = project.projectPath || '';
    }

    document.body.dataset.demoMode = isDemo ? 'true' : 'false';
    document.body.dataset.untitledProject = isUntitled ? 'true' : 'false';
    setConnectionControlsEnabled(!isDemo);
}

function setConnectionControlsEnabled(enabled) {
    const section = document.getElementById('connection-settings-section');
    if (section) {
        section.classList.toggle('connection-disabled', !enabled);
        section.querySelectorAll('input, select, button').forEach((el) => {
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

    const note = document.getElementById('connection-demo-note');
    if (note) {
        note.hidden = enabled;
    }
}
