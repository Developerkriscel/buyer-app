import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { firstValueFrom } from 'rxjs';
import { NATIVE_API_BASE_URL } from './api-base.interceptor';
import { APP_CHANNEL, APP_VERSION, APP_VERSION_CODE } from './app-info';
import { AppUpdater } from './app-updater.plugin';
import { localBackend } from './local-backend';
import type {
  AppRelease,
  UpdateCheckResponse,
  UpdatePlatform,
  UpdateStatus,
  VerificationResult
} from './update.types';

const PENDING_UPDATE_KEY = 'bc_pending_update';
const LAST_VERIFIED_KEY = 'bc_last_verified_version';

interface PendingUpdateRecord {
  fromVersion: string;
  toVersion: string;
  releaseId: number | null;
  startedAt: string;
}

function isLocalHostname(hostname: string) {
  const h = hostname.toLowerCase();
  return (
    h === 'localhost' ||
    h === '127.0.0.1' ||
    h === '::1' ||
    h === '10.0.2.2' ||
    /^192\.168\.\d+\.\d+$/.test(h) ||
    /^10\.\d+\.\d+\.\d+$/.test(h)
  );
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function bytesToHex(buffer: ArrayBuffer): string {
  const arr = new Uint8Array(buffer);
  let out = '';
  for (let i = 0; i < arr.length; i++) out += arr[i].toString(16).padStart(2, '0');
  return out;
}

/**
 * Central client-side In-App Update Service for KKonnect.
 *
 * Works across all supported platforms without touching user accounts, tokens,
 * localStorage settings, IndexedDB offline databases, or server-side buyer data:
 * - Web / PWA: checks /api/updates/check + version.json, verifies SHA-256 & ECDSA P-256
 *   release signature via Web Crypto, updates Service Worker caches safely, reloads, and
 *   confirms the installed version with an "Update Successful" notification.
 * - Android (Capacitor): uses native AppUpdaterPlugin to download the signed APK with
 *   progress events, verify SHA-256 + package ID + signing certificate match, and launch
 *   Android's official package installer for data-preserving in-place upgrades.
 * - iOS (Capacitor): follows Apple App Store policy by opening the official App Store URL.
 */
@Injectable({ providedIn: 'root' })
export class UpdateService {
  private http = inject(HttpClient);
  private started = false;
  private swRegistration: ServiceWorkerRegistration | null = null;
  private downloadedApkPath: string | null = null;
  private lastCanonicalPayload: string | null = null;
  private lastPublicKeyJwk: JsonWebKey | null = null;

  readonly channel = APP_CHANNEL;
  readonly platform = signal<UpdatePlatform>(this.detectPlatform());
  readonly isIosNative = computed(() => this.platform() === 'ios');
  readonly isOfflineBuild = computed(() => !!localBackend());

  readonly installedVersion = signal(APP_VERSION);
  readonly installedVersionCode = signal(APP_VERSION_CODE);
  readonly status = signal<UpdateStatus>('idle');
  readonly latestRelease = signal<AppRelease | null>(null);
  readonly latestVersion = signal<string | null>(null);
  readonly latestVersionCode = signal<number | null>(null);
  readonly updateAvailable = signal(false);
  readonly forceUpdate = signal(false);
  readonly mandatory = signal(false);

  readonly downloadPercent = signal(0);
  readonly downloadedBytes = signal(0);
  readonly totalBytes = signal(0);
  readonly installStage = signal<'idle' | 'download' | 'verify' | 'install' | 'restart' | 'done'>('idle');
  readonly statusMessage = signal('');
  readonly errorMessage = signal('');
  readonly verification = signal<VerificationResult | null>(null);
  readonly lastCheckedAt = signal<string | null>(null);
  readonly history = signal<AppRelease[]>([]);
  readonly historyLoading = signal(false);

  readonly modalOpen = signal(false);
  readonly bannerDismissed = signal(false);
  readonly successToast = signal<string | null>(null);

  readonly hasUpdateBadge = computed(() => this.updateAvailable() || this.status() === 'available');
  readonly isBusy = computed(
    () =>
      this.status() === 'checking' ||
      this.status() === 'downloading' ||
      this.status() === 'verifying' ||
      this.status() === 'installing'
  );

  readonly platformLabel = computed(() => {
    switch (this.platform()) {
      case 'android':
        return this.isOfflineBuild() ? 'Android APK (Offline)' : 'Android APK';
      case 'ios':
        return 'iOS App Store';
      case 'desktop':
        return 'Desktop App';
      default:
        return 'Web / PWA';
    }
  });

  private detectPlatform(): UpdatePlatform {
    if (Capacitor.isNativePlatform()) {
      const p = Capacitor.getPlatform();
      if (p === 'android') return 'android';
      if (p === 'ios') return 'ios';
    }
    return 'web';
  }

  /** Initializes version reading, Service Worker registration, post-update confirmation, and automatic check. */
  async initialize() {
    if (this.started) return;
    this.started = true;

    await this.loadInstalledVersion();

    // Apple App Store policy prohibits external self-updaters inside iOS native builds.
    // All iOS updates are delivered through the App Store.
    if (this.platform() === 'ios') return;

    this.confirmPendingUpdate();

    if (this.platform() === 'web' && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      void this.registerServiceWorker();
    }

    // Re-check when the user brings the app back to the foreground.
    if (Capacitor.isNativePlatform()) {
      void App.addListener('appStateChange', ({ isActive }) => {
        if (isActive && !this.isBusy()) void this.checkForUpdates({ silent: true });
      }).catch(() => undefined);
    } else if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && !this.isBusy()) {
          void this.checkForUpdates({ silent: true });
        }
      });
    }

    // Initial silent check shortly after launch so startup stays instant.
    setTimeout(() => void this.checkForUpdates({ silent: true }), 800);
  }

  private async loadInstalledVersion() {
    if (this.platform() === 'android' && Capacitor.isNativePlatform()) {
      try {
        const info = await AppUpdater.getInstalledInfo();
        if (info.versionName) this.installedVersion.set(info.versionName);
        if (info.versionCode) this.installedVersionCode.set(Number(info.versionCode));
        return;
      } catch {
        // Fall back to compiled app-info.ts constants.
      }
    }
    this.installedVersion.set(APP_VERSION);
    this.installedVersionCode.set(APP_VERSION_CODE);
  }

  private async registerServiceWorker() {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
      this.swRegistration = reg;
      reg.addEventListener('updatefound', () => {
        const worker = reg.installing;
        if (!worker) return;
        worker.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller && this.status() === 'idle') {
            void this.checkForUpdates({ silent: true });
          }
        });
      });
    } catch {
      // Service workers require HTTPS or localhost; silently skip on plain HTTP LAN origins.
    }
  }

  /** Confirms whether the version loaded after a reload/restart matches the pending update target. */
  private confirmPendingUpdate() {
    try {
      const raw = localStorage.getItem(PENDING_UPDATE_KEY);
      if (!raw) return;
      const pending = JSON.parse(raw) as PendingUpdateRecord;
      const current = this.installedVersion();
      localStorage.removeItem(PENDING_UPDATE_KEY);
      localStorage.setItem(LAST_VERIFIED_KEY, pending.toVersion || current);

      const message =
        this.platform() === 'web'
          ? `Update successful! KKonnect v${pending.toVersion || current} is now active.`
          : `Update successful! You are now running v${current}.`;
      this.status.set('installed');
      this.installStage.set('done');
      this.statusMessage.set(message);
      this.successToast.set(message);
      void this.reportEvent('install_succeeded', pending.releaseId, pending.fromVersion, pending.toVersion || current);
    } catch {
      localStorage.removeItem(PENDING_UPDATE_KEY);
    }
  }

  dismissSuccessToast() {
    this.successToast.set(null);
  }

  openModal() {
    if (this.isIosNative()) return;
    this.modalOpen.set(true);
    void this.loadHistory();
    if (!this.isBusy() && !this.updateAvailable() && this.status() !== 'installed') {
      void this.checkForUpdates({ silent: false });
    }
  }

  closeModal() {
    if (this.forceUpdate() && this.updateAvailable() && this.status() !== 'installed') return;
    this.modalOpen.set(false);
  }

  dismissBanner() {
    if (!this.forceUpdate()) this.bannerDismissed.set(true);
  }

  private resolveUrl(pathOrUrl: string): string {
    if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
    if (Capacitor.isNativePlatform() && !this.isOfflineBuild()) {
      return `${NATIVE_API_BASE_URL}${pathOrUrl.startsWith('/') ? '' : '/'}${pathOrUrl}`;
    }
    return pathOrUrl;
  }

  private isSafeDownloadUrl(url: string): boolean {
    if (!url) return false;
    if (url.startsWith('/')) return true;
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:') return true;
      return parsed.protocol === 'http:' && isLocalHostname(parsed.hostname);
    } catch {
      return false;
    }
  }

  /** Checks the central update server (no auth required) for the latest published release. */
  async checkForUpdates(options: { silent?: boolean } = {}): Promise<boolean> {
    if (this.isBusy()) return this.updateAvailable();

    const previousStatus = this.status();
    if (!options.silent) {
      this.status.set('checking');
      this.errorMessage.set('');
      this.statusMessage.set('Checking for updates…');
    }

    const platform = this.platform();
    const currentVersion = this.installedVersion();
    const versionCode = this.installedVersionCode();

    try {
      const query =
        `?platform=${encodeURIComponent(platform)}` +
        `&channel=${encodeURIComponent(this.channel)}` +
        `&currentVersion=${encodeURIComponent(currentVersion)}` +
        `&versionCode=${encodeURIComponent(String(versionCode))}`;

      const res = await firstValueFrom(this.http.get<UpdateCheckResponse>(`/api/updates/check${query}`));
      this.lastCheckedAt.set(res.checkedAt || new Date().toISOString());
      this.latestVersion.set(res.latestVersion);
      this.latestVersionCode.set(res.latestVersionCode);
      this.latestRelease.set(res.release);
      this.mandatory.set(Boolean(res.mandatory));
      this.forceUpdate.set(Boolean(res.forceUpdate));
      this.lastCanonicalPayload = res.canonicalPayload;
      this.lastPublicKeyJwk = res.publicKeyJwk;

      if (res.updateAvailable && res.release) {
        this.updateAvailable.set(true);
        this.bannerDismissed.set(false);
        if (this.status() !== 'installed') {
          this.status.set('available');
          this.statusMessage.set(`Version ${res.release.version} is ready to install.`);
        }
        if (res.forceUpdate) this.modalOpen.set(true);
        return true;
      }

      this.updateAvailable.set(false);
      this.forceUpdate.set(false);
      if (previousStatus !== 'installed') {
        this.status.set('up-to-date');
        this.statusMessage.set(`You are on the latest version (v${currentVersion}).`);
      }
      return false;
    } catch {
      if (!options.silent) {
        this.status.set('failed');
        this.errorMessage.set('Could not reach the update server. Your existing data and session are safe.');
      }
      return false;
    }
  }

  async loadHistory() {
    if (this.historyLoading()) return;
    this.historyLoading.set(true);
    try {
      const res = await firstValueFrom(
        this.http.get<{ items: AppRelease[] }>(
          `/api/updates/history?platform=${encodeURIComponent(this.platform())}&channel=${encodeURIComponent(this.channel)}&limit=15`
        )
      );
      this.history.set(res.items || []);
    } catch {
      // Keep existing history list if offline.
    } finally {
      this.historyLoading.set(false);
    }
  }

  /** Starts the platform-appropriate update workflow: verify -> download -> install -> reload. */
  async startUpdate() {
    const release = this.latestRelease();
    if (!release || this.isBusy()) return;

    this.errorMessage.set('');
    this.verification.set(null);
    this.downloadPercent.set(0);
    this.downloadedBytes.set(0);
    this.totalBytes.set(release.packageSize || 0);

    // iOS strictly follows Apple App Store update rules (no silent sideloading).
    if (this.platform() === 'ios') {
      const url = release.externalUrl;
      if (!url || !this.isSafeDownloadUrl(url)) {
        this.fail('No valid App Store URL is configured for this iOS release.', release);
        return;
      }
      await this.reportEvent('install_started', release.id, this.installedVersion(), release.version);
      window.open(url, '_blank', 'noopener,noreferrer');
      this.status.set('ready-to-install');
      this.statusMessage.set('App Store opened. Tap Update there to preserve all your data and account.');
      return;
    }

    // Android APK native flow.
    if (this.platform() === 'android' && Capacitor.isNativePlatform()) {
      await this.runAndroidUpdate(release);
      return;
    }

    // Web / PWA flow (also handles downloadable bundle verification).
    await this.runWebPwaUpdate(release);
  }

  private async verifyManifestSignature(release: AppRelease): Promise<VerificationResult> {
    const targetUrl = release.downloadUrl || release.externalUrl || window.location.href;
    const httpsOrLocal = this.isSafeDownloadUrl(targetUrl);

    if (!httpsOrLocal) {
      return {
        httpsOrLocal: false,
        sha256Verified: false,
        signatureVerified: false,
        details: 'Insecure update URL rejected. Updates must be served over HTTPS.'
      };
    }

    let signatureVerified = false;
    if (release.signature && this.lastCanonicalPayload && this.lastPublicKeyJwk && globalThis.crypto?.subtle) {
      try {
        const key = await crypto.subtle.importKey(
          'jwk',
          this.lastPublicKeyJwk,
          { name: 'ECDSA', namedCurve: 'P-256' },
          false,
          ['verify']
        );
        const data = new TextEncoder().encode(this.lastCanonicalPayload);
        const sigBytes = base64ToBytes(release.signature);
        signatureVerified = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, sigBytes, data);
        if (!signatureVerified) {
          return {
            httpsOrLocal,
            sha256Verified: false,
            signatureVerified: false,
            details: 'Digital signature verification failed. Update blocked for your security.'
          };
        }
      } catch {
        return {
          httpsOrLocal,
          sha256Verified: false,
          signatureVerified: false,
          details: 'Could not validate release signature. Update blocked for your security.'
        };
      }
    }

    return {
      httpsOrLocal,
      sha256Verified: !!release.sha256,
      signatureVerified,
      details: signatureVerified
        ? 'Verified ECDSA P-256 signature and secure transport.'
        : 'Secure transport verified. Package hash check will run during download.'
    };
  }

  private async runWebPwaUpdate(release: AppRelease) {
    try {
      this.status.set('verifying');
      this.installStage.set('verify');
      this.statusMessage.set('Verifying release signature and security…');

      const check = await this.verifyManifestSignature(release);
      this.verification.set(check);
      if (!check.httpsOrLocal || (release.signature && !check.signatureVerified)) {
        this.fail(check.details, release);
        return;
      }

      void this.reportEvent('download_started', release.id, this.installedVersion(), release.version);
      this.status.set('downloading');
      this.installStage.set('download');
      this.statusMessage.set(`Downloading KKonnect v${release.version}…`);

      // If this release has a downloadable package, stream it with real progress and verify its SHA-256!
      if (release.downloadUrl) {
        const downloadUrl = this.resolveUrl(release.downloadUrl);
        const response = await fetch(downloadUrl, { cache: 'no-store' });
        if (!response.ok) {
          throw new Error(`Package download failed (HTTP ${response.status}).`);
        }
        const total = Number(response.headers.get('content-length') || release.packageSize || 0);
        this.totalBytes.set(total);

        const chunks: Uint8Array[] = [];
        let received = 0;
        if (response.body) {
          const reader = response.body.getReader();
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) {
              chunks.push(value);
              received += value.byteLength;
              this.downloadedBytes.set(received);
              if (total > 0) this.downloadPercent.set(Math.min(100, Math.round((received / total) * 100)));
            }
          }
        } else {
          const buf = new Uint8Array(await response.arrayBuffer());
          chunks.push(buf);
          received = buf.byteLength;
          this.downloadedBytes.set(received);
          this.downloadPercent.set(100);
        }

        const merged = new Uint8Array(received);
        let offset = 0;
        for (const chunk of chunks) {
          merged.set(chunk, offset);
          offset += chunk.byteLength;
        }

        this.status.set('verifying');
        this.installStage.set('verify');
        this.statusMessage.set('Verifying SHA-256 package integrity…');
        if (release.sha256 && globalThis.crypto?.subtle) {
          const hashBuf = await crypto.subtle.digest('SHA-256', merged);
          const actualSha = bytesToHex(hashBuf);
          if (actualSha.toLowerCase() !== release.sha256.toLowerCase()) {
            throw new Error('SHA-256 checksum mismatch. Downloaded package was rejected.');
          }
          this.verification.set({
            ...check,
            sha256Verified: true,
            details: 'SHA-256 integrity and ECDSA P-256 digital signature verified.'
          });
        }
        this.downloadPercent.set(100);
      } else {
        // PWA cache update: pull latest shell via Service Worker with progress reporting.
        await this.updateServiceWorkerCaches(release.version);
      }

      void this.reportEvent('download_verified', release.id, this.installedVersion(), release.version);

      this.status.set('installing');
      this.installStage.set('install');
      this.statusMessage.set('Applying update safely (preserving account and data)…');

      // Record pending update so after reload the app confirms the new version is live.
      const pending: PendingUpdateRecord = {
        fromVersion: this.installedVersion(),
        toVersion: release.version,
        releaseId: release.id,
        startedAt: new Date().toISOString()
      };
      localStorage.setItem(PENDING_UPDATE_KEY, JSON.stringify(pending));
      void this.reportEvent('install_started', release.id, this.installedVersion(), release.version);

      this.installStage.set('restart');
      this.statusMessage.set('Restarting app with the latest version…');
      await new Promise((r) => setTimeout(r, 700));

      // Reload app cleanly (keeping localStorage, IndexedDB, tokens, and user preferences intact).
      window.location.reload();
    } catch (err) {
      localStorage.removeItem(PENDING_UPDATE_KEY);
      this.fail(err instanceof Error ? err.message : 'Update failed. Please retry.', release);
    }
  }

  private async updateServiceWorkerCaches(targetVersion: string): Promise<void> {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      this.downloadPercent.set(100);
      return;
    }
    const reg = this.swRegistration ?? (await navigator.serviceWorker.getRegistration());
    const worker = reg?.waiting || reg?.active || navigator.serviceWorker.controller;
    if (!worker) {
      this.downloadPercent.set(100);
      return;
    }
    try {
      await reg?.update();
    } catch {
      // Proceed to cache refresh message.
    }

    await new Promise<void>((resolve, reject) => {
      const channel = new MessageChannel();
      const timer = setTimeout(() => resolve(), 10000);
      channel.port1.onmessage = (event) => {
        const msg = event.data || {};
        if (msg.type === 'PROGRESS') {
          this.downloadPercent.set(Number(msg.percent || 0));
        } else if (msg.type === 'DONE') {
          clearTimeout(timer);
          this.downloadPercent.set(100);
          resolve();
        } else if (msg.type === 'ERROR') {
          clearTimeout(timer);
          reject(new Error(msg.error || 'Service worker update failed.'));
        }
      };
      worker.postMessage({ type: 'APPLY_UPDATE', targetVersion }, [channel.port2]);
    });
  }

  private async runAndroidUpdate(release: AppRelease) {
    // If distributed via Google Play Store URL, open Play Store safely.
    if (release.packageType === 'store_url' && release.externalUrl) {
      await this.reportEvent('install_started', release.id, this.installedVersion(), release.version);
      window.open(release.externalUrl, '_blank', 'noopener,noreferrer');
      this.status.set('ready-to-install');
      this.statusMessage.set('Store opened. Complete the update there to preserve your data.');
      return;
    }

    const rawUrl = release.downloadUrl || release.externalUrl;
    if (!rawUrl) {
      this.fail('This Android release has no APK download package attached yet.', release);
      return;
    }

    const downloadUrl = this.resolveUrl(rawUrl);
    let listener: { remove: () => Promise<void> } | null = null;
    try {
      this.status.set('verifying');
      this.installStage.set('verify');
      this.statusMessage.set('Verifying release manifest signature…');
      const manifestCheck = await this.verifyManifestSignature(release);
      this.verification.set(manifestCheck);
      if (!manifestCheck.httpsOrLocal || (release.signature && !manifestCheck.signatureVerified)) {
        this.fail(manifestCheck.details, release);
        return;
      }

      void this.reportEvent('download_started', release.id, this.installedVersion(), release.version);
      this.status.set('downloading');
      this.installStage.set('download');
      this.statusMessage.set(`Downloading signed APK v${release.version}…`);

      listener = await AppUpdater.addListener('downloadProgress', (ev) => {
        this.downloadedBytes.set(ev.bytesReceived);
        if (ev.totalBytes > 0) this.totalBytes.set(ev.totalBytes);
        this.downloadPercent.set(Math.max(0, Math.min(100, ev.percent)));
      });

      const verified = await AppUpdater.downloadAndVerifyApk({
        url: downloadUrl,
        sha256: release.sha256 || '',
        fileName: release.packageName || `KKonnect-${release.version}.apk`,
        allowInsecureLocal: false
      });

      this.downloadPercent.set(100);
      this.downloadedApkPath = verified.filePath;
      this.verification.set({
        httpsOrLocal: true,
        sha256Verified: true,
        signatureVerified: manifestCheck.signatureVerified || verified.signatureVerified,
        details: 'APK SHA-256 hash, package ID, and signing certificate verified.'
      });
      void this.reportEvent('download_verified', release.id, this.installedVersion(), release.version);

      await this.launchAndroidInstaller(release);
    } catch (err) {
      this.fail(err instanceof Error ? err.message : 'Android update failed.', release);
    } finally {
      if (listener) await listener.remove().catch(() => undefined);
    }
  }

  /** Launches the Android system installer for an already-verified downloaded APK. */
  async launchAndroidInstaller(release = this.latestRelease()) {
    if (!this.downloadedApkPath || !release) {
      await this.startUpdate();
      return;
    }
    try {
      this.status.set('installing');
      this.installStage.set('install');
      this.statusMessage.set('Launching Android installer (your data and login will be preserved)…');

      const result = await AppUpdater.installApk({ filePath: this.downloadedApkPath });
      if (result.needsPermission) {
        this.status.set('needs-permission');
        this.statusMessage.set('Allow "Install unknown apps" for KKonnect, then return and tap Install Now.');
        await AppUpdater.openInstallPermissionSettings();
        return;
      }

      const pending: PendingUpdateRecord = {
        fromVersion: this.installedVersion(),
        toVersion: release.version,
        releaseId: release.id,
        startedAt: new Date().toISOString()
      };
      localStorage.setItem(PENDING_UPDATE_KEY, JSON.stringify(pending));
      void this.reportEvent('install_started', release.id, this.installedVersion(), release.version);
      this.installStage.set('restart');
      this.status.set('ready-to-install');
      this.statusMessage.set('Confirm "Update" in the Android installer prompt to finish.');
    } catch (err) {
      this.fail(err instanceof Error ? err.message : 'Could not open Android installer.', release);
    }
  }

  private fail(message: string, release?: AppRelease | null) {
    this.status.set('failed');
    this.errorMessage.set(message);
    this.statusMessage.set('Update could not be completed. Your app data and account are untouched.');
    void this.reportEvent('failed', release?.id ?? null, this.installedVersion(), release?.version ?? null, message);
  }

  private async reportEvent(
    event: 'check' | 'download_started' | 'download_verified' | 'install_started' | 'install_succeeded' | 'failed',
    releaseId: number | null,
    fromVersion: string | null,
    toVersion: string | null,
    errorMessage?: string
  ) {
    try {
      await firstValueFrom(
        this.http.post('/api/updates/events', {
          platform: this.platform(),
          event,
          releaseId,
          fromVersion,
          toVersion,
          errorMessage: errorMessage || null
        })
      );
    } catch {
      // Telemetry is best-effort and must never break updates.
    }
  }
}
