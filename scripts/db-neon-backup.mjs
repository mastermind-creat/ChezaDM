import { existsSync, mkdirSync, statSync, unlinkSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const targetUrl = process.env.NEON_URL;
const backupDir = path.resolve(repoRoot, 'backups');

function isDirectNeon(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host.endsWith('.neon.tech') && !host.split('.')[0].endsWith('-pooler');
  } catch {
    return false;
  }
}

if (!targetUrl || !isDirectNeon(targetUrl)) {
  console.error('NEON_URL must be set to the direct Neon endpoint (pooled hosts are refused).');
  process.exit(1);
}

const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
const filename = `neon_pre_cutover_${timestamp}.dump`;
const relativePath = path.join('backups', filename);
const dumpPath = path.join(backupDir, filename);
const ignored = spawnSync('git', ['check-ignore', '-q', relativePath], {
  cwd: repoRoot,
  windowsHide: true,
});

if (ignored.status !== 0) {
  console.error('Refusing to create a database backup because its destination is not gitignored.');
  process.exit(1);
}
if (existsSync(dumpPath)) {
  console.error('Refusing to overwrite an existing Neon backup.');
  process.exit(1);
}

mkdirSync(backupDir, { recursive: true });
const dumpResult = spawnSync(
  'pg_dump',
  ['--no-owner', '--no-acl', '-Fc', '-f', dumpPath, targetUrl],
  { cwd: repoRoot, windowsHide: true, stdio: 'ignore' }
);
if (dumpResult.error || dumpResult.status !== 0) {
  if (existsSync(dumpPath)) unlinkSync(dumpPath);
  console.error(`Neon pg_dump failed${dumpResult.status === null ? '' : ` (exit ${dumpResult.status})`}.`);
  process.exit(1);
}

const size = statSync(dumpPath).size;
if (size === 0) {
  unlinkSync(dumpPath);
  console.error('Neon pg_dump completed but produced an empty backup.');
  process.exit(1);
}

const listResult = spawnSync('pg_restore', ['--list', dumpPath], {
  cwd: repoRoot,
  encoding: 'utf8',
  windowsHide: true,
  maxBuffer: 4 * 1024 * 1024,
});
if (listResult.error || listResult.status !== 0) {
  unlinkSync(dumpPath);
  console.error('Neon backup archive validation failed; the incomplete backup was removed.');
  process.exit(1);
}

const entries = listResult.stdout.split(/\r?\n/).filter((line) => /^\d+;/.test(line)).length;
console.log(`Direct Neon backup validated: ${relativePath} (${size} bytes, ${entries} archive entries).`);
