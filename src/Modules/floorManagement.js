import { parseFloorsFromSettings, parseFloorNamesFromSettings, parseGlobalFloorEnabled } from './settingsManagement.js';
import { containedRect } from './floorLayout.js';
import {
    clearGlobalFloorSelection,
    ensureGlobalFloorPane,
    globalFloorKey,
    isGlobalFloorKey,
    refreshGlobalFloor,
    showGlobalFloor,
} from './globalFloor.js';

const stageObservers = new WeakMap();

export function floorImageUrl(floorNumber) {
    // Capacitor / browser shell: opened project blob URLs, else bundled demo PNGs.
    if (typeof window !== 'undefined' && window.__MODE_FLOORPLAN_SHELL__ === 'capacitor') {
        const fromProject = window.__MODE_FLOORPLAN_FLOOR_IMAGES__
            && window.__MODE_FLOORPLAN_FLOOR_IMAGES__[floorNumber];
        if (fromProject) {
            return fromProject;
        }
        return `assets/demo/floor-${floorNumber}-image.png?t=${Date.now()}`;
    }
    return `floorplan://image/floor-${floorNumber}-image.png?t=${Date.now()}`;
}

export function getCurrentFloor() {
    const activeButton = document.querySelector('#floor-buttons-container button.active');
    if (!activeButton || isGlobalFloorKey(activeButton.dataset.floor)) {
        return null;
    }
    const floor = parseInt(activeButton.dataset.floor, 10);
    return Number.isInteger(floor) ? floor : null;
}

export function isGlobalFloorActive() {
    const activeButton = document.querySelector('#floor-buttons-container button.active');
    return Boolean(activeButton && isGlobalFloorKey(activeButton.dataset.floor));
}

export function getFloorNames() {
    return [...document.querySelectorAll('#floor-buttons-container button')]
        .filter((button) => !isGlobalFloorKey(button.dataset.floor))
        .map((button) => button.textContent);
}

export function goToFloor(floorNumber) {
    if (isGlobalFloorKey(floorNumber)) {
        return goToGlobalFloor();
    }
    const button = document.querySelector(`#floor-buttons-container button[data-floor="${floorNumber}"]`);
    if (!button) {
        return false;
    }
    showFloorPane(floorNumber);
    setActiveButton(button);
    return true;
}

export function goToGlobalFloor() {
    const button = document.querySelector(
        `#floor-buttons-container button[data-floor="${globalFloorKey()}"]`
    );
    if (!button) {
        return false;
    }
    showFloorPane(globalFloorKey());
    setActiveButton(button);
    return true;
}

export function initializeFloors(settingsData) {
    const numFloors = parseFloorsFromSettings(settingsData);
    const floorNames = parseFloorNamesFromSettings(settingsData, numFloors);
    const globalEnabled = parseGlobalFloorEnabled(settingsData);
    renderFloors(numFloors, floorNames, globalEnabled);
}

export function renderFloors(numFloors, floorNames, globalEnabled = false) {
    updateFloorNameInputs(numFloors, floorNames);
    updateFloorButtons(floorNames, globalEnabled);
    for (let i = 1; i <= numFloors; i++) {
        setFloorBackground(i);
    }
    if (globalEnabled) {
        ensureGlobalFloorPane();
    }
}

export function updateFloorNameInputs(numFloors, floorNames) {
    const floorNamesContainer = document.getElementById('floor-names-container');
    const previous = [];
    for (let i = 1; i <= 6; i++) {
        const existing = document.getElementById(`floor-name-${i}`);
        previous.push(existing ? existing.value : '');
    }

    floorNamesContainer.innerHTML = '';
    for (let i = 1; i <= numFloors; i++) {
        const input = document.createElement('input');
        input.type = 'text';
        input.placeholder = `Floor ${i} Name`;
        input.value = (floorNames && floorNames[i - 1]) || previous[i - 1] || `Floor ${i}`;
        input.id = `floor-name-${i}`;
        input.className = 'floor-name-input';
        floorNamesContainer.appendChild(input);
    }
}

// Overlay host sized to the contained floor image so left/top % sit on the plan, not the letterbox.
export function getFloorStage(floorNumber) {
    if (isGlobalFloorKey(floorNumber) || floorNumber == null) {
        return null;
    }
    const pane = document.getElementById(`floor-pane-${floorNumber}`);
    if (!pane) {
        return null;
    }
    return ensureFloorStage(pane);
}

export function setFloorBackground(floorNumber) {
    const floorPane = document.getElementById(`floor-pane-${floorNumber}`);
    if (!floorPane) {
        return;
    }

    const backdrop = ensureFloorBackdrop(floorPane);
    const stage = ensureFloorStage(floorPane);
    const url = floorImageUrl(floorNumber);
    floorPane.style.backgroundImage = 'none';

    // Soft full-bleed copy fills letterbox margins; sharp plan stays on the stage.
    backdrop.style.backgroundImage = `url('${url}')`;
    stage.style.backgroundImage = `url('${url}')`;
    stage.style.backgroundSize = '100% 100%';
    stage.style.backgroundPosition = 'center';
    stage.style.backgroundRepeat = 'no-repeat';

    const probe = new Image();
    probe.onload = () => {
        stage.dataset.naturalWidth = String(probe.naturalWidth);
        stage.dataset.naturalHeight = String(probe.naturalHeight);
        layoutFloorStage(floorPane);
    };
    probe.onerror = () => {
        delete stage.dataset.naturalWidth;
        delete stage.dataset.naturalHeight;
        backdrop.style.backgroundImage = 'none';
        layoutFloorStage(floorPane);
    };
    probe.src = url;

    observeFloorPane(floorPane);
}

function ensureFloorBackdrop(floorPane) {
    let backdrop = floorPane.querySelector(':scope > .floor-backdrop');
    if (!backdrop) {
        backdrop = document.createElement('div');
        backdrop.className = 'floor-backdrop';
        backdrop.setAttribute('aria-hidden', 'true');
        floorPane.insertBefore(backdrop, floorPane.firstChild);
    }
    return backdrop;
}

function ensureFloorStage(floorPane) {
    let stage = floorPane.querySelector(':scope > .floor-stage');
    if (!stage) {
        stage = document.createElement('div');
        stage.className = 'floor-stage';
        floorPane.appendChild(stage);
    }
    return stage;
}

function layoutFloorStage(floorPane) {
    const stage = ensureFloorStage(floorPane);
    const rect = containedRect(
        floorPane.clientWidth,
        floorPane.clientHeight,
        Number(stage.dataset.naturalWidth) || 0,
        Number(stage.dataset.naturalHeight) || 0
    );
    stage.style.left = `${rect.left}px`;
    stage.style.top = `${rect.top}px`;
    stage.style.width = `${rect.width}px`;
    stage.style.height = `${rect.height}px`;
}

function observeFloorPane(floorPane) {
    if (stageObservers.has(floorPane) || typeof ResizeObserver !== 'function') {
        return;
    }
    const observer = new ResizeObserver(() => layoutFloorStage(floorPane));
    observer.observe(floorPane);
    stageObservers.set(floorPane, observer);
}

function updateFloorButtons(floorNames, globalEnabled) {
    const header = document.getElementById('floor-buttons-container');
    const wasGlobal = isGlobalFloorActive();
    header.innerHTML = '';

    floorNames.forEach((floorName, index) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = floorName;
        button.dataset.floor = String(index + 1);
        button.addEventListener('click', () => {
            showFloorPane(index + 1);
            setActiveButton(button);
        });
        header.appendChild(button);
    });

    if (globalEnabled) {
        ensureGlobalFloorPane();
        const globalButton = document.createElement('button');
        globalButton.type = 'button';
        globalButton.textContent = 'Global';
        globalButton.dataset.floor = globalFloorKey();
        globalButton.classList.add('global-floor-tab');
        globalButton.addEventListener('click', () => {
            showFloorPane(globalFloorKey());
            setActiveButton(globalButton);
        });
        header.appendChild(globalButton);
    } else {
        clearGlobalFloorSelection();
        const globalPane = document.getElementById('floor-pane-global');
        if (globalPane) {
            globalPane.style.display = 'none';
        }
    }

    if (wasGlobal && globalEnabled) {
        const globalButton = header.querySelector(`button[data-floor="${globalFloorKey()}"]`);
        if (globalButton) {
            setActiveButton(globalButton);
            showFloorPane(globalFloorKey());
            return;
        }
    }

    const firstButton = header.querySelector('button:not([data-floor="global"])') || header.querySelector('button');
    if (firstButton) {
        setActiveButton(firstButton);
        showFloorPane(firstButton.dataset.floor);
    }
}

function showFloorPane(floorNumber) {
    if (isGlobalFloorKey(floorNumber)) {
        showGlobalFloor();
        return;
    }

    document.querySelectorAll('.floor-pane').forEach((pane) => {
        pane.style.display = 'none';
    });

    const selectedPane = document.getElementById(`floor-pane-${floorNumber}`);
    if (selectedPane) {
        selectedPane.style.display = 'block';
        layoutFloorStage(selectedPane);
    }
}

function setActiveButton(button) {
    document.querySelectorAll('#floor-buttons-container button').forEach((btn) => {
        btn.classList.remove('active');
    });
    button.classList.add('active');
}

export { refreshGlobalFloor };
