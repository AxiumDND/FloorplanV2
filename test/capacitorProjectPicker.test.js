'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

async function loadPicker() {
    return import('../src/Modules/capacitorProjectPicker.js');
}

test('isCancelError matches Capawesome cancel only (not arbitrary "user")', async () => {
    const { isCancelError } = await loadPicker();
    assert.equal(isCancelError(new Error('pickFiles canceled.')), true);
    assert.equal(isCancelError(new Error('User cancelled')), true);
    assert.equal(isCancelError(new Error('picker dismissed')), true);
    assert.equal(isCancelError(new Error('Could not read the selected project file')), false);
    assert.equal(isCancelError(new Error('Failed to fetch')), false);
    // Over-broad "user" matching previously swallowed real read failures as cancel.
    assert.equal(isCancelError(new Error('Unable to open content URL for user')), false);
});

test('readPickedFileBytes prefers blob then base64 data', async () => {
    const { readPickedFileBytes, decodeBase64 } = await loadPicker();
    const blobBytes = new Uint8Array([9, 8, 7]);
    const fromBlob = await readPickedFileBytes({
        blob: new Blob([blobBytes]),
        data: 'ignored',
        name: 'a.modefloorplan',
    });
    assert.deepEqual(Array.from(fromBlob), [9, 8, 7]);

    const payload = new Uint8Array([1, 2, 3, 4]);
    const data = Buffer.from(payload).toString('base64');
    const fromData = await readPickedFileBytes({
        data,
        name: 'house.modefloorplan',
        size: payload.length,
    });
    assert.deepEqual(Array.from(fromData), [1, 2, 3, 4]);
    assert.deepEqual(Array.from(decodeBase64(data)), [1, 2, 3, 4]);
});

test('readPickedFileBytes rejects empty data when size is known', async () => {
    const { readPickedFileBytes } = await loadPicker();
    await assert.rejects(
        () => readPickedFileBytes({ data: '', size: 128, name: 'house.modefloorplan' }),
        /Could not read/
    );
});

test('pickModeFloorplanFile uses readData and returns bytes on Android-shaped result', async () => {
    const { pickModeFloorplanFile } = await loadPicker();
    const payload = new Uint8Array([10, 20, 30]);
    const data = Buffer.from(payload).toString('base64');
    const previous = globalThis.Capacitor;
    globalThis.Capacitor = {
        Plugins: {
            FilePicker: {
                pickFiles: async (options) => {
                    assert.equal(options.limit, 1);
                    assert.equal(options.readData, true);
                    return {
                        files: [{
                            name: 'studio.modefloorplan',
                            data,
                            size: payload.length,
                            mimeType: 'application/octet-stream',
                            path: 'content://com.android.providers.downloads.documents/document/msf%3A42',
                        }],
                    };
                },
            },
        },
    };
    try {
        const picked = await pickModeFloorplanFile();
        assert.ok(picked);
        assert.equal(picked.name, 'studio.modefloorplan');
        assert.deepEqual(Array.from(picked.bytes), [10, 20, 30]);
    } finally {
        if (previous === undefined) {
            delete globalThis.Capacitor;
        } else {
            globalThis.Capacitor = previous;
        }
    }
});

test('pickModeFloorplanFile treats Capawesome cancel as null (silent cancel)', async () => {
    const { pickModeFloorplanFile } = await loadPicker();
    const previous = globalThis.Capacitor;
    globalThis.Capacitor = {
        Plugins: {
            FilePicker: {
                pickFiles: async () => {
                    throw new Error('pickFiles canceled.');
                },
            },
        },
    };
    try {
        const picked = await pickModeFloorplanFile();
        assert.equal(picked, null);
    } finally {
        if (previous === undefined) {
            delete globalThis.Capacitor;
        } else {
            globalThis.Capacitor = previous;
        }
    }
});

test('pickModeFloorplanFile rethrows non-cancel read failures', async () => {
    const { pickModeFloorplanFile } = await loadPicker();
    const previous = globalThis.Capacitor;
    globalThis.Capacitor = {
        Plugins: {
            FilePicker: {
                pickFiles: async () => ({
                    files: [{
                        name: 'studio.modefloorplan',
                        data: '',
                        size: 64,
                        path: 'content://example/doc/1',
                    }],
                }),
            },
        },
    };
    try {
        await assert.rejects(() => pickModeFloorplanFile(), /Could not read/);
    } finally {
        if (previous === undefined) {
            delete globalThis.Capacitor;
        } else {
            globalThis.Capacitor = previous;
        }
    }
});
