const EDITOR_IDS = ['lighteditmenu', 'sceneeditmenu', 'pageeditmenu'];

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
    }
    setPanelOpen('footer-bar', 'edit-backdrop', open);
}

export function isEditOpen() {
    return isPanelOpen('footer-bar');
}

export function openEditor(panelId) {
    setSettingsOpen(false);
    setEditOpen(false);
    EDITOR_IDS.forEach((id) => {
        if (id !== panelId) {
            setPanelOpen(id, 'editor-backdrop', false);
        }
    });
    setPanelOpen(panelId, 'editor-backdrop', true);
}

export function closeEditor(panelId) {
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
    EDITOR_IDS.forEach((id) => setPanelOpen(id, 'editor-backdrop', false));
    const backdrop = document.getElementById('editor-backdrop');
    if (backdrop) {
        backdrop.classList.remove('is-open');
        backdrop.hidden = true;
    }
}
