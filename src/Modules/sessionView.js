import { initializeFloors } from './floorManagement.js';
import { initializeLights, refreshCircuitCatalogForProject } from './lightManagement.js';
import { initializeSceneButtons, refreshSceneCatalogForProject } from './sceneManagement.js';
import { initializePageButtons } from './pageManagement.js';
import { initializePlates } from './plateManagement.js';
import { populateSettingsForm } from './settingsManagement.js';

export function applySessionView(settingsData) {
    initializeFloors(settingsData);
    initializeLights(settingsData);
    initializeSceneButtons(settingsData);
    initializePageButtons(settingsData);
    initializePlates(settingsData);
    populateSettingsForm(settingsData);

    const locked = document.body.dataset.lightsLocked !== 'false';
    document.querySelectorAll('.light, .scene-button, .page-button, .wall-plate').forEach((element) => {
        element.classList.toggle('locked', locked);
    });

    // After Open/New, demoMode is cleared here. Gateway "connected" may already have
    // fired while demoMode was still true (connect runs inside openProject before the
    // IPC returns), so reload Info catalogs now that live NPU is allowed.
    refreshSceneCatalogForProject();
    refreshCircuitCatalogForProject();
}
