'use strict';

const { randomUUID } = require('crypto');
const { extractBin, maskCard } = require('../lib/piiRedact');

class ValidationError extends Error {
  constructor(message, field) {
    super(message);
    this.name = 'ValidationError';
    this.field = field;
    this.status = 422;
  }
}

class PaymentService {
  constructor({ router, registry, tracker, store, metrics, logger }) {
    this.router = router;
    this.registry = registry;
    this.tracker = tracker;
    this.store = store;
    this.metrics = metrics;
    this.logger = logger;
  }

  _validate(input) {
    const errs = [];
    if (!input || typeof input !== 'object') errs.push(['body', 'must be a JSON object']);
    if (!input.amount || !Number.isInteger(input.amount) || input.amount <= 0) {
      errs.push(['amount', 'must be a positive integer in minor units']);
    }
    if (!input.currency || typeof input.currency !== 'string' || input.currency.length !== 3) {
      errs.push(['currency', 'must be an ISO 4217 3-letter code']);
    }
    if (!input.card || typeof input.card !== 'object') {
      errs.push(['card', 'is required']);
    } else {
      const digits = (input.card.number || '').replace(/\D/g, '');
      if (digits.length < 12 || digits.length > 19) {
        errs.push(['card.number', 'must be 12-19 digits']);
      }
      if (input.card.cvv !== undefined) {
        // Boundary defense — we don't want CVV anywhere downstream.
        errs.push(['card.cvv', 'must not be sent to this endpoint; tokenize upstream']);
      }
    }
    if (errs.length) {
      const first = errs[0];
      throw new ValidationError(`Invalid request: ${first[0]} ${first[1]}`, first[0]);
    }
  }

  async charge(input, { idempotencyKey } = {}) {
    this._validate(input);

    if (idempotencyKey) {
      const cached = this.store.lookupIdempotencyKey(idempotencyKey);
      if (cached) {
        this.metrics?.idempotentReplay?.inc();
        return { payment: cached.payment, replay: true };
      }
    }

    const paymentId = `pay_${randomUUID().replace(/-/g, '').slice(0, 24)}`;
    const bin = extractBin(input.card.number);
    const currency = input.currency.toUpperCase();
    const amountMinor = input.amount;

    const stopRouting = this.metrics?.routingDuration?.startTimer();
    let routing;
    try {
      routing = this.router.route({ bin, currency, amountMinor });
    } finally {
      stopRouting?.();
    }

    const connector = this.registry.get(routing.decision.connectorId);
    this.metrics?.routingDecisions?.inc({
      connector: connector.id,
      reason: routing.decision.reason,
    });

    const chargeIdempotencyKey = idempotencyKey || paymentId;
    const stopCharge = this.metrics?.chargeDuration?.startTimer({ connector: connector.id });
    let result;
    try {
      result = await connector.charge({
        amountMinor,
        currency,
        binInfo: routing.input.binInfo,
        idempotencyKey: chargeIdempotencyKey,
      });
    } finally {
      stopCharge?.();
    }

    const ok = result.status === 'succeeded';
    this.tracker.record(connector.id, currency, ok);
    this.metrics?.chargeOutcomes?.inc({
      connector: connector.id,
      outcome: ok ? 'succeeded' : 'failed',
    });

    const payment = {
      id: paymentId,
      status: result.status,
      amount: amountMinor,
      currency,
      card: {
        masked: maskCard(input.card.number),
        bin,
        scheme: routing.input.binInfo.scheme,
        issuerCountry: routing.input.binInfo.country,
      },
      connector: connector.id,
      connectorRef: result.connectorRef || null,
      errorCode: result.errorCode || null,
      createdAt: new Date().toISOString(),
    };

    const trace = {
      paymentId,
      ts: payment.createdAt,
      ...routing,
    };

    this.store.save(paymentId, payment, trace);
    if (idempotencyKey) this.store.bindIdempotencyKey(idempotencyKey, paymentId);

    this.logger?.info(
      {
        paymentId,
        connector: connector.id,
        outcome: result.status,
        feeMinor: trace.candidates.find((c) => c.connectorId === connector.id)?.feeMinor,
        reason: routing.decision.reason,
        cardMasked: payment.card.masked,
      },
      'payment.routed',
    );

    return { payment, trace, replay: false };
  }

  get(paymentId) {
    return this.store.get(paymentId);
  }
}

module.exports = { PaymentService, ValidationError };
