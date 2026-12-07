'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
    gatewayMessageText,
    gatewayMessageHost,
    gatewayMessageEnvelope,
} = require('../src/Modules/gatewayMessage');

test('gatewayMessage helpers keep plain strings and read envelopes', () => {
    assert.equal(gatewayMessageText('!OK;'), '!OK;');
    assert.equal(gatewayMessageHost('!OK;'), '');
    assert.equal(gatewayMessageText({ message: '!BTNTEXT,1,2,3,Hi;', host: '10.0.0.2' }), '!BTNTEXT,1,2,3,Hi;');
    assert.equal(gatewayMessageHost({ message: '!BTNTEXT,1,2,3,Hi;', host: '10.0.0.2' }), '10.0.0.2');
    assert.equal(gatewayMessageEnvelope('!OK;', ''), '!OK;');
    assert.deepEqual(gatewayMessageEnvelope('!OK;', '10.0.0.1'), { message: '!OK;', host: '10.0.0.1' });
});
