'use strict';

// Each connector implements the same contract. Real PSP SDKs would be wrapped here.
class Connector {
  constructor({ id, name, supportedCurrencies, supportedSchemes }) {
    this.id = id;
    this.name = name;
    this.supportedCurrencies = new Set(supportedCurrencies.map((c) => c.toUpperCase()));
    this.supportedSchemes = supportedSchemes === 'all' ? null : new Set(supportedSchemes);
    this.healthy = true;
  }

  supports({ currency, scheme }) {
    if (!this.healthy) return false;
    if (!this.supportedCurrencies.has(currency.toUpperCase())) return false;
    if (this.supportedSchemes && !this.supportedSchemes.has(scheme)) return false;
    return true;
  }

  // Subclasses override. Returns { feeMinor, breakdown }.
  // amount is in minor units (e.g. cents, paise).
  // eslint-disable-next-line no-unused-vars
  quote({ amountMinor, currency, binInfo }) {
    throw new Error('quote() not implemented');
  }

  // Subclasses override. Simulates downstream PSP charge.
  // eslint-disable-next-line no-unused-vars
  async charge({ amountMinor, currency, binInfo, idempotencyKey }) {
    throw new Error('charge() not implemented');
  }
}

module.exports = { Connector };
