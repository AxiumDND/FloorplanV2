/**
 * Shared .modefloorplan helpers (password scrub + constants).
 * Loadable from Node (require) and from ESM (side-effect import → globalThis).
 */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
    }
    root.ModeFloorplanProjectPackage = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const PROJECT_EXTENSION = '.modefloorplan';
    const SETTINGS_ENTRY = 'settings.json';

    /** Packaged projects keep IPs + username, but never machine-bound passwords. */
    function exportableSettings(raw) {
        const settings = JSON.parse(JSON.stringify(raw || {}));
        if (!settings.connection || typeof settings.connection !== 'object') {
            settings.connection = { type: 'http', host: '', hosts: [], username: '', password: null };
        } else {
            const connection = settings.connection;
            const hosts = Array.isArray(connection.hosts)
                ? connection.hosts.map((host) => String(host || '').trim()).filter(Boolean)
                : [];
            const host = String(connection.host || '').trim();
            if (host && !hosts.includes(host)) {
                hosts.unshift(host);
            }
            connection.hosts = hosts;
            connection.host = host || hosts[0] || '';
            connection.password = null;
        }
        settings.legacyPasswordPending = false;
        return settings;
    }

    function isProjectFileName(fileName) {
        return typeof fileName === 'string' && fileName.toLowerCase().endsWith(PROJECT_EXTENSION);
    }

    return {
        PROJECT_EXTENSION,
        SETTINGS_ENTRY,
        exportableSettings,
        isProjectFileName,
    };
}));
