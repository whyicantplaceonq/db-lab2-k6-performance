/**
 * ============================================================================
 * LOAD TEST
 * ============================================================================
 *
 * МЕТА:
 * Перевірити поведінку під очікуваним навантаженням: нефункціональна вимога проєкту -
 * 1000 одночасних користувачів, p95 < 200 мс. Поступовий набір, утримання, спад.
 *
 * СЦЕНАРІЙ:
 * Реалістичні сесії користувачів із realistic-user-journey-test.js
 * (30% нові, 50% досвідчені, 20% переглядачі) з паузами між діями.
 * Один VU = один користувач, що виконує сесії одну за одною.
 *
 * ЗАПУСК:
 *   k6 run tests/load-test.js
 *   k6 run -e PHASE_SECONDS=30 tests/load-test.js      # інший розмір інтервалу таблиці
 *
 * Результати: reports/load-summary.json, reports/load-phases.csv
 * ============================================================================
 */

import realisticUserJourney from './realistic-user-journey-test.js';
import { phaseThresholds, buildSummary } from '../utils/phases.js';

const PEAK = Number(__ENV.PEAK_VUS || 1000);

export const stages = [
  { duration: '5m', target: PEAK },   // Наростання
  { duration: '10m', target: PEAK },  // Утримання навантаження
  { duration: '5m', target: 0 },      // Зниження
];

export const options = {
  scenarios: {
    load: {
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
  userAgent: 'K6-LoadTest/1.0',
};

export function journey() {
  realisticUserJourney();
}

export function handleSummary(data) {
  return buildSummary('load', data, stages);
}
