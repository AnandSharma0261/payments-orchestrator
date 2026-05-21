'use strict';

// Truncate PAN to BIN (first 6) + last 4. Anything else is dropped on the floor.
// We never log CVV or full expiry; the API rejects requests that include CVV
// at the boundary so this is belt-and-braces.
function maskCard(pan) {
  if (typeof pan !== 'string' || pan.length < 10) return '****';
  const digits = pan.replace(/\D/g, '');
  if (digits.length < 10) return '****';
  return `${digits.slice(0, 6)}...${digits.slice(-4)}`;
}

function extractBin(pan) {
  if (typeof pan !== 'string') return '';
  return pan.replace(/\D/g, '').slice(0, 6);
}

module.exports = { maskCard, extractBin };
