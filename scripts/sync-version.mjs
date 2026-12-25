/**
 * Single-source-of-truth version synchronizer for Krishna Konnect.
 *
 * Syncs version & versionCode across:
 *   - package.json
 *   - src/app/core/app-info.ts
 *   - android/app/build.gradle
 *   - public/version.json
 *
 * Usage:
 *   node scripts/sync-version.mjs                        # Sync from package.json -> all targets
 *   node scripts/sync-version.mjs --set 1.0.1            # Bump version (auto-increments versionCode)
 *   node scripts/sync-version.mjs --set 1.0.1 --code 5   # Set explicit version and versionCode
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkgPath = resolve(root, 'package.json');
const appInfoPath = resolve(root, 'src/app/core/app-info.ts');
const gradlePath = resolve(root, 'android/app/build.gradle');
const versionJsonPath = resolve(root, 'public/version.json');

const args = process.argv.slice(2);
function argValue(flag) {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : null;
}

const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
const gradleText = existsSync(gradlePath) ? readFileSync(gradlePath, 'utf8') : '';
const currentCodeMatch = gradleText.match(/versionCode\s+(\d+)/);
const currentCode = currentCodeMatch ? Number(currentCodeMatch[1]) : 1;

const requestedVersion = argValue('--set');
const requestedCode = argValue('--code');

if (requestedVersion && !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(requestedVersion)) {
  console.error(`Invalid SemVer version: "${requestedVersion}". Expected format like 1.0.1`);
  process.exit(1);
}

const version = requestedVersion || pkg.version;
const versionCode = requestedCode ? Number(requestedCode) : requestedVersion && requestedVersion !== pkg.version ? currentCode + 1 : currentCode;

if (!Number.isInteger(versionCode) || versionCode <= 0) {
  console.error(`Invalid versionCode: "${versionCode}". Must be a positive integer.`);
  process.exit(1);
}

// 1. Update package.json
if (pkg.version !== version) {
  pkg.version = version;
  writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
}

// 2. Update src/app/core/app-info.ts
const appInfo = `/** Single source of truth for the running app version. Keep synced with scripts/sync-version.mjs. */
export const APP_VERSION = '${version}';
export const APP_VERSION_CODE = ${versionCode};
export const APP_CHANNEL = 'production';
`;
writeFileSync(appInfoPath, appInfo);

// 3. Update android/app/build.gradle
if (gradleText) {
  const updatedGradle = gradleText
    .replace(/versionCode\s+\d+/, `versionCode ${versionCode}`)
    .replace(/versionName\s+"[^"]+"/, `versionName "${version}"`);
  if (updatedGradle !== gradleText) writeFileSync(gradlePath, updatedGradle);
}

// 4. Write public/version.json (checked by Service Worker & PWA updater)
const buildId = createHash('sha256').update(`${version}|${versionCode}|${new Date().toISOString()}`).digest('hex').slice(0, 12);
const manifest = {
  name: 'Krishna Konnect',
  version,
  versionCode,
  channel: 'production',
  buildId,
  builtAt: new Date().toISOString()
};
writeFileSync(versionJsonPath, `${JSON.stringify(manifest, null, 2)}\n`);

console.log(`Synced Krishna Konnect version -> v${version} (versionCode ${versionCode}, buildId ${buildId})`);
