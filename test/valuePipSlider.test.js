const test = require('node:test');
const assert = require('node:assert');

const load = () => import('../src/Modules/valuePipSlider.js');

test('parseTwKelvin accepts #kelvinK and TW presets', async () => {
    const { parseTwKelvin, formatTwCommandValue, snapKelvin } = await load();
    assert.strictEqual(parseTwKelvin('#2700K'), 2700);
    assert.strictEqual(parseTwKelvin('50'), 2200);
    assert.strictEqual(formatTwCommandValue(2690), '#2700K');
    assert.strictEqual(snapKelvin(2725), 2750);
    assert.strictEqual(snapKelvin(2710), 2700);
});

test('enhanceRangeWithPip sets progress and pip text', async () => {
    const { enhanceRangeWithPip, SLIDER_VARIANT_LEVEL, SLIDER_VARIANT_TW } = await load();

    // Minimal DOM stubs for Node tests.
    const parent = {
        insertBefore(node, ref) {
            this.child = node;
            this.ref = ref;
        },
    };
    const listeners = [];
    const input = {
        min: '0',
        max: '100',
        value: '40',
        classList: { add() {} },
        dataset: {},
        parentNode: parent,
        addEventListener(type, fn) {
            listeners.push({ type, fn });
        },
        removeEventListener() {},
    };

    global.document = {
        createElement(tag) {
            return {
                tagName: tag,
                className: '',
                style: { setProperty() {} },
                textContent: '',
                appendChild() {},
                setAttribute() {},
                parentNode: null,
                remove() {},
            };
        },
    };

    const level = enhanceRangeWithPip(input, { variant: SLIDER_VARIANT_LEVEL });
    assert.ok(level);
    assert.strictEqual(level.pip.textContent, '40%');
    level.setValue(75);
    assert.strictEqual(level.pip.textContent, '75%');

    const twInput = {
        ...input,
        min: '1800',
        max: '6500',
        value: '2700',
        dataset: {},
        _pipSlider: undefined,
    };
    delete twInput.dataset.pipReady;
    const tw = enhanceRangeWithPip(twInput, { variant: SLIDER_VARIANT_TW });
    assert.strictEqual(tw.pip.textContent, '2700K');
});
