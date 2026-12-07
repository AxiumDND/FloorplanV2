const net = require('net');
const http = require('http');

// Gateway interface: raw TCP on port 26, or HTTP POST to http://<npu>/gateway?
// User login is `$USER,<user-name>,<password>;` answered by `!USERERR,<user-name>,<status-code>;`
// (status 0 = success, 1 = failed). HTTP has no session, so the login is sent with every request.
const TCP_PORT = 26;
const HTTP_PORT = 80;
const HTTP_PATH = '/gateway?';
const CONNECT_TIMEOUT_MS = 5000;
const RECONNECT_DELAY_MS = 5000;
// The gateway closes raw TCP sessions idle for one hour; `$OK;` keeps them open.
const KEEPALIVE_MS = 30 * 60 * 1000;

const CONNECTION_TYPES = ['http', 'tcp'];

function normalizeConnectionType(value) {
    return String(value || '').trim().toLowerCase() === 'tcp' ? 'tcp' : 'http';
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

function splitMessages(text) {
    return text.match(/![^;]*;/g) || [];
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

// Passwords appear in `$USER,...;` and sometimes echo back as `!OK,USER,...;`.
function redactCredentials(text) {
    return String(text == null ? '' : text)
        .replace(/\$USER,([^,]*),([^;]*);/gi, '$USER,$1,***;')
        .replace(/!OK,USER,([^,]*),([^;]*);/gi, '!OK,USER,$1,***;');
}

const TERMINAL_STATES = new Set(['connected', 'login-failed', 'error']);

/** Grace period before force-destroy if the peer never completes the FIN handshake. */
const SOCKET_CLOSE_GRACE_MS = 750;

/**
 * Prefer a graceful TCP FIN (`end`) so the NPU frees its Raw IP session promptly.
 * Fall back to `destroy` if the socket is not writable yet or the peer stalls.
 * Safe to call after listeners are cleared (reconnect handlers must already be gone).
 */
function closeTcpSocket(socket, { graceMs = SOCKET_CLOSE_GRACE_MS } = {}) {
    if (!socket) {
        return;
    }
    try {
        socket.removeAllListeners();
    } catch {
        // ignore
    }
    socket.on('error', () => {});
    if (socket.destroyed) {
        return;
    }
    // Still connecting / half-closed — RST frees the local fd; peer will notice.
    if (socket.connecting || socket.writable === false) {
        socket.destroy();
        return;
    }

    let settled = false;
    const finish = () => {
        if (settled) {
            return;
        }
        settled = true;
        if (timer) {
            clearTimeout(timer);
        }
        if (!socket.destroyed) {
            socket.destroy();
        }
    };
    const timer = setTimeout(finish, Math.max(0, Number(graceMs) || 0));
    if (typeof timer.unref === 'function') {
        timer.unref();
    }
    socket.once('close', finish);
    try {
        socket.end();
    } catch {
        finish();
    }
}

function createGatewayConnection({ onMessage = () => {}, onStatus = () => {}, onTraffic = () => {}, log = () => {} } = {}) {
    let settings = null;
    let socket = null;
    let httpRequest = null;
    let reconnectTimer = null;
    let keepAliveTimer = null;
    let readyTimer = null;
    let generation = 0;
    let status = { state: 'disconnected', type: 'http', host: '', user: '', message: '' };
    let statusWaiter = null;
    // Serialize HTTP POSTs so multi-step mimics (e.g. $BTNSTATE press → hold → release)
    // cannot race; TCP already preserves write order on one socket.
    let httpQueue = Promise.resolve();
    // Per-host queues for non-primary NPU one-shot HTTP (multi-NPU object routing).
    const altHttpQueues = new Map();

    function emitTraffic(direction, text) {
        onTraffic({
            direction,
            transport: settings ? settings.type : 'http',
            text: redactCredentials(text),
            at: Date.now(),
        });
    }

    function writeTcp(payload) {
        if (!socket || !socket.writable) {
            return false;
        }
        emitTraffic('tx', payload);
        socket.write(payload);
        return true;
    }

    function settleWaiter(nextStatus) {
        if (!statusWaiter || !TERMINAL_STATES.has(nextStatus.state)) {
            return;
        }
        const resolve = statusWaiter;
        statusWaiter = null;
        resolve({ ...nextStatus });
    }

    function setStatus(state, extra = {}) {
        status = {
            state,
            type: settings ? settings.type : status.type,
            host: settings ? settings.host : status.host,
            user: '',
            message: '',
            ...extra,
        };
        const snapshot = { ...status };
        onStatus(snapshot);
        settleWaiter(snapshot);
    }

    function clearTimers() {
        clearTimeout(reconnectTimer);
        clearTimeout(readyTimer);
        clearInterval(keepAliveTimer);
        reconnectTimer = null;
        readyTimer = null;
        keepAliveTimer = null;
    }

    function teardown() {
        generation += 1;
        httpQueue = Promise.resolve();
        altHttpQueues.clear();
        clearTimers();
        if (socket) {
            const closing = socket;
            socket = null;
            closeTcpSocket(closing);
        }
        if (httpRequest) {
            httpRequest.destroy();
            httpRequest = null;
        }
    }

    function handleLoginReply(message) {
        const [, name, code] = messageParts(message);
        if (code === '0') {
            return { ok: true, user: name };
        }
        return { ok: false };
    }

    function loginFailed() {
        teardown();
        setStatus('login-failed', { message: 'Login failed. Check the username and password.' });
    }

    function httpExchange(body, host = settings.host) {
        return new Promise((resolve, reject) => {
            emitTraffic('tx', body);
            const request = http.request(
                {
                    host,
                    port: settings.httpPort || HTTP_PORT,
                    path: HTTP_PATH,
                    method: 'POST',
                    headers: {
                        'Content-Type': 'text/plain',
                        'Content-Length': Buffer.byteLength(body),
                    },
                    timeout: CONNECT_TIMEOUT_MS,
                },
                (response) => {
                    let text = '';
                    response.setEncoding('utf8');
                    response.on('data', (chunk) => {
                        text += chunk;
                    });
                    response.on('end', () => {
                        emitTraffic('rx', text);
                        if (response.statusCode !== 200) {
                            reject(new Error(`System answered HTTP ${response.statusCode}.`));
                        } else {
                            resolve(text);
                        }
                    });
                }
            );
            request.on('timeout', () => request.destroy(new Error('Connection timed out.')));
            request.on('error', reject);
            request.end(body);
            // Track only the primary-path request for teardown; alt-host requests are short-lived.
            if (host === settings.host) {
                httpRequest = request;
            }
        });
    }

    function httpBody(command) {
        const login = settings.username ? loginCommand(settings.username, settings.password) : '';
        return `${login}${command}`;
    }

    // Returns the replies for `command`, with the login acknowledgements removed.
    async function httpSend(command, host = settings.host) {
        const text = await httpExchange(httpBody(command), host);
        const messages = splitMessages(text);
        let user = 'Public';

        if (settings.username) {
            const reply = messages.find((message) => messageParts(message)[0].toUpperCase() === 'USERERR');
            if (!reply) {
                throw new Error('The system did not answer the login. It may not support user accounts.');
            }
            const result = handleLoginReply(reply);
            if (!result.ok) {
                const error = new Error('Login failed. Check the username and password.');
                error.loginFailed = true;
                throw error;
            }
            user = result.user;
        }
        return { user, messages: messages.filter((message) => !isLoginAck(message)) };
    }

    async function connectHttp() {
        const current = generation;
        setStatus('connecting');
        try {
            const { user, messages } = await httpSend('$OK;');
            if (current !== generation) {
                return;
            }
            if (!messages.some((message) => messageParts(message)[0].toUpperCase() === 'OK')) {
                throw new Error('The system did not answer like an eDIN+ gateway.');
            }
            setStatus('connected', { user });
        } catch (error) {
            if (current !== generation) {
                return;
            }
            if (error.loginFailed) {
                setStatus('login-failed', { message: error.message });
            } else {
                setStatus('error', { message: error.message });
            }
        }
    }

    function sendHttp(command) {
        const current = generation;
        const run = () => {
            if (current !== generation) {
                return Promise.resolve();
            }
            return httpSend(command)
                .then(({ user, messages }) => {
                    if (current !== generation) {
                        return;
                    }
                    if (status.state !== 'connected') {
                        setStatus('connected', { user });
                    }
                    messages.forEach((message) => onMessage(message, { host: settings.host }));
                })
                .catch((error) => {
                    if (current !== generation) {
                        return;
                    }
                    if (error.loginFailed) {
                        setStatus('login-failed', { message: error.message });
                    } else {
                        setStatus('error', { message: error.message });
                    }
                });
        };
        // Keep the chain alive after failures so later presses still enqueue.
        httpQueue = httpQueue.then(run, run);
        return true;
    }

    /**
     * One-shot HTTP to a non-primary NPU (shared credentials). Does not change
     * Connection summary / primary status or the TCP event monitor pool.
     */
    function sendHttpToHost(command, host) {
        const target = String(host || '').trim();
        if (!target || !settings) {
            return false;
        }
        const current = generation;
        const run = () => {
            if (current !== generation) {
                return Promise.resolve();
            }
            return httpSend(command, target)
                .then(({ messages }) => {
                    if (current !== generation) {
                        return;
                    }
                    // Tag alt-host replies so plate/scene/light feedback can bind by NPU.
                    messages.forEach((message) => onMessage(message, { host: target }));
                })
                .catch((error) => {
                    if (current !== generation) {
                        return;
                    }
                    // Surface alt-host failures in traffic/debug only — do not flip primary status.
                    emitTraffic('rx', `Multi-NPU ${target}: ${error.message || error}`);
                    log(`Multi-NPU send to ${target} failed: ${error.message || error}`);
                });
        };
        const previous = altHttpQueues.get(target) || Promise.resolve();
        const next = previous.then(run, run);
        altHttpQueues.set(target, next);
        return true;
    }

    function connectTcp() {
        const current = generation;
        let buffer = '';
        let ready = false;
        let loggedIn = false;

        setStatus('connecting');
        socket = new net.Socket();
        socket.setEncoding('utf8');
        socket.setTimeout(CONNECT_TIMEOUT_MS);

        function onReady() {
            if (ready) {
                return;
            }
            ready = true;
            clearTimeout(readyTimer);
            socket.setTimeout(0);
            if (settings.username) {
                writeTcp(loginCommand(settings.username, settings.password));
            } else {
                loggedIn = true;
                setStatus('connected', { user: 'Public' });
            }
            keepAliveTimer = setInterval(() => {
                writeTcp('$OK;');
            }, KEEPALIVE_MS);
            keepAliveTimer.unref();
        }

        function handleMessage(message) {
            emitTraffic('rx', message);
            const id = messageParts(message)[0].toUpperCase();
            if (id === 'GATRDY') {
                onReady();
                return;
            }
            if (id === 'USERERR') {
                const result = handleLoginReply(message);
                if (result.ok) {
                    loggedIn = true;
                    setStatus('connected', { user: result.user });
                } else {
                    loginFailed();
                }
                return;
            }
            if (isLoginAck(message)) {
                return;
            }
            onMessage(message, { host: settings.host });
        }

        socket.on('connect', () => {
            log(`TCP connected to ${settings.host}:${settings.tcpPort || TCP_PORT}`);
            // Gateways announce themselves with !GATRDY; if that never arrives, carry on anyway.
            readyTimer = setTimeout(onReady, 1500);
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
            log(`TCP error: ${error.message}`);
            setStatus('error', { message: error.message });
        });

        socket.on('close', () => {
            if (current !== generation) {
                return;
            }
            clearTimers();
            socket = null;
            const wasError = status.state === 'error';
            if (!wasError) {
                setStatus('disconnected', {
                    message: loggedIn ? 'Connection to the system closed.' : 'The system closed the connection.',
                });
            }
            reconnectTimer = setTimeout(() => {
                if (current === generation) {
                    teardown();
                    connectTcp();
                }
            }, RECONNECT_DELAY_MS);
        });

        socket.connect(settings.tcpPort || TCP_PORT, settings.host);
    }

    function connect(next) {
        teardown();
        settings = {
            type: normalizeConnectionType(next.type),
            host: String(next.host || '').trim(),
            username: String(next.username || ''),
            password: String(next.password || ''),
            httpPort: next.httpPort,
            tcpPort: next.tcpPort,
        };

        if (!settings.host) {
            setStatus('error', { message: 'No IP address set.' });
            return;
        }
        const problem = validateSettings(settings);
        if (problem) {
            setStatus('error', { message: problem });
            return;
        }

        if (settings.type === 'tcp') {
            connectTcp();
        } else {
            connectHttp();
        }
    }

    // Same connect path as live traffic; resolves on connected / login-failed / error.
    function connectAndWait(next, timeoutMs = CONNECT_TIMEOUT_MS + 2500) {
        return new Promise((resolve) => {
            if (statusWaiter) {
                const previous = statusWaiter;
                statusWaiter = null;
                previous({
                    state: 'error',
                    type: status.type,
                    host: status.host,
                    user: '',
                    message: 'Connection test superseded.',
                });
            }

            const timer = setTimeout(() => {
                if (!statusWaiter) {
                    return;
                }
                statusWaiter = null;
                resolve({
                    state: 'error',
                    type: settings ? settings.type : 'http',
                    host: settings ? settings.host : '',
                    user: '',
                    message: 'Connection timed out.',
                });
            }, timeoutMs);

            statusWaiter = (nextStatus) => {
                clearTimeout(timer);
                resolve(nextStatus);
            };

            connect(next);
        });
    }

    function disconnect() {
        if (statusWaiter) {
            const resolve = statusWaiter;
            statusWaiter = null;
            resolve({
                state: 'error',
                type: status.type,
                host: status.host,
                user: '',
                message: 'Connection closed.',
            });
        }
        teardown();
        setStatus('disconnected');
    }

    function send(command, options = {}) {
        if (!settings || status.state === 'login-failed' || status.state === 'disconnected') {
            return false;
        }
        const targetHost = String((options && options.host) || '').trim();
        const primary = String(settings.host || '').trim();
        // Non-primary object binding: connect-on-demand over HTTP so primary TCP/HTTP stays put.
        if (targetHost && primary && targetHost !== primary) {
            return sendHttpToHost(command, targetHost);
        }
        if (settings.type === 'tcp') {
            if (status.state !== 'connected' || !socket || !socket.writable) {
                return false;
            }
            return writeTcp(command);
        }
        return sendHttp(command);
    }

    return {
        connect,
        connectAndWait,
        disconnect,
        send,
        getStatus: () => ({ ...status }),
    };
}

module.exports = {
    CONNECTION_TYPES,
    TCP_PORT,
    HTTP_PORT,
    SOCKET_CLOSE_GRACE_MS,
    closeTcpSocket,
    normalizeConnectionType,
    validateSettings,
    redactCredentials,
    splitMessages,
    messageParts,
    loginCommand,
    isLoginAck,
    createGatewayConnection,
};
