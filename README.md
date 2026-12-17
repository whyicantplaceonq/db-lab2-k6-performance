# TravelerAPI

Репозиторій: https://github.com/whyicantplaceonq/db-lab1-traveler-api

REST API колаборативного планування подорожей. Лабораторна робота 1: монолітний бекенд на
PostgreSQL, оптимістичне блокування, автоматичний порядок локацій, перевірка гонок.

## Стек

| Компонент | Версія / вибір |
|---|---|
| Runtime | Node.js 20+ (перевірено на 26) |
| Веб-фреймворк | Express 5 |
| Драйвер БД | `pg` 8 (пул з'єднань, параметризовані запити, без ORM) |
| СУБД | PostgreSQL 16 (Docker, `postgres:16-alpine`) |
| Тести | Hurl 8 (Docker-образ або локальний), `scripts/race.mjs`, `scripts/load.mjs` |

## Запуск

```bash
docker compose up -d db          # PostgreSQL на порту 5433, схема з docs/schema.sql
npm install
npm start                        # API на http://127.0.0.1:4567
```

Змінні середовища: `PORT` (4567), `DATABASE_URL` (`postgres://traveler:traveler@127.0.0.1:5433/traveler`),
`PG_POOL_MAX` (20). Схема застосовується лише при першому створенні тому; щоб почати з нуля:
`docker compose down -v && docker compose up -d db`.

## Тестування

```bash
npm run hurl      # tests/*.hurl (локальний hurl, або Docker-образ ghcr.io/orange-opensource/hurl)
npm run race      # проблеми 1-3 із завдання: одночасні запити до запущеного API
npm run load      # навантаження: node scripts/load.mjs [users] [seconds] [thinkMs]
```

Еквівалент із завдання: `hurl --test .\tests\ --variables-file .\tests\variables.properties`
(у `tests/variables.properties` — адреса `http://127.0.0.1:4567`).

Результати прогонів зберігаються в [test-results/](test-results/).

## Структура

```
docs/            schema.sql (схема БД), travel_api_swagger.json (OpenAPI), task.md (опис завдання)
src/             app.js (маршрути, обробка помилок), validate.js, db.js, repo/ (SQL)
scripts/         race.mjs, load.mjs, hurl.mjs
tests/           *.hurl
test-results/    журнали прогонів
docker-compose.yml
```

## Як вирішено проблеми конкурентності

1. **Плани (проблема 1).** `UPDATE travel_plans SET …, version = version + 1 WHERE id = $1 AND version = $2`.
   Нуль змінених рядків — або план видалено (404), або версію змінили (409 з `current_version`).
2. **Порядок локацій (проблема 2).** Вставка йде в транзакції під `pg_advisory_xact_lock` плану;
   `visit_order` призначає тригер `MAX + 1`. `UNIQUE (travel_plan_id, visit_order)` лишається останнім захистом.
   Зміна `visit_order` через `PUT /api/locations/{id}` зсуває сусідів тим самим замком.
3. **Локації (проблема 3).** Спочатку `PUT /api/locations/{id}` виконував частковий `UPDATE` без версії:
   зміни різних полів не затирали одна одну лише випадково, а клієнт, що надсилає локацію цілком, перезаписував
   чужі зміни (`test-results/race-baseline-no-location-version.txt`). Далі обрано варіант **(a)** із завдання:
   `locations.version`, `PUT` вимагає `version`, `UPDATE … WHERE id = $1 AND version = $2`, збіг не знайдено — 409.
   Сусіди, яких зсунули при зміні `visit_order`, версію не змінюють — їхній вміст той самий.

## Відомі неузгодженості шаблону

- У `schema.sql` функція `assign_location_order` відкривалась `$`, а закривалась `$`; потрібен `$$` — виправлено.
- `visit_order` у діаграмі `NOT NULL`, у `schema.sql` — nullable; `UNIQUE` зроблено `DEFERRABLE`, щоб зсувати порядок.
- Swagger вказує порт 3000 і `currentVersion`, тести — порт 4567 і `current_version`; орієнтир — тести.
