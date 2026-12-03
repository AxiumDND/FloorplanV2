const test = require('node:test');
const assert = require('node:assert');

const load = () => import('../src/Modules/sceneLevels.js');

test('scene set queries use the assigned scene number', async () => {
    const { sceneSetQuery, sceneSetNamesQuery } = await load();
    assert.strictEqual(sceneSetQuery({ scene: '008' }), '?SCNSET,8;');
    assert.strictEqual(sceneSetNamesQuery({ scene: '42' }), '?SCNSETNAMES,42;');
    assert.strictEqual(sceneSetQuery({ scene: '0' }), null);
});

test('SCNSET replies assemble channel levels and names', async () => {
    const {
        assembleSceneDefinition,
        groupSceneChannelRows,
        isSceneSetComplete,
        isSceneSetNamesComplete,
    } = await load();
    const setMessages = [
        '!OK,SCNSET,00003;',
        '!SCNSET,00003;',
        '!SCNFADE,00003,00001000;',
        '!SCNCHAN,00003,002,21,005,255;',
        '!SCNCHANRGBCOLR,00003,002,21,005,#FF7F00;',
        '!SCNCHANTWCOLR,00003,002,18,001,#2700K;',
        '!SCNDALI,00003,003,17,BST,200;',
        '!SCNEND,00003;',
    ];
    const nameMessages = [
        '!OK,SCNSETNAMES,00003;',
        '!SCNSETNAMES,00003;',
        '!SCNCHANNAME,00003,002,21,005,Downlights;',
        '!SCNCHANRGBCOLRNAME,00003,002,21,005,Downlights;',
        '!SCNCHANTWCOLRNAME,00003,002,18,001,Ambient;',
        '!SCNDALINAME,00003,003,17,BST,All;',
        '!SCNSETNAMESEND,00003;',
    ];

    assert.strictEqual(isSceneSetComplete(setMessages), true);
    assert.strictEqual(isSceneSetNamesComplete(nameMessages), true);

    const definition = assembleSceneDefinition(setMessages, nameMessages);
    assert.strictEqual(definition.scene, 3);
    assert.strictEqual(definition.fadeMs, 1000);
    assert.strictEqual(definition.levels.length, 2);
    assert.deepStrictEqual(definition.levels[0], {
        kind: 'CHAN',
        addr: 2,
        devcode: 21,
        chan: 5,
        daliId: null,
        level: 255,
        name: 'Downlights',
    });
    assert.deepStrictEqual(definition.levels[1], {
        kind: 'DALI',
        addr: 3,
        devcode: 17,
        chan: null,
        daliId: 'BST',
        level: 200,
        name: 'All',
    });
    assert.strictEqual(definition.rgbColours.length, 1);
    assert.strictEqual(definition.rgbColours[0].kind, 'CHANRGBCOLR');
    assert.strictEqual(definition.twColours.length, 1);
    assert.deepStrictEqual(definition.twColours[0], {
        kind: 'CHANTWCOLR',
        addr: 2,
        devcode: 18,
        chan: 1,
        daliId: null,
        value: '#2700K',
        name: 'Ambient',
    });

    // Colour/TW first, brightness nested under the matching channel — not brightness-first.
    const groups = groupSceneChannelRows(definition);
    assert.strictEqual(groups[0].colour.kind, 'CHANRGBCOLR');
    assert.strictEqual(groups[0].level.kind, 'CHAN');
    assert.strictEqual(groups[0].level.chan, 5);
    assert.strictEqual(groups[1].colour.kind, 'CHANTWCOLR');
    assert.strictEqual(groups[1].level, null);
    assert.strictEqual(groups[2].colour, null);
    assert.strictEqual(groups[2].level.daliId, 'BST');
});

test('RGB colour edits rewrite SCNCHANRGBCOLR / SCNDMXRGBCOLR values', async () => {
    const {
        assembleSceneDefinition,
        applyRgbColourEdits,
        buildSceneSetSaveCommand,
        levelEditKey,
    } = await load();
    const definition = assembleSceneDefinition([
        '!SCNSET,00003;',
        '!SCNCHAN,00003,002,21,005,255;',
        '!SCNCHANRGBCOLR,00003,002,21,005,#FF7F00;',
        '!SCNDMX,00003,004,15,001,200;',
        '!SCNDMXRGBCOLR,00003,004,15,001,#80FF0000;',
        '!SCNEND,00003;',
    ]);
    const rgbKey = levelEditKey(definition.rgbColours[0]);
    const rgbwKey = levelEditKey(definition.rgbColours[1]);
    const edited = applyRgbColourEdits(definition, {
        [rgbKey]: '#00AA55',
        [rgbwKey]: '#12AABB',
    });
    assert.strictEqual(edited.rgbColours[0].value, '#00AA55');
    assert.strictEqual(edited.rgbColours[1].value, '#8012AABB');
    const command = buildSceneSetSaveCommand(3, edited);
    assert.ok(command.includes('$SCNCHANRGBCOLR,3,2,21,5,#00AA55;'));
    assert.ok(command.includes('$SCNDMXRGBCOLR,3,4,15,1,#8012AABB;'));
});

test('save command rewrites the full SCNSET transaction including colour entries', async () => {
    const { assembleSceneDefinition, applyLevelEdits, buildSceneSetSaveCommand, levelEditKey } = await load();
    const definition = assembleSceneDefinition([
        '!SCNSET,00003;',
        '!SCNFADE,00003,1000;',
        '!SCNCHAN,00003,002,21,005,255;',
        '!SCNCHANRGBCOLR,00003,002,21,005,#FF7F00;',
        '!SCNDALI,00003,003,17,012,200;',
        '!SCNEND,00003;',
    ]);
    const key = levelEditKey(definition.levels[0]);
    const edited = applyLevelEdits(definition, { [key]: 128 });
    const command = buildSceneSetSaveCommand(3, edited);
    assert.ok(command.startsWith('$SCNSET,3;'));
    assert.ok(command.includes('$SCNFADE,3,1000;'));
    assert.ok(command.includes('$SCNCHAN,3,2,21,5,128;'));
    assert.ok(command.includes('$SCNCHANRGBCOLR,3,2,21,5,#FF7F00;'));
    assert.ok(command.includes('$SCNDALI,3,3,17,12,200;'));
    assert.ok(command.endsWith('$SCNEND,3;'));
});

test('demo scene definitions invent many per-room channel sliders', async () => {
    const {
        clearDemoSceneLevels,
        demoSceneDefinition,
        groupSceneChannelRows,
        levelEditKey,
        applyLevelEdits,
        saveDemoSceneDefinition,
    } = await load();
    clearDemoSceneLevels();

    const hallEvening = demoSceneDefinition({ scene: '42', area: '4' });
    assert.ok(hallEvening);
    assert.strictEqual(hallEvening.demo, true);
    assert.ok(hallEvening.levels.length >= 4, 'hall should invent several channels');
    assert.ok(hallEvening.levels.every((item) => item.level > 0));
    assert.ok(hallEvening.levels.every((item) => /Hall|Entrance/.test(item.name || '')));

    const kitchenDay = demoSceneDefinition({ scene: '11', area: '1' });
    assert.ok(kitchenDay.levels.length >= 5);
    assert.ok(kitchenDay.levels[0].name.toLowerCase().includes('kitchen'));
    assert.strictEqual(kitchenDay.levels[0].level, 255);

    const hallOff = demoSceneDefinition({ scene: '44', area: '4' });
    assert.ok(hallOff.levels.every((item) => item.level === 0));

    const landingNight = demoSceneDefinition({ scene: '103', area: '10' });
    assert.ok(landingNight.levels.length >= 4);
    assert.ok(landingNight.levels.every((item) => item.level > 0 && item.level < 100));

    const masterDay = demoSceneDefinition({ scene: '61', area: '6' });
    assert.ok(masterDay.twColours.length >= 1);
    assert.strictEqual(masterDay.twColours[0].kind, 'CHANTWCOLR');
    assert.strictEqual(masterDay.twColours[0].devcode, 18);
    assert.ok(masterDay.rgbColours.length >= 1);
    assert.strictEqual(masterDay.rgbColours[0].kind, 'DMXRGBCOLR');

    const masterGroups = groupSceneChannelRows(masterDay);
    const twGroup = masterGroups.find((group) => group.colour && group.colour.kind === 'CHANTWCOLR');
    const rgbGroup = masterGroups.find((group) => group.colour && group.colour.kind === 'DMXRGBCOLR');
    assert.ok(twGroup && twGroup.level && twGroup.level.devcode === 18);
    assert.ok(rgbGroup && rgbGroup.level && rgbGroup.level.kind === 'DMX');

    // Save sticks in-session for demo reopen.
    const key = levelEditKey(hallEvening.levels[0]);
    const edited = applyLevelEdits(hallEvening, { [key]: 42 });
    saveDemoSceneDefinition(edited);
    const reopened = demoSceneDefinition({ scene: '42', area: '4' });
    assert.strictEqual(reopened.levels[0].level, 42);

    clearDemoSceneLevels();
    const afterClear = demoSceneDefinition({ scene: '42', area: '4' });
    assert.notStrictEqual(afterClear.levels[0].level, 42);

    assert.strictEqual(demoSceneDefinition({ scene: '0' }), null);
});

test('mergeHostSceneDefinitions tags circuits per NPU and definitionForHost splits them', async () => {
    const {
        assembleSceneDefinition,
        mergeHostSceneDefinitions,
        definitionForHost,
        levelEditKey,
        formatLevelLabel,
    } = await load();

    const defA = assembleSceneDefinition([
        '!SCNSET,00011;',
        '!SCNCHAN,00011,001,12,001,200;',
        '!SCNEND,00011;',
    ]);
    const defB = assembleSceneDefinition([
        '!SCNSET,00071;',
        '!SCNCHAN,00071,002,12,001,100;',
        '!SCNEND,00071;',
    ]);
    const merged = mergeHostSceneDefinitions([
        { host: '10.0.0.1', binding: { host: '10.0.0.1', area: 1, number: 11 }, definition: defA },
        { host: '10.0.0.2', binding: { host: '10.0.0.2', area: 7, number: 71 }, definition: defB },
    ]);
    assert.strictEqual(merged.multiHost, true);
    assert.strictEqual(merged.levels.length, 2);
    assert.ok(merged.levels.every((item) => item.host));
    assert.match(formatLevelLabel(merged.levels[0]), /10\.0\.0\./);
    assert.notStrictEqual(
        levelEditKey(merged.levels[0]),
        levelEditKey(merged.levels[1])
    );

    const onlyB = definitionForHost(merged, '10.0.0.2');
    assert.strictEqual(onlyB.levels.length, 1);
    assert.strictEqual(onlyB.levels[0].host, '10.0.0.2');
    assert.strictEqual(onlyB.levels[0].addr, 2);
});
