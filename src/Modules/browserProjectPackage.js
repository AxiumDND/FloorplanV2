/**
 * Browser / Capacitor unpacker for .modefloorplan (ZIP) packages.
 * Electron continues to use Node adm-zip via src/Scripts/projectPackage.js.
 */

export const PROJECT_EXTENSION = '.modefloorplan';
export const SETTINGS_ENTRY = 'settings.json';
const FLOOR_IMAGE_RE = /^floor-([1-6])-image\.png$/i;

function basename(entryName) {
    const parts = String(entryName || '').split(/[/\\]/);
    return parts[parts.length - 1] || '';
}

/** Strip machine-bound passwords — same contract as Electron pack/unpack. */
export function exportableSettings(raw) {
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

export function isProjectFileName(fileName) {
    return typeof fileName === 'string' && fileName.toLowerCase().endsWith(PROJECT_EXTENSION);
}

async function loadJSZip() {
    if (typeof globalThis.JSZip === 'function') {
        return globalThis.JSZip;
    }

    try {
        const mod = await import('jszip');
        const JSZip = mod && (mod.default || mod);
        if (typeof JSZip === 'function') {
            globalThis.JSZip = JSZip;
            return JSZip;
        }
    } catch {
        // Fall through to vendored UMD script (Capacitor www / no bundler).
    }

    if (typeof document === 'undefined') {
        throw new Error('JSZip is not available');
    }

    await new Promise((resolve, reject) => {
        const existing = document.querySelector('script[data-mode-jszip]');
        if (existing) {
            if (typeof globalThis.JSZip === 'function') {
                resolve();
                return;
            }
            existing.addEventListener('load', () => resolve(), { once: true });
            existing.addEventListener('error', () => reject(new Error('JSZip failed to load')), { once: true });
            return;
        }
        const script = document.createElement('script');
        script.src = new URL('../vendor/jszip.min.js', import.meta.url).href;
        script.dataset.modeJszip = '1';
        script.async = true;
        script.onload = () => resolve();
        script.onerror = () => reject(new Error('JSZip failed to load'));
        document.head.appendChild(script);
    });

    if (typeof globalThis.JSZip !== 'function') {
        throw new Error('JSZip failed to load');
    }
    return globalThis.JSZip;
}

/**
 * Unpack a .modefloorplan ArrayBuffer / Uint8Array.
 * @returns {{ settings: object, images: Record<number, Uint8Array>, fileName: string }}
 */
export async function unpackProjectBytes(bytes, fileName) {
    const name = String(fileName || 'project.modefloorplan');
    if (!isProjectFileName(name)) {
        throw new Error(`Choose a ${PROJECT_EXTENSION} project file`);
    }

    const JSZip = await loadJSZip();
    const zip = await JSZip.loadAsync(bytes);
    const settingsFile = zip.file(SETTINGS_ENTRY)
        || Object.values(zip.files).find((entry) => !entry.dir && basename(entry.name) === SETTINGS_ENTRY);

    if (!settingsFile) {
        throw new Error('Project file is missing settings.json');
    }

    let settings;
    try {
        settings = JSON.parse(await settingsFile.async('string'));
    } catch (error) {
        throw new Error(`Project settings.json could not be read (${error.message || error})`);
    }

    const images = {};
    const entries = Object.values(zip.files);
    for (const entry of entries) {
        if (entry.dir) {
            continue;
        }
        const base = basename(entry.name);
        const match = FLOOR_IMAGE_RE.exec(base);
        if (!match) {
            continue;
        }
        const floorNumber = Number(match[1]);
        images[floorNumber] = await entry.async('uint8array');
    }

    return {
        settings: exportableSettings(settings),
        images,
        fileName: name,
    };
}
