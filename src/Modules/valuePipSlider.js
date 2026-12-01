// Shared range control: gradient track + colour pip (no text on the thumb).
// Variants: level (dark grey → bright yellow), tw (warm orange → cool blue).
// Callers show % / Kelvin in a separate label via onValue.

export const SLIDER_VARIANT_LEVEL = 'level';
export const SLIDER_VARIANT_TW = 'tw';

const LEVEL_STOPS = [
    { at: 0, colour: [58, 65, 76] },
    { at: 0.42, colour: [138, 122, 58] },
    { at: 0.78, colour: [255, 216, 74] },
    { at: 1, colour: [255, 229, 102] },
];

const TW_STOPS = [
    { at: 0, colour: [255, 138, 61] },
    { at: 0.28, colour: [255, 179, 71] },
    { at: 0.5, colour: [242, 230, 216] },
    { at: 0.78, colour: [142, 200, 255] },
    { at: 1, colour: [79, 157, 255] },
];

function mixRgb(a, b, t) {
    return [
        Math.round(a[0] + (b[0] - a[0]) * t),
        Math.round(a[1] + (b[1] - a[1]) * t),
        Math.round(a[2] + (b[2] - a[2]) * t),
    ];
}

function rgbCss(rgb) {
    return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
}

/** Sample a multi-stop gradient at ratio 0..1. */
export function sampleGradientColour(stops, ratio) {
    const t = Math.min(1, Math.max(0, Number(ratio) || 0));
    if (!stops || !stops.length) {
        return 'rgb(200, 200, 200)';
    }
    if (t <= stops[0].at) {
        return rgbCss(stops[0].colour);
    }
    for (let i = 1; i < stops.length; i += 1) {
        const prev = stops[i - 1];
        const next = stops[i];
        if (t <= next.at) {
            const span = next.at - prev.at || 1;
            return rgbCss(mixRgb(prev.colour, next.colour, (t - prev.at) / span));
        }
    }
    return rgbCss(stops[stops.length - 1].colour);
}

export function pipColourForVariant(variant, ratio) {
    const stops = variant === SLIDER_VARIANT_TW ? TW_STOPS : LEVEL_STOPS;
    return sampleGradientColour(stops, ratio);
}

export function formatLevelPipLabel(value) {
    return `${Math.round(Number(value))}%`;
}

export function formatTwPipLabel(value) {
    return `${Math.round(Number(value))}K`;
}

/**
 * Wrap an existing <input type="range"> with gradient track + colour-only pip.
 * @param {HTMLInputElement} input
 * @param {{
 *   variant?: 'level'|'tw',
 *   onValue?: (value: string, formatted: string) => void,
 *   format?: (value: string|number) => string,
 * }} [options]
 * @returns {{ root: HTMLElement, input: HTMLInputElement, setValue: Function, destroy: Function }}
 */
export function enhanceRangeWithPip(input, options = {}) {
    if (!input || input.dataset.pipReady === 'true') {
        return input && input._pipSlider ? input._pipSlider : null;
    }

    const variant = options.variant === SLIDER_VARIANT_TW ? SLIDER_VARIANT_TW : SLIDER_VARIANT_LEVEL;
    const format = typeof options.format === 'function'
        ? options.format
        : (variant === SLIDER_VARIANT_TW ? formatTwPipLabel : formatLevelPipLabel);
    const onValue = typeof options.onValue === 'function' ? options.onValue : null;

    const root = document.createElement('div');
    root.className = `mf-slider mf-slider--${variant}`;

    const pip = document.createElement('span');
    pip.className = 'mf-slider-pip';
    pip.setAttribute('aria-hidden', 'true');

    const parent = input.parentNode;
    parent.insertBefore(root, input);
    root.appendChild(input);
    root.appendChild(pip);

    input.classList.add('mf-slider-input');
    if (variant === SLIDER_VARIANT_LEVEL) {
        input.classList.add('mf-slider-input--level');
    } else {
        input.classList.add('mf-slider-input--tw');
    }
    input.dataset.pipReady = 'true';

    function progressRatio() {
        const min = Number(input.min || 0);
        const max = Number(input.max || 100);
        const value = Number(input.value || min);
        if (!(max > min)) {
            return 0;
        }
        return Math.min(1, Math.max(0, (value - min) / (max - min)));
    }

    function sync() {
        const ratio = progressRatio();
        root.style.setProperty('--mf-progress', String(ratio));
        pip.textContent = '';
        pip.style.backgroundColor = pipColourForVariant(variant, ratio);
        if (onValue) {
            onValue(String(input.value), format(input.value));
        }
    }

    function onInput() {
        sync();
    }

    input.addEventListener('input', onInput);
    input.addEventListener('change', onInput);
    sync();

    const api = {
        root,
        input,
        pip,
        setValue(next) {
            input.value = String(next);
            sync();
        },
        destroy() {
            input.removeEventListener('input', onInput);
            input.removeEventListener('change', onInput);
            delete input.dataset.pipReady;
            delete input._pipSlider;
            if (root.parentNode) {
                root.parentNode.insertBefore(input, root);
                root.remove();
            }
        },
    };
    input._pipSlider = api;
    return api;
}

/** Typical Kelvin range for tuneable-white UI (warm → cool). */
export const TW_KELVIN_MIN = 1800;
export const TW_KELVIN_MAX = 6500;
export const TW_KELVIN_STEP = 50;

/** eDIN TW presets 48–63 → approximate Kelvin for the orange→blue slider. */
const TW_PRESET_KELVIN = {
    48: 1800,
    49: 2000,
    50: 2200,
    51: 2400,
    52: 2700,
    53: 3000,
    54: 3500,
    55: 4000,
    56: 4500,
    57: 5000,
    58: 5500,
    59: 6000,
    60: 6500,
    61: 6500,
    62: 6500,
    63: 6500,
};

export function parseTwKelvin(value) {
    const text = String(value ?? '').trim();
    const kelvin = /^#?(\d{3,4})K$/i.exec(text);
    if (kelvin) {
        return clampKelvin(Number(kelvin[1]));
    }
    if (/^\d+$/.test(text)) {
        const number = Number(text);
        if (number >= 48 && number <= 63) {
            return TW_PRESET_KELVIN[number] || 3000;
        }
        if (number >= TW_KELVIN_MIN && number <= TW_KELVIN_MAX) {
            return clampKelvin(number);
        }
    }
    return 3000;
}

export function formatTwCommandValue(kelvin) {
    return `#${snapKelvin(kelvin)}K`;
}

export function clampKelvin(value) {
    const number = Math.round(Number(value) || TW_KELVIN_MIN);
    return Math.min(TW_KELVIN_MAX, Math.max(TW_KELVIN_MIN, number));
}

export function snapKelvin(value) {
    const clamped = clampKelvin(value);
    const stepped = Math.round(clamped / TW_KELVIN_STEP) * TW_KELVIN_STEP;
    return clampKelvin(stepped);
}
