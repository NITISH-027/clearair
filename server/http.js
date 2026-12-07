/**
 * HTTP plumbing: JSON responses and bounded JSON request-body reading.
 */
import { JSON_CONTENT_TYPE, MAX_BODY_BYTES, SECURITY_HEADERS } from './config.js';
import { HttpError } from './errors.js';

/**
 * Send a JSON response with the security headers.
 * @param {import('node:http').ServerResponse} res
 * @param {{status: number, body: object, headers?: Record<string, string>}} options
 */
export function sendJson(res, { status, body, headers = {} }) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': JSON_CONTENT_TYPE,
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(payload);
}

const JSON_MIME = /^application\/json(?:\s*;|$)/i;
const tooLargeError = () => new HttpError(413, 'too_large', 'Request body too large.');
const badRequestError = () => new HttpError(400, 'bad_request', 'Could not read the request.');

/**
 * Collect body chunks, rejecting once the size cap is passed.
 * @param {import('node:http').IncomingMessage} req
 * @param {number} maxBytes
 * @param {{resolve: (value: unknown) => void, reject: (reason: Error) => void}} settle
 */
function collectBody(req, maxBytes, { resolve, reject }) {
  let size = 0;
  let settled = false;
  /** @type {Buffer[]} */
  const chunks = [];
  /** @param {Error} err */
  const fail = (err) => {
    if (settled) {
      return;
    }
    settled = true;
    chunks.length = 0;
    reject(err);
  };
  req.on('data', (chunk) => {
    if (settled) {
      return; // drain without buffering so the 413 can be delivered
    }
    size += chunk.length;
    if (size <= maxBytes) {
      chunks.push(chunk);
    } else {
      fail(tooLargeError());
    }
  });
  req.on('end', () => finishBody(chunks, settled, { resolve, reject: (err) => fail(err) }));
  req.on('error', () => fail(badRequestError()));
  req.on('close', () => {
    if (!req.complete) {
      fail(badRequestError());
    }
  });
}

/**
 * @param {Buffer[]} chunks
 * @param {boolean} alreadySettled
 * @param {{resolve: (value: unknown) => void, reject: (reason: Error) => void}} settle
 */
function finishBody(chunks, alreadySettled, { resolve, reject }) {
  if (alreadySettled) {
    return;
  }
  try {
    resolve(parseJson(Buffer.concat(chunks)));
  } catch (err) {
    reject(/** @type {Error} */ (err));
  }
}

/**
 * @param {Buffer} buffer
 * @returns {unknown}
 */
function parseJson(buffer) {
  try {
    return JSON.parse(buffer.toString('utf8'));
  } catch {
    throw new HttpError(400, 'bad_json', 'Body is not valid JSON.');
  }
}

/**
 * Read a JSON body, enforcing content type and a hard size cap.
 * @param {import('node:http').IncomingMessage} req
 * @param {number} [maxBytes]
 * @returns {Promise<unknown>}
 */
export function readJsonBody(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const type = String(req.headers['content-type'] ?? '');
    if (!JSON_MIME.test(type)) {
      reject(new HttpError(415, 'unsupported_media_type', 'Send JSON.'));
      return;
    }
    const contentLength = Number(req.headers['content-length']);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      reject(tooLargeError());
      return;
    }
    collectBody(req, maxBytes, { resolve, reject });
  });
}
