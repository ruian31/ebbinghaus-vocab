package app.ebbinghaus.vocab;

import android.Manifest;
import android.app.AlarmManager;
import android.app.AppOpsManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.os.Process;
import android.provider.Settings;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Android 提醒保活与系统权限设置桥接插件：
 * - 实时查询通知权限、通知渠道横幅/锁屏级别、忽略电池优化状态、精确闹钟权限、小米自启动状态及设备厂商信息
 * - 提供一键跳转电池优化/后台无限制、厂商自启动管理、精确闹钟、通知分类（横幅/锁屏）设置页（自动探测并优雅兜底）
 */
@CapacitorPlugin(name = "ReminderSettings")
public class ReminderSettingsPlugin extends Plugin {
    private static final String REMINDER_CHANNEL_ID = "ebbinghaus-review";
    private static final int MIUI_OP_AUTO_START = 10008;

    @PluginMethod
    public void getStatus(PluginCall call) {
        try {
            Context context = getContext();
            String vendor = detectVendorKey();

            JSObject ret = new JSObject();
            ret.put("manufacturer", vendor);
            ret.put("rawManufacturer", Build.MANUFACTURER != null ? Build.MANUFACTURER : "");
            ret.put("rawBrand", Build.BRAND != null ? Build.BRAND : "");
            ret.put("apiLevel", Build.VERSION.SDK_INT);
            ret.put("notificationsGranted", areNotificationsGranted(context));
            ret.put("batteryOptimizationIgnored", isBatteryOptimizationIgnored(context));
            ret.put("exactAlarmGranted", isExactAlarmGranted(context));
            ret.put("exactAlarmSupported", Build.VERSION.SDK_INT >= Build.VERSION_CODES.S);
            ret.put("autoStartState", detectAutoStartState(context, vendor));
            ret.put("channelHighImportance", isReminderChannelHighImportance(context));
            ret.put("channelLockscreenVisible", isReminderChannelLockscreenVisible(context));
            ret.put("hasAutoStartPage", findFirstResolvableIntent(context, buildAutoStartIntents(context, vendor)) != null);
            ret.put("hasVendorBatteryPage", findFirstResolvableIntent(context, buildVendorBatteryIntents(context, vendor)) != null);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("读取系统提醒权限状态失败: " + e.getMessage());
        }
    }

    @PluginMethod
    public void openNotificationSettings(PluginCall call) {
        Context context = getContext();
        String pkg = context.getPackageName();
        List<Intent> candidates = new ArrayList<>();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Intent intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
            intent.putExtra(Settings.EXTRA_APP_PACKAGE, pkg);
            candidates.add(intent);
        } else {
            Intent intent = new Intent("android.settings.APP_NOTIFICATION_SETTINGS");
            intent.putExtra("app_package", pkg);
            intent.putExtra("app_uid", context.getApplicationInfo().uid);
            candidates.add(intent);
        }

        if (tryStartFirst(context, candidates)) {
            resolveOpenResult(call, true, "notifications");
            return;
        }
        if (openAppDetailsFallback(context)) {
            resolveOpenResult(call, true, "app-details");
            return;
        }
        resolveOpenResult(call, false, "none");
    }

    @PluginMethod
    public void openReminderChannelSettings(PluginCall call) {
        Context context = getContext();
        String pkg = context.getPackageName();
        String channelId = call.getString("channelId", REMINDER_CHANNEL_ID);
        if (channelId == null || channelId.trim().isEmpty()) {
            channelId = REMINDER_CHANNEL_ID;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager manager =
                (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null && manager.getNotificationChannel(channelId) != null) {
                Intent channelIntent = new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS);
                channelIntent.putExtra(Settings.EXTRA_APP_PACKAGE, pkg);
                channelIntent.putExtra(Settings.EXTRA_CHANNEL_ID, channelId);
                if (tryStartIntent(context, channelIntent)) {
                    resolveOpenResult(call, true, "channel");
                    return;
                }
            }

            Intent appNotifIntent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
            appNotifIntent.putExtra(Settings.EXTRA_APP_PACKAGE, pkg);
            if (tryStartIntent(context, appNotifIntent)) {
                resolveOpenResult(call, true, "notifications");
                return;
            }
        }

        if (openAppDetailsFallback(context)) {
            resolveOpenResult(call, true, "app-details");
            return;
        }
        resolveOpenResult(call, false, "none");
    }

    @PluginMethod
    public void openBatteryOptimizationSettings(PluginCall call) {
        Context context = getContext();
        String pkg = context.getPackageName();
        String vendor = detectVendorKey();
        boolean preferVendor = Boolean.TRUE.equals(call.getBoolean("preferVendorPage", false));

        // 已放行系统 Doze 或明确希望打开厂商后台策略页时，优先尝试厂商专属省电策略页
        if (preferVendor || isBatteryOptimizationIgnored(context)) {
            if (tryStartFirst(context, buildVendorBatteryIntents(context, vendor))) {
                resolveOpenResult(call, true, "vendor-battery");
                return;
            }
        }

        // 优先拉起 Android 原生一键“忽略电池优化”确认弹窗（无需在列表中翻找）
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !isBatteryOptimizationIgnored(context)) {
            Intent directDialog = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
            directDialog.setData(Uri.parse("package:" + pkg));
            if (tryStartIntent(context, directDialog)) {
                resolveOpenResult(call, true, "dialog");
                return;
            }
        }

        // 次选厂商专属省电策略页
        if (tryStartFirst(context, buildVendorBatteryIntents(context, vendor))) {
            resolveOpenResult(call, true, "vendor-battery");
            return;
        }

        // 次选系统电池优化列表页
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            Intent listIntent = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
            if (tryStartIntent(context, listIntent)) {
                resolveOpenResult(call, true, "system-battery");
                return;
            }
        }

        // 最终兜底到当前应用详情页
        if (openAppDetailsFallback(context)) {
            resolveOpenResult(call, true, "app-details");
            return;
        }
        resolveOpenResult(call, false, "none");
    }

    @PluginMethod
    public void openAutoStartSettings(PluginCall call) {
        Context context = getContext();
        String vendor = detectVendorKey();

        if (tryStartFirst(context, buildAutoStartIntents(context, vendor))) {
            resolveOpenResult(call, true, "autostart");
            return;
        }

        if (openAppDetailsFallback(context)) {
            resolveOpenResult(call, true, "app-details");
            return;
        }
        resolveOpenResult(call, false, "none");
    }

    @PluginMethod
    public void openExactAlarmSettings(PluginCall call) {
        Context context = getContext();
        String pkg = context.getPackageName();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            Intent exactIntent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM);
            exactIntent.setData(Uri.parse("package:" + pkg));
            if (tryStartIntent(context, exactIntent)) {
                resolveOpenResult(call, true, "exact-alarm");
                return;
            }
            // 部分 ROM 不支持带 package URI，退回不带 URI 重试
            Intent genericExact = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM);
            if (tryStartIntent(context, genericExact)) {
                resolveOpenResult(call, true, "exact-alarm");
                return;
            }
        }

        if (openAppDetailsFallback(context)) {
            resolveOpenResult(call, true, "app-details");
            return;
        }
        resolveOpenResult(call, false, "none");
    }

    @PluginMethod
    public void openAppDetailsSettings(PluginCall call) {
        if (openAppDetailsFallback(getContext())) {
            resolveOpenResult(call, true, "app-details");
            return;
        }
        resolveOpenResult(call, false, "none");
    }

    // -------------------------------------------------------------------------
    // Status helpers
    // -------------------------------------------------------------------------

    private boolean areNotificationsGranted(Context context) {
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) {
            return false;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED;
        }
        return true;
    }

    private boolean isBatteryOptimizationIgnored(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
            return true;
        }
        try {
            PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
            return pm != null && pm.isIgnoringBatteryOptimizations(context.getPackageName());
        } catch (Exception ignored) {
            return false;
        }
    }

    private boolean isExactAlarmGranted(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            return true;
        }
        try {
            AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            return am != null && am.canScheduleExactAlarms();
        } catch (Exception ignored) {
            return false;
        }
    }

    private boolean isReminderChannelHighImportance(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return true;
        }
        try {
            NotificationManager nm =
                (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return true;
            NotificationChannel ch = nm.getNotificationChannel(REMINDER_CHANNEL_ID);
            if (ch == null) return true;
            return ch.getImportance() >= NotificationManager.IMPORTANCE_HIGH;
        } catch (Exception ignored) {
            return true;
        }
    }

    private boolean isReminderChannelLockscreenVisible(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return true;
        }
        try {
            NotificationManager nm =
                (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return true;
            NotificationChannel ch = nm.getNotificationChannel(REMINDER_CHANNEL_ID);
            if (ch == null) return true;
            return ch.getLockscreenVisibility() != Notification.VISIBILITY_SECRET;
        } catch (Exception ignored) {
            return true;
        }
    }

    /**
     * 检测自启动权限状态：
     * - 小米/HyperOS：通过 AppOpsManager 私有 op 10008 (OP_AUTO_START) 探测，返回 granted / denied
     * - 一加/OPPO/华为/vivo 等：系统不开放公开读取接口，诚实返回 unknown
     */
    private String detectAutoStartState(Context context, String vendor) {
        if ("xiaomi".equals(vendor)) {
            try {
                AppOpsManager appOps =
                    (AppOpsManager) context.getSystemService(Context.APP_OPS_SERVICE);
                if (appOps != null) {
                    Method checkOpNoThrow = AppOpsManager.class.getMethod(
                        "checkOpNoThrow",
                        int.class,
                        int.class,
                        String.class
                    );
                    Object result = checkOpNoThrow.invoke(
                        appOps,
                        MIUI_OP_AUTO_START,
                        Process.myUid(),
                        context.getPackageName()
                    );
                    if (result instanceof Integer) {
                        int mode = (Integer) result;
                        if (mode == AppOpsManager.MODE_ALLOWED) {
                            return "granted";
                        }
                        if (mode == AppOpsManager.MODE_IGNORED || mode == AppOpsManager.MODE_ERRORED) {
                            return "denied";
                        }
                    }
                }
            } catch (Exception ignored) {
                return "unknown";
            }
        }
        return "unknown";
    }

    private static String detectVendorKey() {
        String combined = (
            (Build.MANUFACTURER != null ? Build.MANUFACTURER : "") + " " +
            (Build.BRAND != null ? Build.BRAND : "")
        ).toLowerCase(Locale.US);

        if (combined.contains("xiaomi") || combined.contains("redmi") || combined.contains("poco") || combined.contains("blackshark")) {
            return "xiaomi";
        }
        if (combined.contains("honor")) {
            return "honor";
        }
        if (combined.contains("huawei")) {
            return "huawei";
        }
        if (combined.contains("oppo") || combined.contains("oneplus") || combined.contains("realme")) {
            return "oppo";
        }
        if (combined.contains("vivo") || combined.contains("iqoo")) {
            return "vivo";
        }
        if (combined.contains("meizu")) {
            return "meizu";
        }
        if (combined.contains("samsung")) {
            return "samsung";
        }
        return "generic";
    }

    // -------------------------------------------------------------------------
    // Vendor Intent builders
    // -------------------------------------------------------------------------

    private List<Intent> buildAutoStartIntents(Context context, String vendor) {
        List<Intent> list = new ArrayList<>();
        String pkg = context.getPackageName();

        switch (vendor) {
            case "xiaomi":
                list.add(componentIntent(
                    "com.miui.securitycenter",
                    "com.miui.permcenter.autostart.AutoStartManagementActivity"
                ));
                Intent miuiAutoStart = new Intent("miui.intent.action.OP_AUTO_START");
                miuiAutoStart.addCategory(Intent.CATEGORY_DEFAULT);
                list.add(miuiAutoStart);
                Intent miuiPerm = new Intent("miui.intent.action.APP_PERM_EDITOR");
                miuiPerm.addCategory(Intent.CATEGORY_DEFAULT);
                miuiPerm.putExtra("extra_pkgname", pkg);
                list.add(miuiPerm);
                break;

            case "huawei":
                list.add(componentIntent(
                    "com.huawei.systemmanager",
                    "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"
                ));
                list.add(componentIntent(
                    "com.huawei.systemmanager",
                    "com.huawei.systemmanager.appcontrol.activity.StartupAppControlActivity"
                ));
                list.add(componentIntent(
                    "com.huawei.systemmanager",
                    "com.huawei.systemmanager.optimize.process.ProtectActivity"
                ));
                break;

            case "honor":
                list.add(componentIntent(
                    "com.hihonor.systemmanager",
                    "com.hihonor.systemmanager.startupmgr.ui.StartupNormalAppListActivity"
                ));
                list.add(componentIntent(
                    "com.hihonor.systemmanager",
                    "com.hihonor.systemmanager.appcontrol.activity.StartupAppControlActivity"
                ));
                list.add(componentIntent(
                    "com.huawei.systemmanager",
                    "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"
                ));
                list.add(componentIntent(
                    "com.huawei.systemmanager",
                    "com.huawei.systemmanager.appcontrol.activity.StartupAppControlActivity"
                ));
                break;

            case "oppo":
                // ColorOS 13–16（OPPO / 一加 / 真我）：自启动列表位于 com.oplus.battery
                Intent oplusBatteryAction = new Intent("com.oplus.battery.permission.startup.StartupAppListActivity");
                oplusBatteryAction.addCategory(Intent.CATEGORY_DEFAULT);
                list.add(oplusBatteryAction);
                list.add(componentIntent(
                    "com.oplus.battery",
                    "com.oplus.startupapp.view.StartupAppListActivity"
                ));
                // 兼容早期 ColorOS 11/12 路径
                list.add(componentIntent(
                    "com.oplus.safecenter",
                    "com.oplus.safecenter.permission.startup.StartupAppListActivity"
                ));
                list.add(componentIntent(
                    "com.coloros.safecenter",
                    "com.coloros.safecenter.permission.startup.StartupAppListActivity"
                ));
                list.add(componentIntent(
                    "com.coloros.safecenter",
                    "com.coloros.safecenter.startupapp.StartupAppListActivity"
                ));
                list.add(componentIntent(
                    "com.oppo.safe",
                    "com.oppo.safe.permission.startup.StartupAppListActivity"
                ));
                break;

            case "vivo":
                list.add(componentIntent(
                    "com.vivo.permissionmanager",
                    "com.vivo.permissionmanager.activity.BgStartUpManagerActivity"
                ));
                list.add(componentIntent(
                    "com.iqoo.secure",
                    "com.iqoo.secure.ui.phoneoptimize.BgStartUpManagerActivity"
                ));
                list.add(componentIntent(
                    "com.iqoo.secure",
                    "com.iqoo.secure.ui.phoneoptimize.AddWhiteListActivity"
                ));
                break;

            case "meizu":
                Intent meizuIntent = new Intent("com.meizu.safe.security.SHOW_APPSEC");
                meizuIntent.addCategory(Intent.CATEGORY_DEFAULT);
                meizuIntent.putExtra("packageName", pkg);
                list.add(meizuIntent);
                break;

            case "samsung":
                list.add(componentIntent(
                    "com.samsung.android.sm_cn",
                    "com.samsung.android.sm.ui.ram.AutoRunActivity"
                ));
                list.add(componentIntent(
                    "com.samsung.android.lool",
                    "com.samsung.android.sm.ui.battery.BatteryActivity"
                ));
                list.add(componentIntent(
                    "com.samsung.android.sm",
                    "com.samsung.android.sm.ui.battery.BatteryActivity"
                ));
                break;

            default:
                break;
        }
        return list;
    }

    private List<Intent> buildVendorBatteryIntents(Context context, String vendor) {
        List<Intent> list = new ArrayList<>();
        String pkg = context.getPackageName();

        switch (vendor) {
            case "xiaomi":
                Intent miuiPower = componentIntent(
                    "com.miui.powerkeeper",
                    "com.miui.powerkeeper.ui.HiddenAppsConfigActivity"
                );
                miuiPower.putExtra("package_name", pkg);
                miuiPower.putExtra("package_label", "艾宾浩斯背单词");
                list.add(miuiPower);
                list.add(componentIntent(
                    "com.miui.powerkeeper",
                    "com.miui.powerkeeper.ui.HiddenAppsContainerManagementActivity"
                ));
                break;

            case "huawei":
                list.add(componentIntent(
                    "com.huawei.systemmanager",
                    "com.huawei.systemmanager.appcontrol.activity.StartupAppControlActivity"
                ));
                list.add(componentIntent(
                    "com.huawei.systemmanager",
                    "com.huawei.systemmanager.power.ui.HwPowerManagerActivity"
                ));
                break;

            case "honor":
                list.add(componentIntent(
                    "com.hihonor.systemmanager",
                    "com.hihonor.systemmanager.appcontrol.activity.StartupAppControlActivity"
                ));
                list.add(componentIntent(
                    "com.huawei.systemmanager",
                    "com.huawei.systemmanager.appcontrol.activity.StartupAppControlActivity"
                ));
                break;

            case "oppo":
                Intent oplusPower = new Intent("com.oplus.action.powermanager");
                oplusPower.addCategory(Intent.CATEGORY_DEFAULT);
                list.add(oplusPower);
                list.add(componentIntent(
                    "com.oplus.battery",
                    "com.oplus.powermanager.fuelgaue.PowerConsumptionActivity"
                ));
                list.add(componentIntent(
                    "com.coloros.oppoguardelf",
                    "com.coloros.powermanager.fuelgaue.PowerConsumptionActivity"
                ));
                break;

            case "vivo":
                list.add(componentIntent(
                    "com.vivo.abe",
                    "com.vivo.applicationbehaviorengine.ui.ExcessivePowerManagerActivity"
                ));
                list.add(componentIntent(
                    "com.iqoo.powersaving",
                    "com.iqoo.powersaving.PowerSavingManagerActivity"
                ));
                break;

            case "samsung":
                list.add(componentIntent(
                    "com.samsung.android.lool",
                    "com.samsung.android.sm.battery.ui.BatteryActivity"
                ));
                list.add(componentIntent(
                    "com.samsung.android.lool",
                    "com.samsung.android.sm.ui.battery.BatteryActivity"
                ));
                break;

            default:
                break;
        }
        return list;
    }

    private static Intent componentIntent(String pkg, String cls) {
        Intent intent = new Intent();
        intent.setComponent(new ComponentName(pkg, cls));
        return intent;
    }

    private Intent findFirstResolvableIntent(Context context, List<Intent> candidates) {
        PackageManager pm = context.getPackageManager();
        for (Intent intent : candidates) {
            try {
                ResolveInfo info = pm.resolveActivity(intent, PackageManager.MATCH_DEFAULT_ONLY);
                if (info != null && info.activityInfo != null && info.activityInfo.exported) {
                    return intent;
                }
            } catch (Exception ignored) {
                // ignore unresolvable intent
            }
        }
        return null;
    }

    private boolean tryStartFirst(Context context, List<Intent> candidates) {
        for (Intent intent : candidates) {
            if (tryStartIntent(context, intent)) {
                return true;
            }
        }
        return false;
    }

    private boolean tryStartIntent(Context context, Intent intent) {
        try {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    private boolean openAppDetailsFallback(Context context) {
        Intent details = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
        details.setData(Uri.parse("package:" + context.getPackageName()));
        return tryStartIntent(context, details);
    }

    private static void resolveOpenResult(PluginCall call, boolean opened, String target) {
        JSObject ret = new JSObject();
        ret.put("opened", opened);
        ret.put("target", target);
        call.resolve(ret);
    }
}
