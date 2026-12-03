'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('floor show notifies listeners for numbered panes only', () => {
    const floorSource = fs.readFileSync(
        path.join(__dirname, '..', 'src', 'Modules', 'floorManagement.js'),
        'utf8',
    );
    assert.match(floorSource, /export function onFloorShown/);
    assert.match(floorSource, /notifyFloorShown\(floorNumber\)/);
    assert.match(floorSource, /Seed live feedback for lights\/scenes/);
});

test('scene floor resync uses ?SCN and host batching', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'src', 'Modules', 'sceneManagement.js'),
        'utf8',
    );
    assert.match(source, /export function resyncSceneButtonsForFloor/);
    assert.match(source, /#floor-pane-\$\{floorNum\} \.scene-button/);
    assert.match(source, /onFloorShown\(\(floor\) => \{\s*resyncSceneButtonsForFloor\(floor\);/s);
    assert.match(source, /stateQuery\(button\.dataset\)/);
    assert.match(source, /sendOptionsForObjectHost/);
});

test('light floor resync queries level + colour\/TW\/status and host-batches', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'src', 'Modules', 'lightManagement.js'),
        'utf8',
    );
    assert.match(source, /export function resyncLightsForFloor/);
    assert.match(source, /#floor-pane-\$\{floorNum\} \.light/);
    assert.match(source, /onFloorShown\(\(floor\) => \{\s*resyncLightsForFloor\(floor\);/s);
    assert.match(source, /function lightLiveQueries/);
    assert.match(source, /levelQuery\(light\.dataset\)/);
    assert.match(source, /colourQuery\(light\.dataset\)/);
    assert.match(source, /twColourQuery\(light\.dataset\)/);
    assert.match(source, /statusQuery\(light\.dataset\)/);
    assert.match(source, /sendOptionsForObjectHost/);
});

test('bind paths use live gateway queries, not Info catalog refresh', () => {
    const light = fs.readFileSync(
        path.join(__dirname, '..', 'src', 'Modules', 'lightManagement.js'),
        'utf8',
    );
    const scene = fs.readFileSync(
        path.join(__dirname, '..', 'src', 'Modules', 'sceneManagement.js'),
        'utf8',
    );
    const floor = fs.readFileSync(
        path.join(__dirname, '..', 'src', 'Modules', 'floorManagement.js'),
        'utf8',
    );
    assert.doesNotMatch(light, /refreshLiveNpuCatalogs/);
    assert.doesNotMatch(scene, /refreshLiveNpuCatalogs/);
    assert.doesNotMatch(floor, /refreshLiveNpuCatalogs/);
    assert.match(scene, /\?SCN/);
});

test('resyncLightsForFloor only queries the shown floor and skips demo', async () => {
    const sent = [];
    global.window = {
        myAPI: {
            sendCommand(command, options = {}) {
                sent.push({ command, options: options || {} });
            },
            onConnectionStatus() {},
            onTcpMessage() {},
        },
    };

    const floor1Lights = [
        {
            className: 'light',
            dataset: {
                module: '1',
                deviceId: '12',
                channel: '1',
                circuit: 'dim',
                host: '',
            },
        },
        {
            className: 'light',
            dataset: {
                module: '2',
                deviceId: '15',
                channel: '1',
                circuit: 'rgbw',
                host: '',
            },
        },
    ];
    const floor2Lights = [
        {
            className: 'light',
            dataset: {
                module: '9',
                deviceId: '12',
                channel: '3',
                circuit: 'dim',
                host: '',
            },
        },
    ];

    global.document = {
        body: { dataset: {} },
        querySelectorAll(selector) {
            const match = String(selector).match(/^#floor-pane-(\d+)\s+\.light$/);
            if (!match) {
                return [];
            }
            return Number(match[1]) === 1 ? floor1Lights : floor2Lights;
        },
        querySelector() {
            return null;
        },
        addEventListener() {},
        getElementById() {
            return null;
        },
    };

    const { resyncLightsForFloor } = await import('../src/Modules/lightManagement.js');

    document.body.dataset.demoMode = 'true';
    resyncLightsForFloor(1);
    assert.equal(sent.length, 0, 'demo mode must not query NPU');

    document.body.dataset.demoMode = 'false';
    resyncLightsForFloor(1);
    assert.equal(sent.length, 1);
    assert.match(sent[0].command, /\?CHANLEVELX,1,12,1;/);
    assert.match(sent[0].command, /\?CHAN,1,12,1;/);
    assert.match(sent[0].command, /\?CHANLEVELX,2,15,1;/);
    assert.match(sent[0].command, /\?CHANRGB,2,15,1;/);
    assert.doesNotMatch(sent[0].command, /,9,12,3;/);

    sent.length = 0;
    resyncLightsForFloor(2);
    assert.equal(sent.length, 1);
    assert.match(sent[0].command, /\?CHANLEVELX,9,12,3;/);
    assert.doesNotMatch(sent[0].command, /,1,12,1;/);
});

test('resyncSceneButtonsForFloor only queries the shown floor', async () => {
    const sent = [];
    global.window = {
        myAPI: {
            sendCommand(command, options = {}) {
                sent.push({ command, options: options || {} });
            },
            onConnectionStatus() {},
            onTcpMessage() {},
        },
        addEventListener() {},
        removeEventListener() {},
    };

    const floor1 = [
        { dataset: { scene: '8', host: '' } },
        { dataset: { scene: '12', host: '' } },
    ];
    const floor2 = [{ dataset: { scene: '99', host: '' } }];

    global.document = {
        body: { dataset: { demoMode: 'false' } },
        querySelectorAll(selector) {
            const match = String(selector).match(/^#floor-pane-(\d+)\s+\.scene-button$/);
            if (!match) {
                return [];
            }
            return Number(match[1]) === 1 ? floor1 : floor2;
        },
        addEventListener() {},
        getElementById() {
            return null;
        },
    };

    const { resyncSceneButtonsForFloor } = await import('../src/Modules/sceneManagement.js');
    resyncSceneButtonsForFloor(1);

    assert.equal(sent.length, 1);
    assert.equal(sent[0].command, '?SCN,8;?SCN,12;');
    assert.ok(!sent[0].command.includes('99'));
});
