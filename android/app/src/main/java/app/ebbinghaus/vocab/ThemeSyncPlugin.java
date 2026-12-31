package app.ebbinghaus.vocab;

import android.app.UiModeManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.content.res.Resources;
import android.os.Build;
import androidx.appcompat.app.AppCompatDelegate;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 将应用内主题偏好（light / dark / system）同步到 Android 系统级夜间模式，并提供不受应用内覆盖污染的真实系统深浅色：
 * - Android 12+ 通过 UiModeManager.setApplicationNightMode 持久化，确保冷启动第 0ms 的系统启动屏背景与状态栏即匹配用户偏好
 * - 兼容旧版 Android 通过 SharedPreferences + AppCompatDelegate.setDefaultNightMode 在启动前生效
 * - 运行期切换主题仅持久化偏好，延后至 Activity 退后台（onStop）再提交系统级夜间模式，避免前台触发 uiMode 变更引起闪屏或打断 View Transition 动画
 * - 通过 Resources.getSystem() 读取设备真实系统深浅色，避免应用级夜间覆盖污染 WebView 的 prefers-color-scheme
 */
@CapacitorPlugin(name = "ThemeSync")
public class ThemeSyncPlugin extends Plugin {
    private static final String PREFS_NAME = "ebbinghaus_theme_prefs";
    private static final String KEY_THEME_MODE = "theme_mode";
    private static final String KEY_APPLIED_SYSTEM_MODE = "applied_system_mode";

    private String pendingMode = null;
    private Boolean lastReportedSystemDark = null;

    public static void applySavedNightMode(Context context) {
        if (context == null) return;
        // Android 12+ 已由 UiModeManager.setApplicationNightMode 在系统侧持久化冷启动主题；
        // 仅在 Android 11 及以下启动前通过 AppCompatDelegate 生效，避免与 UiModeManager 叠加触发多余配置变更
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            return;
        }
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String mode = normalizeMode(prefs.getString(KEY_THEME_MODE, "system"));
            applyAppCompatNightMode(mode);
        } catch (Exception ignored) {
            // ignore
        }
    }

    private static String normalizeMode(String raw) {
        if ("dark".equals(raw) || "light".equals(raw)) {
            return raw;
        }
        return "system";
    }

    private static void applyAppCompatNightMode(String mode) {
        int target;
        if ("dark".equals(mode)) {
            target = AppCompatDelegate.MODE_NIGHT_YES;
        } else if ("light".equals(mode)) {
            target = AppCompatDelegate.MODE_NIGHT_NO;
        } else {
            target = AppCompatDelegate.MODE_NIGHT_FOLLOW_SYSTEM;
        }
        if (AppCompatDelegate.getDefaultNightMode() != target) {
            AppCompatDelegate.setDefaultNightMode(target);
        }
    }

    private static boolean applySystemAppNightMode(Context context, String mode) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            return false;
        }
        try {
            UiModeManager uiModeManager =
                (UiModeManager) context.getSystemService(Context.UI_MODE_SERVICE);
            if (uiModeManager == null) return false;
            if ("dark".equals(mode)) {
                uiModeManager.setApplicationNightMode(UiModeManager.MODE_NIGHT_YES);
            } else if ("light".equals(mode)) {
                uiModeManager.setApplicationNightMode(UiModeManager.MODE_NIGHT_NO);
            } else {
                uiModeManager.setApplicationNightMode(UiModeManager.MODE_NIGHT_AUTO);
            }
            return true;
        } catch (Exception ignored) {
            // ignore restricted OEM ROM exceptions
            return false;
        }
    }

    /**
     * 读取设备真实系统深浅色（不受应用级 UiModeManager.setApplicationNightMode / AppCompatDelegate 覆盖影响）
     */
    private static boolean readSystemDarkMode(Context context) {
        try {
            Resources systemResources = Resources.getSystem();
            if (systemResources != null) {
                int nightMask =
                    systemResources.getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
                if (nightMask == Configuration.UI_MODE_NIGHT_YES) {
                    return true;
                }
                if (nightMask == Configuration.UI_MODE_NIGHT_NO) {
                    return false;
                }
            }
        } catch (Exception ignored) {
            // fallback below
        }
        if (context != null) {
            try {
                UiModeManager uiModeManager =
                    (UiModeManager) context.getSystemService(Context.UI_MODE_SERVICE);
                if (uiModeManager != null) {
                    return uiModeManager.getNightMode() == UiModeManager.MODE_NIGHT_YES;
                }
            } catch (Exception ignored) {
                // ignore
            }
        }
        return false;
    }

    @Override
    public void load() {
        super.load();
        lastReportedSystemDark = readSystemDarkMode(getContext());
    }

    public void checkSystemDarkModeChange() {
        boolean isDark = readSystemDarkMode(getContext());
        if (lastReportedSystemDark == null || lastReportedSystemDark != isDark) {
            lastReportedSystemDark = isDark;
            JSObject data = new JSObject();
            data.put("isDark", isDark);
            notifyListeners("systemDarkModeChange", data);
        }
    }

    @Override
    protected void handleOnConfigurationChanged(Configuration newConfig) {
        super.handleOnConfigurationChanged(newConfig);
        checkSystemDarkModeChange();
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        checkSystemDarkModeChange();
    }

    @Override
    protected void handleOnStop() {
        super.handleOnStop();
        flushPendingSystemNightMode();
    }

    private void flushPendingSystemNightMode() {
        Context context = getContext();
        if (context == null) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String targetMode = pendingMode != null
            ? pendingMode
            : normalizeMode(prefs.getString(KEY_THEME_MODE, "system"));
        String appliedMode = prefs.getString(KEY_APPLIED_SYSTEM_MODE, null);
        pendingMode = null;

        if (targetMode.equals(appliedMode)) {
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            if (applySystemAppNightMode(context, targetMode)) {
                prefs.edit().putString(KEY_APPLIED_SYSTEM_MODE, targetMode).apply();
            }
        }
    }

    @PluginMethod
    public void getSystemDarkMode(PluginCall call) {
        boolean isDark = readSystemDarkMode(getContext());
        lastReportedSystemDark = isDark;
        JSObject ret = new JSObject();
        ret.put("isDark", isDark);
        call.resolve(ret);
    }

    @PluginMethod
    public void setThemeMode(PluginCall call) {
        String mode = normalizeMode(call.getString("mode", "system"));
        Context context = getContext();
        if (context != null) {
            context
                .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_THEME_MODE, mode)
                .apply();
            pendingMode = mode;
        }
        boolean systemDark = readSystemDarkMode(context);
        lastReportedSystemDark = systemDark;
        JSObject ret = new JSObject();
        ret.put("mode", mode);
        ret.put("systemDark", systemDark);
        call.resolve(ret);
    }
}
