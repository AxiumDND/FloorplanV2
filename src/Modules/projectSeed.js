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
                // Ground — % of floor image stage; matched to Mode Floorplan v1.32.1 DEMO MODE screenshots.
                { id: 1, floor: 1, x: 20, y: 18, name: 'Kitchen downlights', module: '001', channel: '001', deviceId: '12', icon: 'downlight' },
                { id: 2, floor: 1, x: 36, y: 18, name: 'Kitchen undercabinet', module: '001', channel: '002', deviceId: '12', icon: 'led-strip', circuit: 'rgb' },
                { id: 3, floor: 1, x: 56, y: 21, name: 'Dining pendant', module: '001', channel: '003', deviceId: '12', icon: 'pendant' },
                { id: 4, floor: 1, x: 56, y: 36, name: 'Dining coffer', module: '001', channel: '004', deviceId: '12', icon: 'coffer' },
                // Living downlights sit mid-room above the label (not NW).
                { id: 5, floor: 1, x: 27, y: 52, name: 'Living downlights', module: '001', channel: '005', deviceId: '12', icon: 'downlight' },
                { id: 6, floor: 1, x: 14, y: 76, name: 'Living wall wash', module: '001', channel: '006', deviceId: '12', icon: 'wall-wash' },
                // Hall lights stacked left of the HALL scene box.
                { id: 7, floor: 1, x: 50, y: 50, name: 'Hall downlights', module: '001', channel: '007', deviceId: '12', icon: 'downlight' },
                // Slightly above Hall plate so the plate can sit clear of the bottom wall.
                { id: 8, floor: 1, x: 51, y: 59, name: 'Hall pendant', module: '001', channel: '008', deviceId: '12', icon: 'pendant' },
                { id: 9, floor: 1, x: 75, y: 14, name: 'Utility downlight', module: '001', channel: '009', deviceId: '12', icon: 'downlight' },
                { id: 10, floor: 1, x: 84, y: 24, name: 'Utility task light', module: '001', channel: '010', deviceId: '12', icon: 'lamp' },
                // First floor — Master lights left of MASTER stack; TW/coffer stacked to its right.
                { id: 11, floor: 2, x: 19, y: 18, name: 'Master downlights', module: '002', channel: '001', deviceId: '12', icon: 'downlight' },
                { id: 12, floor: 2, x: 22, y: 44, name: 'Master bedside', module: '002', channel: '002', deviceId: '12', icon: 'lamp' },
                // DIN-INT Extra DMX zone — RGBW so the hover wheel drives real colour, not yellow dimming.
                // Own MBus address (003) so demo Info modules stay one-device-per-address.
                { id: 21, floor: 2, x: 38, y: 26, name: 'Master coffer', module: '003', channel: 'dmx1', deviceId: '15', icon: 'coffer', circuit: 'rgbw' },
                // DBM tuneable white — one channel wires brightness + TW colour sides.
                { id: 22, floor: 2, x: 38, y: 17, name: 'Master ambient TW', module: '004', channel: '001', deviceId: '18', icon: 'led-strip', circuit: 'tw' },
                { id: 13, floor: 2, x: 56, y: 16, name: 'Bath downlight', module: '002', channel: '003', deviceId: '12', icon: 'downlight' },
                { id: 14, floor: 2, x: 52, y: 28, name: 'Bath mirror', module: '002', channel: '004', deviceId: '12', icon: 'bulb' },
                { id: 15, floor: 2, x: 72, y: 18, name: 'Bedroom 2 downlights', module: '002', channel: '005', deviceId: '12', icon: 'downlight' },
                { id: 16, floor: 2, x: 82, y: 20, name: 'Bedroom 2 wall light', module: '002', channel: '006', deviceId: '12', icon: 'wall-wash' },
                { id: 17, floor: 2, x: 20, y: 58, name: 'Bedroom 3 downlights', module: '002', channel: '007', deviceId: '12', icon: 'downlight' },
                { id: 18, floor: 2, x: 22, y: 74, name: 'Bedroom 3 wall light', module: '002', channel: '008', deviceId: '12', icon: 'wall-wash' },
                // Landing open floor west of stairs; wall wash near stair shaft.
                { id: 19, floor: 2, x: 48, y: 45, name: 'Landing downlights', module: '002', channel: '009', deviceId: '12', icon: 'downlight' },
                { id: 20, floor: 2, x: 67, y: 58, name: 'Landing wall wash', module: '002', channel: '010', deviceId: '12', icon: 'wall-wash' },
            ],
            scenes: [
                // Hall / Landing / Master stacks — matched to v1.32.1 screenshots (8% stack pitch).
                { id: 1, floor: 1, x: 57, y: 56, name: 'Evening', area: '4', scene: '42' },
                { id: 2, floor: 1, x: 57, y: 72, name: 'Off', area: '4', scene: '44' },
                { id: 3, floor: 1, x: 57, y: 64, name: 'Day', area: '4', scene: '41' },
                { id: 4, floor: 2, x: 56, y: 47, name: 'Night', area: '10', scene: '103' },
                { id: 5, floor: 2, x: 56, y: 55, name: 'Off', area: '10', scene: '104' },
                // MASTER sits under the bedroom window, left of TW/coffer.
                { id: 6, floor: 2, x: 26, y: 18, name: 'Day', area: '6', scene: '61' },
                { id: 7, floor: 2, x: 26, y: 26, name: 'Evening', area: '6', scene: '62' },
            ],
            pages: [
                { id: 1, floor: 1, x: 88, y: 76, name: 'First floor', target: '2' },
                { id: 2, floor: 2, x: 88, y: 76, name: 'Ground floor', target: '1' },
            ],
            // No demo Scenes button seed for now — users add via Edit → Add Scenes.
            areaScenes: [],
            plates: [
                // Plates must not intersect dark wall strokes — sit fully on room floor beside the wall.
                // Kitchen: further inset from left exterior wall.
                { id: 1, floor: 1, x: 20, y: 35, name: 'Kitchen plate', address: '012', deviceId: '2', area: '1', layout: '2' },
                // Hall: by living doorway, raised clear of entrance bottom wall (pendant nudged up).
                { id: 2, floor: 1, x: 50, y: 66, name: 'Hall plate', address: '010', deviceId: '2', area: '4', layout: '5' },
                // Master: further left of doorway wall into bedroom.
                { id: 3, floor: 2, x: 36, y: 38, name: 'Master bedside', address: '011', deviceId: '2', area: '6', layout: '7' },
                // Landing: further into landing from Bedroom 3 doorway wall.
                { id: 4, floor: 2, x: 52, y: 63, name: 'Landing plate', address: '013', deviceId: '2', area: '10', layout: '10' },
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
            areaScenes: clone(overlays.areaScenes || []),
            plates: clone(overlays.plates),
            sensors: clone(overlays.sensors || []),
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
            areaScenes: [],
            plates: [],
            sensors: [],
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
