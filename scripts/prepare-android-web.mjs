#!/usr/bin/env node
/**
 * Copy shared renderer assets into www/ for Capacitor sync.
 * Excludes Electron main-process / Node-only files from the web bundle.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const www = path.join(root, 'www');

const SKIP_SCRIPT_FILES = new Set([
    'preload.js',
    'mainFunctions.js',
    'electronSecrets.js',
    'autoUpdate.js',
    'debugRenderer.js',
    'eventMonitor.js',
    'eventMonitorPool.js',
    'gatewayConnection.js',
    'legacySettings.js',
    'npuDebugLog.js',
    'npuInfoNamesParse.js',
    'npuInfoLevelsParse.js',
    'npuInfoService.js',
    'projectPackage.js',
    'sessionStore.js',
    'settingsStore.js',
]);

function rmrf(dir) {
    fs.rmSync(dir, { recursive: true, force: true });
}

function mkdirp(dir) {
    fs.mkdirSync(dir, { recursive: true });
}

function copyFile(src, dest) {
    mkdirp(path.dirname(dest));
    fs.copyFileSync(src, dest);
}

function copyTree(srcDir, destDir, filter) {
    if (!fs.existsSync(srcDir)) {
        return;
    }
    for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
        const from = path.join(srcDir, entry.name);
        const to = path.join(destDir, entry.name);
        if (entry.isDirectory()) {
            copyTree(from, to, filter);
        } else if (!filter || filter(from, entry.name)) {
            copyFile(from, to);
        }
    }
}

rmrf(www);
mkdirp(www);

copyFile(path.join(root, 'index.html'), path.join(www, 'index.html'));
copyTree(path.join(root, 'assets'), path.join(www, 'assets'));
copyTree(path.join(root, 'src', 'styles'), path.join(www, 'src', 'styles'));
copyTree(path.join(root, 'src', 'Modules'), path.join(www, 'src', 'Modules'));
copyTree(path.join(root, 'src', 'vendor'), path.join(www, 'src', 'vendor'));
copyTree(
    path.join(root, 'src', 'Scripts'),
    path.join(www, 'src', 'Scripts'),
    (_full, name) => !SKIP_SCRIPT_FILES.has(name)
);

console.log(`Prepared Capacitor web assets in ${www}`);
