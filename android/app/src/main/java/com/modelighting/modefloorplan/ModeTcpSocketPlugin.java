package com.modelighting.modefloorplan;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Minimal UTF-8 TCP client for eDIN+ gateway events on port 26.
 * Capacitor WebView cannot open raw sockets; this backs the Android event monitor.
 */
@CapacitorPlugin(name = "ModeTcpSocket")
public class ModeTcpSocketPlugin extends Plugin {
    private final AtomicInteger nextId = new AtomicInteger(1);
    private final Map<Integer, Socket> sockets = new ConcurrentHashMap<>();

    @PluginMethod
    public void connect(PluginCall call) {
        final String ipAddress = call.getString("ipAddress", "");
        final Integer port = call.getInt("port", 26);
        final Integer timeoutSec = call.getInt("timeout", 5);

        if (ipAddress == null || ipAddress.trim().isEmpty()) {
            call.reject("IP address is required.");
            return;
        }

        new Thread(() -> {
            Socket socket = new Socket();
            try {
                int timeoutMs = Math.max(1, timeoutSec == null ? 5 : timeoutSec) * 1000;
                socket.connect(new InetSocketAddress(ipAddress.trim(), port == null ? 26 : port), timeoutMs);
                socket.setTcpNoDelay(true);
                int client = nextId.getAndIncrement();
                sockets.put(client, socket);
                JSObject ret = new JSObject();
                ret.put("client", client);
                call.resolve(ret);
            } catch (IOException error) {
                try {
                    socket.close();
                } catch (IOException ignored) {
                    // ignore
                }
                call.reject(error.getMessage() == null ? "TCP connect failed." : error.getMessage());
            }
        }, "mode-tcp-connect").start();
    }

    @PluginMethod
    public void send(PluginCall call) {
        final Integer client = call.getInt("client", -1);
        final String data = call.getString("data", "");
        if (client == null || client < 0) {
            call.reject("No client specified.");
            return;
        }
        final Socket socket = sockets.get(client);
        if (socket == null || !socket.isConnected() || socket.isClosed()) {
            call.reject("Socket not connected.");
            return;
        }
        new Thread(() -> {
            try {
                OutputStream out = socket.getOutputStream();
                out.write(data.getBytes(StandardCharsets.UTF_8));
                out.flush();
                call.resolve();
            } catch (IOException error) {
                call.reject(error.getMessage() == null ? "TCP send failed." : error.getMessage());
            }
        }, "mode-tcp-send").start();
    }

    @PluginMethod
    public void read(PluginCall call) {
        final Integer client = call.getInt("client", -1);
        final Integer expectLen = call.getInt("expectLen", 4096);
        final Integer timeoutSec = call.getInt("timeout", 20);
        if (client == null || client < 0) {
            call.reject("No client specified.");
            return;
        }
        final Socket socket = sockets.get(client);
        if (socket == null || !socket.isConnected() || socket.isClosed()) {
            call.reject("Socket not connected.");
            return;
        }
        new Thread(() -> {
            try {
                int length = Math.max(1, Math.min(65536, expectLen == null ? 4096 : expectLen));
                int timeoutMs = Math.max(0, (timeoutSec == null ? 20 : timeoutSec) * 1000);
                socket.setSoTimeout(timeoutMs);
                InputStream in = socket.getInputStream();
                byte[] buffer = new byte[length];
                int read = in.read(buffer, 0, length);
                if (read < 0) {
                    call.reject("EOF");
                    return;
                }
                JSObject ret = new JSObject();
                ret.put("result", new String(buffer, 0, read, StandardCharsets.UTF_8));
                call.resolve(ret);
            } catch (java.net.SocketTimeoutException timeout) {
                JSObject ret = new JSObject();
                ret.put("result", "");
                call.resolve(ret);
            } catch (IOException error) {
                call.reject(error.getMessage() == null ? "TCP read failed." : error.getMessage());
            }
        }, "mode-tcp-read").start();
    }

    @PluginMethod
    public void disconnect(PluginCall call) {
        final Integer client = call.getInt("client", -1);
        if (client == null || client < 0) {
            call.reject("No client specified.");
            return;
        }
        Socket socket = sockets.remove(client);
        if (socket != null) {
            try {
                socket.close();
            } catch (IOException ignored) {
                // ignore
            }
        }
        JSObject ret = new JSObject();
        ret.put("client", client);
        call.resolve(ret);
    }

    /** Close every TCP client when the WebView/plugin is destroyed (app exit / process reclaim). */
    @Override
    protected void handleOnDestroy() {
        closeAllSockets();
        super.handleOnDestroy();
    }

    private void closeAllSockets() {
        for (Socket socket : sockets.values()) {
            if (socket == null) {
                continue;
            }
            try {
                socket.close();
            } catch (IOException ignored) {
                // ignore
            }
        }
        sockets.clear();
    }
}
