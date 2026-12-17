import { query } from '../db.js';
import { conflict, notFound } from '../errors.js';

// Поля, які дозволено змінювати; імена колонок беруться лише звідси.
const UPDATABLE = new Set([
  'title', 'description', 'start_date', 'end_date', 'budget', 'currency', 'is_public',
]);

export async function listPlans({ limit, offset }) {
  const { rows } = await query(
    `SELECT p.*, (SELECT COUNT(*)::int FROM locations l WHERE l.travel_plan_id = p.id) AS location_count
       FROM travel_plans p
      ORDER BY p.updated_at DESC, p.id
      LIMIT $1 OFFSET $2`,
    [limit, offset],
  );
  return rows;
}

export async function createPlan(d) {
  const { rows } = await query(
    `INSERT INTO travel_plans (title, description, start_date, end_date, budget, currency, is_public)
     VALUES ($1, $2, $3, $4, $5, COALESCE($6, 'USD'), COALESCE($7, FALSE))
     RETURNING *`,
    [d.title, d.description ?? null, d.start_date ?? null, d.end_date ?? null,
     d.budget ?? null, d.currency ?? null, d.is_public ?? null],
  );
  return rows[0];
}

export async function getPlanWithLocations(id) {
  const { rows } = await query(
    `SELECT p.*,
            COALESCE((SELECT json_agg(l ORDER BY l.visit_order)
                        FROM locations l WHERE l.travel_plan_id = p.id), '[]'::json) AS locations
       FROM travel_plans p WHERE p.id = $1`,
    [id],
  );
  if (!rows.length) throw notFound('Travel plan');
  return rows[0];
}

// Оптимістичне блокування: UPDATE ... WHERE id = $1 AND version = $2.
// 0 змінених рядків означає або відсутній план (404), або застарілу версію (409).
export async function updatePlan(id, data) {
  const { version, ...fields } = data;
  const keys = Object.keys(fields).filter((k) => UPDATABLE.has(k));
  const sets = keys.map((k, i) => `${k} = $${i + 3}`);
  sets.push('version = version + 1'); // updated_at оновлює тригер
  const { rows } = await query(
    `UPDATE travel_plans SET ${sets.join(', ')}
      WHERE id = $1 AND version = $2
      RETURNING *`,
    [id, version, ...keys.map((k) => fields[k])],
  );
  if (rows.length) return rows[0];

  const cur = await query('SELECT version FROM travel_plans WHERE id = $1', [id]);
  if (!cur.rows.length) throw notFound('Travel plan');
  throw conflict('travel plan', cur.rows[0].version);
}

export async function deletePlan(id) {
  const { rowCount } = await query('DELETE FROM travel_plans WHERE id = $1', [id]);
  if (!rowCount) throw notFound('Travel plan');
}
