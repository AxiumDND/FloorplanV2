import {
    clampLevel,
    displayColour,
    formatWrgb,
    isColourCircuit,
    normalizeCircuit,
    parseWrgb,
} from './lightChannel.js';

const OFF_GREY = '#8b95a3';
const DIM_YELLOW = { r: 255, g: 196, b: 0 };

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

export function lightAppearance({ circuit = 'dim', level = 0, colour = '' } = {}) {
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

    const fill = dimAppearanceColour(clamped);
    return {
        circuit: kind,
        on: true,
        level: clamped,
        fill,
        glow: fill,
    };
}

export { isColourCircuit };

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
