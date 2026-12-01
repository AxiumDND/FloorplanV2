const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const { createGatewayConnection } = require('../src/Scripts/gatewayConnection');

const load = () => import('../src/Modules/lightChannel.js');

test('a light maps to <addr>,<devcode>,<chan-num> from module, device ID and channel', async () => {
    const { channelAddress, levelQuery, fadeCommand } = await load();
    const light = { module: '001', deviceId: '012', channel: '002' };
    assert.deepStrictEqual(channelAddress(light), { addr: 1, devcode: 12, chan: 2, family: 'CHAN' });
    assert.strictEqual(levelQuery(light), '?CHANLEVELX,1,12,2;');
    assert.strictEqual(fadeCommand(light, 30, 3000), '$CHANFADE,1,12,2,30,3000;');
});

test('lights without a valid channel send no commands', async () => {
    const { channelAddress, levelQuery, fadeCommand, describeChannel } = await load();
    for (const light of [
        { module: '0', deviceId: '0', channel: '0' },
        { module: '512', deviceId: '12', channel: '1' },
        { module: '1', deviceId: '256', channel: '1' },
        { module: 'a', deviceId: '12', channel: '1' },
        { module: '1;', deviceId: '12', channel: '1' },
        { module: '', deviceId: '', channel: '' },
        {},
    ]) {
        assert.strictEqual(channelAddress(light), null);
        assert.strictEqual(levelQuery(light), null);
        assert.strictEqual(fadeCommand(light, 255), null);
        assert.strictEqual(describeChannel(light), 'No channel assigned');
    }
});

test('levels are 0-255 and clamp; percent conversion round-trips the ends', async () => {
    const { fadeCommand, percentToLevel, levelToPercent } = await load();
    const light = { module: '1', deviceId: '12', channel: '2' };
    assert.strictEqual(fadeCommand(light, 999, 0), '$CHANFADE,1,12,2,255,0;');
    assert.strictEqual(fadeCommand(light, -5, 0), '$CHANFADE,1,12,2,0,0;');
    assert.strictEqual(percentToLevel(0), 0);
    assert.strictEqual(percentToLevel(100), 255);
    assert.strictEqual(percentToLevel(50), 128);
    assert.strictEqual(levelToPercent(255), 100);
    assert.strictEqual(levelToPercent(0), 0);
    assert.strictEqual(levelToPercent(30), 12);
});

test('parses documented channel replies and events, ignores everything else', async () => {
    const { parseChannelMessage } = await load();
    assert.deepStrictEqual(parseChannelMessage('!CHANLEVELX,001,012,002,030,099,00100;'), {
        type: 'level', addr: 1, devcode: 12, chan: 2, level: 30,
    });
    assert.deepStrictEqual(parseChannelMessage('!CHANLEVEL,001,012,002,255,099,00100;'), {
        type: 'level', addr: 1, devcode: 12, chan: 2, level: 255,
    });
    assert.deepStrictEqual(parseChannelMessage('!CHANFADE,002,021,006,255,00003000;'), {
        type: 'level', addr: 2, devcode: 21, chan: 6, level: 255,
    });
    assert.deepStrictEqual(parseChannelMessage('!CHANSTOP,002,021,006;'), {
        type: 'stopped', addr: 2, devcode: 21, chan: 6,
    });
    assert.deepStrictEqual(parseChannelMessage('!CHANERR,001,012,002,003;'), {
        type: 'status', addr: 1, devcode: 12, chan: 2, status: 3,
    });
    assert.deepStrictEqual(parseChannelMessage('!CHANRGBCOLR,001,018,002,000,#FF0000;'), {
        type: 'colour', addr: 1, devcode: 18, chan: 2, colour: '#FF0000', playing: false,
    });
    assert.deepStrictEqual(parseChannelMessage('!CHANRGBPLAY,002,015,003,064,#8054A2;'), {
        type: 'colour', addr: 2, devcode: 15, chan: 3, colour: '#8054A2', playing: true,
    });
    assert.deepStrictEqual(parseChannelMessage('!CHANRGBCOLR,001,018,002,000,#80FF0000;'), {
        type: 'colour', addr: 1, devcode: 18, chan: 2, colour: '#80FF0000', playing: false,
    });
    assert.strictEqual(parseChannelMessage('!OK,CHANFADE,001,012,002,030,00003000;'), null);
    assert.strictEqual(parseChannelMessage('!OK,CHANLEVELX,001,012,002;'), null);
    assert.strictEqual(parseChannelMessage('!CHANLEVELX,001,012;'), null);
    assert.strictEqual(parseChannelMessage('!DALILEVEL,001,017,002,254,099,02500;'), null);
    assert.strictEqual(parseChannelMessage('!BAD;'), null);
    assert.strictEqual(parseChannelMessage('nonsense'), null);
});

test('colour helpers parse wrgb and build a level-scaled display colour', async () => {
    const { parseWrgb, displayColour, colourQuery, normalizeCircuit, formatWrgb } = await load();
    assert.deepStrictEqual(parseWrgb('#FF0000'), { hex: '#FF0000', r: 255, g: 0, b: 0, w: 0 });
    assert.deepStrictEqual(parseWrgb('#80FF0000'), { hex: '#80FF0000', r: 255, g: 0, b: 0, w: 128 });
    assert.strictEqual(displayColour('#FF0000', 255), '#ff0000');
    assert.strictEqual(displayColour('#FF0000', 0), '#000000');
    assert.strictEqual(colourQuery({ module: '1', deviceId: '18', channel: '2' }), '?CHANRGB,1,18,2;');
    assert.strictEqual(normalizeCircuit('RGBW'), 'rgbw');
    assert.strictEqual(normalizeCircuit('rgb'), 'rgb');
    assert.strictEqual(normalizeCircuit('dim'), 'dim');
    assert.strictEqual(formatWrgb('rgb', '#12AABB'), '#12AABB');
    assert.strictEqual(formatWrgb('rgbw', '#12AABB'), '#0012AABB');
    assert.strictEqual(formatWrgb('rgbw', '#80FF0000'), '#80FF0000');
});

test('DIN-INT Extra DMX zones use DMX fade / colour / query commands', async () => {
    const {
        channelAddress,
        channelOptionsForDevice,
        colourFadeCommand,
        colourQuery,
        describeChannel,
        fadeCommand,
        levelQuery,
        parseChannelMessage,
    } = await load();

    const options = channelOptionsForDevice('15');
    assert.ok(options.some((item) => item.value === '8' && item.label === 'Channel 8'));
    assert.ok(options.some((item) => item.value === 'dmx1' && item.label === 'Extra DMX zone 1'));
    assert.ok(options.some((item) => item.value === 'dmx6' && item.label === 'Extra DMX zone 6'));
    assert.strictEqual(channelOptionsForDevice('12'), null);

    const extra = { module: '002', deviceId: '15', channel: 'dmx3', circuit: 'rgb' };
    assert.deepStrictEqual(channelAddress(extra), { addr: 2, devcode: 15, chan: 3, family: 'DMX' });
    assert.strictEqual(fadeCommand(extra, 255, 1000), '$DMXFADE,2,15,3,255,1000;');
    assert.strictEqual(levelQuery(extra), '?DMXLEVELX,2,15,3;');
    assert.strictEqual(colourQuery(extra), '?DMXRGB,2,15,3;');
    assert.strictEqual(
        colourFadeCommand(extra, '#ff0000', 1000),
        '$DMXRGBCOLRFADE,2,15,3,#FF0000,1000;'
    );
    assert.strictEqual(
        colourFadeCommand({ ...extra, circuit: 'rgbw' }, '#ff0000', 500),
        '$DMXRGBCOLRFADE,2,15,3,#00FF0000,500;'
    );
    assert.match(describeChannel(extra), /Extra DMX zone 3/);

    // DIN-INT Channel 1–8 use CHAN* (ordinary IO channels on the module).
    const ioChannel = { module: '002', deviceId: '15', channel: '3', circuit: 'rgb' };
    assert.deepStrictEqual(channelAddress(ioChannel), { addr: 2, devcode: 15, chan: 3, family: 'CHAN' });
    assert.strictEqual(fadeCommand(ioChannel, 128, 0), '$CHANFADE,2,15,3,128,0;');
    assert.strictEqual(
        colourFadeCommand(ioChannel, '#8054A2', 0),
        '$CHANRGBCOLRFADE,2,15,3,#8054A2,0;'
    );
    assert.strictEqual(
        fadeCommand({ module: '02', deviceId: '15', channel: 'dmx3' }, 255, 1000),
        '$DMXFADE,2,15,3,255,1000;'
    );

    assert.deepStrictEqual(parseChannelMessage('!DMXLEVELX,001,015,002,255,033,02500;'), {
        type: 'level', addr: 1, devcode: 15, chan: 2, level: 255,
    });
    assert.deepStrictEqual(parseChannelMessage('!DMXFADE,002,015,006,255,00005000;'), {
        type: 'level', addr: 2, devcode: 15, chan: 6, level: 255,
    });
    assert.deepStrictEqual(parseChannelMessage('!DMXSTOP,002,015,006;'), {
        type: 'stopped', addr: 2, devcode: 15, chan: 6,
    });
    assert.deepStrictEqual(parseChannelMessage('!DMXERR,002,015,001,002;'), {
        type: 'status', addr: 2, devcode: 15, chan: 1, status: 2,
    });
    assert.deepStrictEqual(parseChannelMessage('!DMXRGBCOLR,002,015,003,005,#8054A2;'), {
        type: 'colour', addr: 2, devcode: 15, chan: 3, colour: '#8054A2', playing: false,
    });
});

test('reports match lights by numeric channel identity, ignoring zero padding', async () => {
    const { parseChannelMessage, reportMatchesLight } = await load();
    const report = parseChannelMessage('!CHANLEVELX,001,012,002,030,099,00100;');
    assert.ok(reportMatchesLight({ module: '1', deviceId: '12', channel: '2' }, report));
    assert.ok(reportMatchesLight({ module: '001', deviceId: '012', channel: '002' }, report));
    assert.ok(!reportMatchesLight({ module: '1', deviceId: '12', channel: '3' }, report));
    assert.ok(!reportMatchesLight({ module: '0', deviceId: '0', channel: '0' }, report));
});

test('a light level change goes out over HTTP as a documented $CHANFADE and the reply updates the light', async () => {
    const { fadeCommand, levelQuery, parseChannelMessage, reportMatchesLight } = await load();
    const bodies = [];
    const server = http.createServer((req, res) => {
        let body = '';
        req.on('data', (chunk) => (body += chunk));
        req.on('end', () => {
            bodies.push(body);
            const query = body.match(/\?CHANLEVELX,(\d+),(\d+),(\d+);/);
            res.end(query ? `!OK,CHANLEVELX,001,012,002;\r\n!CHANLEVELX,001,012,002,128,050,00100;\r\n` : '!OK;\r\n');
        });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

    const messages = [];
    const connection = createGatewayConnection({ onMessage: (message) => messages.push(message) });
    connection.connect({ type: 'http', host: '127.0.0.1', httpPort: server.address().port });
    for (let i = 0; i < 100 && connection.getStatus().state !== 'connected'; i++) {
        await new Promise((resolve) => setTimeout(resolve, 20));
    }

    const light = { module: '1', deviceId: '12', channel: '2' };
    assert.ok(connection.send(fadeCommand(light, 128, 500)));
    assert.ok(connection.send(levelQuery(light)));
    for (let i = 0; i < 100 && !messages.some((m) => m.startsWith('!CHANLEVELX')); i++) {
        await new Promise((resolve) => setTimeout(resolve, 20));
    }

    assert.ok(bodies.includes('$CHANFADE,1,12,2,128,500;'));
    assert.ok(bodies.includes('?CHANLEVELX,1,12,2;'));
    const report = messages.map(parseChannelMessage).find(Boolean);
    assert.ok(reportMatchesLight(light, report));
    assert.strictEqual(report.level, 128);

    connection.disconnect();
    server.close();
    server.closeAllConnections?.();
});
