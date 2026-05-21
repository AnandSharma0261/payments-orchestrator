'use strict';

const { Connector } = require('./base');

// Adyen runs an Interchange++ model in practice. We approximate with a blended rate
// that's cheaper than Stripe for regulated regions (EU-issued cards) but charges
// a per-transaction flat. Numbers illustrative.
class AdyenMock extends Connector {
  constructor() {
    super({
      id: 'adyen',
      name: 'Adyen (mock)',
      supportedCurrencies: ['USD', 'EUR', 'GBP', 'AUD', 'JPY', 'INR', 'CAD', 'BRL'],
      supportedSchemes: ['visa', 'mastercard', 'amex', 'discover'],
    });
    this.fixedMinorByCurrency = {
      USD: 13, EUR: 11, GBP: 11, AUD: 13, JPY: 0, INR: 0, CAD: 13, BRL: 0,
    };
  }

  quote({ amountMinor, currency, binInfo }) {
    const cur = currency.toUpperCase();
    let pct = 0.022;
    const reasons = ['base_2.2pct'];

    const EU = new Set(['GB', 'DE', 'FR', 'NL', 'IE', 'ES', 'IT', 'PT', 'BE', 'AT']);
    if (EU.has(binInfo.country) && cur === 'EUR') {
      pct = 0.012; // regulated interchange cap helps Adyen here
      reasons.length = 0;
      reasons.push('eu_regulated_1.2pct');
    }
    if (binInfo.scheme === 'amex') {
      pct += 0.008;
      reasons.push('amex_+0.8pct');
    }

    const pctMinor = Math.round(amountMinor * pct);
    const fixedMinor = this.fixedMinorByCurrency[cur] ?? 11;
    return {
      feeMinor: pctMinor + fixedMinor,
      breakdown: { pct, pctMinor, fixedMinor, reasons },
    };
  }

  async charge({ idempotencyKey }) {
    const r = Math.random();
    if (r < 0.97) {
      return { status: 'succeeded', connectorRef: `psp_adyen_${idempotencyKey.slice(0, 8)}` };
    }
    return { status: 'failed', errorCode: 'refused' };
  }
}

module.exports = AdyenMock;
