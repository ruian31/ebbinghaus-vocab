package app.ebbinghaus.vocab;

import android.app.UiModeManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import androidx.appcompat.app.AppCompatDelegate;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 将应用内主题偏好（light / dark / system）同步到 Android 系统级夜间模式：
 * - Android 12+ 通过 UiModeManager.setApplicationNightMode 持久化，确保冷启动第 0ms 的系统启动屏背景与状态栏即为暗黑模式
 * - 兼容旧版 Android 通过 SharedPreferences + AppCompatDelegate.setDefaultNightMode 在启动前生效
 */
@CapacitorPlugin(name = "ThemeSync")
public class ThemeSyncPlugin extends Plugin {
    private static final String PREFS_NAME = "ebbinghaus_theme_prefs";
    private static final String KEY_THEME_MODE = "theme_mode";

    public static void applySavedNightMode(Context context) {
        if (context == null) return;
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String mode = prefs.getString(KEY_THEME_MODE, "system");
            applyAppCompatNightMode(mode);
        } catch (Exception ignored) {
            // ignore
        }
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

    private static void applySystemAppNightMode(Context context, String mode) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            return;
        }
        try {
            UiModeManager uiModeManager =
                (UiModeManager) context.getSystemService(Context.UI_MODE_SERVICE);
            if (uiModeManager == null) return;
            if ("dark".equals(mode)) {
                uiModeManager.setApplicationNightMode(UiModeManager.MODE_NIGHT_YES);
            } else if ("light".equals(mode)) {
                uiModeManager.setApplicationNightMode(UiModeManager.MODE_NIGHT_NO);
            } else {
                uiModeManager.setApplicationNightMode(UiModeManager.MODE_NIGHT_AUTO);
            }
        } catch (Exception ignored) {
            // ignore restricted OEM ROM exceptions
        }
    }

    @PluginMethod
    public void setThemeMode(PluginCall call) {
        String raw = call.getString("mode", "system");
        String mode = "dark".equals(raw) || "light".equals(raw) ? raw : "system";
        Context context = getContext();
        if (context != null) {
            context
                .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_THEME_MODE, mode)
                .apply();
            applySystemAppNightMode(context, mode);
            if (getActivity() != null) {
                getActivity().runOnUiThread(() -> applyAppCompatNightMode(mode));
            }
        }
        JSObject ret = new JSObject();
        ret.put("mode", mode);
        call.resolve(ret);
    }
}
