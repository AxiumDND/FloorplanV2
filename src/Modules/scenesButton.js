// A Scenes button on the plan is bound to one NPU area. Press opens a popover of
// that area’s scenes; picking one recalls like a scene button / Global tile.
// Label is always the area name (never a custom title).

const MAX_AREA = 99999;

/** Area number, or null when the button is not tied to a valid area yet. */
export function areaNumber(button) {
    const text = String((button && button.area) ?? '').trim();
    if (!/^\d+$/.test(text)) {
        return null;
    }
    const number = Number(text);
    return number >= 1 && number <= MAX_AREA ? number : null;
}

export function describeArea(button, areaName = '') {
    const area = areaNumber(button);
    if (area === null) {
        return 'No area assigned';
    }
    const name = String(areaName || '').trim();
    return name || `Area ${area}`;
}
