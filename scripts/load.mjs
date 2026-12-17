// Навантажувальний тест: node scripts/load.mjs [users] [seconds] [thinkMs] [host]
// Кожен віртуальний користувач у циклі виконує змішаний сценарій із паузою «на подумати».
const USERS = Number(process.argv[2] || 1000);
const SECONDS = Number(process.argv[3] || 30);
const THINK = Number(process.argv[4] || 500);
const HOST = process.argv[5] || process.env.HOST || 'http://127.0.0.1:4567';

const lat = [];
const statuses = new Map();
let stop = false;

async function call(method, path, body) {
  const t0 = performance.now();
  let status = 0;
  let data = null;
  try {
    const res = await fetch(HOST + path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    status = res.status;
    const text = await res.text();
    data = text ? JSON.parse(text) : null;
  } catch {
    status = -1;
  }
  lat.push(performance.now() - t0);
  const key = `${method} ${status}`;
  statuses.set(key, (statuses.get(key) || 0) + 1);
  return { status, data };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const think = () => sleep(THINK * (0.5 + Math.random()));

async function user(id) {
  await sleep(Math.random() * 2000); // розтягуємо старт, щоб не було одного стрибка
  const plan = (await call('POST', '/api/travel-plans', { title: `Load ${id}`, budget: 1000 })).data;
  if (!plan) return;
  let version = plan.version;
  const locs = [];
  while (!stop) {
    const r = Math.random();
    if (r < 0.50) {
      await call('GET', `/api/travel-plans/${plan.id}`);
    } else if (r < 0.60) {
      await call('GET', '/api/travel-plans?limit=20');
    } else if (r < 0.75) {
      const l = await call('POST', `/api/travel-plans/${plan.id}/locations`, { name: `Place ${locs.length}`, budget: 10 });
      if (l.data) locs.push(l.data.id);
    } else if (r < 0.90) {
      const u = await call('PUT', `/api/travel-plans/${plan.id}`, { budget: Math.floor(Math.random() * 5000), version });
      if (u.status === 200) version = u.data.version;
      else if (u.status === 409) version = u.data.current_version;
    } else if (locs.length) {
      await call('PUT', `/api/locations/${locs[Math.floor(Math.random() * locs.length)]}`, { notes: 'edited' });
    }
    await think();
  }
  await call('DELETE', `/api/travel-plans/${plan.id}`);
}

const q = (a, p) => a[Math.min(a.length - 1, Math.floor(a.length * p))];

const started = Date.now();
const users = Array.from({ length: USERS }, (_, i) => user(i));
setTimeout(() => { stop = true; }, SECONDS * 1000);
await Promise.all(users);
const secs = (Date.now() - started) / 1000;
lat.sort((a, b) => a - b);
const errors5xx = [...statuses].filter(([k]) => /\s(5\d\d|-1)$/.test(k)).reduce((s, [, v]) => s + v, 0);
console.log(`users=${USERS} duration=${secs.toFixed(1)}s think≈${THINK}ms host=${HOST}`);
console.log(`requests=${lat.length} throughput=${(lat.length / secs).toFixed(0)} req/s`);
console.log(`latency ms: p50=${q(lat, 0.5).toFixed(1)} p95=${q(lat, 0.95).toFixed(1)} p99=${q(lat, 0.99).toFixed(1)} max=${lat[lat.length - 1].toFixed(1)}`);
console.log('statuses:', [...statuses].sort().map(([k, v]) => `${k}=${v}`).join('  '));
console.log(`5xx/network errors: ${errors5xx}`);
const ok = q(lat, 0.95) < 200 && errors5xx === 0;
console.log(ok ? 'RESULT: p95 < 200 ms, помилок немає' : 'RESULT: вимоги NFR не виконано');
process.exit(ok ? 0 : 1);
