// Scene/area catalog for the plan editors.
// Live systems should load Area/Scene ids + names from Vol 3 Info (not invented lists).
// Until that is wired, only demo/offline use this fake house catalog — live UI must
// prefer numeric Area/Scene ids and must not treat these demo names as NPU truth.

const SCENE_TEMPLATES = [
    { key: 'day', name: 'Day' },
    { key: 'evening', name: 'Evening' },
    { key: 'night', name: 'Night' },
    { key: 'off', name: 'Off' },
];

// Area numbers match eDIN+ <area-num> style (decimal). Scene numbers are unique across areas.
const DEMO_AREAS = [
    { number: 1, name: 'Kitchen' },
    { number: 2, name: 'Dining' },
    { number: 3, name: 'Living' },
    { number: 4, name: 'Hall' },
    { number: 5, name: 'Utility' },
    { number: 6, name: 'Master bedroom' },
    { number: 7, name: 'Bathroom' },
    { number: 8, name: 'Bedroom 2' },
    { number: 9, name: 'Bedroom 3' },
    { number: 10, name: 'Landing' },
];

function sceneNumberFor(areaNumber, index) {
    return areaNumber * 10 + (index + 1);
}

function scenesForArea(areaNumber) {
    return SCENE_TEMPLATES.map((template, index) => ({
        number: sceneNumberFor(areaNumber, index),
        name: template.name,
        area: areaNumber,
    }));
}

const DEMO_SCENES = DEMO_AREAS.flatMap((area) => scenesForArea(area.number));

export function listAreas() {
    return DEMO_AREAS.map((area) => ({ ...area }));
}

export function listScenesForArea(areaNumber) {
    const area = Number(areaNumber);
    if (!Number.isInteger(area) || area < 1) {
        return [];
    }
    return DEMO_SCENES.filter((scene) => scene.area === area).map((scene) => ({ ...scene }));
}

export function findScene(sceneNumber) {
    const number = Number(sceneNumber);
    return DEMO_SCENES.find((scene) => scene.number === number) || null;
}

export function findArea(areaNumber) {
    const number = Number(areaNumber);
    return DEMO_AREAS.find((area) => area.number === number) || null;
}
