'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const loadGlobal = () => import('../src/Modules/globalFloor.js');
const loadCatalog = () => import('../src/Modules/npuCatalog.js');
const loadSettings = () => import('../src/Modules/settingsManagement.js');

function createElement(tagName) {
    const children = [];
    const listeners = {};
    const classSet = new Set();
    let classNameValue = '';
    const syncClassName = () => {
        classNameValue = [...classSet].join(' ');
    };
    const element = {
        tagName: String(tagName).toUpperCase(),
        textContent: '',
        style: { display: '' },
        dataset: {},
        children,
        parentNode: null,
        get className() {
            return classNameValue;
        },
        set className(value) {
            classSet.clear();
            String(value || '').split(/\s+/).filter(Boolean).forEach((name) => classSet.add(name));
            syncClassName();
        },
        get classList() {
            return {
                add(...names) {
                    names.forEach((name) => classSet.add(name));
                    syncClassName();
                },
                toggle(name, force) {
                    const on = force === undefined ? !classSet.has(name) : Boolean(force);
                    if (on) {
                        classSet.add(name);
                    } else {
                        classSet.delete(name);
                    }
                    syncClassName();
                    return on;
                },
                contains(name) {
                    return classSet.has(name);
                },
            };
        },
        setAttribute() {},
        appendChild(child) {
            child.parentNode = element;
            children.push(child);
            return child;
        },
        addEventListener(type, handler) {
            listeners[type] = listeners[type] || [];
            listeners[type].push(handler);
        },
        click() {
            (listeners.click || []).forEach((handler) => handler({ type: 'click' }));
        },
        querySelector(selector) {
            return queryAll(element, selector)[0] || null;
        },
        querySelectorAll(selector) {
            return queryAll(element, selector);
        },
    };

    Object.defineProperty(element, 'innerHTML', {
        get() {
            return children.length ? '[children]' : '';
        },
        set() {
            children.splice(0, children.length);
        },
    });

    return element;
}

function matches(element, selector) {
    let rest = selector;
    if (rest.startsWith('#')) {
        const idMatch = rest.match(/^#([^\.\[\s]+)/);
        if (!idMatch || element.id !== idMatch[1]) {
            return false;
        }
        rest = rest.slice(idMatch[0].length);
    }
    while (rest.startsWith('.')) {
        const classMatch = rest.match(/^\.([^\.\[\s]+)/);
        if (!classMatch || !element.classList.contains(classMatch[1])) {
            return false;
        }
        rest = rest.slice(classMatch[0].length);
    }
    while (rest.startsWith('[')) {
        const attrMatch = rest.match(/^\[([^=\]]+)(?:=["']?([^"'\]]+)["']?)?\]/);
        if (!attrMatch) {
            return false;
        }
        const [, attr, value] = attrMatch;
        if (attr.startsWith('data-')) {
            const key = attr.slice(5);
            if (value === undefined) {
                if (element.dataset[key] == null) {
                    return false;
                }
            } else if (String(element.dataset[key]) !== String(value)) {
                return false;
            }
        } else {
            return false;
        }
        rest = rest.slice(attrMatch[0].length);
    }
    if (!rest) {
        return true;
    }
    return element.tagName === rest.toUpperCase();
}

function queryAll(root, selector) {
    const parts = selector.trim().split(/\s+/);
    let current = [root];
    for (const part of parts) {
        const next = [];
        current.forEach((node) => {
            const walk = (el) => {
                (el.children || []).forEach((child) => {
                    if (matches(child, part)) {
                        next.push(child);
                    }
                    walk(child);
                });
            };
            walk(node);
        });
        current = next;
    }
    return current;
}

function mountDom() {
    const panes = createElement('div');
    panes.id = 'floor-panes-container';
    const listeners = {};
    global.document = {
        body: { dataset: {} },
        getElementById(id) {
            if (id === 'floor-panes-container') {
                return panes;
            }
            return queryAll(panes, `#${id}`)[0] || null;
        },
        createElement,
        querySelector(selector) {
            return queryAll(panes, selector)[0] || null;
        },
        querySelectorAll(selector) {
            return queryAll(panes, selector);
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
    return panes;
}

test('parseGlobalFloorEnabled defaults on and accepts false', async () => {
    const { parseGlobalFloorEnabled } = await loadSettings();
    assert.equal(parseGlobalFloorEnabled(undefined), true);
    assert.equal(parseGlobalFloorEnabled({ floors: {} }), true);
    assert.equal(parseGlobalFloorEnabled({ floors: { globalEnabled: true } }), true);
    assert.equal(parseGlobalFloorEnabled({ floors: { globalEnabled: false } }), false);
    assert.equal(parseGlobalFloorEnabled({ floors: { globalEnabled: '0' } }), false);
});

test('globalFloorKey helpers identify the Global tab', async () => {
    const { globalFloorKey, isGlobalFloorKey } = await loadGlobal();
    assert.equal(globalFloorKey(), 'global');
    assert.equal(isGlobalFloorKey('global'), true);
    assert.equal(isGlobalFloorKey(1), false);
});

test('Global area tiles open scene tiles that recall with $SCNRECALL', async () => {
    mountDom();
    // Live / non-demo path still sends gateway recall.
    document.body.dataset.demoMode = 'false';
    const commands = [];
    global.window = {
        myAPI: {
            sendCommand(command) {
                commands.push(command);
            },
        },
    };

    const { useDemoSceneCatalog, listAreas, listScenesForArea } = await loadCatalog();
    const {
        ensureGlobalFloorPane,
        refreshGlobalFloor,
        clearGlobalFloorSelection,
    } = await loadGlobal();

    useDemoSceneCatalog();
    clearGlobalFloorSelection();
    ensureGlobalFloorPane();
    await refreshGlobalFloor();

    const pane = document.getElementById('floor-pane-global');
    assert.ok(pane);
    const areas = listAreas();
    assert.ok(areas.length >= 1);
    assert.equal(pane.querySelectorAll('.global-floor-area-tile').length, areas.length);

    const kitchen = pane.querySelector('.global-floor-area-tile[data-area="1"]');
    assert.ok(kitchen);
    kitchen.click();

    const scenes = listScenesForArea(1);
    assert.equal(pane.querySelectorAll('.global-floor-scene-tile').length, scenes.length);
    assert.match(pane.querySelector('h2').textContent, /Kitchen/i);

    const day = pane.querySelector(`.global-floor-scene-tile[data-scene="${scenes[0].number}"]`);
    assert.ok(day);
    day.click();
    assert.equal(commands.length, 1);
    assert.equal(commands[0], `$SCNRECALL,${scenes[0].number};?SCN,${scenes[0].number};`);
    assert.ok(day.classList.contains('active'));

    pane.querySelector('.global-floor-back').click();
    assert.equal(pane.querySelectorAll('.global-floor-area-tile').length, areas.length);

    delete global.window;
    delete global.document;
});

test('Global demo scene recall activates shared demo sync instead of gateway', async () => {
    mountDom();
    document.body.dataset.demoMode = 'true';
    const commands = [];
    const events = [];
    global.window = {
        myAPI: {
            sendCommand(command) {
                commands.push(command);
            },
        },
    };
    document.addEventListener('demo-scene-activated', (event) => {
        events.push(event.detail);
    });

    const { useDemoSceneCatalog, listScenesForArea } = await loadCatalog();
    const {
        ensureGlobalFloorPane,
        refreshGlobalFloor,
        clearGlobalFloorSelection,
    } = await loadGlobal();
    const { clearDemoSceneSync } = await import('../src/Modules/demoSceneSync.js');

    useDemoSceneCatalog();
    clearDemoSceneSync();
    clearGlobalFloorSelection();
    ensureGlobalFloorPane();
    await refreshGlobalFloor();

    const pane = document.getElementById('floor-pane-global');
    pane.querySelector('.global-floor-area-tile[data-area="4"]').click();
    const scenes = listScenesForArea(4);
    const evening = scenes.find((scene) => scene.name === 'Evening');
    const tile = pane.querySelector(`.global-floor-scene-tile[data-scene="${evening.number}"]`);
    tile.click();

    assert.equal(commands.length, 0);
    assert.equal(events.length, 1);
    assert.equal(events[0].name, 'Evening');
    assert.equal(events[0].area, 4);
    assert.ok(tile.classList.contains('active'));

    clearDemoSceneSync();
    delete global.window;
    delete global.document;
});

test('empty live catalog shows a waiting message on Global', async () => {
    mountDom();
    global.window = { myAPI: {} };

    const { useEmptySceneCatalog } = await loadCatalog();
    const { ensureGlobalFloorPane, refreshGlobalFloor, clearGlobalFloorSelection } = await loadGlobal();

    useEmptySceneCatalog('not connected');
    clearGlobalFloorSelection();
    ensureGlobalFloorPane();
    await refreshGlobalFloor();

    const empty = document.querySelector('.global-floor-empty');
    assert.ok(empty);
    assert.match(empty.textContent, /No areas yet/i);

    delete global.window;
    delete global.document;
});

test('Global multi-NPU merges by name and recalls on every matching host', async () => {
    mountDom();
    document.body.dataset.demoMode = 'false';
    const commands = [];
    global.window = {
        myAPI: {
            sendCommand(command, options) {
                commands.push({ command, options: options || {} });
            },
            fetchNpuInfoLevels: async (filters = {}) => {
                const host = String(filters.host || '');
                if (host === '10.0.0.1') {
                    return {
                        success: true,
                        data: {
                            areas: [{ number: 1, name: 'Hall' }],
                            scenes: [{ number: 11, name: 'Day', area: 1 }],
                        },
                    };
                }
                if (host === '10.0.0.2') {
                    return {
                        success: true,
                        data: {
                            areas: [{ number: 7, name: 'Hall' }],
                            scenes: [{ number: 71, name: 'Day', area: 7 }],
                        },
                    };
                }
                return { success: false, error: `unexpected ${host}` };
            },
        },
    };

    const { useEmptySceneCatalog, useDemoSceneCatalog } = await loadCatalog();
    const { setCachedNpuConnection } = await loadSettings();
    const {
        ensureGlobalFloorPane,
        refreshGlobalFloor,
        clearGlobalFloorSelection,
    } = await loadGlobal();

    useEmptySceneCatalog();
    setCachedNpuConnection({
        host: '10.0.0.1',
        hosts: ['10.0.0.1', '10.0.0.2'],
    });
    clearGlobalFloorSelection();
    ensureGlobalFloorPane();
    await refreshGlobalFloor();

    const pane = document.getElementById('floor-pane-global');
    const areaTiles = pane.querySelectorAll('.global-floor-area-tile');
    assert.equal(areaTiles.length, 1);
    assert.equal(areaTiles[0].querySelector('.global-floor-tile-name').textContent, 'Hall');
    assert.equal(areaTiles[0].querySelector('.global-floor-tile-host').textContent, '2 NPUs');
    areaTiles[0].click();

    const day = pane.querySelector('.global-floor-scene-tile');
    assert.ok(day);
    assert.equal(day.querySelector('.global-floor-tile-name').textContent, 'Day');
    day.click();

    assert.equal(commands.length, 2);
    assert.deepEqual(
        commands.map((entry) => entry.command).sort(),
        ['$SCNRECALL,11;?SCN,11;', '$SCNRECALL,71;?SCN,71;'].sort()
    );
    // Primary binding omits host override; secondary routes via options.host.
    const routed = commands.map((entry) => entry.options.host || '10.0.0.1').sort();
    assert.deepEqual(routed, ['10.0.0.1', '10.0.0.2']);

    setCachedNpuConnection({ host: '', hosts: [] });
    useDemoSceneCatalog();
    delete global.window;
    delete global.document;
});
