import { query, withTx } from '../db.js';
import { notFound } from '../errors.js';

const LOCATION_COLS = new Set([
  'name', 'address', 'latitude', 'longitude', 'arrival_date', 'departure_date', 'budget', 'notes',
]);

// Серіалізує зміни порядку в межах одного плану: два клієнти, що одночасно
// додають локацію, не можуть обчислити однаковий MAX(visit_order) + 1.
const lockPlan = (client, planId) =>
  client.query('SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))', [planId]);

export async function addLocation(planId, d) {
  return withTx(async (client) => {
    await lockPlan(client, planId);
    const plan = await client.query('SELECT 1 FROM travel_plans WHERE id = $1', [planId]);
    if (!plan.rows.length) throw notFound('Travel plan');
    // visit_order не передаємо — його призначає тригер auto_assign_location_order
    const { rows } = await client.query(
      `INSERT INTO locations
         (travel_plan_id, name, address, latitude, longitude, arrival_date, departure_date, budget, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING *`,
      [planId, d.name, d.address ?? null, d.latitude ?? null, d.longitude ?? null,
       d.arrival_date ?? null, d.departure_date ?? null, d.budget ?? null, d.notes ?? null],
    );
    return rows[0];
  });
}

export async function updateLocation(id, data) {
  const { visit_order: newOrder, ...fields } = data;
  const keys = Object.keys(fields).filter((k) => LOCATION_COLS.has(k));

  return withTx(async (client) => {
    const found = await client.query('SELECT travel_plan_id FROM locations WHERE id = $1', [id]);
    if (!found.rows.length) throw notFound('Location');
    const planId = found.rows[0].travel_plan_id;

    if (newOrder !== undefined) {
      await lockPlan(client, planId);
      // відкладена перевірка UNIQUE дозволяє зсунути сусідів в одному UPDATE
      await client.query('SET CONSTRAINTS unique_plan_order DEFERRED');
      const cur = await client.query('SELECT visit_order FROM locations WHERE id = $1 FOR UPDATE', [id]);
      if (!cur.rows.length) throw notFound('Location'); // видалено, поки чекали на блокування
      if (cur.rows[0].visit_order !== newOrder) {
        await client.query(
          `UPDATE locations SET visit_order = visit_order + 1
            WHERE travel_plan_id = $1 AND id <> $2 AND visit_order >= $3`,
          [planId, id, newOrder],
        );
      }
    }

    const sets = keys.map((k, i) => `${k} = $${i + 2}`);
    const params = [id, ...keys.map((k) => fields[k])];
    if (newOrder !== undefined) {
      params.push(newOrder);
      sets.push(`visit_order = $${params.length}`);
    }
    if (!sets.length) {
      const { rows } = await client.query('SELECT * FROM locations WHERE id = $1', [id]);
      return rows[0];
    }
    const { rows } = await client.query(
      `UPDATE locations SET ${sets.join(', ')} WHERE id = $1 RETURNING *`,
      params,
    );
    if (!rows.length) throw notFound('Location');
    return rows[0];
  });
}

export async function deleteLocation(id) {
  const { rowCount } = await query('DELETE FROM locations WHERE id = $1', [id]);
  if (!rowCount) throw notFound('Location');
}
