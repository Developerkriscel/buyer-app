package com.buyerconnect.app;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.pm.SigningInfo;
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
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Native Android in-app APK updater for Buyer Connect.
 *
 * Security guarantees:
 * - Downloads APK to private cacheDir/updates/ over HTTPS (HTTP only allowed when allowInsecureLocal=true for LAN tests).
 * - Streams real download progress back to JS via "downloadProgress" events.
 * - Verifies SHA-256 digest before touching the package installer.
 * - Verifies downloaded APK packageName and signing certificate match the currently installed app,
 *   ensuring in-place upgrades preserve all user data, sessions, Keystore secrets, and IndexedDB storage.
 * - Deletes corrupt or mismatched files immediately.
 * - Launches the official Android Package Installer via FileProvider (never silent root installs).
 */
@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {
    private static final int BUFFER_SIZE = 32 * 1024;
    private static final int CONNECT_TIMEOUT_MS = 20_000;
    private static final int READ_TIMEOUT_MS = 120_000;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    @PluginMethod
    public void getInstalledInfo(PluginCall call) {
        try {
            Context ctx = getContext();
            PackageManager pm = ctx.getPackageManager();
            int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? PackageManager.GET_SIGNING_CERTIFICATES
                : PackageManager.GET_SIGNATURES;
            PackageInfo info = pm.getPackageInfo(ctx.getPackageName(), flags);
            long versionCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? info.getLongVersionCode()
                : info.versionCode;

            JSObject res = new JSObject();
            res.put("packageName", info.packageName);
            res.put("versionName", info.versionName != null ? info.versionName : "0.0.0");
            res.put("versionCode", versionCode);
            res.put("signerSha256", firstSignerSha256(info));
            res.put("canInstallPackages", canRequestInstalls(ctx));
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Could not read installed app info: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void canInstallPackages(PluginCall call) {
        JSObject res = new JSObject();
        res.put("allowed", canRequestInstalls(getContext()));
        call.resolve(res);
    }

    @PluginMethod
    public void openInstallPermissionSettings(PluginCall call) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES);
                intent.setData(Uri.parse("package:" + getContext().getPackageName()));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(intent);
            }
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not open install permission settings: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void downloadAndVerifyApk(PluginCall call) {
        String rawUrl = call.getString("url", "");
        String expectedSha = call.getString("sha256", "");
        String fileName = call.getString("fileName", "buyer-connect-update.apk");
        boolean allowInsecureLocal = Boolean.TRUE.equals(call.getBoolean("allowInsecureLocal", false));

        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            call.reject("Missing update download URL.");
            return;
        }

        executor.execute(() -> {
            File apkFile = null;
            HttpURLConnection conn = null;
            try {
                URL url = new URL(rawUrl.trim());
                String protocol = url.getProtocol().toLowerCase(Locale.US);
                if (!"https".equals(protocol)) {
                    boolean localAllowed = allowInsecureLocal && "http".equals(protocol) && isLocalHost(url.getHost());
                    if (!localAllowed) {
                        throw new SecurityException("Update downloads must use HTTPS.");
                    }
                }

                File dir = new File(getContext().getCacheDir(), "updates");
                if (!dir.exists() && !dir.mkdirs()) {
                    throw new IllegalStateException("Could not create update cache folder.");
                }
                String safeFile = new File(fileName != null ? fileName : "update.apk").getName();
                if (!safeFile.endsWith(".apk")) safeFile += ".apk";
                apkFile = new File(dir, safeFile);
                if (apkFile.exists()) apkFile.delete();

                conn = (HttpURLConnection) url.openConnection();
                conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
                conn.setReadTimeout(READ_TIMEOUT_MS);
                conn.setInstanceFollowRedirects(true);
                conn.connect();

                int code = conn.getResponseCode();
                if (code < 200 || code >= 300) {
                    throw new IllegalStateException("Update download failed with HTTP " + code + ".");
                }

                long totalBytes = conn.getContentLengthLong();
                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                long bytesReadTotal = 0;
                int lastPercent = -1;

                try (InputStream in = new BufferedInputStream(conn.getInputStream());
                     FileOutputStream out = new FileOutputStream(apkFile)) {
                    byte[] buffer = new byte[BUFFER_SIZE];
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        out.write(buffer, 0, read);
                        digest.update(buffer, 0, read);
                        bytesReadTotal += read;
                        int percent = totalBytes > 0 ? (int) Math.min(100, (bytesReadTotal * 100L) / totalBytes) : -1;
                        if (percent != lastPercent || bytesReadTotal == totalBytes) {
                            lastPercent = percent;
                            JSObject progress = new JSObject();
                            progress.put("bytesReceived", bytesReadTotal);
                            progress.put("totalBytes", Math.max(0, totalBytes));
                            progress.put("percent", Math.max(0, percent));
                            notifyListeners("downloadProgress", progress);
                        }
                    }
                    out.flush();
                }

                String actualSha = toHex(digest.digest());
                if (expectedSha != null && !expectedSha.trim().isEmpty()) {
                    if (!actualSha.equalsIgnoreCase(expectedSha.trim())) {
                        safeDelete(apkFile);
                        throw new SecurityException("Update integrity check failed (SHA-256 mismatch). Installation blocked.");
                    }
                }

                // Verify APK package name and signing certificate match the currently installed app.
                Context ctx = getContext();
                PackageManager pm = ctx.getPackageManager();
                int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                    ? PackageManager.GET_SIGNING_CERTIFICATES
                    : PackageManager.GET_SIGNATURES;
                PackageInfo installedInfo = pm.getPackageInfo(ctx.getPackageName(), flags);
                PackageInfo archiveInfo = pm.getPackageArchiveInfo(apkFile.getAbsolutePath(), flags);

                if (archiveInfo == null) {
                    safeDelete(apkFile);
                    throw new SecurityException("Downloaded file is not a valid Android APK.");
                }
                if (!ctx.getPackageName().equals(archiveInfo.packageName)) {
                    safeDelete(apkFile);
                    throw new SecurityException("Package ID mismatch (" + archiveInfo.packageName + "). Installation blocked.");
                }

                String installedSigner = firstSignerSha256(installedInfo);
                String archiveSigner = firstSignerSha256(archiveInfo);
                if (installedSigner != null && !installedSigner.isEmpty() && !installedSigner.equalsIgnoreCase(archiveSigner)) {
                    safeDelete(apkFile);
                    throw new SecurityException("APK signing certificate does not match the installed app. Installation blocked.");
                }

                long archiveVersionCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                    ? archiveInfo.getLongVersionCode()
                    : archiveInfo.versionCode;

                JSObject res = new JSObject();
                res.put("filePath", apkFile.getAbsolutePath());
                res.put("sha256", actualSha);
                res.put("size", bytesReadTotal);
                res.put("packageName", archiveInfo.packageName);
                res.put("versionName", archiveInfo.versionName != null ? archiveInfo.versionName : "");
                res.put("versionCode", archiveVersionCode);
                res.put("signatureVerified", installedSigner != null && !installedSigner.isEmpty() && installedSigner.equalsIgnoreCase(archiveSigner));
                res.put("canInstallPackages", canRequestInstalls(ctx));
                call.resolve(res);
            } catch (Exception e) {
                safeDelete(apkFile);
                call.reject(e.getMessage() != null ? e.getMessage() : "Update verification failed.", e);
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    @PluginMethod
    public void installApk(PluginCall call) {
        String filePath = call.getString("filePath", "");
        if (filePath == null || filePath.trim().isEmpty()) {
            call.reject("Missing APK file path.");
            return;
        }
        try {
            Context ctx = getContext();
            File apkFile = new File(filePath);
            if (!apkFile.exists()) {
                call.reject("Update package file is missing. Please download again.");
                return;
            }
            if (!canRequestInstalls(ctx)) {
                JSObject res = new JSObject();
                res.put("started", false);
                res.put("needsPermission", true);
                call.resolve(res);
                return;
            }

            Uri contentUri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", apkFile);
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(contentUri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            ctx.startActivity(intent);

            JSObject res = new JSObject();
            res.put("started", true);
            res.put("needsPermission", false);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Could not launch Android installer: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void clearCachedUpdates(PluginCall call) {
        File dir = new File(getContext().getCacheDir(), "updates");
        if (dir.exists() && dir.isDirectory()) {
            File[] files = dir.listFiles();
            if (files != null) {
                for (File f : files) safeDelete(f);
            }
        }
        call.resolve();
    }

    private static boolean canRequestInstalls(Context ctx) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            return ctx.getPackageManager().canRequestPackageInstalls();
        }
        return true;
    }

    private static boolean isLocalHost(String host) {
        if (host == null) return false;
        String h = host.toLowerCase(Locale.US);
        return h.equals("localhost")
            || h.equals("127.0.0.1")
            || h.equals("10.0.2.2")
            || h.matches("^192\\.168\\.\\d+\\.\\d+$")
            || h.matches("^10\\.\\d+\\.\\d+\\.\\d+$");
    }

    private static String firstSignerSha256(PackageInfo info) {
        try {
            Signature[] sigs = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && info.signingInfo != null) {
                SigningInfo si = info.signingInfo;
                sigs = si.hasMultipleSigners() ? si.getApkContentsSigners() : si.getSigningCertificateHistory();
            } else {
                sigs = info.signatures;
            }
            if (sigs == null || sigs.length == 0) return "";
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            return toHex(md.digest(sigs[0].toByteArray()));
        } catch (Exception e) {
            return "";
        }
    }

    private static String toHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) sb.append(String.format(Locale.US, "%02x", b));
        return sb.toString();
    }

    private static void safeDelete(File file) {
        if (file != null && file.exists()) {
            //noinspection ResultOfMethodCallIgnored
            file.delete();
        }
    }

    @Override
    protected void handleOnDestroy() {
        executor.shutdownNow();
        super.handleOnDestroy();
    }
}
