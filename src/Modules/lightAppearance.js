import {
    clampLevel,
    displayColour,
    formatWrgb,
    isColourCircuit,
    isTwCircuit,
    normalizeCircuit,
    parseTwColourToken,
    parseWrgb,
} from './lightChannel.js';

const OFF_GREY = '#8b95a3';
const DIM_YELLOW = { r: 255, g: 196, b: 0 };
const DEFAULT_TW_KELVIN = 2700;

function mixChannel(from, to, amount) {
    return Math.round(from + (to - from) * amount);
}

function toHex(r, g, b) {
    const part = (n) => Math.min(255, Math.max(0, n)).toString(16).padStart(2, '0');
    return `#${part(r)}${part(g)}${part(b)}`;
}

// Yellow that grows brighter with level (grey at 0).
export function dimAppearanceColour(level) {
    const amount = clampLevel(level) / 255;
    if (amount <= 0) {
        return OFF_GREY;
    }
    // Start from a muted amber and push toward bright yellow as level rises.
    const muted = { r: 176, g: 140, b: 40 };
    return toHex(
        mixChannel(muted.r, DIM_YELLOW.r, amount),
        mixChannel(muted.g, DIM_YELLOW.g, amount),
        mixChannel(muted.b, DIM_YELLOW.b, amount)
    );
}

/** Approximate blackbody RGB for plan icon fill (warm→cool). */
export function kelvinAppearanceColour(kelvin, level = 255) {
    const k = Math.min(10000, Math.max(1000, Number(kelvin) || DEFAULT_TW_KELVIN)) / 100;
    let r;
    let g;
    let b;
    if (k <= 66) {
        r = 255;
        g = Math.min(255, Math.max(0, Math.round(99.4708025861 * Math.log(k) - 161.1195681661)));
        b = k <= 19
            ? 0
            : Math.min(255, Math.max(0, Math.round(138.5177312231 * Math.log(k - 10) - 305.0447927307)));
    } else {
        r = Math.min(255, Math.max(0, Math.round(329.698727446 * (k - 60) ** -0.1332047592)));
        g = Math.min(255, Math.max(0, Math.round(288.1221695283 * (k - 60) ** -0.0755148492)));
        b = 255;
    }
    const scale = clampLevel(level) / 255;
    return toHex(Math.round(r * scale), Math.round(g * scale), Math.round(b * scale));
}

export function lightAppearance({ circuit = 'dim', level = 0, colour = '', twColour = '' } = {}) {
    const kind = normalizeCircuit(circuit);
    const clamped = clampLevel(level);
    const on = clamped > 0;

    if (!on) {
        return {
            circuit: kind,
            on: false,
            level: clamped,
            fill: OFF_GREY,
            glow: 'transparent',
        };
    }

    if (isColourCircuit(kind)) {
        const fill = displayColour(colour || '#FF6A00', clamped) || dimAppearanceColour(clamped);
        return {
            circuit: kind,
            on: true,
            level: clamped,
            fill,
            glow: fill,
        };
    }

    if (isTwCircuit(kind)) {
        const parsed = parseTwColourToken(twColour);
        const kelvin = parsed && parsed.kind === 'kelvin' ? parsed.value : DEFAULT_TW_KELVIN;
        const fill = kelvinAppearanceColour(kelvin, clamped);
        return {
            circuit: kind,
            on: true,
            level: clamped,
            fill,
            glow: fill,
        };
    }

    const fill = dimAppearanceColour(clamped);
    return {
        circuit: kind,
        on: true,
        level: clamped,
        fill,
        glow: fill,
    };
}

export { isColourCircuit, isTwCircuit };

export function defaultColourForCircuit(circuit, existing) {
    if (!isColourCircuit(circuit)) {
        return '';
    }
    const parsed = parseWrgb(existing);
    if (parsed) {
        return formatWrgb(circuit, parsed.hex);
    }
    return formatWrgb(circuit, '#FF6A00');
}

export function defaultTwColour(existing) {
    const parsed = parseTwColourToken(existing);
    if (parsed) {
        return parsed.token;
    }
    return `#${DEFAULT_TW_KELVIN}K`;
}
