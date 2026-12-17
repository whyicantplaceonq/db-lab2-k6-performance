import pg from 'pg';
import { config } from './config.js';

// NUMERIC приходить з драйвера рядком, DATE — як локальний Date.
// Для API потрібні числа та рядки виду YYYY-MM-DD.
pg.types.setTypeParser(1700, (v) => parseFloat(v));
pg.types.setTypeParser(1082, (v) => v);

export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  max: config.poolMax,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

pool.on('error', (err) => console.error('pg pool error:', err.message));

export const query = (text, params) => pool.query(text, params);

// Виконує fn у транзакції READ COMMITTED; помилка — ROLLBACK, інакше COMMIT.
export async function withTx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
