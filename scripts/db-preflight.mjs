import { spawnSync } from 'node:child_process';
import pg from 'pg';

const { Pool } = pg;
const sourceUrl = process.env.RENDER_URL;
const targetUrl = process.env.NEON_URL;

if (!sourceUrl || !targetUrl) {
  console.error(`Missing required environment variable(s):${sourceUrl ? '' : ' RENDER_URL'}${targetUrl ? '' : ' NEON_URL'}`);
  process.exit(1);
}

function isDirectNeon(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host.endsWith('.neon.tech') && !host.split('.')[0].endsWith('-pooler');
  } catch {
    return false;
  }
}

if (isDirectNeon(sourceUrl) || !isDirectNeon(targetUrl)) {
  console.error('Host safety check failed: source must not be Neon and target must be a direct Neon host.');
  process.exit(1);
}

function getToolVersion(command) {
  const result = spawnSync(command, ['--version'], { encoding: 'utf8', windowsHide: true });
  if (result.error || result.status !== 0) {
    console.error(`${command} is unavailable or failed to report its version.`);
    process.exit(1);
  }
  const output = `${result.stdout}${result.stderr}`.trim();
  const match = output.match(/(?:\s|^)(\d+)(?:\.\d+)?/);
  if (!match) {
    console.error(`${command} returned an unrecognized version.`);
    process.exit(1);
  }
  return { output, major: Number(match[1]) };
}

async function getServerInfo(label, connectionString) {
  const pool = new Pool({
    connectionString,
    ssl: { rejectUnauthorized: true },
    max: 1,
    connectionTimeoutMillis: 10000,
  });
  try {
    const versionResult = await pool.query(
      `SELECT current_setting('server_version') AS server_version,
              current_setting('server_version_num')::integer AS server_version_num`
    );
    const serverVersionNum = versionResult.rows[0].server_version_num;
    const major = Math.floor(serverVersionNum / 10000);
    console.log(`${label} server: PostgreSQL ${versionResult.rows[0].server_version} (major ${major})`);

    if (label === 'Neon') {
      const tables = await pool.query(
        `SELECT table_name
         FROM information_schema.tables
         WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
         ORDER BY table_name`
      );
      console.log(`Neon public base tables (${tables.rowCount}): ${tables.rows.map(({ table_name }) => table_name).join(', ') || '(none)'}`);
    }

    return major;
  } catch (error) {
    const code = error?.code ? ` (code ${error.code})` : '';
    let message = String(error?.message ?? 'Unknown error');
    let hostname = '';
    let username = '';
    let password = '';
    try {
      const parsed = new URL(connectionString);
      hostname = parsed.hostname;
      username = decodeURIComponent(parsed.username);
      password = decodeURIComponent(parsed.password);
    } catch {
      message = 'Connection string could not be parsed.';
    }
    for (const secret of [connectionString, hostname, username, password].filter(Boolean)) {
      message = message.replaceAll(secret, '[redacted]');
    }
    console.error(`${label} connection or metadata query failed${code}: ${message}`);
    process.exitCode = 1;
    return null;
  } finally {
    await pool.end();
  }
}

const dumpTool = getToolVersion('pg_dump');
const restoreTool = getToolVersion('pg_restore');
console.log(`pg_dump: ${dumpTool.output}`);
console.log(`pg_restore: ${restoreTool.output}`);

const renderMajor = await getServerInfo('Render', sourceUrl);
const neonMajor = await getServerInfo('Neon', targetUrl);
if (renderMajor === null || neonMajor === null) {
  process.exit(1);
}

const serverMajors = [
  ['Render', renderMajor],
  ['Neon', neonMajor],
];
let compatible = true;
for (const [label, major] of serverMajors) {
  for (const [tool, version] of [['pg_dump', dumpTool], ['pg_restore', restoreTool]]) {
    const ok = version.major >= major;
    console.log(`${tool} ${version.major} vs ${label} ${major}: ${ok ? 'OK' : 'TOO OLD'}`);
    compatible &&= ok;
  }
}

if (!compatible) {
  console.error('Preflight failed: install PostgreSQL client tools at least as new as the newer server, then rerun.');
  process.exit(1);
}

console.log('Step 0 preflight: PASS');
