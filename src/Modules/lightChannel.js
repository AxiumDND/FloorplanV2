// A light on the plan is one lighting channel of the connected eDIN+ system.
// It is identified by the three values the gateway Channel / DALI / DMX APIs use:
// <addr>,<devcode>,<chan-or-dali-or-zone>
// (light.module = MBus address, light.deviceId = module device code,
//  light.channel = channel number, daliN, or Extra DMX zone dmxN).
//
// Documented gateway messages (docs/gateway-interface.md 7.2/7.3/7.5, vol 2 chapters 3 and 6):
//   $CHANFADE / $DALIFADE / $DMXFADE,<addr>,<devcode>,<n>,<level>,<fadetime(ms)>;
//   $CHANRGBCOLRFADE / $DMXRGBCOLRFADE,<addr>,<devcode>,<n>,#<wrgb>,<fadetime(ms)>;
//   $CHANTWCOLRFADE / $DMXTWCOLRFADE,<addr>,<devcode>,<n>,#<kelvin>K,<fadetime(ms)>;
//   ?CHAN / ?DALI / ?DMX,<addr>,<devcode>,<n>;   (status — discovers colour/TW; §7.5.5)
//   ?CHANLEVELX / ?DALILEVELX / ?DMXLEVELX,<addr>,<devcode>,<n>;
//   ?CHANRGB / ?DMXRGB,<addr>,<devcode>,<n>;
//   ?CHANTW / ?DMXTW,<addr>,<devcode>,<n>;
//   !CHAN* / !DALI* / !DMX* level, stop, err, colour, and TW events

export const MAX_LEVEL = 255;
export const DEFAULT_FADE_MS = 500;
export const ENABLE_OUTPUT_EVENTS = '$EVTOUT,1;';
export const DIN_INT_DEVICE_CODE = 15;
export const UBC_DEVICE_CODES = Object.freeze([17, 145]);
export const UBC_IO_CHANNEL_COUNT = 4;
export const UBC_DALI_CHANNEL_COUNT = 64;

const LIMITS = {
    addr: [1, 511],
    devcode: [1, 255],
    chan: [1, 999],
};

// Ordinary CHAN channel counts for common output modules (edit dropdown).
const DEVICE_CHAN_COUNTS = Object.freeze({
    12: 8, // DIN-02-08
    13: 4, // DIN-03-04-TE
    14: 4, // DIN-03-04
    16: 4, // DIN-RP-05-04
    18: 8, // DIN-DBM-00-08
    144: 4, // DIN-RP-05-04 mains sync
});

function parseBounded(value, [min, max]) {
    const text = String(value ?? '').trim();
    if (!/^\d+$/.test(text)) {
        return null;
    }
    const number = Number(text);
    return number >= min && number <= max ? number : null;
}

export function isUbcDevice(deviceId) {
    const code = parseBounded(deviceId, LIMITS.devcode);
    return code !== null && UBC_DEVICE_CODES.includes(code);
}

function isPrefixedSlot(value) {
    const text = String(value ?? '').trim().toLowerCase();
    return text.startsWith('dmx') || text.startsWith('dali');
}

// Extra DMX zones on DIN-INT are stored as dmx1…dmx6 → DMX zone-num 1–6 (docs 7.2 / 7.5).
// UBC Mode DALI channels are stored as dali1…dali64 → DALI dali-num (docs 7.1 / 7.2).
// Plain digits are CHAN channels (IO / dimmer channels, or free-text on other devices).
export function parseChannelField(value) {
    const text = String(value ?? '').trim().toLowerCase();
    const dmx = text.match(/^dmx([1-6])$/);
    if (dmx) {
        const index = Number(dmx[1]);
        return {
            family: 'DMX',
            chan: index,
            label: `Extra DMX zone ${index}`,
        };
    }
    const dali = text.match(/^dali([1-9]\d{0,2})$/);
    if (dali) {
        const index = Number(dali[1]);
        if (index < 1 || index > LIMITS.chan[1]) {
            return null;
        }
        return {
            family: 'DALI',
            chan: index,
            label: `DALI channel ${index}`,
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

export function usesDaliProtocol(light) {
    return commandFamily(light) === 'DALI';
}

function fadeMessageName(family) {
    if (family === 'DMX') {
        return 'DMXFADE';
    }
    if (family === 'DALI') {
        return 'DALIFADE';
    }
    return 'CHANFADE';
}

function levelQueryName(family) {
    if (family === 'DMX') {
        return 'DMXLEVELX';
    }
    if (family === 'DALI') {
        return 'DALILEVELX';
    }
    return 'CHANLEVELX';
}

function familyFromMessageName(name) {
    if (name.startsWith('DALI')) {
        return 'DALI';
    }
    if (name.startsWith('DMX')) {
        return 'DMX';
    }
    if (name.startsWith('CHAN')) {
        return 'CHAN';
    }
    return null;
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
    return `?${levelQueryName(address.family)},${address.addr},${address.devcode},${address.chan};`;
}

/**
 * Request output status (`?CHAN` / `?DMX` / `?DALI`) — docs §7.3 / §7.5.5.
 * Replies include level plus optional `!…RGBCOLR` / `!…TWCOLR` when the fixture
 * is colour or tuneable white (there is no dedicated “is this colour?” query).
 */
export function statusQuery(light) {
    const address = channelAddress(light);
    if (!address) {
        return null;
    }
    return `?${address.family},${address.addr},${address.devcode},${address.chan};`;
}

// Colour-only status query for RGB / RGBW channels (docs 7.5.3). Addressable DALI uses level only.
export function colourQuery(light) {
    const address = channelAddress(light);
    if (!address || address.family === 'DALI') {
        return null;
    }
    const prefix = address.family === 'DMX' ? 'DMXRGB' : 'CHANRGB';
    return `?${prefix},${address.addr},${address.devcode},${address.chan};`;
}

/** TW colour-temperature status query (docs 7.5.4). Same channel as brightness; DALI addressable has no TW. */
export function twColourQuery(light) {
    const address = channelAddress(light);
    if (!address || address.family === 'DALI') {
        return null;
    }
    const prefix = address.family === 'DMX' ? 'DMXTW' : 'CHANTW';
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
    const compact = text.replace(/[\s_-]+/g, '');
    if (compact === 'tw' || compact === 'tuneable' || compact === 'tunable'
        || compact === 'tuneablewhite' || compact === 'tunablewhite') {
        return 'tw';
    }
    return 'dim';
}

export function isColourCircuit(value) {
    const kind = normalizeCircuit(value);
    return kind === 'rgb' || kind === 'rgbw';
}

export function isTwCircuit(value) {
    return normalizeCircuit(value) === 'tw';
}

/**
 * Gateway colour / TW “second side” kinds on the same addr/devcode/chan as brightness
 * (Vol 1 §6.5 / §7.5; scene forms SCN* in Vol 3):
 *   CHANRGBCOLR, DMXRGBCOLR, CHANRGBPLAY, DMXRGBPLAY,
 *   CHANTWCOLR, DMXTWCOLR
 * Live control uses *RGBCOLRFADE / *TWCOLRFADE (and *RGBPLAYFADE for sequences).
 */
export const COLOUR_SIDE_KINDS = Object.freeze([
    'CHANRGBCOLR',
    'DMXRGBCOLR',
    'CHANRGBPLAY',
    'DMXRGBPLAY',
    'CHANTWCOLR',
    'DMXTWCOLR',
]);

/** RGB / RGBW fixtures: one channel → brightness (level) + RGB colour sides. */
export function hasColourChannelPair(light) {
    return isColourCircuit(light && light.circuit) && channelAddress(light) !== null;
}

/** TW fixtures: one channel → brightness (level) + colour-temperature sides. */
export function hasTwChannelPair(light) {
    return isTwCircuit(light && light.circuit) && channelAddress(light) !== null;
}

/** Either colour or TW circuit with a bound channel (dual-control pair). */
export function hasDualChannelSides(light) {
    return hasColourChannelPair(light) || hasTwChannelPair(light);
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
    return `$${fadeMessageName(address.family)},${address.addr},${address.devcode},${address.chan},${clampLevel(level)},${fade};`;
}

export function colourFadeCommand(light, colour, fadeMs = DEFAULT_FADE_MS) {
    const address = channelAddress(light);
    // Colour fade exists for CHAN / DMX only (docs 7.5.1); addressable DALI is level-only.
    if (!address || address.family === 'DALI' || !isColourCircuit(light && light.circuit)) {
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

/** Set TW colour temperature on the same channel as brightness (docs 7.5.2). */
export function twColourFadeCommand(light, kelvinOrPreset, fadeMs = DEFAULT_FADE_MS) {
    const address = channelAddress(light);
    if (!address || address.family === 'DALI' || !isTwCircuit(light && light.circuit)) {
        return null;
    }
    const token = formatTwColourToken(kelvinOrPreset);
    if (!token) {
        return null;
    }
    const fade = Math.max(0, Math.round(Number(fadeMs) || 0));
    const name = address.family === 'DMX' ? 'DMXTWCOLRFADE' : 'CHANTWCOLRFADE';
    return `$${name},${address.addr},${address.devcode},${address.chan},${token},${fade};`;
}

/** Normalize a Kelvin / preset token for TW commands (`#2700K` or 48–63). */
export function formatTwColourToken(value) {
    const text = String(value || '').trim();
    if (!text) {
        return null;
    }
    const kelvin = /^#?(\d{3,4})K$/i.exec(text);
    if (kelvin) {
        const number = Number(kelvin[1]);
        if (number >= 1000 && number <= 10000) {
            return `#${number}K`;
        }
        return null;
    }
    if (/^\d+$/.test(text)) {
        const number = Number(text);
        if (number >= 48 && number <= 63) {
            return String(number).padStart(3, '0');
        }
        if (number >= 1000 && number <= 10000) {
            return `#${number}K`;
        }
    }
    return null;
}

export function parseTwColourToken(value) {
    const token = formatTwColourToken(value);
    if (!token) {
        return null;
    }
    if (token.startsWith('#')) {
        return { kind: 'kelvin', value: Number(token.slice(1, -1)), token };
    }
    return { kind: 'preset', value: Number(token), token };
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
        address
        && report
        && address.addr === report.addr
        && address.devcode === report.devcode
        && address.chan === report.chan
        && (!report.family || address.family === report.family)
    );
}

function numbers(parts) {
    const values = parts.map((part) => (/^\d+$/.test(part.trim()) ? Number(part.trim()) : NaN));
    return values.every(Number.isFinite) ? values : null;
}

// Turns a gateway message into a channel report, or null for anything that is not about a channel.
// Reports: level / stopped / status / colour, plus addr/devcode/chan/family.
export function parseChannelMessage(message) {
    const text = String(message || '').trim();
    if (!text.startsWith('!')) {
        return null;
    }
    const [id, ...rest] = text.replace(/;$/, '').slice(1).split(',');
    const name = id.toUpperCase();
    const family = familyFromMessageName(name);

    if (
        name === 'CHANLEVELX'
        || name === 'CHANLEVEL'
        || name === 'CHANFADE'
        || name === 'DALILEVELX'
        || name === 'DALILEVEL'
        || name === 'DALIFADE'
        || name === 'DMXLEVELX'
        || name === 'DMXLEVEL'
        || name === 'DMXFADE'
    ) {
        const values = numbers(rest.slice(0, 4));
        if (!values || values.length < 4) {
            return null;
        }
        const [addr, devcode, chan, level] = values;
        return { type: 'level', family, addr, devcode, chan, level: clampLevel(level) };
    }
    if (name === 'CHANSTOP' || name === 'DALISTOP' || name === 'DMXSTOP') {
        const values = numbers(rest.slice(0, 3));
        if (!values || values.length < 3) {
            return null;
        }
        const [addr, devcode, chan] = values;
        return { type: 'stopped', family, addr, devcode, chan };
    }
    if (name === 'CHANERR' || name === 'DALIERR' || name === 'DMXERR') {
        // Fixture-form !DALIERR,…,Fxx,… is advanced health; ignore here (not a Mode channel number).
        if (name === 'DALIERR' && rest[2] && !/^\d+$/.test(String(rest[2]).trim())) {
            return null;
        }
        const values = numbers(rest.slice(0, 4));
        if (!values || values.length < 4) {
            return null;
        }
        const [addr, devcode, chan, status] = values;
        return { type: 'status', family, addr, devcode, chan, status };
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
        return { type: 'colour', family, addr, devcode, chan, colour: colour.hex, playing: name.endsWith('PLAY') };
    }
    if (name === 'CHANTWCOLR' || name === 'DMXTWCOLR') {
        const values = numbers(rest.slice(0, 3));
        if (!values || values.length < 3 || rest.length < 5) {
            return null;
        }
        const [addr, devcode, chan] = values;
        const tw = parseTwColourToken(rest[4]);
        if (!tw) {
            return null;
        }
        return {
            type: 'tw',
            family,
            addr,
            devcode,
            chan,
            twColour: tw.token,
            kelvin: tw.kind === 'kelvin' ? tw.value : null,
            preset: tw.kind === 'preset' ? tw.value : Number(rest[3]) || null,
        };
    }
    return null;
}

function chanOnlyOptions(count) {
    const options = [];
    for (let i = 1; i <= count; i += 1) {
        options.push({ value: String(i), label: `Channel ${i}` });
    }
    return options;
}

export function dinIntChannelOptions() {
    const options = chanOnlyOptions(8);
    for (let i = 1; i <= 6; i += 1) {
        options.push({ value: `dmx${i}`, label: `Extra DMX zone ${i}` });
    }
    return options;
}

// UBC: 4 configurable I/O as CHAN + Mode DALI channels 1–64 (up to one universe of fixtures).
export function ubcChannelOptions() {
    const options = chanOnlyOptions(UBC_IO_CHANNEL_COUNT);
    for (let i = 1; i <= UBC_DALI_CHANNEL_COUNT; i += 1) {
        options.push({ value: `dali${i}`, label: `DALI channel ${i}` });
    }
    return options;
}

export function channelOptionsForDevice(deviceId) {
    const code = parseBounded(deviceId, LIMITS.devcode);
    if (code === DIN_INT_DEVICE_CODE) {
        return dinIntChannelOptions();
    }
    if (code !== null && UBC_DEVICE_CODES.includes(code)) {
        return ubcChannelOptions();
    }
    if (code !== null && DEVICE_CHAN_COUNTS[code]) {
        return chanOnlyOptions(DEVICE_CHAN_COUNTS[code]);
    }
    return null;
}

export function channelSelectPrompt(deviceId) {
    const code = parseBounded(deviceId, LIMITS.devcode);
    if (code === DIN_INT_DEVICE_CODE) {
        return 'Choose a Channel or Extra DMX zone for DIN-INT-00-08.';
    }
    if (code !== null && UBC_DEVICE_CODES.includes(code)) {
        return 'Choose a Channel or DALI channel for DIN-UBC-01-05.';
    }
    if (code !== null && DEVICE_CHAN_COUNTS[code]) {
        return `Choose a Channel (1–${DEVICE_CHAN_COUNTS[code]}) for this device.`;
    }
    return 'Choose a channel for this device.';
}

export function isDeviceSpecificChannelValue(value) {
    return isPrefixedSlot(value);
}
