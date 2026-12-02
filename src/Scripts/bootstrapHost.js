/**
 * Install the Capacitor host adapter when not running under Electron.
 * Electron still exposes window.myAPI via preload.js.
 */
import { installCapacitorHost } from './capacitorAdapter.js';

const isElectron = typeof navigator !== 'undefined'
    && /\bElectron\//.test(navigator.userAgent || '');

if (!isElectron) {
    installCapacitorHost();
}
