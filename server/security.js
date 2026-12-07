/**
 * Request-trust helpers: client identification for rate limiting and the CORS
 * allowlist. The response security headers live in config.js.
 */
import { isIP } from 'node:net';
import { CORS_MAX_AGE_SECONDS } from './config.js';
import { HttpError } from './errors.js';

const originDenied = () => new HttpError(403, 'origin_not_allowed', 'Origin not allowed.');

/**
 * Identify the client for rate limiting. Only trust valid IP values in X-Forwarded-For behind a known proxy.
 * @param {import('node:http').IncomingMessage} req
 * @param {boolean} trustProxy
 * @returns {string}
 */
export function clientKey(req, trustProxy) {
  if (trustProxy) {
    const first = String(req.headers['x-forwarded-for'] ?? '').split(',')[0];
    const forwarded = first ? first.trim() : '';
    if (isIP(forwarded)) {
      return forwarded;
    }
  }
  return req.socket.remoteAddress ?? 'unknown';
}

/**
 * Parse ALLOWED_ORIGINS (comma separated) into a Set of origins.
 * @param {unknown} value
 * @returns {Set<string>}
 */
export function parseAllowedOrigins(value) {
  if (typeof value !== 'string') {
    return new Set();
  }
  return new Set(
    value
      .split(',')
      .map((v) => v.trim().replace(/\/$/, ''))
      .filter(Boolean),
  );
}

/**
 * @param {string} origin
 * @returns {string} the origin's host (HTTP/HTTPS only)
 */
function hostOf(origin) {
  let url;
  try {
    url = new URL(origin);
  } catch {
    throw originDenied();
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw originDenied();
  }
  return url.host;
}

/**
 * CORS allowlist. Same-origin requests and requests without an Origin header
 * pass. Cross-origin requests must come from an allowlisted origin.
 * @param {import('node:http').IncomingMessage} req
 * @param {Set<string>} allowedOrigins
 * @returns {Record<string, string>} headers to add to the response
 */
export function corsHeaders(req, allowedOrigins) {
  const origin = req.headers.origin;
  if (!origin) {
    return {};
  }
  if (req.headers.host && hostOf(origin) === req.headers.host) {
    return {};
  }
  if (!allowedOrigins.has(origin)) {
    throw originDenied();
  }
  return {
    'Access-Control-Allow-Origin': origin,
    Vary: 'Origin',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': CORS_MAX_AGE_SECONDS,
  };
}
