'use strict';

const { buildRegistry } = require('../src/connectors/registry');
const { SuccessRateTracker } = require('../src/routing/successRateTracker');
const { CostAwareRouter, NoEligibleConnectorError } = require('../src/routing/costAwareRouter');

function makeRouter({ floor = 0.90, windowMinutes = 5, minSamples = 20 } = {}) {
  const registry = buildRegistry();
  const tracker = new SuccessRateTracker({ windowMinutes, minSamples });
  const router = new CostAwareRouter({
    registry,
    tracker,
    config: { routing: { successRateFloor: floor, windowMinutes, minSamples } },
  });
  return { registry, tracker, router };
}

describe('cost-aware router', () => {
  describe('happy path', () => {
    test('picks cheapest eligible connector for INR/RuPay (Razorpay wins on incentive rate)', () => {
      const { tracker, router } = makeRouter();
      // All connectors healthy for INR
      tracker.seed('stripe', 'INR', 50, 49);    // doesn't matter — Stripe doesn't support INR
      tracker.seed('adyen', 'INR', 50, 49);
      tracker.seed('razorpay', 'INR', 100, 96);
      tracker.seed('payu', 'INR', 60, 56);

      const decision = router.route({ bin: '652118', currency: 'INR', amountMinor: 100000 });

      expect(decision.decision.connectorId).toBe('razorpay');
      expect(decision.decision.reason).toBe('lowest_fee_among_eligible');
      // Stripe excluded for currency
      const stripe = decision.candidates.find((c) => c.connectorId === 'stripe');
      expect(stripe.excludedReason).toBe('currency_not_supported');
    });

    test('Adyen wins on USD US-issued Visa thanks to its blended Interchange++ rate', () => {
      // Note: in reality Adyen often undercuts Stripe on US Visa for mid-volume merchants
      // because of how Interchange++ unbundles fees. Test documents this realistic ordering.
      const { tracker, router } = makeRouter();
      tracker.seed('stripe', 'USD', 100, 97);
      tracker.seed('adyen', 'USD', 100, 95);
      tracker.seed('razorpay', 'USD', 50, 47);
      tracker.seed('payu', 'USD', 50, 47);

      const decision = router.route({ bin: '424242', currency: 'USD', amountMinor: 5000 });
      expect(decision.decision.connectorId).toBe('adyen');
      const chosen = decision.candidates.find((c) => c.connectorId === 'adyen');
      // 2.2% * 5000 = 110, + 13 fixed = 123 cents
      expect(chosen.feeMinor).toBe(123);
    });

    test('Stripe takes over when Adyen is unhealthy on USD', () => {
      const { registry, tracker, router } = makeRouter();
      tracker.seed('stripe', 'USD', 100, 97);
      tracker.seed('adyen', 'USD', 100, 95);
      tracker.seed('razorpay', 'USD', 50, 47);
      tracker.seed('payu', 'USD', 50, 47);
      registry.setHealth('adyen', false);
      const decision = router.route({ bin: '424242', currency: 'USD', amountMinor: 5000 });
      expect(decision.decision.connectorId).toBe('stripe');
      const chosen = decision.candidates.find((c) => c.connectorId === 'stripe');
      // 2.9% - 0.2% (US domestic) = 2.7% on 5000 = 135, + 30 fixed = 165 cents
      expect(chosen.feeMinor).toBe(165);
    });

    test('tie-break on equal fee prefers higher success rate', () => {
      // Force a tie by stubbing all four connectors' quote().
      const { registry, tracker, router } = makeRouter();
      registry.get('stripe').quote   = () => ({ feeMinor: 100, breakdown: { reasons: ['stub'] } });
      registry.get('adyen').quote    = () => ({ feeMinor: 100, breakdown: { reasons: ['stub'] } });
      registry.get('razorpay').quote = () => ({ feeMinor: 999, breakdown: { reasons: ['stub'] } });
      registry.get('payu').quote     = () => ({ feeMinor: 999, breakdown: { reasons: ['stub'] } });
      tracker.seed('stripe',   'USD', 100, 92);  // 0.92
      tracker.seed('adyen',    'USD', 100, 98);  // 0.98
      tracker.seed('razorpay', 'USD', 100, 95);
      tracker.seed('payu',     'USD', 100, 95);
      const decision = router.route({ bin: '424242', currency: 'USD', amountMinor: 1000 });
      expect(decision.decision.connectorId).toBe('adyen');
    });
  });

  describe('edge case: floor degradation', () => {
    test('all eligible connectors below floor → picks best health (graceful degrade)', () => {
      const { tracker, router } = makeRouter({ floor: 0.99 }); // brutal floor
      tracker.seed('stripe',   'USD', 100, 92);
      tracker.seed('adyen',    'USD', 100, 95);
      tracker.seed('razorpay', 'USD', 100, 88);
      tracker.seed('payu',     'USD', 100, 90);

      const decision = router.route({ bin: '424242', currency: 'USD', amountMinor: 1000 });
      expect(decision.decision.reason).toBe('all_below_floor_picked_best_health');
      expect(decision.decision.connectorId).toBe('adyen'); // 95% > others
      // Every supporting candidate should be marked ineligible
      const supporting = decision.candidates.filter((c) => !c.excludedReason || c.excludedReason === 'below_success_floor');
      expect(supporting.every((c) => c.eligible === false)).toBe(true);
    });

    test('connector with insufficient samples is given benefit of the doubt (eligible=true)', () => {
      const { tracker, router } = makeRouter({ floor: 0.99, minSamples: 50 });
      // Razorpay only has 5 INR samples → treated as eligible regardless of rate
      tracker.seed('razorpay', 'INR', 5, 0); // 0% success but too few samples
      tracker.seed('adyen',    'INR', 100, 60); // 60% success, enough samples → excluded
      tracker.seed('payu',     'INR', 100, 70); // 70% → excluded

      const decision = router.route({ bin: '652118', currency: 'INR', amountMinor: 10000 });
      // Should pick razorpay (only eligible one)
      expect(decision.decision.connectorId).toBe('razorpay');
      expect(decision.decision.reason).toBe('lowest_fee_among_eligible');
      const r = decision.candidates.find((c) => c.connectorId === 'razorpay');
      expect(r.eligible).toBe(true);
      expect(r.sufficientSamples).toBe(false);
    });

    test('marking a connector unhealthy excludes it even if cheapest', () => {
      const { registry, tracker, router } = makeRouter();
      tracker.seed('razorpay', 'INR', 100, 99); // would be eligible & cheapest
      tracker.seed('adyen',    'INR', 100, 97);
      tracker.seed('payu',     'INR', 100, 96);
      registry.setHealth('razorpay', false);

      const decision = router.route({ bin: '652118', currency: 'INR', amountMinor: 10000 });
      expect(decision.decision.connectorId).not.toBe('razorpay');
      const r = decision.candidates.find((c) => c.connectorId === 'razorpay');
      expect(r.excludedReason).toBe('unhealthy');
    });
  });

  describe('failure mode', () => {
    test('throws NoEligibleConnectorError when no connector supports currency', () => {
      const { router } = makeRouter();
      expect(() => router.route({ bin: '424242', currency: 'ZZZ', amountMinor: 1000 }))
        .toThrow(NoEligibleConnectorError);
    });

    test('throws NoEligibleConnectorError when no connector supports the card scheme', () => {
      const { router } = makeRouter();
      // JCB card — none of the four mock connectors enable JCB acquiring
      expect(() => router.route({ bin: '352800', currency: 'USD', amountMinor: 1000 }))
        .toThrow(NoEligibleConnectorError);
    });
  });

  describe('sliding window eviction', () => {
    test('events older than window are evicted from rate calculation', () => {
      let now = 1_000_000;
      const tracker = new SuccessRateTracker({ windowMinutes: 5, minSamples: 1, now: () => now });
      tracker.record('stripe', 'USD', false); // failure at t=1_000_000
      now += 10 * 60 * 1000; // jump 10 min
      tracker.record('stripe', 'USD', true);  // success at t=1_600_000
      const { rate, samples } = tracker.rate('stripe', 'USD');
      expect(samples).toBe(1);
      expect(rate).toBe(1);
    });
  });
});
