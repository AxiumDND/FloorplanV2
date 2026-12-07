const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const loadScenes = () => import('../src/Modules/scenesButton.js');
const loadSettings = () => import('../src/Modules/settingsManagement.js');
const main = require('../src/Scripts/mainFunctions');

test('a Scenes button is bound to an area number', async () => {
    const { areaNumber, describeArea } = await loadScenes();
    assert.strictEqual(areaNumber({ area: '4' }), 4);
    assert.strictEqual(areaNumber({ area: '04' }), 4);
    assert.strictEqual(describeArea({ area: '4' }, 'Hall'), 'Hall');
    assert.strictEqual(describeArea({ area: '4' }, ''), 'Area 4');
});

test('Scenes buttons without a usable area are unassigned', async () => {
    const { areaNumber, describeArea } = await loadScenes();
    for (const button of [{ area: '0' }, { area: '' }, { area: 'a' }, { area: '-1' }, {}, null]) {
        assert.strictEqual(areaNumber(button), null);
        assert.strictEqual(describeArea(button, 'Hall'), 'No area assigned');
    }
});

test('Scenes buttons are read from the settings view without disturbing other items', async () => {
    const { loadAreaScenesButtonData, loadSceneButtonData, loadPageButtonData } = await loadSettings();
    const settings = {
        scenes: [{ id: 1, floor: 1, x: 20, y: 10, name: 'Evening', scene: '12' }],
        pages: [{ id: 1, floor: 1, x: 10, y: 90, name: 'Upstairs', target: '2' }],
        areaScenes: [
            { id: 1, floor: 1, x: 40.5, y: 30, area: '4', areaKey: 'hall', host: '10.0.0.1' },
            { id: 2, floor: 2, x: 12, y: 20, area: '6' },
        ],
    };
    assert.deepStrictEqual(loadAreaScenesButtonData(settings), [
        {
            id: 1,
            floor: 1,
            left: '40.5000%',
            top: '30.0000%',
            area: '4',
            areaKey: 'hall',
            host: '10.0.0.1',
        },
        {
            id: 2,
            floor: 2,
            left: '12.0000%',
            top: '20.0000%',
            area: '6',
            areaKey: '',
            host: '',
        },
    ]);
    assert.strictEqual(loadSceneButtonData(settings).length, 1);
    assert.strictEqual(loadPageButtonData(settings).length, 1);
});

function fakeSecrets() {
    return {
        isAvailable: () => true,
        unavailableReason: () => '',
        encrypt: (text) => Buffer.from(`enc:${text}`),
        decrypt: (buffer) => buffer.toString().replace(/^enc:/, ''),
    };
}

test('saving a Scenes button adds then replaces its record and leaves scene/page buttons alone', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'floorplan-'));
    try {
        main.setDataDir(dir);
        main.setSecretStore(fakeSecrets());
        main.setConnectionStatusHandler(() => {});
        await main.newProject();
        await main.saveSceneButton({ id: 1, floor: 1, x: 20, y: 10, name: 'Evening', scene: '12' });
        await main.savePageButton({ id: 1, floor: 1, x: 10, y: 90, name: 'Up', target: '2' });
        const before = main.getSettings();

        await main.saveAreaScenesButton({
            id: 1,
            floor: 1,
            x: 40,
            y: 30,
            area: '4',
            areaKey: 'hall',
        });
        await main.saveAreaScenesButton({
            id: 2,
            floor: 2,
            x: 12,
            y: 20,
            area: '6',
        });
        await main.saveAreaScenesButton({
            id: 1,
            floor: 1,
            x: 42,
            y: 28,
            area: '1',
            areaKey: 'kitchen',
            host: '10.0.0.2',
        });

        const saved = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'));
        assert.deepStrictEqual(saved.areaScenes, [
            { id: 1, floor: 1, x: 42, y: 28, area: '1', areaKey: 'kitchen', host: '10.0.0.2' },
            { id: 2, floor: 2, x: 12, y: 20, area: '6', areaKey: '', host: '' },
        ]);
        assert.deepStrictEqual(saved.scenes, before.scenes);
        assert.deepStrictEqual(saved.pages, before.pages);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('deleting a Scenes button removes only that record', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'floorplan-'));
    try {
        main.setDataDir(dir);
        main.setSecretStore(fakeSecrets());
        main.setConnectionStatusHandler(() => {});
        await main.newProject();
        await main.saveAreaScenesButton({ id: 1, floor: 1, x: 40, y: 30, area: '4' });
        await main.saveAreaScenesButton({ id: 2, floor: 1, x: 50, y: 40, area: '6' });
        await main.deleteAreaScenesButton(1);
        const saved = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'));
        assert.deepStrictEqual(saved.areaScenes, [
            { id: 2, floor: 1, x: 50, y: 40, area: '6', areaKey: '', host: '' },
        ]);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
