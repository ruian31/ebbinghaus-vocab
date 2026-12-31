package app.ebbinghaus.vocab;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.os.Build;
import com.getcapacitor.JSObject;
import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Android 原生端前端 OTA 热更新核心管理器：
 * - 状态与安全模型与 electron/otaUpdater.mjs 保持一致
 * - 支持 SHA-256 校验、防 Zip Slip 原子解压、启动看门狗自动回滚、原生壳升级自动清理
 */
public final class OtaBundleManager {
    public static final String DEFAULT_MANIFEST_URL =
        "https://app.ebbinghaus-vocab.workers.dev/ota/manifest.json";

    private static final int CONNECT_TIMEOUT_MS = 15_000;
    private static final int READ_TIMEOUT_MS = 30_000;
    private static final long MAX_ZIP_BYTES = 25L * 1024L * 1024L;
    private static final long MAX_EXTRACTED_BYTES = 64L * 1024L * 1024L;
    private static final int MAX_ZIP_FILES = 2000;
    private static final Pattern HASH_PATTERN = Pattern.compile("^[a-f0-9]{8,64}$");
    private static final Pattern SHA256_PATTERN = Pattern.compile("^[a-f0-9]{64}$");

    private static volatile OtaBundleManager instance;

    private final Context appContext;
    private final File otaRootDir;
    private final File bundlesDir;
    private final File stateFile;
    private final Object lock = new Object();

    private String nativeVersion = "1.0.0";
    private int nativeApiVersion = 1;
    private String builtInBundleHash = null;
    private String builtInBundleVersion = null;

    private String baseNativeVersion = "1.0.0";
    private BundleRef active = null;
    private BundleRef previous = null;
    private PendingBundle pending = null;
    private final List<String> failedHashes = new ArrayList<>();

    private volatile File activeBootDir = null;
    private BundleRef activeBootBundle = null;
    private boolean bootedFromPending = false;
    private String rolledBackFrom = null;
    private Long lastCheckedAt = null;
    private boolean initialized = false;

    private static final class BundleRef {
        final String bundleVersion;
        final String bundleHash;
        final long appliedAt;

        BundleRef(String bundleVersion, String bundleHash, long appliedAt) {
            this.bundleVersion = bundleVersion;
            this.bundleHash = bundleHash;
            this.appliedAt = appliedAt;
        }
    }

    private static final class PendingBundle {
        final String bundleVersion;
        final String bundleHash;
        final long stagedAt;
        int bootAttempts;

        PendingBundle(String bundleVersion, String bundleHash, long stagedAt, int bootAttempts) {
            this.bundleVersion = bundleVersion;
            this.bundleHash = bundleHash;
            this.stagedAt = stagedAt;
            this.bootAttempts = bootAttempts;
        }
    }

    private OtaBundleManager(Context context) {
        this.appContext = context.getApplicationContext();
        this.otaRootDir = new File(this.appContext.getFilesDir(), "ota");
        this.bundlesDir = new File(this.otaRootDir, "bundles");
        this.stateFile = new File(this.otaRootDir, "state.json");
        loadNativeAndBuiltInMeta();
    }

    public static OtaBundleManager getInstance(Context context) {
        if (instance == null) {
            synchronized (OtaBundleManager.class) {
                if (instance == null) {
                    instance = new OtaBundleManager(context);
                }
            }
        }
        return instance;
    }

    private void loadNativeAndBuiltInMeta() {
        try {
            PackageManager pm = appContext.getPackageManager();
            PackageInfo info = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                ? pm.getPackageInfo(appContext.getPackageName(), PackageManager.PackageInfoFlags.of(0))
                : pm.getPackageInfo(appContext.getPackageName(), 0);
            if (info.versionName != null && !info.versionName.trim().isEmpty()) {
                // 剥离 debug 后缀以便 semver 比较
                this.nativeVersion = info.versionName.trim().replaceFirst("-debug$", "");
            }
        } catch (Exception ignored) {
            this.nativeVersion = "1.0.0";
        }

        try (InputStream is = appContext.getAssets().open("public/ota-meta.json")) {
            String raw = readAllUtf8(is);
            JSONObject obj = new JSONObject(raw);
            String hash = obj.optString("bundleHash", "").trim().toLowerCase(Locale.US);
            if (HASH_PATTERN.matcher(hash).matches()) {
                this.builtInBundleHash = hash;
            }
            String ver = obj.optString("bundleVersion", "").trim();
            if (!ver.isEmpty()) {
                this.builtInBundleVersion = ver;
            }
            int apiVer = obj.optInt("nativeApiVersion", 1);
            if (apiVer >= 1) {
                this.nativeApiVersion = apiVer;
            }
        } catch (Exception ignored) {
            // 未生成 ota-meta.json 时保持默认
        }
    }

    public File getActiveBootDir() {
        return activeBootDir;
    }

    public boolean isUsingOta() {
        return activeBootDir != null;
    }

    public boolean isBootedFromPending() {
        synchronized (lock) {
            return bootedFromPending && pending != null;
        }
    }

    public File initOnBoot() {
        synchronized (lock) {
            // 若 Activity 重建时（OS 进程未杀）上次 pending 仍未调用 confirmReady()，立即触发看门狗回滚
            if (initialized) {
                if (bootedFromPending && pending != null) {
                    return rollbackUnconfirmedPendingLocked();
                }
                return activeBootDir;
            }
            initialized = true;
            loadStateLocked();

            // 原生 APK 升级后清空旧热更目录，使用新版 APK 内置前端
            if (!nativeVersion.equals(baseNativeVersion)) {
                baseNativeVersion = nativeVersion;
                active = null;
                previous = null;
                pending = null;
                failedHashes.clear();
                activeBootDir = null;
                activeBootBundle = null;
                bootedFromPending = false;
                rolledBackFrom = null;
                deleteRecursively(bundlesDir);
                persistStateLocked();
                return null;
            }

            // 处理待生效包与看门狗回滚
            if (pending != null) {
                File pendingDir = bundleDirOf(pending.bundleHash);
                File pendingIndex = new File(pendingDir, "index.html");
                if (!pendingIndex.isFile()) {
                    pending = null;
                    persistStateLocked();
                } else if (pending.bootAttempts >= 1) {
                    rolledBackFrom = pending.bundleVersion != null ? pending.bundleVersion : pending.bundleHash;
                    if (!failedHashes.contains(pending.bundleHash)) {
                        failedHashes.add(pending.bundleHash);
                    }
                    pending = null;
                    persistStateLocked();
                    pruneUnusedBundlesLocked();
                } else {
                    pending.bootAttempts = 1;
                    persistStateLocked();
                    activeBootDir = pendingDir;
                    activeBootBundle = new BundleRef(pending.bundleVersion, pending.bundleHash, pending.stagedAt);
                    bootedFromPending = true;
                    return activeBootDir;
                }
            }

            // 加载已确认健康的 active 包
            if (active != null) {
                File activeDir = bundleDirOf(active.bundleHash);
                if (new File(activeDir, "index.html").isFile()) {
                    activeBootDir = activeDir;
                    activeBootBundle = active;
                    bootedFromPending = false;
                    return activeBootDir;
                }
                active = null;
                persistStateLocked();
            }

            activeBootDir = null;
            activeBootBundle = null;
            bootedFromPending = false;
            return null;
        }
    }

    /**
     * 当 pending 包启动超时（看门狗触发）或 Activity 重建仍未确认时，自动拉黑该坏版本并回退到上一个健康版本或内置包
     */
    public File rollbackUnconfirmedPending() {
        synchronized (lock) {
            if (!bootedFromPending || pending == null) {
                return activeBootDir;
            }
            return rollbackUnconfirmedPendingLocked();
        }
    }

    private File rollbackUnconfirmedPendingLocked() {
        if (pending != null) {
            rolledBackFrom = pending.bundleVersion != null ? pending.bundleVersion : pending.bundleHash;
            if (!failedHashes.contains(pending.bundleHash)) {
                failedHashes.add(pending.bundleHash);
            }
            pending = null;
        }
        bootedFromPending = false;

        if (active != null) {
            File activeDir = bundleDirOf(active.bundleHash);
            if (new File(activeDir, "index.html").isFile()) {
                activeBootDir = activeDir;
                activeBootBundle = active;
                persistStateLocked();
                pruneUnusedBundlesLocked();
                return activeBootDir;
            }
            active = null;
        }

        activeBootDir = null;
        activeBootBundle = null;
        persistStateLocked();
        pruneUnusedBundlesLocked();
        return null;
    }

    public JSObject confirmReady() {
        synchronized (lock) {
            if (bootedFromPending && pending != null) {
                if (active != null && !active.bundleHash.equals(pending.bundleHash)) {
                    previous = active;
                }
                active = new BundleRef(pending.bundleVersion, pending.bundleHash, System.currentTimeMillis());
                pending = null;
                bootedFromPending = false;
                persistStateLocked();
                pruneUnusedBundlesLocked();
            }
            return toStateJsonLocked();
        }
    }

    public JSObject getState() {
        synchronized (lock) {
            return toStateJsonLocked();
        }
    }

    public JSObject checkAndDownload(String manifestUrlInput, boolean force) {
        String targetUrl = isAllowedOtaUrl(manifestUrlInput) ? manifestUrlInput.trim() : DEFAULT_MANIFEST_URL;
        try {
            String rawManifest = fetchText(targetUrl);
            JSONObject rawJson = new JSONObject(rawManifest);

            int schemaVersion = rawJson.optInt("schemaVersion", 0);
            String bundleVersion = rawJson.optString("bundleVersion", "").trim();
            String bundleHash = rawJson.optString("bundleHash", "").trim().toLowerCase(Locale.US);
            String minNativeVersion = rawJson.optString("minNativeVersion", "").trim();
            int reqApiVersion = rawJson.optInt("nativeApiVersion", 0);
            String rawBundleUrl = rawJson.optString("bundleUrl", "").trim();
            String expectedSha256 = rawJson.optString("sha256", "").trim().toLowerCase(Locale.US);
            long declaredSize = rawJson.optLong("size", 0L);

            synchronized (lock) {
                lastCheckedAt = System.currentTimeMillis();
            }

            if (schemaVersion != 1 || bundleVersion.isEmpty() || !HASH_PATTERN.matcher(bundleHash).matches()
                || minNativeVersion.isEmpty() || reqApiVersion < 1 || rawBundleUrl.isEmpty()
                || !SHA256_PATTERN.matcher(expectedSha256).matches()
                || declaredSize <= 0 || declaredSize > MAX_ZIP_BYTES) {
                return buildCheckResult("error", "热更清单格式无效", null);
            }

            String resolvedBundleUrl = URI.create(targetUrl).resolve(rawBundleUrl).toString();
            if (!isAllowedOtaUrl(resolvedBundleUrl)) {
                return buildCheckResult("error", "热更包下载地址不受信任", null);
            }

            JSObject manifestObj = new JSObject();
            manifestObj.put("bundleVersion", bundleVersion);
            manifestObj.put("bundleHash", bundleHash);
            manifestObj.put("minNativeVersion", minNativeVersion);
            manifestObj.put("nativeApiVersion", reqApiVersion);
            manifestObj.put("size", declaredSize);
            manifestObj.put("publishedAt", rawJson.optString("publishedAt", ""));

            if (reqApiVersion > nativeApiVersion || compareSemver(nativeVersion, minNativeVersion) < 0) {
                return buildCheckResult("requires-native-update", null, manifestObj);
            }

            synchronized (lock) {
                String currentRunningHash = activeBootBundle != null ? activeBootBundle.bundleHash : builtInBundleHash;
                if (currentRunningHash != null && currentRunningHash.equals(bundleHash)) {
                    return buildCheckResult("up-to-date", null, manifestObj);
                }
                if (!force && failedHashes.contains(bundleHash)) {
                    return buildCheckResult("up-to-date", null, manifestObj);
                }
                if (pending != null && bundleHash.equals(pending.bundleHash)
                    && new File(bundleDirOf(bundleHash), "index.html").isFile()) {
                    return buildCheckResult("ready", null, manifestObj);
                }
            }

            // 下载到临时文件并校验 SHA-256
            if (!otaRootDir.exists() && !otaRootDir.mkdirs()) {
                return buildCheckResult("error", "无法创建热更新存储目录", manifestObj);
            }
            File tmpZip = new File(otaRootDir, "download-" + bundleHash + "-" + System.currentTimeMillis() + ".zip.tmp");
            File stagingDir = new File(bundlesDir, ".staging-" + bundleHash + "-" + System.currentTimeMillis());
            try {
                String actualSha256 = downloadAndHash(resolvedBundleUrl, tmpZip);
                if (!expectedSha256.equals(actualSha256)) {
                    return buildCheckResult("error", "热更包 SHA-256 校验失败，已放弃本次更新", manifestObj);
                }
                extractZipSafe(tmpZip, stagingDir);
                if (!new File(stagingDir, "index.html").isFile()) {
                    return buildCheckResult("error", "热更包缺少入口文件 index.html", manifestObj);
                }

                synchronized (lock) {
                    if (!bundlesDir.exists()) {
                        bundlesDir.mkdirs();
                    }
                    File finalDir = bundleDirOf(bundleHash);
                    deleteRecursively(finalDir);
                    if (!stagingDir.renameTo(finalDir)) {
                        throw new IOException("无法原子切换热更目录");
                    }
                    pending = new PendingBundle(bundleVersion, bundleHash, System.currentTimeMillis(), 0);
                    if (force) {
                        failedHashes.remove(bundleHash);
                    }
                    persistStateLocked();
                    pruneUnusedBundlesLocked();
                }

                return buildCheckResult("ready", null, manifestObj);
            } finally {
                if (tmpZip.exists()) {
                    tmpZip.delete();
                }
                if (stagingDir.exists()) {
                    deleteRecursively(stagingDir);
                }
            }
        } catch (Exception e) {
            return buildCheckResult("error", e.getMessage() != null ? e.getMessage() : "热更新检查失败", null);
        }
    }

    public File prepareApplyNow() {
        synchronized (lock) {
            if (pending == null) {
                return null;
            }
            File pendingDir = bundleDirOf(pending.bundleHash);
            if (!new File(pendingDir, "index.html").isFile()) {
                pending = null;
                persistStateLocked();
                return null;
            }
            pending.bootAttempts = 1;
            persistStateLocked();
            activeBootDir = pendingDir;
            activeBootBundle = new BundleRef(pending.bundleVersion, pending.bundleHash, pending.stagedAt);
            bootedFromPending = true;
            return pendingDir;
        }
    }

    public JSObject rollbackToBuiltIn() {
        synchronized (lock) {
            active = null;
            previous = null;
            pending = null;
            activeBootDir = null;
            activeBootBundle = null;
            bootedFromPending = false;
            rolledBackFrom = null;
            deleteRecursively(bundlesDir);
            persistStateLocked();
            return toStateJsonLocked();
        }
    }

    private JSObject buildCheckResult(String status, String errorMessage, JSObject manifest) {
        JSObject result = new JSObject();
        result.put("status", status);
        if (errorMessage != null) {
            result.put("errorMessage", errorMessage);
        }
        if (manifest != null) {
            result.put("manifest", manifest);
        }
        synchronized (lock) {
            result.put("state", toStateJsonLocked());
        }
        return result;
    }

    private JSObject toStateJsonLocked() {
        String runningHash = activeBootBundle != null ? activeBootBundle.bundleHash : builtInBundleHash;
        String runningVersion = activeBootBundle != null ? activeBootBundle.bundleVersion : builtInBundleVersion;
        boolean hasPendingReady = pending != null
            && (activeBootBundle == null || !pending.bundleHash.equals(activeBootBundle.bundleHash));

        JSObject ret = new JSObject();
        ret.put("supported", true);
        ret.put("platform", "android");
        ret.put("nativeVersion", nativeVersion);
        ret.put("nativeApiVersion", nativeApiVersion);
        ret.put("builtInBundleHash", builtInBundleHash != null ? builtInBundleHash : JSONObject.NULL);
        ret.put("builtInBundleVersion", builtInBundleVersion != null ? builtInBundleVersion : JSONObject.NULL);
        ret.put("currentBundleHash", runningHash != null ? runningHash : JSONObject.NULL);
        ret.put("currentBundleVersion", runningVersion != null ? runningVersion : JSONObject.NULL);
        ret.put("pendingBundleHash", hasPendingReady ? pending.bundleHash : JSONObject.NULL);
        ret.put("pendingBundleVersion", hasPendingReady ? pending.bundleVersion : JSONObject.NULL);
        ret.put("isUsingOta", activeBootDir != null);
        ret.put("rolledBackFrom", rolledBackFrom != null ? rolledBackFrom : JSONObject.NULL);
        ret.put("lastCheckedAt", lastCheckedAt != null ? lastCheckedAt : JSONObject.NULL);
        return ret;
    }

    private File bundleDirOf(String bundleHash) {
        return new File(bundlesDir, bundleHash);
    }

    private void loadStateLocked() {
        baseNativeVersion = nativeVersion;
        active = null;
        previous = null;
        pending = null;
        failedHashes.clear();

        if (!stateFile.isFile()) {
            return;
        }
        try (FileInputStream fis = new FileInputStream(stateFile)) {
            JSONObject obj = new JSONObject(readAllUtf8(fis));
            baseNativeVersion = obj.optString("baseNativeVersion", nativeVersion);
            JSONObject actObj = obj.optJSONObject("active");
            if (actObj != null) {
                String h = actObj.optString("bundleHash", "");
                if (HASH_PATTERN.matcher(h).matches()) {
                    active = new BundleRef(
                        actObj.optString("bundleVersion", h),
                        h,
                        actObj.optLong("appliedAt", 0L)
                    );
                }
            }
            JSONObject prevObj = obj.optJSONObject("previous");
            if (prevObj != null) {
                String h = prevObj.optString("bundleHash", "");
                if (HASH_PATTERN.matcher(h).matches()) {
                    previous = new BundleRef(
                        prevObj.optString("bundleVersion", h),
                        h,
                        prevObj.optLong("appliedAt", 0L)
                    );
                }
            }
            JSONObject pendObj = obj.optJSONObject("pending");
            if (pendObj != null) {
                String h = pendObj.optString("bundleHash", "");
                if (HASH_PATTERN.matcher(h).matches()) {
                    pending = new PendingBundle(
                        pendObj.optString("bundleVersion", h),
                        h,
                        pendObj.optLong("stagedAt", 0L),
                        pendObj.optInt("bootAttempts", 0)
                    );
                }
            }
            JSONArray failedArr = obj.optJSONArray("failedHashes");
            if (failedArr != null) {
                for (int i = 0; i < failedArr.length(); i++) {
                    String h = failedArr.optString(i, "");
                    if (HASH_PATTERN.matcher(h).matches()) {
                        failedHashes.add(h);
                    }
                }
            }
        } catch (Exception ignored) {
            // 损坏状态文件自动回退为空
        }
    }

    private void persistStateLocked() {
        try {
            if (!otaRootDir.exists()) {
                otaRootDir.mkdirs();
            }
            JSONObject obj = new JSONObject();
            obj.put("baseNativeVersion", baseNativeVersion);
            if (active != null) {
                JSONObject actObj = new JSONObject();
                actObj.put("bundleVersion", active.bundleVersion);
                actObj.put("bundleHash", active.bundleHash);
                actObj.put("appliedAt", active.appliedAt);
                obj.put("active", actObj);
            }
            if (previous != null) {
                JSONObject prevObj = new JSONObject();
                prevObj.put("bundleVersion", previous.bundleVersion);
                prevObj.put("bundleHash", previous.bundleHash);
                prevObj.put("appliedAt", previous.appliedAt);
                obj.put("previous", prevObj);
            }
            if (pending != null) {
                JSONObject pendObj = new JSONObject();
                pendObj.put("bundleVersion", pending.bundleVersion);
                pendObj.put("bundleHash", pending.bundleHash);
                pendObj.put("stagedAt", pending.stagedAt);
                pendObj.put("bootAttempts", pending.bootAttempts);
                obj.put("pending", pendObj);
            }
            JSONArray failedArr = new JSONArray();
            for (String h : failedHashes) {
                failedArr.put(h);
            }
            obj.put("failedHashes", failedArr);

            File tmp = new File(otaRootDir, "state.json.tmp");
            try (FileOutputStream fos = new FileOutputStream(tmp)) {
                fos.write(obj.toString(2).getBytes(StandardCharsets.UTF_8));
                fos.getFD().sync();
            }
            if (!tmp.renameTo(stateFile)) {
                // 某些文件系统不支持覆盖 rename，先删再移
                stateFile.delete();
                tmp.renameTo(stateFile);
            }
        } catch (Exception ignored) {
            // ignore persistence errors
        }
    }

    private void pruneUnusedBundlesLocked() {
        if (!bundlesDir.isDirectory()) {
            return;
        }
        Set<String> keep = new HashSet<>();
        if (active != null) keep.add(active.bundleHash);
        if (previous != null) keep.add(previous.bundleHash);
        if (pending != null) keep.add(pending.bundleHash);
        if (activeBootBundle != null) keep.add(activeBootBundle.bundleHash);

        File[] children = bundlesDir.listFiles();
        if (children == null) return;
        for (File child : children) {
            if (!keep.contains(child.getName())) {
                deleteRecursively(child);
            }
        }
    }

    private static boolean isAllowedOtaUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            return false;
        }
        try {
            URI uri = URI.create(rawUrl.trim());
            String scheme = uri.getScheme();
            String host = uri.getHost();
            if ("https".equalsIgnoreCase(scheme) && host != null && !host.isEmpty()) {
                return true;
            }
            return "http".equalsIgnoreCase(scheme)
                && ("localhost".equalsIgnoreCase(host) || "127.0.0.1".equals(host) || "10.0.2.2".equals(host));
        } catch (Exception e) {
            return false;
        }
    }

    private static int compareSemver(String a, String b) {
        int[] pa = parseSemverParts(a);
        int[] pb = parseSemverParts(b);
        for (int i = 0; i < 3; i++) {
            if (pa[i] != pb[i]) {
                return Integer.compare(pa[i], pb[i]);
            }
        }
        return 0;
    }

    private static int[] parseSemverParts(String v) {
        int[] out = new int[] { 0, 0, 0 };
        if (v == null) return out;
        String clean = v.trim().replaceFirst("^[vV]", "").split("-")[0];
        String[] parts = clean.split("\\.");
        for (int i = 0; i < Math.min(3, parts.length); i++) {
            try {
                out[i] = Integer.parseInt(parts[i]);
            } catch (NumberFormatException ignored) {
                out[i] = 0;
            }
        }
        return out;
    }

    private static String fetchText(String urlStr) throws IOException {
        HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
        conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
        conn.setReadTimeout(READ_TIMEOUT_MS);
        conn.setInstanceFollowRedirects(true);
        conn.setUseCaches(false);
        conn.setRequestProperty("Accept", "application/json");
        conn.setRequestProperty("Cache-Control", "no-cache");
        try {
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) {
                throw new IOException("获取热更清单失败（HTTP " + code + "）");
            }
            try (InputStream is = new BufferedInputStream(conn.getInputStream())) {
                return readAllUtf8(is);
            }
        } finally {
            conn.disconnect();
        }
    }

    private static String downloadAndHash(String urlStr, File outFile) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
        conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
        conn.setReadTimeout(READ_TIMEOUT_MS);
        conn.setInstanceFollowRedirects(true);
        conn.setUseCaches(false);
        try {
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) {
                throw new IOException("下载热更包失败（HTTP " + code + "）");
            }
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            long total = 0L;
            byte[] buf = new byte[16 * 1024];
            try (InputStream is = new BufferedInputStream(conn.getInputStream());
                 FileOutputStream fos = new FileOutputStream(outFile)) {
                int read;
                while ((read = is.read(buf)) != -1) {
                    total += read;
                    if (total > MAX_ZIP_BYTES) {
                        throw new IOException("热更包体积超过安全限制");
                    }
                    md.update(buf, 0, read);
                    fos.write(buf, 0, read);
                }
            }
            byte[] digest = md.digest();
            StringBuilder hex = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                hex.append(String.format(Locale.US, "%02x", b));
            }
            return hex.toString();
        } finally {
            conn.disconnect();
        }
    }

    private static void extractZipSafe(File zipFile, File targetDir) throws IOException {
        if (!targetDir.exists() && !targetDir.mkdirs()) {
            throw new IOException("无法创建解压临时目录");
        }
        String canonicalRoot = targetDir.getCanonicalPath() + File.separator;
        int fileCount = 0;
        long totalBytes = 0L;
        byte[] buf = new byte[16 * 1024];

        try (ZipInputStream zis = new ZipInputStream(new BufferedInputStream(new FileInputStream(zipFile)))) {
            ZipEntry entry;
            while ((entry = zis.getNextEntry()) != null) {
                String name = entry.getName();
                if (name == null || name.isEmpty() || name.contains("\0") || name.endsWith("/")) {
                    zis.closeEntry();
                    continue;
                }
                fileCount++;
                if (fileCount > MAX_ZIP_FILES) {
                    throw new IOException("热更包文件数超限");
                }
                File outFile = new File(targetDir, name);
                String canonicalOut = outFile.getCanonicalPath();
                if (!canonicalOut.startsWith(canonicalRoot)) {
                    throw new IOException("检测到不安全的 ZIP 路径: " + name);
                }
                File parent = outFile.getParentFile();
                if (parent != null && !parent.exists() && !parent.mkdirs()) {
                    throw new IOException("无法创建解压子目录");
                }
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    int read;
                    while ((read = zis.read(buf)) != -1) {
                        totalBytes += read;
                        if (totalBytes > MAX_EXTRACTED_BYTES) {
                            throw new IOException("热更包解压体积超出安全上限");
                        }
                        fos.write(buf, 0, read);
                    }
                }
                zis.closeEntry();
            }
        }
    }

    private static String readAllUtf8(InputStream is) throws IOException {
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int read;
        while ((read = is.read(buf)) != -1) {
            baos.write(buf, 0, read);
        }
        return baos.toString(StandardCharsets.UTF_8.name());
    }

    private static void deleteRecursively(File file) {
        if (file == null || !file.exists()) return;
        if (file.isDirectory()) {
            File[] children = file.listFiles();
            if (children != null) {
                for (File child : children) {
                    deleteRecursively(child);
                }
            }
        }
        file.delete();
    }
}
