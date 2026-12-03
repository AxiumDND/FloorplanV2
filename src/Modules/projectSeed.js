/**
 * Shared demo / blank project seed for Electron settingsStore and Capacitor adapter.
 *
 * Why UMD: Electron main is CommonJS (`require`); Capacitor/renderer is ESM without a
 * bundler. This file `module.exports` for Node and also sets
 * `globalThis.ModeFloorplanProjectSeed` for `import './projectSeed.js'` side-effect use.
 *
 * Edit overlays here only — do not re-copy lights/scenes/pages/plates into the adapter.
 */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
    }
    root.ModeFloorplanProjectSeed = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const MAX_FLOORS = 6;

    /** Lab defaults used by demo mode (and temporary Connection placeholders). */
    const LAB_CONNECTION = Object.freeze({
        type: 'http',
        host: '10.2.5.103',
        hosts: Object.freeze(['10.2.5.103']),
        username: 'test',
        password: 'test',
    });

    function clone(value) {
        return JSON.parse(JSON.stringify(value));
    }

    function defaultFloorNames() {
        return Array.from({ length: MAX_FLOORS }, (_, index) => `Floor ${index + 1}`);
    }

    function demoFloorNames() {
        const names = defaultFloorNames();
        names[0] = 'Ground floor';
        names[1] = 'First floor';
        return names;
    }

    function blankConnection() {
        return {
            type: 'http',
            host: '',
            hosts: [],
            username: '',
            password: null,
        };
    }

    function labConnectionForStore() {
        return {
            type: LAB_CONNECTION.type,
            host: LAB_CONNECTION.host,
            hosts: LAB_CONNECTION.hosts.slice(),
            username: LAB_CONNECTION.username,
            // Electron encrypts via safeStorage after reset; Capacitor keeps plaintext in memory.
            password: null,
        };
    }

    function labConnectionForCapacitor() {
        return {
            type: LAB_CONNECTION.type,
            host: LAB_CONNECTION.host,
            hosts: LAB_CONNECTION.hosts.slice(),
            username: LAB_CONNECTION.username,
            password: LAB_CONNECTION.password,
        };
    }

    function demoOverlays() {
        return {
            lights: [
                // Ground — % of floor image stage; inset from walls and clear of centered labels.
                { id: 1, floor: 1, x: 20, y: 18, name: 'Kitchen downlights', module: '001', channel: '001', deviceId: '12', icon: 'downlight' },
                { id: 2, floor: 1, x: 36, y: 18, name: 'Kitchen undercabinet', module: '001', channel: '002', deviceId: '12', icon: 'led-strip', circuit: 'rgb' },
                { id: 3, floor: 1, x: 56, y: 17, name: 'Dining pendant', module: '001', channel: '003', deviceId: '12', icon: 'pendant' },
                { id: 4, floor: 1, x: 56, y: 36, name: 'Dining coffer', module: '001', channel: '004', deviceId: '12', icon: 'coffer' },
                { id: 5, floor: 1, x: 20, y: 50, name: 'Living downlights', module: '001', channel: '005', deviceId: '12', icon: 'downlight' },
                { id: 6, floor: 1, x: 18, y: 74, name: 'Living wall wash', module: '001', channel: '006', deviceId: '12', icon: 'wall-wash' },
                // Hall lights on free corridor floor (clear of wall stubs) left of the HALL scene stack.
                { id: 7, floor: 1, x: 49, y: 50, name: 'Hall downlights', module: '001', channel: '007', deviceId: '12', icon: 'downlight' },
                { id: 8, floor: 1, x: 50, y: 68, name: 'Hall pendant', module: '001', channel: '008', deviceId: '12', icon: 'pendant' },
                { id: 9, floor: 1, x: 75, y: 16, name: 'Utility downlight', module: '001', channel: '009', deviceId: '12', icon: 'downlight' },
                { id: 10, floor: 1, x: 84, y: 24, name: 'Utility task light', module: '001', channel: '010', deviceId: '12', icon: 'lamp' },
                // First floor
                { id: 11, floor: 2, x: 20, y: 20, name: 'Master downlights', module: '002', channel: '001', deviceId: '12', icon: 'downlight' },
                // Free floor inset from the left wardrobe/wall line (was sitting on that wall).
                { id: 12, floor: 2, x: 22, y: 44, name: 'Master bedside', module: '002', channel: '002', deviceId: '12', icon: 'lamp' },
                // DIN-INT Extra DMX zone — RGBW so the hover wheel drives real colour, not yellow dimming.
                // Own MBus address (003) so demo Info modules stay one-device-per-address.
                // Nudge west so MASTER Day/Evening can sit in lower-centre floor clear of the coffer.
                { id: 21, floor: 2, x: 32, y: 28, name: 'Master coffer', module: '003', channel: 'dmx1', deviceId: '15', icon: 'coffer', circuit: 'rgbw' },
                // DBM tuneable white — one channel wires brightness + TW colour sides.
                { id: 22, floor: 2, x: 36, y: 18, name: 'Master ambient TW', module: '004', channel: '001', deviceId: '18', icon: 'led-strip', circuit: 'tw' },
                { id: 13, floor: 2, x: 56, y: 16, name: 'Bath downlight', module: '002', channel: '003', deviceId: '12', icon: 'downlight' },
                // Keep clear of the bath east wall / landing doorway.
                { id: 14, floor: 2, x: 52, y: 28, name: 'Bath mirror', module: '002', channel: '004', deviceId: '12', icon: 'bulb' },
                { id: 15, floor: 2, x: 72, y: 18, name: 'Bedroom 2 downlights', module: '002', channel: '005', deviceId: '12', icon: 'downlight' },
                { id: 16, floor: 2, x: 82, y: 20, name: 'Bedroom 2 wall light', module: '002', channel: '006', deviceId: '12', icon: 'wall-wash' },
                { id: 17, floor: 2, x: 20, y: 58, name: 'Bedroom 3 downlights', module: '002', channel: '007', deviceId: '12', icon: 'downlight' },
                { id: 18, floor: 2, x: 22, y: 74, name: 'Bedroom 3 wall light', module: '002', channel: '008', deviceId: '12', icon: 'wall-wash' },
                // Landing open floor south of the bathroom wall (y≈40) and west of the stair shaft (x≈73).
                { id: 19, floor: 2, x: 48, y: 45, name: 'Landing downlights', module: '002', channel: '009', deviceId: '12', icon: 'downlight' },
                { id: 20, floor: 2, x: 70, y: 58, name: 'Landing wall wash', module: '002', channel: '010', deviceId: '12', icon: 'wall-wash' },
            ],
            scenes: [
                // Hall / landing / master stacks — area boxes add a label above the top button,
                // so keep ~8–10% clear of nearby lights/plates and printed room labels.
                { id: 1, floor: 1, x: 60, y: 46, name: 'Evening', area: '4', scene: '42' },
                { id: 2, floor: 1, x: 60, y: 62, name: 'Off', area: '4', scene: '44' },
                { id: 3, floor: 1, x: 60, y: 54, name: 'Day', area: '4', scene: '41' },
                { id: 4, floor: 2, x: 60, y: 48, name: 'Night', area: '10', scene: '103' },
                { id: 5, floor: 2, x: 60, y: 56, name: 'Off', area: '10', scene: '104' },
                { id: 6, floor: 2, x: 32, y: 40, name: 'Day', area: '6', scene: '61' },
                { id: 7, floor: 2, x: 32, y: 48, name: 'Evening', area: '6', scene: '62' },
            ],
            pages: [
                { id: 1, floor: 1, x: 76, y: 74, name: 'First floor', target: '2' },
                { id: 2, floor: 2, x: 78, y: 76, name: 'Ground floor', target: '1' },
            ],
            plates: [
                { id: 1, floor: 1, x: 34, y: 28, name: 'Kitchen plate', address: '012', deviceId: '2', area: '1', layout: '2' },
                { id: 2, floor: 1, x: 42, y: 72, name: 'Hall plate', address: '010', deviceId: '2', area: '4', layout: '5' },
                { id: 3, floor: 2, x: 12, y: 36, name: 'Master bedside', address: '011', deviceId: '2', area: '6', layout: '7' },
                { id: 4, floor: 2, x: 48, y: 70, name: 'Landing plate', address: '013', deviceId: '2', area: '10', layout: '10' },
            ],
        };
    }

    /**
     * Bundled demo house. `passwordMode`:
     * - `store` (default): password null (Electron encrypts via applyDefaultConnection)
     * - `capacitor`: plaintext lab password in memory
     */
    function createDemoProjectState({ schemaVersion = 1, passwordMode = 'store' } = {}) {
        const overlays = demoOverlays();
        return {
            version: schemaVersion,
            connection: passwordMode === 'capacitor' ? labConnectionForCapacitor() : labConnectionForStore(),
            legacyPasswordPending: false,
            floors: { count: 2, names: demoFloorNames(), globalEnabled: true },
            lights: clone(overlays.lights),
            scenes: clone(overlays.scenes),
            pages: clone(overlays.pages),
            plates: clone(overlays.plates),
        };
    }

    /**
     * Fresh New / untitled project: one empty floor, blank NPU credentials.
     * Capacitor may coerce password null → '' for in-memory string fields.
     */
    function createBlankProjectState({ schemaVersion = 1 } = {}) {
        return {
            version: schemaVersion,
            connection: blankConnection(),
            legacyPasswordPending: false,
            floors: { count: 1, names: defaultFloorNames(), globalEnabled: true },
            lights: [],
            scenes: [],
            pages: [],
            plates: [],
        };
    }

    return {
        MAX_FLOORS,
        LAB_CONNECTION,
        clone,
        defaultFloorNames,
        demoFloorNames,
        blankConnection,
        createDemoProjectState,
        createBlankProjectState,
    };
}));
