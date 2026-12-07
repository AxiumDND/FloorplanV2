import { bindLightEditor, bindChannelFeedback } from '../Modules/lightManagement.js';
import { bindSceneEditor, bindSceneFeedback } from '../Modules/sceneManagement.js';
import { bindPageEditor } from '../Modules/pageManagement.js';
import { bindAreaScenesEditor, bindAreaScenesFeedback } from '../Modules/scenesManagement.js';
import { bindPlateEditor, bindPlateFeedback } from '../Modules/plateManagement.js';
import { bindSensorEditor, bindSensorFeedback } from '../Modules/sensorManagement.js';
import { addEventListeners } from '../Modules/eventListeners.js';
import { applySessionView } from '../Modules/sessionView.js';
import { showConnectionStatus } from '../Modules/connectionStatus.js';
import { hostApi } from '../Modules/hostApi.js';

document.addEventListener('DOMContentLoaded', async () => {
    try {
        const result = await hostApi.initializeSettings();
        if (!result.success || !result.data) {
            throw new Error(result.error || 'Settings data is empty.');
        }

        applySessionView(result.data);
        addEventListeners();
        bindLightEditor();
        bindChannelFeedback();
        bindSceneEditor();
        bindSceneFeedback();
        bindPageEditor();
        bindAreaScenesEditor();
        bindAreaScenesFeedback();
        bindPlateEditor();
        bindPlateFeedback();
        bindSensorEditor();
        bindSensorFeedback();

        hostApi.onConnectionStatus(showConnectionStatus);
        const status = await hostApi.getConnectionStatus();
        if (status.success) {
            showConnectionStatus(status.data);
        }

        hostApi.onTcpMessage((message) => {
            document.dispatchEvent(new CustomEvent('tcp-message', { detail: message }));
        });
    } catch (error) {
        console.error('Error initializing application:', error);
        showConnectionStatus({ state: 'error', message: error.message });
    }
});
