const http = require('http');

// Vol 3 Info web service (separate from GATEWAY /gateway?).
// Always HTTP to the NPU host — even when live control uses raw TCP on port 26.
const DEFAULT_HTTP_PORT = 80;
const CONNECT_TIMEOUT_MS = 8000;

function basicAuthHeader(username, password) {
    const user = String(username || '');
    const pass = String(password || '');
    // Vol 3 §3.2: BASIC Authorization with an administrator account. Do not send a
    // username-only header (empty password) — that fails export when accounts exist.
    if (!user || !pass) {
        return null;
    }
    return `Basic ${Buffer.from(`${user}:${pass}`, 'utf8').toString('base64')}`;
}

function buildInfoPath(what, filters = {}) {
    const params = new URLSearchParams();
    params.set('what', what || 'names');
    // PDF spells filter `foraddess`; jQuery example uses `foraddress`. Send both when filtering by addr.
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

function fetchInfoCsv(settings, {
    what = 'names',
    foraddress,
    foraddess,
    fordevicecode,
    forarea,
    forscene,
} = {}) {
    const host = String((settings && settings.host) || '').trim();
    if (!host) {
        return Promise.reject(new Error('No IP address set.'));
    }
    const port = (settings && settings.httpPort) || DEFAULT_HTTP_PORT;
    const path = buildInfoPath(what, { foraddress, foraddess, fordevicecode, forarea, forscene });
    const auth = basicAuthHeader(settings && settings.username, settings && settings.password);
    // Vol 3 §3.1: plain HTTP GET to /info?<params> with Content-Type: application/csv
    // (jQuery examples use "application/csv; "; both are accepted — send the documented value).
    const headers = {
        Accept: 'text/csv, text/plain, */*',
        'Content-Type': 'application/csv',
    };
    if (auth) {
        headers.Authorization = auth;
    }

    return new Promise((resolve, reject) => {
        const request = http.request(
            {
                host,
                port,
                path,
                method: 'GET',
                headers,
                timeout: CONNECT_TIMEOUT_MS,
            },
            (response) => {
                let text = '';
                response.setEncoding('utf8');
                response.on('data', (chunk) => {
                    text += chunk;
                });
                response.on('end', () => {
                    if (response.statusCode !== 200) {
                        reject(new Error(
                            `Info service GET ${path} answered HTTP ${response.statusCode}.`
                        ));
                        return;
                    }
                    resolve(text);
                });
            }
        );
        request.on('timeout', () => request.destroy(new Error(
            `Info service timed out (GET http://${host}:${port}${path}).`
        )));
        request.on('error', reject);
        request.end();
    });
}

async function fetchAndParseNames(settings, filters = {}) {
    const text = await fetchInfoCsv(settings, { what: 'names', ...filters });
    // CJS require — Electron main cannot dynamic-import ESM `.js` (Unexpected token 'export').
    const { parseNamesFile } = require('./npuInfoNamesParse');
    return parseNamesFile(text);
}

async function fetchAndParseLevels(settings, filters = {}) {
    const text = await fetchInfoCsv(settings, { what: 'levels', ...filters });
    // CJS require — same Electron ESM limitation as names (see npuInfoLevels.js header).
    const { parseLevelsFile } = require('../Modules/npuInfoLevels');
    return parseLevelsFile(text);
}

module.exports = {
    buildInfoPath,
    fetchInfoCsv,
    fetchAndParseNames,
    fetchAndParseLevels,
};
