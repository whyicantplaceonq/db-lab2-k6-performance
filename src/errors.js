export class HttpError extends Error {
  constructor(status, error, extra = {}) {
    super(error);
    this.status = status;
    this.body = { error, ...extra };
  }
}

export const validationError = (details) =>
  new HttpError(400, 'Validation error', { details });

export const notFound = (what) => new HttpError(404, `${what} not found`);

export const conflict = (what, currentVersion) =>
  new HttpError(409, `Conflict: ${what} was modified by another user`, {
    current_version: currentVersion,
    message: `Reload the ${what} and retry the update with the current version.`,
  });
