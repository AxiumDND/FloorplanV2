const EDITOR_IDS = ['lighteditmenu', 'sceneeditmenu', 'pageeditmenu', 'sceneseditmenu', 'plateeditmenu', 'sensoreditmenu'];

export function setPanelOpen(panelId, backdropId, open) {
    const panel = document.getElementById(panelId);
    const backdrop = document.getElementById(backdropId);
    if (!panel || !backdrop) {
        return;
    }
    panel.classList.toggle('is-open', open);
    backdrop.classList.toggle('is-open', open);
    backdrop.hidden = !open;
    panel.setAttribute('aria-hidden', open ? 'false' : 'true');
}

export function isPanelOpen(panelId) {
    const panel = document.getElementById(panelId);
    return Boolean(panel && panel.classList.contains('is-open'));
}

export function setSettingsOpen(open) {
    if (open) {
        setEditOpen(false);
        closeAllEditors();
        setLightManualModalOpen(false);
    } else {
        setConnectionModalOpen(false);
    }
    setPanelOpen('settings-page', 'settings-backdrop', open);
}

export function isSettingsOpen() {
    return isPanelOpen('settings-page');
}

export function setEditOpen(open) {
    if (open) {
        setSettingsOpen(false);
        closeAllEditors();
        setConnectionModalOpen(false);
        setLightManualModalOpen(false);
    }
    setPanelOpen('footer-bar', 'edit-backdrop', open);
}

export function isEditOpen() {
    return isPanelOpen('footer-bar');
}

export function setConnectionModalOpen(open) {
    const modal = document.getElementById('connection-modal');
    const backdrop = document.getElementById('connection-modal-backdrop');
    if (!modal || !backdrop) {
        return;
    }
    modal.classList.toggle('is-open', open);
    backdrop.classList.toggle('is-open', open);
    modal.hidden = !open;
    backdrop.hidden = !open;
    modal.setAttribute('aria-hidden', open ? 'false' : 'true');
    if (open) {
        const firstField = modal.querySelector('select, input, button:not(#close-connection-modal-btn)');
        if (firstField && !firstField.disabled) {
            firstField.focus();
        }
    }
}

export function isConnectionModalOpen() {
    const modal = document.getElementById('connection-modal');
    return Boolean(modal && modal.classList.contains('is-open'));
}

export function setLightManualModalOpen(open) {
    const modal = document.getElementById('light-manual-modal');
    const backdrop = document.getElementById('light-manual-modal-backdrop');
    if (!modal || !backdrop) {
        return;
    }
    modal.classList.toggle('is-open', open);
    backdrop.classList.toggle('is-open', open);
    modal.hidden = !open;
    backdrop.hidden = !open;
    modal.setAttribute('aria-hidden', open ? 'false' : 'true');
    if (open) {
        const firstField = modal.querySelector('input:not([hidden]), select:not([hidden]), button:not(#close-light-manual-modal-btn)');
        if (firstField && !firstField.disabled) {
            firstField.focus();
        }
    }
}

export function isLightManualModalOpen() {
    const modal = document.getElementById('light-manual-modal');
    return Boolean(modal && modal.classList.contains('is-open'));
}

export function openEditor(panelId) {
    setSettingsOpen(false);
    setEditOpen(false);
    setConnectionModalOpen(false);
    setLightManualModalOpen(false);
    EDITOR_IDS.forEach((id) => {
        if (id !== panelId) {
            setPanelOpen(id, 'editor-backdrop', false);
        }
    });
    setPanelOpen(panelId, 'editor-backdrop', true);
}

export function closeEditor(panelId) {
    setLightManualModalOpen(false);
    setPanelOpen(panelId, 'editor-backdrop', false);
    if (!EDITOR_IDS.some((id) => isPanelOpen(id))) {
        const backdrop = document.getElementById('editor-backdrop');
        if (backdrop) {
            backdrop.classList.remove('is-open');
            backdrop.hidden = true;
        }
    }
}

export function closeAllEditors() {
    setLightManualModalOpen(false);
    EDITOR_IDS.forEach((id) => setPanelOpen(id, 'editor-backdrop', false));
    const backdrop = document.getElementById('editor-backdrop');
    if (backdrop) {
        backdrop.classList.remove('is-open');
        backdrop.hidden = true;
    }
}
