import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chezadm-app-release-test-'));
const tempDbPath = path.join(tempDir, 'test.db');
const tempReleasesDir = path.join(tempDir, 'releases');

process.env.DATABASE_PATH = tempDbPath;
process.env.DATABASE_URL = '';
process.env.RELEASES_DIR = tempReleasesDir;

const { closeDbForTesting, initDb } = await import('../server/db.ts');
const {
  getEffectiveAppVersion,
  getUploadedReleaseFile,
  isSafeApkUrl,
  registerAppReleaseUpdatedHook,
  saveUploadedAppRelease,
  updateAppVersionConfig,
} = await import('../server/admin-ops.ts');

function makeFakeApkBuffer(tag: string): Buffer {
  const header = Buffer.from([0x50, 0x4b, 0x03, 0x04]); // PK\x03\x04
  const body = Buffer.from(`chezadm-fake-apk-payload-${tag}-`.padEnd(128, 'A'), 'utf8');
  return Buffer.concat([header, body]);
}

describe('Admin Mobile App Release Upload & Validation', () => {
  before(async () => {
    await initDb();
  });

  after(async () => {
    await closeDbForTesting();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('rejects unsafe apkUrl values', () => {
    assert.equal(isSafeApkUrl('javascript:alert(1)'), false);
    assert.equal(isSafeApkUrl('/etc/passwd'), false);
    assert.equal(isSafeApkUrl('/api/android-release/download/../../secret'), false);
    assert.equal(isSafeApkUrl('https://github.com/mastermind-creat/ChezaDM/releases/latest/download/app-release.apk'), true);
    assert.equal(isSafeApkUrl(`/api/android-release/download/${crypto.randomUUID()}`), true);
  });

  it('rejects path traversal release IDs', async () => {
    assert.equal(await getUploadedReleaseFile('../test.db'), null);
    assert.equal(await getUploadedReleaseFile('not-a-uuid'), null);
    assert.equal(await getUploadedReleaseFile(crypto.randomUUID()), null);
  });

  it('rejects non-apk extension, invalid magic bytes, bad semver, and bad versionCode', async () => {
    const validBuf = makeFakeApkBuffer('bad-ext');
    const badExt = await saveUploadedAppRelease(
      { buffer: validBuf, originalFileName: 'notes.txt', latest: '2.5.3', versionCode: 5 },
      'admin-1'
    );
    assert.equal(badExt.ok, false);
    if (!badExt.ok) assert.equal(badExt.status, 400);

    const badMagic = await saveUploadedAppRelease(
      { buffer: Buffer.alloc(128, 0x41), originalFileName: 'ChezaDM.apk', latest: '2.5.3', versionCode: 5 },
      'admin-1'
    );
    assert.equal(badMagic.ok, false);
    if (!badMagic.ok) assert.equal(badMagic.status, 400);

    const badSemver = await saveUploadedAppRelease(
      { buffer: validBuf, originalFileName: 'ChezaDM.apk', latest: '2.5', versionCode: 5 },
      'admin-1'
    );
    assert.equal(badSemver.ok, false);
    if (!badSemver.ok) assert.equal(badSemver.status, 400);

    const badCode = await saveUploadedAppRelease(
      { buffer: validBuf, originalFileName: 'ChezaDM.apk', latest: '2.5.3', versionCode: -1 },
      'admin-1'
    );
    assert.equal(badCode.ok, false);
    if (!badCode.ok) assert.equal(badCode.status, 400);
  });

  it('stores valid APK, computes SHA-256, serves file, notifies hook, and replaces old APK', async () => {
    let hookCalls = 0;
    registerAppReleaseUpdatedHook(() => {
      hookCalls += 1;
    });

    const apk1 = makeFakeApkBuffer('v2.5.3');
    const sha1 = crypto.createHash('sha256').update(apk1).digest('hex');

    const res1 = await saveUploadedAppRelease(
      {
        buffer: apk1,
        originalFileName: '../../evil-path/ChezaDM-v2.5.3.apk',
        latest: 'v2.5.3',
        minSupported: '2.5.1',
        versionCode: 5,
        notes: 'Release 2.5.3 fixes',
      },
      'admin-1'
    );

    assert.equal(res1.ok, true);
    if (!res1.ok) return;
    assert.equal(res1.config.source, 'database');
    assert.equal(res1.config.latest, '2.5.3');
    assert.equal(res1.config.minSupported, '2.5.1');
    assert.equal(res1.config.versionCode, 5);
    assert.equal(res1.config.sha256, sha1);
    assert.equal(res1.config.fileSize, apk1.length);
    assert.equal(res1.config.fileName, 'ChezaDM-v2.5.3.apk');
    assert.ok(res1.config.uploadedReleaseId);
    assert.equal(res1.config.apkUrl, `/api/android-release/download/${res1.config.uploadedReleaseId}`);
    assert.equal(hookCalls, 1);

    const file1 = await getUploadedReleaseFile(res1.config.uploadedReleaseId!);
    assert.ok(file1);
    assert.equal(file1.size, apk1.length);
    assert.equal(file1.sha256, sha1);
    assert.equal(file1.downloadName, 'ChezaDM-v2.5.3.apk');
    assert.equal(fs.readFileSync(file1.filePath).equals(apk1), true);

    // Updating notes while keeping the same local download URL preserves sha256/fileSize
    const kept = await updateAppVersionConfig(
      {
        latest: '2.5.3',
        minSupported: '2.5.1',
        apkUrl: res1.config.apkUrl,
        notes: 'Updated notes',
        versionCode: 5,
      },
      'admin-1'
    );
    assert.equal(kept.ok, true);
    if (kept.ok) {
      assert.equal(kept.config.sha256, sha1);
      assert.equal(kept.config.uploadedReleaseId, res1.config.uploadedReleaseId);
    }

    // Uploading a newer APK removes the old file cleanly
    const apk2 = makeFakeApkBuffer('v2.5.4');
    const res2 = await saveUploadedAppRelease(
      { buffer: apk2, originalFileName: 'ChezaDM-v2.5.4.apk', latest: '2.5.4', versionCode: 6 },
      'admin-1'
    );
    assert.equal(res2.ok, true);
    if (!res2.ok) return;
    assert.equal(await getUploadedReleaseFile(res1.config.uploadedReleaseId!), null);
    assert.ok(await getUploadedReleaseFile(res2.config.uploadedReleaseId!));

    // Switching to an external HTTPS URL clears local upload metadata
    const ext = await updateAppVersionConfig(
      {
        latest: '2.5.4',
        minSupported: '2.5.1',
        apkUrl: 'https://github.com/mastermind-creat/ChezaDM/releases/download/v2.5.4/app-release.apk',
        notes: 'External mirror',
        versionCode: 6,
      },
      'admin-1'
    );
    assert.equal(ext.ok, true);
    const effective = await getEffectiveAppVersion();
    assert.equal(effective.uploadedReleaseId, null);
    assert.equal(effective.sha256, null);
  });
});
