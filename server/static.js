/**
 * Static file serving. Every servable file is read into memory once and looked
 * up by URL path, so no request text ever reaches the file system.
 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { CACHE_CONTROL_ASSET, CACHE_CONTROL_HTML, MIME_TYPES, SECURITY_HEADERS } from './config.js';
import { NotFoundError, ValidationError } from './errors.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const SHARED_DIR = path.join(ROOT, 'shared');
const COMPRESSIBLE = /^(text\/|application\/(javascript|json)|image\/svg)/;
const MIN_GZIP_BYTES = 1024;

/**
 * @typedef {object} StaticFile
 * @property {string} type MIME type
 * @property {Buffer} data raw bytes
 * @property {Buffer|null} gzip gzip bytes when compressing helps, else null
 * @property {string} etag strong validator derived from the content
 */

const ETAG_HASH_LENGTH = 22;
const GZIP_LEVEL = 9;

/**
 * Prepare one file once at startup: content hash and, for text, a gzip copy.
 * @param {string} type
 * @param {Buffer} data
 * @returns {StaticFile}
 */
function prepareFile(type, data) {
  const etag = `"${createHash('sha256').update(data).digest('base64url').slice(0, ETAG_HASH_LENGTH)}"`;
  const packed = COMPRESSIBLE.test(type) && data.length >= MIN_GZIP_BYTES ? gzipSync(data, { level: GZIP_LEVEL }) : null;
  return { type, data, gzip: packed && packed.length < data.length ? packed : null, etag };
}

/**
 * Add every servable file under `dir` to `files`, keyed by URL path.
 * @param {Map<string, StaticFile>} files
 * @param {{dir: string, prefix: string}} source
 */
function addDirectory(files, { dir, prefix }) {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- our own folders, not request input
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    const type = entry.isFile() ? MIME_TYPES.get(path.extname(entry.name)) : undefined;
    if (!type) {
      continue;
    }
    const full = path.join(entry.parentPath, entry.name);
    const url = prefix + path.relative(dir, full).split(path.sep).join('/');
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- path comes from readdir of our own folders
    files.set(url, prepareFile(type, readFileSync(full)));
  }
}

/**
 * Load every servable file into memory once, keyed by URL path.
 * @param {string} [publicDir]
 * @param {string} [sharedDir]
 * @returns {Map<string, StaticFile>}
 */
export function loadStaticFiles(publicDir = PUBLIC_DIR, sharedDir = SHARED_DIR) {
  const files = new Map();
  addDirectory(files, { dir: publicDir, prefix: '/' });
  addDirectory(files, { dir: sharedDir, prefix: '/shared/' });
  return files;
}

/**
 * Find the file for a request path. Throws 400 for a bad escape, 404 when unknown.
 * @param {Map<string, StaticFile>} files
 * @param {string} pathname
 */
export function findStaticFile(files, pathname) {
  let key;
  try {
    key = decodeURIComponent(pathname === '/' ? '/index.html' : pathname);
  } catch {
    throw new ValidationError('bad_path', 'Bad path.');
  }
  const file = files.get(key);
  if (!file) {
    throw new NotFoundError();
  }
  return file;
}

/**
 * @param {import('node:http').IncomingMessage} req
 * @param {StaticFile} file
 * @returns {boolean} true when the client already holds this exact version
 */
function isFresh(req, file) {
  return String(req.headers['if-none-match'] ?? '')
    .split(',')
    .some((tag) => tag.trim() === file.etag);
}

/**
 * @param {import('node:http').IncomingMessage} req
 * @param {StaticFile} file
 * @returns {Buffer|null} the gzip copy when the client accepts gzip and one exists
 */
function gzipBody(req, file) {
  return /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? '')) ? file.gzip : null;
}

/**
 * Write a static file response: 304 when unchanged, gzip when the client accepts it
 * (no body for HEAD).
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {StaticFile} file
 */
export function sendStaticFile(req, res, file) {
  const headers = {
    ...SECURITY_HEADERS,
    ETag: file.etag,
    Vary: 'Accept-Encoding',
    'Cache-Control': file.type.startsWith('text/html') ? CACHE_CONTROL_HTML : CACHE_CONTROL_ASSET,
  };
  if (isFresh(req, file)) {
    res.writeHead(304, headers);
    res.end();
    return;
  }
  const packed = gzipBody(req, file);
  const body = packed ?? file.data;
  res.writeHead(200, {
    ...headers,
    'Content-Type': file.type,
    'Content-Length': body.length,
    ...(packed ? { 'Content-Encoding': 'gzip' } : {}),
  });
  res.end(req.method === 'HEAD' ? undefined : body);
}
