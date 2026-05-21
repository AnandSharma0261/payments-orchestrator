'use strict';

const { Connector } = require('./base');

// Pricing reference: Stripe's published US card rate is 2.9% + 30¢ for domestic,
// with a +1.5% cross-border surcharge and +0.5% on AmEx. Numbers here are illustrative,
// not contractually accurate.
class StripeMock extends Connector {
  constructor() {
    super({
      id: 'stripe',
      name: 'Stripe (mock)',
      supportedCurrencies: ['USD', 'EUR', 'GBP', 'CAD', 'AUD'],
      supportedSchemes: ['visa', 'mastercard', 'amex', 'discover'],
    });
    // Fixed-fee component per currency (in minor units)
    this.fixedMinorByCurrency = {
      USD: 30, EUR: 25, GBP: 20, CAD: 30, AUD: 30,
    };
  }

  quote({ amountMinor, currency, binInfo }) {
    const cur = currency.toUpperCase();
    let pct = 0.029;
    const reasons = ['base_2.9pct'];

    if (binInfo.country === 'US' && cur === 'USD') {
      pct -= 0.002; // domestic discount
      reasons.push('us_domestic_discount_-0.2pct');
    }
    if (binInfo.country !== 'US' && cur === 'USD') {
      pct += 0.015; // cross-border surcharge
      reasons.push('crossborder_+1.5pct');
    }
    if (binInfo.scheme === 'amex') {
      pct += 0.005;
      reasons.push('amex_+0.5pct');
    }

    const pctMinor = Math.round(amountMinor * pct);
    const fixedMinor = this.fixedMinorByCurrency[cur] ?? 30;
    return {
      feeMinor: pctMinor + fixedMinor,
      breakdown: { pct, pctMinor, fixedMinor, reasons },
    };
  }

  async charge({ idempotencyKey }) {
    // Simulated: succeed 96% of the time, occasional declined_card / processing_error
    const r = Math.random();
    if (r < 0.96) {
      return { status: 'succeeded', connectorRef: `ch_stripe_${idempotencyKey.slice(0, 8)}` };
    }
    if (r < 0.99) {
      return { status: 'failed', errorCode: 'card_declined' };
    }
    return { status: 'failed', errorCode: 'processing_error' };
  }
}

module.exports = StripeMock;
