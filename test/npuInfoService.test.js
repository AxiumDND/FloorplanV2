const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const { buildInfoPath, fetchAndParseNames, fetchAndParseLevels } = require('../src/Scripts/npuInfoService');

test('buildInfoPath uses what=names and duplicates address filter spellings', () => {
    const path = buildInfoPath('names', { foraddress: '3,17', fordevicecode: '17' });
    assert.match(path, /^\/info\?/);
    assert.match(path, /what=names/);
    assert.match(path, /foraddress=3%2C17|foraddress=3,17/);
    assert.match(path, /foraddess=/);
    assert.match(path, /fordevicecode=17/);
});

test('buildInfoPath supports levels forarea filter', () => {
    const path = buildInfoPath('levels', { forarea: '1,4' });
    assert.match(path, /what=levels/);
    assert.match(path, /forarea=1%2C4|forarea=1,4/);
});

test('fetchAndParseNames GETs /info?what=names with Basic auth and parses circuits', async () => {
    const bodies = [];
    const server = http.createServer((req, res) => {
        bodies.push({ url: req.url, auth: req.headers.authorization || '' });
        res.writeHead(200, { 'Content-Type': 'application/csv' });
        res.end(`!EDIN NAMES FILE
AREA,1,Kitchen
DALI,3,17,12,1,Main Downlights
CHAN,1,12,2,1,Pendants
`);
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

    const catalog = await fetchAndParseNames({
        host: '127.0.0.1',
        httpPort: server.address().port,
        username: 'test',
        password: 'test',
    });

    assert.ok(bodies[0].url.startsWith('/info?what=names'));
    assert.ok(bodies[0].auth.startsWith('Basic '));
    assert.strictEqual(catalog.circuits.length, 2);
    assert.deepStrictEqual(catalog.circuits[0], {
        family: 'DALI', addr: 3, devcode: 17, chan: 12, area: 1, name: 'Main Downlights',
    });

    server.close();
    server.closeAllConnections?.();
});

test('fetchAndParseLevels GETs /info?what=levels and parses scenes', async () => {
    const bodies = [];
    const server = http.createServer((req, res) => {
        bodies.push({
            url: req.url,
            auth: req.headers.authorization || '',
            contentType: req.headers['content-type'] || '',
            method: req.method,
        });
        res.writeHead(200, { 'Content-Type': 'application/csv' });
        res.end(`!EDIN LEVELS FILE
AREA,1,Kitchen
SCENE,11,Day
SCENE,12,Off
`);
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

    const catalog = await fetchAndParseLevels({
        host: '127.0.0.1',
        httpPort: server.address().port,
        username: 'test',
        password: 'test',
    });

    assert.equal(bodies[0].method, 'GET');
    assert.ok(bodies[0].url.startsWith('/info?what=levels'));
    assert.equal(bodies[0].contentType, 'application/csv');
    assert.ok(bodies[0].auth.startsWith('Basic '));
    assert.deepStrictEqual(catalog.scenes.map((s) => s.number), [11, 12]);
    assert.equal(catalog.scenes[0].area, 1);

    server.close();
    server.closeAllConnections?.();
});

test('Info GET omits Basic auth when password is missing', async () => {
    const bodies = [];
    const server = http.createServer((req, res) => {
        bodies.push({ auth: req.headers.authorization || '' });
        res.writeHead(200, { 'Content-Type': 'application/csv' });
        res.end('!EDIN LEVELS FILE\nAREA,1,Kitchen\nSCENE,11,Day\n');
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

    await fetchAndParseLevels({
        host: '127.0.0.1',
        httpPort: server.address().port,
        username: 'test',
        password: '',
    });

    assert.equal(bodies[0].auth, '');
    server.close();
    server.closeAllConnections?.();
});
