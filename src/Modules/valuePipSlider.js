// Shared range control: gradient track + value shown on a floating pip.
// Variants: level (dark grey → bright yellow), tw (warm orange → cool blue).

export const SLIDER_VARIANT_LEVEL = 'level';
export const SLIDER_VARIANT_TW = 'tw';

const DEFAULTS = {
    [SLIDER_VARIANT_LEVEL]: {
        format: (value) => `${Math.round(Number(value))}%`,
    },
    [SLIDER_VARIANT_TW]: {
        format: (value) => `${Math.round(Number(value))}K`,
    },
};

/**
 * Wrap an existing <input type="range"> with gradient track + value pip.
 * @param {HTMLInputElement} input
 * @param {{ variant?: 'level'|'tw', format?: (value: string|number) => string }} [options]
 * @returns {{ root: HTMLElement, input: HTMLInputElement, setValue: Function, destroy: Function }}
 */
export function enhanceRangeWithPip(input, options = {}) {
    if (!input || input.dataset.pipReady === 'true') {
        return input && input._pipSlider ? input._pipSlider : null;
    }

    const variant = options.variant === SLIDER_VARIANT_TW ? SLIDER_VARIANT_TW : SLIDER_VARIANT_LEVEL;
    const format = typeof options.format === 'function'
        ? options.format
        : DEFAULTS[variant].format;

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
        pip.textContent = format(input.value);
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
