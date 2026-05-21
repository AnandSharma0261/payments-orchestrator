'use strict';

const config = require('./config');
const { buildApp } = require('./app');

const { app, deps } = buildApp();

const server = app.listen(config.port, () => {
  deps.logger.info(
    { port: config.port, floor: config.routing.successRateFloor, window: config.routing.windowMinutes },
    'payments-orchestrator listening',
  );
});

function shutdown(signal) {
  deps.logger.info({ signal }, 'shutting_down');
  server.close(() => process.exit(0));
  // Hard exit safety net
  setTimeout(() => process.exit(1), 5000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
