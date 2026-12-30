package app.ebbinghaus.vocab;

import android.Manifest;
import android.app.Activity;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@CapacitorPlugin(name = "AppUpdate")
public class AppUpdatePlugin extends Plugin {
    private static final int CONNECT_TIMEOUT_MS = 15_000;
    private static final int READ_TIMEOUT_MS = 30_000;
    private static final int MAX_REDIRECTS = 6;
    private static final long PROGRESS_EMIT_INTERVAL_MS = 120L;
    private static final long NOTIFICATION_UPDATE_INTERVAL_MS = 450L;
    private static final String UPDATE_CHANNEL_ID = "ebbinghaus-app-update";
    private static final int UPDATE_NOTIFICATION_ID = 4901;
    private static final int REQ_CODE_OPEN_APP = 4902;
    private static final int REQ_CODE_INSTALL_APK = 4903;
    private static final int REQ_CODE_NOTIFICATION_PERMISSION = 4904;
    private static final Pattern CONTENT_RANGE_TOTAL_PATTERN = Pattern.compile("/(\\d+)\\s*$");

    private final ExecutorService downloadExecutor = Executors.newSingleThreadExecutor();
    private final AtomicBoolean downloadInProgress = new AtomicBoolean(false);
    private final AtomicBoolean cancelRequested = new AtomicBoolean(false);
    private final AtomicBoolean askedNotificationPermission = new AtomicBoolean(false);
    private volatile HttpURLConnection activeConnection = null;

    @PluginMethod
    public void getAppVersion(PluginCall call) {
        try {
            Context context = getContext();
            PackageManager pm = context.getPackageManager();
            PackageInfo info = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                ? pm.getPackageInfo(context.getPackageName(), PackageManager.PackageInfoFlags.of(0))
                : pm.getPackageInfo(context.getPackageName(), 0);

            String versionName = info.versionName != null ? info.versionName : "1.0.0";
            long versionCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? info.getLongVersionCode()
                : info.versionCode;

            JSObject ret = new JSObject();
            ret.put("versionName", versionName);
            ret.put("versionCode", versionCode);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("读取应用版本号失败: " + e.getMessage());
        }
    }

    @PluginMethod
    public void canInstallPackages(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", hasInstallPermission());
        call.resolve(ret);
    }

    @PluginMethod
    public void openInstallPermissionSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            JSObject ret = new JSObject();
            ret.put("opened", false);
            call.resolve(ret);
            return;
        }
        try {
            Context context = getContext();
            Intent intent = new Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + context.getPackageName())
            );
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
            JSObject ret = new JSObject();
            ret.put("opened", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("无法打开系统安装权限设置: " + e.getMessage());
        }
    }

    /**
     * 查询指定安装包文件的本地缓存状态（支持重启 App 后恢复已下载或断点续传进度）
     */
    @PluginMethod
    public void getDownloadState(PluginCall call) {
        String safeName = sanitizeApkFilename(call.getString("filename", "ebbinghaus-vocab-update.apk"));
        long expectedSize = call.getLong("expectedSize", 0L);

        File updatesDir = new File(getContext().getCacheDir(), "updates");
        File targetFile = new File(updatesDir, safeName);
        File partFile = new File(updatesDir, safeName + ".part");

        JSObject ret = new JSObject();
        if (targetFile.exists() && targetFile.isFile() && targetFile.length() > 0) {
            long size = targetFile.length();
            if (expectedSize <= 0 || size == expectedSize) {
                ret.put("status", "downloaded");
                ret.put("filePath", targetFile.getAbsolutePath());
                ret.put("transferred", size);
                ret.put("total", expectedSize > 0 ? expectedSize : size);
                call.resolve(ret);
                return;
            }
        }

        if (partFile.exists() && partFile.isFile() && partFile.length() > 0) {
            long existing = partFile.length();
            if (expectedSize <= 0 || existing < expectedSize) {
                ret.put("status", "partial");
                ret.put("filePath", "");
                ret.put("transferred", existing);
                ret.put("total", Math.max(expectedSize, 0L));
                call.resolve(ret);
                return;
            }
        }

        ret.put("status", "none");
        ret.put("filePath", "");
        ret.put("transferred", 0L);
        ret.put("total", Math.max(expectedSize, 0L));
        call.resolve(ret);
    }

    @PluginMethod
    public void downloadApk(PluginCall call) {
        String rawUrl = call.getString("url", "").trim();
        if (!rawUrl.startsWith("https://")) {
            call.reject("仅支持通过 HTTPS 下载安装包");
            return;
        }

        if (!downloadInProgress.compareAndSet(false, true)) {
            call.reject("已有正在进行的更新下载任务");
            return;
        }

        cancelRequested.set(false);
        String safeName = sanitizeApkFilename(call.getString("filename", "ebbinghaus-vocab-update.apk"));
        long expectedSize = call.getLong("expectedSize", 0L);
        String versionLabel = formatVersionLabel(call.getString("version", ""));

        ensureNotificationChannel();
        maybeRequestNotificationPermission();

        downloadExecutor.execute(() -> {
            File updatesDir = new File(getContext().getCacheDir(), "updates");
            File targetFile = new File(updatesDir, safeName);
            File partFile = new File(updatesDir, safeName + ".part");
            HttpURLConnection conn = null;

            try {
                if (!updatesDir.exists() && !updatesDir.mkdirs()) {
                    throw new IOException("无法创建更新缓存目录");
                }
                // 仅清理其他旧版本的残留文件，保留当前版本的 .part 以支持断点续传
                cleanupStaleUpdates(updatesDir, safeName);

                // 若当前版本的完整 APK 已缓存且大小匹配，直接秒返回
                if (targetFile.exists() && targetFile.isFile() && targetFile.length() > 0
                    && (expectedSize <= 0 || targetFile.length() == expectedSize)) {
                    long cachedSize = targetFile.length();
                    emitProgress(100.0, cachedSize, cachedSize, 0L);
                    showDownloadCompletedNotification(targetFile, versionLabel);
                    JSObject cached = new JSObject();
                    cached.put("filePath", targetFile.getAbsolutePath());
                    cached.put("size", cachedSize);
                    call.resolve(cached);
                    return;
                }

                long existingBytes = (partFile.exists() && partFile.isFile()) ? partFile.length() : 0L;
                if (expectedSize > 0 && existingBytes >= expectedSize) {
                    safeDelete(partFile);
                    existingBytes = 0L;
                }

                showDownloadProgressNotification(
                    versionLabel,
                    expectedSize > 0 && existingBytes > 0
                        ? (int) Math.min(99, Math.round((existingBytes * 100.0) / expectedSize))
                        : -1,
                    existingBytes,
                    expectedSize,
                    0L
                );

                conn = openConnectionFollowingRedirects(rawUrl, existingBytes);
                activeConnection = conn;

                int status = conn.getResponseCode();
                if (status == 416 && existingBytes > 0) {
                    conn.disconnect();
                    safeDelete(partFile);
                    existingBytes = 0L;
                    conn = openConnectionFollowingRedirects(rawUrl, 0L);
                    activeConnection = conn;
                    status = conn.getResponseCode();
                }

                if (status != HttpURLConnection.HTTP_OK && status != HttpURLConnection.HTTP_PARTIAL) {
                    throw new IOException("下载服务器返回错误（HTTP " + status + "）");
                }

                boolean isResume = (status == HttpURLConnection.HTTP_PARTIAL && existingBytes > 0);
                long startOffset = isResume ? existingBytes : 0L;
                long contentLength = conn.getContentLengthLong();
                long totalBytes;
                if (isResume) {
                    long rangeTotal = parseContentRangeTotal(conn.getHeaderField("Content-Range"));
                    if (rangeTotal > 0) {
                        totalBytes = rangeTotal;
                    } else if (contentLength > 0) {
                        totalBytes = startOffset + contentLength;
                    } else {
                        totalBytes = expectedSize;
                    }
                } else {
                    totalBytes = contentLength > 0 ? contentLength : expectedSize;
                }

                long transferred = startOffset;
                long sessionTransferred = 0L;
                long startMs = System.currentTimeMillis();
                long lastEmitMs = 0L;
                long lastNotifyMs = 0L;
                int lastNotifyPercent = -1;

                if (startOffset > 0 && totalBytes > 0) {
                    double initPercent = Math.min(99.5, (startOffset * 100.0) / totalBytes);
                    emitProgress(initPercent, startOffset, totalBytes, 0L);
                    int p = (int) Math.round(initPercent);
                    lastNotifyPercent = p;
                    lastNotifyMs = System.currentTimeMillis();
                    showDownloadProgressNotification(versionLabel, p, startOffset, totalBytes, 0L);
                }

                try (
                    InputStream input = new BufferedInputStream(conn.getInputStream());
                    FileOutputStream output = new FileOutputStream(partFile, isResume)
                ) {
                    byte[] buffer = new byte[16 * 1024];
                    int read;
                    while ((read = input.read(buffer)) != -1) {
                        if (cancelRequested.get()) {
                            output.flush();
                            throw new CancelledDownloadException();
                        }
                        output.write(buffer, 0, read);
                        transferred += read;
                        sessionTransferred += read;

                        long now = System.currentTimeMillis();
                        double elapsedSec = Math.max(0.2, (now - startMs) / 1000.0);
                        long speed = Math.round(sessionTransferred / elapsedSec);
                        double percent = totalBytes > 0
                            ? Math.min(99.5, (transferred * 100.0) / totalBytes)
                            : 0.0;

                        if (now - lastEmitMs >= PROGRESS_EMIT_INTERVAL_MS) {
                            lastEmitMs = now;
                            emitProgress(percent, transferred, Math.max(totalBytes, 0L), speed);
                        }

                        int percentInt = totalBytes > 0 ? (int) Math.round(percent) : -1;
                        if (now - lastNotifyMs >= NOTIFICATION_UPDATE_INTERVAL_MS
                            && (percentInt < 0 || percentInt != lastNotifyPercent || now - lastNotifyMs >= 1200L)) {
                            lastNotifyMs = now;
                            lastNotifyPercent = percentInt;
                            showDownloadProgressNotification(
                                versionLabel,
                                percentInt,
                                transferred,
                                Math.max(totalBytes, 0L),
                                speed
                            );
                        }
                    }
                    output.flush();
                }

                if (cancelRequested.get()) {
                    throw new CancelledDownloadException();
                }

                if (targetFile.exists() && !targetFile.delete()) {
                    throw new IOException("无法替换旧的安装包缓存");
                }
                if (!partFile.renameTo(targetFile)) {
                    throw new IOException("无法保存已下载的安装包");
                }

                long finalSize = targetFile.length();
                emitProgress(100.0, finalSize, finalSize, 0L);
                showDownloadCompletedNotification(targetFile, versionLabel);

                JSObject result = new JSObject();
                result.put("filePath", targetFile.getAbsolutePath());
                result.put("size", finalSize);
                call.resolve(result);
            } catch (CancelledDownloadException cancelled) {
                // 刻意保留 partFile 支持断点续传，同时撤掉进行中的通知栏进度条
                cancelDownloadNotification();
                call.reject("下载已暂停");
            } catch (Exception e) {
                if (cancelRequested.get()) {
                    cancelDownloadNotification();
                    call.reject("下载已暂停");
                } else {
                    String msg = e.getMessage() != null ? e.getMessage() : "网络连接中断";
                    showDownloadFailedNotification(versionLabel, partFile.exists() ? partFile.length() : 0L, expectedSize);
                    call.reject("APK 下载失败：" + msg);
                }
            } finally {
                if (conn != null) {
                    try {
                        conn.disconnect();
                    } catch (Exception ignored) {
                        // ignore
                    }
                }
                activeConnection = null;
                downloadInProgress.set(false);
            }
        });
    }

    @PluginMethod
    public void cancelDownload(PluginCall call) {
        cancelRequested.set(true);
        HttpURLConnection conn = activeConnection;
        if (conn != null) {
            try {
                conn.disconnect();
            } catch (Exception ignored) {
                // ignore
            }
        }
        cancelDownloadNotification();
        JSObject ret = new JSObject();
        ret.put("cancelled", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void installApk(PluginCall call) {
        String filePath = call.getString("filePath", "").trim();
        if (filePath.isEmpty()) {
            call.reject("缺少安装包路径");
            return;
        }

        try {
            File updatesDir = new File(getContext().getCacheDir(), "updates").getCanonicalFile();
            File apkFile = new File(filePath).getCanonicalFile();
            if (!apkFile.getPath().startsWith(updatesDir.getPath() + File.separator)) {
                call.reject("无效的安装包路径");
                return;
            }
            if (!apkFile.exists() || !apkFile.isFile()) {
                call.reject("安装包文件不存在，请重新下载");
                return;
            }

            if (!hasInstallPermission()) {
                JSObject ret = new JSObject();
                ret.put("launched", false);
                ret.put("needsPermission", true);
                call.resolve(ret);
                return;
            }

            Context context = getContext();
            Intent installIntent = buildInstallApkIntent(context, apkFile);
            context.startActivity(installIntent);
            cancelDownloadNotification();

            JSObject ret = new JSObject();
            ret.put("launched", true);
            ret.put("needsPermission", false);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("调起系统安装器失败：" + e.getMessage());
        }
    }

    @Override
    protected void handleOnDestroy() {
        cancelRequested.set(true);
        HttpURLConnection conn = activeConnection;
        if (conn != null) {
            try {
                conn.disconnect();
            } catch (Exception ignored) {
                // ignore
            }
        }
        if (downloadInProgress.get()) {
            cancelDownloadNotification();
        }
        downloadExecutor.shutdownNow();
        super.handleOnDestroy();
    }

    // -------------------------------------------------------------------------
    // System Notification helpers (Download Progress & Click-to-Install)
    // -------------------------------------------------------------------------

    private boolean canPostNotifications() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            return true;
        }
        return ContextCompat.checkSelfPermission(
            getContext(),
            Manifest.permission.POST_NOTIFICATIONS
        ) == PackageManager.PERMISSION_GRANTED;
    }

    private void maybeRequestNotificationPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return;
        if (canPostNotifications()) return;
        if (!askedNotificationPermission.compareAndSet(false, true)) return;
        Activity activity = getActivity();
        if (activity != null && !activity.isFinishing()) {
            try {
                ActivityCompat.requestPermissions(
                    activity,
                    new String[] { Manifest.permission.POST_NOTIFICATIONS },
                    REQ_CODE_NOTIFICATION_PERMISSION
                );
            } catch (Exception ignored) {
                // ignore permission prompt failure
            }
        }
    }

    private void ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        try {
            NotificationManager manager =
                (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager == null) return;
            NotificationChannel existing = manager.getNotificationChannel(UPDATE_CHANNEL_ID);
            if (existing != null) return;

            NotificationChannel channel = new NotificationChannel(
                UPDATE_CHANNEL_ID,
                "应用版本更新",
                NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("显示应用安装包下载进度与下载完成安装提示");
            channel.setShowBadge(false);
            manager.createNotificationChannel(channel);
        } catch (Exception ignored) {
            // ignore
        }
    }

    private PendingIntent buildOpenAppPendingIntent(Context context) {
        Intent launchIntent = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
        if (launchIntent == null) {
            launchIntent = new Intent(context, MainActivity.class);
        }
        launchIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT
            | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
        return PendingIntent.getActivity(context, REQ_CODE_OPEN_APP, launchIntent, flags);
    }

    private Intent buildInstallApkIntent(Context context, File apkFile) {
        Uri apkUri = FileProvider.getUriForFile(
            context,
            context.getPackageName() + ".fileprovider",
            apkFile
        );
        Intent installIntent = new Intent(Intent.ACTION_VIEW);
        installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
        installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        installIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return installIntent;
    }

    private void showDownloadProgressNotification(
        String versionLabel,
        int percent,
        long transferred,
        long total,
        long bytesPerSecond
    ) {
        if (!canPostNotifications()) return;
        try {
            Context context = getContext();
            NotificationManager manager =
                (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager == null) return;

            String title = versionLabel.isEmpty()
                ? "正在下载应用更新"
                : "正在下载 " + versionLabel;

            String contentText;
            if (total > 0 && percent >= 0) {
                String base = percent + "% · " + formatBytes(transferred) + " / " + formatBytes(total);
                contentText = bytesPerSecond > 0
                    ? base + " · " + formatBytes(bytesPerSecond) + "/s"
                    : base;
            } else if (transferred > 0) {
                contentText = "已下载 " + formatBytes(transferred);
            } else {
                contentText = "正在连接下载服务器...";
            }

            NotificationCompat.Builder builder = new NotificationCompat.Builder(context, UPDATE_CHANNEL_ID)
                .setSmallIcon(android.R.drawable.stat_sys_download)
                .setContentTitle(title)
                .setContentText(contentText)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setAutoCancel(false)
                .setSilent(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setCategory(NotificationCompat.CATEGORY_PROGRESS)
                .setProgress(100, Math.max(0, percent), percent < 0)
                .setContentIntent(buildOpenAppPendingIntent(context));

            manager.notify(UPDATE_NOTIFICATION_ID, builder.build());
        } catch (Exception ignored) {
            // 通知异常不得影响下载主流程
        }
    }

    private void showDownloadCompletedNotification(File apkFile, String versionLabel) {
        if (!canPostNotifications()) return;
        try {
            Context context = getContext();
            NotificationManager manager =
                (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager == null) return;

            boolean granted = hasInstallPermission();
            PendingIntent tapIntent;
            if (granted) {
                Intent installIntent = buildInstallApkIntent(context, apkFile);
                int flags = PendingIntent.FLAG_UPDATE_CURRENT
                    | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
                tapIntent = PendingIntent.getActivity(context, REQ_CODE_INSTALL_APK, installIntent, flags);
            } else {
                tapIntent = buildOpenAppPendingIntent(context);
            }

            String title = versionLabel.isEmpty()
                ? "新版本已下载完成"
                : versionLabel + " 已下载完成";
            String text = granted
                ? "点击立即安装更新"
                : "点击打开应用并授权安装";

            NotificationCompat.Builder builder = new NotificationCompat.Builder(context, UPDATE_CHANNEL_ID)
                .setSmallIcon(android.R.drawable.stat_sys_download_done)
                .setContentTitle(title)
                .setContentText(text)
                .setOngoing(false)
                .setAutoCancel(true)
                .setPriority(NotificationCompat.PRIORITY_DEFAULT)
                .setCategory(NotificationCompat.CATEGORY_STATUS)
                .setProgress(0, 0, false)
                .setContentIntent(tapIntent);

            manager.notify(UPDATE_NOTIFICATION_ID, builder.build());
        } catch (Exception ignored) {
            // ignore
        }
    }

    private void showDownloadFailedNotification(String versionLabel, long cachedBytes, long totalBytes) {
        if (!canPostNotifications()) return;
        try {
            Context context = getContext();
            NotificationManager manager =
                (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager == null) return;

            String title = versionLabel.isEmpty()
                ? "更新下载已中断"
                : versionLabel + " 下载已中断";
            String text;
            if (cachedBytes > 0 && totalBytes > 0) {
                int percent = (int) Math.min(99, Math.round((cachedBytes * 100.0) / totalBytes));
                text = "已缓存 " + percent + "%，点击返回继续下载";
            } else {
                text = "点击返回应用重试下载";
            }

            NotificationCompat.Builder builder = new NotificationCompat.Builder(context, UPDATE_CHANNEL_ID)
                .setSmallIcon(android.R.drawable.stat_notify_error)
                .setContentTitle(title)
                .setContentText(text)
                .setOngoing(false)
                .setAutoCancel(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setProgress(0, 0, false)
                .setContentIntent(buildOpenAppPendingIntent(context));

            manager.notify(UPDATE_NOTIFICATION_ID, builder.build());
        } catch (Exception ignored) {
            // ignore
        }
    }

    private void cancelDownloadNotification() {
        try {
            NotificationManager manager =
                (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) {
                manager.cancel(UPDATE_NOTIFICATION_ID);
            }
        } catch (Exception ignored) {
            // ignore
        }
    }

    private static String formatVersionLabel(String raw) {
        if (raw == null) return "";
        String trimmed = raw.trim();
        if (trimmed.isEmpty()) return "";
        return trimmed.startsWith("v") || trimmed.startsWith("V") ? trimmed : "v" + trimmed;
    }

    private static String formatBytes(long bytes) {
        if (bytes <= 0) return "0 B";
        if (bytes < 1024) return bytes + " B";
        if (bytes < 1024 * 1024) return String.format(Locale.US, "%.1f KB", bytes / 1024.0);
        return String.format(Locale.US, "%.1f MB", bytes / (1024.0 * 1024.0));
    }

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------

    private boolean hasInstallPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return true;
        }
        return getContext().getPackageManager().canRequestPackageInstalls();
    }

    private void emitProgress(double percent, long transferred, long total, long bytesPerSecond) {
        JSObject data = new JSObject();
        data.put("percent", percent);
        data.put("transferred", transferred);
        data.put("total", total);
        data.put("bytesPerSecond", bytesPerSecond);
        notifyListeners("downloadProgress", data);
    }

    private HttpURLConnection openConnectionFollowingRedirects(String startUrl, long rangeStart)
        throws IOException {
        String currentUrl = startUrl;
        for (int i = 0; i <= MAX_REDIRECTS; i++) {
            URL url = new URL(currentUrl);
            if (!"https".equalsIgnoreCase(url.getProtocol())) {
                throw new IOException("仅允许 HTTPS 下载链接");
            }
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(READ_TIMEOUT_MS);
            conn.setRequestProperty("User-Agent", "ebbinghaus-vocab-android/1.0");
            conn.setRequestProperty(
                "Accept",
                "application/vnd.android.package-archive, application/octet-stream, */*"
            );
            if (rangeStart > 0) {
                conn.setRequestProperty("Range", "bytes=" + rangeStart + "-");
            }

            int code = conn.getResponseCode();
            if (code == HttpURLConnection.HTTP_MOVED_PERM
                || code == HttpURLConnection.HTTP_MOVED_TEMP
                || code == HttpURLConnection.HTTP_SEE_OTHER
                || code == 307
                || code == 308) {
                String location = conn.getHeaderField("Location");
                conn.disconnect();
                if (location == null || location.trim().isEmpty()) {
                    throw new IOException("重定向目标为空");
                }
                currentUrl = new URL(url, location).toString();
                continue;
            }
            return conn;
        }
        throw new IOException("下载链接重定向次数过多");
    }

    private static long parseContentRangeTotal(String contentRange) {
        if (contentRange == null || contentRange.isEmpty()) return -1L;
        Matcher matcher = CONTENT_RANGE_TOTAL_PATTERN.matcher(contentRange);
        if (!matcher.find()) return -1L;
        try {
            return Long.parseLong(matcher.group(1));
        } catch (NumberFormatException ignored) {
            return -1L;
        }
    }

    private static String sanitizeApkFilename(String rawName) {
        String name = rawName == null ? "" : new File(rawName).getName();
        name = name.replaceAll("[^a-zA-Z0-9._-]", "_");
        if (name.isEmpty()) {
            name = "ebbinghaus-vocab-update.apk";
        }
        if (!name.toLowerCase().endsWith(".apk")) {
            name = name + ".apk";
        }
        return name;
    }

    private static void cleanupStaleUpdates(File updatesDir, String keepFilename) {
        File[] files = updatesDir.listFiles();
        if (files == null) return;
        String keepPart = keepFilename + ".part";
        for (File file : files) {
            String name = file.getName();
            if (name.equals(keepFilename) || name.equals(keepPart)) {
                continue;
            }
            safeDelete(file);
        }
    }

    private static void safeDelete(File file) {
        if (file != null && file.exists()) {
            //noinspection ResultOfMethodCallIgnored
            file.delete();
        }
    }

    private static final class CancelledDownloadException extends IOException {
        CancelledDownloadException() {
            super("cancelled");
        }
    }
}
