'use strict';

// Bonus #3: 100 RPS for 60s, target p99 < 200ms on the custom routing path.
//
// We hit POST /v1/payments with a mix of card types (INR/RuPay, US/Visa, EU/MC)
// so the router exercises different branches per request, not just one connector.

const autocannon = require('autocannon');
const fs = require('fs');
const path = require('path');

const URL = process.env.LOAD_URL || 'http://localhost:8080/v1/payments';
const DURATION = Number(process.env.LOAD_DURATION || 60);
const RATE = Number(process.env.LOAD_RATE || 100);
const CONNECTIONS = Number(process.env.LOAD_CONNECTIONS || 20);

const payloads = [
  { amount: 250000, currency: 'INR', card: { number: '6521180000000007' } }, // RuPay
  { amount: 5000,   currency: 'USD', card: { number: '4242424242424242' } }, // US Visa
  { amount: 12000,  currency: 'EUR', card: { number: '5454000000000000' } }, // GB MC
  { amount: 80000,  currency: 'INR', card: { number: '4012000000000001' } }, // IN Visa
  { amount: 30000,  currency: 'GBP', card: { number: '4929000000000000' } }, // GB Visa
];

let i = 0;
const instance = autocannon(
  {
    url: URL,
    method: 'POST',
    duration: DURATION,
    overallRate: RATE,
    connections: CONNECTIONS,
    headers: { 'Content-Type': 'application/json' },
    setupClient: (client) => {
      client.setHeaders({ 'Content-Type': 'application/json' });
      client.setBody(JSON.stringify(payloads[i++ % payloads.length]));
    },
  },
  (err, result) => {
    if (err) {
      console.error('loadtest error:', err);
      process.exit(1);
    }
    const summary = {
      url: URL,
      duration_s: result.duration,
      requests_per_second_avg: result.requests.average,
      latency_ms: {
        avg: result.latency.average,
        p50: result.latency.p50,
        p90: result.latency.p90,
        p99: result.latency.p99,
        max: result.latency.max,
      },
      non2xx: result.non2xx,
      errors: result.errors,
      timeouts: result.timeouts,
    };
    console.log('\nLoad-test summary:\n', JSON.stringify(summary, null, 2));
    const out = path.join(__dirname, `results-${Date.now()}.json`);
    fs.writeFileSync(out, JSON.stringify({ summary, raw: result }, null, 2));
    console.log(`\nFull report: ${out}`);
    const pass = summary.latency_ms.p99 < 200 && summary.non2xx === 0;
    console.log(pass ? '\nPASS (p99<200ms, no non-2xx)' : '\nFAIL (see numbers above)');
    process.exit(pass ? 0 : 1);
  },
);

autocannon.track(instance, { renderProgressBar: true });
