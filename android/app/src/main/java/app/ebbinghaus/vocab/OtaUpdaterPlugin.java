package app.ebbinghaus.vocab;

import android.os.Handler;
import android.os.Looper;
import com.getcapacitor.Bridge;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "OtaUpdater")
public class OtaUpdaterPlugin extends Plugin {
    private static final long BOOT_WATCHDOG_TIMEOUT_MS = 12_000L;
    private static final Handler WATCHDOG_HANDLER = new Handler(Looper.getMainLooper());
    private static Runnable pendingWatchdogTask = null;

    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    public static void cancelBootWatchdog() {
        if (pendingWatchdogTask != null) {
            WATCHDOG_HANDLER.removeCallbacks(pendingWatchdogTask);
            pendingWatchdogTask = null;
        }
    }

    public static void scheduleBootWatchdog(Bridge bridge, OtaBundleManager manager) {
        cancelBootWatchdog();
        if (bridge == null || bridge.getServerUrl() != null || !manager.isBootedFromPending()) {
            return;
        }
        pendingWatchdogTask = () -> {
            pendingWatchdogTask = null;
            if (!manager.isBootedFromPending()) {
                return;
            }
            File fallbackDir = manager.rollbackUnconfirmedPending();
            if (fallbackDir != null) {
                bridge.setServerBasePath(fallbackDir.getAbsolutePath());
            } else {
                bridge.setServerAssetPath("public");
            }
        };
        WATCHDOG_HANDLER.postDelayed(pendingWatchdogTask, BOOT_WATCHDOG_TIMEOUT_MS);
    }

    @PluginMethod
    public void getState(PluginCall call) {
        OtaBundleManager manager = OtaBundleManager.getInstance(getContext());
        call.resolve(manager.getState());
    }

    @PluginMethod
    public void checkAndDownload(PluginCall call) {
        String manifestUrl = call.getString("manifestUrl", OtaBundleManager.DEFAULT_MANIFEST_URL);
        boolean force = Boolean.TRUE.equals(call.getBoolean("force", false));
        OtaBundleManager manager = OtaBundleManager.getInstance(getContext());

        executor.execute(() -> {
            JSObject result = manager.checkAndDownload(manifestUrl, force);
            call.resolve(result);
        });
    }

    @PluginMethod
    public void confirmReady(PluginCall call) {
        cancelBootWatchdog();
        OtaBundleManager manager = OtaBundleManager.getInstance(getContext());
        call.resolve(manager.confirmReady());
    }

    @PluginMethod
    public void applyNow(PluginCall call) {
        OtaBundleManager manager = OtaBundleManager.getInstance(getContext());
        File pendingDir = manager.prepareApplyNow();
        JSObject ret = new JSObject();
        if (pendingDir == null) {
            ret.put("ok", false);
            ret.put("error", "当前没有待生效的更新包");
            ret.put("state", manager.getState());
            call.resolve(ret);
            return;
        }

        Bridge bridge = getBridge();
        if (bridge != null && bridge.getServerUrl() == null) {
            scheduleBootWatchdog(bridge, manager);
            bridge.setServerBasePath(pendingDir.getAbsolutePath());
        }

        ret.put("ok", true);
        ret.put("state", manager.getState());
        call.resolve(ret);
    }

    @PluginMethod
    public void rollbackToBuiltIn(PluginCall call) {
        cancelBootWatchdog();
        OtaBundleManager manager = OtaBundleManager.getInstance(getContext());
        JSObject nextState = manager.rollbackToBuiltIn();

        Bridge bridge = getBridge();
        if (bridge != null && bridge.getServerUrl() == null) {
            bridge.setServerAssetPath("public");
        }

        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("state", nextState);
        call.resolve(ret);
    }

    @Override
    protected void handleOnDestroy() {
        cancelBootWatchdog();
        executor.shutdownNow();
        super.handleOnDestroy();
    }
}
