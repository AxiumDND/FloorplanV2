'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { pathToFileURL } = require('node:url');
const path = require('node:path');

async function loadBrowserNpuInfo() {
    const url = pathToFileURL(path.join(__dirname, '../src/Modules/browserNpuInfo.js')).href;
    return import(url);
}

async function listenInfo(handler) {
    const server = http.createServer(handler);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    return {
        port: server.address().port,
        async close() {
            await new Promise((resolve) => server.close(resolve));
            server.closeAllConnections?.();
        },
    };
}

test('browser Info buildInfoPath matches Vol 3 filters', async () => {
    const { buildInfoPath } = await loadBrowserNpuInfo();
    const pathText = buildInfoPath('levels', { forarea: '1,4' });
    assert.match(pathText, /^\/info\?/);
    assert.match(pathText, /what=levels/);
    assert.match(pathText, /forarea=/);
});

test('browser fetchAndParseLevels GETs /info?what=levels and parses scenes', async () => {
    const { fetchAndParseLevels } = await loadBrowserNpuInfo();
    const seen = [];
    const server = await listenInfo((req, res) => {
        seen.push({ url: req.url, auth: req.headers.authorization || '' });
        res.writeHead(200, { 'Content-Type': 'application/csv' });
        res.end(`!EDIN LEVELS FILE
AREA,1,Kitchen
SCENE,11,1,Day
SCENE,12,1,Evening
`);
    });

    try {
        const catalog = await fetchAndParseLevels({
            host: '127.0.0.1',
            httpPort: server.port,
            username: 'admin',
            password: 'secret',
        });
        assert.equal(catalog.areas.length, 1);
        assert.equal(catalog.areas[0].name, 'Kitchen');
        assert.equal(catalog.scenes.length, 2);
        assert.equal(catalog.scenes[0].number, 11);
        assert.equal(seen.length, 1);
        assert.match(seen[0].url, /what=levels/);
        assert.match(seen[0].auth, /^Basic /);
    } finally {
        await server.close();
    }
});

test('browser fetchAndParseNames GETs /info?what=names', async () => {
    const { fetchAndParseNames } = await loadBrowserNpuInfo();
    const server = await listenInfo((req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/csv' });
        res.end(`!EDIN NAMES FILE
AREA,1,Kitchen
MODULE,1,12,1,Din 1
CHAN,1,12,1,1,Downlights
`);
    });

    try {
        const catalog = await fetchAndParseNames({
            host: '127.0.0.1',
            httpPort: server.port,
            username: 'admin',
            password: 'secret',
        });
        assert.equal(catalog.areas.length, 1);
        assert.equal(catalog.circuits.length, 1);
        assert.equal(catalog.circuits[0].name, 'Downlights');
    } finally {
        await server.close();
    }
});

test('browser Info rejects username without password', async () => {
    const { fetchAndParseLevels } = await loadBrowserNpuInfo();
    await assert.rejects(
        () => fetchAndParseLevels({ host: '10.0.0.1', username: 'admin', password: '' }),
        /password/i
    );
});
