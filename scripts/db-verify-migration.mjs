import pg from 'pg';

const { Pool } = pg;
const sourceUrl = process.env.RENDER_URL;
const targetUrl = process.env.NEON_URL;

function isDirectNeon(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host.endsWith('.neon.tech') && !host.split('.')[0].endsWith('-pooler');
  } catch {
    return false;
  }
}

if (!sourceUrl || !targetUrl || isDirectNeon(sourceUrl) || !isDirectNeon(targetUrl)) {
  console.error('Both database URLs must be set, with Render as the source and direct Neon as the target.');
  process.exit(1);
}

function quoteIdentifier(identifier) {
  return `"${identifier.replaceAll('"', '""')}"`;
}

function safeErrorMessage(error, connectionString) {
  let message = String(error?.message ?? 'Unknown error');
  try {
    const parsed = new URL(connectionString);
    for (const secret of [
      connectionString,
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

async function snapshot(label, connectionString) {
  const pool = new Pool({
    connectionString,
    ssl: { rejectUnauthorized: true },
    max: 1,
    connectionTimeoutMillis: 10000,
  });
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const tableResult = await client.query(
      `SELECT table_name
       FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
       ORDER BY table_name`
    );
    const tables = new Map();
    for (const { table_name: tableName } of tableResult.rows) {
      const countResult = await client.query(
        `SELECT count(*)::text AS row_count FROM public.${quoteIdentifier(tableName)}`
      );
      const idTypeResult = await client.query(
        `SELECT data_type
         FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = $1 AND column_name = 'id'`,
        [tableName]
      );
      const idType = idTypeResult.rows[0]?.data_type;
      const hasIntegerId = ['smallint', 'integer', 'bigint'].includes(idType);
      let maxId = null;
      let sequenceValue = null;

      if (hasIntegerId) {
        const maxResult = await client.query(
          `SELECT max(${quoteIdentifier('id')})::text AS max_id
           FROM public.${quoteIdentifier(tableName)}`
        );
        maxId = maxResult.rows[0].max_id;

        const sequenceResult = await client.query(
          `SELECT sequenceNamespace.nspname AS sequence_schema,
                  sequenceClass.relname AS sequence_name
           FROM pg_class AS tableClass
           JOIN pg_namespace AS tableNamespace ON tableNamespace.oid = tableClass.relnamespace
           JOIN pg_attribute AS tableColumn
             ON tableColumn.attrelid = tableClass.oid
            AND tableColumn.attname = 'id'
            AND NOT tableColumn.attisdropped
           JOIN pg_depend AS ownership
             ON ownership.refobjid = tableClass.oid
            AND ownership.refobjsubid = tableColumn.attnum
            AND ownership.classid = 'pg_class'::regclass
            AND ownership.refclassid = 'pg_class'::regclass
            AND ownership.deptype IN ('a', 'i')
           JOIN pg_class AS sequenceClass
             ON sequenceClass.oid = ownership.objid
            AND sequenceClass.relkind = 'S'
           JOIN pg_namespace AS sequenceNamespace
             ON sequenceNamespace.oid = sequenceClass.relnamespace
           WHERE tableNamespace.nspname = 'public'
             AND tableClass.relname = $1`,
          [tableName]
        );

        if (sequenceResult.rows[0]) {
          const { sequence_schema: schema, sequence_name: name } = sequenceResult.rows[0];
          const sequence = `${quoteIdentifier(schema)}.${quoteIdentifier(name)}`;
          const valueResult = await client.query(
            `SELECT last_value::text AS last_value FROM ${sequence}`
          );
          sequenceValue = valueResult.rows[0].last_value;
        }
      }

      tables.set(tableName, {
        rowCount: BigInt(countResult.rows[0].row_count),
        hasIntegerId,
        maxId,
        sequenceValue,
      });
    }
    await client.query('COMMIT');
    console.log(`${label}: captured ${tables.size} public base table(s) in a read-only snapshot.`);
    return tables;
  } catch (error) {
    if (client) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error(`${label} read transaction rollback failed: ${safeErrorMessage(rollbackError, connectionString)}`);
      }
    }
    const code = error?.code ? ` (code ${error.code})` : '';
    throw new Error(`${label} snapshot failed${code}: ${safeErrorMessage(error, connectionString)}`);
  } finally {
    if (client) {
      client.release();
    }
    await pool.end();
  }
}

let renderTables;
let neonTables;
try {
  [renderTables, neonTables] = await Promise.all([
    snapshot('Render', sourceUrl),
    snapshot('Neon', targetUrl),
  ]);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const allTableNames = [...new Set([...renderTables.keys(), ...neonTables.keys()])].sort();
let hasMismatch = false;
console.log('Table | Render rows | Neon rows | Render max(id) | Neon max(id) | Render sequence | Neon sequence | Result');
for (const tableName of allTableNames) {
  const render = renderTables.get(tableName);
  const neon = neonTables.get(tableName);
  const matches = Boolean(render && neon)
    && render.rowCount === neon.rowCount
    && render.hasIntegerId === neon.hasIntegerId
    && (!render.hasIntegerId
      || (render.maxId === neon.maxId && render.sequenceValue === neon.sequenceValue));
  hasMismatch ||= !matches;

  const cell = (value) => value === undefined ? 'MISSING' : value === null ? '-' : String(value);
  console.log([
    tableName,
    cell(render?.rowCount),
    cell(neon?.rowCount),
    cell(render?.maxId),
    cell(neon?.maxId),
    cell(render?.sequenceValue),
    cell(neon?.sequenceValue),
    matches ? 'PASS' : 'FAIL',
  ].join(' | '));
}

console.log(hasMismatch ? 'MISMATCH' : 'MATCH');
if (hasMismatch) {
  process.exitCode = 1;
}
