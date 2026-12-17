// Демонстрація: тригер MAX(visit_order) + 1 без блокування НЕ захищає від гонки.
// Напряму до PostgreSQL, повз API. Використання: node scripts/trigger-race.mjs [clients]
import pg from 'pg';

const url = process.env.DATABASE_URL || 'postgres://traveler:traveler@127.0.0.1:5433/traveler';
const N = Number(process.argv[2] || 30);
const pool = new pg.Pool({ connectionString: url, max: N });

const plan = (await pool.query("INSERT INTO travel_plans (title) VALUES ('trigger race') RETURNING id")).rows[0].id;

async function insert(i, locked) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    if (locked) await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))', [plan]);
    await c.query('INSERT INTO locations (travel_plan_id, name) VALUES ($1, $2)', [plan, `L${i}`]);
    await c.query('COMMIT');
    return 'ok';
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    return e.code;
  } finally {
    c.release();
  }
}

for (const locked of [false, true]) {
  await pool.query('DELETE FROM locations WHERE travel_plan_id = $1', [plan]);
  const res = await Promise.all(Array.from({ length: N }, (_, i) => insert(i, locked)));
  const tally = {};
  for (const r of res) tally[r] = (tally[r] || 0) + 1;
  const rows = (await pool.query('SELECT COUNT(*)::int n, COUNT(DISTINCT visit_order)::int d FROM locations WHERE travel_plan_id = $1', [plan])).rows[0];
  console.log(`${locked ? 'З advisory lock ' : 'Без блокування '} ${N} паралельних INSERT: ${JSON.stringify(tally)}; збережено ${rows.n}, унікальних visit_order ${rows.d}`);
}
await pool.query('DELETE FROM travel_plans WHERE id = $1', [plan]);
await pool.end();
