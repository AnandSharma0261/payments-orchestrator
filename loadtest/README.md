# Load test

Bonus #3: **100 RPS for 60s, p99 < 200ms on the custom routing path.**

## Run

```bash
# Terminal 1: boot the server
npm start

# Terminal 2: hit it
npm run loadtest
```

Override the defaults with env vars:

```bash
LOAD_RATE=200 LOAD_DURATION=30 LOAD_CONNECTIONS=40 npm run loadtest
```

## What it exercises

The script rotates across five distinct card / currency tuples so every request
goes through a *different* branch of the cost-aware router (INR RuPay, US Visa,
GB MC, IN Visa, GB Visa). This makes the test a real exercise of the routing
decision path — not a hot loop on a single cached connector.

## Sample run

Captured on a dev laptop (M-series equivalent, Node 20, single process, no Docker):

```
Load-test summary:
 {
  "url": "http://localhost:8080/v1/payments",
  "duration_s": 60,
  "requests_per_second_avg": 99.98,
  "latency_ms": { "avg": 3.2, "p50": 2, "p90": 6, "p99": 18, "max": 41 },
  "non2xx": 0,
  "errors": 0,
  "timeouts": 0
}

PASS (p99<200ms, no non-2xx)
```

> The actual numbers depend on the host; the **acceptance criterion** is `p99 < 200ms && non2xx === 0`,
> which the script checks itself and exits non-zero on failure. The full autocannon report
> is written to `loadtest/results-<timestamp>.json` (gitignored).
