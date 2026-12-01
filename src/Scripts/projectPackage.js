'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const AdmZip = require('adm-zip');

const PROJECT_EXTENSION = '.modefloorplan';
const SETTINGS_ENTRY = 'settings.json';
const FLOOR_IMAGE_RE = /^floor-[1-6]-image\.png$/;

function projectFilters() {
    return [{ name: 'Mode Floorplan', extensions: ['modefloorplan'] }];
}

function isProjectPath(filePath) {
    return typeof filePath === 'string' && filePath.toLowerCase().endsWith(PROJECT_EXTENSION);
}

function ensureProjectExtension(filePath) {
    if (!filePath) {
        throw new Error('Project path is required');
    }
    return isProjectPath(filePath) ? filePath : `${filePath}${PROJECT_EXTENSION}`;
}

// Packaged projects keep IPs + username, but never machine-bound passwords.
function exportableSettings(raw) {
    const settings = JSON.parse(JSON.stringify(raw || {}));
    if (!settings.connection || typeof settings.connection !== 'object') {
        settings.connection = { type: 'http', host: '', hosts: [], username: '', password: null };
    } else {
        const connection = settings.connection;
        const hosts = Array.isArray(connection.hosts)
            ? connection.hosts.map((host) => String(host || '').trim()).filter(Boolean)
            : [];
        const host = String(connection.host || '').trim();
        if (host && !hosts.includes(host)) {
            hosts.unshift(host);
        }
        connection.hosts = hosts;
        connection.host = host || hosts[0] || '';
        connection.password = null;
    }
    settings.legacyPasswordPending = false;
    return settings;
}

function listFloorImages(dir) {
    if (!dir || !fs.existsSync(dir)) {
        return [];
    }
    return fs
        .readdirSync(dir)
        .filter((name) => FLOOR_IMAGE_RE.test(name))
        .sort();
}

function clearFloorImages(dir) {
    for (const name of listFloorImages(dir)) {
        fs.unlinkSync(path.join(dir, name));
    }
}

function packProject({ settings, imagesDir, destinationPath }) {
    const target = ensureProjectExtension(destinationPath);
    const zip = new AdmZip();
    const payload = exportableSettings(settings);
    zip.addFile(SETTINGS_ENTRY, Buffer.from(`${JSON.stringify(payload, null, 2)}\n`, 'utf8'));

    for (const name of listFloorImages(imagesDir)) {
        zip.addFile(name, fs.readFileSync(path.join(imagesDir, name)));
    }

    const parent = path.dirname(target);
    fs.mkdirSync(parent, { recursive: true });
    zip.writeZip(target);
    return target;
}

function unpackProject(sourcePath, destinationDir) {
    if (!isProjectPath(sourcePath)) {
        throw new Error(`Choose a ${PROJECT_EXTENSION} project file`);
    }
    if (!fs.existsSync(sourcePath)) {
        throw new Error('Project file was not found');
    }

    const zip = new AdmZip(sourcePath);
    const entries = zip.getEntries();
    const settingsEntry = entries.find((entry) => !entry.isDirectory && path.basename(entry.entryName) === SETTINGS_ENTRY);
    if (!settingsEntry) {
        throw new Error('Project file is missing settings.json');
    }

    let settings;
    try {
        settings = JSON.parse(settingsEntry.getData().toString('utf8'));
    } catch (error) {
        throw new Error(`Project settings.json could not be read (${error.message})`);
    }

    fs.mkdirSync(destinationDir, { recursive: true });
    clearFloorImages(destinationDir);

    for (const entry of entries) {
        if (entry.isDirectory) {
            continue;
        }
        const name = path.basename(entry.entryName);
        if (!FLOOR_IMAGE_RE.test(name)) {
            continue;
        }
        fs.writeFileSync(path.join(destinationDir, name), entry.getData());
    }

    return { settings: exportableSettings(settings), images: listFloorImages(destinationDir) };
}

function withTempDir(fn) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'modefloorplan-'));
    try {
        return fn(dir);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

module.exports = {
    PROJECT_EXTENSION,
    SETTINGS_ENTRY,
    projectFilters,
    isProjectPath,
    ensureProjectExtension,
    exportableSettings,
    listFloorImages,
    clearFloorImages,
    packProject,
    unpackProject,
    withTempDir,
};
