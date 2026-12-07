/**
 * Multi-NPU host binding helpers for lights, scenes, and wall plates.
 *
 * Binding is the NPU IP string matching `connection.hosts[]`. Empty / missing
 * means “use the primary” (`connection.host`). Host picker UI is shown only
 * when more than one host is configured.
 *
 * UMD: Electron main `require`s this; renderer ESM imports side-effect and
 * reads `globalThis.ModeFloorplanNpuHostBinding`.
 */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
    }
    root.ModeFloorplanNpuHostBinding = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const MAX_HOST = 100;

    function cleanHost(value) {
        return String(value ?? '')
            // eslint-disable-next-line no-control-regex
            .replace(/[\u0000-\u001f\u007f]/g, '')
            .trim()
            .slice(0, MAX_HOST);
    }

    /** Persistable object host: empty string = inherit primary. */
    function normalizeObjectHost(value) {
        return cleanHost(value);
    }

    function configuredHosts(connection = {}) {
        const list = [];
        const seen = new Set();
        const push = (value) => {
            const host = cleanHost(value);
            if (!host || seen.has(host)) {
                return;
            }
            seen.add(host);
            list.push(host);
        };
        if (Array.isArray(connection.hosts)) {
            connection.hosts.forEach(push);
        }
        push(connection.host);
        return list;
    }

    function primaryHost(connection = {}) {
        const hosts = configuredHosts(connection);
        const requested = cleanHost(connection.host);
        if (requested && hosts.includes(requested)) {
            return requested;
        }
        return hosts[0] || '';
    }

    /** True only when the project connection lists more than one NPU. */
    function shouldShowHostPicker(hostsOrConnection) {
        if (Array.isArray(hostsOrConnection)) {
            return hostsOrConnection.map(cleanHost).filter(Boolean).length > 1;
        }
        return configuredHosts(hostsOrConnection || {}).length > 1;
    }

    /**
     * Resolve the NPU IP a command / Info call should use.
     * Missing binding → primary. Unknown binding still returned (connect-on-demand).
     */
    function resolveObjectHost(binding, connection = {}) {
        const bound = normalizeObjectHost(binding);
        const primary = primaryHost(connection);
        return bound || primary;
    }

    /**
     * True when a plan object should consume a gateway report from `eventHost`.
     * Untagged events (legacy primary HTTP) are treated as the primary host.
     */
    function objectHostMatchesEvent(binding, eventHost, connection = {}) {
        const source = cleanHost(eventHost) || primaryHost(connection);
        const objectHost = resolveObjectHost(binding, connection);
        if (!source || !objectHost) {
            return true;
        }
        return objectHost === source;
    }

    /**
     * Default host for newly created plan objects.
     * Single-NPU / blank: empty (inherit). Multi-NPU: primary IP.
     */
    function defaultHostForNewObject(connection = {}) {
        const hosts = configuredHosts(connection);
        if (hosts.length <= 1) {
            return '';
        }
        return primaryHost(connection);
    }

    return {
        cleanHost,
        normalizeObjectHost,
        configuredHosts,
        primaryHost,
        shouldShowHostPicker,
        resolveObjectHost,
        objectHostMatchesEvent,
        defaultHostForNewObject,
    };
}));
