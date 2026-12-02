'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { readSession, writeSession, SESSION_FILE } = require('../src/Scripts/sessionStore');
const {
    PROJECT_EXTENSION,
} = require('../src/Scripts/projectPackage');
const main = require('../src/Scripts/mainFunctions');

function fakeSecrets() {
    return {
        isAvailable: () => true,
        unavailableReason: () => '',
        encrypt: (text) => Buffer.from(`enc:${text}`),
        decrypt: (buffer) => buffer.toString().replace(/^enc:/, ''),
    };
}

function withDir(fn) {
    return async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'floorplan-session-'));
        try {
            await fn(dir);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    };
}

test('sessionStore round-trips demo and file kinds', withDir(async (dir) => {
    writeSession(dir, { kind: 'demo', projectPath: null });
    assert.deepEqual(readSession(dir), { kind: 'demo', projectPath: null });
    assert.ok(fs.existsSync(path.join(dir, SESSION_FILE)));

    const project = path.join(dir, `house${PROJECT_EXTENSION}`);
    writeSession(dir, { kind: 'file', projectPath: project });
    assert.deepEqual(readSession(dir), { kind: 'file', projectPath: project });
}));

test('open/save/loadDemo persist last session; restoreLastSession reopens the file', withDir(async (dir) => {
    const demoDir = path.join(dir, 'demo');
    fs.mkdirSync(demoDir);
    fs.writeFileSync(path.join(demoDir, 'floor-1-image.png'), Buffer.from('demo-1'));
    fs.writeFileSync(path.join(demoDir, 'floor-2-image.png'), Buffer.from('demo-2'));

    main.setDataDir(dir);
    main.setDemoAssetsDir(demoDir);
    main.setSecretStore(fakeSecrets());
    main.setConnectionStatusHandler(() => {});

    await main.loadDemo();
    assert.deepEqual(readSession(dir), { kind: 'demo', projectPath: null });

    const projectPath = path.join(dir, `site${PROJECT_EXTENSION}`);
    await main.saveProject(projectPath);
    assert.deepEqual(readSession(dir), { kind: 'file', projectPath });

    // Simulate cold start in a fresh process state for this dataDir.
    main.setDataDir(dir);
    main.setDemoAssetsDir(demoDir);
    main.setSecretStore(fakeSecrets());
    const restored = await main.restoreLastSession();
    assert.equal(restored.project.isDemo, false);
    assert.equal(restored.project.projectPath, projectPath);
    assert.deepEqual(readSession(dir), { kind: 'file', projectPath });

    await main.loadDemo();
    assert.deepEqual(readSession(dir), { kind: 'demo', projectPath: null });
    main.setDataDir(dir);
    main.setDemoAssetsDir(demoDir);
    main.setSecretStore(fakeSecrets());
    const demoRestored = await main.restoreLastSession();
    assert.equal(demoRestored.project.isDemo, true);
}));

test('restoreLastSession falls back to demo when the project file is missing', withDir(async (dir) => {
    const demoDir = path.join(dir, 'demo');
    fs.mkdirSync(demoDir);
    fs.writeFileSync(path.join(demoDir, 'floor-1-image.png'), Buffer.from('demo-1'));
    fs.writeFileSync(path.join(demoDir, 'floor-2-image.png'), Buffer.from('demo-2'));

    main.setDataDir(dir);
    main.setDemoAssetsDir(demoDir);
    main.setSecretStore(fakeSecrets());
    main.setConnectionStatusHandler(() => {});

    writeSession(dir, {
        kind: 'file',
        projectPath: path.join(dir, `gone${PROJECT_EXTENSION}`),
    });
    const view = await main.restoreLastSession();
    assert.equal(view.project.isDemo, true);
    assert.deepEqual(readSession(dir), { kind: 'demo', projectPath: null });
}));
