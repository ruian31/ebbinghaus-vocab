package app.ebbinghaus.vocab;

import android.net.Uri;
import android.os.Bundle;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import com.getcapacitor.PluginHandle;
import java.io.File;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        ThemeSyncPlugin.applySavedNightMode(this);
        registerPlugin(AppUpdatePlugin.class);
        registerPlugin(ReminderSettingsPlugin.class);
        registerPlugin(OtaUpdaterPlugin.class);
        registerPlugin(ThemeSyncPlugin.class);
        super.onCreate(savedInstanceState);

        setupOtaHotUpdateOverlay();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (!hasFocus) return;
        Bridge bridge = getBridge();
        if (bridge == null) return;
        PluginHandle handle = bridge.getPlugin("ThemeSync");
        if (handle != null && handle.getInstance() instanceof ThemeSyncPlugin) {
            ((ThemeSyncPlugin) handle.getInstance()).checkSystemDarkModeChange();
        }
    }

    /**
     * 离线 APK 模式下初始化前端 OTA 热更新与 /dicts/* 叠层回退：
     * - 开发期 live-reload（bridge.getServerUrl() != null）自动跳过，避免干扰本地 Vite 调试
     * - 激活热更包时，仅页面与 JS/CSS 走热更目录，43MB 离线词库 /dicts/* 缺失时透明回退 APK 内置 assets/public/dicts/*
     */
    private void setupOtaHotUpdateOverlay() {
        Bridge bridge = getBridge();
        if (bridge == null || bridge.getServerUrl() != null) {
            return;
        }

        OtaBundleManager otaManager = OtaBundleManager.getInstance(this);
        File bootOtaDir = otaManager.initOnBoot();

        bridge.setWebViewClient(new BridgeWebViewClient(bridge) {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                WebResourceResponse fallbackDict = tryServeBuiltInDictFallback(bridge, otaManager, request);
                if (fallbackDict != null) {
                    return fallbackDict;
                }
                return super.shouldInterceptRequest(view, request);
            }
        });

        if (bootOtaDir != null) {
            if (otaManager.isBootedFromPending()) {
                OtaUpdaterPlugin.scheduleBootWatchdog(bridge, otaManager);
            }
            bridge.setServerBasePath(bootOtaDir.getAbsolutePath());
        }
    }

    private WebResourceResponse tryServeBuiltInDictFallback(
        Bridge bridge,
        OtaBundleManager otaManager,
        WebResourceRequest request
    ) {
        if (!otaManager.isUsingOta() || request == null || request.getUrl() == null) {
            return null;
        }
        Uri url = request.getUrl();
        String host = url.getHost();
        if (host == null || !host.equalsIgnoreCase(bridge.getHost())) {
            return null;
        }
        String rawPath = url.getPath();
        if (rawPath == null || !rawPath.startsWith("/dicts/")) {
            return null;
        }
        String relativePath = rawPath.replaceFirst("^/+", "");
        if (relativePath.isEmpty() || relativePath.contains("..") || relativePath.contains("\\") || relativePath.contains("\0")) {
            return null;
        }

        // 若热更包自身包含该词库文件，交由默认 localServer 提供
        File activeOtaDir = otaManager.getActiveBootDir();
        if (activeOtaDir != null && new File(activeOtaDir, relativePath).isFile()) {
            return null;
        }

        try {
            InputStream assetStream = getAssets().open("public/" + relativePath);
            String lower = relativePath.toLowerCase(Locale.US);
            String mime = lower.endsWith(".json") ? "application/json" : "application/octet-stream";
            Map<String, String> headers = new HashMap<>();
            headers.put("Cache-Control", "no-cache");
            return new WebResourceResponse(mime, "UTF-8", 200, "OK", headers, assetStream);
        } catch (Exception ignored) {
            return null;
        }
    }
}
