'use strict';

const { Connector } = require('./base');

// PayU has strong LatAm + India coverage. Reasonable INR rate, cheap BRL/MXN, no AmEx.
class PayUMock extends Connector {
  constructor() {
    super({
      id: 'payu',
      name: 'PayU (mock)',
      supportedCurrencies: ['INR', 'USD', 'EUR', 'BRL', 'MXN'],
      supportedSchemes: ['visa', 'mastercard', 'rupay'],
    });
  }

  quote({ amountMinor, currency, binInfo }) {
    const cur = currency.toUpperCase();
    const reasons = [];
    let pct;
    let fixedMinor = 0;

    if (cur === 'INR') {
      pct = 0.023;
      reasons.push('inr_2.3pct');
    } else if (cur === 'BRL' || cur === 'MXN') {
      pct = 0.025;
      fixedMinor = 30;
      reasons.push('latam_2.5pct_+flat');
    } else {
      pct = 0.040;
      fixedMinor = cur === 'USD' ? 35 : 30;
      reasons.push('international_4.0pct');
    }
    if (binInfo.scheme === 'rupay' && cur === 'INR') {
      pct -= 0.003;
      reasons.push('rupay_-0.3pct');
    }

    const pctMinor = Math.round(amountMinor * pct);
    return {
      feeMinor: pctMinor + fixedMinor,
      breakdown: { pct, pctMinor, fixedMinor, reasons },
    };
  }

  async charge({ idempotencyKey }) {
    const r = Math.random();
    if (r < 0.92) {
      return { status: 'succeeded', connectorRef: `payu_${idempotencyKey.slice(0, 8)}` };
    }
    return { status: 'failed', errorCode: 'E000' };
  }
}

module.exports = PayUMock;
