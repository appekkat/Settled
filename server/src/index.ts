import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createPool } from './db/pool.js';
import { LiveHub } from './live/hub.js';

const config = loadConfig();
const pool = createPool(config.databaseUrl);
const clientDist = fileURLToPath(new URL('../../client/dist', import.meta.url));
const live = new LiveHub();
const app = createApp({
  db: pool,
  clientDist,
  allowedOrigins: config.allowedOrigins,
  trustProxy: config.trustProxy,
  auth: { cookieSecure: config.isProduction },
  live,
});

const server = app.listen(config.port, '0.0.0.0', () => {
  console.log(
    `Settled server listening on http://localhost:${config.port} (${config.nodeEnv})`,
  );
});

server.on('error', (error) => {
  console.error('Server failed to start:', error);
  process.exit(1);
});

let shuttingDown = false;

function shutdown(signal: NodeJS.Signals): void {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} received. Closing server.`);

  // Long-lived live streams would keep server.close() waiting forever.
  live.closeAll();
  server.close(() => {
    pool.end().then(
      () => process.exit(0),
      (error: unknown) => {
        console.error('Failed to close the database pool:', error);
        process.exit(1);
      },
    );
  });

  // Do not hang forever if a connection will not close.
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
