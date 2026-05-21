'use strict';

// In-memory keyed by paymentId. Swap for Mongo by replacing the Map operations —
// the surface area is intentionally tiny. Idempotency keys are also stored here
// because they share the lifecycle of a payment.
class TraceStore {
  constructor() {
    this.payments = new Map();      // paymentId -> { payment, trace }
    this.idempotency = new Map();   // idempotencyKey -> paymentId
  }

  save(paymentId, payment, trace) {
    this.payments.set(paymentId, { payment, trace });
  }

  get(paymentId) {
    return this.payments.get(paymentId) || null;
  }

  bindIdempotencyKey(key, paymentId) {
    this.idempotency.set(key, paymentId);
  }

  lookupIdempotencyKey(key) {
    const id = this.idempotency.get(key);
    return id ? this.get(id) : null;
  }

  size() {
    return this.payments.size;
  }
}

module.exports = { TraceStore };
