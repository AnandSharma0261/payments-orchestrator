'use strict';

const request = require('supertest');
const pino = require('pino');
const { buildApp } = require('../src/app');

function makeApp() {
  // Silent logger so test output stays clean
  const logger = pino({ level: 'silent' });
  const { app, deps } = buildApp({ logger });
  return { app, deps };
}

describe('payments API', () => {
  test('POST /v1/payments returns 201 with routing info and trace URL', async () => {
    const { app } = makeApp();
    const res = await request(app)
      .post('/v1/payments')
      .send({
        amount: 5000,
        currency: 'USD',
        card: { number: '4242 4242 4242 4242' },
      });
    expect(res.status).toBe(201);
    expect(res.body.id).toMatch(/^pay_/);
    expect(['succeeded', 'failed']).toContain(res.body.status);
    expect(res.body.card.masked).toBe('424242...4242');
    expect(res.body.card.bin).toBe('424242');
    expect(res.body.connector).toBeTruthy();
    expect(res.body.routing.policy).toBe('cost-aware');
    expect(res.body.routing.traceUrl).toBe(`/v1/payments/${res.body.id}/routing-trace`);
  });

  test('GET /v1/payments/:id returns the payment', async () => {
    const { app } = makeApp();
    const created = await request(app)
      .post('/v1/payments')
      .send({ amount: 1000, currency: 'INR', card: { number: '6521180000000000' } });

    const fetched = await request(app).get(`/v1/payments/${created.body.id}`);
    expect(fetched.status).toBe(200);
    expect(fetched.body.id).toBe(created.body.id);
  });

  test('GET /v1/payments/:id/routing-trace returns full decision trace', async () => {
    const { app } = makeApp();
    const created = await request(app)
      .post('/v1/payments')
      .send({ amount: 25000, currency: 'INR', card: { number: '6521180000000000' } });

    const trace = await request(app).get(`/v1/payments/${created.body.id}/routing-trace`);
    expect(trace.status).toBe(200);
    expect(trace.body.policy.name).toBe('cost-aware');
    expect(trace.body.input.binInfo.scheme).toBe('rupay');
    expect(trace.body.input.binInfo.country).toBe('IN');
    expect(Array.isArray(trace.body.candidates)).toBe(true);
    // Each candidate has either a fee+rate OR an excludedReason
    for (const c of trace.body.candidates) {
      if (c.excludedReason && c.excludedReason !== 'below_success_floor') {
        expect(c.feeMinor).toBeUndefined();
      } else {
        expect(typeof c.feeMinor).toBe('number');
      }
    }
    expect(trace.body.decision.connectorId).toBe(created.body.connector);
  });

  test('GET /v1/payments/:id returns 404 for unknown id', async () => {
    const { app } = makeApp();
    const res = await request(app).get('/v1/payments/pay_doesnotexist');
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('payment_not_found');
  });

  test('POST /v1/payments rejects CVV at the boundary (PII defense)', async () => {
    const { app } = makeApp();
    const res = await request(app)
      .post('/v1/payments')
      .send({ amount: 1000, currency: 'USD', card: { number: '4242424242424242', cvv: '123' } });
    expect(res.status).toBe(422);
    expect(res.body.field).toBe('card.cvv');
  });

  test('POST /v1/payments rejects unsupported currency with 422 (not 500)', async () => {
    const { app } = makeApp();
    const res = await request(app)
      .post('/v1/payments')
      .send({ amount: 1000, currency: 'ZZZ', card: { number: '4242424242424242' } });
    expect(res.status).toBe(422);
    expect(res.body.error).toBe('no_eligible_connector');
  });

  test('Idempotency-Key replays the same payment without re-charging', async () => {
    const { app, deps } = makeApp();
    const key = 'idem_test_12345';
    const first = await request(app)
      .post('/v1/payments')
      .set('Idempotency-Key', key)
      .send({ amount: 1000, currency: 'USD', card: { number: '4242424242424242' } });
    const second = await request(app)
      .post('/v1/payments')
      .set('Idempotency-Key', key)
      .send({ amount: 1000, currency: 'USD', card: { number: '4242424242424242' } });
    expect(second.status).toBe(200); // replay returns 200, not 201
    expect(second.body.id).toBe(first.body.id);
    expect(deps.store.size()).toBe(1);
  });

  test('GET /metrics exposes Prometheus counters after a payment', async () => {
    const { app } = makeApp();
    await request(app)
      .post('/v1/payments')
      .send({ amount: 1000, currency: 'USD', card: { number: '4242424242424242' } });
    const m = await request(app).get('/metrics');
    expect(m.status).toBe(200);
    expect(m.text).toContain('routing_decisions_total');
    expect(m.text).toContain('charge_outcomes_total');
    expect(m.text).toMatch(/routing_decisions_total\{connector="[^"]+",reason="[^"]+"\} \d/);
  });

  test('GET /health returns ok', async () => {
    const { app } = makeApp();
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });
});
