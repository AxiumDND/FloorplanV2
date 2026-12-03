'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

function createStyle() {
    return {
        display: '',
        backgroundImage: '',
        backgroundSize: '',
        backgroundPosition: '',
        backgroundRepeat: '',
        left: '',
        top: '',
        width: '',
        height: '',
    };
}

function createElement(tagName) {
    const children = [];
    const classSet = new Set();
    let classNameValue = '';
    const syncClassName = () => {
        classNameValue = [...classSet].join(' ');
    };
    const element = {
        tagName: String(tagName).toUpperCase(),
        id: '',
        textContent: '',
        style: createStyle(),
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
                remove(...names) {
                    names.forEach((name) => classSet.delete(name));
                    syncClassName();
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
        insertBefore(child, ref) {
            child.parentNode = element;
            const index = ref ? children.indexOf(ref) : -1;
            if (index >= 0) {
                children.splice(index, 0, child);
            } else {
                children.unshift(child);
            }
            return child;
        },
        querySelector(selector) {
            return queryAll(element, selector)[0] || null;
        },
        querySelectorAll(selector) {
            return queryAll(element, selector);
        },
        get clientWidth() {
            return 800;
        },
        get clientHeight() {
            return 600;
        },
        addEventListener() {},
    };
    return element;
}

function matchesSimple(el, selector) {
    if (selector.startsWith(':scope > .')) {
        return el.classList.contains(selector.slice(':scope > .'.length));
    }
    if (selector.startsWith('.')) {
        return el.classList.contains(selector.slice(1));
    }
    if (selector.startsWith('#')) {
        return el.id === selector.slice(1);
    }
    if (selector.includes('[')) {
        // button[data-floor="2"]
        const m = selector.match(/^(\w+)?\[data-(\w+)="([^"]+)"\]$/);
        if (!m) {
            return false;
        }
        const [, tag, key, value] = m;
        if (tag && el.tagName !== tag.toUpperCase()) {
            return false;
        }
        return el.dataset[key] === value;
    }
    if (/^[a-z]+$/i.test(selector)) {
        return el.tagName === selector.toUpperCase();
    }
    return false;
}

function walk(node, out = []) {
    out.push(node);
    (node.children || []).forEach((child) => walk(child, out));
    return out;
}

function queryAll(root, selector) {
    const raw = String(selector || '').trim();
    if (!raw) {
        return [];
    }
    // Keep ":scope > .foo" intact (do not split on the combinator spaces).
    if (raw.startsWith(':scope > .')) {
        const className = raw.slice(':scope > .'.length);
        return (root.children || []).filter((el) => el.classList.contains(className));
    }

    const parts = raw.split(/\s+/).filter(Boolean);
    let current = walk(root).slice(1);
    for (const part of parts) {
        const next = [];
        current.forEach((node) => {
            walk(node).forEach((el) => {
                if (el !== node && matchesSimple(el, part)) {
                    next.push(el);
                }
            });
            if (matchesSimple(node, part)) {
                next.push(node);
            }
        });
        current = [...new Set(next)];
    }
    return current;
}

function installDom() {
    const body = createElement('body');
    const header = createElement('div');
    header.id = 'floor-buttons-container';
    const names = createElement('div');
    names.id = 'floor-names-container';
    const panes = createElement('div');
    panes.id = 'floor-panes-container';

    const pane1 = createElement('div');
    pane1.id = 'floor-pane-1';
    pane1.className = 'floor-pane';
    pane1.style.display = 'block';

    const pane2 = createElement('div');
    pane2.id = 'floor-pane-2';
    pane2.className = 'floor-pane';
    pane2.style.display = 'none';

    panes.appendChild(pane1);
    panes.appendChild(pane2);
    body.appendChild(header);
    body.appendChild(names);
    body.appendChild(panes);

    const byId = {
        'floor-buttons-container': header,
        'floor-names-container': names,
        'floor-panes-container': panes,
        'floor-pane-1': pane1,
        'floor-pane-2': pane2,
    };

    global.document = {
        body,
        getElementById(id) {
            return byId[id] || null;
        },
        createElement,
        querySelector(selector) {
            if (selector.startsWith('#') && !selector.includes(' ')) {
                return byId[selector.slice(1)] || queryAll(body, selector)[0] || null;
            }
            // #floor-buttons-container button[data-floor="2"]
            const idMatch = selector.match(/^#([^\s]+)\s+(.+)$/);
            if (idMatch) {
                const root = byId[idMatch[1]];
                return root ? (queryAll(root, idMatch[2])[0] || null) : null;
            }
            return queryAll(body, selector)[0] || null;
        },
        querySelectorAll(selector) {
            if (selector === '.floor-pane') {
                return [pane1, pane2];
            }
            if (selector === '.floor-pane:not(.global-floor-pane)') {
                return [pane1, pane2];
            }
            if (selector === '#floor-buttons-container button') {
                return [...header.children];
            }
            return queryAll(body, selector);
        },
        addEventListener() {},
    };

    global.window = {
        __MODE_FLOORPLAN_SHELL__: undefined,
        __MODE_FLOORPLAN_FLOOR_IMAGES__: undefined,
    };

    global.Image = class {
        constructor() {
            this.naturalWidth = 1152;
            this.naturalHeight = 864;
            this._src = '';
        }
        set src(value) {
            this._src = value;
            queueMicrotask(() => {
                if (typeof this.onload === 'function') {
                    this.onload();
                }
            });
        }
        get src() {
            return this._src;
        }
    };

    global.getComputedStyle = (el) => ({ display: el.style.display || 'block' });
    global.requestAnimationFrame = (cb) => setTimeout(() => cb(0), 0);
    global.ResizeObserver = class {
        observe() {}
        disconnect() {}
    };

    return { header, pane1, pane2 };
}

test('floorImageUrl stays stable until an intentional refresh', async () => {
    installDom();
    // Fresh import each time so revision map is clean for this process? Module is cached —
    // assert relative bump instead of absolute v=0 when re-run.
    const mod = await import('../src/Modules/floorManagement.js');
    const a = mod.floorImageUrl(3);
    const b = mod.floorImageUrl(3);
    assert.equal(a, b);
    assert.match(a, /\?v=\d+$/);

    const before = Number(a.match(/\?v=(\d+)$/)[1]);
    mod.bumpFloorImageRevision(3);
    const c = mod.floorImageUrl(3);
    assert.equal(Number(c.match(/\?v=(\d+)$/)[1]), before + 1);
});

test('setFloorBackground only attaches bitmaps on the visible pane', async () => {
    const { pane1, pane2 } = installDom();
    const mod = await import('../src/Modules/floorManagement.js');

    mod.setFloorBackground(1);
    mod.setFloorBackground(2);
    await new Promise((resolve) => setTimeout(resolve, 20));

    const stage1 = pane1.querySelector('.floor-stage');
    const stage2 = pane2.querySelector('.floor-stage');
    const backdrop1 = pane1.querySelector('.floor-backdrop');

    assert.ok(stage1.style.backgroundImage.includes('url('));
    assert.ok(backdrop1.style.backgroundImage.includes('url('));
    assert.equal(stage2.style.backgroundImage, 'none');
    assert.ok(stage2.dataset.floorImageUrl);
});

test('goToFloor restores media on the selected floor and clears the previous', async () => {
    const { header, pane1, pane2 } = installDom();
    const mod = await import('../src/Modules/floorManagement.js');

    for (const n of [1, 2]) {
        const button = createElement('button');
        button.dataset.floor = String(n);
        button.textContent = `Floor ${n}`;
        header.appendChild(button);
    }

    mod.setFloorBackground(1);
    mod.setFloorBackground(2);
    await new Promise((resolve) => setTimeout(resolve, 20));

    assert.equal(mod.goToFloor(2), true);
    await new Promise((resolve) => setTimeout(resolve, 20));

    assert.equal(pane1.style.display, 'none');
    assert.equal(pane2.style.display, 'block');
    assert.equal(pane1.querySelector('.floor-stage').style.backgroundImage, 'none');
    assert.ok(pane2.querySelector('.floor-stage').style.backgroundImage.includes('url('));
    assert.ok(pane2.querySelector('.floor-backdrop').style.backgroundImage.includes('url('));
});
