'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const loadSync = () => import('../src/Modules/demoSceneSync.js');
const loadCatalog = () => import('../src/Modules/npuCatalog.js');

test('demo name matching tolerates TW and L/R suffixes', async () => {
    const { demoNameMatchScore } = await loadSync();
    assert.ok(demoNameMatchScore('Master bedside', 'Master bedside L') >= 80);
    assert.ok(demoNameMatchScore('Master ambient TW', 'Master ambient') >= 80);
    assert.ok(demoNameMatchScore('Hall downlights', 'Hall downlights') === 100);
    assert.equal(demoNameMatchScore('Kitchen downlights', 'Living wall wash'), 0);
});

test('demo plate buttons map to Day/Evening/Night/Off modes', async () => {
    const {
        demoSceneNameForPlateButton,
        demoPlateButtonForSceneName,
    } = await loadSync();

    const hallPlate = { layout: '5', area: '4' };
    assert.equal(demoSceneNameForPlateButton(hallPlate, 1), 'Day');
    assert.equal(demoSceneNameForPlateButton(hallPlate, 2), 'Evening');
    assert.equal(demoSceneNameForPlateButton(hallPlate, 3), 'Night');
    assert.equal(demoSceneNameForPlateButton(hallPlate, 9), 'Off');
    assert.equal(demoSceneNameForPlateButton(hallPlate, 4), null); // Raise
    assert.equal(demoPlateButtonForSceneName(hallPlate, 'Evening'), 2);

    const landingKeypad = { layout: '10', area: '10' };
    assert.equal(demoSceneNameForPlateButton(landingKeypad, 1), 'Day');
    assert.equal(demoSceneNameForPlateButton(landingKeypad, 2), 'Evening');
    assert.equal(demoSceneNameForPlateButton(landingKeypad, 3), 'Night');
    assert.equal(demoSceneNameForPlateButton(landingKeypad, 9), 'Off');
    assert.equal(demoSceneNameForPlateButton(landingKeypad, 10), 'Day');
    assert.equal(demoPlateButtonForSceneName(landingKeypad, 'Day'), 1);
});

test('activateDemoScene updates lights, floor buttons, and emits for Global/plates', async () => {
    const { useDemoSceneCatalog, listScenesForArea } = await loadCatalog();
    const {
        activateDemoScene,
        clearDemoSceneSync,
        getDemoActiveScene,
    } = await loadSync();

    useDemoSceneCatalog();
    clearDemoSceneSync();

    const lights = [];
    const makeLight = (name, circuit = 'dim') => {
        const classSet = new Set();
        const light = {
            dataset: { name, circuit, level: '0', module: '001', channel: '001', deviceId: '12' },
            classList: {
                toggle(token, on) {
                    if (on) {
                        classSet.add(token);
                    } else {
                        classSet.delete(token);
                    }
                },
                contains(token) {
                    return classSet.has(token);
                },
                add(...tokens) {
                    tokens.forEach((token) => classSet.add(token));
                },
                remove(...tokens) {
                    tokens.forEach((token) => classSet.delete(token));
                },
            },
            style: { setProperty() {} },
            querySelector() {
                return null;
            },
        };
        lights.push(light);
        return light;
    };

    makeLight('Hall downlights');
    makeLight('Hall pendant');
    makeLight('Kitchen downlights');

    const sceneButtons = [];
    const makeScene = (area, scene, name) => {
        const button = {
            dataset: { area: String(area), scene: String(scene), name, level: '0' },
            classList: {
                _set: new Set(),
                toggle(token, on) {
                    if (on) {
                        this._set.add(token);
                    } else {
                        this._set.delete(token);
                    }
                },
                contains(token) {
                    return this._set.has(token);
                },
            },
            querySelector() {
                return null;
            },
        };
        sceneButtons.push(button);
        return button;
    };

    const hallScenes = listScenesForArea(4);
    const day = hallScenes.find((scene) => scene.name === 'Day');
    const evening = hallScenes.find((scene) => scene.name === 'Evening');
    assert.ok(day);
    assert.ok(evening);
    makeScene(4, day.number, 'Day');
    makeScene(4, evening.number, 'Evening');

    const body = { dataset: { demoMode: 'true' } };
    const listeners = {};
    global.document = {
        body,
        querySelectorAll(selector) {
            if (selector === '.light') {
                return lights;
            }
            if (selector === '.scene-button') {
                return sceneButtons;
            }
            return [];
        },
        addEventListener(type, handler) {
            listeners[type] = listeners[type] || [];
            listeners[type].push(handler);
        },
        dispatchEvent(event) {
            (listeners[event.type] || []).forEach((handler) => handler(event));
            return true;
        },
    };

    const events = [];
    document.addEventListener('demo-scene-activated', (event) => {
        events.push(event.detail);
    });

    const result = activateDemoScene({ area: 4, scene: day.number, source: 'global' });
    assert.equal(result.name, 'Day');
    assert.equal(getDemoActiveScene(4).scene, day.number);
    assert.equal(events.length, 1);
    assert.equal(events[0].source, 'global');
    assert.equal(events[0].name, 'Day');

    assert.ok(Number(lights[0].dataset.level) > 200); // Hall downlights Day
    assert.ok(Number(lights[1].dataset.level) > 0); // Hall pendant Day
    assert.equal(lights[2].dataset.level, '0'); // Kitchen untouched
    assert.ok(sceneButtons[0].classList.contains('active'));
    assert.equal(sceneButtons[1].classList.contains('active'), false);

    activateDemoScene({ area: 4, name: 'Off', source: 'plate' });
    assert.equal(Number(lights[0].dataset.level), 0);
    assert.equal(Number(lights[1].dataset.level), 0);
    assert.equal(getDemoActiveScene(4).name, 'Off');

    clearDemoSceneSync();
    delete global.document;
});

test('activateDemoScene is a no-op outside demo mode', async () => {
    const { activateDemoScene, clearDemoSceneSync } = await loadSync();
    clearDemoSceneSync();
    global.document = { body: { dataset: { demoMode: 'false' } }, querySelectorAll() { return []; } };
    assert.equal(activateDemoScene({ area: 4, name: 'Day' }), null);
    delete global.document;
});
