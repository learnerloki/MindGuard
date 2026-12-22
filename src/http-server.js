/**
 * Main server startup for MindGuard (Node.js).
 */
const app = require('./express-app');
const db = require('./sqlite-database');

const PORT = parseInt(process.env.PORT, 10) || 8000;
const HOST = process.env.HOST || '127.0.0.1';

const server = app.listen(PORT, HOST, () => {
  console.log(`MindGuard (Node.js) running at http://${HOST}:${PORT}`);
});

let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;

  const forceTimer = setTimeout(() => {
    console.error(`[MindGuard] Forced exit after ${signal} timeout.`);
    process.exit(1);
  }, 5000);
  forceTimer.unref();

  server.close(() => {
    try {
      const res = db.pragma('wal_checkpoint(TRUNCATE)');
      const row = Array.isArray(res) ? res[0] : res;
      if (row && row.busy) {
        console.warn('[MindGuard] WAL checkpoint busy on shutdown:', row);
      }
    } catch (err) {
      console.error('[MindGuard] WAL checkpoint error:', err.message);
    } finally {
      try { db.close(); } catch (e) {}
      clearTimeout(forceTimer);
      process.exit(0);
    }
  });
  if (typeof server.closeAllConnections === 'function') {
    server.closeAllConnections();
  }
}

for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK']) {
  process.on(sig, () => shutdown(sig));
}
