export type UpdatePlatform = 'web' | 'android' | 'ios' | 'desktop';
export type UpdatePackageType = 'pwa' | 'apk' | 'bundle' | 'store_url';
export type ReleaseStatus = 'draft' | 'published' | 'archived';

export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'verifying'
  | 'needs-permission'
  | 'ready-to-install'
  | 'installing'
  | 'installed'
  | 'failed';

export interface AppRelease {
  id: number;
  platform: UpdatePlatform;
  channel: string;
  version: string;
  versionCode: number;
  title: string;
  releaseNotes: string;
  mandatory: boolean;
  minSupportedVersion: string | null;
  packageType: UpdatePackageType;
  packageName: string | null;
  packageSize: number;
  sha256: string | null;
  signature: string | null;
  signingKeyId: string | null;
  downloadUrl: string | null;
  externalUrl: string | null;
  status: ReleaseStatus;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  // Admin fields
  packageFile?: string | null;
  createdBy?: string | null;
  publishedBy?: string | null;
  downloads?: number;
  installs?: number;
  failures?: number;
}

export interface UpdateCheckResponse {
  platform: UpdatePlatform;
  channel: string;
  currentVersion: string;
  currentVersionCode: number;
  latestVersion: string;
  latestVersionCode: number;
  updateAvailable: boolean;
  mandatory: boolean;
  minSupportedVersion: string | null;
  forceUpdate: boolean;
  checkedAt: string;
  release: AppRelease | null;
  canonicalPayload: string | null;
  publicKeyJwk: JsonWebKey | null;
}

export interface VerificationResult {
  httpsOrLocal: boolean;
  sha256Verified: boolean;
  signatureVerified: boolean;
  details: string;
}

export interface UpdateEventRow {
  id: number;
  releaseId: number | null;
  platform: UpdatePlatform;
  fromVersion: string | null;
  toVersion: string | null;
  event: string;
  deviceInfo: string | null;
  errorMessage: string | null;
  createdAt: string;
}
