const net = require('net');
const {
    TCP_PORT,
    validateSettings,
    redactCredentials,
    splitMessages,
    messageParts,
    loginCommand,
    isLoginAck,
    closeTcpSocket,
} = require('./gatewayConnection');

// Short-lived TCP 26 session for gateway events only. Control stays on HTTP.
// Lifecycle: open when live monitoring is wanted → login → enable filters → listen →
// soft keepalive + hard max-age recycle + backoff reconnect. Never used in demo.

const ENABLE_SCENE_EVENTS = '$EVTSCN,1;';
const ENABLE_OUTPUT_EVENTS = '$EVTOUT,1;';
const ENABLE_DISPLAY_EVENTS = '$EVTDIS,1;';
const ENABLE_CONTACT_EVENTS = '$EVTCIN,1;';
const READY_FALLBACK_MS = 1500;
const CONNECT_TIMEOUT_MS = 5000;
const DEFAULT_KEEPALIVE_MS = 7 * 60 * 1000;
const DEFAULT_MAX_AGE_MS = 20 * 60 * 1000;
const DEFAULT_LIVENESS_MS = 20 * 60 * 1000;
const DEFAULT_BACKOFF_START_MS = 2000;
const DEFAULT_BACKOFF_CAP_MS = 60000;

function handleLoginReply(message) {
    const [, name, code] = messageParts(message);
    if (code === '0') {
        return { ok: true, user: name };
    }
    return { ok: false };
}

function createEventMonitor({
    onEvent = () => {},
    onStatus = () => {},
    onTraffic = () => {},
    log = () => {},
    keepaliveMs = DEFAULT_KEEPALIVE_MS,
    maxAgeMs = DEFAULT_MAX_AGE_MS,
    livenessMs = DEFAULT_LIVENESS_MS,
    backoffStartMs = DEFAULT_BACKOFF_START_MS,
    backoffCapMs = DEFAULT_BACKOFF_CAP_MS,
    connectTimeoutMs = CONNECT_TIMEOUT_MS,
    readyFallbackMs = READY_FALLBACK_MS,
} = {}) {
    let wanted = false;
    let settings = null;
    let socket = null;
    let generation = 0;
    let reconnectTimer = null;
    let readyTimer = null;
    let keepAliveTimer = null;
    let maxAgeTimer = null;
    let livenessTimer = null;
    let backoffMs = backoffStartMs;
    let status = { state: 'off', host: '', message: '' };

    function emitTraffic(direction, text) {
        onTraffic({
            direction,
            transport: 'tcp-events',
            text: redactCredentials(text),
            at: Date.now(),
        });
    }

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

    function destroySocket() {
        if (!socket) {
            return;
        }
        const closing = socket;
        socket = null;
        closeTcpSocket(closing);
    }

    function bumpGeneration() {
        generation += 1;
        clearTimers();
        destroySocket();
        return generation;
    }

    function write(payload) {
        if (!socket || !socket.writable) {
            return false;
        }
        emitTraffic('tx', payload);
        socket.write(payload);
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
        if (livenessTimer.unref) {
            livenessTimer.unref();
        }
    }

    function armKeepaliveAndAge(current) {
        clearInterval(keepAliveTimer);
        clearTimeout(maxAgeTimer);
        keepAliveTimer = setInterval(() => {
            if (current !== generation || !wanted) {
                return;
            }
            write('$OK;');
        }, keepaliveMs);
        if (keepAliveTimer.unref) {
            keepAliveTimer.unref();
        }

        maxAgeTimer = setTimeout(() => {
            if (current !== generation || !wanted) {
                return;
            }
            log('TCP event monitor: max age — recycling');
            setStatus('reconnecting', { message: 'Refreshing live event session…' });
            scheduleReconnect(true);
        }, maxAgeMs);
        if (maxAgeTimer.unref) {
            maxAgeTimer.unref();
        }

        noteRx();
    }

    function enableFilters() {
        write(`${ENABLE_SCENE_EVENTS}${ENABLE_OUTPUT_EVENTS}${ENABLE_DISPLAY_EVENTS}${ENABLE_CONTACT_EVENTS}`);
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
        if (reconnectTimer.unref) {
            reconnectTimer.unref();
        }
    }

    function openSocket() {
        const current = bumpGeneration();
        const cfg = settings;
        let buffer = '';
        let ready = false;
        let loggedIn = false;

        setStatus('connecting');
        socket = new net.Socket();
        socket.setEncoding('utf8');
        socket.setTimeout(connectTimeoutMs);

        function onReady() {
            if (ready || current !== generation) {
                return;
            }
            ready = true;
            clearTimeout(readyTimer);
            socket.setTimeout(0);
            if (cfg.username) {
                write(loginCommand(cfg.username, cfg.password));
            } else {
                loggedIn = true;
                markListening('Public');
            }
        }

        function handleMessage(message) {
            if (current !== generation) {
                return;
            }
            emitTraffic('rx', message);
            noteRx();
            const id = messageParts(message)[0].toUpperCase();
            if (id === 'GATRDY') {
                onReady();
                return;
            }
            if (id === 'USERERR') {
                const result = handleLoginReply(message);
                if (result.ok) {
                    loggedIn = true;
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
            if (!loggedIn && status.state !== 'listening') {
                return;
            }
            onEvent(message);
        }

        socket.on('connect', () => {
            log(`TCP event monitor connected to ${cfg.host}:${cfg.tcpPort || TCP_PORT}`);
            readyTimer = setTimeout(onReady, readyFallbackMs);
            if (readyTimer.unref) {
                readyTimer.unref();
            }
        });

        socket.on('data', (data) => {
            buffer += data;
            const lines = buffer.split(/\r?\n/);
            buffer = lines.pop();
            lines.forEach((line) => {
                splitMessages(line).forEach(handleMessage);
            });
            if (/![^;]*;$/.test(buffer)) {
                splitMessages(buffer).forEach(handleMessage);
                buffer = '';
            }
        });

        socket.on('timeout', () => {
            socket.destroy(new Error('Connection timed out.'));
        });

        socket.on('error', (error) => {
            if (current !== generation) {
                return;
            }
            log(`TCP event monitor error: ${error.message}`);
            setStatus('reconnecting', { message: error.message });
        });

        socket.on('close', () => {
            if (current !== generation) {
                return;
            }
            clearTimers();
            socket = null;
            if (!wanted) {
                setStatus('off');
                return;
            }
            scheduleReconnect(false);
        });

        socket.connect(cfg.tcpPort || TCP_PORT, cfg.host);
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
            wanted &&
            settings &&
            settings.host === host &&
            settings.username === username &&
            settings.password === password &&
            (settings.tcpPort || TCP_PORT) === (next.tcpPort || TCP_PORT) &&
            (status.state === 'listening' || status.state === 'connecting' || status.state === 'reconnecting');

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
        // Test helpers
        _isWanted: () => wanted,
        _constants: {
            ENABLE_SCENE_EVENTS,
            ENABLE_OUTPUT_EVENTS,
            ENABLE_DISPLAY_EVENTS,
            ENABLE_CONTACT_EVENTS,
        },
    };
}

module.exports = {
    createEventMonitor,
    ENABLE_SCENE_EVENTS,
    ENABLE_OUTPUT_EVENTS,
    ENABLE_DISPLAY_EVENTS,
    ENABLE_CONTACT_EVENTS,
};
