'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('edit menu markup includes Refresh data control and status', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    assert.match(html, /id="refresh-npu-data-btn"/);
    assert.match(html, />Refresh data</);
    assert.match(html, /id="refresh-npu-data-status"/);
    assert.match(html, /role="status"/);
});

test('refreshSceneCatalogForProject loads all NPU catalogs then relabels Scenes', async () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'src', 'Modules', 'sceneManagement.js'),
        'utf8',
    );
    assert.match(source, /export function refreshSceneCatalogForProject\(\{\s*force\s*=\s*false\s*\}\s*=\s*\{\}\)/);
    // Primary-only ensureNpuSceneCatalog left secondary Scenes labels on the wrong NPU.
    assert.match(source, /ensureAllHostsSceneCatalog\(hosts,\s*\{\s*force\s*\}\)/);
    assert.match(source, /refreshAreaScenesButtons\(\)/);
});

test('refreshLiveNpuCatalogs wires forced scene + circuit catalog refresh', async () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'src', 'Modules', 'sessionView.js'),
        'utf8',
    );
    assert.match(source, /export async function refreshLiveNpuCatalogs/);
    assert.match(source, /demoMode === 'true'/);
    assert.match(source, /refreshSceneCatalogForProject\(\{\s*force\s*\}/);
    assert.match(source, /refreshCircuitCatalogForProject\(\)/);
});
