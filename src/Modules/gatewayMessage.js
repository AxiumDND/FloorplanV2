/**
 * Gateway bus envelopes: plain `!…;` strings (legacy / primary HTTP) or
 * `{ message, host }` when the source NPU is known (TCP event monitors,
 * multi-NPU HTTP replies).
 *
 * UMD so Electron main can `require` and the renderer can import ESM.
 */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
    }
    root.ModeFloorplanGatewayMessage = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    function gatewayMessageText(detail) {
        if (detail == null) {
            return '';
        }
        if (typeof detail === 'string') {
            return detail;
        }
        if (typeof detail === 'object') {
            if (detail.message != null) {
                return String(detail.message);
            }
            if (detail.text != null) {
                return String(detail.text);
            }
        }
        return String(detail);
    }

    function gatewayMessageHost(detail) {
        if (detail && typeof detail === 'object' && !Array.isArray(detail) && detail.host != null) {
            return String(detail.host).trim();
        }
        return '';
    }

    /**
     * Build a bus payload. Empty host keeps a plain string so existing string
     * consumers/tests stay compatible; non-empty host uses an envelope.
     */
    function gatewayMessageEnvelope(message, host = '') {
        const text = String(message || '');
        const bound = String(host || '').trim();
        return bound ? { message: text, host: bound } : text;
    }

    return {
        gatewayMessageText,
        gatewayMessageHost,
        gatewayMessageEnvelope,
    };
}));
