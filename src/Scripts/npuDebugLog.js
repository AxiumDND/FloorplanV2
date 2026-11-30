// Ring buffer of NPU TX/RX traffic for the Debug window.

const MAX_ENTRIES = 1000;

let entries = [];
let nextId = 1;

function append(entry) {
    const full = {
        id: nextId++,
        at: entry.at || Date.now(),
        direction: entry.direction === 'rx' ? 'rx' : 'tx',
        transport: entry.transport === 'tcp' ? 'tcp' : 'http',
        text: String(entry.text == null ? '' : entry.text),
    };
    entries.push(full);
    if (entries.length > MAX_ENTRIES) {
        entries = entries.slice(-MAX_ENTRIES);
    }
    return { ...full };
}

function getEntries() {
    return entries.map((entry) => ({ ...entry }));
}

function clear() {
    entries = [];
}

module.exports = {
    MAX_ENTRIES,
    append,
    getEntries,
    clear,
};
