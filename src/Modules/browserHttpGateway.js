/**
 * Browser / Capacitor HTTP gateway client (NPU /gateway?).
 * Mirrors the Electron Node http path in gatewayConnection.js — HTTP only.
 * On Capacitor Android, prefers CapacitorHttp so LAN POSTs bypass WebView CORS.
 */

import { capacitorHttpPlugin, nativeHttpRequest } from './capacitorNativeHttp.js';

const HTTP_PORT = 80;
const HTTP_PATH = '/gateway?';
const CONNECT_TIMEOUT_MS = 5000;

function normalizeConnectionType(value) {
    return String(value || '').trim().toLowerCase() === 'tcp' ? 'tcp' : 'http';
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

/**
 * @param {{ onMessage?: (msg: string) => void, onStatus?: (status: object) => void }} [hooks]
 */
export function createBrowserHttpGateway({ onMessage = () => {}, onStatus = () => {} } = {}) {
    let settings = null;
    let generation = 0;
    let status = { state: 'disconnected', type: 'http', host: '', user: '', message: '' };
    // Same as Electron gatewayConnection: serialize POSTs so $BTNSTATE sequences stay ordered.
    let httpQueue = Promise.resolve();
    // Per-host queues for non-primary NPU one-shot HTTP (multi-NPU object routing).
    const altHttpQueues = new Map();

    function setStatus(state, extra = {}) {
        status = {
            state,
            type: settings ? settings.type : status.type,
            host: settings ? settings.host : status.host,
            user: '',
            message: '',
            ...extra,
        };
        onStatus({ ...status });
    }

    function httpBody(command) {
        const login = settings.username ? loginCommand(settings.username, settings.password) : '';
        return `${login}${command}`;
    }

    async function httpExchange(body, host = settings.host) {
        const port = settings.httpPort || HTTP_PORT;
        const url = `http://${host}:${port}${HTTP_PATH}`;
        const headers = { 'Content-Type': 'text/plain' };

        if (capacitorHttpPlugin()) {
            const response = await nativeHttpRequest({
                url,
                method: 'POST',
                headers,
                data: body,
                connectTimeout: CONNECT_TIMEOUT_MS,
                readTimeout: CONNECT_TIMEOUT_MS,
            });
            if (response.status < 200 || response.status >= 300) {
                throw new Error(`System answered HTTP ${response.status}.`);
            }
            return response.data;
        }

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), CONNECT_TIMEOUT_MS);
        try {
            const response = await fetch(url, {
                method: 'POST',
                headers,
                body,
                signal: controller.signal,
            });
            const text = await response.text();
            if (!response.ok) {
                throw new Error(`System answered HTTP ${response.status}.`);
            }
            return text;
        } catch (error) {
            if (error && error.name === 'AbortError') {
                throw new Error('Connection timed out.');
            }
            throw error;
        } finally {
            clearTimeout(timer);
        }
    }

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
        httpQueue = httpQueue.then(run, run);
        return true;
    }

    function disconnect() {
        generation += 1;
        httpQueue = Promise.resolve();
        altHttpQueues.clear();
        settings = null;
        setStatus('disconnected');
    }

    function connect(next) {
        generation += 1;
        httpQueue = Promise.resolve();
        altHttpQueues.clear();
        settings = {
            type: normalizeConnectionType(next.type),
            host: String(next.host || '').trim(),
            username: String(next.username || ''),
            password: String(next.password || ''),
            httpPort: next.httpPort,
        };

        if (!settings.host) {
            setStatus('error', { message: 'No IP address set.' });
            return;
        }
        if (settings.type === 'tcp') {
            setStatus('error', {
                message: 'TCP is not available in the Android shell yet. Use HTTP.',
            });
            return;
        }
        connectHttp();
    }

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
                    messages.forEach((message) => onMessage(message, { host: target }));
                })
                .catch(() => {
                    // Keep primary Connection status intact for alt-host failures.
                });
        };
        const previous = altHttpQueues.get(target) || Promise.resolve();
        altHttpQueues.set(target, previous.then(run, run));
        return true;
    }

    function sendCommand(command, options = {}) {
        if (!settings || !settings.host) {
            return false;
        }
        if (status.state === 'login-failed' || status.state === 'error') {
            return false;
        }
        const targetHost = String((options && options.host) || '').trim();
        const primary = String(settings.host || '').trim();
        if (targetHost && primary && targetHost !== primary) {
            return sendHttpToHost(String(command || ''), targetHost);
        }
        return sendHttp(String(command || ''));
    }

    function getStatus() {
        return { ...status };
    }

    async function probe(ip, username, password, connectionType) {
        const previous = settings;
        const previousGen = generation;
        settings = {
            type: normalizeConnectionType(connectionType),
            host: String(ip || '').trim(),
            username: String(username || ''),
            password: String(password || ''),
        };
        try {
            if (settings.type === 'tcp') {
                return {
                    ok: false,
                    status: {
                        state: 'error',
                        type: 'tcp',
                        host: settings.host,
                        user: '',
                        message: 'TCP is not available in the Android shell yet. Use HTTP.',
                    },
                };
            }
            if (!settings.host) {
                return {
                    ok: false,
                    status: {
                        state: 'error',
                        type: 'http',
                        host: '',
                        user: '',
                        message: 'IP address is required.',
                    },
                };
            }
            const { user, messages } = await httpSend('$OK;');
            if (!messages.some((message) => messageParts(message)[0].toUpperCase() === 'OK')) {
                return {
                    ok: false,
                    status: {
                        state: 'error',
                        type: 'http',
                        host: settings.host,
                        user: '',
                        message: 'The system did not answer like an eDIN+ gateway.',
                    },
                };
            }
            return {
                ok: true,
                status: {
                    state: 'connected',
                    type: 'http',
                    host: settings.host,
                    user,
                    message: '',
                },
            };
        } catch (error) {
            return {
                ok: false,
                status: {
                    state: error.loginFailed ? 'login-failed' : 'error',
                    type: 'http',
                    host: settings.host,
                    user: '',
                    message: error.message || 'Connection failed.',
                },
            };
        } finally {
            settings = previous;
            generation = previousGen;
        }
    }

    return {
        connect,
        disconnect,
        sendCommand,
        getStatus,
        probe,
    };
}
