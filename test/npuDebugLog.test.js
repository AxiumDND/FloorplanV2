const test = require('node:test');
const assert = require('node:assert');

function freshLog() {
    // Reload so each test starts with an empty buffer and id counter.
    const modulePath = require.resolve('../src/Scripts/npuDebugLog');
    delete require.cache[modulePath];
    return require(modulePath);
}

test('append stores direction, transport and text and assigns ids', () => {
    const log = freshLog();
    const first = log.append({ direction: 'tx', transport: 'http', text: '$OK;', at: 1000 });
    const second = log.append({ direction: 'rx', transport: 'tcp', text: '!OK;', at: 1001 });

    assert.strictEqual(first.id, 1);
    assert.strictEqual(second.id, 2);
    assert.deepStrictEqual(log.getEntries(), [
        { id: 1, at: 1000, direction: 'tx', transport: 'http', text: '$OK;' },
        { id: 2, at: 1001, direction: 'rx', transport: 'tcp', text: '!OK;' },
    ]);
});

test('clear empties the buffer', () => {
    const log = freshLog();
    log.append({ direction: 'tx', transport: 'http', text: '$OK;' });
    log.clear();
    assert.deepStrictEqual(log.getEntries(), []);
});

test('ring buffer keeps only the newest MAX_ENTRIES', () => {
    const log = freshLog();
    for (let i = 0; i < log.MAX_ENTRIES + 5; i++) {
        log.append({ direction: 'tx', transport: 'http', text: String(i), at: i });
    }
    const entries = log.getEntries();
    assert.strictEqual(entries.length, log.MAX_ENTRIES);
    assert.strictEqual(entries[0].text, '5');
    assert.strictEqual(entries[entries.length - 1].text, String(log.MAX_ENTRIES + 4));
});
