'use strict';

const express = require('express');
const pino = require('pino');
const pinoHttp = require('pino-http');

const config = require('./config');
const { buildRegistry } = require('./connectors/registry');
const { SuccessRateTracker } = require('./routing/successRateTracker');
const { CostAwareRouter } = require('./routing/costAwareRouter');
const { TraceStore } = require('./payments/traceStore');
const { PaymentService } = require('./payments/paymentService');
const { buildPaymentRoutes, errorHandler } = require('./payments/routes');
const { buildMetrics, httpMetricsMiddleware } = require('./middleware/metrics');

function buildApp(opts = {}) {
  const logger = opts.logger || pino({
    level: config.logLevel,
    // pino redaction belt-and-braces — even if a caller logs raw card data, this scrubs it.
    redact: {
      paths: ['req.body.card.number', 'req.body.card.cvv', '*.card.number', '*.card.cvv', 'card.number', 'card.cvv'],
      remove: true,
    },
  });

  const metrics = opts.metrics || buildMetrics();
  const registry = opts.registry || buildRegistry();
  const tracker = opts.tracker || new SuccessRateTracker({
    windowMinutes: config.routing.windowMinutes,
    minSamples: config.routing.minSamples,
  });
  const router = opts.router || new CostAwareRouter({ registry, tracker, config });
  const store = opts.store || new TraceStore();
  const service = opts.service || new PaymentService({ router, registry, tracker, store, metrics, logger });

  // Seed deterministic-ish history so the floor filter has data to work with at boot.
  // Without this, every connector reports samples=0 and the floor never bites in the demo.
  if (opts.seedHistory !== false) {
    const seed = (cid, cur, samples, successes) => tracker.seed(cid, cur, { samples, successes });
    // Stripe: healthy across the board
    seed('stripe', 'USD', 100, 96);
    seed('stripe', 'EUR', 50, 48);
    seed('stripe', 'GBP', 40, 39);
    // Adyen: healthy
    seed('adyen', 'USD', 80, 78);
    seed('adyen', 'EUR', 90, 88);
    seed('adyen', 'INR', 30, 29);
    // Razorpay: strong on INR, weaker on intl (simulating a degraded leg)
    seed('razorpay', 'INR', 120, 116);
    seed('razorpay', 'USD', 50, 40); // 80% — below 90% floor on purpose
    // PayU: borderline on INR (simulate "all below floor" scenario when combined with config)
    seed('payu', 'INR', 60, 56);
    seed('payu', 'BRL', 25, 24);
  }

  const app = express();
  app.use(express.json({ limit: '256kb' }));
  app.use(pinoHttp({ logger, autoLogging: { ignore: (req) => req.url === '/metrics' || req.url === '/health' } }));
  app.use(httpMetricsMiddleware(metrics));

  app.get('/health', (_req, res) => res.json({ ok: true, payments: store.size() }));

  app.get('/metrics', async (_req, res) => {
    res.set('Content-Type', metrics.registry.contentType);
    res.end(await metrics.registry.metrics());
  });

  app.use('/v1', buildPaymentRoutes({ service }));

  app.use(errorHandler(logger));

  return { app, deps: { registry, tracker, router, store, service, metrics, logger } };
}

module.exports = { buildApp };
