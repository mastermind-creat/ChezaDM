import { existsSync, mkdirSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const sourceUrl = process.env.RENDER_URL;
const targetUrl = process.env.NEON_URL;
const backupDir = path.join(repoRoot, 'backups');
const dumpPath = path.join(backupDir, 'chezadm_dry.dump');

function isDirectNeon(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host.endsWith('.neon.tech') && !host.split('.')[0].endsWith('-pooler');
  } catch {
    return false;
  }
}

if (!sourceUrl || !targetUrl) {
  console.error('Both RENDER_URL and NEON_URL must be set.');
  process.exit(1);
}
if (isDirectNeon(sourceUrl) || !isDirectNeon(targetUrl)) {
  console.error('Host safety check failed: source must not be Neon and target must be a direct Neon host.');
  process.exit(1);
}

const ignored = spawnSync('git', ['check-ignore', '-q', 'backups/chezadm_dry.dump'], {
  cwd: repoRoot,
  windowsHide: true,
});
if (ignored.status !== 0) {
  console.error('Refusing to create a database dump because backups/chezadm_dry.dump is not gitignored.');
  process.exit(1);
}
if (existsSync(dumpPath)) {
  console.error('Refusing to overwrite existing backups/chezadm_dry.dump.');
  process.exit(1);
}

mkdirSync(backupDir, { recursive: true });
const result = spawnSync(
  'pg_dump',
  ['--no-owner', '--no-acl', '-Fc', '-f', dumpPath, sourceUrl],
  { cwd: repoRoot, encoding: 'utf8', windowsHide: true, maxBuffer: 1024 * 1024 }
);
if (result.error || result.status !== 0) {
  console.error(`pg_dump failed${result.status === null ? '' : ` (exit ${result.status})`}; details are suppressed to protect connection information.`);
  process.exit(1);
}

const size = statSync(dumpPath).size;
if (size === 0) {
  console.error('pg_dump completed but produced an empty dump file.');
  process.exit(1);
}
console.log(`Read-only Render dump created at backups/chezadm_dry.dump (${size} bytes).`);
