/**
 * Process entry point: reads PORT, starts the HTTP server and shuts it down
 * cleanly on SIGTERM or SIGINT.
 */
import { createServer } from './server/app.js';
import { parsePort } from './server/config.js';
import { logger } from './server/logger.js';

const port = parsePort(process.env.PORT);
const server = createServer();

server.on('error', (err) => {
  logger.error('server_error', { code: /** @type {NodeJS.ErrnoException} */ (err).code });
  process.exit(1);
});

server.listen(port, () => logger.info('listening', { port }));

/** @param {string} signal */
function shutdown(signal) {
  logger.info('shutting_down', { signal });
  server.close(() => process.exit(0));
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
