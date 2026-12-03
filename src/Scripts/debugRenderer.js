// Electron-only NPU debug window (classic script, not the shared module graph).
// Uses window.myAPI from preload directly — intentional exception to hostApi.
const logEl = document.getElementById('debug-log');
const metaEl = document.getElementById('debug-meta');
const filterEl = document.getElementById('debug-direction-filter');
const autoscrollEl = document.getElementById('debug-autoscroll');
const clearBtn = document.getElementById('debug-clear-btn');
const copyBtn = document.getElementById('debug-copy-btn');

/** @type {Array<{id:number,at:number,direction:string,transport:string,text:string}>} */
let entries = [];

function formatTime(at) {
    const date = new Date(at);
    const hh = String(date.getHours()).padStart(2, '0');
    const mm = String(date.getMinutes()).padStart(2, '0');
    const ss = String(date.getSeconds()).padStart(2, '0');
    const ms = String(date.getMilliseconds()).padStart(3, '0');
    return `${hh}:${mm}:${ss}.${ms}`;
}

function visibleEntries() {
    const filter = filterEl ? filterEl.value : 'all';
    if (filter === 'tx' || filter === 'rx') {
        return entries.filter((entry) => entry.direction === filter);
    }
    return entries;
}

function updateMeta() {
    if (!metaEl) {
        return;
    }
    const shown = visibleEntries().length;
    const total = entries.length;
    if (total === 0) {
        metaEl.textContent = 'Waiting for traffic…';
        return;
    }
    const latest = entries[entries.length - 1];
    metaEl.textContent = `${shown} shown · ${total} buffered · last ${String(latest.direction).toUpperCase()} over ${latest.transport}`;
}

function render() {
    if (!logEl) {
        return;
    }
    const visible = visibleEntries();
    logEl.replaceChildren();

    if (visible.length === 0) {
        const empty = document.createElement('li');
        empty.className = 'debug-empty';
        empty.textContent = entries.length
            ? 'No entries match this filter.'
            : 'No NPU traffic yet. Connect and use lights or scenes to see TX/RX here.';
        logEl.appendChild(empty);
        updateMeta();
        return;
    }

    const fragment = document.createDocumentFragment();
    visible.forEach((entry) => {
        const row = document.createElement('li');
        row.className = `debug-row is-${entry.direction}`;
        row.dataset.id = String(entry.id);

        const time = document.createElement('span');
        time.className = 'debug-time';
        time.textContent = formatTime(entry.at);

        const dir = document.createElement('span');
        dir.className = 'debug-dir';
        dir.textContent = entry.direction.toUpperCase();

        const transport = document.createElement('span');
        transport.className = 'debug-transport';
        transport.textContent = entry.transport;

        const text = document.createElement('pre');
        text.className = 'debug-text';
        text.textContent = entry.text;

        row.append(time, dir, transport, text);
        fragment.appendChild(row);
    });
    logEl.appendChild(fragment);
    updateMeta();

    if (autoscrollEl && autoscrollEl.checked) {
        logEl.parentElement.scrollTop = logEl.parentElement.scrollHeight;
    }
}

function appendEntry(entry) {
    if (!entry || typeof entry.id !== 'number') {
        return;
    }
    if (entries.some((existing) => existing.id === entry.id)) {
        return;
    }
    entries.push(entry);
    render();
}

function formatForCopy() {
    return visibleEntries()
        .map((entry) => `${formatTime(entry.at)}\t${entry.direction.toUpperCase()}\t${entry.transport}\t${entry.text}`)
        .join('\n');
}

async function loadHistory() {
    const result = await window.myAPI.getNpuDebugLog();
    if (!result.success) {
        if (metaEl) {
            metaEl.textContent = result.error || 'Could not load debug log';
        }
        return;
    }
    entries = Array.isArray(result.data) ? result.data.slice() : [];
    render();
}

if (filterEl) {
    filterEl.addEventListener('change', render);
}

if (clearBtn) {
    clearBtn.addEventListener('click', async () => {
        const result = await window.myAPI.clearNpuDebugLog();
        if (!result.success) {
            if (metaEl) {
                metaEl.textContent = result.error || 'Could not clear debug log';
            }
            return;
        }
        entries = [];
        render();
    });
}

if (copyBtn) {
    copyBtn.addEventListener('click', async () => {
        const text = formatForCopy();
        try {
            await navigator.clipboard.writeText(text);
            if (metaEl) {
                metaEl.textContent = text
                    ? `Copied ${visibleEntries().length} line(s) to clipboard`
                    : 'Nothing to copy';
            }
        } catch (error) {
            if (metaEl) {
                metaEl.textContent = error.message || 'Copy failed';
            }
        }
    });
}

window.myAPI.onNpuDebugEntry(appendEntry);
loadHistory();
