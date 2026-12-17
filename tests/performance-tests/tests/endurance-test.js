/**
 * ============================================================================
 * ENDURANCE (SOAK) TEST
 * ============================================================================
 *
 * МЕТА:
 * Перевірити стабільність під тривалим помірним навантаженням: чи не зростає
 * час відповіді, чи немає витоків пам'яті та деградації. Тривалість утримання -
 * 30 хвилин (у реальності - години й доби).
 *
 * СЦЕНАРІЙ:
 * Реалістичні сесії користувачів із realistic-user-journey-test.js
 * (30% нові, 50% досвідчені, 20% переглядачі) з паузами між діями.
 * Один VU = один користувач, що виконує сесії одну за одною.
 *
 * ЗАПУСК:
 *   k6 run tests/endurance-test.js
 *   k6 run -e PHASE_SECONDS=30 tests/endurance-test.js      # інший розмір інтервалу таблиці
 *
 * Результати: reports/endurance-summary.json, reports/endurance-phases.csv
 * ============================================================================
 */

import realisticUserJourney from './realistic-user-journey-test.js';
import { phaseThresholds, buildSummary } from '../utils/phases.js';

const USERS = Number(__ENV.USERS || 1000);

export const stages = [
  { duration: '5m', target: USERS },    // Наростання
  { duration: '30m', target: USERS },   // Тривале навантаження
  { duration: '2m', target: 0 },        // Зниження
];

export const options = {
  scenarios: {
    endurance: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages,
      gracefulRampDown: '60s',
      gracefulStop: '60s',
      exec: 'journey',
    },
  },
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
  thresholds: {
    http_req_duration: ['p(95)<200', 'p(99)<500'],
    http_req_failed: ['rate<0.01'],
    api_errors: ['rate<0.01'],
    ...phaseThresholds(stages),
  },
  userAgent: 'K6-EnduranceTest/1.0',
};

export function journey() {
  realisticUserJourney();
}

export function handleSummary(data) {
  return buildSummary('endurance', data, stages);
}
