/**
 * Browser / Capacitor Vol 3 Info client (GET /info?what=names|levels).
 * Mirrors Electron main npuInfoService — always HTTP, even when control uses TCP 26.
 */

import { parseNamesFile } from './npuInfoNames.js';
import { parseLevelsFile } from './npuInfoLevels.js';

const DEFAULT_HTTP_PORT = 80;
const CONNECT_TIMEOUT_MS = 8000;

function basicAuthHeader(username, password) {
    const user = String(username || '');
    const pass = String(password || '');
    if (!user || !pass) {
        return null;
    }
    const token = globalThis.btoa(unescape(encodeURIComponent(`${user}:${pass}`)));
    return `Basic ${token}`;
}

export function buildInfoPath(what, filters = {}) {
    const params = new URLSearchParams();
    params.set('what', what || 'names');
    const address = String(filters.foraddress || filters.foraddess || '').trim();
    const deviceCode = String(filters.fordevicecode || '').trim();
    const forarea = String(filters.forarea || '').trim();
    const forscene = String(filters.forscene || '').trim();
    if (address) {
        params.set('foraddress', address);
        params.set('foraddess', address);
    }
    if (deviceCode) {
        params.set('fordevicecode', deviceCode);
    }
    if (forarea) {
        params.set('forarea', forarea);
    }
    if (forscene) {
        params.set('forscene', forscene);
    }
    return `/info?${params.toString()}`;
}

/** Native CapacitorHttp when available — bypasses WebView CORS / mixed-content on Android. */
function capacitorHttpPlugin() {
    try {
        const Cap = globalThis.Capacitor;
        if (!Cap || typeof Cap.isNativePlatform !== 'function' || !Cap.isNativePlatform()) {
            return null;
        }
        const plugin = Cap.Plugins && Cap.Plugins.CapacitorHttp;
        return plugin && typeof plugin.request === 'function' ? plugin : null;
    } catch {
        return null;
    }
}

export async function fetchInfoCsv(settings, {
    what = 'names',
    foraddress,
    foraddess,
    fordevicecode,
    forarea,
    forscene,
} = {}) {
    const host = String((settings && settings.host) || '').trim();
    if (!host) {
        throw new Error('No IP address set.');
    }
    if (settings && settings.username && !settings.password) {
        throw new Error(
            'Enter the NPU password in Connection… to load areas/scenes (Info /info export needs administrator credentials).'
        );
    }
    const port = (settings && settings.httpPort) || DEFAULT_HTTP_PORT;
    const path = buildInfoPath(what, { foraddress, foraddess, fordevicecode, forarea, forscene });
    const url = `http://${host}:${port}${path}`;
    const headers = {
        Accept: 'text/csv, text/plain, */*',
        'Content-Type': 'application/csv',
    };
    const auth = basicAuthHeader(settings && settings.username, settings && settings.password);
    if (auth) {
        headers.Authorization = auth;
    }

    const nativeHttp = capacitorHttpPlugin();
    if (nativeHttp) {
        // CapacitorHttp runs outside the WebView: no CORS, cleartext LAN OK.
        const response = await nativeHttp.request({
            url,
            method: 'GET',
            headers,
            connectTimeout: CONNECT_TIMEOUT_MS,
            readTimeout: CONNECT_TIMEOUT_MS,
        });
        const status = Number(response && response.status) || 0;
        const text = String((response && response.data) != null ? response.data : '');
        if (status < 200 || status >= 300) {
            throw new Error(`Info service GET ${path} answered HTTP ${status}.`);
        }
        return text;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), CONNECT_TIMEOUT_MS);
    try {
        const response = await fetch(url, {
            method: 'GET',
            headers,
            signal: controller.signal,
        });
        const text = await response.text();
        if (!response.ok) {
            throw new Error(`Info service GET ${path} answered HTTP ${response.status}.`);
        }
        return text;
    } catch (error) {
        if (error && error.name === 'AbortError') {
            throw new Error(`Info service timed out (GET ${url}).`);
        }
        throw error;
    } finally {
        clearTimeout(timer);
    }
}

export async function fetchAndParseNames(settings, filters = {}) {
    const text = await fetchInfoCsv(settings, { what: 'names', ...filters });
    return parseNamesFile(text);
}

export async function fetchAndParseLevels(settings, filters = {}) {
    const text = await fetchInfoCsv(settings, { what: 'levels', ...filters });
    return parseLevelsFile(text);
}
