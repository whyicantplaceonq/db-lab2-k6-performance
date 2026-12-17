/**
 * Фази тесту
 * ----------
 * Тест ділиться на однакові інтервали (PHASE_SECONDS, за замовчуванням 60 с).
 * Кожен запит отримує тег phase=<номер інтервалу>, а для кожного номера задано
 * «порожній» поріг, завдяки чому k6 зберігає окремі sub-metrics. У handleSummary
 * з них будується таблиця «інтервал → кількість VU → p50/p95/p99 → помилки».
 * Це дозволяє бачити, при якому навантаженні почалась деградація, не вмикаючи
 * потокового експорту всіх точок (він займає гігабайти).
 */
import exec from 'k6/execution';
import { textSummary } from './k6-summary.js';

export const PHASE_SECONDS = Number(__ENV.PHASE_SECONDS || 60);

/** Номер поточного інтервалу тесту (рядок), для тегу phase. */
export function phaseTag() {
  try {
    return String(Math.floor(exec.instance.currentTestRunDuration / 1000 / PHASE_SECONDS));
  } catch (e) {
    return 'setup';
  }
}

/** Кількість VU за планом у момент t секунд для ramping-vus зі stages. */
export function plannedVUs(stages, startVUs, t) {
  let from = startVUs;
  let elapsed = 0;
  for (const s of stages) {
    const d = parseDuration(s.duration);
    if (t <= elapsed + d) return Math.round(from + (s.target - from) * ((t - elapsed) / d));
    elapsed += d;
    from = s.target;
  }
  return from;
}

export function parseDuration(str) {
  const m = /^(\d+)(s|m|h)$/.exec(str);
  const n = Number(m[1]);
  return m[2] === 's' ? n : m[2] === 'm' ? n * 60 : n * 3600;
}

export function totalSeconds(stages) {
  return stages.reduce((sum, s) => sum + parseDuration(s.duration), 0);
}

/** Пороги-«лічильники»: завжди виконуються, потрібні лише щоб k6 зберіг sub-metrics. */
export function phaseThresholds(stages) {
  const n = Math.ceil(totalSeconds(stages) / PHASE_SECONDS) + 1;
  const t = {};
  for (let i = 0; i < n; i++) {
    t[`http_req_duration{phase:${i}}`] = ['max>=0'];
    t[`http_req_failed{phase:${i}}`] = ['rate>=0'];
    t[`http_reqs{phase:${i}}`] = ['count>=0'];
  }
  return t;
}

function row(data, i, stages, startVUs) {
  const d = data.metrics[`http_req_duration{phase:${i}}`];
  if (!d) return null;
  const f = data.metrics[`http_req_failed{phase:${i}}`];
  const r = data.metrics[`http_reqs{phase:${i}}`];
  const v = d.values;
  const mid = (i + 0.5) * PHASE_SECONDS;
  return {
    phase: i,
    from_s: i * PHASE_SECONDS,
    vus_plan: plannedVUs(stages, startVUs, mid),
    requests: r ? r.values.count : 0,
    rps: r ? Math.round((r.values.count / PHASE_SECONDS) * 10) / 10 : 0,
    avg: v.avg, p50: v.med, p90: v['p(90)'], p95: v['p(95)'], p99: v['p(99)'], max: v.max,
    fail_rate: f ? f.values.rate : 0,
  };
}

/** Повертає масив рядків таблиці по фазах. */
export function phaseRows(data, stages, startVUs = 0) {
  const rows = [];
  for (let i = 0; i < 10000; i++) {
    const r = row(data, i, stages, startVUs);
    if (!r) break;
    rows.push(r);
  }
  return rows;
}

function f1(x) {
  return typeof x === 'number' ? x.toFixed(1) : '-';
}

export function phaseTable(rows) {
  const head = 'phase  from_s   VUs   reqs     rps    avg    p50    p95    p99    max  fail%';
  const lines = rows.map((r) =>
    [String(r.phase).padStart(5), String(r.from_s).padStart(7), String(r.vus_plan).padStart(5),
      String(r.requests).padStart(6), f1(r.rps).padStart(7), f1(r.avg).padStart(6), f1(r.p50).padStart(6),
      f1(r.p95).padStart(6), f1(r.p99).padStart(6), f1(r.max).padStart(6),
      (r.fail_rate * 100).toFixed(2).padStart(6)].join(' '));
  return `\n  Per-phase (${PHASE_SECONDS}s), latency in ms\n  ${head}\n  ` + lines.join('\n  ') + '\n';
}

/**
 * Готує результат handleSummary: стандартний текстовий звіт k6 без sub-metrics,
 * таблицю по фазах, JSON і CSV у каталозі results/.
 */
export function buildSummary(name, data, stages, startVUs = 0) {
  const rows = phaseRows(data, stages, startVUs);
  const metrics = {};
  for (const k of Object.keys(data.metrics)) {
    if (k.indexOf('{phase:') === -1) metrics[k] = data.metrics[k];
  }
  const clean = Object.assign({}, data, { metrics });
  const csv = ['phase,from_s,vus_plan,requests,rps,avg,p50,p90,p95,p99,max,fail_rate']
    .concat(rows.map((r) => [r.phase, r.from_s, r.vus_plan, r.requests, r.rps, r.avg, r.p50, r.p90, r.p95, r.p99, r.max, r.fail_rate].join(',')))
    .join('\n');
  const out = {};
  out.stdout = textSummary(clean, { indent: ' ', enableColors: false }) + phaseTable(rows);
  out[`reports/${name}-summary.json`] = JSON.stringify({ metrics, phases: rows, state: data.state }, null, 2);
  out[`reports/${name}-phases.csv`] = csv;
  return out;
}
