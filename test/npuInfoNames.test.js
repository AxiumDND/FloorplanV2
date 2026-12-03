const test = require('node:test');
const assert = require('node:assert');

const load = () => import('../src/Modules/npuInfoNames.js');

const SAMPLE = `!EDIN NAMES FILE
PROJECTNAME,Demo House
AREA,1,Kitchen
AREA,2,Hall
PLATE,10,2,2,Hall plate
MODULE,1,12,1,Kitchen dimmer
MODULE,3,17,2,UBC landing
MODULE,5,24,2,Landing multisensor
MODULE,6,9,1,Contact inputs
MODULE,7,30,1,MBus splitter
MODULE,8,15,1,IO without named outputs
CHAN,1,12,1,1,Kitchen downlights
CHAN,1,12,2,1,Kitchen pendants
CHAN,3,17,1,2,Landing 0-10V
DALI,3,17,1,2,DALI Channel 1
DALI,3,17,12,2,Main Downlights
DMX,2,15,3,1,Feature wash
`;

test('parseNamesFile reads areas, plates, modules and CHAN/DALI/DMX circuits', async () => {
    const {
        parseNamesFile,
        listCircuits,
        listPlates,
        circuitChannelValue,
        circuitsToChannelOptions,
    } = await load();
    const catalog = parseNamesFile(SAMPLE);

    assert.strictEqual(catalog.projectName, 'Demo House');
    assert.deepStrictEqual(catalog.areas.map((a) => a.name), ['Kitchen', 'Hall']);
    assert.deepStrictEqual(listPlates(catalog), [
        { addr: 10, devcode: 2, area: 2, name: 'Hall plate' },
    ]);
    assert.strictEqual(catalog.circuits.length, 6);

    const ubc = listCircuits(catalog, { deviceCode: 17, addr: 3 });
    assert.strictEqual(ubc.length, 3);
    assert.deepStrictEqual(
        ubc.map((c) => circuitChannelValue(c)),
        ['1', 'dali1', 'dali12']
    );

    const options = circuitsToChannelOptions(ubc, catalog.areas);
    assert.ok(options.some((item) => item.value === 'dali12' && /Main Downlights/.test(item.label)));
    assert.ok(options.some((item) => item.value === '1' && /Landing 0-10V/.test(item.label)));

    const dmx = listCircuits(catalog, { deviceCode: '15', family: 'DMX' });
    assert.deepStrictEqual(dmx.map((c) => circuitChannelValue(c)), ['dmx3']);
});

test('listCircuits filters by deviceCode and addr independently', async () => {
    const { parseNamesFile, listCircuits } = await load();
    const catalog = parseNamesFile(SAMPLE);
    assert.strictEqual(listCircuits(catalog, { deviceCode: 12 }).length, 2);
    assert.strictEqual(listCircuits(catalog, { addr: 3 }).length, 3);
    assert.strictEqual(listCircuits(catalog, { deviceCode: 99 }).length, 0);
});

test('cache helpers store catalog for shared consumers', async () => {
    const {
        parseNamesFile,
        setCachedCatalog,
        getCachedCatalog,
        listCachedCircuits,
        clearCachedCatalog,
    } = await load();
    clearCachedCatalog();
    setCachedCatalog(parseNamesFile(SAMPLE));
    assert.strictEqual(getCachedCatalog().circuits.length, 6);
    assert.strictEqual(listCachedCircuits({ deviceCode: 17 }).length, 3);
    clearCachedCatalog();
    assert.strictEqual(listCachedCircuits({ deviceCode: 17 }).length, 0);
});

test('listModules and module select values round-trip addr|devcode', async () => {
    const {
        parseNamesFile,
        listModules,
        moduleSelectValue,
        parseModuleSelectValue,
    } = await load();
    const modules = listModules(parseNamesFile(SAMPLE));
    assert.strictEqual(modules.length, 6);
    assert.deepStrictEqual(
        modules.map((module) => moduleSelectValue(module)),
        ['1|12', '3|17', '5|24', '6|9', '7|30', '8|15']
    );
    assert.deepStrictEqual(parseModuleSelectValue('3|17'), { addr: 3, devcode: 17 });
    assert.strictEqual(parseModuleSelectValue('nope'), null);
});

test('listLightingModules keeps only modules with CHAN/DALI/DMX outputs', async () => {
    const {
        parseNamesFile,
        listLightingModules,
        listPlates,
        moduleSelectValue,
    } = await load();
    const catalog = parseNamesFile(SAMPLE);
    assert.deepStrictEqual(listPlates(catalog).map((plate) => plate.addr), [10]);
    const lighting = listLightingModules(catalog);
    assert.deepStrictEqual(
        lighting.map((module) => moduleSelectValue(module)),
        ['1|12', '3|17']
    );
    assert.ok(!lighting.some((module) => module.devcode === 24));
    assert.ok(!lighting.some((module) => module.devcode === 9));
    assert.ok(!lighting.some((module) => module.devcode === 30));
    assert.ok(!lighting.some((module) => module.addr === 8));
});

test('useDemoNamesCatalog installs modules for demo light addresses', async () => {
    const {
        useDemoNamesCatalog,
        listCachedModules,
        listCachedLightingModules,
        listCachedCircuits,
        listCachedPlates,
        clearCachedCatalog,
        moduleSelectValue,
    } = await load();
    clearCachedCatalog();
    useDemoNamesCatalog();
    const modules = listCachedModules();
    const lighting = listCachedLightingModules();
    assert.ok(modules.some((module) => moduleSelectValue(module) === '1|12'));
    assert.ok(modules.some((module) => moduleSelectValue(module) === '2|12'));
    assert.ok(modules.some((module) => moduleSelectValue(module) === '3|15'));
    assert.deepStrictEqual(
        lighting.map((module) => moduleSelectValue(module)).sort(),
        modules.map((module) => moduleSelectValue(module)).sort()
    );
    assert.ok(listCachedCircuits({ addr: 1, deviceCode: 12 }).length >= 8);
    assert.ok(listCachedCircuits({ addr: 3, deviceCode: 15 }).some((c) => c.family === 'DMX'));
    assert.ok(listCachedPlates().some((plate) => plate.addr === 10 && plate.name === 'Hall plate'));
    assert.ok(listCachedPlates().some((plate) => plate.addr === 13 && plate.name === 'Landing plate'));
    assert.ok(!lighting.some((module) => module.devcode === 2));
    clearCachedCatalog();
});
