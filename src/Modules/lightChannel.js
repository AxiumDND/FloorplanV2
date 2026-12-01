// A light on the plan is one lighting channel of the connected eDIN+ system.
// It is identified by the three values the gateway Channel/DMX APIs use: <addr>,<devcode>,<chan-or-zone>
// (light.module = MBus address, light.deviceId = module device code, light.channel = channel / Extra DMX zone).
//
// Documented gateway messages (docs/gateway-interface.md 7.2/7.3/7.5, vol 2 chapters 3 and 6):
//   $CHANFADE / $DMXFADE,<addr>,<devcode>,<n>,<level>,<fadetime(ms)>;
//   $CHANRGBCOLRFADE / $DMXRGBCOLRFADE,<addr>,<devcode>,<n>,#<wrgb>,<fadetime(ms)>;
//   ?CHANLEVELX / ?DMXLEVELX,<addr>,<devcode>,<n>;
//   ?CHANRGB / ?DMXRGB,<addr>,<devcode>,<n>;
//   !CHAN* / !DMX* level, stop, err, and colour events

export const MAX_LEVEL = 255;
export const DEFAULT_FADE_MS = 500;
export const ENABLE_OUTPUT_EVENTS = '$EVTOUT,1;';
export const DIN_INT_DEVICE_CODE = 15;

const LIMITS = {
    addr: [1, 511],
    devcode: [1, 255],
    chan: [1, 999],
};

function parseBounded(value, [min, max]) {
    const text = String(value ?? '').trim();
    if (!/^\d+$/.test(text)) {
        return null;
    }
    const number = Number(text);
    return number >= min && number <= max ? number : null;
}

// Extra DMX zones on DIN-INT are stored as dmx1…dmx6 → DMX zone-num 1–6 (docs 7.2 / 7.5).
// Plain digits are CHAN channels (DIN-INT IO channels 1–8, or free-text on other devices).
export function parseChannelField(value) {
    const text = String(value ?? '').trim().toLowerCase();
    const extra = text.match(/^dmx([1-6])$/);
    if (extra) {
        const index = Number(extra[1]);
        return {
            family: 'DMX',
            chan: index,
            label: `Extra DMX zone ${index}`,
        };
    }
    const chan = parseBounded(text, LIMITS.chan);
    if (chan === null) {
        return null;
    }
    return { family: 'CHAN', chan, label: `Channel ${chan}` };
}

export function commandFamily(light) {
    const parsed = parseChannelField(light && light.channel);
    return parsed ? parsed.family : 'CHAN';
}

export function usesDmxProtocol(light) {
    return commandFamily(light) === 'DMX';
}

// Returns { addr, devcode, chan, family } or null when the light is not tied to a valid channel yet.
export function channelAddress(light) {
    const addr = parseBounded(light && light.module, LIMITS.addr);
    const devcode = parseBounded(light && light.deviceId, LIMITS.devcode);
    const parsed = parseChannelField(light && light.channel);
    if (addr === null || devcode === null || !parsed) {
        return null;
    }
    return { addr, devcode, chan: parsed.chan, family: parsed.family };
}

export function describeChannel(light) {
    const address = channelAddress(light);
    if (!address) {
        return 'No channel assigned';
    }
    const parsed = parseChannelField(light && light.channel);
    const slot = parsed ? parsed.label : `Channel ${address.chan}`;
    return `Address ${String(address.addr).padStart(3, '0')} / Device ${address.devcode} / ${slot}`;
}

export function levelQuery(light) {
    const address = channelAddress(light);
    if (!address) {
        return null;
    }
    const prefix = address.family === 'DMX' ? 'DMXLEVELX' : 'CHANLEVELX';
    return `?${prefix},${address.addr},${address.devcode},${address.chan};`;
}

// Colour-only status query for RGB / RGBW channels (docs 7.5.3).
export function colourQuery(light) {
    const address = channelAddress(light);
    if (!address) {
        return null;
    }
    const prefix = address.family === 'DMX' ? 'DMXRGB' : 'CHANRGB';
    return `?${prefix},${address.addr},${address.devcode},${address.chan};`;
}

export function normalizeCircuit(value) {
    const text = String(value || '').trim().toLowerCase();
    if (text === 'rgbw') {
        return 'rgbw';
    }
    if (text === 'rgb' || text === 'colour' || text === 'color') {
        return 'rgb';
    }
    return 'dim';
}

export function isColourCircuit(value) {
    const kind = normalizeCircuit(value);
    return kind === 'rgb' || kind === 'rgbw';
}

// Accepts #RRGGBB or #WWRRGGBB (white + RGB). Returns { hex, r, g, b, w } or null.
export function parseWrgb(value) {
    const text = String(value || '').trim();
    const match = text.match(/^#?([0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$/);
    if (!match) {
        return null;
    }
    const digits = match[1].toUpperCase();
    const hasWhite = digits.length === 8;
    const w = hasWhite ? Number.parseInt(digits.slice(0, 2), 16) : 0;
    const rgb = hasWhite ? digits.slice(2) : digits;
    const r = Number.parseInt(rgb.slice(0, 2), 16);
    const g = Number.parseInt(rgb.slice(2, 4), 16);
    const b = Number.parseInt(rgb.slice(4, 6), 16);
    return { hex: `#${digits}`, r, g, b, w };
}

function toHexByte(n) {
    return clampLevel(n).toString(16).padStart(2, '0').toUpperCase();
}

// Build the wrgb token the gateway expects for the circuit type.
export function formatWrgb(circuit, colour, { white } = {}) {
    const parsed = parseWrgb(colour) || { r: 255, g: 106, b: 0, w: 0 };
    const r = toHexByte(parsed.r);
    const g = toHexByte(parsed.g);
    const b = toHexByte(parsed.b);
    if (normalizeCircuit(circuit) === 'rgbw') {
        const w = toHexByte(white !== undefined ? white : parsed.w);
        return `#${w}${r}${g}${b}`;
    }
    return `#${r}${g}${b}`;
}

// Preview colour for the plan icon: blend optional white channel into RGB, then scale by level.
export function displayColour(wrgb, level = MAX_LEVEL) {
    const colour = typeof wrgb === 'string' ? parseWrgb(wrgb) : wrgb;
    if (!colour) {
        return null;
    }
    const mix = colour.w / MAX_LEVEL;
    const scale = clampLevel(level) / MAX_LEVEL;
    const channel = (value) => Math.round((value + (MAX_LEVEL - value) * mix) * scale);
    const r = channel(colour.r);
    const g = channel(colour.g);
    const b = channel(colour.b);
    const toHex = (n) => n.toString(16).padStart(2, '0');
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function clampLevel(level) {
    const number = Math.round(Number(level));
    if (!Number.isFinite(number)) {
        return 0;
    }
    return Math.min(MAX_LEVEL, Math.max(0, number));
}

export function fadeCommand(light, level, fadeMs = DEFAULT_FADE_MS) {
    const address = channelAddress(light);
    if (!address) {
        return null;
    }
    const fade = Math.max(0, Math.round(Number(fadeMs) || 0));
    const name = address.family === 'DMX' ? 'DMXFADE' : 'CHANFADE';
    return `$${name},${address.addr},${address.devcode},${address.chan},${clampLevel(level)},${fade};`;
}

export function colourFadeCommand(light, colour, fadeMs = DEFAULT_FADE_MS) {
    const address = channelAddress(light);
    if (!address || !isColourCircuit(light && light.circuit)) {
        return null;
    }
    const wrgb = formatWrgb(light.circuit, colour);
    if (!parseWrgb(wrgb)) {
        return null;
    }
    const fade = Math.max(0, Math.round(Number(fadeMs) || 0));
    const name = address.family === 'DMX' ? 'DMXRGBCOLRFADE' : 'CHANRGBCOLRFADE';
    return `$${name},${address.addr},${address.devcode},${address.chan},${wrgb},${fade};`;
}

export function levelToPercent(level) {
    return Math.round((clampLevel(level) * 100) / MAX_LEVEL);
}

export function percentToLevel(percent) {
    const number = Math.min(100, Math.max(0, Number(percent) || 0));
    return clampLevel((number * MAX_LEVEL) / 100);
}

export function reportMatchesLight(light, report) {
    const address = channelAddress(light);
    return Boolean(
        address && report && address.addr === report.addr && address.devcode === report.devcode && address.chan === report.chan
    );
}

function numbers(parts) {
    const values = parts.map((part) => (/^\d+$/.test(part.trim()) ? Number(part.trim()) : NaN));
    return values.every(Number.isFinite) ? values : null;
}

// Turns a gateway message into a channel report, or null for anything that is not about a channel.
// Reports: level / stopped / status / colour, plus addr/devcode/chan.
export function parseChannelMessage(message) {
    const text = String(message || '').trim();
    if (!text.startsWith('!')) {
        return null;
    }
    const [id, ...rest] = text.replace(/;$/, '').slice(1).split(',');
    const name = id.toUpperCase();

    if (
        name === 'CHANLEVELX'
        || name === 'CHANLEVEL'
        || name === 'CHANFADE'
        || name === 'DMXLEVELX'
        || name === 'DMXLEVEL'
        || name === 'DMXFADE'
    ) {
        const values = numbers(rest.slice(0, 4));
        if (!values || values.length < 4) {
            return null;
        }
        const [addr, devcode, chan, level] = values;
        return { type: 'level', addr, devcode, chan, level: clampLevel(level) };
    }
    if (name === 'CHANSTOP' || name === 'DMXSTOP') {
        const values = numbers(rest.slice(0, 3));
        if (!values || values.length < 3) {
            return null;
        }
        const [addr, devcode, chan] = values;
        return { type: 'stopped', addr, devcode, chan };
    }
    if (name === 'CHANERR' || name === 'DMXERR') {
        const values = numbers(rest.slice(0, 4));
        if (!values || values.length < 4) {
            return null;
        }
        const [addr, devcode, chan, status] = values;
        return { type: 'status', addr, devcode, chan, status };
    }
    if (name === 'CHANRGBCOLR' || name === 'CHANRGBPLAY' || name === 'DMXRGBCOLR' || name === 'DMXRGBPLAY') {
        const values = numbers(rest.slice(0, 3));
        if (!values || values.length < 3 || rest.length < 5) {
            return null;
        }
        const [addr, devcode, chan] = values;
        const colour = parseWrgb(rest[4]);
        if (!colour) {
            return null;
        }
        return { type: 'colour', addr, devcode, chan, colour: colour.hex, playing: name.endsWith('PLAY') };
    }
    return null;
}

export function dinIntChannelOptions() {
    const options = [];
    for (let i = 1; i <= 8; i += 1) {
        options.push({ value: String(i), label: `Channel ${i}` });
    }
    for (let i = 1; i <= 6; i += 1) {
        options.push({ value: `dmx${i}`, label: `Extra DMX zone ${i}` });
    }
    return options;
}

export function channelOptionsForDevice(deviceId) {
    const code = parseBounded(deviceId, LIMITS.devcode);
    if (code === DIN_INT_DEVICE_CODE) {
        return dinIntChannelOptions();
    }
    return null;
}
