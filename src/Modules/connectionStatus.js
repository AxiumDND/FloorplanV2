import { getCachedNpuConnection } from './settingsManagement.js';
import { hasHostApi, hostApi } from './hostApi.js';

/** @type {Map<string, { state: string, title: string }>} */
const hostUiState = new Map();
let lastStatus = { state: 'disconnected', type: 'http', host: '', user: '', message: 'Not connected' };
let probeToken = 0;
let probeTimer = null;

const PROBE_INTERVAL_MS = 45000;

function normalizeState(state) {
    return ['connected', 'connecting', 'login-failed', 'error'].includes(state)
        ? state
        : 'disconnected';
}

export function describeConnectionStatus(status) {
    const type = status.type === 'tcp' ? 'TCP' : 'HTTP';
    const target = status.host ? ` ${status.host}` : '';
    switch (status.state) {
        case 'connected':
            return `Connected (${type}${target}) as ${status.user || 'Public'}`;
        case 'connecting':
            return `Connecting (${type}${target})...`;
        case 'login-failed':
            return status.message || 'Login failed.';
        case 'error':
            return `Connection problem: ${status.message || 'unknown error'}`;
        default:
            return status.message || 'Not connected';
    }
}

/** Hosts to show as header dots: one when ≤1 configured, else every configured IP. */
export function listHeaderStatusHosts(connection = getCachedNpuConnection()) {
    const hosts = Array.isArray(connection.hosts)
        ? connection.hosts.map((value) => String(value || '').trim()).filter(Boolean)
        : [];
    const primary = String(connection.host || '').trim();
    if (hosts.length > 1) {
        return hosts;
    }
    if (hosts.length === 1) {
        return hosts;
    }
    return primary ? [primary] : [''];
}

function isDemoMode() {
    return typeof document !== 'undefined' && document.body?.dataset?.demoMode === 'true';
}

function setHostUiState(host, state, title) {
    hostUiState.set(String(host || ''), {
        state: normalizeState(state),
        title: title || 'Not connected',
    });
}

function renderConnectionIndicators() {
    const container = document.getElementById('connection-indicators');
    if (!container) {
        return;
    }
    const hosts = listHeaderStatusHosts();
    container.replaceChildren();
    hosts.forEach((host) => {
        const known = hostUiState.get(host);
        const state = known ? known.state : 'disconnected';
        const title = known
            ? known.title
            : (host ? `${host}: Not connected` : 'Not connected');
        const dot = document.createElement('span');
        dot.className = `connection-indicator state-${state}`;
        dot.dataset.host = host;
        dot.title = title;
        dot.setAttribute('role', 'img');
        dot.setAttribute('aria-label', title);
        container.appendChild(dot);
    });
}

function stopAltHostProbes() {
    probeToken += 1;
    if (probeTimer) {
        clearInterval(probeTimer);
        probeTimer = null;
    }
}

async function probeAltHost(host, token) {
    if (!host || !hasHostApi() || isDemoMode()) {
        return;
    }
    setHostUiState(host, 'connecting', `${host}: Checking…`);
    renderConnectionIndicators();
    try {
        const result = await hostApi.fetchNpuInfoNames({ host });
        if (token !== probeToken) {
            return;
        }
        if (result && result.success !== false) {
            setHostUiState(host, 'connected', `Connected (HTTP ${host})`);
        } else {
            const message = (result && result.error) || 'No response';
            setHostUiState(host, 'error', `${host}: ${message}`);
        }
    } catch (error) {
        if (token !== probeToken) {
            return;
        }
        setHostUiState(host, 'error', `${host}: ${error.message || 'No response'}`);
    }
    renderConnectionIndicators();
}

function scheduleAltHostProbes() {
    if (isDemoMode()) {
        stopAltHostProbes();
        return;
    }
    const hosts = listHeaderStatusHosts();
    const primary = String(lastStatus.host || getCachedNpuConnection().host || '').trim();
    if (hosts.length <= 1 || normalizeState(lastStatus.state) !== 'connected') {
        stopAltHostProbes();
        return;
    }

    const token = ++probeToken;
    const alts = hosts.filter((host) => host && host !== primary);
    alts.forEach((host) => {
        probeAltHost(host, token);
    });

    if (probeTimer) {
        clearInterval(probeTimer);
    }
    probeTimer = setInterval(() => {
        if (token !== probeToken) {
            return;
        }
        alts.forEach((host) => {
            probeAltHost(host, probeToken);
        });
    }, PROBE_INTERVAL_MS);
}

/**
 * Rebuild dots from cached connection.hosts (after Open / Connection save).
 * Keeps last known per-host colours when the IP list still matches.
 */
export function syncConnectionIndicatorsFromHosts() {
    const hosts = listHeaderStatusHosts();
    const keep = new Set(hosts);
    for (const key of [...hostUiState.keys()]) {
        if (!keep.has(key)) {
            hostUiState.delete(key);
        }
    }
    hosts.forEach((host) => {
        if (!hostUiState.has(host)) {
            setHostUiState(
                host,
                host && host === String(lastStatus.host || '').trim()
                    ? lastStatus.state
                    : 'disconnected',
                host && host === String(lastStatus.host || '').trim()
                    ? describeConnectionStatus(lastStatus)
                    : (host ? `${host}: Not connected` : 'Not connected')
            );
        }
    });
    renderConnectionIndicators();
    if (normalizeState(lastStatus.state) === 'connected' && hosts.length > 1) {
        scheduleAltHostProbes();
    } else {
        stopAltHostProbes();
    }
}

export function showConnectionStatus(status = {}) {
    const text = describeConnectionStatus(status);
    const state = normalizeState(status.state);
    lastStatus = { ...status, state };

    for (const id of ['connection-status-text', 'connection-modal-status-text']) {
        const label = document.getElementById(id);
        if (label) {
            label.textContent = text;
            label.dataset.state = state;
        }
    }

    const hosts = listHeaderStatusHosts();
    const primary = String(status.host || getCachedNpuConnection().host || '').trim();

    if (hosts.length <= 1) {
        const only = hosts[0] || '';
        setHostUiState(only, state, text);
        stopAltHostProbes();
    } else {
        const target = primary && hosts.includes(primary) ? primary : hosts[0];
        setHostUiState(target, state, text);
        hosts.forEach((host) => {
            if (host === target) {
                return;
            }
            if (!hostUiState.has(host)) {
                setHostUiState(host, 'disconnected', `${host}: Not connected`);
            }
            if (state !== 'connected') {
                // Primary down — don't claim alts are still up.
                setHostUiState(host, state === 'connecting' ? 'connecting' : 'disconnected',
                    state === 'connecting' ? `${host}: Waiting for primary…` : `${host}: Not connected`);
            }
        });
        if (state === 'connected') {
            scheduleAltHostProbes();
            applyLiveEventsByHost(status);
        } else {
            stopAltHostProbes();
        }
    }

    renderConnectionIndicators();
}

/**
 * Fold per-host TCP 26 monitor status into header dots (multi-NPU).
 * Listening → connected (live events); reconnecting → connecting;
 * unavailable → error. Does not override a healthier HTTP probe colour
 * with a weaker TCP state except unavailable.
 */
export function applyLiveEventsByHost(status = {}) {
    const byHost = status.liveEventsByHost;
    if (!byHost || typeof byHost !== 'object') {
        return;
    }
    Object.keys(byHost).forEach((host) => {
        if (!host) {
            return;
        }
        const entry = byHost[host] || {};
        const live = String(entry.state || 'off');
        const message = entry.message || '';
        if (live === 'listening') {
            setHostUiState(host, 'connected', `${host}: Live events`);
            return;
        }
        if (live === 'unavailable') {
            setHostUiState(host, 'error', `${host}: ${message || 'Live events unavailable'}`);
            return;
        }
        if (live === 'connecting' || live === 'reconnecting') {
            const known = hostUiState.get(host);
            if (!known || known.state !== 'connected') {
                setHostUiState(
                    host,
                    'connecting',
                    `${host}: Live events ${live}…`
                );
            }
        }
    });
    renderConnectionIndicators();
}
