'use strict';

// Minimal BIN table for the demo. In production this would be backed by a vendor feed
// (e.g. Mastercard BIN Attribute Service, FreeBINChecker, internal table) keyed by 6-8 digit BIN.
// Schema: prefix -> { scheme, issuerCountry, issuerBank, type }
const BIN_TABLE = [
  { prefix: '652118', scheme: 'rupay', country: 'IN', bank: 'SBI', type: 'debit' },
  { prefix: '652140', scheme: 'rupay', country: 'IN', bank: 'HDFC', type: 'credit' },
  { prefix: '652200', scheme: 'rupay', country: 'IN', bank: 'ICICI', type: 'debit' },
  { prefix: '401200', scheme: 'visa',  country: 'IN', bank: 'ICICI', type: 'credit' },
  { prefix: '522300', scheme: 'mastercard', country: 'IN', bank: 'HDFC', type: 'credit' },
  { prefix: '424242', scheme: 'visa',  country: 'US', bank: 'Chase', type: 'credit' }, // famous Stripe test BIN
  { prefix: '400000', scheme: 'visa',  country: 'US', bank: 'Generic', type: 'credit' },
  { prefix: '545400', scheme: 'mastercard', country: 'GB', bank: 'Barclays', type: 'credit' },
  { prefix: '378200', scheme: 'amex',  country: 'US', bank: 'AmEx', type: 'credit' },
  { prefix: '601100', scheme: 'discover', country: 'US', bank: 'Discover', type: 'credit' },
  { prefix: '492900', scheme: 'visa', country: 'GB', bank: 'NatWest', type: 'debit' },
  { prefix: '352800', scheme: 'jcb', country: 'JP', bank: 'JCB', type: 'credit' },
  { prefix: '620000', scheme: 'unionpay', country: 'CN', bank: 'ICBC', type: 'debit' },
];

function lookup(bin) {
  if (typeof bin !== 'string' || bin.length < 6) {
    return { scheme: 'unknown', country: 'XX', bank: 'unknown', type: 'unknown' };
  }
  // Longest-prefix match
  let best = null;
  for (const row of BIN_TABLE) {
    if (bin.startsWith(row.prefix) && (!best || row.prefix.length > best.prefix.length)) {
      best = row;
    }
  }
  if (best) return { ...best };
  // Fallback by first digit (industry major)
  const first = bin[0];
  const schemeByFirst = { '3': 'amex', '4': 'visa', '5': 'mastercard', '6': 'discover' };
  return {
    scheme: schemeByFirst[first] || 'unknown',
    country: 'XX',
    bank: 'unknown',
    type: 'credit',
  };
}

module.exports = { lookup };
