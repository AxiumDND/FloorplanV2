const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { pathToFileURL } = require('node:url');

const root = path.join(__dirname, '..');

function read(rel) {
    return fs.readFileSync(path.join(root, rel), 'utf8');
}

test('header has a right-aligned connection-indicators cluster', () => {
    const html = read('index.html');
    assert.match(html, /id="connection-indicators"/);
    assert.doesNotMatch(html, /id="connection-indicator"/);

    const css = read('src/styles/settings.css');
    assert.match(css, /\.connection-indicators\s*\{[^}]*justify-content:\s*flex-end/s);
    assert.match(css, /\.connection-indicators\s*\{[^}]*right:\s*16px/s);
});

test('listHeaderStatusHosts: one host → one slot; multi → every host', async () => {
    const mod = await import(pathToFileURL(path.join(root, 'src/Modules/connectionStatus.js')).href);
    const { listHeaderStatusHosts } = mod;

    assert.deepEqual(listHeaderStatusHosts({ host: '10.0.0.1', hosts: ['10.0.0.1'] }), ['10.0.0.1']);
    assert.deepEqual(
        listHeaderStatusHosts({ host: '10.0.0.1', hosts: ['10.0.0.1', '10.0.0.2'] }),
        ['10.0.0.1', '10.0.0.2']
    );
    assert.deepEqual(listHeaderStatusHosts({ host: '', hosts: [] }), ['']);
});

test('connectionStatus probes alt hosts via fetchNpuInfoNames without catalog cache write', () => {
    const source = read('src/Modules/connectionStatus.js');
    assert.match(source, /fetchNpuInfoNames\(\{\s*host\s*\}/);
    assert.match(source, /syncConnectionIndicatorsFromHosts/);
    assert.doesNotMatch(source, /setCachedCatalog|refreshNpuCircuitCatalog/);
});
