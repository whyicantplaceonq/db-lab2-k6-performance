import { validationError } from './errors.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATETIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/;

export const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v);

export function requireUuid(id, name = 'id') {
  if (!isUuid(id)) throw validationError([`${name} must be a valid UUID`]);
}

function validDate(y, m, d) {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

const decimals = (n, scale) => Math.abs(n * 10 ** scale - Math.round(n * 10 ** scale)) < 1e-6;

// Кожен перевіряльник повертає рядок-помилку або null.
const rules = {
  string(max) {
    return (v, f) => {
      if (typeof v !== 'string') return `${f} must be a string`;
      if (max && v.length > max) return `${f} must be at most ${max} characters`;
      return null;
    };
  },
  title(max = 200) {
    return (v, f) => {
      if (typeof v !== 'string') return `${f} must be a string`;
      if (v.trim().length === 0) return `${f} must not be empty`;
      if (v.length > max) return `${f} must be at most ${max} characters`;
      return null;
    };
  },
  date: (v, f) => {
    if (typeof v !== 'string') return `${f} must be a date string YYYY-MM-DD`;
    const m = DATE_RE.exec(v);
    if (!m || !validDate(+m[1], +m[2], +m[3])) return `${f} is not a valid date (YYYY-MM-DD)`;
    return null;
  },
  datetime: (v, f) => {
    if (typeof v !== 'string') return `${f} must be an ISO 8601 date-time`;
    const m = DATETIME_RE.exec(v);
    if (!m) return `${f} is not a valid ISO 8601 date-time`;
    const [y, mo, d, h, mi, s] = [+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] || 0)];
    if (!validDate(y, mo, d) || h > 23 || mi > 59 || s > 59) return `${f} is not a valid date-time`;
    return null;
  },
  money: (v, f) => {
    if (typeof v !== 'number' || !Number.isFinite(v)) return `${f} must be a number`;
    if (v < 0) return `${f} must be >= 0`;
    if (v > 99999999.99) return `${f} must be at most 99999999.99`;
    if (!decimals(v, 2)) return `${f} must have at most 2 decimal places`;
    return null;
  },
  coord(limit) {
    return (v, f) => {
      if (typeof v !== 'number' || !Number.isFinite(v)) return `${f} must be a number`;
      if (v < -limit || v > limit) return `${f} must be between -${limit} and ${limit}`;
      if (!decimals(v, 6)) return `${f} must have at most 6 decimal places`;
      return null;
    };
  },
  currency: (v, f) =>
    typeof v === 'string' && /^[A-Z]{3}$/.test(v) ? null : `${f} must be 3 uppercase letters (ISO 4217)`,
  boolean: (v, f) => (typeof v === 'boolean' ? null : `${f} must be a boolean`),
  version: (v, f) =>
    Number.isInteger(v) && v >= 1 && v <= 2147483647 ? null : `${f} must be an integer >= 1`,
  order: (v, f) =>
    Number.isInteger(v) && v >= 1 && v <= 2147483647 ? null : `${f} must be an integer >= 1`,
};

const PLAN_FIELDS = {
  title: { rule: rules.title(), nullable: false },
  description: { rule: rules.string(), nullable: true },
  start_date: { rule: rules.date, nullable: true },
  end_date: { rule: rules.date, nullable: true },
  budget: { rule: rules.money, nullable: true },
  currency: { rule: rules.currency, nullable: false },
  is_public: { rule: rules.boolean, nullable: false },
};

const LOCATION_FIELDS = {
  name: { rule: rules.title(), nullable: false },
  address: { rule: rules.string(), nullable: true },
  latitude: { rule: rules.coord(90), nullable: true },
  longitude: { rule: rules.coord(180), nullable: true },
  arrival_date: { rule: rules.datetime, nullable: true },
  departure_date: { rule: rules.datetime, nullable: true },
  budget: { rule: rules.money, nullable: true },
  notes: { rule: rules.string(), nullable: true },
};

function parseBody(body, fields, { required = [], extra = {} } = {}) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw validationError(['request body must be a JSON object']);
  }
  const details = [];
  const out = {};
  const all = { ...fields, ...extra };
  for (const name of required) {
    if (body[name] === undefined || body[name] === null) details.push(`${name} is required`);
  }
  for (const [name, spec] of Object.entries(all)) {
    if (body[name] === undefined) continue;
    if (body[name] === null) {
      if (spec.nullable) out[name] = null;
      else if (!required.includes(name)) details.push(`${name} must not be null`);
      continue;
    }
    const err = spec.rule(body[name], name);
    if (err) details.push(err);
    else out[name] = body[name];
  }
  return { out, details };
}

function finish({ out, details }) {
  if (details.length) throw validationError(details);
  return out;
}

export function parseCreatePlan(body) {
  const r = parseBody(body, PLAN_FIELDS, { required: ['title'] });
  if (r.out.start_date && r.out.end_date && r.out.end_date < r.out.start_date) {
    r.details.push('end_date must be on or after start_date');
  }
  return finish(r);
}

export function parseUpdatePlan(body) {
  const r = parseBody(body, PLAN_FIELDS, {
    required: ['version'],
    extra: { version: { rule: rules.version, nullable: false } },
  });
  if (r.out.start_date && r.out.end_date && r.out.end_date < r.out.start_date) {
    r.details.push('end_date must be on or after start_date');
  }
  return finish(r);
}

const checkTimes = (r) => {
  const { arrival_date: a, departure_date: d } = r.out;
  if (a && d && Date.parse(d) < Date.parse(a)) {
    r.details.push('departure_date must be on or after arrival_date');
  }
};

export function parseCreateLocation(body) {
  const r = parseBody(body, LOCATION_FIELDS, { required: ['name'] });
  checkTimes(r);
  return finish(r);
}

export function parseUpdateLocation(body) {
  const r = parseBody(body, LOCATION_FIELDS, {
    required: ['version'],
    extra: {
      visit_order: { rule: rules.order, nullable: false },
      version: { rule: rules.version, nullable: false },
    },
  });
  checkTimes(r);
  return finish(r);
}
