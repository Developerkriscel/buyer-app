import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export interface InstalledAppInfo {
  packageName: string;
  versionName: string;
  versionCode: number;
  signerSha256: string;
  canInstallPackages: boolean;
}

export interface DownloadProgressEvent {
  bytesReceived: number;
  totalBytes: number;
  percent: number;
}

export interface VerifiedApkResult {
  filePath: string;
  sha256: string;
  size: number;
  packageName: string;
  versionName: string;
  versionCode: number;
  signatureVerified: boolean;
  canInstallPackages: boolean;
}

export interface InstallApkResult {
  started: boolean;
  needsPermission: boolean;
}

export interface AppUpdaterPluginInterface {
  getInstalledInfo(): Promise<InstalledAppInfo>;
  canInstallPackages(): Promise<{ allowed: boolean }>;
  openInstallPermissionSettings(): Promise<void>;
  downloadAndVerifyApk(options: {
    url: string;
    sha256?: string;
    fileName?: string;
    allowInsecureLocal?: boolean;
  }): Promise<VerifiedApkResult>;
  installApk(options: { filePath: string }): Promise<InstallApkResult>;
  clearCachedUpdates(): Promise<void>;
  addListener(eventName: 'downloadProgress', listenerFunc: (event: DownloadProgressEvent) => void): Promise<PluginListenerHandle>;
}

export const AppUpdater = registerPlugin<AppUpdaterPluginInterface>('AppUpdater');
