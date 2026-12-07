'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { createEventMonitorPool, aggregateStatus, uniqueHosts } = require('../src/Scripts/eventMonitorPool');

function waitFor(list, predicate, label, timeoutMs = 3000) {
    return new Promise((resolve, reject) => {
        const started = Date.now();
        const tick = () => {
            const match = list.find(predicate);
            if (match) {
                resolve(match);
                return;
            }
            if (Date.now() - started > timeoutMs) {
                reject(new Error(`Timed out waiting for ${label}`));
                return;
            }
            setTimeout(tick, 15);
        };
        tick();
    });
}

test('uniqueHosts and aggregateStatus prefer listening over reconnecting', () => {
    assert.deepEqual(uniqueHosts([' a ', 'a', '', 'b']), ['a', 'b']);
    const status = aggregateStatus({
        '10.0.0.1': { state: 'reconnecting', message: 'retry' },
        '10.0.0.2': { state: 'listening', message: '' },
    }, '10.0.0.1');
    assert.equal(status.state, 'listening');
    assert.equal(status.host, '10.0.0.2');
});

test('event monitor pool fans out start/stop and envelopes host on events', async () => {
    const events = [];
    const statuses = [];
    const stopped = [];

    const pool = createEventMonitorPool({
        createMonitor: (hooks) => {
            let status = { state: 'off', host: '', message: '' };
            return {
                start(next) {
                    status = { state: 'listening', host: next.host, message: '' };
                    hooks.onStatus({ ...status });
                    setTimeout(() => hooks.onEvent('!BTNCOLR,010,002,001,3;'), 5);
                },
                stop(reason) {
                    stopped.push({ host: status.host, reason });
                    status = { state: 'off', host: status.host, message: reason || '' };
                    hooks.onStatus({ ...status });
                },
                getStatus: () => ({ ...status }),
            };
        },
        onEvent: (payload) => events.push(payload),
        onStatus: (status) => statuses.push({ ...status }),
    });

    pool.start({
        host: '10.0.0.1',
        primaryHost: '10.0.0.1',
        hosts: ['10.0.0.1', '10.0.0.2'],
        username: 'tester',
        password: 'secret',
    });

    assert.equal(pool._size(), 2);
    assert.deepEqual(pool._hosts().sort(), ['10.0.0.1', '10.0.0.2']);
    await waitFor(events, (payload) => payload && payload.host === '10.0.0.2', 'host-tagged event');
    assert.ok(events.some((payload) => (
        payload.host === '10.0.0.1' && String(payload.message).includes('BTNCOLR')
    )));
    await waitFor(statuses, (status) => status.state === 'listening', 'pool listening');
    assert.ok(statuses.some((status) => status.byHost && status.byHost['10.0.0.2']));

    pool.start({
        host: '10.0.0.1',
        primaryHost: '10.0.0.1',
        hosts: ['10.0.0.1'],
        username: 'tester',
        password: 'secret',
    });
    assert.equal(pool._size(), 1);
    assert.ok(stopped.some((entry) => entry.host === '10.0.0.2' && entry.reason === 'host-removed'));

    pool.stop('done');
    assert.equal(pool._size(), 0);
    assert.equal(pool.getStatus().state, 'off');
});
