---
name: cost-aware-routing
description: Guidance for the cost-aware routing engine, connectors, success-rate tracker, and trace store. Read before editing anything under src/routing/, src/connectors/, src/payments/, or adding new PSP adapters.
---

# Cost-aware routing — working notes

This codebase has one piece of meaningful logic (the router) and a lot of
plumbing around it. Before changing the router, understand the invariants and
the two non-obvious traps below.

## The decision boundary (do not break)

The router (`src/routing/costAwareRouter.js`) makes a decision in this exact
order. Tests assert on the order, not just the outcome.

1. **Support filter** — `connector.supports({ currency, scheme })` drops
   unhealthy connectors *and* connectors that don't accept this (currency,
   scheme). The `excludedReason` in the trace says which it was — `unhealthy`,
   `currency_not_supported`, or `scheme_not_supported`.
2. **Quote + rate lookup** — for each supporting connector, compute `feeMinor`
   and look up the `(connectorId, currency)` sliding-window success rate.
3. **Eligibility** — `eligible = !sufficientSamples || rate >= floor`.
   The `!sufficientSamples` half is **load-bearing** — see Trap #1 below.
4. **Pick** — `min(feeMinor)` among eligible. Tie-break: higher success rate.
5. **Graceful degrade** — if eligible is empty but supporting is non-empty,
   pick the highest-rate supporting connector and tag the trace
   `all_below_floor_picked_best_health`. **This must remain a 200**, not 5xx.
6. **Hard fail** — if no connector supports the request at all, throw
   `NoEligibleConnectorError`. The error handler translates to **422**, not 5xx.

## Trap #1 — the "insufficient samples" branch

Don't remove the `!sufficientSamples` clause. Without it, a connector with
zero history reports `rate = 1.0` but `samples = 0`, fails the
`samples >= minSamples` check, and gets black-holed forever — because new
traffic that would build its history is never sent to it. New connectors must
be given benefit of the doubt; the trace shows `sufficientSamples: false` so
ops can audit.

## Trap #2 — fee assumptions vs. reality

Don't assume "Stripe is cheapest for US Visa USD." Adyen's blended IC++ rate
(2.2%) beats Stripe's effective 2.7%-after-US-discount on small USD amounts
in this codebase's fee tables. Tests already encode this. If you change a
percentage in `src/connectors/*Mock.js`, run the full Jest suite — at least
three tests bake in specific fee orderings:

- `Adyen wins on USD US-issued Visa thanks to its blended Interchange++ rate`
- `Stripe takes over when Adyen is unhealthy on USD`
- `picks cheapest eligible connector for INR/RuPay (Razorpay wins on incentive rate)`

If they fail after your change, the test is right and your fee table is wrong.
Don't "fix" them by fudging assertions.

## Trap #3 — `seed()` signature is dual

`SuccessRateTracker#seed` accepts both:

```js
tracker.seed(id, currency, samples, successes);             // positional
tracker.seed(id, currency, { samples, successes });         // object
```

The positional form exists because the original object-only API caused 6
silent test failures (samples were `undefined`, floor never bit, tests passed
for the wrong reason). Keep the dual form.

## Trace shape (consumed by API + tests)

Every trace must include:

- `policy.{ name, floor, windowMinutes, minSamples }`
- `input.{ bin, binInfo, currency, amountMinor }`
- `candidates[]` — **one entry per connector** (even excluded ones), each
  having either an `excludedReason` *or* `{ feeMinor, feeBreakdown, successRate, samples, sufficientSamples, eligible }`.
- `decision.{ connectorId, reason }` where `reason` is one of
  `lowest_fee_among_eligible` | `all_below_floor_picked_best_health`.

Adding fields is fine. Renaming or removing them breaks `tests/api.test.js`
(grep for `decision.reason` and `policy.name`).

## Adding a new connector

1. Create `src/connectors/<name>Mock.js` extending `Connector` from `base.js`.
2. Implement `quote({ amountMinor, currency, binInfo }) -> { feeMinor, breakdown }`.
   - `feeMinor` is in the **transaction currency's** minor units.
   - `breakdown.reasons` is an array of short tags (`"rupay_-0.3pct"`,
     `"eu_regulated_1.2pct"`, etc.). Some tests grep on these.
3. Implement `async charge({ amountMinor, currency, binInfo, idempotencyKey })`.
   Return `{ status: 'succeeded' | 'failed', connectorRef?, errorCode? }`.
4. Register in `src/connectors/registry.js`.
5. Add a seed line for the connector's primary currency in `src/app.js#buildApp`
   so the demo's floor filter has data on first request.
6. Add at least one test in `tests/routing.test.js` covering a branch where
   the new connector either wins or is excluded.
7. If the connector adds a new card scheme, add a representative BIN entry to
   `src/bin/binLookup.js`.

## PII discipline

- Never log full card numbers. The service masks to BIN + last4 via
  `src/lib/piiRedact.js#maskCard`.
- CVV is rejected at the API boundary (422). If you add a new field, ask:
  *does this need to enter logs?* If not, redact it in pino config too.

## Metrics discipline (cardinality)

`prom-client` cardinality matters. New labels must be **bounded** (connectorId,
outcome, reason). Never raw IDs (paymentId, idempotencyKey, BIN) — those would
blow up the metric. The HTTP histogram already uses `req.route.path` so
`:id` collapses to a route pattern.

## When tests fail

Run `npm test -- --runInBand` for readable output. The most common breakage
pattern after a routing edit is changing the trace shape and forgetting to
update `tests/api.test.js`. Grep for `decision.reason`, `policy.name`, and
`candidates[` in the tests before renaming.
