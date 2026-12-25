/**
 * Release publishing CLI for authorized release managers.
 *
 * Publishes a release (optional package file + SHA-256 + server-side ECDSA P-256 signature)
 * directly to the Krishna Konnect central update server.
 *
 * Examples:
 *   node scripts/publish-release.mjs --api http://127.0.0.1:3000 --email admin@buyerconnect.local --password Admin@123 \
 *     --platform web --version 0.2.2 --code 4 --notes "Bug fixes and faster catalog" --publish
 *
 *   node scripts/publish-release.mjs --api http://127.0.0.1:3000 --token <JWT> \
 *     --platform android --version 0.2.2 --code 4 --file dist/apk/BuyerConnect-offline.apk --notes "Signed APK release" --mandatory --publish
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';

const args = process.argv.slice(2);
const hasFlag = (f) => args.includes(f);
const getArg = (f, fallback = '') => {
  const i = args.indexOf(f);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const apiBase = getArg('--api', process.env.UPDATE_API_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
const platform = getArg('--platform', 'web');
const channel = getArg('--channel', 'production');
const version = getArg('--version');
const versionCode = getArg('--code');
const title = getArg('--title', version ? `Krishna Konnect ${version}` : '');
const releaseNotes = getArg('--notes', 'Performance improvements and bug fixes.');
const externalUrl = getArg('--url', '');
const filePath = getArg('--file', '');
const mandatory = hasFlag('--mandatory');
const publishNow = hasFlag('--publish');

if (!version) {
  console.error('Missing required --version (e.g. --version 1.0.1)');
  process.exit(1);
}

let token = getArg('--token', process.env.RELEASE_TOKEN || '');
if (!token) {
  const email = getArg('--email', process.env.RELEASE_EMAIL || '');
  const password = getArg('--password', process.env.RELEASE_PASSWORD || '');
  if (!email || !password) {
    console.error('Provide either --token <JWT> or --email and --password for an authorized admin account.');
    process.exit(1);
  }
  const loginRes = await fetch(`${apiBase}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: email, password })
  });
  const loginData = await loginRes.json();
  if (!loginRes.ok || !loginData.token) {
    console.error('Login failed:', loginData.error || loginRes.status);
    process.exit(1);
  }
  token = loginData.token;
}

let response;
if (filePath) {
  const abs = resolve(filePath);
  if (!existsSync(abs)) {
    console.error(`Release file not found: ${abs}`);
    process.exit(1);
  }
  const bytes = readFileSync(abs);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const form = new FormData();
  form.append('platform', platform);
  form.append('channel', channel);
  form.append('version', version);
  if (versionCode) form.append('versionCode', versionCode);
  form.append('title', title);
  form.append('releaseNotes', releaseNotes);
  form.append('mandatory', String(mandatory));
  form.append('publishNow', String(publishNow));
  form.append('sha256', sha256);
  if (externalUrl) form.append('externalUrl', externalUrl);
  form.append('package', new Blob([bytes]), basename(abs));
  response = await fetch(`${apiBase}/api/admin/updates/releases`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form
  });
} else {
  response = await fetch(`${apiBase}/api/admin/updates/releases`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      platform,
      channel,
      version,
      versionCode: versionCode ? Number(versionCode) : undefined,
      title,
      releaseNotes,
      mandatory,
      publishNow,
      externalUrl: externalUrl || undefined
    })
  });
}

const data = await response.json();
if (!response.ok) {
  console.error('Publish failed:', data.error || response.status);
  process.exit(1);
}

console.log(`Release ${data.release.status}: ${data.release.platform} v${data.release.version} (#${data.release.versionCode})`);
console.log(`SHA-256: ${data.release.sha256}`);
console.log(`Signature keyId: ${data.release.signingKeyId || 'unsigned'}`);
if (data.warning) console.warn(`Warning: ${data.warning}`);
