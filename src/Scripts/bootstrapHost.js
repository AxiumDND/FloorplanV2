/**
 * Host bootstrap for the shared renderer.
 * Electron: preload already exposed `window.myAPI`.
 * Capacitor / browser: install the thin adapter so `hostApi` has a backing bridge.
 */
import { installCapacitorHost } from './capacitorAdapter.js';

const isElectron = typeof navigator !== 'undefined'
    && /\bElectron\//.test(navigator.userAgent || '');

if (!isElectron) {
    installCapacitorHost();
}
