package app.ebbinghaus.vocab;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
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
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "AppUpdate")
public class AppUpdatePlugin extends Plugin {
    private static final int CONNECT_TIMEOUT_MS = 15_000;
    private static final int READ_TIMEOUT_MS = 30_000;
    private static final int MAX_REDIRECTS = 6;
    private static final long PROGRESS_EMIT_INTERVAL_MS = 120L;

    private final ExecutorService downloadExecutor = Executors.newSingleThreadExecutor();
    private final AtomicBoolean downloadInProgress = new AtomicBoolean(false);
    private final AtomicBoolean cancelRequested = new AtomicBoolean(false);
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

        downloadExecutor.execute(() -> {
            File updatesDir = new File(getContext().getCacheDir(), "updates");
            File targetFile = new File(updatesDir, safeName);
            File partFile = new File(updatesDir, safeName + ".part");
            HttpURLConnection conn = null;

            try {
                if (!updatesDir.exists() && !updatesDir.mkdirs()) {
                    throw new IOException("无法创建更新缓存目录");
                }
                cleanupOldUpdates(updatesDir);

                conn = openConnectionFollowingRedirects(rawUrl);
                activeConnection = conn;

                int status = conn.getResponseCode();
                if (status < 200 || status >= 300) {
                    throw new IOException("下载服务器返回错误（HTTP " + status + "）");
                }

                long totalBytes = conn.getContentLengthLong();
                long transferred = 0L;
                long startMs = System.currentTimeMillis();
                long lastEmitMs = 0L;

                try (
                    InputStream input = new BufferedInputStream(conn.getInputStream());
                    FileOutputStream output = new FileOutputStream(partFile)
                ) {
                    byte[] buffer = new byte[16 * 1024];
                    int read;
                    while ((read = input.read(buffer)) != -1) {
                        if (cancelRequested.get()) {
                            throw new CancelledDownloadException();
                        }
                        output.write(buffer, 0, read);
                        transferred += read;

                        long now = System.currentTimeMillis();
                        if (now - lastEmitMs >= PROGRESS_EMIT_INTERVAL_MS) {
                            lastEmitMs = now;
                            double elapsedSec = Math.max(0.2, (now - startMs) / 1000.0);
                            long speed = Math.round(transferred / elapsedSec);
                            double percent = totalBytes > 0
                                ? Math.min(99.5, (transferred * 100.0) / totalBytes)
                                : 0.0;
                            emitProgress(percent, transferred, Math.max(totalBytes, 0L), speed);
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

                JSObject result = new JSObject();
                result.put("filePath", targetFile.getAbsolutePath());
                result.put("size", finalSize);
                call.resolve(result);
            } catch (CancelledDownloadException cancelled) {
                safeDelete(partFile);
                call.reject("下载已取消");
            } catch (Exception e) {
                safeDelete(partFile);
                if (cancelRequested.get()) {
                    call.reject("下载已取消");
                } else {
                    String msg = e.getMessage() != null ? e.getMessage() : "网络连接中断";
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
            Uri apkUri = FileProvider.getUriForFile(
                context,
                context.getPackageName() + ".fileprovider",
                apkFile
            );

            Intent installIntent = new Intent(Intent.ACTION_VIEW);
            installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
            installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            installIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(installIntent);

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
        downloadExecutor.shutdownNow();
        super.handleOnDestroy();
    }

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

    private HttpURLConnection openConnectionFollowingRedirects(String startUrl) throws IOException {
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
            conn.setRequestProperty("Accept", "application/vnd.android.package-archive, application/octet-stream, */*");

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

    private static void cleanupOldUpdates(File updatesDir) {
        File[] files = updatesDir.listFiles();
        if (files == null) return;
        for (File file : files) {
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
