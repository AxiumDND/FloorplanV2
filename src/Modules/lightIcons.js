// Icon choices shown when setting up a light on the plan.

export const LIGHT_ICONS = [
    { id: 'downlight', label: 'Downlight' },
    { id: 'bulb', label: 'Bulb' },
    { id: 'lamp', label: 'Lamp' },
    { id: 'led-strip', label: 'LED strip' },
    { id: '5amp', label: '5 amp' },
    { id: 'pendant', label: 'Pendant' },
    { id: 'wall-wash', label: 'Wall wash' },
    { id: 'spotlight', label: 'Spotlight' },
    { id: 'coffer', label: 'Coffer' },
    { id: 'general', label: 'General' },
];

const ICON_IDS = new Set(LIGHT_ICONS.map((icon) => icon.id));

export function normalizeLightIcon(value) {
    const id = String(value || '').trim().toLowerCase();
    return ICON_IDS.has(id) ? id : 'general';
}

export function iconLabel(value) {
    const id = normalizeLightIcon(value);
    return LIGHT_ICONS.find((icon) => icon.id === id).label;
}

export function lightIconSvg(value) {
    const id = normalizeLightIcon(value);
    const common = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
    switch (id) {
        case 'downlight':
            return `<svg ${common}><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2.2"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2"/></svg>`;
        case 'bulb':
            return `<svg ${common}><path d="M9 18h6"/><path d="M10 21h4"/><path d="M12 3a5 5 0 0 0-3 9c.6.6 1 1.4 1 2.2V16h4v-1.8c0-.8.4-1.6 1-2.2a5 5 0 0 0-3-9z"/></svg>`;
        case 'lamp':
            return `<svg ${common}><path d="M8 10h8l-1.5-5h-5L8 10z"/><path d="M12 10v7"/><path d="M9 21h6"/><path d="M12 3v2"/></svg>`;
        case 'led-strip':
            return `<svg ${common}><rect x="3" y="9" width="18" height="6" rx="2"/><path d="M7 12h.01M12 12h.01M17 12h.01"/></svg>`;
        case '5amp':
            return `<svg ${common}><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8.5 15V9l3 4 3-4v6"/><path d="M8 18.5h8"/></svg>`;
        case 'pendant':
            return `<svg ${common}><path d="M12 3v6"/><path d="M8 9h8l-1.8 7H9.8L8 9z"/><path d="M10 21h4"/></svg>`;
        case 'wall-wash':
            return `<svg ${common}><path d="M4 5v14"/><path d="M8 8l8-3v14l-8-3V8z"/><path d="M16 10h4M16 14h3"/></svg>`;
        case 'spotlight':
            return `<svg ${common}><circle cx="12" cy="8" r="3"/><path d="M12 11v3"/><path d="M7 20l5-6 5 6"/><path d="M9 4.5 7 3M15 4.5 17 3"/></svg>`;
        case 'coffer':
            return `<svg ${common}><rect x="4" y="6" width="16" height="12" rx="1.5"/><rect x="7" y="9" width="10" height="6" rx="1"/><path d="M9 12h6"/></svg>`;
        default:
            return `<svg ${common}><circle cx="12" cy="12" r="7"/><path d="M12 8v4l2.5 1.5"/></svg>`;
    }
}

export function guessIconFromName(name) {
    const text = String(name || '').toLowerCase();
    if (/\b5\s*amp\b|\b5a\b|mains/.test(text)) return '5amp';
    if (/strip|tape|linear|undercabinet|under.?cabinet/.test(text)) return 'led-strip';
    if (/downlight|down.?light/.test(text)) return 'downlight';
    if (/pendant/.test(text)) return 'pendant';
    if (/coffer/.test(text)) return 'coffer';
    if (/wall.?wash|sconce|wall light/.test(text)) return 'wall-wash';
    if (/spot/.test(text)) return 'spotlight';
    if (/lamp|bedside|task/.test(text)) return 'lamp';
    if (/bulb|mirror/.test(text)) return 'bulb';
    return 'general';
}
