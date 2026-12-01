import { bindLightEditor, bindChannelFeedback } from '../Modules/lightManagement.js';
import { bindSceneEditor, bindSceneFeedback } from '../Modules/sceneManagement.js';
import { bindPageEditor } from '../Modules/pageManagement.js';
import { bindPlateEditor, bindPlateFeedback } from '../Modules/plateManagement.js';
import { addEventListeners } from '../Modules/eventListeners.js';
import { applySessionView } from '../Modules/sessionView.js';
import { showConnectionStatus } from '../Modules/connectionStatus.js';

document.addEventListener('DOMContentLoaded', async () => {
    try {
        const result = await window.myAPI.initializeSettings();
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
        bindPlateEditor();
        bindPlateFeedback();

        window.myAPI.onConnectionStatus(showConnectionStatus);
        const status = await window.myAPI.getConnectionStatus();
        if (status.success) {
            showConnectionStatus(status.data);
        }

        window.myAPI.onTcpMessage((message) => {
            document.dispatchEvent(new CustomEvent('tcp-message', { detail: message }));
        });
    } catch (error) {
        console.error('Error initializing application:', error);
        showConnectionStatus({ state: 'error', message: error.message });
    }
});
