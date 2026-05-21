'use strict';

const promClient = require('prom-client');

function buildMetrics() {
  const registry = new promClient.Registry();
  promClient.collectDefaultMetrics({ register: registry });

  const routingDecisions = new promClient.Counter({
    name: 'routing_decisions_total',
    help: 'Routing decisions by chosen connector and reason',
    labelNames: ['connector', 'reason'],
    registers: [registry],
  });

  const routingDuration = new promClient.Histogram({
    name: 'routing_decision_duration_seconds',
    help: 'Time spent computing the routing decision (excluding charge call)',
    buckets: [0.0005, 0.001, 0.002, 0.005, 0.01, 0.025, 0.05, 0.1],
    registers: [registry],
  });

  const chargeOutcomes = new promClient.Counter({
    name: 'charge_outcomes_total',
    help: 'Connector charge outcomes',
    labelNames: ['connector', 'outcome'],
    registers: [registry],
  });

  const chargeDuration = new promClient.Histogram({
    name: 'charge_duration_seconds',
    help: 'Time spent in the simulated connector charge call',
    labelNames: ['connector'],
    buckets: [0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1],
    registers: [registry],
  });

  const idempotentReplay = new promClient.Counter({
    name: 'idempotent_replays_total',
    help: 'Requests that were served from the idempotency cache',
    registers: [registry],
  });

  const httpDuration = new promClient.Histogram({
    name: 'http_request_duration_seconds',
    help: 'HTTP request duration by route and status',
    labelNames: ['method', 'route', 'status'],
    buckets: [0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2],
    registers: [registry],
  });

  return {
    registry,
    routingDecisions,
    routingDuration,
    chargeOutcomes,
    chargeDuration,
    idempotentReplay,
    httpDuration,
  };
}

function httpMetricsMiddleware(metrics) {
  return (req, res, next) => {
    const stop = metrics.httpDuration.startTimer();
    res.on('finish', () => {
      // We use req.route?.path when available so cardinality stays bounded — :id placeholders
      // collapse to the route pattern rather than blowing up the metric.
      const route = req.route?.path
        ? `${req.baseUrl || ''}${req.route.path}`
        : req.path;
      stop({ method: req.method, route, status: String(res.statusCode) });
    });
    next();
  };
}

module.exports = { buildMetrics, httpMetricsMiddleware };
