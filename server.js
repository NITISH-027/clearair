/**
 * Process entry point: reads PORT, starts the HTTP server and shuts it down
 * cleanly on SIGTERM or SIGINT.
 */
import { createServer } from './server/app.js';
import { parsePort } from './server/config.js';
import { logger } from './server/logger.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;
const port = parsePort(process.env.PORT);
const server = createServer();
let shuttingDown = false;

server.on('error', (err) => {
  const code = err instanceof Error && 'code' in err ? String(err.code) : undefined;
  logger.error('server_error', { code });
  process.exit(1);
});

server.listen(port, () => logger.info('listening', { port }));

/** @param {string} signal */
function shutdown(signal) {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  logger.info('shutting_down', { signal });
  const timer = setTimeout(() => {
    logger.warn('shutdown_forced', { signal });
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  timer.unref();
  server.close(() => {
    clearTimeout(timer);
    process.exit(0);
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (err) => {
  logger.error('unhandled_rejection', { name: err instanceof Error ? err.name : typeof err });
  process.exit(1);
});
process.on('uncaughtException', (err) => {
  logger.error('uncaught_exception', { name: err instanceof Error ? err.name : typeof err });
  process.exit(1);
});
