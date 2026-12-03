// Wall plate on the plan: MBus addr + device code, layout (2/5/7/10), live button
// colours/names from the gateway. Documented messages (Vol 1 §6.4 / §7.4, Vol 2 EVTDIS):
//   ?PLATENAMES / !PLATENAME     discovery (addr, style, area, name)
//   ?BTNCOLR / !BTNCOLR          on-colour palette index → UI RGB (also via ?BTN)
//   ?BTNTEXT / !BTNTEXT          button name (also via ?BTN / EVTDIS)
//   ?BTNSTYLE / !BTNSTYLE        optional name fallback when BTNTEXT is blank
//   $BTNSTATE                    Press-on / Short-press / Hold-on / Hold-off / Release-off
//   $EVTDIS,1;                   plate display events (!BTNCOLR / !BTNTEXT)

export const ENABLE_DISPLAY_EVENTS = '$EVTDIS,1;';

export const PLATE_LAYOUTS = [
    // Relative to the 10-btn SGP photo (left 1–4 + OFF; right 5–8 + bottom):
    // 2: left top + OFF only · 5: full left · 7: full left + right 2nd & 4th (6, 8) · 10: full.
    { id: '2', label: '2 button', buttons: [1, 9] },
    { id: '5', label: '5 button', buttons: [1, 2, 3, 4, 9] },
    { id: '7', label: '7 button', buttons: [1, 2, 3, 4, 6, 8, 9] },
    { id: '10', label: '10 button', buttons: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] },
];

const LAYOUT_BY_ID = new Map(PLATE_LAYOUTS.map((layout) => [layout.id, layout]));

/** Full SGP55 grid slots (left column then right), matching Vol 1 §7.1.3. */
export const PLATE_GRID_SLOTS = [1, 2, 3, 4, 9, 5, 6, 7, 8, 10];

export const BUTTON_EVENTS = {
    RELEASE_OFF: 0,
    PRESS_ON: 1,
    HOLD_ON: 2,
    SHORT_PRESS: 5,
    HOLD_OFF: 6,
};

/**
 * Pointer hold threshold before injecting Hold-on.
 * Real plates use fixed Close/Hold times on the module; the app approximates Hold-on
 * after this delay from Press-on (Vol 1 §7.4.3 / Vol 2 §6.4.2).
 */
export const BUTTON_HOLD_MS = 500;

const BUTTON_EVENT_CODES = new Set(Object.values(BUTTON_EVENTS));

// Vol 1 “eDIN Button Palette Colours”.
export const BUTTON_PALETTE = [
    { code: 0, name: 'Black', hex: '#111418' },
    { code: 1, name: 'White', hex: '#f4f7fb' },
    { code: 2, name: 'Red', hex: '#e24b4b' },
    { code: 3, name: 'Green', hex: '#3fbf6a' },
    { code: 4, name: 'Blue', hex: '#3d7ee8' },
    { code: 5, name: 'Orange', hex: '#f08a2a' },
    { code: 6, name: 'Cyan', hex: '#2ec4c7' },
    { code: 7, name: 'Magenta', hex: '#c44ec7' },
    { code: 8, name: 'Yellow', hex: '#e6d035' },
    { code: 9, name: 'DimWhite', hex: '#9aa3ad' },
    { code: 10, name: 'DimRed', hex: '#8a3030' },
    { code: 11, name: 'DimGreen', hex: '#2f6f45' },
    { code: 12, name: 'DimBlue', hex: '#2a4f8a' },
    { code: 13, name: 'DimOrange', hex: '#8a5420' },
    { code: 14, name: 'DimCyan', hex: '#22797a' },
    { code: 15, name: 'DimMagenta', hex: '#6f3072' },
    { code: 16, name: 'DimYellow', hex: '#8a7d28' },
];

const PALETTE_BY_CODE = new Map(BUTTON_PALETTE.map((entry) => [entry.code, entry]));

export const PLATE_DEVICE_CODES = [
    { code: 1, product: 'EVO-LCD-55', label: 'LCD wall plate' },
    { code: 2, product: 'EVO-SGP-xx', label: 'SGP / Coolbrium / Icon plate' },
    { code: 21, product: 'EVO-RD-00-04', label: 'Rotary plate' },
];

const MAX_ADDR = 511;
const MAX_BTN = 10;

export function normalizePlateLayout(value) {
    const id = String(value ?? '').trim();
    return LAYOUT_BY_ID.has(id) ? id : '5';
}

export function layoutButtons(layoutId) {
    const layout = LAYOUT_BY_ID.get(normalizePlateLayout(layoutId));
    return layout.buttons.slice();
}

export function layoutLabel(layoutId) {
    return LAYOUT_BY_ID.get(normalizePlateLayout(layoutId)).label;
}

export function plateAddress(plate) {
    const text = String((plate && plate.address) ?? (plate && plate.module) ?? '').trim();
    if (!/^\d+$/.test(text)) {
        return null;
    }
    const number = Number(text);
    return number >= 1 && number <= MAX_ADDR ? number : null;
}

export function plateDeviceCode(plate) {
    const text = String((plate && plate.deviceId) ?? '').trim();
    if (!/^\d+$/.test(text)) {
        return null;
    }
    const number = Number(text);
    return number >= 1 && number <= 255 ? number : null;
}

export function formatPlateAddress(value) {
    const addr = plateAddress({ address: value });
    return addr === null ? '' : String(addr).padStart(3, '0');
}

export function describePlate(plate) {
    const addr = plateAddress(plate);
    const device = plateDeviceCode(plate);
    if (addr === null || device === null) {
        return 'No plate address assigned';
    }
    return `Plate ${String(addr).padStart(3, '0')} · device ${String(device).padStart(2, '0')} · ${layoutLabel(plate && plate.layout)}`;
}

export function paletteColour(code) {
    const number = Number(code);
    if (!Number.isInteger(number) || number < 0) {
        return withRgb(PALETTE_BY_CODE.get(0));
    }
    return withRgb(PALETTE_BY_CODE.get(number) || {
        code: number,
        name: `Colour ${number}`,
        hex: '#5a6570',
    });
}

function withRgb(entry) {
    if (!entry) {
        return { code: 0, name: 'Black', hex: '#111418', rgb: { r: 17, g: 20, b: 24 } };
    }
    return { ...entry, rgb: hexToRgb(entry.hex) };
}

function hexToRgb(hex) {
    const text = String(hex || '').replace('#', '');
    if (!/^[0-9a-fA-F]{6}$/.test(text)) {
        return { r: 90, g: 101, b: 112 };
    }
    const value = Number.parseInt(text, 16);
    return {
        r: (value >> 16) & 255,
        g: (value >> 8) & 255,
        b: value & 255,
    };
}

/** NPU on-colour as CSS `rgb(r, g, b)` for button faces. */
export function paletteCssRgb(code) {
    const { r, g, b } = paletteColour(code).rgb;
    return `rgb(${r}, ${g}, ${b})`;
}

/** CSS colour for the centre On-colour slit (BTNCOLR). */
export function buttonPotColour(paletteCode) {
    return paletteCssRgb(paletteCode);
}

/**
 * Always two columns so 2/5-btn keys sit on the left like the 10-btn left column
 * (not a centred single column). Empty slots preserve photo positions:
 * 2 = left top + OFF; 5 = full left; 7 = left + right 2nd/4th.
 */
export function plateColumnLayout(layoutId) {
    const active = new Set(layoutButtons(layoutId));
    const leftStack = [1, 2, 3, 4].filter((btn) => active.has(btn));
    const rightStack = [5, 6, 7, 8].filter((btn) => active.has(btn));
    return {
        columns: [
            {
                id: 'left',
                stack: leftStack,
                // Keep empty stack slots so 2-btn still sits at top with OFF below.
                stackSlots: [1, 2, 3, 4],
                bottom: active.has(9) ? 9 : null,
            },
            {
                id: 'right',
                stack: rightStack,
                // Empty 5/7 slots put active 6/8 on the 2nd and 4th photo rows.
                stackSlots: [5, 6, 7, 8],
                bottom: active.has(10) ? 10 : null,
            },
        ],
    };
}

/** Left-column SGP buttons (1–4 + OFF/9). */
export const PLATE_LEFT_BUTTONS = new Set([1, 2, 3, 4, 9]);

/** Which side a button’s name callout sits on. */
export function plateCalloutSide(btn) {
    return PLATE_LEFT_BUTTONS.has(Number(btn)) ? 'left' : 'right';
}

/**
 * Name-callout descriptors for a layout — one per active button.
 * Side follows the real SGP columns (2/5 left-only; 7/10 use right when present).
 * @returns {{ btn: number, side: 'left'|'right' }[]}
 */
export function plateCallouts(layoutId) {
    return layoutButtons(layoutId).map((btn) => ({
        btn,
        side: plateCalloutSide(btn),
    }));
}

/** Prefer BTNTEXT; fall back to BTNSTYLE name when text is blank. */
export function buttonDisplayName(face, btnNum) {
    const text = String((face && face.text) || '').trim();
    if (text) {
        return text;
    }
    const styleName = String((face && face.name) || '').trim();
    if (styleName) {
        return styleName;
    }
    const btn = Number(btnNum ?? (face && face.btn));
    return Number.isInteger(btn) && btn > 0 ? `Button ${btn}` : 'Button';
}

export function styleQuery(plate) {
    const addr = plateAddress(plate);
    const device = plateDeviceCode(plate);
    if (addr === null || device === null) {
        return null;
    }
    return `?BTNSTYLE,${addr},${device},ALL;`;
}

export function colourQuery(plate) {
    const addr = plateAddress(plate);
    const device = plateDeviceCode(plate);
    if (addr === null || device === null) {
        return null;
    }
    return `?BTNCOLR,${addr},${device},ALL;`;
}

export function textQuery(plate) {
    const addr = plateAddress(plate);
    const device = plateDeviceCode(plate);
    if (addr === null || device === null) {
        return null;
    }
    return `?BTNTEXT,${addr},${device},ALL;`;
}

/** Combined status query — returns ERR/STATE/COLR/TEXT for every button. */
export function statusQuery(plate) {
    const addr = plateAddress(plate);
    const device = plateDeviceCode(plate);
    if (addr === null || device === null) {
        return null;
    }
    return `?BTN,${addr},${device},ALL;`;
}

/**
 * Inject one button input event (Vol 1 §7.4.3):
 * `$BTNSTATE,<addr>,<devcode>,<btn-num>,<event>;`
 * Events: 0 Release-off · 1 Press-on · 2 Hold-on · 5 Short-press · 6 Hold-off
 */
export function pressCommand(plate, btnNum, event = BUTTON_EVENTS.PRESS_ON) {
    const addr = plateAddress(plate);
    const device = plateDeviceCode(plate);
    const btn = Number(btnNum);
    if (addr === null || device === null || !Number.isInteger(btn) || btn < 1 || btn > MAX_BTN) {
        return null;
    }
    const eventCode = Number(event);
    if (!BUTTON_EVENT_CODES.has(eventCode)) {
        return null;
    }
    return `$BTNSTATE,${addr},${device},${btn},${eventCode};`;
}

/** Pointer down: Press-on (Vol 1 §7.4.3). */
export function pressOnCommand(plate, btnNum) {
    return pressCommand(plate, btnNum, BUTTON_EVENTS.PRESS_ON);
}

/** After hold threshold while still down: Hold-on. */
export function holdOnCommand(plate, btnNum) {
    return pressCommand(plate, btnNum, BUTTON_EVENTS.HOLD_ON);
}

/**
 * Pointer up / cancel event pair (Vol 1 §7.4.3):
 * - short: Short-press then Release-off
 * - held (after Hold-on): Hold-off then Release-off
 * @returns {string[]|null}
 */
export function releaseCommands(plate, btnNum, { held = false } = {}) {
    const mid = pressCommand(
        plate,
        btnNum,
        held ? BUTTON_EVENTS.HOLD_OFF : BUTTON_EVENTS.SHORT_PRESS
    );
    const release = pressCommand(plate, btnNum, BUTTON_EVENTS.RELEASE_OFF);
    if (!mid || !release) {
        return null;
    }
    return [mid, release];
}

/**
 * Pointer up / cancel as one gateway body (same order as {@link releaseCommands}).
 * Prefer {@link releaseCommands} when TX should be logged per event.
 */
export function releaseCommand(plate, btnNum, { held = false } = {}) {
    const parts = releaseCommands(plate, btnNum, { held });
    return parts ? parts.join('') : null;
}

/** Full short-press mimic in one shot (tests / non-interactive callers). */
export function shortPressCommand(plate, btnNum) {
    const press = pressOnCommand(plate, btnNum);
    const release = releaseCommand(plate, btnNum, { held: false });
    if (!press || !release) {
        return null;
    }
    return `${press}${release}`;
}

/** Full hold-and-release mimic in one shot. */
export function holdPressCommand(plate, btnNum) {
    const press = pressOnCommand(plate, btnNum);
    const hold = holdOnCommand(plate, btnNum);
    const release = releaseCommand(plate, btnNum, { held: true });
    if (!press || !hold || !release) {
        return null;
    }
    return `${press}${hold}${release}`;
}

/**
 * Interactive live mimic timeline (docs Vol 1 §7.4.3):
 * short → Press-on; then Short-press + Release-off on up
 * hold  → Press-on; Hold-on after {@link BUTTON_HOLD_MS}; then Hold-off + Release-off on up
 */
export function describeButtonPressTx(plate, btnNum) {
    const press = pressOnCommand(plate, btnNum);
    const hold = holdOnCommand(plate, btnNum);
    const shortRelease = releaseCommands(plate, btnNum, { held: false });
    const holdRelease = releaseCommands(plate, btnNum, { held: true });
    if (!press || !hold || !shortRelease || !holdRelease) {
        return null;
    }
    return {
        pressOn: press,
        holdOn: hold,
        shortRelease,
        holdRelease,
        shortSequence: [press, ...shortRelease],
        holdSequence: [press, hold, ...holdRelease],
        holdMs: BUTTON_HOLD_MS,
    };
}

export function reportMatchesPlate(plate, report) {
    const addr = plateAddress(plate);
    const device = plateDeviceCode(plate);
    if (addr === null || device === null || !report) {
        return false;
    }
    return report.addr === addr && report.devcode === device;
}

function numbers(parts) {
    const values = parts.map((part) => (/^\d+$/.test(String(part).trim()) ? Number(String(part).trim()) : NaN));
    return values.every(Number.isFinite) ? values : null;
}

/**
 * Parse gateway button/plate replies into a report, or null.
 * @returns {{ type: string, addr: number, devcode: number, btn?: number, colour?: number, text?: string, name?: string, icon?: number, style?: number }|null}
 */
export function parsePlateMessage(message) {
    const text = String(message || '').trim();
    if (!text.startsWith('!')) {
        return null;
    }
    const [id, ...rest] = text.replace(/;$/, '').slice(1).split(',');
    const name = id.toUpperCase();

    if (name === 'BTNCOLR') {
        const values = numbers(rest.slice(0, 4));
        if (!values || values.length < 4) {
            return null;
        }
        const [addr, devcode, btn, colour] = values;
        return { type: 'colour', addr, devcode, btn, colour };
    }
    if (name === 'BTNTEXT') {
        const values = numbers(rest.slice(0, 3));
        if (!values || values.length < 3) {
            return null;
        }
        const [addr, devcode, btn] = values;
        return { type: 'text', addr, devcode, btn, text: rest.slice(3).join(',') };
    }
    if (name === 'BTNSTYLE') {
        const values = numbers(rest.slice(0, 5));
        if (!values || values.length < 5) {
            return null;
        }
        const [addr, devcode, btn, icon, style] = values;
        return {
            type: 'style',
            addr,
            devcode,
            btn,
            icon,
            style,
            name: rest.slice(5).join(','),
        };
    }
    if (name === 'BTNSTATE' || name === 'BTNERR') {
        const values = numbers(rest.slice(0, 4));
        if (!values || values.length < 4) {
            return null;
        }
        const [addr, devcode, btn, value] = values;
        return {
            type: name === 'BTNSTATE' ? 'state' : 'error',
            addr,
            devcode,
            btn,
            value,
        };
    }
    if (name === 'PLATENAME') {
        const values = numbers(rest.slice(0, 5));
        if (!values || values.length < 5) {
            return null;
        }
        const [addr, devcode, plateStyle, access, area] = values;
        return {
            type: 'plate',
            addr,
            devcode,
            plateStyle,
            access,
            area,
            name: rest.slice(5).join(','),
        };
    }
    return null;
}

/** Demo button faces when no NPU is connected. */
export function demoButtonFaces(plate) {
    const layout = normalizePlateLayout(plate && plate.layout);
    const buttons = layoutButtons(layout);

    // Demo 10-btn plate: numeric keypad, all blue On-colour slits (active/set mode → sticky green).
    if (layout === '10') {
        return buttons.map((btn) => {
            const text = btn === 9 ? 'Off' : btn === 10 ? 'All On' : String(btn);
            return {
                btn,
                name: text,
                text,
                colour: 4, // Blue
                demoKeypad: true,
            };
        });
    }

    const names = {
        1: 'Day',
        2: 'Evening',
        3: 'Night',
        4: 'Raise',
        5: 'Lower',
        6: 'Task',
        7: 'Party',
        8: 'Away',
        9: 'Off',
        10: 'All On',
    };
    // Smaller demo plates keep scene-style captions with cyan/blue legends.
    const colours = {
        1: 6,
        2: 4,
        3: 6,
        4: 14,
        5: 6,
        6: 4,
        7: 6,
        8: 12,
        9: 6,
        10: 6,
    };
    return buttons.map((btn) => ({
        btn,
        name: names[btn] || `Btn ${btn}`,
        text: names[btn] || `Btn ${btn}`,
        colour: colours[btn] ?? 9,
    }));
}
