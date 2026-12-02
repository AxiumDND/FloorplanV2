/**
 * Android SAF / system document picker for .modefloorplan files.
 * Prefers Capawesome FilePicker (ACTION_OPEN_DOCUMENT); falls back to
 * a hidden <input type="file"> which also uses the system picker in WebView.
 */

function isCancelError(error) {
    const message = String((error && error.message) || error || '').toLowerCase();
    return message.includes('cancel') || message.includes('dismiss') || message.includes('user');
}

function decodeBase64(data) {
    const binary = globalThis.atob(String(data || ''));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
}

async function readPickedFileBytes(file) {
    if (file.blob) {
        return new Uint8Array(await file.blob.arrayBuffer());
    }
    if (file.data) {
        return decodeBase64(file.data);
    }

    const Capacitor = globalThis.Capacitor;
    const path = file.path || '';
    const webPath = file.webPath || '';
    let url = webPath || path;
    if (
        path
        && Capacitor
        && typeof Capacitor.convertFileSrc === 'function'
        && !/^https?:\/\//i.test(path)
        && !/^capacitor:/i.test(path)
    ) {
        url = Capacitor.convertFileSrc(path);
    }
    if (!url) {
        throw new Error('Could not read the selected project file');
    }
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error('Could not read the selected project file');
    }
    return new Uint8Array(await response.arrayBuffer());
}

function pickWithHtmlInput() {
    return new Promise((resolve, reject) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.modefloorplan,application/zip,.zip';
        input.setAttribute('aria-hidden', 'true');
        input.style.position = 'fixed';
        input.style.left = '-9999px';
        input.style.width = '1px';
        input.style.height = '1px';
        input.style.opacity = '0';

        let settled = false;
        const cleanup = () => {
            window.removeEventListener('focus', onFocus);
            if (input.parentNode) {
                input.parentNode.removeChild(input);
            }
        };
        const finish = (value) => {
            if (settled) {
                return;
            }
            settled = true;
            cleanup();
            resolve(value);
        };
        const fail = (error) => {
            if (settled) {
                return;
            }
            settled = true;
            cleanup();
            reject(error);
        };

        const onFocus = () => {
            // System picker closed without a change event → treat as cancel.
            setTimeout(() => {
                if (!settled && (!input.files || input.files.length === 0)) {
                    finish(null);
                }
            }, 400);
        };

        input.addEventListener('change', async () => {
            try {
                const file = input.files && input.files[0];
                if (!file) {
                    finish(null);
                    return;
                }
                const bytes = new Uint8Array(await file.arrayBuffer());
                finish({ name: file.name, bytes });
            } catch (error) {
                fail(error);
            }
        });

        document.body.appendChild(input);
        window.addEventListener('focus', onFocus);
        input.click();
    });
}

/**
 * @returns {Promise<{ name: string, bytes: Uint8Array }|null>} null when cancelled
 */
export async function pickModeFloorplanFile() {
    const FilePicker = globalThis.Capacitor && globalThis.Capacitor.Plugins
        ? globalThis.Capacitor.Plugins.FilePicker
        : null;

    if (FilePicker && typeof FilePicker.pickFiles === 'function') {
        try {
            // No MIME filter: .modefloorplan is custom and often maps to octet-stream.
            const result = await FilePicker.pickFiles({ limit: 1 });
            const file = result && result.files && result.files[0];
            if (!file) {
                return null;
            }
            const name = file.name || 'project.modefloorplan';
            const bytes = await readPickedFileBytes(file);
            return { name, bytes };
        } catch (error) {
            if (isCancelError(error)) {
                return null;
            }
            throw error;
        }
    }

    return pickWithHtmlInput();
}
