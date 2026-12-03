package com.modelighting.modefloorplan;

import android.os.Bundle;
import android.view.View;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Local UTF-8 TCP plugin for NPU event monitor (port 26).
        registerPlugin(ModeTcpSocketPlugin.class);
        super.onCreate(savedInstanceState);
        applyImmersiveMode();
        tuneWebViewForLowPowerTablets();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            applyImmersiveMode();
        }
    }

    /** Kiosk-style tablet UI: hide status + navigation bars; swipe to reveal transiently. */
    private void applyImmersiveMode() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        final WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (controller == null) {
            return;
        }
        controller.hide(WindowInsetsCompat.Type.statusBars() | WindowInsetsCompat.Type.navigationBars());
        controller.setSystemBarsBehavior(
            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        );
    }

    /**
     * Android 10 WebView: keep GPU compositing, kill rubber-band overscroll,
     * and avoid wide-viewport layout thrash on fixed tablet kiosks.
     */
    private void tuneWebViewForLowPowerTablets() {
        final Bridge bridge = getBridge();
        if (bridge == null) {
            return;
        }
        final WebView webView = bridge.getWebView();
        if (webView == null) {
            return;
        }

        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setNestedScrollingEnabled(false);
        webView.setLayerType(View.LAYER_TYPE_HARDWARE, null);

        final WebSettings settings = webView.getSettings();
        if (settings == null) {
            return;
        }
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        // Floorplan is not a zoomable document; pinch zoom adds gesture work for no gain.
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setMediaPlaybackRequiresUserGesture(true);
    }
}
