import { pool } from '../config/database';

/**
 * Execute a read-only SQL query with security layers.
 */
export async function secureQuery(userId: string, sql: string): Promise<any[]> {
  let trimmed = sql.trim();

  // Remove trailing semicolons to prevent multi-statement execution
  trimmed = trimmed.replace(/;+\s*$/, '');

  // Only SELECT or WITH...SELECT allowed
  if (!/^(SELECT|WITH)\b/i.test(trimmed)) {
    throw new Error('Only SELECT queries are allowed.');
  }

  // Block dangerous keywords
  const blocked = /\b(DROP|DELETE|UPDATE|INSERT|ALTER|CREATE|TRUNCATE|GRANT|REVOKE|EXECUTE|COPY|DO|CALL|SET|LOAD|IMPORT|LISTEN|NOTIFY|PREPARE|DEALLOCATE|EXPLAIN)\b/i;
  if (blocked.test(trimmed)) {
    throw new Error('Query contains forbidden keywords.');
  }

  // Block SELECT INTO (creates tables)
  if (/\bINTO\s+\w/i.test(trimmed)) {
    throw new Error('SELECT INTO is not allowed.');
  }

  // Block system tables
  if (/\b(information_schema|pg_catalog|pg_tables|pg_class|pg_namespace|pg_stat|pg_roles|pg_read_file|pg_ls_dir)\b/i.test(trimmed)) {
    throw new Error('System table queries are not allowed.');
  }

  // Block semicolons in the middle (multi-statement)
  if (trimmed.includes(';')) {
    throw new Error('Multiple statements are not allowed.');
  }

  // Add LIMIT if not present
  if (!/\bLIMIT\b/i.test(trimmed)) {
    trimmed = `${trimmed} LIMIT 50`;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN READ ONLY');
    await client.query("SET LOCAL statement_timeout = '15s'");

    const result = await client.query(trimmed);
    await client.query('COMMIT');
    return result.rows;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
