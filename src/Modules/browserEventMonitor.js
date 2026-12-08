/**
 * Capacitor TCP 26 event monitor (beside HTTP control).
 * Mirrors Electron Scripts/eventMonitor.js lifecycle using ModeTcpSocket plugin.
 */

const TCP_PORT = 26;
const ENABLE_SCENE_EVENTS = '$EVTSCN,1;';
const ENABLE_OUTPUT_EVENTS = '$EVTOUT,1;';
const ENABLE_DISPLAY_EVENTS = '$EVTDIS,1;';
const ENABLE_CONTACT_EVENTS = '$EVTCIN,1;';
const READY_FALLBACK_MS = 1500;
const DEFAULT_KEEPALIVE_MS = 7 * 60 * 1000;
const DEFAULT_MAX_AGE_MS = 20 * 60 * 1000;
const DEFAULT_LIVENESS_MS = 20 * 60 * 1000;
const DEFAULT_BACKOFF_START_MS = 2000;
const DEFAULT_BACKOFF_CAP_MS = 60000;
const READ_TIMEOUT_SEC = 20;
const CONNECT_TIMEOUT_SEC = 5;

function getTcpPlugin() {
    const plugins = globalThis.Capacitor && globalThis.Capacitor.Plugins;
    return plugins && plugins.ModeTcpSocket ? plugins.ModeTcpSocket : null;
}

function splitMessages(text) {
    return String(text || '').match(/![^;]*;/g) || [];
}

function messageParts(message) {
    return message.replace(/;$/, '').slice(1).split(',');
}

function isLoginAck(message) {
    const [id, second] = messageParts(message).map((part) => part.toUpperCase());
    return id === 'USERERR' || (id === 'OK' && second === 'USER');
}

function loginCommand(username, password) {
    return `$USER,${username},${password};`;
}

function handleLoginReply(message) {
    const [, name, code] = messageParts(message);
    if (code === '0') {
        return { ok: true, user: name };
    }
    return { ok: false };
}

function validateSettings(settings) {
    const host = String(settings.host || '').trim();
    const username = String(settings.username || '');
    const password = String(settings.password || '');
    if (!host) {
        return 'IP address is required.';
    }
    if (!/^[A-Za-z0-9.-]+$/.test(host)) {
        return 'IP address may only contain letters, numbers, dots and hyphens.';
    }
    if (/[,;\r\n]/.test(username) || /[,;\r\n]/.test(password)) {
        return 'Username and password cannot contain commas, semicolons or line breaks.';
    }
    if (!username && password) {
        return 'A password needs a username.';
    }
    return null;
}

export function createBrowserEventMonitor({
    onEvent = () => {},
    onStatus = () => {},
    log = () => {},
    keepaliveMs = DEFAULT_KEEPALIVE_MS,
    maxAgeMs = DEFAULT_MAX_AGE_MS,
    livenessMs = DEFAULT_LIVENESS_MS,
    backoffStartMs = DEFAULT_BACKOFF_START_MS,
    backoffCapMs = DEFAULT_BACKOFF_CAP_MS,
    readyFallbackMs = READY_FALLBACK_MS,
} = {}) {
    let wanted = false;
    let settings = null;
    let clientId = null;
    let generation = 0;
    let reconnectTimer = null;
    let readyTimer = null;
    let keepAliveTimer = null;
    let maxAgeTimer = null;
    let livenessTimer = null;
    let readLoopActive = false;
    let backoffMs = backoffStartMs;
    let status = { state: 'off', host: '', message: '' };
    // Serialize ModeTcpSocket disconnect so reconnect never opens a second Raw IP
    // while the previous client is still closing (NPU has only 4 Raw IP slots).
    let disconnectChain = Promise.resolve();

    function setStatus(state, extra = {}) {
        status = {
            state,
            host: settings ? settings.host : status.host,
            message: '',
            ...extra,
        };
        onStatus({ ...status });
    }

    function clearTimers() {
        clearTimeout(reconnectTimer);
        clearTimeout(readyTimer);
        clearTimeout(maxAgeTimer);
        clearTimeout(livenessTimer);
        clearInterval(keepAliveTimer);
        reconnectTimer = null;
        readyTimer = null;
        maxAgeTimer = null;
        livenessTimer = null;
        keepAliveTimer = null;
    }

    async function destroyClient() {
        readLoopActive = false;
        const plugin = getTcpPlugin();
        const id = clientId;
        clientId = null;
        if (plugin && id != null) {
            try {
                await plugin.disconnect({ client: id });
            } catch {
                // ignore
            }
        }
    }

    function enqueueDestroy() {
        disconnectChain = disconnectChain.then(() => destroyClient(), () => destroyClient());
        return disconnectChain;
    }

    function bumpGeneration() {
        generation += 1;
        clearTimers();
        enqueueDestroy();
        return generation;
    }

    async function write(payload) {
        const plugin = getTcpPlugin();
        if (!plugin || clientId == null) {
            return false;
        }
        await plugin.send({ client: clientId, data: String(payload || '') });
        return true;
    }

    function noteRx() {
        if (!wanted || status.state !== 'listening') {
            return;
        }
        clearTimeout(livenessTimer);
        livenessTimer = setTimeout(() => {
            if (!wanted) {
                return;
            }
            log('TCP event monitor: no traffic — recycling');
            setStatus('reconnecting', { message: 'Live updates stalled; reconnecting…' });
            scheduleReconnect(true);
        }, livenessMs);
    }

    function armKeepaliveAndAge(current) {
        clearInterval(keepAliveTimer);
        clearTimeout(maxAgeTimer);
        keepAliveTimer = setInterval(() => {
            if (current !== generation || !wanted) {
                return;
            }
            write('$OK;').catch(() => {});
        }, keepaliveMs);

        maxAgeTimer = setTimeout(() => {
            if (current !== generation || !wanted) {
                return;
            }
            log('TCP event monitor: max age — recycling');
            setStatus('reconnecting', { message: 'Refreshing live event session…' });
            scheduleReconnect(true);
        }, maxAgeMs);

        noteRx();
    }

    function enableFilters() {
        write(`${ENABLE_SCENE_EVENTS}${ENABLE_OUTPUT_EVENTS}${ENABLE_DISPLAY_EVENTS}${ENABLE_CONTACT_EVENTS}`).catch(() => {});
    }

    function markListening(user) {
        backoffMs = backoffStartMs;
        setStatus('listening', { user: user || 'Public' });
        enableFilters();
        armKeepaliveAndAge(generation);
    }

    function scheduleReconnect(immediate = false) {
        const current = bumpGeneration();
        if (!wanted || !settings) {
            setStatus('off');
            return;
        }
        setStatus('reconnecting', { message: status.message || 'Reconnecting live events…' });
        const delay = immediate ? 0 : backoffMs;
        backoffMs = Math.min(backoffCapMs, Math.max(backoffStartMs, backoffMs * 2));
        reconnectTimer = setTimeout(() => {
            if (current !== generation || !wanted) {
                return;
            }
            openSocket();
        }, delay);
    }

    function handleMessage(message, current, state) {
        if (current !== generation) {
            return;
        }
        noteRx();
        const id = messageParts(message)[0].toUpperCase();
        if (id === 'GATRDY') {
            state.onReady();
            return;
        }
        if (id === 'USERERR') {
            const result = handleLoginReply(message);
            if (result.ok) {
                state.loggedIn = true;
                markListening(result.user);
            } else {
                wanted = false;
                bumpGeneration();
                setStatus('unavailable', { message: 'Live events login failed.' });
            }
            return;
        }
        if (isLoginAck(message)) {
            return;
        }
        if (!state.loggedIn && status.state !== 'listening') {
            return;
        }
        onEvent(message);
    }

    async function readLoop(current, state) {
        const plugin = getTcpPlugin();
        readLoopActive = true;
        let buffer = '';
        while (wanted && current === generation && readLoopActive && plugin && clientId != null) {
            try {
                const { result } = await plugin.read({
                    client: clientId,
                    expectLen: 4096,
                    timeout: READ_TIMEOUT_SEC,
                });
                if (current !== generation || !wanted) {
                    return;
                }
                if (!result) {
                    continue;
                }
                buffer += result;
                const lines = buffer.split(/\r?\n/);
                buffer = lines.pop();
                lines.forEach((line) => {
                    splitMessages(line).forEach((message) => handleMessage(message, current, state));
                });
                if (/![^;]*;$/.test(buffer)) {
                    splitMessages(buffer).forEach((message) => handleMessage(message, current, state));
                    buffer = '';
                }
            } catch (error) {
                if (current !== generation || !wanted) {
                    return;
                }
                const message = error && error.message ? error.message : String(error || 'TCP read failed');
                log(`TCP event monitor error: ${message}`);
                setStatus('reconnecting', { message });
                scheduleReconnect(false);
                return;
            }
        }
    }

    async function openSocket() {
        const plugin = getTcpPlugin();
        if (!plugin) {
            wanted = false;
            setStatus('unavailable', {
                message: 'Live TCP events need the Android ModeTcpSocket plugin.',
                host: settings ? settings.host : '',
            });
            return;
        }

        // Await prior disconnect before connect — avoids stacking Raw IP sessions.
        const current = bumpGeneration();
        await disconnectChain;
        if (current !== generation || !wanted) {
            return;
        }

        const cfg = settings;
        const state = {
            ready: false,
            loggedIn: false,
            onReady() {
                if (state.ready || current !== generation) {
                    return;
                }
                state.ready = true;
                clearTimeout(readyTimer);
                if (cfg.username) {
                    write(loginCommand(cfg.username, cfg.password)).catch(() => {});
                } else {
                    state.loggedIn = true;
                    markListening('Public');
                }
            },
        };

        setStatus('connecting');
        try {
            const { client } = await plugin.connect({
                ipAddress: cfg.host,
                port: cfg.tcpPort || TCP_PORT,
                timeout: CONNECT_TIMEOUT_SEC,
            });
            if (current !== generation || !wanted) {
                try {
                    await plugin.disconnect({ client });
                } catch {
                    // ignore
                }
                return;
            }
            clientId = client;
            log(`TCP event monitor connected to ${cfg.host}:${cfg.tcpPort || TCP_PORT}`);
            readyTimer = setTimeout(() => state.onReady(), readyFallbackMs);
            readLoop(current, state);
        } catch (error) {
            if (current !== generation || !wanted) {
                return;
            }
            const message = error && error.message ? error.message : String(error || 'TCP connect failed');
            log(`TCP event monitor error: ${message}`);
            setStatus('reconnecting', { message });
            scheduleReconnect(false);
        }
    }

    function start(next) {
        const host = String(next.host || '').trim();
        const username = String(next.username || '');
        const password = String(next.password || '');
        const problem = validateSettings({ host, username, password });
        if (problem) {
            wanted = false;
            bumpGeneration();
            setStatus('unavailable', { message: problem, host });
            return;
        }

        const samePeer =
            wanted
            && settings
            && settings.host === host
            && settings.username === username
            && settings.password === password
            && (settings.tcpPort || TCP_PORT) === (next.tcpPort || TCP_PORT)
            && (status.state === 'listening' || status.state === 'connecting' || status.state === 'reconnecting');

        settings = {
            host,
            username,
            password,
            tcpPort: next.tcpPort,
        };
        wanted = true;

        if (samePeer) {
            return;
        }

        backoffMs = backoffStartMs;
        openSocket();
    }

    function stop(reason = '') {
        wanted = false;
        bumpGeneration();
        setStatus('off', { message: reason || '', host: settings ? settings.host : '' });
    }

    return {
        start,
        stop,
        getStatus: () => ({ ...status }),
        _isWanted: () => wanted,
        _constants: {
            ENABLE_SCENE_EVENTS,
            ENABLE_OUTPUT_EVENTS,
            ENABLE_DISPLAY_EVENTS,
            ENABLE_CONTACT_EVENTS,
        },
    };
}

export {
    TCP_PORT,
    ENABLE_SCENE_EVENTS,
    ENABLE_OUTPUT_EVENTS,
    ENABLE_DISPLAY_EVENTS,
    ENABLE_CONTACT_EVENTS,
};
