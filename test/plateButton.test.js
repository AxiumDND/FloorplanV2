'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const loadPlate = () => import('../src/Modules/plateButton.js');

test('normalizePlateLayout defaults unknown values to 5', async () => {
    const { normalizePlateLayout, layoutButtons } = await loadPlate();
    assert.equal(normalizePlateLayout('10'), '10');
    assert.equal(normalizePlateLayout('7'), '7');
    assert.equal(normalizePlateLayout(''), '5');
    assert.deepEqual(layoutButtons('2'), [1, 9]);
    assert.deepEqual(layoutButtons('5'), [1, 2, 3, 4, 9]);
    assert.deepEqual(layoutButtons('7'), [1, 2, 3, 4, 5, 6, 9]);
    assert.deepEqual(layoutButtons('10'), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
});

test('formatPlateAddress and describePlate use three-digit MBus addresses', async () => {
    const { formatPlateAddress, describePlate, plateAddress } = await loadPlate();
    assert.equal(formatPlateAddress('10'), '010');
    assert.equal(formatPlateAddress('0'), '');
    assert.equal(plateAddress({ address: '010' }), 10);
    assert.match(describePlate({ address: '010', deviceId: '2', layout: '5' }), /010/);
    assert.match(describePlate({ address: '010', deviceId: '2', layout: '5' }), /5 button/);
});

test('queries and short/hold press commands follow gateway syntax', async () => {
    const {
        styleQuery,
        colourQuery,
        textQuery,
        statusQuery,
        shortPressCommand,
        holdPressCommand,
        pressOnCommand,
        holdOnCommand,
        releaseCommand,
        pressCommand,
        BUTTON_EVENTS,
    } = await loadPlate();
    const plate = { address: '010', deviceId: '2' };
    assert.equal(styleQuery(plate), '?BTNSTYLE,10,2,ALL;');
    assert.equal(colourQuery(plate), '?BTNCOLR,10,2,ALL;');
    assert.equal(textQuery(plate), '?BTNTEXT,10,2,ALL;');
    assert.equal(statusQuery(plate), '?BTN,10,2,ALL;');
    assert.equal(pressCommand(plate, 9, BUTTON_EVENTS.PRESS_ON), '$BTNSTATE,10,2,9,1;');
    assert.equal(pressCommand(plate, 9, BUTTON_EVENTS.HOLD_OFF), '$BTNSTATE,10,2,9,6;');
    assert.equal(pressOnCommand(plate, 9), '$BTNSTATE,10,2,9,1;');
    assert.equal(holdOnCommand(plate, 9), '$BTNSTATE,10,2,9,2;');
    assert.equal(releaseCommand(plate, 9, { held: false }), '$BTNSTATE,10,2,9,5;$BTNSTATE,10,2,9,0;');
    assert.equal(releaseCommand(plate, 9, { held: true }), '$BTNSTATE,10,2,9,6;$BTNSTATE,10,2,9,0;');
    assert.equal(
        shortPressCommand(plate, 9),
        '$BTNSTATE,10,2,9,1;$BTNSTATE,10,2,9,5;$BTNSTATE,10,2,9,0;'
    );
    assert.equal(
        holdPressCommand(plate, 9),
        '$BTNSTATE,10,2,9,1;$BTNSTATE,10,2,9,2;$BTNSTATE,10,2,9,6;$BTNSTATE,10,2,9,0;'
    );
});

test('parsePlateMessage understands BTNCOLR, BTNTEXT, BTNSTYLE and PLATENAME', async () => {
    const { parsePlateMessage, reportMatchesPlate } = await loadPlate();
    assert.deepEqual(parsePlateMessage('!BTNCOLR,010,002,009,003;'), {
        type: 'colour',
        addr: 10,
        devcode: 2,
        btn: 9,
        colour: 3,
    });
    assert.deepEqual(parsePlateMessage('!BTNTEXT,010,002,001,Day;'), {
        type: 'text',
        addr: 10,
        devcode: 2,
        btn: 1,
        text: 'Day',
    });
    assert.deepEqual(parsePlateMessage('!BTNSTYLE,010,002,001,001,000,Evening;'), {
        type: 'style',
        addr: 10,
        devcode: 2,
        btn: 1,
        icon: 1,
        style: 0,
        name: 'Evening',
    });
    assert.deepEqual(parsePlateMessage('!PLATENAME,010,002,01,07,00004,Hall;'), {
        type: 'plate',
        addr: 10,
        devcode: 2,
        plateStyle: 1,
        access: 7,
        area: 4,
        name: 'Hall',
    });
    assert.equal(
        reportMatchesPlate({ address: '010', deviceId: '2' }, { addr: 10, devcode: 2 }),
        true
    );
    assert.equal(
        reportMatchesPlate({ address: '010', deviceId: '2' }, { addr: 11, devcode: 2 }),
        false
    );
});

test('paletteColour maps documented eDIN button palette entries to RGB', async () => {
    const {
        paletteColour,
        paletteCssRgb,
        buttonLabelColour,
        buttonDisplayName,
        demoButtonFaces,
    } = await loadPlate();
    assert.equal(paletteColour(3).name, 'Green');
    assert.equal(paletteColour(0).hex, '#111418');
    assert.deepEqual(paletteColour(3).rgb, { r: 63, g: 191, b: 106 });
    assert.equal(paletteCssRgb(3), 'rgb(63, 191, 106)');
    assert.equal(buttonLabelColour(1), '#12161c');
    assert.equal(buttonLabelColour(0), '#f4f7fb');
    assert.equal(buttonDisplayName({ text: 'Day', name: 'Style' }, 1), 'Day');
    assert.equal(buttonDisplayName({ text: '', name: 'Style' }, 1), 'Style');
    assert.equal(buttonDisplayName({}, 4), 'Button 4');
    const demo = demoButtonFaces({ layout: '2' });
    assert.equal(demo.length, 2);
    assert.equal(demo[0].btn, 1);
    assert.equal(demo[1].btn, 9);
});
