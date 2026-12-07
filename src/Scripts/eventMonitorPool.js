/**
 * One TCP 26 event monitor per configured NPU host (hosts[]).
 * Aggregates status for Connection UI; forwards events with source host.
 */
const { createEventMonitor } = require('./eventMonitor');
const { gatewayMessageEnvelope } = require('../Modules/gatewayMessage');

const STATE_RANK = {
    listening: 5,
    connecting: 4,
    reconnecting: 3,
    unavailable: 2,
    off: 1,
};

function cleanHost(value) {
    return String(value || '').trim();
}

function uniqueHosts(list) {
    const out = [];
    const seen = new Set();
    (Array.isArray(list) ? list : []).forEach((value) => {
        const host = cleanHost(value);
        if (!host || seen.has(host)) {
            return;
        }
        seen.add(host);
        out.push(host);
    });
    return out;
}

function aggregateStatus(byHost, preferredHost = '') {
    const hosts = Object.keys(byHost);
    if (!hosts.length) {
        return { state: 'off', host: '', message: '', byHost: {} };
    }
    let best = 'off';
    let message = '';
    let bestHost = '';
    hosts.forEach((host) => {
        const entry = byHost[host] || { state: 'off', message: '' };
        const state = entry.state || 'off';
        if ((STATE_RANK[state] || 0) > (STATE_RANK[best] || 0)) {
            best = state;
            message = entry.message || '';
            bestHost = host;
        }
    });
    const preferred = cleanHost(preferredHost);
    const host = (preferred && byHost[preferred] && byHost[preferred].state === best)
        ? preferred
        : (bestHost || preferred || hosts[0] || '');
    return {
        state: best,
        host,
        message,
        byHost: { ...byHost },
    };
}

function createEventMonitorPool({
    createMonitor = createEventMonitor,
    onEvent = () => {},
    onStatus = () => {},
    onTraffic = () => {},
    log = () => {},
    ...monitorOptions
} = {}) {
    const monitors = new Map();
    let wantedHosts = [];
    let shared = { username: '', password: '', tcpPort: undefined };
    let preferredHost = '';
    let lastStatus = { state: 'off', host: '', message: '', byHost: {} };

    function emitStatus() {
        const byHost = {};
        monitors.forEach((monitor, host) => {
            const status = monitor.getStatus();
            byHost[host] = {
                state: status.state || 'off',
                message: status.message || '',
                host,
            };
        });
        wantedHosts.forEach((host) => {
            if (!byHost[host]) {
                byHost[host] = { state: 'off', message: '', host };
            }
        });
        lastStatus = aggregateStatus(byHost, preferredHost);
        onStatus({ ...lastStatus });
    }

    function ensureMonitor(host) {
        if (monitors.has(host)) {
            return monitors.get(host);
        }
        const monitor = createMonitor({
            ...monitorOptions,
            onEvent: (message) => {
                onEvent(gatewayMessageEnvelope(message, host));
            },
            onStatus: () => {
                emitStatus();
            },
            onTraffic: (entry) => {
                onTraffic({
                    ...entry,
                    host,
                });
            },
            log: (line) => {
                log(typeof line === 'string' ? `[${host}] ${line}` : line);
            },
        });
        monitors.set(host, monitor);
        return monitor;
    }

    function start(next = {}) {
        const hosts = uniqueHosts(next.hosts && next.hosts.length ? next.hosts : [next.host]);
        preferredHost = cleanHost(next.primaryHost || next.host || hosts[0] || '');
        shared = {
            username: String(next.username || ''),
            password: String(next.password || ''),
            tcpPort: next.tcpPort,
        };
        wantedHosts = hosts.slice();

        const wanted = new Set(hosts);
        [...monitors.keys()].forEach((host) => {
            if (!wanted.has(host)) {
                const monitor = monitors.get(host);
                monitor.stop('host-removed');
                monitors.delete(host);
            }
        });

        if (!hosts.length) {
            emitStatus();
            return;
        }

        hosts.forEach((host) => {
            const monitor = ensureMonitor(host);
            monitor.start({
                host,
                username: shared.username,
                password: shared.password,
                tcpPort: shared.tcpPort,
            });
        });
        emitStatus();
    }

    function stop(reason = '') {
        wantedHosts = [];
        monitors.forEach((monitor) => {
            monitor.stop(reason);
        });
        monitors.clear();
        lastStatus = { state: 'off', host: preferredHost || '', message: reason || '', byHost: {} };
        onStatus({ ...lastStatus });
    }

    return {
        start,
        stop,
        getStatus: () => ({ ...lastStatus, byHost: { ...(lastStatus.byHost || {}) } }),
        _hosts: () => [...monitors.keys()],
        _size: () => monitors.size,
    };
}

module.exports = {
    createEventMonitorPool,
    aggregateStatus,
    uniqueHosts,
};
