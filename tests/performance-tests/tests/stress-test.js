/**
 * ============================================================================
 * STRESS TEST
 * ============================================================================
 *
 * МЕТА:
 * Знайти межу системи: сходами збільшувати кількість користувачів, поки не з'явиться
 * деградація (p95 > 200 мс) і відмови, а потім перевірити, чи відновиться система
 * на невеликому навантаженні. Користувачі «швидші» за реальних (THINK_SCALE=0.2),
 * інакше для виходу на межу одного вузла потрібні десятки тисяч VU.
 *
 * СЦЕНАРІЙ:
 * Реалістичні сесії користувачів із realistic-user-journey-test.js
 * (30% нові, 50% досвідчені, 20% переглядачі) з паузами між діями.
 * Один VU = один користувач, що виконує сесії одну за одною.
 *
 * ЗАПУСК:
 *   k6 run tests/stress-test.js
 *   k6 run -e PHASE_SECONDS=30 tests/stress-test.js      # інший розмір інтервалу таблиці
 *
 * Результати: reports/stress-summary.json, reports/stress-phases.csv
 * ============================================================================
 */

import realisticUserJourney from './realistic-user-journey-test.js';
import { phaseThresholds, buildSummary } from '../utils/phases.js';

// Рівні навантаження (кількість VU) через кому
const LEVELS = (__ENV.LEVELS || '250,500,750,1000,1250,1500,2000,2500').split(',').map(Number);
const RECOVERY_VUS = Number(__ENV.RECOVERY_VUS || 100);

// Кожен рівень: 30 с наростання + 90 с утримання
const rampStages = [];
LEVELS.forEach((target) => {
  rampStages.push({ duration: '30s', target });
  rampStages.push({ duration: '90s', target });
});
// Скидання навантаження і перевірка відновлення
rampStages.push({ duration: '30s', target: RECOVERY_VUS });
rampStages.push({ duration: '5m', target: RECOVERY_VUS });
rampStages.push({ duration: '30s', target: 0 });

export const stages = rampStages;

export const options = {
  scenarios: {
    stress: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages,
      gracefulRampDown: '30s',
      gracefulStop: '60s',
      exec: 'journey',
    },
  },
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
  thresholds: {
    // Пороги не зупиняють тест: мета - побачити, де вони порушуються
    http_req_duration: ['p(95)<200'],
    http_req_failed: ['rate<0.05'],
    ...phaseThresholds(stages),
  },
  userAgent: 'K6-StressTest/1.0',
};

export function journey() {
  realisticUserJourney();
}

export function handleSummary(data) {
  return buildSummary('stress', data, stages);
}
