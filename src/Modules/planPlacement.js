// Percentage placement for newly added plan overlays (lights / scenes / pages / plates / PIRs).
// Positions use the same CSS left/top % model as drag handlers (top-left of the control).

const OVERLAY_SELECTOR = '.light, .scene-button, .page-button, .wall-plate, .plan-sensor';

export function formatPlanPercent(value) {
    return `${Number(value).toFixed(4)}%`;
}

export function readOccupiedPlanPositions(stage) {
    if (!stage || typeof stage.querySelectorAll !== 'function') {
        return [];
    }
    return [...stage.querySelectorAll(OVERLAY_SELECTOR)]
        .map((element) => ({
            x: parseFloat(element.style.left),
            y: parseFloat(element.style.top),
        }))
        .filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y));
}

function clampPercent(value, margin) {
    return Math.min(100 - margin, Math.max(margin, value));
}

function isClear(x, y, occupied, clearance) {
    return occupied.every((point) => (
        Math.abs(point.x - x) >= clearance || Math.abs(point.y - y) >= clearance
    ));
}

/**
 * Pick a distinct % position on the current floor stage.
 * Cascades diagonally from the type's default origin so successive adds are easy to grab.
 */
export function nextFreePlanPosition(stage, options = {}) {
    const originLeft = Number.isFinite(options.left) ? options.left : 45;
    const originTop = Number.isFinite(options.top) ? options.top : 45;
    const step = Number.isFinite(options.step) && options.step > 0 ? options.step : 4;
    const clearance = Number.isFinite(options.clearance) && options.clearance > 0
        ? options.clearance
        : 2.5;
    const margin = Number.isFinite(options.margin) && options.margin >= 0 ? options.margin : 4;

    const occupied = Array.isArray(options.occupied)
        ? options.occupied
        : readOccupiedPlanPositions(stage);
    const max = 100 - margin;

    for (let lap = 0; lap < 16; lap += 1) {
        for (let i = 0; i < 24; i += 1) {
            const x = originLeft + (lap * step) + (i * step);
            const y = originTop + (i * step);
            if (x > max || y > max) {
                break;
            }
            if (x < margin || y < margin) {
                continue;
            }
            if (isClear(x, y, occupied, clearance)) {
                return {
                    left: formatPlanPercent(x),
                    top: formatPlanPercent(y),
                };
            }
        }
    }

    // Last resort: nudge from the origin by the occupied count so callers never share one pixel.
    const fallbackIndex = occupied.length;
    return {
        left: formatPlanPercent(clampPercent(originLeft + fallbackIndex * step, margin)),
        top: formatPlanPercent(clampPercent(originTop + fallbackIndex * step, margin)),
    };
}
