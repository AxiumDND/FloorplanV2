// CJS parse of Vol 3 Info `GET /info?what=names` for Electron main.
// Keep in sync with parseNamesFile in ../Modules/npuInfoNames.js (ESM for renderer/tests).
// Electron main cannot dynamic-import that ESM `.js` file (Unexpected token 'export').

const NAMES_FILE_MARKER = '!EDIN NAMES FILE';
const OUTPUT_FAMILIES = new Set(['CHAN', 'DALI', 'DMX']);

function emptyCatalog() {
    return {
        projectName: '',
        projectVersion: '',
        projectOwner: '',
        areas: [],
        plates: [],
        modules: [],
        circuits: [],
        rawLineCount: 0,
    };
}

function parseNumber(value) {
    const text = String(value ?? '').trim();
    if (!/^[+-]?\d+$/.test(text)) {
        return null;
    }
    return Number(text);
}

function splitCsvLine(line) {
    return String(line).split(',');
}

function parseNamesFile(text) {
    const catalog = emptyCatalog();
    const lines = String(text ?? '').split(/\r?\n/);
    catalog.rawLineCount = lines.length;

    let sawMarker = false;
    for (const raw of lines) {
        const line = raw.trimEnd();
        if (!line) {
            continue;
        }
        if (!sawMarker) {
            if (line.toUpperCase().startsWith(NAMES_FILE_MARKER)) {
                sawMarker = true;
            }
            if (!sawMarker && !/^(AREA|PLATE|MODULE|CHAN|DALI|DMX|PROJECT)/i.test(line)) {
                continue;
            }
            sawMarker = true;
            if (line.toUpperCase().startsWith(NAMES_FILE_MARKER)) {
                continue;
            }
        }
        if (line.startsWith('!')) {
            continue;
        }

        const parts = splitCsvLine(line);
        const token = String(parts[0] || '').trim().toUpperCase();
        if (token === 'PROJECTNAME') {
            catalog.projectName = parts.slice(1).join(',');
            continue;
        }
        if (token === 'PROJECTVERSION') {
            catalog.projectVersion = parts.slice(1).join(',');
            continue;
        }
        if (token === 'PROJECTOWNER') {
            catalog.projectOwner = parts.slice(1).join(',');
            continue;
        }
        if (token === 'AREA') {
            const number = parseNumber(parts[1]);
            if (number === null) {
                continue;
            }
            catalog.areas.push({ number, name: parts.slice(2).join(',') });
            continue;
        }
        if (token === 'PLATE' || token === 'MODULE') {
            const addr = parseNumber(parts[1]);
            const devcode = parseNumber(parts[2]);
            const area = parseNumber(parts[3]);
            if (addr === null || devcode === null || area === null) {
                continue;
            }
            const entry = { addr, devcode, area, name: parts.slice(4).join(',') };
            if (token === 'PLATE') {
                catalog.plates.push(entry);
            } else {
                catalog.modules.push(entry);
            }
            continue;
        }
        if (OUTPUT_FAMILIES.has(token)) {
            const addr = parseNumber(parts[1]);
            const devcode = parseNumber(parts[2]);
            const chan = parseNumber(parts[3]);
            const area = parseNumber(parts[4]);
            if (addr === null || devcode === null || chan === null || area === null) {
                continue;
            }
            catalog.circuits.push({
                family: token,
                addr,
                devcode,
                chan,
                area,
                name: parts.slice(5).join(','),
            });
        }
    }

    return catalog;
}

module.exports = {
    NAMES_FILE_MARKER,
    emptyCatalog,
    parseNamesFile,
};
