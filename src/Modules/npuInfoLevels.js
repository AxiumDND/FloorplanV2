// Vol 3 Info web service — EDIN LEVELS FILE (`GET /info?what=levels`).
// Scene/area catalog for plan editors. Pure parse helpers (no HTTP).
//
// CommonJS on purpose: Electron's main process cannot dynamic-import ESM `.js`
// without package.json "type":"module" (Unexpected token 'export'). Renderer
// never imports this file — only main (`npuInfoService`) and Node tests do.

const LEVELS_FILE_MARKER = '!EDIN LEVELS FILE';

function emptyLevelsCatalog() {
    return {
        areas: [],
        scenes: [],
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

/**
 * Parse an EDIN LEVELS FILE body (`GET /info?what=levels`).
 *
 * Real NPU exports (confirmed against a live levels.csv) use:
 *   AREA,<AreaNum>,<AreaName>
 *   SCENE,<SceneNum>,<AreaNum>,<SceneName>
 * Marker line may continue after `!EDIN LEVELS FILE` (e.g. " - this must be…").
 *
 * Vol 3 §3.3.2 import docs omit AreaNum on SCENE (`SCENE,<scene-no>,<name>`).
 * We still accept that shorter form by inheriting the most recent AREA number.
 *
 * @returns {{
 *   areas: Array<{ number: number, name: string }>,
 *   scenes: Array<{ number: number, name: string, area: number }>,
 *   rawLineCount: number,
 * }}
 */
function parseLevelsFile(text) {
    const catalog = emptyLevelsCatalog();
    const lines = String(text ?? '').split(/\r?\n/);
    catalog.rawLineCount = lines.length;

    let sawMarker = false;
    let currentArea = 0;
    const areaByNumber = new Map();
    const sceneByNumber = new Map();

    for (const raw of lines) {
        const line = raw.trimEnd();
        if (!line) {
            continue;
        }
        if (!sawMarker) {
            if (line.toUpperCase().startsWith(LEVELS_FILE_MARKER)) {
                sawMarker = true;
                continue;
            }
            // Tolerate exports that omit the marker and start with AREA/SCENE/…
            if (!/^(AREA|SCENE|SCNFADE|SCNCHAN|SCNDALI|SCNDMX)/i.test(line)) {
                continue;
            }
            sawMarker = true;
        }
        if (line.startsWith('!')) {
            continue;
        }

        const parts = splitCsvLine(line);
        const token = String(parts[0] || '').trim().toUpperCase();

        if (token === 'AREA') {
            const number = parseNumber(parts[1]);
            if (number === null) {
                continue;
            }
            const name = parts.slice(2).join(',');
            currentArea = number;
            areaByNumber.set(number, { number, name });
            continue;
        }

        if (token === 'SCENE') {
            const number = parseNumber(parts[1]);
            if (number === null) {
                continue;
            }
            // Export: SCENE,<SceneNum>,<AreaNum>,<SceneName>
            // Import-style fallback: SCENE,<SceneNum>,<SceneName> (inherit last AREA)
            let area = currentArea;
            let nameStart = 2;
            if (parts.length >= 4) {
                const maybeArea = parseNumber(parts[2]);
                if (maybeArea !== null) {
                    area = maybeArea;
                    nameStart = 3;
                }
            }
            const name = parts.slice(nameStart).join(',');
            sceneByNumber.set(number, { number, name, area });
            if (!areaByNumber.has(area) && area >= 0) {
                // Ensure picker areas exist even if AREA lines were filtered out.
                areaByNumber.set(area, { number: area, name: area === 0 ? 'Default' : `Area ${area}` });
            }
        }
    }

    catalog.areas = [...areaByNumber.values()].sort((a, b) => a.number - b.number);
    catalog.scenes = [...sceneByNumber.values()].sort((a, b) => a.number - b.number);
    return catalog;
}

module.exports = {
    LEVELS_FILE_MARKER,
    emptyLevelsCatalog,
    parseLevelsFile,
};
