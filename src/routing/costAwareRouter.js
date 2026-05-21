'use strict';

const { lookup: binLookup } = require('../bin/binLookup');

class NoEligibleConnectorError extends Error {
  constructor(message, meta) {
    super(message);
    this.name = 'NoEligibleConnectorError';
    this.meta = meta;
  }
}


class CostAwareRouter {
  constructor({ registry, tracker, config }) {
    this.registry = registry;
    this.tracker = tracker;
    this.floor = config.routing.successRateFloor;
    this.windowMinutes = config.routing.windowMinutes;
    this.minSamples = config.routing.minSamples;
  }

  route({ bin, currency, amountMinor }) {
    const binInfo = binLookup(bin);
    const all = this.registry.list();
    const candidates = [];

    for (const c of all) {
      const supported = c.supports({ currency, scheme: binInfo.scheme });
      if (!supported) {
        candidates.push({
          connectorId: c.id,
          eligible: false,
          excludedReason: !c.healthy
            ? 'unhealthy'
            : !c.supportedCurrencies.has(currency.toUpperCase())
              ? 'currency_not_supported'
              : 'scheme_not_supported',
        });
        continue;
      }
      const quote = c.quote({ amountMinor, currency, binInfo });
      const { rate, samples, sufficient } = this.tracker.rate(c.id, currency);
      const eligible = !sufficient || rate >= this.floor;
      candidates.push({
        connectorId: c.id,
        eligible,
        feeMinor: quote.feeMinor,
        feeBreakdown: quote.breakdown,
        successRate: rate,
        samples,
        sufficientSamples: sufficient,
        excludedReason: eligible ? null : 'below_success_floor',
      });
    }

    const supporting = candidates.filter((c) => !c.excludedReason || c.excludedReason === 'below_success_floor');
    if (supporting.length === 0) {
      throw new NoEligibleConnectorError(
        'No connector supports this currency/scheme combination',
        { currency, scheme: binInfo.scheme, candidates },
      );
    }

    const eligible = candidates.filter((c) => c.eligible);
    let chosen;
    let reason;
    if (eligible.length > 0) {
      chosen = eligible.reduce((best, c) => {
        if (!best) return c;
        if (c.feeMinor < best.feeMinor) return c;
        if (c.feeMinor === best.feeMinor && c.successRate > best.successRate) return c;
        return best;
      }, null);
      reason = 'lowest_fee_among_eligible';
    } else {
      // graceful degradation
      chosen = supporting.reduce((best, c) => {
        if (!best) return c;
        return c.successRate > best.successRate ? c : best;
      }, null);
      reason = 'all_below_floor_picked_best_health';
    }

    return {
      policy: {
        name: 'cost-aware',
        floor: this.floor,
        windowMinutes: this.windowMinutes,
        minSamples: this.minSamples,
      },
      input: { bin, binInfo, currency, amountMinor },
      candidates,
      decision: { connectorId: chosen.connectorId, reason },
    };
  }
}

module.exports = { CostAwareRouter, NoEligibleConnectorError };
