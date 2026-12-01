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

test('pipColourForVariant samples brightness and TW hues', async () => {
    const { pipColourForVariant, SLIDER_VARIANT_LEVEL, SLIDER_VARIANT_TW } = await load();
    assert.match(pipColourForVariant(SLIDER_VARIANT_LEVEL, 0), /^rgb\(/);
    assert.match(pipColourForVariant(SLIDER_VARIANT_LEVEL, 1), /^rgb\(/);
    assert.match(pipColourForVariant(SLIDER_VARIANT_TW, 0), /^rgb\(/);
    assert.match(pipColourForVariant(SLIDER_VARIANT_TW, 1), /^rgb\(/);
    assert.notStrictEqual(
        pipColourForVariant(SLIDER_VARIANT_LEVEL, 0),
        pipColourForVariant(SLIDER_VARIANT_LEVEL, 1)
    );
    assert.notStrictEqual(
        pipColourForVariant(SLIDER_VARIANT_TW, 0),
        pipColourForVariant(SLIDER_VARIANT_TW, 1)
    );
});

test('enhanceRangeWithPip keeps colour-only pip and reports labels via onValue', async () => {
    const { enhanceRangeWithPip, SLIDER_VARIANT_LEVEL, SLIDER_VARIANT_TW } = await load();

    const parent = {
        insertBefore(node, ref) {
            this.child = node;
            this.ref = ref;
        },
    };
    const input = {
        min: '0',
        max: '100',
        value: '40',
        classList: { add() {} },
        dataset: {},
        parentNode: parent,
        addEventListener() {},
        removeEventListener() {},
    };

    global.document = {
        createElement(tag) {
            return {
                tagName: tag,
                className: '',
                style: { setProperty() {}, backgroundColor: '' },
                textContent: '',
                appendChild() {},
                setAttribute() {},
                parentNode: null,
                remove() {},
            };
        },
    };

    let lastLabel = '';
    const level = enhanceRangeWithPip(input, {
        variant: SLIDER_VARIANT_LEVEL,
        onValue: (_raw, formatted) => {
            lastLabel = formatted;
        },
    });
    assert.ok(level);
    assert.strictEqual(level.pip.textContent, '');
    assert.match(level.pip.style.backgroundColor, /^rgb\(/);
    assert.strictEqual(lastLabel, '40%');
    level.setValue(75);
    assert.strictEqual(level.pip.textContent, '');
    assert.strictEqual(lastLabel, '75%');

    const twInput = {
        ...input,
        min: '1800',
        max: '6500',
        value: '2700',
        dataset: {},
        _pipSlider: undefined,
    };
    delete twInput.dataset.pipReady;
    let twLabel = '';
    const tw = enhanceRangeWithPip(twInput, {
        variant: SLIDER_VARIANT_TW,
        onValue: (_raw, formatted) => {
            twLabel = formatted;
        },
    });
    assert.strictEqual(tw.pip.textContent, '');
    assert.strictEqual(twLabel, '2700K');
});
