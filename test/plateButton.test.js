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
    assert.deepEqual(layoutButtons('7'), [1, 2, 3, 4, 6, 8, 9]);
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
        releaseCommands,
        describeButtonPressTx,
        pressCommand,
        BUTTON_EVENTS,
        BUTTON_HOLD_MS,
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
    assert.deepEqual(releaseCommands(plate, 9, { held: false }), [
        '$BTNSTATE,10,2,9,5;',
        '$BTNSTATE,10,2,9,0;',
    ]);
    assert.deepEqual(releaseCommands(plate, 9, { held: true }), [
        '$BTNSTATE,10,2,9,6;',
        '$BTNSTATE,10,2,9,0;',
    ]);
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
    const tx = describeButtonPressTx(plate, 9);
    assert.equal(tx.holdMs, BUTTON_HOLD_MS);
    assert.deepEqual(tx.shortSequence, [
        '$BTNSTATE,10,2,9,1;',
        '$BTNSTATE,10,2,9,5;',
        '$BTNSTATE,10,2,9,0;',
    ]);
    assert.deepEqual(tx.holdSequence, [
        '$BTNSTATE,10,2,9,1;',
        '$BTNSTATE,10,2,9,2;',
        '$BTNSTATE,10,2,9,6;',
        '$BTNSTATE,10,2,9,0;',
    ]);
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
        buttonPotColour,
        buttonDisplayName,
        demoButtonFaces,
        plateColumnLayout,
        plateCalloutSide,
        plateCallouts,
        PLATE_GRID_SLOTS,
    } = await loadPlate();
    assert.equal(paletteColour(3).name, 'Green');
    assert.equal(paletteColour(0).hex, '#111418');
    assert.deepEqual(paletteColour(3).rgb, { r: 63, g: 191, b: 106 });
    assert.equal(paletteCssRgb(3), 'rgb(63, 191, 106)');
    // On colour drives the centre slit on black keys (demo keypad blue = palette 4; sticky green is UI state).
    assert.equal(buttonPotColour(6), 'rgb(46, 196, 199)');
    assert.equal(buttonPotColour(4), 'rgb(61, 126, 232)');
    assert.equal(paletteColour(3).hex, '#3fbf6a'); // pressed/mode-set green matches palette Green
    assert.equal(buttonDisplayName({ text: 'Day', name: 'Style' }, 1), 'Day');
    assert.equal(buttonDisplayName({ text: '', name: 'Style' }, 1), 'Style');
    assert.equal(buttonDisplayName({}, 4), 'Button 4');
    const demo = demoButtonFaces({ layout: '2' });
    assert.equal(demo.length, 2);
    assert.equal(demo[0].btn, 1);
    assert.equal(demo[1].btn, 9);
    const keypad = demoButtonFaces({ layout: '10' });
    assert.equal(keypad.length, 10);
    assert.equal(keypad[0].text, '1');
    assert.equal(keypad[8].text, 'Off');
    assert.equal(keypad[9].text, 'All On');
    assert.ok(keypad.every((face) => face.colour === 4 && face.demoKeypad === true));
    assert.deepEqual(PLATE_GRID_SLOTS, [1, 2, 3, 4, 9, 5, 6, 7, 8, 10]);
    const ten = plateColumnLayout('10');
    assert.equal(ten.columns.length, 2);
    assert.deepEqual(ten.columns[0].stack, [1, 2, 3, 4]);
    assert.equal(ten.columns[0].bottom, 9);
    assert.deepEqual(ten.columns[1].stack, [5, 6, 7, 8]);
    assert.equal(ten.columns[1].bottom, 10);
    const five = plateColumnLayout('5');
    assert.equal(five.columns.length, 2);
    assert.deepEqual(five.columns[0].stack, [1, 2, 3, 4]);
    assert.equal(five.columns[0].bottom, 9);
    assert.deepEqual(five.columns[1].stack, []);
    assert.equal(five.columns[1].bottom, null);
    const seven = plateColumnLayout('7');
    assert.equal(seven.columns.length, 2);
    assert.deepEqual(seven.columns[0].stack, [1, 2, 3, 4]);
    assert.equal(seven.columns[0].bottom, 9);
    assert.deepEqual(seven.columns[1].stack, [6, 8]);
    assert.equal(seven.columns[1].bottom, null);
    const two = plateColumnLayout('2');
    assert.equal(two.columns.length, 2);
    assert.deepEqual(two.columns[0].stack, [1]);
    assert.equal(two.columns[0].bottom, 9);
    assert.deepEqual(two.columns[1].stack, []);
    assert.equal(two.columns[1].bottom, null);
    assert.equal(plateCalloutSide(1), 'left');
    assert.equal(plateCalloutSide(9), 'left');
    assert.equal(plateCalloutSide(6), 'right');
    assert.equal(plateCalloutSide(10), 'right');
    assert.deepEqual(plateCallouts('2'), [
        { btn: 1, side: 'left' },
        { btn: 9, side: 'left' },
    ]);
    assert.deepEqual(plateCallouts('5').map((item) => item.btn), [1, 2, 3, 4, 9]);
    assert.ok(plateCallouts('5').every((item) => item.side === 'left'));
    assert.deepEqual(plateCallouts('7'), [
        { btn: 1, side: 'left' },
        { btn: 2, side: 'left' },
        { btn: 3, side: 'left' },
        { btn: 4, side: 'left' },
        { btn: 6, side: 'right' },
        { btn: 8, side: 'right' },
        { btn: 9, side: 'left' },
    ]);
    assert.equal(plateCallouts('10').length, 10);
    assert.equal(plateCallouts('10').filter((item) => item.side === 'right').length, 5);
});
