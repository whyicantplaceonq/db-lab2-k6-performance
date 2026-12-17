import express from 'express';
import { query } from './db.js';
import { HttpError, notFound, validationError } from './errors.js';
import {
  parseCreatePlan, parseUpdatePlan, parseCreateLocation, parseUpdateLocation, requireUuid,
} from './validate.js';
import * as plans from './repo/plans.js';
import * as locations from './repo/locations.js';

const startedAt = Date.now();

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('etag', false);

  // API віддає лише JSON; ці заголовки не дають браузеру трактувати відповідь як HTML.
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use(express.json({ limit: '100kb' }));

  app.get('/health', async (req, res) => {
    const t0 = process.hrtime.bigint();
    try {
      await query('SELECT 1');
      const ms = Number(process.hrtime.bigint() - t0) / 1e6;
      res.json({
        status: 'healthy',
        timestamp: new Date().toISOString(),
        uptime: Date.now() - startedAt,
        database: { status: 'healthy', responseTime: Math.round(ms * 100) / 100 },
      });
    } catch {
      res.status(503).json({
        status: 'unhealthy',
        timestamp: new Date().toISOString(),
        uptime: Date.now() - startedAt,
        database: { status: 'unhealthy' },
      });
    }
  });

  // ---- Плани подорожей ----
  app.get('/api/travel-plans', async (req, res) => {
    const limit = req.query.limit === undefined ? 100 : Number(req.query.limit);
    const offset = req.query.offset === undefined ? 0 : Number(req.query.offset);
    if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
      throw validationError(['limit must be an integer between 1 and 500']);
    }
    if (!Number.isInteger(offset) || offset < 0) {
      throw validationError(['offset must be an integer >= 0']);
    }
    res.json(await plans.listPlans({ limit, offset }));
  });

  app.post('/api/travel-plans', async (req, res) => {
    const data = parseCreatePlan(req.body);
    res.status(201).json(await plans.createPlan(data));
  });

  app.get('/api/travel-plans/:id', async (req, res) => {
    requireUuid(req.params.id);
    res.json(await plans.getPlanWithLocations(req.params.id));
  });

  app.put('/api/travel-plans/:id', async (req, res) => {
    requireUuid(req.params.id);
    const data = parseUpdatePlan(req.body);
    res.json(await plans.updatePlan(req.params.id, data));
  });

  app.delete('/api/travel-plans/:id', async (req, res) => {
    requireUuid(req.params.id);
    await plans.deletePlan(req.params.id);
    res.status(204).end();
  });

  // ---- Локації ----
  app.post('/api/travel-plans/:id/locations', async (req, res) => {
    requireUuid(req.params.id);
    const data = parseCreateLocation(req.body);
    res.status(201).json(await locations.addLocation(req.params.id, data));
  });

  app.put('/api/locations/:id', async (req, res) => {
    requireUuid(req.params.id);
    const data = parseUpdateLocation(req.body);
    res.json(await locations.updateLocation(req.params.id, data));
  });

  app.delete('/api/locations/:id', async (req, res) => {
    requireUuid(req.params.id);
    await locations.deleteLocation(req.params.id);
    res.status(204).end();
  });

  app.use((req, res, next) => next(notFound('Route')));
  app.use(errorHandler);
  return app;
}

// Відповідність помилок PostgreSQL кодам HTTP.
function fromPgError(err) {
  switch (err.code) {
    case '23514': // check_violation — наприклад end_date < start_date вже збереженого плану
    case '22P02': // invalid_text_representation
    case '22003': // numeric_value_out_of_range
    case '22007':
    case '22008': // невірний формат дати/часу
      return validationError([`constraint violated: ${err.constraint || err.message}`]);
    case '23503': // foreign_key_violation — план видалили між перевіркою та INSERT
      return notFound('Travel plan');
    case '23505':
      return new HttpError(409, 'Conflict: visit_order is already taken', {
        message: 'Concurrent change detected, retry the request.',
      });
    default:
      return null;
  }
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  let e = err;
  if (!(e instanceof HttpError)) {
    if (err.type === 'entity.parse.failed') {
      e = validationError(['malformed JSON in request body']);
    } else if (err.type === 'entity.too.large') {
      e = new HttpError(413, 'Payload too large');
    } else {
      e = fromPgError(err);
      if (!e) {
        console.error(`${req.method} ${req.originalUrl}:`, err);
        e = new HttpError(500, 'Internal error');
      }
    }
  }
  res.status(e.status).json({ ...e.body, timestamp: new Date().toISOString() });
}
