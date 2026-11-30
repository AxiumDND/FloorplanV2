import { initializeFloors } from './floorManagement.js';
import { initializeLights } from './lightManagement.js';
import { initializeSceneButtons } from './sceneManagement.js';
import { initializePageButtons } from './pageManagement.js';
import { populateSettingsForm } from './settingsManagement.js';

export function applySessionView(settingsData) {
    initializeFloors(settingsData);
    initializeLights(settingsData);
    initializeSceneButtons(settingsData);
    initializePageButtons(settingsData);
    populateSettingsForm(settingsData);

    const locked = document.body.dataset.lightsLocked !== 'false';
    document.querySelectorAll('.light, .scene-button, .page-button').forEach((element) => {
        element.classList.toggle('locked', locked);
    });
}
