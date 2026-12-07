/**
 * Apply a host session payload to the shared UI (floors, overlays, settings form, catalogs).
 * Used after Open / New / Save / Demo and by Edit → Refresh data (`refreshLiveNpuCatalogs`).
 */
import { initializeFloors } from './floorManagement.js';
import { initializeLights, refreshCircuitCatalogForProject } from './lightManagement.js';
import { initializeSceneButtons, refreshSceneCatalogForProject } from './sceneManagement.js';
import { initializePageButtons } from './pageManagement.js';
import { initializeAreaScenesButtons } from './scenesManagement.js';
import { initializePlates } from './plateManagement.js';
import { initializeSensors } from './sensorManagement.js';
import { populateSettingsForm } from './settingsManagement.js';
import { syncConnectionIndicatorsFromHosts } from './connectionStatus.js';

export function applySessionView(settingsData) {
    initializeFloors(settingsData);
    initializeLights(settingsData);
    initializeSceneButtons(settingsData);
    initializePageButtons(settingsData);
    initializeAreaScenesButtons(settingsData);
    initializePlates(settingsData);
    initializeSensors(settingsData);
    populateSettingsForm(settingsData);
    syncConnectionIndicatorsFromHosts();

    const locked = document.body.dataset.lightsLocked !== 'false';
    document.querySelectorAll('.light, .scene-button, .page-button, .scenes-button, .wall-plate, .plan-sensor').forEach((element) => {
        element.classList.toggle('locked', locked);
    });

    // After Open/New, demoMode is cleared here. Gateway "connected" may already have
    // fired while demoMode was still true (connect runs inside openProject before the
    // IPC returns), so reload Info catalogs now that live NPU is allowed.
    refreshSceneCatalogForProject();
    refreshCircuitCatalogForProject();
}

/**
 * Re-fetch live NPU Info catalogs (levels + names) without reloading the floorplan layout.
 * Demo mode is a no-op that reports demo: true.
 */
export async function refreshLiveNpuCatalogs({ force = true } = {}) {
    if (typeof document !== 'undefined' && document.body?.dataset?.demoMode === 'true') {
        return {
            ok: true,
            demo: true,
            message: 'Demo mode — fake data only (no NPU refresh).',
        };
    }

    const [scenes, circuits] = await Promise.all([
        refreshSceneCatalogForProject({ force }),
        refreshCircuitCatalogForProject(),
    ]);

    const sceneOk = !scenes || scenes.ok !== false;
    const circuitOk = !circuits || circuits.ok !== false;
    if (sceneOk && circuitOk) {
        return { ok: true, demo: false, scenes, circuits };
    }

    const error = (scenes && scenes.error)
        || (circuits && circuits.error)
        || 'Refresh failed.';
    return { ok: false, demo: false, error, scenes, circuits };
}
