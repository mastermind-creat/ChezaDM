import { existsSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const sourceUrl = process.env.RENDER_URL;
const targetUrl = process.env.NEON_URL;
const requestedDump = process.argv[2];
const backupDir = path.resolve(repoRoot, 'backups');

function hostname(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

const sourceHost = hostname(sourceUrl || '');
const targetHost = hostname(targetUrl || '');
const targetIsDirectNeon = targetHost.endsWith('.neon.tech') && !targetHost.split('.')[0].endsWith('-pooler');
if (!sourceUrl || !targetUrl || !requestedDump) {
  console.error('RENDER_URL, NEON_URL, and a dump path are required.');
  process.exit(1);
}
if (sourceHost.endsWith('.neon.tech') || !targetIsDirectNeon) {
  console.error('Restore blocked: source must not be Neon and target must be a direct Neon host (pooled hosts are refused).');
  process.exit(1);
}

const dumpPath = path.resolve(repoRoot, requestedDump);
if (!dumpPath.startsWith(`${backupDir}${path.sep}`) || !existsSync(dumpPath) || !statSync(dumpPath).isFile()) {
  console.error('Restore blocked: dump must be an existing file inside backups/.');
  process.exit(1);
}

function sanitizeOutput(output) {
  let text = String(output ?? '');
  for (const connectionString of [sourceUrl, targetUrl]) {
    try {
      const parsed = new URL(connectionString);
      const values = [
        connectionString,
        parsed.hostname,
        decodeURIComponent(parsed.username),
        decodeURIComponent(parsed.password),
        decodeURIComponent(parsed.pathname.slice(1)),
      ];
      for (const value of values.filter(Boolean)) {
        text = text.replaceAll(value, '[redacted]');
      }
    } catch {
      return 'Connection details suppressed.';
    }
  }
  return text.trim();
}

const result = spawnSync(
  'pg_restore',
  ['--no-owner', '--no-acl', '--clean', '--if-exists', '-d', targetUrl, dumpPath],
  { cwd: repoRoot, encoding: 'utf8', windowsHide: true, maxBuffer: 4 * 1024 * 1024 }
);
if (result.error || result.status !== 0) {
  console.error(`pg_restore failed${result.status === null ? '' : ` (exit ${result.status})`}.`);
  const details = sanitizeOutput(result.stderr);
  if (details) {
    console.error(details);
  }
  process.exit(1);
}
console.log('Restore completed through db-guard; Render was not a restore target.');
const notices = sanitizeOutput(result.stderr);
if (notices) {
  console.log('pg_restore output:');
  console.log(notices);
}
