// eDIN+ / Evo device codes (devCode) offered when assigning a light's Device ID.
// Wall plates, sensors, and the MBus splitter are omitted — they are not lighting outputs.

export const DEVICE_CODES = [
    { code: 4, product: 'EVO-RP-03-02', label: 'Evo 2-channel Relay Module' },
    { code: 8, product: 'EVS-xxx', label: 'All Legacy Evo Slave Packs' },
    { code: 9, product: 'EVO-INT-CI-xx', label: 'Evo 4 & 8 channel Contact Input modules' },
    { code: 12, product: 'DIN-02-08', label: 'eDIN 2A 8 channel leading edge dimmer module' },
    { code: 13, product: 'DIN-03-04-TE', label: 'eDIN 3A 4 channel trailing edge dimmer module' },
    { code: 14, product: 'DIN-03-04', label: 'eDIN 3A 4 channel leading edge dimmer module' },
    { code: 15, product: 'DIN-INT-00-08', label: 'eDIN 8 channel IO module' },
    { code: 16, product: 'DIN-RP-05-04', label: 'eDIN 5A 4 channel relay module' },
    { code: 17, product: 'DIN-UBC-01-05', label: 'eDIN Universal Ballast Control module' },
    { code: 18, product: 'DIN-DBM-00-08', label: 'eDIN 8 channel Configurable Output module' },
    { code: 19, product: 'DIN-DCM-xxx', label: 'All eDIN Dimmer Packs' },
    { code: 144, product: 'DIN-RP-05-04', label: 'eDIN 5A 4 channel mains sync relay module' },
    { code: 145, product: 'DIN-UBC-01-05', label: 'eDIN Universal Ballast Control 2 module' },
];

/** Share the MBus address space but never drive light outputs (plates / sensor / splitter). */
export const NON_OUTPUT_DEVICE_CODES = Object.freeze([1, 2, 21, 24, 30]);

const CODE_SET = new Set(DEVICE_CODES.map((item) => item.code));
const NON_OUTPUT_SET = new Set(NON_OUTPUT_DEVICE_CODES);

export function isKnownDeviceCode(value) {
    const number = Number(String(value ?? '').trim());
    return Number.isInteger(number) && CODE_SET.has(number);
}

export function isNonOutputDeviceCode(value) {
    const number = Number(String(value ?? '').trim());
    return Number.isInteger(number) && NON_OUTPUT_SET.has(number);
}

export function formatDeviceOption(item) {
    return `${String(item.code).padStart(2, '0')} — ${item.product}`;
}

// MBus address is always shown/stored as three digits (001–511).
export function formatAddress(value) {
    const text = String(value ?? '').trim();
    if (!/^\d+$/.test(text)) {
        return '';
    }
    const number = Number(text);
    if (number < 1 || number > 511) {
        return '';
    }
    return String(number).padStart(3, '0');
}
