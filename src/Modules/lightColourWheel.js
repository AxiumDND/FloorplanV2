// Compact HSV colour wheel for RGB/RGBW light hover menus.

function clamp01(value) {
    return Math.min(1, Math.max(0, Number(value) || 0));
}

export function hsvToRgb(h, s, v) {
    const hue = ((h % 360) + 360) % 360;
    const sat = clamp01(s);
    const val = clamp01(v);
    const c = val * sat;
    const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
    const m = val - c;
    let r = 0;
    let g = 0;
    let b = 0;
    if (hue < 60) {
        r = c; g = x;
    } else if (hue < 120) {
        r = x; g = c;
    } else if (hue < 180) {
        g = c; b = x;
    } else if (hue < 240) {
        g = x; b = c;
    } else if (hue < 300) {
        r = x; b = c;
    } else {
        r = c; b = x;
    }
    return {
        r: Math.round((r + m) * 255),
        g: Math.round((g + m) * 255),
        b: Math.round((b + m) * 255),
    };
}

export function rgbToHsv(r, g, b) {
    const rr = clamp01(r / 255);
    const gg = clamp01(g / 255);
    const bb = clamp01(b / 255);
    const max = Math.max(rr, gg, bb);
    const min = Math.min(rr, gg, bb);
    const delta = max - min;
    let h = 0;
    if (delta > 0) {
        if (max === rr) {
            h = 60 * (((gg - bb) / delta) % 6);
        } else if (max === gg) {
            h = 60 * ((bb - rr) / delta + 2);
        } else {
            h = 60 * ((rr - gg) / delta + 4);
        }
    }
    if (h < 0) {
        h += 360;
    }
    const s = max === 0 ? 0 : delta / max;
    return { h, s, v: max };
}

export function rgbToHex({ r, g, b }) {
    const part = (n) => Math.min(255, Math.max(0, Math.round(n))).toString(16).padStart(2, '0');
    return `#${part(r)}${part(g)}${part(b)}`.toUpperCase();
}

function paintWheel(ctx, size) {
    const radius = size / 2;
    const image = ctx.createImageData(size, size);
    for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
            const dx = x - radius;
            const dy = y - radius;
            const dist = Math.sqrt((dx * dx) + (dy * dy));
            const index = (y * size + x) * 4;
            if (dist > radius) {
                image.data[index + 3] = 0;
                continue;
            }
            const hue = (Math.atan2(dy, dx) * 180) / Math.PI + 180;
            const sat = dist / radius;
            const { r, g, b } = hsvToRgb(hue, sat, 1);
            image.data[index] = r;
            image.data[index + 1] = g;
            image.data[index + 2] = b;
            image.data[index + 3] = 255;
        }
    }
    ctx.putImageData(image, 0, 0);
}

export function createColourWheel({ size = 132, onChange, onCommit } = {}) {
    const root = document.createElement('div');
    root.className = 'light-colour-wheel';
    root.hidden = true;

    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    canvas.className = 'light-colour-wheel-canvas';
    canvas.setAttribute('aria-label', 'Colour wheel');
    const ctx = canvas.getContext('2d');
    paintWheel(ctx, size);

    const marker = document.createElement('span');
    marker.className = 'light-colour-wheel-marker';
    marker.setAttribute('aria-hidden', 'true');

    root.appendChild(canvas);
    root.appendChild(marker);

    let current = { h: 20, s: 1, v: 1 };
    let dragging = false;

    function markerPosition() {
        const radius = size / 2;
        const angle = ((current.h - 180) * Math.PI) / 180;
        const dist = current.s * (radius - 2);
        return {
            x: radius + Math.cos(angle) * dist,
            y: radius + Math.sin(angle) * dist,
        };
    }

    function syncMarker() {
        const { x, y } = markerPosition();
        marker.style.left = `${x}px`;
        marker.style.top = `${y}px`;
        marker.style.background = rgbToHex(hsvToRgb(current.h, current.s, 1));
    }

    function colourFromEvent(event) {
        const rect = canvas.getBoundingClientRect();
        const x = ((event.clientX - rect.left) / rect.width) * size;
        const y = ((event.clientY - rect.top) / rect.height) * size;
        const radius = size / 2;
        const dx = x - radius;
        const dy = y - radius;
        const dist = Math.min(radius, Math.sqrt((dx * dx) + (dy * dy)));
        const h = (Math.atan2(dy, dx) * 180) / Math.PI + 180;
        const s = radius === 0 ? 0 : dist / radius;
        return { h, s, v: 1 };
    }

    function emit(kind) {
        const rgb = hsvToRgb(current.h, current.s, 1);
        const hex = rgbToHex(rgb);
        if (kind === 'change' && typeof onChange === 'function') {
            onChange(hex, rgb);
        }
        if (kind === 'commit' && typeof onCommit === 'function') {
            onCommit(hex, rgb);
        }
    }

    function setFromEvent(event, commit) {
        current = colourFromEvent(event);
        syncMarker();
        emit('change');
        if (commit) {
            emit('commit');
        }
    }

    canvas.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        event.stopPropagation();
        dragging = true;
        canvas.setPointerCapture(event.pointerId);
        setFromEvent(event, false);
    });
    canvas.addEventListener('pointermove', (event) => {
        if (!dragging) {
            return;
        }
        event.preventDefault();
        setFromEvent(event, false);
    });
    canvas.addEventListener('pointerup', (event) => {
        if (!dragging) {
            return;
        }
        dragging = false;
        setFromEvent(event, true);
    });
    canvas.addEventListener('pointercancel', () => {
        dragging = false;
    });

    syncMarker();

    return {
        root,
        setVisible(visible) {
            root.hidden = !visible;
        },
        setColour(hex) {
            const text = String(hex || '').replace(/^#/, '');
            const rgbHex = text.length === 8 ? text.slice(2) : text;
            if (!/^[0-9A-Fa-f]{6}$/.test(rgbHex)) {
                return;
            }
            const r = Number.parseInt(rgbHex.slice(0, 2), 16);
            const g = Number.parseInt(rgbHex.slice(2, 4), 16);
            const b = Number.parseInt(rgbHex.slice(4, 6), 16);
            current = rgbToHsv(r, g, b);
            // Wheel is full-value; keep picked hue/sat even if source was dark.
            current.v = 1;
            syncMarker();
        },
        getRgbHex() {
            return rgbToHex(hsvToRgb(current.h, current.s, 1));
        },
    };
}
