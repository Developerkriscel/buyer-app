/**
 * Builds the Android debug APK from the web build already synced into android/ (npm run cap:sync)
 * and copies it to dist/apk/ with a name that says which build it is.
 *
 *   node scripts/build-apk.mjs          -> dist/apk/BuyerConnect-offline.apk
 *   node scripts/build-apk.mjs online   -> dist/apk/BuyerConnect-online.apk
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const android = resolve(root, 'android');
const kind = process.argv[2] === 'online' ? 'online' : 'offline';

if (!existsSync(resolve(android, 'local.properties')) && !process.env.ANDROID_HOME && !process.env.ANDROID_SDK_ROOT) {
  console.error(
    'Android SDK not found. Set ANDROID_HOME, or create android/local.properties with a line such as\n' +
      '  sdk.dir=C:/Users/<you>/AppData/Local/Android/Sdk'
  );
  process.exit(1);
}

const windows = process.platform === 'win32';
// By full path: Windows may be set not to run programs from the current folder.
const gradlew = resolve(android, windows ? 'gradlew.bat' : 'gradlew');
const gradle = windows
  ? spawnSync(`"${gradlew}" assembleDebug`, { cwd: android, stdio: 'inherit', shell: true })
  : spawnSync(gradlew, ['assembleDebug'], { cwd: android, stdio: 'inherit' });
if (gradle.status !== 0) process.exit(gradle.status ?? 1);

const built = resolve(android, 'app/build/outputs/apk/debug/app-debug.apk');
const target = resolve(root, `dist/apk/BuyerConnect-${kind}.apk`);
mkdirSync(dirname(target), { recursive: true });
copyFileSync(built, target);
console.log(`\nAPK ready: ${target}`);
