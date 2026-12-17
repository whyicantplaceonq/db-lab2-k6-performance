/**
 * ============================================================================
 * SPIKE TEST
 * ============================================================================
 *
 * МЕТА:
 * Перевірити реакцію на раптовий сплеск: нормальний рівень -> різке збільшення
 * кількості користувачів -> швидке зниження -> перевірка часу відновлення.
 * Користувачі «швидші» за реальних (THINK_SCALE=0.2).
 *
 * СЦЕНАРІЙ:
 * Реалістичні сесії користувачів із realistic-user-journey-test.js
 * (30% нові, 50% досвідчені, 20% переглядачі) з паузами між діями.
 * Один VU = один користувач, що виконує сесії одну за одною.
 *
 * ЗАПУСК:
 *   k6 run tests/spike-test.js
 *   k6 run -e PHASE_SECONDS=30 tests/spike-test.js      # інший розмір інтервалу таблиці
 *
 * Результати: reports/spike-summary.json, reports/spike-phases.csv
 * ============================================================================
 */

import realisticUserJourney from './realistic-user-journey-test.js';
import { phaseThresholds, buildSummary } from '../utils/phases.js';

const NORMAL = Number(__ENV.NORMAL_VUS || 200);
const SPIKE = Number(__ENV.SPIKE_VUS || 3000);

export const stages = [
  { duration: '2m', target: NORMAL },   // Нормальний рівень
  { duration: '30s', target: SPIKE },   // Швидкий сплеск
  { duration: '2m', target: SPIKE },    // Утримання піку
  { duration: '30s', target: NORMAL },  // Швидке зниження
  { duration: '4m', target: NORMAL },   // Час відновлення
  { duration: '30s', target: 0 },
];

export const options = {
  scenarios: {
    spike: {
      executor: 'ramping-vus',
      startVUs: NORMAL,
      stages,
      gracefulRampDown: '30s',
      gracefulStop: '60s',
      exec: 'journey',
    },
  },
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
  thresholds: {
    http_req_duration: ['p(95)<500'],
    http_req_failed: ['rate<0.05'],
    ...phaseThresholds(stages),
  },
  userAgent: 'K6-SpikeTest/1.0',
};

export function journey() {
  realisticUserJourney();
}

export function handleSummary(data) {
  return buildSummary('spike', data, stages, NORMAL);
}
