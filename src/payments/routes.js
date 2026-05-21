'use strict';

const express = require('express');
const { ValidationError } = require('./paymentService');
const { NoEligibleConnectorError } = require('../routing/costAwareRouter');

function buildPaymentRoutes({ service }) {
  const router = express.Router();

  router.post('/payments', async (req, res, next) => {
    try {
      const idempotencyKey = req.get('Idempotency-Key') || null;
      const { payment, trace, replay } = await service.charge(req.body, { idempotencyKey });
      res.status(replay ? 200 : 201).json({
        ...payment,
        routing: {
          reason: trace?.decision?.reason,
          policy: trace?.policy?.name,
          traceUrl: `/v1/payments/${payment.id}/routing-trace`,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/payments/:id', (req, res, next) => {
    try {
      const rec = service.get(req.params.id);
      if (!rec) return res.status(404).json({ error: 'payment_not_found' });
      return res.json(rec.payment);
    } catch (err) {
      return next(err);
    }
  });

  router.get('/payments/:id/routing-trace', (req, res, next) => {
    try {
      const rec = service.get(req.params.id);
      if (!rec) return res.status(404).json({ error: 'payment_not_found' });
      return res.json(rec.trace);
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

function errorHandler(logger) {
  // 4-arg signature is required for Express to treat this as an error middleware.
  // eslint-disable-next-line no-unused-vars
  return (err, req, res, next) => {
    if (err instanceof ValidationError) {
      return res.status(422).json({ error: 'validation_error', field: err.field, message: err.message });
    }
    if (err instanceof NoEligibleConnectorError) {
      return res.status(422).json({
        error: 'no_eligible_connector',
        message: err.message,
        meta: { currency: err.meta?.currency, scheme: err.meta?.scheme },
      });
    }
    logger?.error({ err }, 'unhandled_error');
    return res.status(500).json({ error: 'internal_error' });
  };
}

module.exports = { buildPaymentRoutes, errorHandler };
