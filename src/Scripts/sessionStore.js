// Last session sidecar (outside settings.json — loadDemo resets that file).
// Remembers whether the user was in demo or had a .modefloorplan open so
// cold start / update relaunch can restore instead of always forcing demo.

const fs = require('fs');
const path = require('path');

const SESSION_FILE = 'session.json';

function sessionPath(dataDir) {
    return path.join(dataDir, SESSION_FILE);
}

/**
 * @returns {{ kind: 'demo'|'untitled'|'file', projectPath: string|null }}
 */
function emptySession() {
    return { kind: 'demo', projectPath: null };
}

/**
 * @param {string} dataDir
 * @returns {{ kind: 'demo'|'untitled'|'file', projectPath: string|null }}
 */
function readSession(dataDir) {
    if (!dataDir) {
        return emptySession();
    }
    try {
        const raw = JSON.parse(fs.readFileSync(sessionPath(dataDir), 'utf8'));
        const kind = raw && (raw.kind === 'file' || raw.kind === 'untitled' || raw.kind === 'demo')
            ? raw.kind
            : 'demo';
        const projectPath = kind === 'file' && raw.projectPath
            ? String(raw.projectPath)
            : null;
        return { kind, projectPath };
    } catch {
        return emptySession();
    }
}

/**
 * @param {string} dataDir
 * @param {{ kind: string, projectPath?: string|null }} session
 */
function writeSession(dataDir, session) {
    if (!dataDir) {
        return;
    }
    const kind = session && (session.kind === 'file' || session.kind === 'untitled' || session.kind === 'demo')
        ? session.kind
        : 'demo';
    const payload = {
        kind,
        projectPath: kind === 'file' && session.projectPath
            ? String(session.projectPath)
            : null,
    };
    fs.mkdirSync(dataDir, { recursive: true });
    const target = sessionPath(dataDir);
    const temp = `${target}.${process.pid}.tmp`;
    fs.writeFileSync(temp, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    fs.renameSync(temp, target);
}

module.exports = {
    SESSION_FILE,
    emptySession,
    readSession,
    writeSession,
};
