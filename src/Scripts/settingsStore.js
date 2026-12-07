/**
 * Electron main-process settings store (`userData/settings.json` + entity CRUD).
 * Demo/blank project seeds come from shared `projectSeed` (also used by Capacitor).
 * Passwords use Electron safeStorage via the injected `secrets` adapter — never packed
 * into `.modefloorplan` files.
 */
const fs = require('fs');
const path = require('path');

const { normalizeConnectionType, validateSettings } = require('./gatewayConnection');
const { parseLegacySettings, scrubLegacyPassword, legacyHasPassword } = require('./legacySettings');
const projectSeed = require('../Modules/projectSeed');
const npuHostBinding = require('../Modules/npuHostBinding');

const SETTINGS_FILE = 'settings.json';
const LEGACY_FILE = 'settings.csv';
const LEGACY_RETIRED_FILE = 'settings.csv.migrated';
const SCHEMA_VERSION = 1;
const MAX_FLOORS = projectSeed.MAX_FLOORS;
const MAX_TEXT = 100;

const SECRET_ERROR = 'SETTINGS_SECRET';

function secretError(message) {
    const error = new Error(message);
    error.code = SECRET_ERROR;
    return error;
}

// Write to a temp file in the same folder, flush it, then rename over the target so a crash
// leaves either the old file or the new one, never a partial file.
function writeFileAtomic(filePath, data) {
    const tempPath = `${filePath}.${process.pid}.tmp`;
    let fd = null;
    try {
        fd = fs.openSync(tempPath, 'w', 0o600);
        fs.writeFileSync(fd, data, 'utf8');
        fs.fsyncSync(fd);
        fs.closeSync(fd);
        fd = null;
        fs.renameSync(tempPath, filePath);
    } catch (error) {
        if (fd !== null) {
            try {
                fs.closeSync(fd);
            } catch {
                // already closing after a failed write
            }
        }
        try {
            fs.unlinkSync(tempPath);
        } catch {
            // temp file was never created
        }
        throw error;
    }
}

function cleanText(value, fallback) {
    const text = String(value ?? '')
        // eslint-disable-next-line no-control-regex
        .replace(/[\u0000-\u001f\u007f]/g, '')
        .trim()
        .slice(0, MAX_TEXT);
    return text || fallback;
}

function checkRecord(label, record) {
    const id = Number(record.id);
    const floor = Number(record.floor);
    const x = Number(record.x);
    const y = Number(record.y);
    if (!Number.isInteger(id) || id < 1) {
        throw new Error(`${label} id must be a positive number`);
    }
    if (!Number.isInteger(floor) || floor < 1 || floor > MAX_FLOORS) {
        throw new Error(`${label} floor must be from 1 to 6`);
    }
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
        throw new Error(`${label} position is not a number`);
    }
    return { id, floor, x: Math.round(x * 10000) / 10000, y: Math.round(y * 10000) / 10000 };
}

const LIGHT_ICON_IDS = new Set([
    'downlight',
    'bulb',
    'lamp',
    'led-strip',
    '5amp',
    'pendant',
    'wall-wash',
    'spotlight',
    'coffer',
    'general',
]);

function normalizeLightIcon(value) {
    const id = String(value || '').trim().toLowerCase();
    return LIGHT_ICON_IDS.has(id) ? id : 'general';
}

function normalizeCircuit(value) {
    const text = String(value || '').trim().toLowerCase();
    if (text === 'rgbw') {
        return 'rgbw';
    }
    if (text === 'rgb' || text === 'colour' || text === 'color') {
        return 'rgb';
    }
    const compact = text.replace(/[\s_-]+/g, '');
    if (compact === 'tw' || compact === 'tuneable' || compact === 'tunable'
        || compact === 'tuneablewhite' || compact === 'tunablewhite') {
        return 'tw';
    }
    return 'dim';
}

function normalizeLight(light) {
    return {
        ...checkRecord('Light', light),
        name: cleanText(light.name, 'New Light'),
        module: cleanText(light.module, '0'),
        channel: cleanText(light.channel, '0'),
        deviceId: cleanText(light.deviceId, '0'),
        icon: normalizeLightIcon(light.icon),
        circuit: normalizeCircuit(light.circuit),
        // Empty host = inherit primary NPU (legacy projects + single-NPU).
        host: npuHostBinding.normalizeObjectHost(light.host),
    };
}

function normalizeGroupByArea(value) {
    if (value === false || value === 0 || value === '0' || value === 'false') {
        return false;
    }
    if (value === true || value === 1 || value === '1' || value === 'true') {
        return true;
    }
    // Missing / unknown → share the area box (demo Hall & Landing stacks).
    return true;
}

function normalizeScene(button) {
    const base = checkRecord('Scene button', button);
    const scene = cleanText(button.scene, '0');
    if (!/^\d+$/.test(scene)) {
        throw new Error('Scene number must be a whole number');
    }
    const areaRaw = cleanText(button.area, '0');
    if (!/^\d+$/.test(areaRaw)) {
        throw new Error('Scene area must be a whole number');
    }
    return {
        ...base,
        name: cleanText(button.name, 'New Scene'),
        scene,
        area: String(Number(areaRaw)),
        groupByArea: normalizeGroupByArea(button.groupByArea),
        host: npuHostBinding.normalizeObjectHost(button.host),
    };
}

function normalizePage(button) {
    const base = checkRecord('Page button', button);
    const target = String(button.target ?? '0').trim();
    if (!/^\d+$/.test(target) || Number(target) > MAX_FLOORS) {
        throw new Error('Page button target must be a page number from 1 to 6, or 0 for none');
    }
    return { ...base, name: cleanText(button.name, 'New Page'), target: String(Number(target)) };
}

function normalizeAreaScenes(button) {
    const base = checkRecord('Scenes button', button);
    const areaRaw = cleanText(button.area, '0');
    if (!/^\d+$/.test(areaRaw)) {
        throw new Error('Scenes button area must be a whole number');
    }
    const areaKey = cleanText(button.areaKey, '');
    return {
        ...base,
        area: String(Number(areaRaw)),
        areaKey,
        host: npuHostBinding.normalizeObjectHost(button.host),
    };
}

const PLATE_LAYOUT_IDS = new Set(['2', '5', '7', '10']);

function normalizePlateLayout(value) {
    const id = String(value ?? '').trim();
    return PLATE_LAYOUT_IDS.has(id) ? id : '5';
}

function normalizePlate(plate) {
    const base = checkRecord('Wall plate', plate);
    const addressRaw = cleanText(plate.address ?? plate.module, '0');
    if (!/^\d+$/.test(addressRaw)) {
        throw new Error('Plate address must be a whole number');
    }
    const addressNum = Number(addressRaw);
    if (addressNum !== 0 && (addressNum < 1 || addressNum > 511)) {
        throw new Error('Plate address must be from 001 to 511');
    }
    const address = addressNum === 0 ? '0' : String(addressNum).padStart(3, '0');
    const deviceRaw = cleanText(plate.deviceId, '2');
    if (!/^\d+$/.test(deviceRaw) || Number(deviceRaw) < 1 || Number(deviceRaw) > 255) {
        throw new Error('Plate device ID must be from 1 to 255');
    }
    const areaRaw = cleanText(plate.area, '0');
    if (!/^\d+$/.test(areaRaw)) {
        throw new Error('Plate area must be a whole number');
    }
    return {
        ...base,
        name: cleanText(plate.name, 'New Plate'),
        address,
        deviceId: String(Number(deviceRaw)),
        area: String(Number(areaRaw)),
        layout: normalizePlateLayout(plate.layout),
        host: npuHostBinding.normalizeObjectHost(plate.host),
    };
}

function normalizeSensor(sensor) {
    const base = checkRecord('Sensor', sensor);
    const addressRaw = cleanText(sensor.address ?? sensor.module, '0');
    if (!/^\d+$/.test(addressRaw)) {
        throw new Error('Sensor address must be a whole number');
    }
    const addressNum = Number(addressRaw);
    if (addressNum !== 0 && (addressNum < 1 || addressNum > 511)) {
        throw new Error('Sensor address must be from 001 to 511');
    }
    const address = addressNum === 0 ? '0' : String(addressNum).padStart(3, '0');
    const deviceRaw = cleanText(sensor.deviceId, '24');
    if (!/^\d+$/.test(deviceRaw) || Number(deviceRaw) < 1 || Number(deviceRaw) > 255) {
        throw new Error('Sensor device ID must be from 1 to 255');
    }
    const channelRaw = cleanText(sensor.channel, '1');
    if (!/^\d+$/.test(channelRaw) || Number(channelRaw) < 1 || Number(channelRaw) > 255) {
        throw new Error('Sensor channel must be from 1 to 255');
    }
    return {
        ...base,
        name: cleanText(sensor.name, 'New Sensor'),
        address,
        deviceId: String(Number(deviceRaw)),
        channel: String(Number(channelRaw)),
        host: npuHostBinding.normalizeObjectHost(sensor.host),
    };
}

function upsert(list, record) {
    const index = list.findIndex((item) => item.id === record.id);
    if (index >= 0) {
        list[index] = record;
    } else {
        list.push(record);
    }
}

function lenientList(raw, normalize) {
    if (!Array.isArray(raw)) {
        return [];
    }
    const out = [];
    for (const item of raw) {
        try {
            upsert(out, normalize(item || {}));
        } catch {
            // skip a record that is not usable instead of refusing to start
        }
    }
    return out;
}

function defaultFloorNames() {
    return projectSeed.defaultFloorNames();
}

function normalizeGlobalEnabled(value, fallback = true) {
    if (value === false || value === 0 || value === '0' || value === 'false') {
        return false;
    }
    if (value === true || value === 1 || value === '1' || value === 'true') {
        return true;
    }
    return fallback === true;
}

function normalizeFloors(raw) {
    const count = Number(raw && raw.count);
    const names = defaultFloorNames();
    if (raw && Array.isArray(raw.names)) {
        raw.names.slice(0, MAX_FLOORS).forEach((name, index) => {
            names[index] = cleanText(name, `Floor ${index + 1}`);
        });
    }
    return {
        count: Number.isInteger(count) && count >= 1 && count <= MAX_FLOORS ? count : 1,
        names,
        // Missing key → on by default so Global is available unless turned off in Settings.
        globalEnabled: normalizeGlobalEnabled(raw && raw.globalEnabled, true),
    };
}

// Temporary lab defaults until projects carry their own connection settings.
const DEFAULT_CONNECTION = {
    type: projectSeed.LAB_CONNECTION.type,
    host: projectSeed.LAB_CONNECTION.host,
    hosts: projectSeed.LAB_CONNECTION.hosts.slice(),
    username: projectSeed.LAB_CONNECTION.username,
    password: projectSeed.LAB_CONNECTION.password,
};

function cleanHost(value) {
    return String(value ?? '')
        // eslint-disable-next-line no-control-regex
        .replace(/[\u0000-\u001f\u007f]/g, '')
        .trim()
        .slice(0, MAX_TEXT);
}

// Project connection can hold several NPU IPs; `host` is the active/primary one.
function normalizeHosts(rawHosts, fallbackHost = '') {
    const list = [];
    const seen = new Set();
    const push = (value) => {
        const host = cleanHost(value);
        if (!host || seen.has(host)) {
            return;
        }
        seen.add(host);
        list.push(host);
    };

    if (Array.isArray(rawHosts)) {
        rawHosts.forEach(push);
    } else if (typeof rawHosts === 'string' && rawHosts.trim()) {
        rawHosts.split(/[\n,;]+/).forEach(push);
    }

    const primary = cleanHost(fallbackHost);
    if (primary && !seen.has(primary)) {
        list.unshift(primary);
    }
    return list;
}

function normalizeConnectionShape(connection = {}) {
    const hosts = normalizeHosts(connection.hosts, connection.host);
    const requested = cleanHost(connection.host);
    const host = requested && hosts.includes(requested) ? requested : (hosts[0] || '');
    return {
        type: normalizeConnectionType(connection.type),
        host,
        hosts,
        username: String(connection.username || ''),
        password: connection.password && typeof connection.password.encrypted === 'string'
            ? { encrypted: connection.password.encrypted }
            : null,
    };
}

function emptyConnection() {
    return {
        type: DEFAULT_CONNECTION.type,
        host: DEFAULT_CONNECTION.host,
        hosts: DEFAULT_CONNECTION.hosts.slice(),
        username: DEFAULT_CONNECTION.username,
        password: null,
    };
}

/** Fresh New project: no leftover NPU host / user / password. */
function blankConnection() {
    return projectSeed.blankConnection();
}

// Blank untitled project: one empty floor, no overlays, no images until the user adds them.
function blankState() {
    return projectSeed.createBlankProjectState({ schemaVersion: SCHEMA_VERSION });
}

// Bundled demo house: two floors, a couple of lights per room, example scenes and floor links.
function defaultState() {
    return projectSeed.createDemoProjectState({ schemaVersion: SCHEMA_VERSION, passwordMode: 'store' });
}

function normalizeState(raw) {
    return {
        version: SCHEMA_VERSION,
        connection: normalizeConnectionShape((raw && raw.connection) || {}),
        legacyPasswordPending: raw && raw.legacyPasswordPending === true,
        floors: normalizeFloors(raw && raw.floors),
        lights: lenientList(raw && raw.lights, normalizeLight),
        scenes: lenientList(raw && raw.scenes, normalizeScene),
        pages: lenientList(raw && raw.pages, normalizePage),
        areaScenes: lenientList(raw && raw.areaScenes, normalizeAreaScenes),
        plates: lenientList(raw && raw.plates, normalizePlate),
        sensors: lenientList(raw && raw.sensors, normalizeSensor),
    };
}

// `secrets` is { isAvailable(), unavailableReason(), encrypt(text) -> Buffer, decrypt(Buffer) -> text }.
function createSettingsStore({ dir, secrets }) {
    const settingsPath = path.join(dir, SETTINGS_FILE);
    const legacyPath = path.join(dir, LEGACY_FILE);
    const legacyRetiredPath = path.join(dir, LEGACY_RETIRED_FILE);
    let state = null;

    function secureStorageStatus() {
        const available = secrets.isAvailable();
        return {
            available,
            message: available
                ? ''
                : secrets.unavailableReason() ||
                  'Secure password storage (Electron safeStorage) is not available on this system, so a password cannot be saved. Connect without a password or enable the operating system keyring.',
        };
    }

    function encryptPassword(plain) {
        if (!secrets.isAvailable()) {
            throw secretError(secureStorageStatus().message);
        }
        return { encrypted: secrets.encrypt(plain).toString('base64') };
    }

    function commit(next) {
        fs.mkdirSync(dir, { recursive: true });
        writeFileAtomic(settingsPath, `${JSON.stringify(next, null, 2)}\n`);
        state = next;
    }

    // Blank the password in the old file first (atomically), then set the file aside as a backup.
    function retireLegacyFile() {
        if (!fs.existsSync(legacyPath)) {
            return;
        }
        const text = fs.readFileSync(legacyPath, 'utf8');
        writeFileAtomic(legacyPath, scrubLegacyPassword(text));
        fs.renameSync(legacyPath, legacyRetiredPath);
    }

    function migrateLegacyFile() {
        const text = fs.readFileSync(legacyPath, 'utf8');
        const legacy = parseLegacySettings(text);
        const next = normalizeState({
            connection: legacy.connection,
            floors: legacy.floors,
            lights: legacy.lights,
            scenes: legacy.scenes,
            pages: legacy.pages,
        });

        if (legacy.password) {
            try {
                next.connection.password = encryptPassword(legacy.password);
            } catch {
                next.legacyPasswordPending = true;
            }
        }
        commit(next);
        if (!next.legacyPasswordPending) {
            retireLegacyFile();
        }
    }

    // The old file could not be emptied of its password last time (no secure storage). Try again.
    function finishPasswordMigration() {
        if (!fs.existsSync(legacyPath) || !legacyHasPassword(fs.readFileSync(legacyPath, 'utf8'))) {
            commit({ ...state, legacyPasswordPending: false });
            retireLegacyFile();
            return;
        }
        if (!secrets.isAvailable()) {
            return;
        }
        const legacy = parseLegacySettings(fs.readFileSync(legacyPath, 'utf8'));
        const password = encryptPassword(legacy.password);
        commit({ ...state, legacyPasswordPending: false, connection: { ...state.connection, password } });
        retireLegacyFile();
    }

    function load() {
        if (fs.existsSync(settingsPath)) {
            let raw;
            try {
                raw = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
            } catch (error) {
                throw new Error(`${SETTINGS_FILE} could not be read (${error.message}). It was left unchanged.`);
            }
            state = normalizeState(raw);
            if (state.legacyPasswordPending) {
                finishPasswordMigration();
            } else {
                retireLegacyFile();
            }
        } else if (fs.existsSync(legacyPath)) {
            migrateLegacyFile();
        } else {
            commit(defaultState());
        }
        return view();
    }

    function view() {
        const { connection, floors } = state;
        return {
            connection: {
                type: connection.type,
                host: connection.host,
                hosts: connection.hosts.slice(),
                username: connection.username,
                hasPassword: connection.password !== null || state.legacyPasswordPending,
            },
            secureStorage: secureStorageStatus(),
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
        };
    }

    function getConnectionSettings() {
        const { connection } = state;
        const settings = {
            type: connection.type,
            host: connection.host,
            hosts: connection.hosts.slice(),
            username: connection.username,
            password: '',
        };
        if (!connection.username) {
            return settings;
        }
        if (state.legacyPasswordPending) {
            throw secretError(
                `${secureStorageStatus().message} The password from the old settings file has not been moved to secure storage yet.`
            );
        }
        if (connection.password) {
            if (!secrets.isAvailable()) {
                throw secretError(secureStorageStatus().message);
            }
            try {
                settings.password = secrets.decrypt(Buffer.from(connection.password.encrypted, 'base64'));
            } catch {
                throw secretError('The saved password could not be decrypted on this system. Enter it again in Settings.');
            }
        }
        return settings;
    }

    // ip = active/primary host; hosts (optional) = full NPU IP list for the project.
    function saveGeneral(ip, username, password, connectionType, clearPassword, hosts) {
        const type = normalizeConnectionType(connectionType);
        const hostList = normalizeHosts(hosts != null ? hosts : [ip], ip);
        const requested = cleanHost(ip);
        const host = requested && hostList.includes(requested) ? requested : (hostList[0] || '');
        const user = String(username ?? '');
        const newPassword = String(password ?? '');
        const problem = validateSettings({ host: host || 'localhost', username: user, password: newPassword });
        if (problem) {
            throw new Error(problem);
        }

        const previous = state.connection;
        let nextPassword = previous.password;
        let pending = state.legacyPasswordPending;
        if (newPassword) {
            nextPassword = encryptPassword(newPassword);
            pending = false;
        } else if (clearPassword === true || !user || user !== previous.username) {
            nextPassword = null;
            pending = false;
        }

        commit({
            ...state,
            legacyPasswordPending: pending,
            connection: { type, host, hosts: hostList, username: user, password: nextPassword },
        });
        if (!pending) {
            retireLegacyFile();
        }
        return view();
    }

    function saveFloors(numFloors, floorNames, globalEnabled) {
        const count = Number(numFloors);
        if (!Number.isInteger(count) || count < 1 || count > MAX_FLOORS) {
            throw new Error('Number of floors must be from 1 to 6');
        }
        const names = state.floors.names.slice();
        (Array.isArray(floorNames) ? floorNames : []).slice(0, count).forEach((name, index) => {
            names[index] = cleanText(name, `Floor ${index + 1}`);
        });
        const enabled = globalEnabled === undefined
            ? state.floors.globalEnabled !== false
            : normalizeGlobalEnabled(globalEnabled, true);
        commit({ ...state, floors: { count, names, globalEnabled: enabled } });
    }

    function saveList(key, record) {
        const list = state[key].slice();
        upsert(list, record);
        commit({ ...state, [key]: list });
    }

    function deleteList(key, id) {
        const numericId = Number(id);
        if (!Number.isInteger(numericId) || numericId < 1) {
            throw new Error(`${key} id must be a positive number`);
        }
        const list = state[key].filter((item) => item.id !== numericId);
        commit({ ...state, [key]: list });
    }

    function replaceState(raw) {
        commit(normalizeState(raw));
        return view();
    }

    function resetToDefault() {
        commit(defaultState());
        return view();
    }

    function resetToBlank() {
        commit(blankState());
        return view();
    }

    function snapshot() {
        if (!state) {
            throw new Error('Settings are not loaded');
        }
        return {
            version: state.version,
            connection: {
                type: state.connection.type,
                host: state.connection.host,
                hosts: state.connection.hosts.slice(),
                username: state.connection.username,
                password: state.connection.password,
            },
            legacyPasswordPending: state.legacyPasswordPending === true,
            floors: {
                count: state.floors.count,
                names: state.floors.names.slice(),
                globalEnabled: state.floors.globalEnabled !== false,
            },
            lights: state.lights.map((item) => ({ ...item })),
            scenes: state.scenes.map((item) => ({ ...item })),
            pages: state.pages.map((item) => ({ ...item })),
            areaScenes: state.areaScenes.map((item) => ({ ...item })),
            plates: state.plates.map((item) => ({ ...item })),
            sensors: state.sensors.map((item) => ({ ...item })),
        };
    }

    return {
        load,
        view,
        snapshot,
        replaceState,
        resetToDefault,
        resetToBlank,
        getConnectionSettings,
        saveGeneral,
        saveFloors,
        saveLight: (light) => saveList('lights', normalizeLight(light)),
        saveScene: (button) => saveList('scenes', normalizeScene(button)),
        savePage: (button) => saveList('pages', normalizePage(button)),
        saveAreaScenes: (button) => saveList('areaScenes', normalizeAreaScenes(button)),
        savePlate: (plate) => saveList('plates', normalizePlate(plate)),
        saveSensor: (sensor) => saveList('sensors', normalizeSensor(sensor)),
        deleteLight: (id) => deleteList('lights', id),
        deleteScene: (id) => deleteList('scenes', id),
        deletePage: (id) => deleteList('pages', id),
        deleteAreaScenes: (id) => deleteList('areaScenes', id),
        deletePlate: (id) => deleteList('plates', id),
        deleteSensor: (id) => deleteList('sensors', id),
        settingsPath,
    };
}

module.exports = {
    SECRET_ERROR,
    SETTINGS_FILE,
    LEGACY_FILE,
    LEGACY_RETIRED_FILE,
    DEFAULT_CONNECTION,
    createSettingsStore,
    writeFileAtomic,
    blankState,
    blankConnection,
    defaultState,
    normalizeHosts,
    normalizeConnectionShape,
    normalizeFloors,
    normalizeLight,
    normalizeScene,
    normalizePage,
    normalizePlate,
    normalizeSensor,
    normalizeObjectHost: npuHostBinding.normalizeObjectHost,
    shouldShowHostPicker: npuHostBinding.shouldShowHostPicker,
    resolveObjectHost: npuHostBinding.resolveObjectHost,
    objectHostMatchesEvent: npuHostBinding.objectHostMatchesEvent,
    defaultHostForNewObject: npuHostBinding.defaultHostForNewObject,
};
