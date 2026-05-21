'use strict';

const { Connector } = require('./base');

// Razorpay is strongest on Indian card volume. Cheapest for RuPay and domestic Visa/MC,
// pricier for international. AmEx not always enabled for Indian merchants — we keep it
// supported but with a steep markup so the router rarely picks it.
class RazorpayMock extends Connector {
  constructor() {
    super({
      id: 'razorpay',
      name: 'Razorpay (mock)',
      supportedCurrencies: ['INR', 'USD', 'EUR'],
      supportedSchemes: ['visa', 'mastercard', 'rupay', 'amex'],
    });
  }

  quote({ amountMinor, currency, binInfo }) {
    const cur = currency.toUpperCase();
    const reasons = [];
    let pct;
    let fixedMinor = 0;

    if (cur === 'INR') {
      if (binInfo.scheme === 'rupay') {
        pct = 0.015; // RuPay merchant incentive
        reasons.push('rupay_domestic_1.5pct');
      } else if (binInfo.country === 'IN') {
        pct = 0.020;
        reasons.push('inr_domestic_2.0pct');
      } else {
        pct = 0.030; // foreign card in INR — cross-border
        reasons.push('foreign_card_in_inr_3.0pct');
      }
      if (binInfo.scheme === 'amex') {
        pct += 0.008;
        reasons.push('amex_+0.8pct');
      }
    } else {
      // International leg
      pct = 0.030;
      fixedMinor = cur === 'USD' ? 40 : 35;
      reasons.push('international_3.0pct');
    }

    const pctMinor = Math.round(amountMinor * pct);
    return {
      feeMinor: pctMinor + fixedMinor,
      breakdown: { pct, pctMinor, fixedMinor, reasons },
    };
  }

  async charge({ idempotencyKey }) {
    const r = Math.random();
    if (r < 0.94) {
      return { status: 'succeeded', connectorRef: `pay_${idempotencyKey.slice(0, 8)}` };
    }
    if (r < 0.98) {
      return { status: 'failed', errorCode: 'BAD_REQUEST_ERROR' };
    }
    return { status: 'failed', errorCode: 'GATEWAY_ERROR' };
  }
}

module.exports = RazorpayMock;
