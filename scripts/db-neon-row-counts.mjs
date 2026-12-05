import pg from 'pg';

const { Pool } = pg;
const targetUrl = process.env.NEON_URL;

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

const pool = new Pool({
  connectionString: targetUrl,
  ssl: { rejectUnauthorized: true },
  max: 1,
  connectionTimeoutMillis: 10000,
});

function quoteIdentifier(identifier) {
  return `"${identifier.replaceAll('"', '""')}"`;
}

function safeErrorMessage(error) {
  let message = String(error?.message ?? 'Unknown error');
  try {
    const parsed = new URL(targetUrl);
    for (const secret of [
      targetUrl,
      parsed.hostname,
      decodeURIComponent(parsed.username),
      decodeURIComponent(parsed.password),
      decodeURIComponent(parsed.pathname.slice(1)),
    ].filter(Boolean)) {
      message = message.replaceAll(secret, '[redacted]');
    }
  } catch {
    return 'Connection details suppressed.';
  }
  return message;
}

try {
  const client = await pool.connect();
  try {
    await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const tableResult = await client.query(
      `SELECT table_name
       FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
       ORDER BY table_name`
    );
    const counts = [];
    for (const { table_name: tableName } of tableResult.rows) {
      const result = await client.query(
        `SELECT count(*)::text AS row_count FROM public.${quoteIdentifier(tableName)}`
      );
      counts.push({ tableName, rowCount: BigInt(result.rows[0].row_count) });
    }
    await client.query('COMMIT');

    console.log('Neon public table row counts:');
    for (const { tableName, rowCount } of counts) {
      console.log(`${tableName}: ${rowCount}`);
    }
    console.log(`Tables with data: ${counts.filter(({ rowCount }) => rowCount > 0n).length} of ${counts.length}`);
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      console.error(`Neon read transaction rollback failed: ${safeErrorMessage(rollbackError)}`);
    }
    const code = error?.code ? ` (code ${error.code})` : '';
    console.error(`Neon row-count query failed${code}: ${safeErrorMessage(error)}`);
    process.exitCode = 1;
  } finally {
    client.release();
  }
} catch (error) {
  const code = error?.code ? ` (code ${error.code})` : '';
  console.error(`Neon connection failed${code}: ${safeErrorMessage(error)}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
