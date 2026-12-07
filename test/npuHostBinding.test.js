'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
    normalizeObjectHost,
    shouldShowHostPicker,
    resolveObjectHost,
    objectHostMatchesEvent,
    defaultHostForNewObject,
    configuredHosts,
    primaryHost,
} = require('../src/Modules/npuHostBinding');

test('normalizeObjectHost trims and drops control characters', () => {
    assert.equal(normalizeObjectHost(' 10.1.2.3 '), '10.1.2.3');
    assert.equal(normalizeObjectHost('10.1.2.3\u0000'), '10.1.2.3');
    assert.equal(normalizeObjectHost(''), '');
    assert.equal(normalizeObjectHost(null), '');
    assert.equal(normalizeObjectHost(undefined), '');
});

test('shouldShowHostPicker hides for 0–1 hosts and shows for multi-NPU', () => {
    assert.equal(shouldShowHostPicker([]), false);
    assert.equal(shouldShowHostPicker(['10.0.0.1']), false);
    assert.equal(shouldShowHostPicker(['10.0.0.1', '10.0.0.2']), true);
    assert.equal(shouldShowHostPicker({ host: '', hosts: [] }), false);
    assert.equal(shouldShowHostPicker({ host: '10.0.0.1', hosts: ['10.0.0.1'] }), false);
    assert.equal(shouldShowHostPicker({
        host: '10.0.0.1',
        hosts: ['10.0.0.1', '10.0.0.2'],
    }), true);
});

test('resolveObjectHost defaults missing binding to primary', () => {
    const connection = {
        host: '10.2.5.103',
        hosts: ['10.2.5.103', '10.2.5.104'],
    };
    assert.equal(resolveObjectHost('', connection), '10.2.5.103');
    assert.equal(resolveObjectHost(null, connection), '10.2.5.103');
    assert.equal(resolveObjectHost('10.2.5.104', connection), '10.2.5.104');
});

test('defaultHostForNewObject is empty for single-NPU and primary for multi', () => {
    assert.equal(defaultHostForNewObject({ host: '10.0.0.1', hosts: ['10.0.0.1'] }), '');
    assert.equal(defaultHostForNewObject({ host: '', hosts: [] }), '');
    assert.equal(
        defaultHostForNewObject({ host: '10.0.0.2', hosts: ['10.0.0.1', '10.0.0.2'] }),
        '10.0.0.2'
    );
});

test('configuredHosts and primaryHost merge host into hosts list', () => {
    assert.deepEqual(
        configuredHosts({ host: '10.0.0.9', hosts: ['10.0.0.1'] }),
        ['10.0.0.1', '10.0.0.9']
    );
    assert.equal(primaryHost({ host: '10.0.0.9', hosts: ['10.0.0.1', '10.0.0.9'] }), '10.0.0.9');
    assert.equal(primaryHost({ host: '', hosts: ['10.0.0.1'] }), '10.0.0.1');
});

test('objectHostMatchesEvent treats untagged events as primary', () => {
    const connection = {
        host: '10.2.5.103',
        hosts: ['10.2.5.103', '10.2.5.104'],
    };
    assert.equal(objectHostMatchesEvent('', '', connection), true);
    assert.equal(objectHostMatchesEvent('', '10.2.5.103', connection), true);
    assert.equal(objectHostMatchesEvent('', '10.2.5.104', connection), false);
    assert.equal(objectHostMatchesEvent('10.2.5.104', '10.2.5.104', connection), true);
    assert.equal(objectHostMatchesEvent('10.2.5.104', '10.2.5.103', connection), false);
    assert.equal(objectHostMatchesEvent('10.2.5.104', '', connection), false);
});
