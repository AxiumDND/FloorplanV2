// PIR / occupancy input channels (Vol 1 §7.6.1, Vol 2 §3 / §6.4.3).
// Query:  ?INP,<addr>,<devcode>,<chan> → !INPPIR (0 empty / 1 occupied)
// Events: $EVTCIN,1; → !INPPIR,<addr>,<devcode>,<chan>,<new-state>;

export const ENABLE_CONTACT_EVENTS = '$EVTCIN,1;';

/** Device codes commonly hosting PIR / occupancy inputs. */
export const SENSOR_DEVICE_CODES = [
    { code: 24, product: 'ECO_MULTISENSOR', label: 'eDIN Multi-sensor' },
    { code: 15, product: 'DIN-INT-00-08', label: 'eDIN 8 channel IO module' },
    { code: 9, product: 'EVO-INT-CI-xx', label: 'Evo Contact Input module' },
];

/** Event / override states from Vol 2 §6.4.3 “Change in PIR input state”. */
export const PIR_EVENT_STATES = Object.freeze({
    EMPTY: 0,
    TRIGGERED_ON: 1,
    TIMEOUT_OFF: 2,
    SET_ON: 3,
    CLEARED_OFF: 5,
});

const MAX_ADDR = 511;
const MAX_DEV = 255;
const MAX_CHAN = 255;

function parseBounded(value, max) {
    const text = String(value ?? '').trim();
    if (!/^\d+$/.test(text)) {
        return null;
    }
    const number = Number(text);
    if (!Number.isInteger(number) || number < 1 || number > max) {
        return null;
    }
    return number;
}

export function formatSensorAddress(value) {
    const text = String(value ?? '').trim();
    if (!/^\d+$/.test(text)) {
        return '';
    }
    const number = Number(text);
    if (number < 1 || number > MAX_ADDR) {
        return '';
    }
    return String(number).padStart(3, '0');
}

export function sensorAddress(sensor) {
    const addr = parseBounded(sensor && (sensor.address ?? sensor.module), MAX_ADDR);
    const devcode = parseBounded(sensor && sensor.deviceId, MAX_DEV);
    const chan = parseBounded(sensor && sensor.channel, MAX_CHAN);
    if (addr === null || devcode === null || chan === null) {
        return null;
    }
    return { addr, devcode, chan };
}

export function describeSensor(sensor) {
    const address = sensorAddress(sensor);
    if (!address) {
        return 'No address assigned';
    }
    // PIR plan objects always bind input channel 1; keep chan in the wire query only.
    return `Address ${String(address.addr).padStart(3, '0')} / Device ${address.devcode}`;
}

/** HTTP / TCP query to seed occupancy (`?INP`). */
export function statusQuery(sensor) {
    const address = sensorAddress(sensor);
    if (!address) {
        return null;
    }
    return `?INP,${address.addr},${address.devcode},${address.chan};`;
}

/**
 * Collapse gateway PIR codes to a binary Occupied/Empty UI flag.
 * Query: 0 empty / 1 occupied. Events: 1 Triggered-On + 3 Set-On → Occupied;
 * 0 Empty, 2 Timeout-Off, 5 Cleared-Off → Empty. UI never shows the finer states.
 */
export function isOccupiedState(state) {
    const code = Number(state);
    return code === PIR_EVENT_STATES.TRIGGERED_ON || code === PIR_EVENT_STATES.SET_ON;
}

export function reportMatchesSensor(sensor, report) {
    const address = sensorAddress(sensor);
    return Boolean(
        address
        && report
        && address.addr === report.addr
        && address.devcode === report.devcode
        && address.chan === report.chan
    );
}

function numbers(parts) {
    const values = parts.map((part) => (/^\d+$/.test(String(part).trim()) ? Number(String(part).trim()) : NaN));
    return values.every(Number.isFinite) ? values : null;
}

/**
 * Parse !INPPIR / !INPERR into a report, or null.
 * Query replies may include status-code before state; events often send only new-state.
 */
export function parseSensorMessage(message) {
    const text = String(message || '').trim();
    if (!text.startsWith('!')) {
        return null;
    }
    const [id, ...rest] = text.replace(/;$/, '').slice(1).split(',');
    const name = id.toUpperCase();

    if (name === 'INPERR') {
        const values = numbers(rest.slice(0, 4));
        if (!values || values.length < 4) {
            return null;
        }
        const [addr, devcode, chan, status] = values;
        return { type: 'status', addr, devcode, chan, status };
    }

    if (name !== 'INPPIR') {
        return null;
    }

    const values = numbers(rest);
    if (!values || values.length < 4) {
        return null;
    }
    const [addr, devcode, chan] = values;
    // !INPPIR,addr,dev,chan,state  OR  !INPPIR,addr,dev,chan,status,state
    let state;
    let status = null;
    if (values.length >= 5) {
        status = values[3];
        state = values[4];
    } else {
        state = values[3];
    }
    return {
        type: 'pir',
        addr,
        devcode,
        chan,
        state,
        status,
        occupied: isOccupiedState(state),
    };
}

export function formatSensorDeviceOption(item) {
    return `${String(item.code).padStart(2, '0')} — ${item.product}`;
}
