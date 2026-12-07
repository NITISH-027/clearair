/**
 * The one place errors become HTTP responses. Known domain errors keep their
 * status and code; anything else is logged by name only and answered with a
 * generic 500.
 */
import { ERROR_HEADERS } from './config.js';
import { HttpError } from './errors.js';
import { sendJson } from './http.js';
import { logger } from './logger.js';

/**
 * Build status and JSON body for an error, logging unhandled errors by name only.
 * @param {unknown} err
 * @returns {{status: number, body: {error: string, message: string}}}
 */
function errorResponse(err) {
  if (err instanceof HttpError) {
    return { status: err.status, body: { error: err.code, message: err.message } };
  }
  logger.error('unhandled_error', { name: err instanceof Error ? err.name : typeof err });
  return { status: 500, body: { error: 'internal_error', message: 'Something went wrong.' } };
}

/**
 * Send the JSON error response for `err`.
 * @param {import('node:http').ServerResponse} res
 * @param {unknown} err
 */
export function handleError(res, err) {
  if (res.headersSent || res.writableEnded) {
    res.destroy();
    return;
  }
  const { status, body } = errorResponse(err);
  sendJson(res, { status, body, headers: ERROR_HEADERS.get(status) ?? {} });
}
