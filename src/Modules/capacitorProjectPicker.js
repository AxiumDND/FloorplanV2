/**
 * Android SAF / system document picker for .modefloorplan files.
 * Prefers Capawesome FilePicker (ACTION_GET_CONTENT); falls back to
 * a hidden <input type="file"> which also uses the system picker in WebView.
 *
 * On native Android the plugin returns a content:// path without a Blob.
 * Always request readData so bytes come from ContentResolver in the Activity
 * that holds the temporary URI grant — fetch(convertFileSrc(contentUri)) is
 * unreliable and previously caused silent Open no-ops.
 */

/** True when Capawesome / system picker rejected because the user dismissed it. */
export function isCancelError(error) {
    const message = String((error && error.message) || error || '').toLowerCase();
    return (
        message.includes('canceled')
        || message.includes('cancelled')
        || message.includes('pickfiles canceled')
        || message.includes('user cancelled')
        || message.includes('user canceled')
        || message.includes('dismiss')
    );
}

export function decodeBase64(data) {
    const binary = globalThis.atob(String(data || ''));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
}

/**
 * Read bytes from a Capawesome / HTML picker file result.
 * Order: blob (web) → base64 data (Android readData) → fetch webPath/path.
 */
export async function readPickedFileBytes(file) {
    if (!file) {
        throw new Error('Could not read the selected project file');
    }

    if (file.blob) {
        return new Uint8Array(await file.blob.arrayBuffer());
    }

    if (typeof file.data === 'string' && file.data.length > 0) {
        return decodeBase64(file.data);
    }

    // Plugin reported a size but returned empty data — do not treat as cancel.
    if (typeof file.data === 'string' && Number(file.size) > 0) {
        throw new Error('Could not read the selected project file');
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
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (!bytes.length && Number(file.size) > 0) {
        throw new Error('Could not read the selected project file');
    }
    return bytes;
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
        let focusPolls = 0;
        let focusTimer = null;

        const cleanup = () => {
            window.removeEventListener('focus', onFocus);
            if (focusTimer) {
                clearTimeout(focusTimer);
                focusTimer = null;
            }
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

        const tryFinishFromInput = async () => {
            const file = input.files && input.files[0];
            if (!file) {
                return false;
            }
            try {
                const bytes = new Uint8Array(await file.arrayBuffer());
                finish({ name: file.name, bytes });
            } catch (error) {
                fail(error);
            }
            return true;
        };

        const onFocus = () => {
            // Android WebView often fires focus before the change event assigns
            // files. Poll briefly and process files even if change was delayed.
            focusPolls = 0;
            const poll = async () => {
                if (settled) {
                    return;
                }
                if (await tryFinishFromInput()) {
                    return;
                }
                focusPolls += 1;
                if (focusPolls >= 12) {
                    finish(null);
                    return;
                }
                focusTimer = setTimeout(poll, 250);
            };
            focusTimer = setTimeout(poll, 300);
        };

        input.addEventListener('change', () => {
            tryFinishFromInput().then((handled) => {
                if (!handled) {
                    finish(null);
                }
            });
        });
        // Chromium cancel event when the dialog is dismissed with no file.
        input.addEventListener('cancel', () => finish(null));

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
            // readData: true — Android has no blob; content:// fetch is flaky.
            // Project packages are small (settings + a few PNGs).
            const result = await FilePicker.pickFiles({ limit: 1, readData: true });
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
