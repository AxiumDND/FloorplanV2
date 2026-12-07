const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');

function read(rel) {
    return fs.readFileSync(path.join(root, rel), 'utf8');
}

function indexBefore(haystack, earlier, later) {
    const a = haystack.indexOf(earlier);
    const b = haystack.indexOf(later);
    assert.notEqual(a, -1, `missing ${earlier}`);
    assert.notEqual(b, -1, `missing ${later}`);
    assert.ok(a < b, `${earlier} should appear before ${later}`);
}

test('edit host fields sit above catalog picks in light/scene/scenes/plate editors', () => {
    const html = read('index.html');
    const lightBody = html.slice(
        html.indexOf('id="lighteditmenu"'),
        html.indexOf('id="light-manual-modal-backdrop"')
    );
    const sceneBody = html.slice(
        html.indexOf('id="sceneeditmenu"'),
        html.indexOf('id="pageeditmenu"')
    );
    const scenesBody = html.slice(
        html.indexOf('id="sceneseditmenu"'),
        html.indexOf('id="plateeditmenu"')
    );
    const plateBody = html.slice(
        html.indexOf('id="plateeditmenu"'),
        html.indexOf('id="connection-modal-backdrop"')
    );

    indexBefore(lightBody, 'id="edit-light-host-field"', 'id="edit-light-module-select"');
    indexBefore(lightBody, 'id="edit-light-host"', 'id="edit-light-channel-select"');
    indexBefore(sceneBody, 'id="edit-scene-host-field"', 'id="edit-scene-area"');
    indexBefore(sceneBody, 'id="edit-scene-host"', 'id="edit-scene-pick"');
    indexBefore(scenesBody, 'id="edit-scenes-host-field"', 'id="edit-scenes-area"');
    indexBefore(scenesBody, 'id="edit-scenes-host"', 'id="edit-scenes-area"');
    indexBefore(plateBody, 'id="edit-plate-host-field"', 'id="edit-plate-address-pick"');
    indexBefore(plateBody, 'id="edit-plate-host"', 'id="edit-plate-area"');
});

test('editors refresh per-host Info catalog when NPU host select changes', () => {
    const light = read('src/Modules/lightManagement.js');
    const scene = read('src/Modules/sceneManagement.js');
    const scenes = read('src/Modules/scenesManagement.js');
    const plate = read('src/Modules/plateManagement.js');

    assert.match(light, /edit-light-host[\s\S]*addEventListener\('change'/);
    assert.match(light, /refreshLightEditorCatalog\([\s\S]*force:\s*true/);
    assert.match(light, /catalogFiltersForObjectHost/);

    assert.match(scene, /edit-scene-host[\s\S]*addEventListener\('change'/);
    assert.match(scene, /refreshSceneEditorCatalog\([\s\S]*force:\s*true/);
    assert.match(scene, /ensureNpuSceneCatalog\(catalogFilters/);

    assert.match(scenes, /edit-scenes-host[\s\S]*addEventListener\('change'/);
    assert.match(scenes, /refreshScenesEditorCatalog\([\s\S]*force:\s*true/);
    assert.match(scenes, /ensureNpuSceneCatalog\(catalogFilters/);
    assert.match(scenes, /listAreas\(\)/);
    assert.match(scenes, /syncObjectHostPicker\('edit-scenes-host-field'/);

    assert.match(plate, /edit-plate-host[\s\S]*addEventListener\('change'/);
    assert.match(plate, /refreshPlateEditorCatalog\([\s\S]*force:\s*true/);
    assert.match(plate, /refreshNpuCircuitCatalog\(catalogFilters\)/);
});

test('host picker still gated by shouldShowHostPicker (hidden for single NPU)', () => {
    const settings = read('src/Modules/settingsManagement.js');
    assert.match(settings, /shouldShowHostPicker\(hosts\)/);
    assert.match(settings, /field\.hidden\s*=\s*true/);
    assert.match(settings, /field\.hidden\s*=\s*false/);
});
