/**
 * Native CapacitorHttp when running inside a Capacitor shell.
 * Bypasses WebView CORS / mixed-content for LAN NPU HTTP (Info + /gateway).
 */

export function capacitorHttpPlugin() {
    try {
        const Cap = globalThis.Capacitor;
        if (!Cap || typeof Cap.isNativePlatform !== 'function' || !Cap.isNativePlatform()) {
            return null;
        }
        const plugin = Cap.Plugins && Cap.Plugins.CapacitorHttp;
        return plugin && typeof plugin.request === 'function' ? plugin : null;
    } catch {
        return null;
    }
}

/**
 * @param {{ url: string, method?: string, headers?: object, data?: string, connectTimeout?: number, readTimeout?: number }} options
 * @returns {Promise<{ status: number, data: string }>}
 */
export async function nativeHttpRequest(options = {}) {
    const plugin = capacitorHttpPlugin();
    if (!plugin) {
        throw new Error('CapacitorHttp is not available.');
    }
    const response = await plugin.request({
        url: options.url,
        method: options.method || 'GET',
        headers: options.headers || {},
        data: options.data,
        connectTimeout: options.connectTimeout,
        readTimeout: options.readTimeout,
    });
    return {
        status: Number(response && response.status) || 0,
        data: String((response && response.data) != null ? response.data : ''),
    };
}
