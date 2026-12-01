const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const { createGatewayConnection } = require('../src/Scripts/gatewayConnection');

const load = () => import('../src/Modules/lightChannel.js');

test('a light maps to <addr>,<devcode>,<chan-num> from module, device ID and channel', async () => {
    const { channelAddress, levelQuery, statusQuery, fadeCommand } = await load();
    const light = { module: '001', deviceId: '012', channel: '002' };
    assert.deepStrictEqual(channelAddress(light), { addr: 1, devcode: 12, chan: 2, family: 'CHAN' });
    assert.strictEqual(levelQuery(light), '?CHANLEVELX,1,12,2;');
    assert.strictEqual(statusQuery(light), '?CHAN,1,12,2;');
    assert.strictEqual(fadeCommand(light, 30, 3000), '$CHANFADE,1,12,2,30,3000;');
    assert.strictEqual(
        statusQuery({ module: '003', deviceId: '15', channel: 'dmx1' }),
        '?DMX,3,15,1;'
    );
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
        type: 'level', family: 'CHAN', addr: 1, devcode: 12, chan: 2, level: 30,
    });
    assert.deepStrictEqual(parseChannelMessage('!CHANLEVEL,001,012,002,255,099,00100;'), {
        type: 'level', family: 'CHAN', addr: 1, devcode: 12, chan: 2, level: 255,
    });
    assert.deepStrictEqual(parseChannelMessage('!CHANFADE,002,021,006,255,00003000;'), {
        type: 'level', family: 'CHAN', addr: 2, devcode: 21, chan: 6, level: 255,
    });
    assert.deepStrictEqual(parseChannelMessage('!CHANSTOP,002,021,006;'), {
        type: 'stopped', family: 'CHAN', addr: 2, devcode: 21, chan: 6,
    });
    assert.deepStrictEqual(parseChannelMessage('!CHANERR,001,012,002,003;'), {
        type: 'status', family: 'CHAN', addr: 1, devcode: 12, chan: 2, status: 3,
    });
    assert.deepStrictEqual(parseChannelMessage('!CHANRGBCOLR,001,018,002,000,#FF0000;'), {
        type: 'colour', family: 'CHAN', addr: 1, devcode: 18, chan: 2, colour: '#FF0000', playing: false,
    });
    assert.deepStrictEqual(parseChannelMessage('!CHANRGBPLAY,002,015,003,064,#8054A2;'), {
        type: 'colour', family: 'CHAN', addr: 2, devcode: 15, chan: 3, colour: '#8054A2', playing: true,
    });
    assert.deepStrictEqual(parseChannelMessage('!CHANRGBCOLR,001,018,002,000,#80FF0000;'), {
        type: 'colour', family: 'CHAN', addr: 1, devcode: 18, chan: 2, colour: '#80FF0000', playing: false,
    });
    assert.strictEqual(parseChannelMessage('!OK,CHANFADE,001,012,002,030,00003000;'), null);
    assert.strictEqual(parseChannelMessage('!OK,CHANLEVELX,001,012,002;'), null);
    assert.strictEqual(parseChannelMessage('!CHANLEVELX,001,012;'), null);
    assert.strictEqual(parseChannelMessage('!DALIERR,001,017,F01,000;'), null);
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

test('TW circuits share one channel for brightness and colour-temperature sides', async () => {
    const {
        hasTwChannelPair,
        isTwCircuit,
        normalizeCircuit,
        parseChannelMessage,
        twColourFadeCommand,
        twColourQuery,
    } = await load();

    assert.strictEqual(normalizeCircuit('Tuneable white'), 'tw');
    assert.ok(isTwCircuit('tw'));
    const light = { module: '004', deviceId: '18', channel: '1', circuit: 'tw' };
    assert.ok(hasTwChannelPair(light));
    assert.strictEqual(twColourQuery(light), '?CHANTW,4,18,1;');
    assert.strictEqual(
        twColourFadeCommand(light, '#2700K', 3000),
        '$CHANTWCOLRFADE,4,18,1,#2700K,3000;'
    );
    assert.strictEqual(
        twColourFadeCommand({ ...light, channel: 'dmx2' }, 50, 0),
        '$DMXTWCOLRFADE,4,18,2,050,0;'
    );
    assert.deepStrictEqual(parseChannelMessage('!CHANTWCOLR,004,018,001,048,#3000K;'), {
        type: 'tw',
        family: 'CHAN',
        addr: 4,
        devcode: 18,
        chan: 1,
        twColour: '#3000K',
        kelvin: 3000,
        preset: 48,
    });
});

test('RGB/colour circuits share one channel for brightness and colour sides', async () => {
    const {
        COLOUR_SIDE_KINDS,
        colourFadeCommand,
        colourQuery,
        fadeCommand,
        hasColourChannelPair,
        hasDualChannelSides,
        normalizeCircuit,
    } = await load();

    assert.ok(COLOUR_SIDE_KINDS.includes('CHANRGBCOLR'));
    assert.ok(COLOUR_SIDE_KINDS.includes('DMXRGBCOLR'));
    assert.ok(COLOUR_SIDE_KINDS.includes('CHANRGBPLAY'));
    assert.ok(COLOUR_SIDE_KINDS.includes('DMXRGBPLAY'));
    assert.ok(COLOUR_SIDE_KINDS.includes('CHANTWCOLR'));
    assert.ok(COLOUR_SIDE_KINDS.includes('DMXTWCOLR'));

    const rgb = { module: '001', deviceId: '12', channel: '2', circuit: 'rgb' };
    assert.strictEqual(normalizeCircuit('colour'), 'rgb');
    assert.ok(hasColourChannelPair(rgb));
    assert.ok(hasDualChannelSides(rgb));
    assert.strictEqual(fadeCommand(rgb, 128, 0), '$CHANFADE,1,12,2,128,0;');
    assert.strictEqual(colourQuery(rgb), '?CHANRGB,1,12,2;');
    assert.strictEqual(
        colourFadeCommand(rgb, '#FF0000', 500),
        '$CHANRGBCOLRFADE,1,12,2,#FF0000,500;'
    );

    const dmx = { module: '003', deviceId: '15', channel: 'dmx1', circuit: 'rgbw' };
    assert.ok(hasColourChannelPair(dmx));
    assert.strictEqual(fadeCommand(dmx, 255, 0), '$DMXFADE,3,15,1,255,0;');
    assert.strictEqual(colourQuery(dmx), '?DMXRGB,3,15,1;');
    assert.strictEqual(
        colourFadeCommand(dmx, '#80FF0000', 0),
        '$DMXRGBCOLRFADE,3,15,1,#80FF0000,0;'
    );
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
    // Mains dimmers get a static Channel 1–N list when the NPU names catalog is offline.
    assert.ok(channelOptionsForDevice('12').every((item) => /^\d+$/.test(item.value)));
    assert.strictEqual(channelOptionsForDevice('12').length, 8);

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
        type: 'level', family: 'DMX', addr: 1, devcode: 15, chan: 2, level: 255,
    });
    assert.deepStrictEqual(parseChannelMessage('!DMXFADE,002,015,006,255,00005000;'), {
        type: 'level', family: 'DMX', addr: 2, devcode: 15, chan: 6, level: 255,
    });
    assert.deepStrictEqual(parseChannelMessage('!DMXSTOP,002,015,006;'), {
        type: 'stopped', family: 'DMX', addr: 2, devcode: 15, chan: 6,
    });
    assert.deepStrictEqual(parseChannelMessage('!DMXERR,002,015,001,002;'), {
        type: 'status', family: 'DMX', addr: 2, devcode: 15, chan: 1, status: 2,
    });
    assert.deepStrictEqual(parseChannelMessage('!DMXRGBCOLR,002,015,003,005,#8054A2;'), {
        type: 'colour', family: 'DMX', addr: 2, devcode: 15, chan: 3, colour: '#8054A2', playing: false,
    });
});

test('UBC DALI channels use DALIFADE / DALILEVELX like CHAN dimming', async () => {
    const {
        channelAddress,
        channelOptionsForDevice,
        colourFadeCommand,
        colourQuery,
        describeChannel,
        fadeCommand,
        levelQuery,
        parseChannelMessage,
        reportMatchesLight,
        usesDaliProtocol,
    } = await load();

    const options = channelOptionsForDevice('17');
    assert.ok(options.some((item) => item.value === '1' && item.label === 'Channel 1'));
    assert.ok(options.some((item) => item.value === '4' && item.label === 'Channel 4'));
    assert.ok(options.some((item) => item.value === 'dali1' && item.label === 'DALI channel 1'));
    assert.ok(options.some((item) => item.value === 'dali64' && item.label === 'DALI channel 64'));
    assert.ok(channelOptionsForDevice('145').some((item) => item.value === 'dali12'));

    const dali = { module: '002', deviceId: '17', channel: 'dali16', circuit: 'dim' };
    assert.deepStrictEqual(channelAddress(dali), { addr: 2, devcode: 17, chan: 16, family: 'DALI' });
    assert.ok(usesDaliProtocol(dali));
    assert.strictEqual(fadeCommand(dali, 255, 1000), '$DALIFADE,2,17,16,255,1000;');
    assert.strictEqual(levelQuery(dali), '?DALILEVELX,2,17,16;');
    assert.strictEqual(colourQuery(dali), null);
    assert.strictEqual(colourFadeCommand({ ...dali, circuit: 'rgb' }, '#ff0000', 0), null);
    assert.match(describeChannel(dali), /DALI channel 16/);

    // Ordinary UBC I/O stays on CHAN*.
    const io = { module: '002', deviceId: '17', channel: '1' };
    assert.strictEqual(fadeCommand(io, 30, 0), '$CHANFADE,2,17,1,30,0;');
    assert.strictEqual(levelQuery(io), '?CHANLEVELX,2,17,1;');

    assert.deepStrictEqual(parseChannelMessage('!DALILEVEL,001,017,002,254,099,02500;'), {
        type: 'level', family: 'DALI', addr: 1, devcode: 17, chan: 2, level: 254,
    });
    assert.deepStrictEqual(parseChannelMessage('!DALIFADE,002,017,016,255,00001000;'), {
        type: 'level', family: 'DALI', addr: 2, devcode: 17, chan: 16, level: 255,
    });
    assert.deepStrictEqual(parseChannelMessage('!DALISTOP,004,017,012;'), {
        type: 'stopped', family: 'DALI', addr: 4, devcode: 17, chan: 12,
    });
    assert.deepStrictEqual(parseChannelMessage('!DALIERR,001,017,002,025;'), {
        type: 'status', family: 'DALI', addr: 1, devcode: 17, chan: 2, status: 25,
    });

    const report = parseChannelMessage('!DALILEVELX,002,017,016,128,050,02500;');
    assert.ok(reportMatchesLight(dali, report));
    assert.ok(!reportMatchesLight(io, report));
    assert.ok(!reportMatchesLight({ module: '002', deviceId: '17', channel: '16' }, report));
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
