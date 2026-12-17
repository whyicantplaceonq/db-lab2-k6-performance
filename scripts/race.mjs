// Перевірка гонок (проблеми 1-3 із завдання) проти запущеного API.
// Використання: node scripts/race.mjs [http://127.0.0.1:4567]
const HOST = process.argv[2] || process.env.HOST || 'http://127.0.0.1:4567';
let failed = 0;

async function call(method, path, body) {
  const res = await fetch(HOST + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

function check(name, ok, detail = '') {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
}

const count = (arr, f) => arr.filter(f).length;

async function newPlan(extra = {}) {
  const r = await call('POST', '/api/travel-plans', { title: 'Європа', budget: 2000, ...extra });
  return r.body;
}

// --- Проблема 1: одночасне оновлення плану ---
async function problem1() {
  console.log('\n# Проблема 1: Concurrent Plan Updates');
  const plan = await newPlan();
  const a = await call('PUT', `/api/travel-plans/${plan.id}`, { budget: 2500, version: plan.version });
  const b = await call('PUT', `/api/travel-plans/${plan.id}`, { title: 'Супер Європа', version: plan.version });
  check('User A (budget) -> 200, version 2', a.status === 200 && a.body.version === 2);
  check('User B зі старою version -> 409', b.status === 409 && b.body.current_version === 2);
  const now = (await call('GET', `/api/travel-plans/${plan.id}`)).body;
  check('бюджет A не втрачено', now.budget === 2500 && now.title === 'Європа');

  const N = 50;
  const p2 = await newPlan();
  const rs = await Promise.all(
    Array.from({ length: N }, (_, i) =>
      call('PUT', `/api/travel-plans/${p2.id}`, { title: `Клієнт ${i}`, version: p2.version }),
    ),
  );
  const ok = count(rs, (r) => r.status === 200);
  const conf = count(rs, (r) => r.status === 409);
  const fin = (await call('GET', `/api/travel-plans/${p2.id}`)).body;
  check(`${N} одночасних PUT з однією version: рівно 1 успіх`, ok === 1 && conf === N - 1, `200=${ok}, 409=${conf}`);
  check('version зросла рівно на 1', fin.version === 2, `version=${fin.version}`);
}

// --- Проблема 2: одночасне додавання локацій ---
async function problem2() {
  console.log('\n# Проблема 2: Sequential Location Addition');
  const plan = await newPlan({ title: 'Порядок' });
  await call('POST', `/api/travel-plans/${plan.id}/locations`, { name: 'Paris' });
  await call('POST', `/api/travel-plans/${plan.id}/locations`, { name: 'Rome' });
  const [m, b] = await Promise.all([
    call('POST', `/api/travel-plans/${plan.id}/locations`, { name: 'Madrid' }),
    call('POST', `/api/travel-plans/${plan.id}/locations`, { name: 'Barcelona' }),
  ]);
  check('Madrid і Barcelona -> 201', m.status === 201 && b.status === 201);
  check('порядки різні та дорівнюють {3,4}',
    new Set([m.body.visit_order, b.body.visit_order]).size === 2 &&
    [m.body.visit_order, b.body.visit_order].sort().join() === '3,4',
    `Madrid=${m.body.visit_order}, Barcelona=${b.body.visit_order}`);

  const N = 100;
  const rs = await Promise.all(
    Array.from({ length: N }, (_, i) => call('POST', `/api/travel-plans/${plan.id}/locations`, { name: `L${i}` })),
  );
  const orders = (await call('GET', `/api/travel-plans/${plan.id}`)).body.locations.map((l) => l.visit_order);
  check(`${N} одночасних POST -> усі 201`, count(rs, (r) => r.status === 201) === N,
    `статуси: ${[...new Set(rs.map((r) => r.status))].join(',')}`);
  check('visit_order унікальні та без пропусків', new Set(orders).size === orders.length &&
    orders.every((o, i) => o === i + 1), `всього ${orders.length}, max=${Math.max(...orders)}`);
}

// --- Зміна порядку одночасно з додаванням ---
async function reorder() {
  console.log('\n# Зміна visit_order під навантаженням');
  const plan = await newPlan({ title: 'Reorder' });
  const locs0 = [];
  for (const n of ['A', 'B', 'C', 'D']) {
    locs0.push((await call('POST', `/api/travel-plans/${plan.id}/locations`, { name: n })).body);
  }
  const v = (l) => ('version' in l ? { version: l.version } : {});
  const rs = await Promise.all([
    call('PUT', `/api/locations/${locs0[3].id}`, { visit_order: 1, ...v(locs0[3]) }),
    call('PUT', `/api/locations/${locs0[2].id}`, { visit_order: 1, ...v(locs0[2]) }),
    call('PUT', `/api/locations/${locs0[1].id}`, { visit_order: 1, ...v(locs0[1]) }),
    call('POST', `/api/travel-plans/${plan.id}/locations`, { name: 'E' }),
  ]);
  const locs = (await call('GET', `/api/travel-plans/${plan.id}`)).body.locations;
  const orders = locs.map((l) => l.visit_order);
  check('усі запити успішні', rs.every((r) => r.status === 200 || r.status === 201),
    `статуси: ${rs.map((r) => r.status).join(',')}`);
  check('порядки унікальні', new Set(orders).size === orders.length, `порядок: ${orders.join(',')}`);
}

// --- Проблема 3: одночасне оновлення однієї локації ---
async function problem3() {
  console.log('\n# Проблема 3: Concurrent Location Updates');
  const plan = await newPlan({ title: 'Локація' });
  const loc = (await call('POST', `/api/travel-plans/${plan.id}/locations`,
    { name: 'Louvre', budget: 50, notes: 'Book tickets' })).body;
  const versioned = 'version' in loc;
  console.log(`  (локація має поле version: ${versioned})`);

  // обидва клієнти прочитали локацію і надсилають її ЦІЛКОМ зі своєю зміною
  const full = (l, patch) => ({ name: l.name, address: l.address, budget: l.budget, notes: l.notes,
    ...(versioned ? { version: l.version } : {}), ...patch });
  const [a, b] = await Promise.all([
    call('PUT', `/api/locations/${loc.id}`, full(loc, { budget: 75 })),
    call('PUT', `/api/locations/${loc.id}`, full(loc, { notes: 'Tickets booked!' })),
  ]);
  const now = (await call('GET', `/api/travel-plans/${plan.id}`)).body.locations[0];
  const bothApplied = now.budget === 75 && now.notes === 'Tickets booked!';
  console.log(`  A=${a.status}, B=${b.status}, підсумок: budget=${now.budget}, notes="${now.notes}"`);
  if (versioned) {
    check('рівно один із двох PUT отримав 409 (а не мовчки перезаписав)',
      [a.status, b.status].sort().join() === '200,409');
    const loser = a.status === 409 ? a : b;
    check('409 містить current_version', loser.body.current_version === 2);
    // програвший перечитує локацію і повторює свою зміну вже з актуальною версією
    const fresh = (await call('GET', `/api/travel-plans/${plan.id}`)).body.locations[0];
    const patch = a.status === 409 ? { budget: 75 } : { notes: 'Tickets booked!' };
    const retry = await call('PUT', `/api/locations/${loc.id}`, full(fresh, patch));
    const merged = (await call('GET', `/api/travel-plans/${plan.id}`)).body.locations[0];
    check('повтор з новою version -> 200, обидві зміни збережено',
      retry.status === 200 && merged.budget === 75 && merged.notes === 'Tickets booked!' && merged.version === 3,
      `budget=${merged.budget}, notes="${merged.notes}", version=${merged.version}`);
  } else {
    check('обидві зміни збережено (БЕЗ версій цього не гарантовано)', bothApplied,
      bothApplied ? '' : 'одна зміна втрачена — lost update');
  }

  const N = 40;
  const l2 = (await call('POST', `/api/travel-plans/${plan.id}/locations`, { name: 'Race', budget: 1 })).body;
  const rs = await Promise.all(Array.from({ length: N }, (_, i) =>
    call('PUT', `/api/locations/${l2.id}`, { budget: i + 2, ...(versioned ? { version: l2.version } : {}) })));
  const ok = count(rs, (r) => r.status === 200);
  if (versioned) check(`${N} одночасних PUT з однією version: рівно 1 успіх`, ok === 1, `200=${ok}, 409=${count(rs, (r) => r.status === 409)}`);
  else check(`${N} одночасних PUT без версії завершились без помилок (last-write-wins)`, ok === N);
}

async function main() {
  const h = await call('GET', '/health');
  if (h.status !== 200) { console.error('API недоступний:', h.status); process.exit(2); }
  await problem1();
  await problem2();
  await reorder();
  await problem3();
  console.log(failed ? `\nПровалено перевірок: ${failed}` : '\nУсі перевірки пройдені');
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(2); });
